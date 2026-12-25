import { Injectable, BadRequestException, OnModuleInit, Inject, Optional, forwardRef } from '@nestjs/common';
import { randomInt, randomUUID, createHash } from 'crypto';
import { extractFullNameFromOcrRaw } from '../ai/utils/ocr-fields.util';
import { SupabaseService } from '../supabase/supabase.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EmailService } from '../auth/email.service';
import { AssignmentService } from '../assignment/assignment.service';
import { resolveRegistrationStatus } from '../common/registration-status.helper';

export const USER_VALID_COLUMNS = new Set([
  'id',
  'email',
  'firstName',
  'lastName',
  'phoneNumber',
  'dateOfBirth',
  'mobile',
  'password',
  'refreshToken',
  'referralCode',
  'referredById',
  'role',
  'createdAt',
  'updatedAt',
  'goal',
  'studyDestination',
  'courseName',
  'targetUniversity',
  'intakeSeason',
  'bachelorsDegree',
  'workExp',
  'gpa',
  'entranceTest',
  'entranceScore',
  'englishTest',
  'englishScore',
  'budget',
  'pincode',
  'loanAmount',
  'admitStatus',
  'tests',
  'registeredAtIndia',
  'officeId',
  'officeLocation',
  'bank',
  'staffId',
  'mailboxEmail',
  'mailboxPrefix',
  'canAccessSupport',
]);

export function sanitizeUserPayload(payload: any): Record<string, any> {
  if (!payload || typeof payload !== 'object') return {};
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (USER_VALID_COLUMNS.has(key) && value !== undefined) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

@Injectable()
export class UsersService implements OnModuleInit {
  private static appSeqLock: Promise<void> = Promise.resolve();
  private static studentSeqLock: Promise<void> = Promise.resolve();
  private static lastIssuedAppSeq: number = 0;
  private static lastIssuedStudentSeq: number = 0;

  private acquireAppSeqLock(): Promise<() => void> {
    let release: () => void = () => {};
    const nextLock = new Promise<void>(resolve => {
      release = resolve;
    });
    const currentLock = UsersService.appSeqLock;
    UsersService.appSeqLock = currentLock.then(() => nextLock);
    return currentLock.then(() => release);
  }

  private acquireStudentSeqLock(): Promise<() => void> {
    let release: () => void = () => {};
    const nextLock = new Promise<void>(resolve => {
      release = resolve;
    });
    const currentLock = UsersService.studentSeqLock;
    UsersService.studentSeqLock = currentLock.then(() => nextLock);
    return currentLock.then(() => release);
  }

  private get db() {
    return this.supabase.getClient();
  }

  constructor(
    private supabase: SupabaseService,
    private eventEmitter: EventEmitter2,
    private emailService: EmailService,
    @Optional() @Inject(forwardRef(() => AssignmentService)) private assignmentService?: AssignmentService,
  ) { }

  async onModuleInit() {
    // Run backfill for missing application numbers and auto-assign unassigned applications asynchronously after startup
    setTimeout(() => {
      this.backfillAndAutoAssignApplications().catch(err => {
        console.error('[UsersService] Error during startup backfill and auto-assign:', err);
      });
    }, 3000);
  }

  public async generateApplicationNumber(): Promise<string> {
    const release = await this.acquireAppSeqLock();
    try {
      const year = new Date().getFullYear();
      const prefix = `VL-APP-${year}-`;

      // 1. Try atomic PostgreSQL sequence if function/sequence is configured in DB
      try {
        const { data: rpcSeq, error: rpcErr } = await this.db.rpc('next_application_sequence', { p_year: year });
        if (!rpcErr && rpcSeq && Number.isInteger(Number(rpcSeq))) {
          const seqNum = Number(rpcSeq);
          UsersService.lastIssuedAppSeq = Math.max(UsersService.lastIssuedAppSeq, seqNum);
          return `${prefix}${String(seqNum).padStart(5, '0')}`;
        }
      } catch (_) {
        // RPC not configured, fall through to query-and-verify logic
      }

      // 2. Query highest existing sequence in database
      let dbMaxSeq = 0;
      try {
        const { data } = await this.db
          .from('LoanApplication')
          .select('applicationNumber')
          .like('applicationNumber', `${prefix}%`)
          .order('applicationNumber', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data && data.applicationNumber) {
          const parts = data.applicationNumber.split('-');
          if (parts.length === 4) {
            const currentSeq = parseInt(parts[3], 10);
            if (!isNaN(currentSeq)) {
              dbMaxSeq = currentSeq;
            }
          }
        }
      } catch (err) {
        console.error('[UsersService] Error querying max application number:', err);
      }

      // Next sequence is higher than both DB max and any sequence already issued in this process
      let candidateSeq = Math.max(dbMaxSeq, UsersService.lastIssuedAppSeq) + 1;

      // 3. Uniqueness collision-safe verification loop (probes against DB)
      let candidate = `${prefix}${String(candidateSeq).padStart(5, '0')}`;
      let attempts = 0;
      while (attempts < 50) {
        try {
          const { data: existing } = await this.db
            .from('LoanApplication')
            .select('id')
            .eq('applicationNumber', candidate)
            .limit(1)
            .maybeSingle();

          if (!existing) {
            UsersService.lastIssuedAppSeq = candidateSeq;
            return candidate;
          }
        } catch (_) {
          // If probe query fails, increment candidate and retry
        }

        candidateSeq += 1;
        candidate = `${prefix}${String(candidateSeq).padStart(5, '0')}`;
        attempts += 1;
      }

      UsersService.lastIssuedAppSeq = candidateSeq;
      return candidate;
    } catch (outerErr) {
      console.error('[UsersService] Error in generateApplicationNumber, using fallback:', outerErr);
      const year = new Date().getFullYear();
      const prefix = `VL-APP-${year}-`;
      const fallbackSeq = Math.floor(10000 + Math.random() * 90000);
      return `${prefix}${fallbackSeq}`;
    } finally {
      release();
    }
  }

  public async backfillAndAutoAssignApplications() {
    try {
      // Fetch all loan applications to check for unassigned status comprehensively
      const { data: allLoans } = await this.db
        .from('LoanApplication')
        .select('id, applicationNumber, assignedStaffId, loanType');

      if (allLoans && allLoans.length > 0) {
        const unassignedLoans = allLoans.filter((loan: any) => {
          const id = (loan.assignedStaffId || '').trim().toLowerCase();
          return !id || id === 'unassigned' || id === 'null' || id === 'undefined';
        });

        if (unassignedLoans.length > 0) {
          console.log(`[UsersService] Found ${unassignedLoans.length} unassigned loan applications. Assigning now...`);
          for (const loan of unassignedLoans) {
            if (this.assignmentService) {
              await this.assignmentService.assignLoan(loan.id, 'auto_backfill').catch(err => {
                console.error(`[UsersService] Auto-assign failed for ${loan.id}:`, err?.message);
              });
            } else {
              this.eventEmitter.emit('application.created', {
                applicationId: loan.id,
                applicationNumber: loan.applicationNumber,
              });
            }
            // Small delay between assignments to prevent DB connection spikes
            await new Promise(resolve => setTimeout(resolve, 100));
          }
        }
      }
    } catch (err) {
      console.error('[UsersService] Failed in backfillAndAutoAssignApplications:', err);
    }
  }

  private parseDate(dateStr: string | null | undefined): string | null {
    if (!dateStr) return null;
    const trimmed = String(dateStr).trim();
    if (!trimmed) return null;

    // Try DD-MM-YYYY or DD/MM/YYYY
    const parts = trimmed.split(/[-/]/);
    if (parts.length === 3) {
      const p1 = parseInt(parts[0], 10);
      const p2 = parseInt(parts[1], 10);
      const p3 = parseInt(parts[2], 10);

      if (!isNaN(p1) && !isNaN(p2) && !isNaN(p3)) {
        if (p3 >= 1900 && p3 <= 2100) {
          // DD-MM-YYYY
          const d = new Date(Date.UTC(p3, p2 - 1, p1));
          if (!isNaN(d.getTime())) return d.toISOString();
        } else if (p1 >= 1900 && p1 <= 2100) {
          // YYYY-MM-DD
          const d = new Date(Date.UTC(p1, p2 - 1, p3));
          if (!isNaN(d.getTime())) return d.toISOString();
        }
      }
    }

    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const year = d.getUTCFullYear();
      if (year >= 1900 && year <= 2100) {
        return d.toISOString();
      }
    }

    return null;
  }

  private safeISO(dateSource: any): string {
    if (!dateSource) return new Date().toISOString();
    const d = dateSource instanceof Date ? dateSource : new Date(dateSource);
    return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }

  /**
   * Converts a UTC date/time to India Standard Time (IST) format
   * IST is UTC+5:30
   * Returns format: YYYY-MM-DD HH:MM:SS IST
   */
  private convertToIndiaTime(utcDate: string | Date | null | undefined): string | null {
    if (!utcDate) return null;

    try {
      const date = utcDate instanceof Date ? utcDate : new Date(utcDate);
      if (isNaN(date.getTime())) return null;

      // Convert to IST (UTC+5:30)
      const istDate = new Date(date.getTime() + (5.5 * 60 * 60 * 1000));

      const year = istDate.getUTCFullYear();
      const month = String(istDate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(istDate.getUTCDate()).padStart(2, '0');
      const hours = String(istDate.getUTCHours()).padStart(2, '0');
      const minutes = String(istDate.getUTCMinutes()).padStart(2, '0');
      const seconds = String(istDate.getUTCSeconds()).padStart(2, '0');

      return `${year}-${month}-${day} ${hours}:${minutes}:${seconds} IST`;
    } catch (e) {
      console.error('[UsersService.convertToIndiaTime] Error:', e);
      return null;
    }
  }

  private userCache = new Map<string, { user: any; expiresAt: number }>();

  clearCache(email?: string) {
    if (email) {
      this.userCache.delete(email);
    } else {
      this.userCache.clear();
    }
  }

  async findOne(email: string) {
    if (!email || !email.trim()) return null;
    const cleanEmail = email.trim().toLowerCase();

    const now = Date.now();
    const cached = this.userCache.get(cleanEmail) || this.userCache.get(email);
    if (cached && cached.expiresAt > now) {
      return cached.user;
    }

    try {
      const { data, error } = await this.db.from('User').select('*').ilike('email', cleanEmail).maybeSingle();
      if (error && error.code !== 'PGRST116') { // PGRST116 is "no rows returned"
        console.error(`[UsersService.findOne] Supabase error for ${cleanEmail}:`, error);
      }
      if (data) {
        this.userCache.set(cleanEmail, { user: data, expiresAt: now + 15000 }); // Cache for 15 seconds
      }
      return data;
    } catch (e) {
      console.error(`[UsersService.findOne] Fatal error for ${email}:`, e);
      return null;
    }
  }

  async findById(id: string) {
    if (!id) return null;
    let data: any = null;

    // 1. Look up by primary id (UUID or direct ID)
    const { data: userById } = await this.db.from('User').select('*').eq('id', id).maybeSingle();
    data = userById;

    // 2. Fallback: Look up by opaque studentId (e.g. VL-STU-2026-00009)
    if (!data) {
      const { data: userByStudentId } = await this.db.from('User').select('*').eq('studentId', id).maybeSingle();
      data = userByStudentId;
    }

    if (data) {
      const internalId = data.id;
      const studentId = data.studentId;
      const idOrStudentId = studentId ? `userId.eq.${internalId},userId.eq.${studentId}` : `userId.eq.${internalId}`;

      const { data: parents } = await this.db.from('parents').select('*').or(idOrStudentId);
      data.parents = parents || [];

      // Fetch office if assigned
      if (data.officeId) {
        try {
          const { data: off } = await this.db.from('Office').select('*').eq('id', data.officeId).maybeSingle();
          data.office = off || null;
        } catch (_) {}
      }

      // Fetch staffProfile if staff user
      if (data.role === 'staff' || data.role === 'staff_admin') {
        try {
          const { data: sp } = await this.db
            .from('StaffProfile')
            .select('*')
            .or(`linkedUserId.eq.${internalId},email.eq.${data.email}`)
            .maybeSingle();
          data.staffProfile = sp || null;
        } catch (_) {}
      }

      // Attach latest LoanApplication co-applicant info to user data so profile and dossier always have latest co-applicant details
      try {
        const { data: latestApp } = await this.db
          .from('LoanApplication')
          .select('coApplicantName, coApplicantRelation, coApplicantPhone, coApplicantEmail, coApplicantIncome')
          .or(idOrStudentId)
          .order('createdAt', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestApp) {
          data.coApplicantName = data.coApplicantName || latestApp.coApplicantName || null;
          data.coApplicantRelation = data.coApplicantRelation || latestApp.coApplicantRelation || null;
          data.coApplicantPhone = data.coApplicantPhone || latestApp.coApplicantPhone || null;
          data.coApplicantEmail = data.coApplicantEmail || latestApp.coApplicantEmail || null;
          data.coApplicantIncome = data.coApplicantIncome || latestApp.coApplicantIncome || null;

          let existingCoApp = data.coApplicant;
          if (typeof existingCoApp === 'string') {
            try { existingCoApp = JSON.parse(existingCoApp); } catch {}
          }
          data.coApplicant = {
            ...(existingCoApp && typeof existingCoApp === 'object' ? existingCoApp : {}),
            name: (existingCoApp && typeof existingCoApp === 'object' && existingCoApp.name) || latestApp.coApplicantName || '',
            relation: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.relation || existingCoApp.relationship)) || latestApp.coApplicantRelation || '',
            relationship: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.relationship || existingCoApp.relation)) || latestApp.coApplicantRelation || '',
            phone: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.phone || existingCoApp.mobile)) || latestApp.coApplicantPhone || '',
            mobile: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.mobile || existingCoApp.phone)) || latestApp.coApplicantPhone || '',
            email: (existingCoApp && typeof existingCoApp === 'object' && existingCoApp.email) || latestApp.coApplicantEmail || '',
            income: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.income || existingCoApp.monthlyIncome || existingCoApp.annualIncome)) || latestApp.coApplicantIncome || '',
            monthlyIncome: (existingCoApp && typeof existingCoApp === 'object' && (existingCoApp.monthlyIncome || existingCoApp.income)) || latestApp.coApplicantIncome || '',
          };
        }
      } catch (_) {}
    }
    return data;
  }

  async findByMobile(mobile: string) {
    const cleanMobile = mobile.replace(/\D/g, '');
    const cleanMobileNoCountry =
      cleanMobile.length > 10 && cleanMobile.startsWith('91')
        ? cleanMobile.substring(2)
        : cleanMobile;

    const { data } = await this.db
      .from('User')
      .select('*')
      .or(
        `mobile.eq.${mobile},phoneNumber.eq.${mobile},mobile.eq.${cleanMobileNoCountry},phoneNumber.eq.${cleanMobileNoCountry},mobile.ilike.%${cleanMobileNoCountry},phoneNumber.ilike.%${cleanMobileNoCountry}`,
      )
      .limit(1)
      .single();
    return data;
  }

  /**
   * Generate the next sequential student/user ID
   * Returns format: VL-STU-{YEAR}-{5-digit sequential}
   * Properly handles numeric sorting to find the highest sequential number
   */
  private async generateSequentialStudentId(): Promise<string> {
    const release = await this.acquireStudentSeqLock();
    try {
      const year = new Date().getFullYear();
      const prefix = `VL-STU-${year}-`;

      // 1. Try atomic PostgreSQL sequence if available
      try {
        const { data: rpcSeq, error: rpcErr } = await this.db.rpc('next_student_sequence', { p_year: year });
        if (!rpcErr && rpcSeq && Number.isInteger(Number(rpcSeq))) {
          const seqNum = Number(rpcSeq);
          UsersService.lastIssuedStudentSeq = Math.max(UsersService.lastIssuedStudentSeq, seqNum);
          return `${prefix}${String(seqNum).padStart(5, '0')}`;
        }
      } catch (_) {
        // RPC not configured, fall through
      }

      // 2. Fetch student IDs for this year to find the maximum
      let dbMaxSeq = 0;
      try {
        const { data: allIds, error } = await this.db
          .from('User')
          .select('id')
          .like('id', `${prefix}%`);

        if (error) {
          console.error('[UsersService] Error fetching student IDs:', error);
        }

        if (allIds && allIds.length > 0) {
          const numericIds = allIds
            .map(u => {
              const suffix = u.id.substring(prefix.length);
              const num = parseInt(suffix, 10);
              return isNaN(num) ? 0 : num;
            })
            .filter(n => n > 0);

          if (numericIds.length > 0) {
            dbMaxSeq = Math.max(...numericIds);
          }
        }
      } catch (err) {
        console.error('[UsersService] Error querying student IDs for max sequence:', err);
      }

      let candidateSeq = Math.max(dbMaxSeq, UsersService.lastIssuedStudentSeq) + 1;

      // 3. Collision-safe verification against User table
      let candidate = `${prefix}${String(candidateSeq).padStart(5, '0')}`;
      let attempts = 0;
      while (attempts < 50) {
        try {
          const { data: existing } = await this.db
            .from('User')
            .select('id')
            .eq('id', candidate)
            .limit(1)
            .maybeSingle();

          if (!existing) {
            UsersService.lastIssuedStudentSeq = candidateSeq;
            return candidate;
          }
        } catch (_) {}

        candidateSeq += 1;
        candidate = `${prefix}${String(candidateSeq).padStart(5, '0')}`;
        attempts += 1;
      }

      UsersService.lastIssuedStudentSeq = candidateSeq;
      return candidate;
    } finally {
      release();
    }
  }

  /**
   * Generate sequential staff ID with format VL-STF-{3-digit}
   * Fetches the highest existing staff ID and increments by 1
   * Probes candidate uniqueness against primary key 'id' to guarantee no duplicates
   */
  private async generateSequentialStaffId(): Promise<string> {
    const prefix = 'VL-STF-';

    try {
      const numericIds: number[] = [];

      // 1. Fetch existing staff IDs by inspecting primary key 'id'
      try {
        const { data: usersById } = await this.db
          .from('User')
          .select('id')
          .or(`id.like.${prefix}%,id.like.VL-SF-%`);

        if (usersById && Array.isArray(usersById)) {
          for (const u of usersById) {
            const match = String(u.id || '').match(/\d+/);
            if (match) {
              const num = parseInt(match[0], 10);
              if (!isNaN(num) && num > 0) numericIds.push(num);
            }
          }
        }
      } catch (e) {
        console.warn('[UsersService] Error querying User.id for staff sequences:', e);
      }

      // 2. Also inspect staffId column if available
      try {
        const { data: usersByStaffId } = await this.db
          .from('User')
          .select('staffId')
          .not('staffId', 'is', null);

        if (usersByStaffId && Array.isArray(usersByStaffId)) {
          for (const u of usersByStaffId) {
            const match = String(u.staffId || '').match(/\d+/);
            if (match) {
              const num = parseInt(match[0], 10);
              if (!isNaN(num) && num > 0) numericIds.push(num);
            }
          }
        }
      } catch (e) {
        // Non-blocking fallback
      }

      let nextSeq = numericIds.length > 0 ? Math.max(...numericIds) + 1 : 1;

      // 3. Collision-safe verification: check against findById to guarantee no duplicate
      let candidate = `${prefix}${String(nextSeq).padStart(3, '0')}`;
      let attempts = 0;
      while (attempts < 200) {
        const existing = await this.findById(candidate);
        if (!existing) {
          return candidate;
        }
        nextSeq++;
        candidate = `${prefix}${String(nextSeq).padStart(3, '0')}`;
        attempts++;
      }

      return candidate;
    } catch (err) {
      console.error('[UsersService] Failed to generate sequential staff ID, falling back:', err);
      const fallbackSeq = String(Date.now()).slice(-3);
      return `${prefix}${fallbackSeq}`;
    }
  }

  /**
   * djb2 hash of an email → stable fixed-width numeric suffix.
   * Same email always produces the same number.
   * Used for agents and banks.
   */
  private emailToNum(email: string, digits: number): string {
    let hash = 5381;
    const lower = email.toLowerCase().trim();
    for (let i = 0; i < lower.length; i++) {
      hash = ((hash << 5) + hash + lower.charCodeAt(i)) >>> 0; // unsigned 32-bit
    }
    const max = Math.pow(10, digits);
    return String(hash % max).padStart(digits, '0');
  }

  /**
   * Generate a role-based user ID:
   *  - student / user  →  VL-STU-{YEAR}-{5-digit sequential}
   *  - staff           →  VL-STF-{3-digit sequential}
   *  - agent           →  VL-AGT-{5-digit from email}
   *  - bank            →  VL-BNK-{3-digit from email}
   *
   * Students/users get sequential IDs. Staff get sequential staff IDs. Agents/banks use email-derived hash.
   */
  private generateNonStudentUserId(role?: string, email?: string): string {
    if (email) {
      if (role === 'agent') return `VL-AGT-${this.emailToNum(email, 5)}`;
      if (role === 'bank') return `VL-BNK-${this.emailToNum(email, 3)}`;
      if (role === 'it' || role === 'it_admin') return `VL-IT-${this.emailToNum(email, 4)}`;
    }

    // Fallback: random (no email supplied)
    const seq5 = String(randomInt(0, 100_000)).padStart(5, '0');
    if (role === 'agent') return `VL-AGT-${seq5}`;
    if (role === 'bank') return `VL-BNK-${String(randomInt(0, 1_000)).padStart(3, '0')}`;
    if (role === 'it' || role === 'it_admin') return `VL-IT-${String(randomInt(0, 10_000)).padStart(4, '0')}`;
    return `VL-AGT-${seq5}`; // default fallback
  }

  private async createUniqueUserId(role?: string, email?: string): Promise<string> {
    const effectiveRole = role || 'user';

    // Students/users get sequential IDs
    if (effectiveRole === 'user' || effectiveRole === 'student') {
      return await this.generateSequentialStudentId();
    }

    // Staff get sequential staff IDs
    if (effectiveRole === 'staff') {
      return await this.generateSequentialStaffId();
    }

    // Agents and banks use email-derived approach
    if (email) {
      const id = this.generateNonStudentUserId(effectiveRole, email);
      const existing = await this.findById(id);
      if (!existing) return id;
      // Hash collision – fall through to random
      console.warn(`[UsersService] Hash collision for email ${email}, falling back to random ID`);
    }

    // Fallback: random IDs for agents/banks
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const id = this.generateNonStudentUserId(effectiveRole);
      const existing = await this.findById(id);
      if (!existing) return id;
    }
    throw new Error('Unable to generate a unique user ID');
  }

  /**
   * Dynamically resolve bank metadata (bankId, bankName, bankLogo) by user's assigned bank or email
   */
  async resolveBankInfo(bankIdentifierOrEmail?: string | null): Promise<{ bankId: string | null; bankName: string | null; bankLogo: string | null }> {
    if (!bankIdentifierOrEmail) return { bankId: null, bankName: null, bankLogo: null };

    const term = bankIdentifierOrEmail.trim();
    const lower = term.toLowerCase();

    const getBankFallbackLogo = (nameOrShort?: string | null): string | null => {
      if (!nameOrShort) return null;
      const l = nameOrShort.toLowerCase();
      if (l.includes('avanse')) return '/banks/avanse.png';
      if (l.includes('auxilo')) return '/banks/auxilo.png';
      if (l.includes('credila') || l.includes('hdfc')) return '/banks/credila.png';
      if (l.includes('idfc')) return '/banks/idfc.png';
      if (l.includes('poonawalla')) return '/banks/poonawalla.jpg';
      if (l.includes('sbi') || l.includes('state bank')) return '/banks/sbi.png';
      return null;
    };

    try {
      // 1. If it looks like an email, first check if the User record has an assigned bank
      if (lower.includes('@')) {
        const user = await this.findOne(lower);
        if (user && user.bank) {
          return await this.resolveBankInfo(user.bank);
        }
        return { bankId: null, bankName: null, bankLogo: null };
      }

      // 2. Query Bank table by shortName, id, or name
      const { data: bankByExact } = await this.db
        .from('Bank')
        .select('id, name, shortName, logoUrl')
        .or(`shortName.eq."${term}",id.eq."${term}",name.ilike."%${term}%"`)
        .maybeSingle();

      if (bankByExact) {
        return {
          bankId: bankByExact.shortName || bankByExact.id,
          bankName: bankByExact.name,
          bankLogo: bankByExact.logoUrl || getBankFallbackLogo(bankByExact.shortName || bankByExact.name),
        };
      }

      // 3. Try fuzzy query on Bank table for email terms / domains
      const { data: allBanks } = await this.db.from('Bank').select('id, name, shortName, logoUrl');
      if (Array.isArray(allBanks) && allBanks.length > 0) {
        for (const b of allBanks) {
          const bShort = (b.shortName || '').toLowerCase();
          const bName = (b.name || '').toLowerCase();
          if (bShort && (lower.includes(bShort) || bShort.includes(lower))) {
            return {
              bankId: b.shortName || b.id,
              bankName: b.name,
              bankLogo: b.logoUrl || getBankFallbackLogo(b.shortName || b.name),
            };
          }
          if (bName && (lower.includes(bName) || bName.includes(lower))) {
            return {
              bankId: b.shortName || b.id,
              bankName: b.name,
              bankLogo: b.logoUrl || getBankFallbackLogo(b.shortName || b.name),
            };
          }
        }
      }
    } catch (err) {
      console.warn('[UsersService.resolveBankInfo] Error querying Bank table:', err);
    }

    // 4. Fallbacks for standard bank keywords (NO hardcoded personal emails)
    if (lower.includes('auxilo')) return { bankId: 'auxilo', bankName: 'Auxilo Finserve', bankLogo: '/banks/auxilo.png' };
    if (lower.includes('avanse')) return { bankId: 'avanse', bankName: 'Avanse Financial Services', bankLogo: '/banks/avanse.png' };
    if (lower.includes('credila') || lower.includes('hdfc')) return { bankId: 'credila', bankName: 'HDFC Credila', bankLogo: '/banks/credila.png' };
    if (lower.includes('idfc')) return { bankId: 'idfc', bankName: 'IDFC FIRST Bank', bankLogo: '/banks/idfc.png' };
    if (lower.includes('poonawalla')) return { bankId: 'poonawalla', bankName: 'Poonawalla Fincorp', bankLogo: '/banks/poonawalla.jpg' };
    if (lower.includes('sbi') || lower.includes('state bank')) return { bankId: 'sbi', bankName: 'State Bank of India', bankLogo: '/banks/sbi.png' };

    return { bankId: null, bankName: null, bankLogo: null };
  }

  async create(data: {
    email: string;
    firstName?: string;
    lastName?: string;
    phoneNumber?: string;
    dateOfBirth?: string;
    mobile?: string;
    password?: string;
    role?: string;
    officeId?: string;
    officeLocation?: string;
    bank?: string;
    mailboxEmail?: string;
    mailboxPrefix?: string;
    canAccessSupport?: boolean;
    emailVerified?: boolean;
    emailVerifiedAt?: string | null;
    phoneVerified?: boolean;
    phoneVerifiedAt?: string | null;
    isRegistered?: boolean;
    registrationSource?: string;
  }) {
    const dobDate = this.parseDate(data.dateOfBirth);
    const now = new Date();
    const registeredAtIndia = this.convertToIndiaTime(now);
    const id = await this.createUniqueUserId(data.role, data.email);

    // Assign staff ID matching the verified unique sequential ID
    let staffId: string | null = null;
    if (data.role === 'staff') {
      staffId = id;
      console.log(`[UsersService.create] Assigned staff ID: ${staffId} for email: ${data.email}`);
    }

    // Build the insert payload — only include staffId for staff users to avoid
    // PGRST204 ("staffId column not found in schema cache") for regular users
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let referralCode = '';
    let exists = true;
    while (exists) {
      let code = '';
      for (let i = 0; i < 8; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const { data: existing } = await this.db.from('User').select('id').eq('referralCode', code).single();
      if (!existing) {
        referralCode = code;
        exists = false;
      }
    }

    const insertPayload: any = {
      id,
      email: data.email,
      firstName: data.firstName || null,
      lastName: data.lastName || null,
      phoneNumber: data.phoneNumber || null,
      dateOfBirth: dobDate,
      mobile: data.mobile || '',
      password: data.password || '',
      role: data.role || 'user',
      registeredAtIndia: registeredAtIndia,
      referralCode,
    };

    if (data.officeId) {
      insertPayload.officeId = data.officeId;
    }
    if (data.officeLocation) {
      insertPayload.officeLocation = data.officeLocation;
    }
    if (data.bank) {
      insertPayload.bank = data.bank;
    }

    if (data.role === 'staff' && staffId) {
      insertPayload.staffId = staffId;
    }

    if (data.mailboxEmail) {
      insertPayload.mailboxEmail = data.mailboxEmail.trim().toLowerCase();
    }
    if (data.mailboxPrefix) {
      let pref = data.mailboxPrefix.trim();
      if (!pref.endsWith('/')) pref += '/';
      insertPayload.mailboxPrefix = pref;
    }
    if (data.canAccessSupport !== undefined) {
      insertPayload.canAccessSupport = Boolean(data.canAccessSupport);
    }
    if (data.emailVerified !== undefined) {
      insertPayload.emailVerified = Boolean(data.emailVerified);
      if (data.emailVerified) {
        insertPayload.emailVerifiedAt = data.emailVerifiedAt || now.toISOString();
      }
    }
    if (data.phoneVerified !== undefined) {
      insertPayload.phoneVerified = Boolean(data.phoneVerified);
      if (data.phoneVerified) {
        insertPayload.phoneVerifiedAt = data.phoneVerifiedAt || now.toISOString();
      }
    }
    if (data.isRegistered !== undefined) {
      insertPayload.isRegistered = Boolean(data.isRegistered);
    } else if (data.emailVerified) {
      insertPayload.isRegistered = true;
    }
    if (data.registrationSource) {
      insertPayload.registrationSource = data.registrationSource;
    }

    let user: any = null;
    let { data: insertedUser, error } = await this.db
      .from('User')
      .insert(insertPayload)
      .select()
      .single();

    if (
      error &&
      (error.code === 'PGRST204' ||
        error.message?.includes('staffId') ||
        error.message?.includes('mailboxEmail') ||
        error.message?.includes('emailVerified') ||
        error.message?.includes('phoneVerified') ||
        error.message?.includes('isRegistered') ||
        error.message?.includes('registrationSource'))
    ) {
      console.warn('[UsersService.create] schema cache issue — retrying insert with sanitized payload:', error.message);
      const {
        staffId: _removed,
        mailboxEmail: _mbE,
        mailboxPrefix: _mbP,
        canAccessSupport: _cas,
        emailVerified: _ev,
        emailVerifiedAt: _eva,
        phoneVerified: _pv,
        phoneVerifiedAt: _pva,
        isRegistered: _ir,
        registrationSource: _rs,
        ...payloadWithoutNewCols
      } = insertPayload;
      const retryResult = await this.db
        .from('User')
        .insert(payloadWithoutNewCols)
        .select()
        .single();
      insertedUser = retryResult.data;
      error = retryResult.error;
    }

    if (error) {
      console.error('Supabase insert error:', error);
      throw error;
    }

    user = insertedUser;

    if (user && user.id && (data.mailboxEmail || data.mailboxPrefix || data.canAccessSupport !== undefined || staffId)) {
      const updateData: any = {};
      if (data.mailboxEmail && !user.mailboxEmail) updateData.mailboxEmail = data.mailboxEmail.trim().toLowerCase();
      if (data.mailboxPrefix && !user.mailboxPrefix) {
        let pref = data.mailboxPrefix.trim();
        if (!pref.endsWith('/')) pref += '/';
        updateData.mailboxPrefix = pref;
      }
      if (data.canAccessSupport !== undefined && user.canAccessSupport === undefined) {
        updateData.canAccessSupport = Boolean(data.canAccessSupport);
      }
      if (staffId && !user.staffId) updateData.staffId = staffId;

      if (Object.keys(updateData).length > 0) {
        try {
          const { data: updated } = await this.db
            .from('User')
            .update(updateData)
            .eq('id', user.id)
            .select()
            .maybeSingle();
          if (updated) {
            user = { ...user, ...updated };
          }
        } catch (e) {
          console.warn('[UsersService.create] Failed to patch staff mailbox columns:', e);
        }
      }
    }

    // Insert into referral_codes table
    try {
      await this.db.from('referral_codes').insert({
        code: referralCode,
        userId: user.id,
      });
    } catch (err) {
      console.error('[UsersService.create] Failed to populate referral_codes table:', err);
    }

    console.log('User created in DB:', { user, keys: Object.keys(user || {}), hasId: !!user?.id, staffId: user?.staffId });
    return user;
  }

  /**
   * Dynamically updates emailVerified, phoneVerified, and derived isRegistered flags.
   * Safe against missing columns (PGRST204) before the SQL migration is applied.
   */
  async markVerificationStatus(
    userIdOrEmail: string,
    updates: {
      emailVerified?: boolean;
      phoneVerified?: boolean;
      registrationSource?: string;
    },
  ) {
    if (!userIdOrEmail) return null;
    const isEmail = userIdOrEmail.includes('@');
    const existing = isEmail
      ? await this.findOne(userIdOrEmail)
      : await this.findById(userIdOrEmail);
    if (!existing?.id) return null;

    const nowIso = new Date().toISOString();
    const nextEmailVerified =
      updates.emailVerified !== undefined
        ? Boolean(updates.emailVerified)
        : Boolean(existing.emailVerified);
    const nextPhoneVerified =
      updates.phoneVerified !== undefined
        ? Boolean(updates.phoneVerified)
        : Boolean(existing.phoneVerified);
    // Registered dynamically as soon as Email OTP is verified (or both email & phone verified)
    const nextIsRegistered = nextEmailVerified || Boolean(existing.isRegistered);

    const patch: Record<string, any> = {
      emailVerified: nextEmailVerified,
      phoneVerified: nextPhoneVerified,
      isRegistered: nextIsRegistered,
    };

    if (updates.emailVerified === true && !existing.emailVerifiedAt) {
      patch.emailVerifiedAt = nowIso;
    }
    if (updates.phoneVerified === true && !existing.phoneVerifiedAt) {
      patch.phoneVerifiedAt = nowIso;
    }
    if (nextIsRegistered) {
      patch.registrationSource = updates.registrationSource || 'otp_registration';
    } else if (updates.registrationSource) {
      patch.registrationSource = updates.registrationSource;
    }

    try {
      const { data: updated, error } = await this.db
        .from('User')
        .update(patch)
        .eq('id', existing.id)
        .select()
        .maybeSingle();

      if (error) {
        if (error.code === 'PGRST204' || String(error.message || '').includes('isRegistered')) {
          console.warn(
            '[UsersService.markVerificationStatus] Verification columns not yet present in Supabase schema cache. Run server/scripts/add-registration-verification-columns.sql.',
          );
          return existing;
        }
        throw error;
      }
      if (existing.email) {
        this.clearCache(existing.email);
      }
      return updated || { ...existing, ...patch };
    } catch (err: any) {
      console.warn('[UsersService.markVerificationStatus] Failed to update verification flags:', err?.message || err);
      return existing;
    }
  }

  async findAll(limit?: number, offset?: number, search?: string, role?: string, excludeRoles?: string[]) {
    let query = this.db.from('User').select('*', { count: 'exact' });

    if (search) {
      query = query.or(`firstName.ilike.%${search}%,lastName.ilike.%${search}%,email.ilike.%${search}%`);
    }

    if (role && role !== 'all') {
      if (role === 'student' || role === 'user') {
        query = query.or('role.eq.student,role.eq.user');
      } else if (role === 'staff') {
        query = query.or('role.eq.staff,role.eq.staff_admin');
      } else if (role === 'it') {
        query = query.or('role.eq.it,role.eq.it_admin');
      } else if (role === 'admin') {
        query = query.or('role.eq.admin,role.eq.super_admin');
      } else if (role.includes(',')) {
        const roles = role.split(',').map(r => r.trim());
        query = query.in('role', roles);
      } else {
        query = query.eq('role', role);
      }
    }

    if (excludeRoles && excludeRoles.length > 0) {
      query = query.not('role', 'in', `(${excludeRoles.join(',')})`);
    }

    query = query.order('createdAt', { ascending: false });

    if (limit !== undefined) {
      const from = offset || 0;
      const to = from + limit - 1;
      query = query.range(from, to);
    }

    const { data, count, error } = await query;
    if (error) throw error;

    return {
      data: data || [],
      total: count || 0
    };
  }

  async getUserStats() {
    try {
      let users: any[] | null = null;
      const fullRes = await this.db
        .from('User')
        .select('role, emailVerified, phoneVerified, isRegistered, registrationSource, last_login_at, refreshToken');

      if (fullRes.error) {
        const fallbackRes = await this.db
          .from('User')
          .select('role');
        users = fallbackRes.data || [];
      } else {
        users = fullRes.data || [];
      }

      const all = users || [];
      const studentUsers = all.filter((u: any) => u.role === 'student' || u.role === 'user');
      const student = studentUsers.length;
      const studentRegistered = studentUsers.filter((u: any) => resolveRegistrationStatus(u).isRegistered).length;
      const studentNotRegistered = Math.max(0, student - studentRegistered);
      const bank = all.filter((u: any) => u.role === 'bank' || u.role === 'partner_bank').length;
      const staff = all.filter((u: any) => u.role === 'staff' || u.role === 'staff_admin').length;
      const agent = all.filter((u: any) => u.role === 'agent' || u.role === 'partner_agent').length;
      const caller = all.filter((u: any) => u.role === 'caller').length;
      const admin = all.filter((u: any) => u.role === 'admin' || u.role === 'super_admin').length;
      const other = all.length - (student + bank + staff + agent + caller + admin);
      const total = all.length;

      return {
        total,
        student,
        studentRegistered,
        studentNotRegistered,
        bank,
        staff,
        agent,
        caller,
        admin,
        other,
      };
    } catch (e) {
      console.error('[getUserStats] Exception:', e);
      return {
        total: 0,
        student: 0,
        studentRegistered: 0,
        studentNotRegistered: 0,
        bank: 0,
        staff: 0,
        agent: 0,
        caller: 0,
        admin: 0,
        other: 0,
      };
    }
  }

  async updateEmail(userId: string, newEmail: string) {
    if (!userId || !newEmail) {
      throw new BadRequestException('User ID and new email are required');
    }
    const cleanEmail = newEmail.trim().toLowerCase();
    const existing = await this.findOne(cleanEmail);
    if (existing && existing.id !== userId) {
      throw new BadRequestException('Email address is already in use by another account');
    }
    const { data, error } = await this.db
      .from('User')
      .update({ email: cleanEmail })
      .eq('id', userId)
      .select()
      .maybeSingle();

    if (error) {
      console.error('[UsersService.updateEmail] Error updating email:', error);
      throw error;
    }
    return data;
  }

  async updateUserDetails(
    email: string,
    firstName?: string,
    lastName?: string,
    phoneNumber?: string,
    dateOfBirth?: string,
    intakeSeason?: string,
    profileImage?: string,
    pincode?: string,
    targetUniversity?: string,
    studyDestination?: string,
    fatherName?: string,
    motherName?: string,
    family?: any,
    coApplicant?: any,
    academic?: any,
    userId?: string,
    passport?: any,
    officeId?: string,
    officeLocation?: string,
    bank?: string,
    mailboxEmail?: string,
    mailboxPrefix?: string,
    canAccessSupport?: boolean,
    staffId?: string,
    isOnLeave?: boolean,
    isResigned?: boolean,
    role?: string,
    department?: string,
    designation?: string,
    allowEmailUpdate?: boolean
  ) {
    const dobDate = dateOfBirth ? this.parseDate(dateOfBirth) : null;

    // Lookup user by userId if provided, or case-insensitive email fallback
    let targetUser: any = null;
    if (userId) {
      const { data: u } = await this.db.from('User').select('*').eq('id', userId).maybeSingle();
      targetUser = u;
    }
    if (!targetUser && email) {
      const { data: u } = await this.db.from('User').select('*').ilike('email', email.trim()).maybeSingle();
      targetUser = u;
    }

    if (!targetUser && email && email.trim()) {
      const newId = randomUUID();
      const { data: created, error: createErr } = await this.db
        .from('User')
        .insert({
          id: newId,
          email: email.trim().toLowerCase(),
          firstName: firstName || 'User',
          lastName: lastName || '',
          phoneNumber: phoneNumber || '',
          mobile: phoneNumber || '',
          password: '',
          role: 'user',
          bank: bank || null,
        })
        .select()
        .maybeSingle();

      if (!createErr && created) {
        targetUser = created;
      }
    }

    if (!targetUser) {
      console.warn(`[UsersService.updateUserDetails] User not found for email=${email}, userId=${userId}`);
      return { success: false, message: 'User not found' };
    }

    // Prepare update payload for User table
    // Security [C9]: Only update email if explicitly permitted (e.g. from admin or email-change verification)
    const updatePayload: any = {};
    if (allowEmailUpdate && email && email.trim() && targetUser.email !== email.trim().toLowerCase()) {
      updatePayload.email = email.trim().toLowerCase();
    }
    if (firstName !== undefined && firstName !== null && firstName !== '') updatePayload.firstName = firstName;
    if (lastName !== undefined && lastName !== null && lastName !== '') updatePayload.lastName = lastName;

    if (phoneNumber !== undefined && phoneNumber !== null && phoneNumber !== "") {
      updatePayload.phoneNumber = phoneNumber;
      updatePayload.mobile = phoneNumber;
    }

    if (dobDate !== null && dobDate !== undefined) {
      updatePayload.dateOfBirth = dobDate;
    }

    if (fatherName !== undefined && fatherName !== null && fatherName !== '') updatePayload.fatherName = fatherName;
    if (motherName !== undefined && motherName !== null && motherName !== '') updatePayload.motherName = motherName;
    if (intakeSeason !== undefined && intakeSeason !== null && intakeSeason !== '') updatePayload.intakeSeason = intakeSeason;
    if (pincode !== undefined && pincode !== null && pincode !== '') updatePayload.pincode = pincode;
    if (targetUniversity !== undefined && targetUniversity !== null && targetUniversity !== '') updatePayload.targetUniversity = targetUniversity;
    if (studyDestination !== undefined && studyDestination !== null && studyDestination !== '') updatePayload.studyDestination = studyDestination;
    if (officeId !== undefined) updatePayload.officeId = officeId;
    if (officeLocation !== undefined) updatePayload.officeLocation = officeLocation;
    if (bank !== undefined) updatePayload.bank = bank;
    if (mailboxEmail !== undefined) {
      updatePayload.mailboxEmail = mailboxEmail ? mailboxEmail.trim().toLowerCase() : null;
    }
    if (mailboxPrefix !== undefined) {
      let pref = mailboxPrefix ? mailboxPrefix.trim() : null;
      if (pref && !pref.endsWith('/')) pref = `${pref}/`;
      updatePayload.mailboxPrefix = pref;
    }
    if (canAccessSupport !== undefined) {
      updatePayload.canAccessSupport = !!canAccessSupport;
    }
    if (staffId !== undefined && staffId !== null && staffId !== '') {
      updatePayload.staffId = staffId.trim();
    }
    if (role !== undefined && role !== null && role !== '') {
      updatePayload.role = role.trim();
    }
    if (officeId && !officeLocation) {
      try {
        const { data: off } = await this.db.from('Office').select('name, city, location').eq('id', officeId).maybeSingle();
        if (off) {
          updatePayload.officeLocation = `${off.name}, ${off.city}`;
        }
      } catch (_) {}
    }

    // Parse and handle academic object
    let parsedAcademic: any = {};
    if (targetUser.academic) {
      try {
        parsedAcademic = typeof targetUser.academic === 'string' ? JSON.parse(targetUser.academic) : targetUser.academic;
      } catch {}
    }
    if (!parsedAcademic || typeof parsedAcademic !== 'object') parsedAcademic = {};
    if (academic) {
      try {
        const pAcad = typeof academic === 'string' ? JSON.parse(academic) : academic;
        parsedAcademic = { ...parsedAcademic, ...pAcad };
      } catch {}
    }
    if (parsedAcademic.gpa !== undefined && !isNaN(parseFloat(parsedAcademic.gpa))) {
      updatePayload.gpa = parseFloat(parsedAcademic.gpa);
    }
    if (parsedAcademic.workExp !== undefined && !isNaN(parseInt(parsedAcademic.workExp, 10))) {
      updatePayload.workExp = parseInt(parsedAcademic.workExp, 10);
    }
    if (parsedAcademic.bachelorsDegree) {
      updatePayload.bachelorsDegree = parsedAcademic.bachelorsDegree;
    }
    if (parsedAcademic.targetUniversity && !updatePayload.targetUniversity) {
      updatePayload.targetUniversity = parsedAcademic.targetUniversity;
    }
    if (parsedAcademic.countryOfEducation && !updatePayload.studyDestination) {
      updatePayload.studyDestination = parsedAcademic.countryOfEducation;
    }

    // Build merged family & co-applicant objects for relational sync
    let familyObj: any = {};
    if (targetUser.family) {
      try {
        familyObj = typeof targetUser.family === 'string' ? JSON.parse(targetUser.family) : targetUser.family;
      } catch {}
    }
    if (!familyObj || typeof familyObj !== 'object') familyObj = {};
    if (family) {
      const parsedFam = typeof family === 'string' ? (JSON.parse(family) || {}) : family;
      familyObj = { ...familyObj, ...parsedFam };
    }
    if (fatherName !== undefined) familyObj.fatherName = fatherName;
    if (motherName !== undefined) familyObj.motherName = motherName;

    let coAppObj: any = {};
    if (targetUser.coApplicant) {
      try {
        coAppObj = typeof targetUser.coApplicant === 'string' ? JSON.parse(targetUser.coApplicant) : targetUser.coApplicant;
      } catch {}
    }
    if (!coAppObj || typeof coAppObj !== 'object') coAppObj = {};
    if (coApplicant) {
      const parsedCoApp = typeof coApplicant === 'string' ? (JSON.parse(coApplicant) || {}) : coApplicant;
      coAppObj = { ...coAppObj, ...parsedCoApp };
    }

    if (family !== undefined || fatherName !== undefined || motherName !== undefined) {
      updatePayload.family = familyObj;
    }
    if (coApplicant !== undefined) {
      updatePayload.coApplicant = coAppObj;
    }
    if (academic !== undefined) {
      updatePayload.academic = parsedAcademic;
    }
    if (passport !== undefined) {
      updatePayload.passport = typeof passport === 'string' ? passport : JSON.stringify(passport);
    }

    // Sanitize payload to ONLY include valid columns on User table (avoids PGRST204)
    const safeUserPayload = sanitizeUserPayload(updatePayload);

    let updatedUser = targetUser;
    if (Object.keys(safeUserPayload).length > 0) {
      const { data, error } = await this.db
        .from('User')
        .update(safeUserPayload)
        .eq('id', targetUser.id)
        .select()
        .maybeSingle();

      if (error) {
        console.warn(`[UsersService.updateUserDetails] Full payload update notice: ${error.message}. Retrying with stringified JSON fields...`);
        const retryPayload = { ...safeUserPayload };
        if (retryPayload.family && typeof retryPayload.family === 'object') {
          retryPayload.family = JSON.stringify(retryPayload.family);
        }
        if (retryPayload.coApplicant && typeof retryPayload.coApplicant === 'object') {
          retryPayload.coApplicant = JSON.stringify(retryPayload.coApplicant);
        }
        if (retryPayload.academic && typeof retryPayload.academic === 'object') {
          retryPayload.academic = JSON.stringify(retryPayload.academic);
        }

        const { data: retryData, error: retryErr } = await this.db
          .from('User')
          .update(retryPayload)
          .eq('id', targetUser.id)
          .select()
          .maybeSingle();

        if (!retryErr && retryData) {
          updatedUser = retryData;
        } else {
          console.warn(`[UsersService.updateUserDetails] Retrying with basic columns...`);
          const basicPayload = { ...safeUserPayload };
          delete basicPayload.family;
          delete basicPayload.coApplicant;
          delete basicPayload.academic;
          if (Object.keys(basicPayload).length > 0) {
            const { data: bData } = await this.db.from('User').update(basicPayload).eq('id', targetUser.id).select().maybeSingle();
            if (bData) updatedUser = bData;
          }
        }
      } else if (data) {
        updatedUser = data;
      }
    }

    // Upsert specialized profiles (UserAcademicProfile, UserStudyPreference, UserFinancialProfile)
    try {
      if (updatedUser && updatedUser.id) {
        const uId = updatedUser.id;

        // 1. UserAcademicProfile
        const academicProf = {
          userId: uId,
          bachelorsDegree: parsedAcademic.bachelorsDegree || updatedUser.bachelorsDegree || null,
          gpa: parsedAcademic.gpa ? parseFloat(parsedAcademic.gpa) : (updatedUser.gpa || null),
          workExp: parsedAcademic.workExp ? parseInt(parsedAcademic.workExp, 10) : (updatedUser.workExp || null),
          entranceTest: parsedAcademic.entranceTest || updatedUser.entranceTest || null,
          entranceScore: parsedAcademic.entranceScore || updatedUser.entranceScore || null,
          englishTest: parsedAcademic.englishTest || updatedUser.englishTest || null,
          englishScore: parsedAcademic.englishScore || updatedUser.englishScore || null,
        };
        const { data: existingAcad } = await this.db.from('UserAcademicProfile').select('id').eq('userId', uId).maybeSingle();
        if (existingAcad) {
          await this.db.from('UserAcademicProfile').update(academicProf).eq('userId', uId);
        } else {
          await this.db.from('UserAcademicProfile').insert(academicProf);
        }

        // 2. UserStudyPreference
        const studyPref = {
          userId: uId,
          goal: updatedUser.goal || null,
          studyDestination: studyDestination || updatedUser.studyDestination || null,
          courseName: updatedUser.courseName || null,
          targetUniversity: targetUniversity || updatedUser.targetUniversity || null,
          intakeSeason: intakeSeason || updatedUser.intakeSeason || null,
          admitStatus: updatedUser.admitStatus || null,
        };
        const { data: existingStudy } = await this.db.from('UserStudyPreference').select('id').eq('userId', uId).maybeSingle();
        if (existingStudy) {
          await this.db.from('UserStudyPreference').update(studyPref).eq('userId', uId);
        } else {
          await this.db.from('UserStudyPreference').insert(studyPref);
        }

        // 3. UserFinancialProfile
        const finProf = {
          userId: uId,
          budget: updatedUser.budget || null,
          pincode: pincode || updatedUser.pincode || null,
          loanAmount: updatedUser.loanAmount || null,
        };
        const { data: existingFin } = await this.db.from('UserFinancialProfile').select('id').eq('userId', uId).maybeSingle();
        if (existingFin) {
          await this.db.from('UserFinancialProfile').update(finProf).eq('userId', uId);
        } else {
          await this.db.from('UserFinancialProfile').insert(finProf);
        }
      }
    } catch (profErr: any) {
      console.warn(`[UsersService.updateUserDetails] Profile sync warning: ${profErr.message}`);
    }

    // Sync StaffProfile if staff member status/role fields provided
    if (updatedUser && (isOnLeave !== undefined || isResigned !== undefined || department !== undefined || designation !== undefined)) {
      try {
        const spUpdate: any = {};
        if (isOnLeave !== undefined) {
          spUpdate.isOnLeave = !!isOnLeave;
          spUpdate.isAvailable = !isOnLeave;
        }
        if (isResigned !== undefined && isResigned) {
          spUpdate.isAvailable = false;
        }
        if (designation) spUpdate.staffRole = designation;
        if (department) spUpdate.specialization = department;

        if (Object.keys(spUpdate).length > 0) {
          await this.db
            .from('StaffProfile')
            .update(spUpdate)
            .or(`linkedUserId.eq.${updatedUser.id},email.eq.${updatedUser.email}`);
        }
      } catch (e) {
        console.warn('[UsersService.updateUserDetails] Syncing StaffProfile warning:', e);
      }
    }

    // Upsert parents table rows for father, mother, coapplicant
    if (updatedUser && updatedUser.id) {
      // 1. Father
      const fName = fatherName || familyObj.fatherName || familyObj.father_name;
      const fAadhar = familyObj.fatherAadhar || familyObj.father_aadhar;
      const fPan = familyObj.fatherPan || familyObj.father_pan;
      if (fName || fAadhar || fPan) {
        await this.upsertParentRecord(updatedUser.id, 'father', {
          name: fName || undefined,
          aadharNumber: fAadhar || undefined,
          panNumber: fPan || undefined
        }).catch(() => {});
      }

      // 2. Mother
      const mName = motherName || familyObj.motherName || familyObj.mother_name;
      const mAadhar = familyObj.motherAadhar || familyObj.mother_aadhar;
      const mPan = familyObj.motherPan || familyObj.mother_pan;
      if (mName || mAadhar || mPan) {
        await this.upsertParentRecord(updatedUser.id, 'mother', {
          name: mName || undefined,
          aadharNumber: mAadhar || undefined,
          panNumber: mPan || undefined
        }).catch(() => {});
      }

      // 3. Co-applicant
      const cName = coAppObj.name || familyObj.coappName || familyObj.coApplicantName || familyObj.coapp_name;
      const cRelation = coAppObj.relation || familyObj.coappRelation || familyObj.coApplicantRelation;
      const cAadhar = coAppObj.aadharNumber || familyObj.coappAadhar || familyObj.coApplicantAadhar;
      const cPan = coAppObj.panNumber || familyObj.coappPan || familyObj.coApplicantPan;
      if (cName || cAadhar || cPan || cRelation) {
        await this.upsertParentRecord(updatedUser.id, 'coapplicant', {
          name: cName || undefined,
          relation: cRelation || undefined,
          aadharNumber: cAadhar || undefined,
          panNumber: cPan || undefined
        }).catch(() => {});
      }
    }

    // Sync to active LoanApplications for this user to keep their application profile details in sync
    try {
      if (updatedUser && updatedUser.id) {
        const appPayload: any = {};
        if (firstName !== undefined) appPayload.firstName = firstName;
        if (lastName !== undefined) appPayload.lastName = lastName;
        if (phoneNumber !== undefined) appPayload.phone = phoneNumber;
        if (dobDate !== null && dobDate !== undefined) appPayload.dateOfBirth = dobDate;
        if (targetUniversity !== undefined) appPayload.universityName = targetUniversity;
        if (studyDestination !== undefined) appPayload.country = studyDestination;
        if (fatherName || familyObj.fatherName) appPayload.fatherName = fatherName || familyObj.fatherName;
        if (motherName || familyObj.motherName) appPayload.motherName = motherName || familyObj.motherName;
        if (coAppObj.name || familyObj.coappName || familyObj.coApplicantName) appPayload.coApplicantName = coAppObj.name || familyObj.coappName || familyObj.coApplicantName;
        if (coAppObj.relation || familyObj.coappRelation || familyObj.coApplicantRelation) appPayload.coApplicantRelation = coAppObj.relation || familyObj.coappRelation || familyObj.coApplicantRelation;
        if (coAppObj.mobile || coAppObj.phone || familyObj.coappPhone || familyObj.coApplicantPhone) appPayload.coApplicantPhone = coAppObj.mobile || coAppObj.phone || familyObj.coappPhone || familyObj.coApplicantPhone;
        if (coAppObj.email || familyObj.coappEmail || familyObj.coApplicantEmail) appPayload.coApplicantEmail = coAppObj.email || familyObj.coappEmail || familyObj.coApplicantEmail;
        if (coAppObj.income || coAppObj.monthlyIncome || coAppObj.annualIncome || familyObj.coappIncome || familyObj.coApplicantIncome) {
          const rawInc = coAppObj.income || coAppObj.monthlyIncome || coAppObj.annualIncome || familyObj.coappIncome || familyObj.coApplicantIncome;
          const incNum = parseFloat(rawInc);
          if (!isNaN(incNum)) appPayload.coApplicantIncome = incNum;
        }
        if (appPayload.coApplicantName || appPayload.coApplicantPhone || appPayload.coApplicantEmail) {
          appPayload.hasCoApplicant = true;
        }
        if (bank !== undefined && bank !== null && bank !== '') appPayload.bank = bank;

        if (Object.keys(appPayload).length > 0) {
          await this.db
            .from('LoanApplication')
            .update(appPayload)
            .eq('userId', updatedUser.id);
        }
      }
    } catch (syncErr: any) {
      console.error(`[UsersService.updateUserDetails] Error syncing details to LoanApplication: ${syncErr.message}`);
    }

    if (email) this.clearCache(email);
    if (targetUser?.email) this.clearCache(targetUser.email);
    if (updatedUser?.email) this.clearCache(updatedUser.email);
    this.clearCache();

    if (updatedUser) {
      delete updatedUser.password;
      delete updatedUser.refreshToken;
    }

    return {
      ...updatedUser,
      family: familyObj,
      coApplicant: coAppObj,
      academic: parsedAcademic,
    };
  }

  async updateExtractedDetails(userId: string, details: any, docType?: string) {
    try {
      console.log(`[UsersService.updateExtractedDetails] Updating details for user: ${userId}`);

      const currentUser = await this.findById(userId);
      if (!currentUser) {
        console.warn(`[UsersService.updateExtractedDetails] User not found: ${userId}`);
        return { success: false, error: 'User not found' };
      }

      const payload: any = {};

      const compareAndSet = (currentVal: any, newVal: any, key: string) => {
        if (newVal === undefined || newVal === null) return;
        const cleanCurrent = String(currentVal || '').trim().toLowerCase();
        const cleanNew = String(newVal).trim().toLowerCase();
        if (!currentVal || cleanCurrent !== cleanNew) {
          payload[key] = newVal;
        }
      };

      if (details.documentVerified !== undefined) {
        if (currentUser.documentVerified !== details.documentVerified) {
          payload.documentVerified = details.documentVerified;
        }
      }

      let family = currentUser.family;
      if (typeof family === 'string') {
        try { family = JSON.parse(family); } catch { family = {}; }
      }
      if (!family || typeof family !== 'object') {
        family = {};
      }

      let coApplicant = currentUser.coApplicant;
      if (typeof coApplicant === 'string') {
        try { coApplicant = JSON.parse(coApplicant); } catch { coApplicant = {}; }
      }
      if (!coApplicant || typeof coApplicant !== 'object') {
        coApplicant = {};
      }

      const studentFirstName = (currentUser.firstName || '').trim().toLowerCase();
      const studentLastName = (currentUser.lastName || '').trim().toLowerCase();
      const studentFullName = `${studentFirstName} ${studentLastName}`.trim().toLowerCase();
      const passportOrigName = (family?.passportOriginalName || currentUser.passportOriginalName || '').trim().toLowerCase();
      const aadhaarOrigName = (family?.aadhaarOriginalName || currentUser.aadhaarOriginalName || '').trim().toLowerCase();

      const isInvalidName = (n?: string) => {
        if (!n || !n.trim()) return true;
        const lower = n.trim().toLowerCase();
        if (['mother', 'father', 'coapplicant', 'student', 'na', 'n/a', 'none', 'null', 'undefined', 'enter name'].includes(lower)) return true;
        if (studentFullName && studentFullName.length > 2 && (lower === studentFullName || (lower.includes(studentFullName) && lower.length <= studentFullName.length + 3))) return true;
        if (passportOrigName && passportOrigName.length > 2 && (lower === passportOrigName || (lower.includes(passportOrigName) && lower.length <= passportOrigName.length + 3))) return true;
        if (aadhaarOrigName && aadhaarOrigName.length > 2 && (lower === aadhaarOrigName || (lower.includes(aadhaarOrigName) && lower.length <= aadhaarOrigName.length + 3))) return true;
        if (studentFirstName && studentFirstName.length > 2 && lower === studentFirstName) return true;
        return false;
      };

      // Automatically extract and set details for father, mother, coapplicant, brother, sister, spouse, guarantor, and custom document relations
      let relation: string | null = null;
      const normalizedDocType = (docType || '').toLowerCase();

      if (normalizedDocType.startsWith('father_') || normalizedDocType.includes('father')) {
        relation = 'father';
      } else if (normalizedDocType.startsWith('mother_') || normalizedDocType.includes('mother')) {
        relation = 'mother';
      } else if (normalizedDocType.startsWith('brother_') || normalizedDocType.includes('brother')) {
        relation = 'brother';
      } else if (normalizedDocType.startsWith('sister_') || normalizedDocType.includes('sister')) {
        relation = 'sister';
      } else if (normalizedDocType.startsWith('spouse_') || normalizedDocType.includes('spouse')) {
        relation = 'spouse';
      } else if (normalizedDocType.startsWith('guarantor_') || normalizedDocType.includes('guarantor')) {
        relation = 'guarantor';
      } else if (normalizedDocType.startsWith('guardian_') || normalizedDocType.includes('guardian')) {
        relation = 'guardian';
      } else if (
        normalizedDocType.startsWith('coapplicant_') ||
        normalizedDocType.includes('coapplicant') ||
        normalizedDocType.includes('co_applicant')
      ) {
        relation = 'coapplicant';
      } else if (normalizedDocType.includes('_aadhar') || normalizedDocType.includes('_aadhaar') || normalizedDocType.includes('_pan')) {
        const parts = normalizedDocType.split('_');
        if (parts.length >= 2 && !['student', 'other', 'aadhar', 'aadhaar', 'pan', 'passport', 'id'].includes(parts[0])) {
          relation = parts[0];
        }
      }

      if (relation) {
        const isFather = relation === 'father';
        const isMother = relation === 'mother';

        const extractedName = isMother
          ? (details.full_name || details.fullName || details.holder_name || details.name || details.printed_name || details.mother_name || details.motherName || details.mother_full_name || extractFullNameFromOcrRaw(details, docType))
          : isFather
          ? (details.full_name || details.fullName || details.holder_name || details.name || details.printed_name || extractFullNameFromOcrRaw(details, docType))
          : (extractFullNameFromOcrRaw(details, docType) || details.full_name || details.fullName || details.name || details.holder_name || details.printed_name);

        const nameToSave = extractedName && typeof extractedName === 'string' && extractedName.trim() && !isInvalidName(extractedName) ? extractedName.trim() : undefined;

        // Clean Aadhar (12 digits) if present
        let aadharNum: string | undefined = undefined;
        const rawAadhar = details.aadhaar_number || details.aadhar_number || details.aadharNumber || details.aadhaar_no || details.aadhar_no || details.aadhar_num || (normalizedDocType.includes('aadhar') || normalizedDocType.includes('aadhaar') ? details.document_number || details.id_number : undefined);
        if (rawAadhar) {
          const cleanAadhar = String(rawAadhar).replace(/\D/g, '');
          if (cleanAadhar.length === 12) {
            aadharNum = cleanAadhar;
          } else if (String(rawAadhar).trim()) {
            aadharNum = String(rawAadhar).trim();
          }
        }

        // Clean PAN (10 chars uppercase) if present
        let panNum: string | undefined = undefined;
        const rawPan = details.pan_number || details.panNumber || details.pan_no || details.pan || details.pan_num || details.taxpayer_id || (normalizedDocType.includes('pan') && !normalizedDocType.includes('company') ? details.document_number || details.id_number : undefined);
        if (rawPan) {
          const cleanPan = String(rawPan).trim().toUpperCase();
          if (cleanPan.length === 10) {
            panNum = cleanPan;
          } else if (cleanPan) {
            panNum = cleanPan;
          }
        }

        if (!family.relatives || typeof family.relatives !== 'object') {
          family.relatives = {};
        }
        if (!family.relatives[relation] || typeof family.relatives[relation] !== 'object') {
          family.relatives[relation] = {};
        }

        let updated = false;

        if (relation === 'father') {
          if (nameToSave) { family.fatherName = nameToSave; updated = true; }
          if (aadharNum) { family.fatherAadhar = aadharNum; updated = true; }
          if (panNum) { family.fatherPan = panNum; updated = true; }
        } else if (relation === 'mother') {
          if (nameToSave) { family.motherName = nameToSave; updated = true; }
          if (aadharNum) { family.motherAadhar = aadharNum; updated = true; }
          if (panNum) { family.motherPan = panNum; updated = true; }
        } else if (relation === 'coapplicant') {
          if (nameToSave) { coApplicant.name = nameToSave; updated = true; }
          if (aadharNum) { coApplicant.aadhar = aadharNum; updated = true; }
          if (panNum) { coApplicant.pan = panNum; updated = true; }
        }

        if (nameToSave) { family.relatives[relation].name = nameToSave; updated = true; }
        if (aadharNum) { family.relatives[relation].aadharNumber = aadharNum; updated = true; }
        if (panNum) { family.relatives[relation].panNumber = panNum; updated = true; }

        if (updated) {
          payload.family = typeof currentUser.family === 'object' && currentUser.family !== null ? family : JSON.stringify(family);
          if (relation === 'coapplicant') {
            payload.coApplicant = typeof currentUser.coApplicant === 'object' && currentUser.coApplicant !== null ? coApplicant : JSON.stringify(coApplicant);
          }
        }

        const parentName = nameToSave || (relation === 'mother' ? family.motherName : relation === 'father' ? family.fatherName : relation === 'coapplicant' ? coApplicant.name : family.relatives[relation]?.name);
        const parentAadhar = aadharNum || (relation === 'mother' ? family.motherAadhar : relation === 'father' ? family.fatherAadhar : relation === 'coapplicant' ? coApplicant.aadhar : family.relatives[relation]?.aadharNumber);
        const parentPan = panNum || (relation === 'mother' ? family.motherPan : relation === 'father' ? family.fatherPan : relation === 'coapplicant' ? coApplicant.pan : family.relatives[relation]?.panNumber);

        await this.upsertParentRecord(userId, relation, {
          name: parentName,
          aadharNumber: parentAadhar,
          panNumber: parentPan,
        }).catch(err => {
          console.error(`[UsersService.updateExtractedDetails] Failed to upsert parent record for ${relation}:`, err.message);
        });

        if (nameToSave) {
          console.log(`[UsersService.updateExtractedDetails] Automatically updated name for ${docType}: ${nameToSave}`);
          try {
            const appUpdatePayload: any = {};
            if (relation === 'father') appUpdatePayload.fatherName = nameToSave;
            else if (relation === 'mother') appUpdatePayload.motherName = nameToSave;
            else if (relation === 'coapplicant') appUpdatePayload.coApplicantName = nameToSave;

            if (Object.keys(appUpdatePayload).length > 0) {
              await this.db
                .from('LoanApplication')
                .update(appUpdatePayload)
                .eq('userId', userId);
            }
          } catch (syncErr: any) {
            console.error(`[UsersService.updateExtractedDetails] Error syncing name to LoanApplication: ${syncErr.message}`);
          }
        }
      }

      // Automatically extract and set details from Passport documents (Student Name, DOB, Gender, Passport Number, Father Name, Mother Name)
      // Only process as student passport if it is NOT a parent/relative document
      if (!relation && normalizedDocType.includes('passport')) {
        const extFields = details.extractedFields || details.extracted_fields || details.extracted_data || details;
        const passportFather = details.father_name || details.fatherName || details.father_full_name || extFields.father_name || extFields.fatherName || extFields.father_full_name;
        const passportMother = details.mother_name || details.motherName || details.mother_full_name || extFields.mother_name || extFields.motherName || extFields.mother_full_name;
        const passportFull = details.full_name || details.fullName || extFields.full_name || extFields.fullName || (details.given_names ? `${details.given_names} ${details.surname || ''}`.trim() : extFields.given_names ? `${extFields.given_names} ${extFields.surname || ''}`.trim() : undefined);
        const passportNum = details.passport_number || details.passportNumber || details.passport_no || extFields.passport_number || extFields.passportNumber;
        const passportDob = details.dob || details.date_of_birth || details.dateOfBirth || extFields.dob || extFields.date_of_birth;
        const passportGender = details.gender || details.sex || extFields.gender || extFields.sex;

        let familyChanged = false;
        // Aadhaar was uploaded first — it is the locked anchor; passport cannot overwrite it
        const hasAadhaar = !!(family?.aadhaarOriginalName);

        // Always record the passport name for reference (used in cross-validation)
        if (passportFull && typeof passportFull === 'string' && passportFull.trim()) {
          const origName = passportFull.trim();
          family.passportOriginalName = origName;
          familyChanged = true;

          // Only anchor identity from Passport if Aadhaar was NOT already uploaded first
          if (!hasAadhaar) {
            family.identityAnchorDoc = 'passport';
            family.identityAnchorName = origName;
            const nameParts = origName.split(/\s+/);
            if (nameParts.length >= 1) {
              payload.firstName = nameParts[0];
              payload.lastName = nameParts.slice(1).join(' ') || nameParts[0];
              console.log(`[UsersService] Passport name anchored: firstName="${payload.firstName}", lastName="${payload.lastName}" (from "${origName}")`);
            }
          } else {
            console.log(`[UsersService] Aadhaar was uploaded first — Passport name recorded ("${origName}") but locked identity unchanged: "${family.aadhaarOriginalName}"`);
          }
        }

        // Auto-fill Father Name from Passport (only if Aadhaar hasn't already set it)
        if (passportFather && typeof passportFather === 'string' && passportFather.trim() && !isInvalidName(passportFather)) {
          const fName = passportFather.trim();
          if (!hasAadhaar || !family.fatherName) {
            family.fatherName = fName;
            familyChanged = true;
            this.upsertParentRecord(userId, 'father', { name: fName }).catch(() => {});
            try {
              this.db.from('LoanApplication').update({ fatherName: fName }).eq('userId', userId).then(() => {});
            } catch {}
          }
        }

        // Auto-fill Mother Name from Passport (only if Aadhaar hasn't already set it)
        if (passportMother && typeof passportMother === 'string' && passportMother.trim() && !isInvalidName(passportMother)) {
          const mName = passportMother.trim();
          if (!hasAadhaar || !family.motherName) {
            family.motherName = mName;
            familyChanged = true;
            this.upsertParentRecord(userId, 'mother', { name: mName }).catch(() => {});
            try {
              this.db.from('LoanApplication').update({ motherName: mName }).eq('userId', userId).then(() => {});
            } catch {}
          }
        }

        // Auto-fill DOB & Gender & Passport Number & Dates
        const passportIssueDate = details.date_of_issue || details.issue_date || details.passport_issue_date || extFields.date_of_issue || extFields.issue_date;
        const passportExpiryDate = details.date_of_expiry || details.expiry_date || details.passport_expiry || extFields.date_of_expiry || extFields.expiry_date;
        const passportIssueCountry = details.issue_country || details.country_of_issue || extFields.issue_country || 'India';
        const passportBirthCity = details.birth_city || details.place_of_birth || extFields.birth_city || extFields.place_of_birth;
        const passportBirthCountry = details.birth_country || details.country_of_birth || extFields.birth_country || 'India';

        if (passportDob) {
          payload.dateOfBirth = passportDob;
        }
        if (passportGender) {
          const g = String(passportGender).toLowerCase().trim();
          payload.gender = g.startsWith('m') ? 'Male' : g.startsWith('f') ? 'Female' : passportGender;
        }
        if (passportNum) {
          payload.passportNumber = passportNum;
        }

        family.passport = {
          number: passportNum || null,
          passportNumber: passportNum || null,
          fullName: passportFull || null,
          full_name: passportFull || null,
          issueDate: passportIssueDate || null,
          passportIssueDate: passportIssueDate || null,
          expiryDate: passportExpiryDate || null,
          passportExpiryDate: passportExpiryDate || null,
          issueCountry: passportIssueCountry || 'India',
          passportIssueCountry: passportIssueCountry || 'India',
          birthCity: passportBirthCity || null,
          passportBirthCity: passportBirthCity || null,
          birthCountry: passportBirthCountry || 'India',
          passportBirthCountry: passportBirthCountry || 'India',
        };
        familyChanged = true;

        if (familyChanged) {
          payload.family = typeof currentUser.family === 'object' && currentUser.family !== null ? family : JSON.stringify(family);
        }

        // Sync Passport details directly to LoanApplication
        // Only sync name/family fields if Aadhaar was NOT the first-uploaded identity doc
        try {
          const loanAppSync: any = {};
          if (!hasAadhaar) {
            if (payload.firstName) loanAppSync.firstName = payload.firstName;
            if (payload.lastName) loanAppSync.lastName = payload.lastName;
            if (passportFather && !isInvalidName(passportFather) && (!family.fatherName || !hasAadhaar)) loanAppSync.fatherName = passportFather.trim();
            if (passportMother && !isInvalidName(passportMother) && (!family.motherName || !hasAadhaar)) loanAppSync.motherName = passportMother.trim();
          }
          if (passportGender) {
            const g = String(passportGender).toLowerCase().trim();
            loanAppSync.gender = g.startsWith('m') ? 'Male' : g.startsWith('f') ? 'Female' : passportGender;
          }
          if (passportDob) {
            const parsedDob = this.parseDate(passportDob);
            if (parsedDob) loanAppSync.dateOfBirth = parsedDob;
          }

          if (Object.keys(loanAppSync).length > 0) {
            await this.db.from('LoanApplication').update(loanAppSync).eq('userId', userId);
            console.log(`[UsersService.updateExtractedDetails] Auto-filled Passport details to LoanApplication for user: ${userId}`);
          }
        } catch (syncErr: any) {
          console.error(`[UsersService.updateExtractedDetails] Error syncing Passport fields to LoanApplication: ${syncErr.message}`);
        }
      }

      // Automatically extract and set details from Student Aadhaar documents (when no Passport exists yet)
      const isStudentAadhaar = !relation && (normalizedDocType.includes('aadhar') || normalizedDocType.includes('aadhaar') || normalizedDocType.includes('national_id'));
      if (isStudentAadhaar) {
        const extFields = details.extractedFields || details.extracted_fields || details.extracted_data || details;
        const aadhaarFull = details.full_name || details.fullName || details.name || extFields.full_name || extFields.fullName || extFields.name;
        const aadhaarNum = details.aadhaar_number || details.aadhar_number || details.id_number || extFields.aadhaar_number || extFields.aadhar_number || extFields.id_number;
        const aadhaarDob = details.dob || details.date_of_birth || details.dateOfBirth || extFields.dob || extFields.date_of_birth;
        const aadhaarGender = details.gender || details.sex || extFields.gender || extFields.sex;

        const rawAadhaarFather = details.father_name || details.fatherName || details.father_full_name ||
          details.care_of || details.c_o || details.guardian_name ||
          extFields.father_name || extFields.fatherName || extFields.father_full_name ||
          extFields.care_of || extFields.c_o || extFields.guardian_name;
        let aadhaarFather: string | undefined = undefined;
        if (rawAadhaarFather && typeof rawAadhaarFather === 'string') {
          const cleanF = rawAadhaarFather.replace(/^(c\/o|s\/o|d\/o|w\/o|care\s+of|son\s+of|daughter\s+of|wife\s+of)\s*[:\-\.]?\s*/i, '').trim();
          if (cleanF && !isInvalidName(cleanF)) aadhaarFather = cleanF;
        }

        const rawAadhaarMother = details.mother_name || details.motherName || details.mother_full_name ||
          extFields.mother_name || extFields.motherName || extFields.mother_full_name;
        let aadhaarMother: string | undefined = undefined;
        if (rawAadhaarMother && typeof rawAadhaarMother === 'string') {
          const cleanM = rawAadhaarMother.trim();
          if (cleanM && !isInvalidName(cleanM)) aadhaarMother = cleanM;
        }

        const rawAddress = details.address || extFields.address;
        let aadhaarAddress: string | undefined = undefined;
        let aadhaarPincode: string | undefined = details.pin_code || details.pincode || extFields.pin_code || extFields.pincode;
        if (typeof rawAddress === 'string' && rawAddress.trim()) {
          aadhaarAddress = rawAddress.trim();
        } else if (rawAddress && typeof rawAddress === 'object') {
          const parts = [
            rawAddress.house_details || rawAddress.house,
            rawAddress.area || rawAddress.street,
            rawAddress.landmark,
            rawAddress.mandal || rawAddress.city || rawAddress.district,
            rawAddress.state,
            rawAddress.pincode
          ].filter(Boolean);
          if (parts.length > 0) aadhaarAddress = parts.join(', ');
          if (!aadhaarPincode && rawAddress.pincode) aadhaarPincode = rawAddress.pincode;
        }

        const hasPassport = !!(family?.passportOriginalName);
        let familyChanged = false;

        const cleanNum = aadhaarNum ? String(aadhaarNum).replace(/\D/g, '') : null;
        if (cleanNum && cleanNum.length === 12 && !currentUser.aadhaarNumber) {
          payload.aadhaarNumber = cleanNum;
        }

        if (aadhaarFull && typeof aadhaarFull === 'string' && aadhaarFull.trim()) {
          const cleanAadhaarName = aadhaarFull.trim();
          family.aadhaarOriginalName = cleanAadhaarName;
          family.nameAsInAadhaar = cleanAadhaarName;
          familyChanged = true;

          // If no passport has been uploaded yet, Aadhaar is the authoritative source for student name
          if (!hasPassport) {
            family.identityAnchorDoc = 'aadhaar';
            family.identityAnchorName = cleanAadhaarName;
            const nameParts = cleanAadhaarName.split(/\s+/);
            if (nameParts.length >= 1) {
              payload.firstName = nameParts[0];
              payload.lastName = nameParts.slice(1).join(' ') || nameParts[0];
              console.log(`[UsersService] Aadhaar name anchored: firstName="${payload.firstName}", lastName="${payload.lastName}" (from "${cleanAadhaarName}")`);
            }
          }
        }

        // If no passport uploaded yet, set father name from Aadhaar
        if (!hasPassport && aadhaarFather) {
          family.fatherName = aadhaarFather;
          familyChanged = true;
          this.upsertParentRecord(userId, 'father', { name: aadhaarFather }).catch(() => {});
          try {
            this.db.from('LoanApplication').update({ fatherName: aadhaarFather }).eq('userId', userId).then(() => {});
          } catch {}
        }

        // If no passport uploaded yet, set mother name from Aadhaar
        if (!hasPassport && aadhaarMother) {
          family.motherName = aadhaarMother;
          familyChanged = true;
          this.upsertParentRecord(userId, 'mother', { name: aadhaarMother }).catch(() => {});
          try {
            this.db.from('LoanApplication').update({ motherName: aadhaarMother }).eq('userId', userId).then(() => {});
          } catch {}
        }

        if (aadhaarDob && !currentUser.dateOfBirth && !hasPassport) {
          payload.dateOfBirth = aadhaarDob;
        }
        if (aadhaarGender && !currentUser.gender && !hasPassport) {
          const g = String(aadhaarGender).toLowerCase().trim();
          payload.gender = g.startsWith('m') ? 'Male' : g.startsWith('f') ? 'Female' : aadhaarGender;
        }
        if (aadhaarAddress && !hasPassport) {
          payload.permanentAddress = aadhaarAddress;
        }
        if (aadhaarPincode && !hasPassport) {
          payload.pincode = String(aadhaarPincode).replace(/\D/g, '').slice(0, 6);
        }

        family.aadhaar = {
          number: cleanNum || null,
          aadhaarNumber: cleanNum || null,
          fullName: aadhaarFull || family.aadhaarOriginalName || null,
          fatherName: aadhaarFather || null,
          motherName: aadhaarMother || null,
          dob: aadhaarDob || null,
          gender: payload.gender || null,
          address: aadhaarAddress || null,
          pincode: aadhaarPincode || null,
        };
        familyChanged = true;

        if (familyChanged) {
          payload.family = typeof currentUser.family === 'object' && currentUser.family !== null ? family : JSON.stringify(family);
        }

        // Sync Aadhaar details directly to LoanApplication (when no passport exists yet)
        try {
          const loanAppSync: any = {};
          if (!hasPassport) {
            if (payload.firstName) loanAppSync.firstName = payload.firstName;
            if (payload.lastName) loanAppSync.lastName = payload.lastName;
            if (aadhaarFather) loanAppSync.fatherName = aadhaarFather;
            if (aadhaarMother) loanAppSync.motherName = aadhaarMother;
            if (aadhaarDob) {
              const parsedDob = this.parseDate(aadhaarDob);
              if (parsedDob) loanAppSync.dateOfBirth = parsedDob;
            }
            if (payload.gender) loanAppSync.gender = payload.gender;
            if (aadhaarAddress) loanAppSync.address = aadhaarAddress;
            if (aadhaarPincode) loanAppSync.pincode = String(aadhaarPincode).replace(/\D/g, '').slice(0, 6);
          }

          if (Object.keys(loanAppSync).length > 0) {
            await this.db.from('LoanApplication').update(loanAppSync).eq('userId', userId);
            console.log(`[UsersService.updateExtractedDetails] Auto-filled Aadhaar details to LoanApplication for user: ${userId}`);
          }
        } catch (syncErr: any) {
          console.error(`[UsersService.updateExtractedDetails] Error syncing Aadhaar fields to LoanApplication: ${syncErr.message}`);
        }
      }

      // Automatically sync gender if present on student's uploaded documents (like Passport or Aadhaar)
      if (!relation) {
        const rawGender = details.gender || details.sex;
        if (rawGender) {
          const g = String(rawGender).toLowerCase().trim();
          const genderVal = g.startsWith('m') ? 'Male' : g.startsWith('f') ? 'Female' : rawGender;

          try {
            await this.db
              .from('LoanApplication')
              .update({ gender: genderVal })
              .eq('userId', userId)
              .neq('status', 'cancelled');
            console.log(`[UsersService.updateExtractedDetails] Automatically updated student gender to ${genderVal} on LoanApplication for user: ${userId}`);
          } catch (syncErr: any) {
            console.error(`[UsersService.updateExtractedDetails] Error syncing student gender to LoanApplication: ${syncErr.message}`);
          }
        }
      }

      // We no longer automatically fill firstName, lastName, dob, phone, aadhaar, pan, etc.,
      // directly on document upload. The Staff Dashboard manually handles autofill
      // by sending a PUT request after reviewing the OCR data.

      // Automatically update academic profile (10th, 12th, UG/Graduation) on document upload
      if (
        normalizedDocType.includes('marksheet') ||
        normalizedDocType.includes('ug') ||
        normalizedDocType.includes('degree') ||
        normalizedDocType.includes('graduation') ||
        normalizedDocType.includes('bachelor') ||
        normalizedDocType.includes('undergrad') ||
        normalizedDocType.includes('ssc') ||
        normalizedDocType.includes('hsc') ||
        normalizedDocType.includes('10th') ||
        normalizedDocType.includes('12th') ||
        normalizedDocType.includes('inter') ||
        normalizedDocType.includes('grade')
      ) {
        const inst = details.institution || details.university || details.college_name || details.institution_name || details.university_name || details.school_name || details.school || details.college || details.awarding_body || details.board_or_university || details.institute || details.examining_body || details.degree_college;
        const board = details.board_name || details.board || details.board_or_university || details.examining_body || details.council || details.authority;
        const year = details.examination_month_year || details.year_of_passing || details.passing_year || details.exam_period || details.end_date || details.year;
        const rollNum = details.roll_number || details.registration_number || details.hall_ticket_number || details.hall_ticket || details.certificate_number;
        const rawScore = details.percentage || details.overall_percentage || details.marks_percentage || details.aggregate_percentage || details.score || details.gpa || details.cgpa || details.overall_gpa || details.overall_cgpa || details.total_percentage || details.grade || details.marks || details.obtained_marks;
        const secured = details.total_marks_secured || details.marks_secured || details.marks_obtained || details.obtained_marks || details.secured_marks || details.total_marks || details.aggregate_marks || details.grand_total;
        const max = details.total_marks_maximum || details.maximum_marks || details.max_marks || details.total_max || details.out_of || details.max;

        let computedPercentage: string | undefined = undefined;
        if (rawScore != null && rawScore !== '') {
          const numScore = parseFloat(String(rawScore).replace(/[^\d.]/g, ''));
          if (!isNaN(numScore)) {
            if (numScore <= 10 && numScore > 0) {
              computedPercentage = String(Math.round(numScore * 9.5 * 10) / 10);
            } else if (numScore <= 100 && numScore > 0) {
              computedPercentage = String(Math.round(numScore * 10) / 10);
            } else if (numScore > 100) {
              // rawScore was entered as secured marks (e.g. 850)
              const inferredMax = numScore <= 500 ? 500 : numScore <= 600 ? 600 : 1000;
              computedPercentage = String(Math.round((numScore / inferredMax) * 100 * 10) / 10);
            }
          }
        }
        if (!computedPercentage && secured != null && secured !== '') {
          const secNum = parseFloat(String(secured).replace(/[^\d.]/g, ''));
          let maxNum = max != null && max !== '' ? parseFloat(String(max).replace(/[^\d.]/g, '')) : NaN;
          if (!isNaN(secNum) && secNum > 0) {
            if (isNaN(maxNum) || maxNum <= 0) {
              if (secNum <= 100) {
                computedPercentage = String(Math.round(secNum * 10) / 10);
              } else {
                maxNum = secNum <= 500 ? 500 : secNum <= 600 ? 600 : 1000;
                computedPercentage = String(Math.round((secNum / maxNum) * 100 * 10) / 10);
              }
            } else {
              computedPercentage = String(Math.round((secNum / maxNum) * 100 * 10) / 10);
            }
          }
        }

        const score = computedPercentage || (rawScore ? String(rawScore) : undefined);

        let academic = currentUser.academic;
        if (typeof academic === 'string') {
          try { academic = JSON.parse(academic); } catch { academic = {}; }
        }
        if (!academic || typeof academic !== 'object') academic = {};

        let academicUpdated = false;

        if (
          normalizedDocType.includes('ug') ||
          normalizedDocType.includes('degree') ||
          normalizedDocType.includes('graduation') ||
          normalizedDocType.includes('bachelor') ||
          normalizedDocType.includes('undergrad')
        ) {
          if (!academic.ug) academic.ug = {};
          if (inst) { academic.ug.institute = inst; academicUpdated = true; payload.bachelorsDegree = inst; }
          if (score) { academic.ug.percentage = String(score); academicUpdated = true; }
          if (board) { academic.ug.university = board; academicUpdated = true; }
          if (year) { academic.ug.passingYear = year; academicUpdated = true; }
          if (rollNum) { academic.ug.rollNumber = rollNum; academicUpdated = true; }
        } else if (normalizedDocType.includes('10th') || normalizedDocType.includes('ssc') || normalizedDocType.includes('marksheet_10') || normalizedDocType.includes('grade_10') || normalizedDocType.includes('grade10')) {
          if (!academic.ssc) academic.ssc = {};
          if (inst) { academic.ssc.institute = inst; academic.ssc.school = inst; academicUpdated = true; }
          if (score) { academic.ssc.percentage = String(score); academicUpdated = true; }
          if (board) { academic.ssc.board = board; academicUpdated = true; }
          if (year) { academic.ssc.passingYear = year; academicUpdated = true; }
          if (rollNum) { academic.ssc.rollNumber = rollNum; academicUpdated = true; }
          if (secured) { academic.ssc.totalMarksSecured = String(secured); academicUpdated = true; }
          if (max) { academic.ssc.totalMarksMaximum = String(max); academicUpdated = true; }

          // Mirror 10th alias keys
          academic['10th'] = { ...academic.ssc };
          academic.marksheet_10 = { ...academic.ssc };
        } else if (
          normalizedDocType.includes('12th') ||
          normalizedDocType.includes('hsc') ||
          normalizedDocType.includes('marksheet_12') ||
          normalizedDocType.includes('intermediate') ||
          normalizedDocType.includes('inter') ||
          normalizedDocType.includes('diploma') ||
          normalizedDocType.includes('puc') ||
          normalizedDocType.includes('plus2') ||
          normalizedDocType.includes('plus_two') ||
          normalizedDocType.includes('grade_12') ||
          normalizedDocType.includes('grade12')
        ) {
          if (!academic.hsc) academic.hsc = {};
          if (inst) { academic.hsc.institute = inst; academic.hsc.school = inst; academic.hsc.college = inst; academicUpdated = true; }
          if (score) { academic.hsc.percentage = String(score); academic.hsc.score = String(score); academicUpdated = true; }
          if (board) { academic.hsc.board = board; academicUpdated = true; }
          if (year) { academic.hsc.passingYear = year; academic.hsc.year = year; academicUpdated = true; }
          if (rollNum) { academic.hsc.rollNumber = rollNum; academic.hsc.hallTicket = rollNum; academic.hsc.hallTicketNumber = rollNum; academicUpdated = true; }
          if (secured) { academic.hsc.totalMarksSecured = String(secured); academicUpdated = true; }
          if (max) { academic.hsc.totalMarksMaximum = String(max); academicUpdated = true; }

          // Mirror intermediate/12th alias keys
          academic.intermediate = { ...academic.hsc };
          academic['12th'] = { ...academic.hsc };
          academic.marksheet_12 = { ...academic.hsc };
          academic.grade12 = { ...academic.hsc };
          academic.inter = { ...academic.hsc };
        }

        if (academicUpdated) {
          let fam = currentUser.family;
          if (typeof fam === 'string') {
            try { fam = JSON.parse(fam); } catch { fam = {}; }
          }
          if (!fam || typeof fam !== 'object') fam = {};
          fam.academic = academic;
          payload.family = typeof currentUser.family === 'object' && currentUser.family !== null ? fam : JSON.stringify(fam);
          payload.academic = typeof currentUser.academic === 'object' && currentUser.academic !== null ? academic : JSON.stringify(academic);

          // Sync to UserAcademicProfile
          try {
            const ugInst = academic.ug?.institute || payload.bachelorsDegree || null;
            const ugScore = academic.ug?.percentage ? parseFloat(academic.ug.percentage) : null;
            const interBoard = academic.hsc?.board || academic.intermediate?.board || null;
            const interInst = academic.hsc?.institute || academic.intermediate?.institute || null;
            const interScore = academic.hsc?.percentage ? parseFloat(academic.hsc.percentage) : null;

            await this.db.from('UserAcademicProfile').upsert({
              userId,
              bachelorsDegree: ugInst,
              gpa: ugScore,
              twelfthBoard: interBoard,
              twelfthSchool: interInst,
              twelfthPercentage: interScore,
              updatedAt: new Date().toISOString()
            }, { onConflict: 'userId' });
          } catch (_) {}
        }
      }

      if (Object.keys(payload).length === 0) {
        console.log('[UsersService.updateExtractedDetails] No fields to update.');
        return { success: true };
      }

      const safePayload = sanitizeUserPayload(payload);

      let data: any = null;
      if (Object.keys(safePayload).length > 0) {
        const { data: updatedData, error } = await this.db
          .from('User')
          .update(safePayload)
          .eq('id', userId)
          .select()
          .single();

        if (error) {
          console.warn(`[UsersService.updateExtractedDetails] Warning updating User table: ${error.message}`);
        } else {
          data = updatedData;
        }
      }

      return { success: true, data };
    } catch (e: any) {
      console.error(`[UsersService.updateExtractedDetails] Failed to update user details: ${e.message}`);
      // Return success anyway so the document upload isn't considered a failure
      return { success: false, error: e.message };
    }
  }

  async updateRefreshToken(email: string, refreshToken: string | null) {
    const payload: Record<string, any> = { refreshToken };
    if (refreshToken) {
      payload.last_login_at = new Date().toISOString();
    }

    let { data, error } = await this.db
      .from('User')
      .update(payload)
      .eq('email', email)
      .select()
      .single();

    if (error && (error.code === 'PGRST204' || String(error.message || '').includes('last_login_at'))) {
      const retry = await this.db
        .from('User')
        .update({ refreshToken })
        .eq('email', email)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    this.clearCache(email);
    return data;
  }

  async updateUserRole(email: string, role: 'admin' | 'user' | 'staff' | 'super_admin' | 'agent' | 'bank' | 'student') {
    // If changing to staff role, generate a staff ID if not already present
    let updatePayload: any = { role };

    if (role === 'staff') {
      // Check if user already has a staff ID
      const existingUser = await this.findOne(email);
      if (existingUser && !existingUser.staffId) {
        // Generate new staff ID only if they don't have one
        updatePayload.staffId = await this.generateSequentialStaffId();
        console.log(`[UsersService.updateUserRole] Generated staff ID for ${email}: ${updatePayload.staffId}`);
      }
    }

    const { data, error } = await this.db
      .from('User')
      .update(updatePayload)
      .eq('email', email)
      .select()
      .single();

    if (error) {
      // If staffId column isn't in schema cache, retry without it
      if (error.code === 'PGRST204' && updatePayload.staffId) {
        console.warn(`[UsersService.updateUserRole] staffId column not in schema cache — retrying without staffId`);
        const { staffId: _removed, ...payloadWithoutStaffId } = updatePayload;
        const { data: retryData, error: retryError } = await this.db
          .from('User')
          .update(payloadWithoutStaffId)
          .eq('email', email)
          .select()
          .single();
        if (retryError) throw retryError;
        this.clearCache(email);
        return retryData;
      }
      throw error;
    }
    let updatedUser = data;

    if (role === 'staff' || role === 'admin' || role === 'super_admin') {
      try {
        const u = updatedUser || (await this.findOne(email));
        if (u && u.id) {
          const { data: existingProfile } = await this.db
            .from('StaffProfile')
            .select('id')
            .eq('linkedUserId', u.id)
            .maybeSingle();

          if (!existingProfile) {
            await this.db.from('StaffProfile').insert({
              linkedUserId: u.id,
              email: u.email,
              assignedStaffId: u.id,
              bankStatus: 'NOT_SENT',
              updatedAt: new Date().toISOString(),
            });
            console.log(`[UsersService.updateUserRole] Created StaffProfile for ${email}`);
          }
        }
      } catch (profileErr: any) {
        console.error(`[UsersService.updateUserRole] StaffProfile creation error: ${profileErr.message}`);
      }
    }

    this.clearCache(email);
    return updatedUser;
  }

  private isCountryUniversityMismatch(selectedCountry: string | null | undefined, universityName: string | null | undefined): { isMismatch: boolean; detectedCountry?: string } {
    if (!selectedCountry || !universityName) return { isMismatch: false };

    const normalizeCountry = (c: string) => {
      const low = (c || '').toLowerCase().trim();
      if (low.includes('usa') || low.includes('united states') || low.includes('america')) return 'USA';
      if (low.includes('uk') || low.includes('united kingdom') || low.includes('britain') || low.includes('england') || low.includes('scotland') || low.includes('wales')) return 'UK';
      if (low.includes('canada')) return 'Canada';
      if (low.includes('australia')) return 'Australia';
      if (low.includes('germany') || low.includes('deutschland')) return 'Germany';
      if (low.includes('ireland')) return 'Ireland';
      if (low.includes('new zealand')) return 'New Zealand';
      if (low.includes('france')) return 'France';
      if (low.includes('singapore')) return 'Singapore';
      if (low.includes('india')) return 'India';
      return c.trim();
    };

    const normTargetCountry = normalizeCountry(selectedCountry);
    const uni = universityName.toLowerCase().trim();

    const KNOWN_UNIVERSITIES: { country: string; keywords: string[] }[] = [
      {
        country: 'USA',
        keywords: [
          'harvard', 'stanford', 'mit', 'massachusetts institute of technology', 'columbia university',
          'nyu', 'new york university', 'cornell', 'yale', 'princeton', 'ucla', 'uc berkeley',
          'northeastern university', 'usc', 'university of southern california', 'carnegie mellon',
          'purdue', 'texas a&m', 'university of texas', 'georgia tech', 'penn state', 'northwestern',
          'johns hopkins', 'duke', 'chicago', 'arizona state', 'boston university'
        ],
      },
      {
        country: 'UK',
        keywords: [
          'oxford', 'cambridge', 'imperial college', 'ucl', 'university college london',
          'king\'s college london', 'kcl', 'university of edinburgh', 'university of manchester',
          'warwick', 'bristol', 'glasgow', 'birmingham', 'leeds', 'sheffield', 'nottingham'
        ],
      },
      {
        country: 'Canada',
        keywords: [
          'university of toronto', 'ubc', 'university of british columbia', 'mcgill',
          'waterloo', 'mcmaster', 'university of alberta', 'western university', 'simon fraser',
          'concordia', 'york university'
        ],
      },
      {
        country: 'Australia',
        keywords: [
          'university of melbourne', 'university of sydney', 'unsw', 'university of new south wales',
          'monash', 'university of queensland', 'anu', 'australian national university',
          'western australia', 'adelaide'
        ],
      },
      {
        country: 'Germany',
        keywords: [
          'tum', 'technical university of munich', 'lmu munich', 'rwth aachen',
          'heidelberg university', 'hu berlin', 'humboldt', 'free university of berlin',
          'university of stuttgart', 'tu darmstadt', 'tu dresden', 'bonn', 'karlsruhe'
        ],
      },
      {
        country: 'Ireland',
        keywords: [
          'trinity college dublin', 'tcd', 'university college dublin', 'ucd',
          'university of galway', 'university of limerick', 'dcu', 'dublin city university'
        ],
      },
    ];

    for (const group of KNOWN_UNIVERSITIES) {
      if (group.keywords.some(kw => uni.includes(kw))) {
        if (group.country !== normTargetCountry) {
          return { isMismatch: true, detectedCountry: group.country };
        }
      }
    }

    return { isMismatch: false };
  }

  private async validateApplicationConstraints(userId: string, bank: string | null | undefined, country: string | null | undefined, universityName: string | null | undefined, isStaffOrAdmin: boolean = false) {
    const { data: existingApps, error } = await this.db
      .from('LoanApplication')
      .select('id, bank, country, universityName, status')
      .eq('userId', userId)
      .neq('status', 'cancelled')
      .neq('status', 'rejected');

    if (error) throw error;

    // Limit to 1 active application per student (bypassed for Staff/Admin)
    if (!isStaffOrAdmin && existingApps && existingApps.length >= 1) {
      throw new BadRequestException('Only 1 active loan application is permitted per student. You already have an application in progress.');
    }

    // Check Country vs. University matching constraint
    const mismatch = this.isCountryUniversityMismatch(country, universityName);
    if (mismatch.isMismatch) {
      throw new BadRequestException(
        `Validation Error: "${universityName}" is located in ${mismatch.detectedCountry}, which does not match your selected destination country (${country}). Please select a university in ${country} or update the destination country.`
      );
    }
  }

  // Loan Application Methods
  async createLoanApplication(
    userId: string,
    data: {
      bank?: string;
      loanType: string;
      amount: number;
      purpose?: string;
      courseType?: string;
      courseName?: string;
      program?: string;
      programFocus?: string;
      country?: string;
      university?: string;
      universityName?: string;
      targetUniversity?: string;
      annualFee?: string;
      livingCost?: string;
      hasCoApplicant?: boolean;
      coApplicant?: string;
      coApplicantName?: string;
      coApplicantPhone?: string;
      coApplicantEmail?: string;
      coApplicantRelation?: string;
      coApplicantIncome?: string | number;
      income?: string;
      hasCollateral?: boolean;
      collateral?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
      dateOfBirth?: string;
      address?: string;
      notes?: string;
      intakeSeason?: string;
      pincode?: string;
      city?: string;
      state?: string;
      admissionStatus?: string;
      status?: string;
      applicationNumber?: string;
    },
    isStaffOrAdmin: boolean = false,
  ) {
    const universityName = data.universityName || data.targetUniversity || data.university || null;
    const country = data.country || null;
    const bank = data.bank || null;

    await this.validateApplicationConstraints(userId, bank, country, universityName, isStaffOrAdmin);

    const courseName = data.courseName || data.programFocus || data.program || data.courseType || null;
    const now = new Date().toISOString();

    // Calculate estimated completion (14 days from now)
    const estimatedCompletionAt = new Date();
    estimatedCompletionAt.setDate(estimatedCompletionAt.getDate() + 14);

    // Do NOT generate VL-APP- number on initial student application creation.
    // The application number is generated only when staff submits/transmits the application to a partner bank.
    const isSubmittedToBank = (data.status === 'submitted_to_bank' || data.status === 'routed_multiparty');
    const applicationNumber = isSubmittedToBank
      ? (data.applicationNumber || await this.generateApplicationNumber())
      : (data.applicationNumber || null);

    const insertPayload: any = {
      id: randomUUID(),
      userId,
      applicationNumber,
      bank: data.bank,
      loanType: data.loanType,
      amount: data.amount,
      purpose: data.purpose || null,
      universityName,
      country: data.country || null,
      courseName,
      firstName: data.firstName || null,
      lastName: data.lastName || null,
      email: data.email || null,
      phone: data.phone || null,
      dateOfBirth: this.parseDate(data.dateOfBirth),

      address: data.address || null,
      pincode: data.pincode || null,
      city: data.city || null,
      state: data.state || null,
      hasCoApplicant: !!data.coApplicant && data.coApplicant !== 'none',
      coApplicantName: data.coApplicantName || null,
      coApplicantRelation: data.coApplicantRelation || (data.coApplicant !== 'none' ? data.coApplicant : null),
      coApplicantPhone: data.coApplicantPhone || null,
      coApplicantEmail: data.coApplicantEmail || null,
      coApplicantIncome: data.income ? parseFloat(data.income) : (data.coApplicantIncome ? parseFloat(String(data.coApplicantIncome)) : null),
      hasCollateral: !!data.collateral && data.collateral !== 'no',
      collateralType: data.collateral !== 'no' ? data.collateral : null,
      remarks: data.notes || null,
      status: 'submitted',
      stage: 'application_submitted',
      progress: 10,
      submittedAt: now,
      estimatedCompletionAt: estimatedCompletionAt.toISOString(),
      updatedAt: now,
    };

    const { data: application, error } = await this.db
      .from('LoanApplication')
      .insert(insertPayload)
      .select('*, user:User!userId(id, email, firstName, lastName, tests)')
      .single();

    if (error) throw error;

    // Log complete application lead details to separate ApplyLoan table
    try {
      console.log(`[UsersService] Logging details to separate ApplyLoan table for application id=${insertPayload.id}`);
      await this.db
        .from('ApplyLoan')
        .insert({
          userId,
          bank: data.bank || null,
          loanType: data.loanType || null,
          amount: data.amount || null,
          courseType: data.courseType || null,
          country: data.country || null,
          university: data.university || null,
          annualFee: data.annualFee ? parseFloat(String(data.annualFee).replace(/,/g, '')) : null,
          livingCost: data.livingCost ? parseFloat(String(data.livingCost).replace(/,/g, '')) : null,
          coApplicant: data.coApplicant || null,
          income: data.income ? parseFloat(String(data.income).replace(/,/g, '')) : null,
          collateral: data.collateral || null,
          firstName: data.firstName || null,
          lastName: data.lastName || null,
          email: data.email || null,
          phone: data.phone || null,
          dateOfBirth: data.dateOfBirth || null,
          address: data.address || null,
          pincode: data.pincode || null,
          notes: data.notes || null,
          admissionStatus: data.admissionStatus || null,
          intakeSeason: data.intakeSeason || null,
          createdAt: now,
          updatedAt: now,
        });
    } catch (dbErr) {
      console.error('Failed to log to separate ApplyLoan table:', dbErr);
    }

    // Sync target intake and destination to User profile
    if (userId && (data.intakeSeason || data.country)) {
      try {
        await this.db
          .from('User')
          .update({
            ...(data.intakeSeason ? { intakeSeason: data.intakeSeason } : {}),
            ...(data.country ? { studyDestination: data.country } : {}),
          })
          .eq('id', userId);
      } catch (err) {
        console.error('Failed to sync target intake/destination to User profile in createLoanApplication:', err);
      }
    }

    // Immediate Auto-assignment via AssignmentService
    if (this.assignmentService) {
      try {
        const assignRes = await this.assignmentService.assignLoan(application.id, 'mobile_api_auto_assign');
        console.log(`[UsersService] Direct auto-assignment result for application ${application.id}:`, assignRes);
        if (assignRes?.assignedStaffId) {
          application.assignedStaffId = assignRes.assignedStaffId;
        }
      } catch (assignErr: any) {
        console.error(`[UsersService] Direct auto-assignment failed for ${application.id}:`, assignErr?.message);
      }
    }

    // Emit application created event - AssignmentService listens to this for auto round-robin assignment.
    try {
      const name = `${application.firstName || ''} ${application.lastName || ''}`.trim() || application.email || 'Student';
      const eventPayload = {
        applicationId: application.id,
        applicationNumber: application.applicationNumber,
        userId: application.userId,
        candidateName: name,
        candidateEmail: application.email,
        bank: application.bank,
        loanAmount: application.amount,
        loanType: data.loanType,
        createdAt: new Date().toISOString()
      };
      // Fire immediately
      this.eventEmitter.emit('application.created', eventPayload);
    } catch (e) {
      console.error('Failed to emit application.created event in UsersService:', e);
    }

    // Emit live dashboard activity event for new application creation!
    try {
      const name = `${application.firstName || ''} ${application.lastName || ''}`.trim() || application.email || 'Student';
      const targetUni = application.universityName || 'Target University';
      const appNumLabel = (application.applicationNumber && (application.applicationNumber.startsWith('VTU-APP-') || application.applicationNumber.startsWith('VTU-BNK-') || application.applicationNumber.startsWith('VL-APP-')))
        ? ` #${application.applicationNumber}`
        : '';
      this.eventEmitter.emit('dashboard.activity', {
        type: 'application',
        msg: `Student ${name} submitted a new Loan Application${appNumLabel} for ${targetUni}.`,
        icon: 'assignment',
        color: 'bg-indigo-50 text-indigo-700 border-indigo-100',
        actorName: name,
        actorEmail: application.email,
        createdAt: new Date().toISOString()
      });
    } catch (e) {
      console.error('Failed to emit activity event for application creation in UsersService:', e);
    }

    // Send loan submission email to the student
    try {
      const email = application.user?.email || application.email;
      if (email) {
        const firstName = application.firstName || application.user?.firstName || '';
        const lastName = application.lastName || application.user?.lastName || '';
        const userName = `${firstName} ${lastName}`.trim() || 'Student';
        const bankName = application.bank || 'our partner bank';
        await this.emailService.sendLoanSubmissionEmail(email, userName, bankName, application);
      }
    } catch (e) {
      console.error('Failed to send loan submission email on application creation in UsersService:', e);
    }

    // Send loan tracking email to the registered student email
    try {
      const registeredEmail = application.user?.email || application.email;
      if (registeredEmail) {
        const firstName = application.user?.firstName || application.firstName || '';
        const lastName = application.user?.lastName || application.lastName || '';
        const userName = `${firstName} ${lastName}`.trim() || 'Student';
        const bankName = application.bank || 'our partner bank';
        await this.emailService.sendLoanTrackingEmail(registeredEmail, userName, bankName, application);
      }
    } catch (e) {
      console.error('Failed to send loan tracking email on application creation in UsersService:', e);
    }

    return application;
  }

  async getApplyLoanApplications() {
    const res = await this.db
      .from('ApplyLoan')
      .select('*')
      .order('createdAt', { ascending: false });

    if (res.error) {
      console.warn('[UsersService.getApplyLoanApplications] ApplyLoan table error, falling back to LoanApplication:', res.error.message);
      const fallbackRes = await this.db
        .from('LoanApplication')
        .select('*')
        .order('submittedAt', { ascending: false, nullsFirst: false });

      return fallbackRes;
    }

    return res;
  }

  async getUserApplications(userIdOrEmail: string) {
    if (!userIdOrEmail) return [];

    let user: any = null;
    if (userIdOrEmail.includes('@')) {
      user = await this.findOne(userIdOrEmail);
    } else {
      user = await this.findById(userIdOrEmail);
    }

    const targetUserId = user?.id || (userIdOrEmail.includes('@') ? null : userIdOrEmail);
    const targetEmail = user?.email || (userIdOrEmail.includes('@') ? userIdOrEmail : null);

    const runQuery = async (withRelation: boolean) => {
      let query: any = this.db.from('LoanApplication');
      if (withRelation) {
        query = query.select('*, user:User!userId(id, intakeSeason, firstName, lastName, email, phoneNumber, mobile)');
      } else {
        query = query.select('*');
      }

      if (targetUserId && targetEmail) {
        query = query.or(`userId.eq.${targetUserId},email.eq.${targetEmail}`);
      } else if (targetEmail) {
        query = query.eq('email', targetEmail);
      } else if (targetUserId) {
        query = query.eq('userId', targetUserId);
      }

      return await query.order('submittedAt', { ascending: false, nullsFirst: false });
    };

    let { data, error } = await runQuery(true);
    if (error) {
      console.warn('[UsersService.getUserApplications] Relation query warning, falling back to simple select:', error.message);
      const fallback = await runQuery(false);
      data = fallback.data;
      if (fallback.error) {
        console.error('[UsersService.getUserApplications] Simple select error:', fallback.error.message);
      }
    }

    let resultList = data || [];

    // Populate dynamic assigned staff details for each application
    if (resultList.length > 0) {
      try {
        const rawStaffIds = resultList.map((app: any) => app.assignedStaffId).filter(Boolean);
        const uniqueStaffIds = Array.from(new Set(rawStaffIds));

        if (uniqueStaffIds.length > 0) {
          const staffMap: Record<string, any> = {};

          // 1. Fetch from User table
          const orConds = uniqueStaffIds.map((id: string) => id.includes('@') ? `email.eq.${id}` : `id.eq.${id}`).join(',');
          const { data: staffUsers, error: userQueryErr } = await this.db
            .from('User')
            .select('id, firstName, lastName, email, mobile, phoneNumber, role')
            .or(orConds);

          if (userQueryErr) {
            console.warn('[UsersService.getUserApplications] User query warning:', userQueryErr.message);
          }

          (staffUsers || []).forEach((u: any) => {
            const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Support Staff';
            const staffObj = {
              id: u.id,
              name: fullName,
              email: u.email || '',
              phone: u.phoneNumber || u.mobile || '',
              role: (u.role === 'admin' || u.role === 'super_admin' ? 'Senior Loan Officer & Admin' : 'Senior Education Loan Advisor'),
            };
            if (u.id) staffMap[u.id.toLowerCase()] = staffObj;
            if (u.email) staffMap[u.email.toLowerCase()] = staffObj;
          });

          // 2. Safely fetch from StaffProfile table for extra profile info if table exists
          try {
            const { data: staffProfiles, error: spErr } = await this.db
              .from('StaffProfile')
              .select('*');

            if (!spErr && staffProfiles) {
              (staffProfiles || []).forEach((sp: any) => {
                const fullName = sp.fullName || sp.name;
                if (fullName) {
                  const staffObj = {
                    id: sp.linkedUserId || sp.staffId || sp.id,
                    name: fullName,
                    email: sp.email || '',
                    phone: sp.phoneNumber || sp.phone || sp.mobile || '',
                    role: sp.role || sp.designation || sp.department || 'Education Loan Processing Specialist',
                  };
                  if (sp.id) staffMap[sp.id.toLowerCase()] = staffObj;
                  if (sp.staffId) staffMap[sp.staffId.toLowerCase()] = staffObj;
                  if (sp.linkedUserId) staffMap[sp.linkedUserId.toLowerCase()] = staffObj;
                  if (sp.email) staffMap[sp.email.toLowerCase()] = staffObj;
                }
              });
            }
          } catch (_) {}

          // Attach to applications
          resultList = resultList.map((app: any) => {
            if (app.assignedStaffId) {
              const key = String(app.assignedStaffId).toLowerCase();
              const staff = staffMap[key];
              if (staff) {
                return {
                  ...app,
                  assignedStaffName: staff.name,
                  assignedStaffEmail: staff.email,
                  assignedStaffPhone: staff.phone,
                  assignedStaffRole: staff.role,
                  assignedStaff: staff,
                };
              }
            }
            return app;
          });
        }
      } catch (err: any) {
        console.warn('[UsersService.getUserApplications] Staff details enrichment warning:', err?.message);
      }
    }

    return resultList;
  }

  async updateLoanApplicationStatus(applicationId: string, status: string) {
    const { data, error } = await this.db
      .from('LoanApplication')
      .update({ status })
      .eq('id', applicationId)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async deleteLoanApplication(applicationId: string) {
    const { error } = await this.db
      .from('LoanApplication')
      .delete()
      .eq('id', applicationId);
    if (error) throw error;
    return { success: true };
  }

  // Document Methods
  async upsertUserDocument(
    userId: string,
    docType: string,
    data: {
      uploaded: boolean;
      status?: string;
      filePath?: string;
      digilockerTxId?: string;
      verifiedAt?: Date;
      verificationMetadata?: any;
    },
  ) {
    const existing = await this.db
      .from('UserDocument')
      .select('id, filePath, uploadedAt, verificationMetadata')
      .eq('userId', userId)
      .eq('docType', docType)
      .single();

    if (existing.error && existing.error.code !== 'PGRST116') {
      console.error(`[UsersService.upsertUserDocument] Lookup error for ${userId}/${docType}:`, existing.error);
      throw existing.error;
    }

    const existingMetadata = existing.data?.verificationMetadata || {};
    const incomingMetadata = data.verificationMetadata;
    const mergedMetadata = incomingMetadata !== undefined
      ? {
        ...(typeof incomingMetadata === 'object' && incomingMetadata !== null ? incomingMetadata : {}),
        ...((existingMetadata as any)?.docName && !(incomingMetadata as any)?.docName
          ? { docName: (existingMetadata as any).docName }
          : {}),
      }
      : undefined;

    const payload: any = {
      uploaded: data.uploaded,
      status: data.status || 'pending',
      filePath: data.filePath !== undefined ? data.filePath : (existing.data?.filePath || null),
      uploadedAt: data.uploaded ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
    if (data.uploaded) {
      payload.rejectionReason = null;
      if (mergedMetadata) {
        delete (mergedMetadata as any).rejectionReason;
        if ((mergedMetadata as any).details) {
          delete (mergedMetadata as any).details.rejectionReason;
        }
      } else if (existingMetadata) {
        const cleanMetadata = { ...existingMetadata };
        delete (cleanMetadata as any).rejectionReason;
        if ((cleanMetadata as any).details) {
          delete (cleanMetadata as any).details.rejectionReason;
        }
        payload.verificationMetadata = cleanMetadata;
      }
    }
    if (data.digilockerTxId !== undefined) payload.digilockerTxId = data.digilockerTxId;
    if (data.verifiedAt !== undefined) payload.verifiedAt = data.verifiedAt?.toISOString();
    if (mergedMetadata !== undefined) payload.verificationMetadata = mergedMetadata;

    let docResult: any;
    if (existing.data) {
      const { data: updated, error } = await this.db
        .from('UserDocument')
        .update(payload)
        .eq('id', existing.data.id)
        .select()
        .single();
      if (error) {
        console.error(`[UsersService.upsertUserDocument] Update error for ${userId}/${docType}:`, error);
        throw error;
      }
      docResult = updated;
    } else {
      // For new records, we need an ID since it doesn't have a default in DB
      const id = `${userId}_${docType}_${Date.now()}`;
      const { data: created, error } = await this.db
        .from('UserDocument')
        .insert({ id, userId, docType, ...payload })
        .select()
        .single();
      if (error) {
        console.error(`[UsersService.upsertUserDocument] Insert error for ${userId}/${docType}:`, error);
        throw error;
      }
      docResult = created;
    }

    if (data.uploaded) {
      await this.syncApplicationProgressWithDocuments(userId);
    }
    return docResult;
  }

  async syncApplicationProgressWithDocuments(userId: string) {
    try {
      if (!userId) return;
      const { data: userDocs } = await this.db
        .from('UserDocument')
        .select('*')
        .eq('userId', userId);

      const docsList = userDocs || [];
      const uploadedDocs = docsList.filter(
        (d: any) => d.uploaded || d.status === 'uploaded' || d.status === 'verified' || d.status === 'approved'
      );
      const verifiedDocs = docsList.filter(
        (d: any) => d.status === 'verified' || d.status === 'approved'
      );

      const uploadedCount = uploadedDocs.length;
      const verifiedCount = verifiedDocs.length;
      if (uploadedCount === 0 && verifiedCount === 0) return;

      const { data: apps } = await this.db
        .from('LoanApplication')
        .select('*')
        .eq('userId', userId);

      if (!apps || apps.length === 0) return;

      // Check if all uploaded documents are verified by staff or at least 3 verified
      const allVerified = uploadedCount > 0 && verifiedCount >= uploadedCount;
      const isVerifiedComplete = allVerified || verifiedCount >= 3;

      for (const app of apps) {
        const status = String(app.status || '').toLowerCase();
        const currentStage = String(app.stage || '').toLowerCase();
        const currentProgress = typeof app.progress === 'number' ? app.progress : 0;

        if (isVerifiedComplete) {
          // All documents verified by staff! Advance stage to submit_to_bank (50%)
          if (
            currentProgress < 50 ||
            ['document_verification', 'application_submitted', 'application_created', 'created', 'docs_received', 'docs_uploaded'].includes(currentStage) ||
            ['submitted', 'application_submitted', 'created', 'docs_received', 'docs_uploaded'].includes(status)
          ) {
            const updatePayload: any = {
              progress: Math.max(currentProgress, 50),
              stage: 'submit_to_bank',
              status: 'documents_verified',
              updatedAt: new Date().toISOString(),
            };

            console.log(`[DOCS SYNC] All documents verified for user ${userId}. Advancing app ${app.id} to submit_to_bank (50%)`);
            await this.db.from('LoanApplication').update(updatePayload).eq('id', app.id);

            // Send notification email to student that all documents have been verified by staff!
            try {
              const { data: user } = await this.db.from('User').select('id, email, firstName, lastName').eq('id', userId).maybeSingle();
              const studentEmail = user?.email || app.email;
              const studentName = `${user?.firstName || app.firstName || ''} ${user?.lastName || app.lastName || ''}`.trim() || 'Student';
              if (studentEmail && this.emailService) {
                await this.emailService.sendAllDocumentsVerifiedEmail(studentEmail, studentName, app);
              }
            } catch (emailErr: any) {
              console.error(`[DOCS SYNC] Failed to send documents verified email for user ${userId}:`, emailErr?.message);
            }
          }
        } else if (uploadedCount > 0) {
          // Documents uploaded but not all verified yet
          if (
            currentProgress < 40 &&
            ['submitted', 'application_submitted', 'created', 'application_created', 'pending', 'draft'].includes(status)
          ) {
            const updatePayload: any = {
              progress: Math.max(currentProgress, 40),
              stage: 'document_verification',
              updatedAt: new Date().toISOString(),
            };
            console.log(`[DOCS SYNC] Documents uploaded for user ${userId}. Updating app ${app.id} to document_verification (40%)`);
            await this.db.from('LoanApplication').update(updatePayload).eq('id', app.id);
          }
        }
      }
    } catch (err: any) {
      console.error('[UsersService.syncApplicationProgressWithDocuments] Error:', err?.message || err);
    }
  }

  async getUserDocuments(userId: string) {
    if (!userId) return [];
    let targetId = userId;
    let studentId = null;

    if (userId.startsWith('VL-STU-') || userId.startsWith('VTU-') || userId.includes('STU')) {
      const u = await this.findById(userId);
      if (u) {
        targetId = u.id;
        studentId = u.studentId;
      }
    }

    let query = this.db.from('UserDocument').select('*');
    if (studentId) {
      query = query.or(`userId.eq.${targetId},userId.eq.${studentId}`);
    } else {
      query = query.eq('userId', targetId);
    }

    const { data } = await query.order('docType', { ascending: true });
    return data || [];
  }

  async deleteUserDocument(userId: string, docType: string) {
    const { error } = await this.db
      .from('UserDocument')
      .delete()
      .eq('userId', userId)
      .eq('docType', docType);
    if (error) throw error;
    return { success: true };
  }

  async clearPassportProfileData(userId: string) {
    try {
      const { data: userRec } = await this.db
        .from('User')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!userRec) return;

      const patch: Record<string, any> = {};
      if ('passport' in userRec) patch.passport = null;
      if ('passportOriginalName' in userRec) patch.passportOriginalName = null;
      if ('nameAsInPassport' in userRec) patch.nameAsInPassport = null;
      if ('passportNumber' in userRec) patch.passportNumber = null;
      if ('passportNo' in userRec) patch.passportNo = null;
      if ('passportIssueDate' in userRec) patch.passportIssueDate = null;
      if ('passportExpiry' in userRec) patch.passportExpiry = null;
      if ('passportIssueCountry' in userRec) patch.passportIssueCountry = null;
      if ('passportBirthCountry' in userRec) patch.passportBirthCountry = null;

      if ('family' in userRec && userRec.family) {
        let fam = userRec.family;
        const wasString = typeof fam === 'string';
        if (wasString) {
          try { fam = JSON.parse(fam); } catch { fam = null; }
        }
        if (fam && typeof fam === 'object') {
          const updatedFam = { ...fam };
          delete updatedFam.passportOriginalName;
          delete updatedFam.nameAsInPassport;
          if (updatedFam.identityAnchorDoc === 'passport') {
            updatedFam.identityAnchorDoc = updatedFam.aadhaarOriginalName ? 'aadhaar' : null;
          }
          patch.family = wasString ? JSON.stringify(updatedFam) : updatedFam;
        }
      }

      if (Object.keys(patch).length > 0) {
        patch.updatedAt = new Date().toISOString();
        await this.db.from('User').update(patch).eq('id', userId);
      }
    } catch (err) {
      console.warn('[UsersService.clearPassportProfileData] Non-fatal error:', err);
    }
  }
  async updateDocumentStatus(docId: string, status: string, rejectionReason?: string) {
    const { data: currentDoc } = await this.db
      .from('UserDocument')
      .select('*')
      .eq('id', docId)
      .maybeSingle();

    const existingMeta = currentDoc?.verificationMetadata || {};

    const payload: any = {
      status,
      updatedAt: new Date().toISOString(),
    };

    if (status === 'verified') {
      payload.verifiedAt = new Date().toISOString();
      payload.rejectionReason = null;
      payload.verificationMetadata = {
        ...(typeof existingMeta === 'object' ? existingMeta : {}),
        status: 'verified',
        verifiedAt: new Date().toISOString(),
        message: 'Document manually verified by staff',
      };
    }

    if (status === 'rejected') {
      payload.verifiedAt = null;
      payload.rejectionReason = rejectionReason || null;
      payload.verificationMetadata = {
        ...(typeof existingMeta === 'object' ? existingMeta : {}),
        status: 'rejected',
        rejectedAt: new Date().toISOString(),
        rejectionReason: rejectionReason || null,
        message: rejectionReason ? `Document rejected by staff: ${rejectionReason}` : 'Document rejected by staff',
      };
    }

    const { data, error } = await this.db
      .from('UserDocument')
      .update(payload)
      .eq('id', docId)
      .select()
      .single();

    if (error) {
      console.error(`[UsersService.updateDocumentStatus] Error updating document ${docId}:`, error);
      throw error;
    }

    if (status === 'verified' && data) {
      try {
        const details = existingMeta.details || {};
        const extractedFields = details.extractedFields || existingMeta.extractedFields || {};

        if (extractedFields && Object.keys(extractedFields).length > 0) {
          console.log(`[UsersService.updateDocumentStatus] Auto-updating details for user ${data.userId} from verified docType ${data.docType}`);
          await this.updateExtractedDetails(data.userId, {
            documentVerified: true,
            ...extractedFields
          }, data.docType);
        }
      } catch (err: any) {
        console.error(`[UsersService.updateDocumentStatus] Error in auto-updating extracted details:`, err.message);
      }
    }

    // Immediately sync application stage and progress when document status changes
    if (data && data.userId) {
      try {
        await this.syncApplicationProgressWithDocuments(data.userId);
      } catch (err: any) {
        console.error(`[UsersService.updateDocumentStatus] Error syncing application progress:`, err.message);
      }
    }

    // Emit events for real-time student notifications
    if (data) {
      const docName = data.verificationMetadata?.docName || data.docType;
      if (status === 'rejected') {
        this.eventEmitter.emit('document.rejected', {
          userId: data.userId,
          documentId: data.id,
          documentType: data.docType,
          documentName: docName,
          rejectionReason: rejectionReason,
          rejectedAt: payload.verificationMetadata.rejectedAt,
        });
      } else if (status === 'verified') {
        this.eventEmitter.emit('document.verified', {
          userId: data.userId,
          documentId: data.id,
          documentType: data.docType,
          documentName: docName,
          verifiedAt: payload.verifiedAt,
        });
      }
    }

    return data;
  }
  // Get user dashboard data with all applications, documents and full activity feed
  async getUserDashboardData(userId: string) {
    try {
      if (!userId || userId === 'undefined' || userId === 'null') {
        return {
          applications: [],
          documents: [],
          activity: [],
          applicationCount: 0,
          user: null,
        };
      }

      await this.syncApplicationProgressWithDocuments(userId);
      const applications = await this.getUserApplications(userId) || [];
      const documents = await this.getUserDocuments(userId) || [];

      let { data: userWithActivity, error: userErr } = await this.db
        .from('User')
        .select(
          `*, eligibilityChecks:LoanEligibilityCheck(*), visaMockInterviews:VisaMockInterviewResult(*), forumPosts:ForumPost(*), forumComments:ForumComment(*)`,
        )
        .eq('id', userId)
        .maybeSingle();

      // If user not found by ID and userId looks like an email, fallback to email lookup
      if (!userWithActivity && userId.includes('@')) {
        const { data: uByEmail } = await this.db
          .from('User')
          .select(
            `*, eligibilityChecks:LoanEligibilityCheck(*), visaMockInterviews:VisaMockInterviewResult(*), forumPosts:ForumPost(*), forumComments:ForumComment(*)`,
          )
          .ilike('email', userId.trim())
          .maybeSingle();

        if (uByEmail) {
          userWithActivity = uByEmail;
          userId = uByEmail.id;
        }
      }

      if (userErr && userErr.code !== 'PGRST116') {
        console.error('[UsersService.getUserDashboardData] User fetch error:', userErr);
      }

      const { data: parentsData, error: parentsErr } = await this.db
        .from('parents')
        .select('*')
        .eq('userId', userId);

      if (parentsErr && parentsErr.code !== 'PGRST116') {
        console.error('[UsersService.getUserDashboardData] parents fetch error:', parentsErr);
      }

      const { data: inquiriesData } = await this.db
        .from('UniversityInquiry')
        .select('*')
        .eq('userId', userId);

      const inquiries = inquiriesData || [];

      const activity: Array<{
        type: string;
        title: string;
        description: string;
        timestamp: string;
        link?: string;
      }> = [];

      for (const app of applications) {
        const ts = app.submittedAt || app.date;
        const bankName = app.bank && app.bank !== 'Any Bank' && app.bank !== 'ANY BANK' && app.bank !== 'Pending Partner' && app.bank !== '—'
          ? app.bank
          : '';
        activity.push({
          type: 'application',
          title: bankName ? `Loan Application — ${bankName}` : `Loan Application`,
          description: `₹${(app.amount || 0).toLocaleString('en-IN')} ${app.loanType || ''}${app.universityName ? ` for ${app.universityName}` : ''}. Status: ${app.status || 'pending'}`,
          timestamp: this.safeISO(ts),
          link: '/dashboard',
        });
      }

      for (const doc of documents) {
        if (doc.uploaded) {
          const ts = doc.uploadedAt || doc.createdAt;
          activity.push({
            type: 'upload',
            title: `Document Uploaded`,
            description: `${(doc.docType || '').replace('_', ' ')} uploaded successfully`,
            timestamp: this.safeISO(ts),
            link: '/document-vault',
          });
        }
      }

      for (const inq of inquiries) {
        activity.push({
          type: inq.type === 'callback' ? 'callback' : 'inquiry',
          title: inq.type === 'callback' ? 'Callback Requested' : 'Fasttrack Application',
          description: `University: ${inq.universityName || 'N/A'}. Status: ${inq.status || 'pending'}`,
          timestamp: this.safeISO(inq.createdAt),
          link: '/explore',
        });
      }

      if (userWithActivity?.eligibilityChecks) {
        for (const check of userWithActivity.eligibilityChecks) {
          activity.push({
            type: 'eligibility',
            title: `Eligibility Result: ${check.status || 'Success'}`,
            description: `Score: ${check.score || 0}% for loan of ₹${(check.loan || 0).toLocaleString('en-IN')}`,
            timestamp: this.safeISO(check.createdAt),
            link: '/loan-eligibility',
          });
        }
      }

      if (userWithActivity?.visaMockInterviews) {
        for (const interview of userWithActivity.visaMockInterviews) {
          activity.push({
            type: 'visa_mock',
            title: `Visa Mock Interview — ${interview.visaType || 'F1'}`,
            description: `Likelihood: ${interview.approvalLikelihood || 'High'}. Risk: ${interview.overallRisk || 'Low'}. Score: ${interview.overallScore || 0}/10`,
            timestamp: this.safeISO(interview.createdAt),
            link: '/visa-mock',
          });
        }
      }

      if (userWithActivity?.forumPosts) {
        for (const post of userWithActivity.forumPosts) {
          activity.push({
            type: 'forum_post',
            title: `Forum Post: ${post.title || 'Untitled'}`,
            description: (post.content || '').substring(0, 100) + '...',
            timestamp: this.safeISO(post.createdAt),
            link: `/community/forum/${post.id}`,
          });
        }
      }

      if (userWithActivity?.forumComments) {
        for (const comment of userWithActivity.forumComments) {
          activity.push({
            type: 'forum_comment',
            title: `Commented on Forum`,
            description: (comment.content || '').substring(0, 100) + '...',
            timestamp: this.safeISO(comment.createdAt),
            link: `/community/forum/${comment.postId}`,
          });
        }
      }


      activity.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      let familyObj = userWithActivity?.family;
      if (typeof familyObj === 'string') {
        try { familyObj = JSON.parse(familyObj); } catch { familyObj = {}; }
      }
      if (!familyObj || typeof familyObj !== 'object') familyObj = {};

      let coappObj = userWithActivity?.coApplicant;
      if (typeof coappObj === 'string') {
        try { coappObj = JSON.parse(coappObj); } catch { coappObj = {}; }
      }
      if (!coappObj || typeof coappObj !== 'object') coappObj = {};

      const studentFirstName = (userWithActivity?.firstName || '').trim().toLowerCase();
      const studentLastName = (userWithActivity?.lastName || '').trim().toLowerCase();
      const studentFullName = `${studentFirstName} ${studentLastName}`.trim().toLowerCase();
      const passportOrigName = (familyObj?.passportOriginalName || userWithActivity?.passportOriginalName || '').trim().toLowerCase();
      const aadhaarOrigName = (familyObj?.aadhaarOriginalName || userWithActivity?.aadhaarOriginalName || '').trim().toLowerCase();

      const isInvalidParentName = (nameVal?: string) => {
        if (!nameVal || !nameVal.trim()) return true;
        const lower = nameVal.trim().toLowerCase();
        if (['mother', 'father', 'coapplicant', 'student', 'na', 'n/a', 'none', 'null', 'undefined', 'enter name'].includes(lower)) return true;
        if (studentFullName && studentFullName.length > 2 && (lower === studentFullName || (lower.includes(studentFullName) && lower.length <= studentFullName.length + 3))) return true;
        if (passportOrigName && passportOrigName.length > 2 && (lower === passportOrigName || (lower.includes(passportOrigName) && lower.length <= passportOrigName.length + 3))) return true;
        if (aadhaarOrigName && aadhaarOrigName.length > 2 && (lower === aadhaarOrigName || (lower.includes(aadhaarOrigName) && lower.length <= aadhaarOrigName.length + 3))) return true;
        if (studentFirstName && studentFirstName.length > 2 && lower === studentFirstName) return true;
        return false;
      };

      const parentsList = parentsData || [];
      const fatherRec = parentsList.find((p: any) => p.relation === 'father');
      const motherRec = parentsList.find((p: any) => p.relation === 'mother');
      const coappRec = parentsList.find((p: any) => p.relation === 'coapplicant');

      if (fatherRec) {
        if (isInvalidParentName(familyObj.fatherName) && fatherRec.name && !isInvalidParentName(fatherRec.name)) familyObj.fatherName = fatherRec.name;
        if (!familyObj.fatherAadhar && fatherRec.aadharNumber) familyObj.fatherAadhar = fatherRec.aadharNumber;
        if (!familyObj.fatherPan && fatherRec.panNumber) familyObj.fatherPan = fatherRec.panNumber;
      }

      if (motherRec) {
        if (isInvalidParentName(familyObj.motherName) && motherRec.name && !isInvalidParentName(motherRec.name)) familyObj.motherName = motherRec.name;
        if (!familyObj.motherAadhar && motherRec.aadharNumber) familyObj.motherAadhar = motherRec.aadharNumber;
        if (!familyObj.motherPan && motherRec.panNumber) familyObj.motherPan = motherRec.panNumber;
      }

      if (userWithActivity?.fatherName && isInvalidParentName(familyObj.fatherName) && !isInvalidParentName(userWithActivity.fatherName)) {
        familyObj.fatherName = userWithActivity.fatherName;
      }
      if (userWithActivity?.motherName && isInvalidParentName(familyObj.motherName) && !isInvalidParentName(userWithActivity.motherName)) {
        familyObj.motherName = userWithActivity.motherName;
      }

      const getDocFieldServer = (types: string[], fields: string[]) => {
        for (const t of types) {
          const d = (documents || []).find((doc: any) => {
            const type = (doc.docType || '').toLowerCase().trim();
            const target = t.toLowerCase().trim();
            // NEVER match student documents when searching for parent/coapplicant documents
            if (type.startsWith('student_') || type === 'aadhar' || type === 'aadhaar' || type === 'pan' || type === 'passport') {
              if (!target.startsWith('student_') && target !== 'aadhar' && target !== 'aadhaar' && target !== 'pan' && target !== 'passport') {
                return false;
              }
            }
            return type === target || type.startsWith(target + '_');
          });
          if (d) {
            let meta = d.verificationMetadata;
            if (typeof meta === 'string') {
              try { meta = JSON.parse(meta); } catch { meta = {}; }
            }
            if (!meta || typeof meta !== 'object') meta = {};
            const details = meta.details || meta.ocrResult || meta.ocr_result || d.ocrResult || d.ocr_result || {};
            const ext = details.extractedFields || details.extracted_fields || meta.extractedFields || meta.extracted_fields || details.extracted_data || meta.extracted_data || {};

            for (const f of fields) {
              if (ext[f] && String(ext[f]).trim()) return String(ext[f]).trim();
              if (details[f] && String(details[f]).trim()) return String(details[f]).trim();
              if (meta[f] && String(meta[f]).trim()) return String(meta[f]).trim();
              if (d[f] && String(d[f]).trim()) return String(d[f]).trim();
            }
          }
        }
        return undefined;
      };

      const docMotherName = getDocFieldServer(['mother_aadhar', 'mother_aadhaar', 'mother_pan', 'mother_passport'], ['full_name', 'fullName', 'name', 'holder_name', 'printed_name', 'applicant_name', 'mother_name', 'motherName', 'mother_full_name']) || getDocFieldServer(['passport'], ['mother_name', 'motherName', 'mother_full_name', 'motherFullName', 'name_of_mother']);
      const docMotherAadhar = getDocFieldServer(['mother_aadhar', 'mother_aadhaar'], ['aadhaarNumber', 'aadharNumber', 'document_number', 'aadhaar_number', 'aadhar_number', 'id_number', 'uid', 'aadhaar_no', 'aadhar_no']);
      const docMotherPan = getDocFieldServer(['mother_pan'], ['panNumber', 'document_number', 'pan_number', 'pan', 'pan_no', 'id_number', 'taxpayer_id']);

      const docFatherName = getDocFieldServer(['father_aadhar', 'father_aadhaar', 'father_pan', 'father_passport'], ['full_name', 'fullName', 'name', 'holder_name', 'printed_name', 'applicant_name', 'father_name', 'fatherName', 'father_full_name']) || getDocFieldServer(['passport'], ['father_name', 'fatherName', 'father_full_name', 'fatherFullName', 'name_of_father', 'guardian_name', 'legal_guardian_name']);
      const docFatherAadhar = getDocFieldServer(['father_aadhar', 'father_aadhaar'], ['aadhaarNumber', 'aadharNumber', 'document_number', 'aadhaar_number', 'aadhar_number', 'id_number', 'uid', 'aadhaar_no', 'aadhar_no']);
      const docFatherPan = getDocFieldServer(['father_pan'], ['panNumber', 'document_number', 'pan_number', 'pan', 'pan_no', 'id_number', 'taxpayer_id']);

      const docCoappName = getDocFieldServer(['coapplicant_aadhar', 'coapplicant_aadhaar', 'coapplicant_pan', 'co_applicant_aadhar', 'co_applicant_pan'], ['full_name', 'fullName', 'name', 'holder_name', 'printed_name', 'applicant_name']);
      const docCoappAadhar = getDocFieldServer(['coapplicant_aadhar', 'coapplicant_aadhaar', 'co_applicant_aadhar', 'co_applicant_aadhaar'], ['aadhaarNumber', 'aadharNumber', 'document_number', 'aadhaar_number', 'aadhar_number', 'id_number', 'uid', 'aadhaar_no', 'aadhar_no']);
      const docCoappPan = getDocFieldServer(['coapplicant_pan', 'co_applicant_pan'], ['panNumber', 'document_number', 'pan_number', 'pan', 'pan_no', 'id_number', 'taxpayer_id']);

      if (isInvalidParentName(familyObj.motherName) && docMotherName && !isInvalidParentName(docMotherName)) familyObj.motherName = docMotherName;
      if (!familyObj.motherAadhar && docMotherAadhar) familyObj.motherAadhar = docMotherAadhar;
      if (!familyObj.motherPan && docMotherPan) familyObj.motherPan = docMotherPan;

      if (isInvalidParentName(familyObj.fatherName) && docFatherName && !isInvalidParentName(docFatherName)) familyObj.fatherName = docFatherName;
      if (!familyObj.fatherAadhar && docFatherAadhar) familyObj.fatherAadhar = docFatherAadhar;
      if (!familyObj.fatherPan && docFatherPan) familyObj.fatherPan = docFatherPan;

      // Auto-upsert into parents table if details exist
      const finalMotherName = (!isInvalidParentName(familyObj.motherName) ? familyObj.motherName : undefined) || (!isInvalidParentName(motherRec?.name) ? motherRec?.name : undefined) || (!isInvalidParentName(docMotherName) ? docMotherName : undefined);
      const finalMotherAadhar = familyObj.motherAadhar || motherRec?.aadharNumber || docMotherAadhar;
      const finalMotherPan = familyObj.motherPan || motherRec?.panNumber || docMotherPan;
      if (finalMotherName || finalMotherAadhar || finalMotherPan) {
        this.upsertParentRecord(userId, 'mother', {
          name: finalMotherName,
          aadharNumber: finalMotherAadhar,
          panNumber: finalMotherPan,
        }).catch(() => {});
      }

      const finalFatherName = (!isInvalidParentName(familyObj.fatherName) ? familyObj.fatherName : undefined) || (!isInvalidParentName(fatherRec?.name) ? fatherRec?.name : undefined) || (!isInvalidParentName(docFatherName) ? docFatherName : undefined);
      const finalFatherAadhar = familyObj.fatherAadhar || fatherRec?.aadharNumber || docFatherAadhar;
      const finalFatherPan = familyObj.fatherPan || fatherRec?.panNumber || docFatherPan;
      if (finalFatherName || finalFatherAadhar || finalFatherPan) {
        this.upsertParentRecord(userId, 'father', {
          name: finalFatherName,
          aadharNumber: finalFatherAadhar,
          panNumber: finalFatherPan,
        }).catch(() => {});
      }

      // Sync coapplicant details from coapplicant records or explicit coapplicant documents
      if (coappRec) {
        if (!coappObj.name && coappRec.name && !isInvalidParentName(coappRec.name)) coappObj.name = coappRec.name;
        if (!coappObj.aadhar && coappRec.aadharNumber) coappObj.aadhar = coappRec.aadharNumber;
        if (!coappObj.pan && coappRec.panNumber) coappObj.pan = coappRec.panNumber;
      }
      if (docCoappName && !coappObj.name && !isInvalidParentName(docCoappName)) coappObj.name = docCoappName;
      if (docCoappAadhar && !coappObj.aadhar) coappObj.aadhar = docCoappAadhar;
      if (docCoappPan && !coappObj.pan) coappObj.pan = docCoappPan;

      // Sync coapplicant details if coapplicant is Father or Mother (only if real father/mother details exist)
      const coappRelation = String(coappObj.relation || userWithActivity?.coApplicantRelation || '').toLowerCase().trim();
      if (coappRelation === 'father') {
        if (!coappObj.name && finalFatherName && !isInvalidParentName(finalFatherName)) coappObj.name = finalFatherName;
        if (!coappObj.aadhar && finalFatherAadhar) coappObj.aadhar = finalFatherAadhar;
        if (!coappObj.pan && finalFatherPan) coappObj.pan = finalFatherPan;
        if ((finalFatherName && !isInvalidParentName(finalFatherName)) || finalFatherAadhar || finalFatherPan) {
          this.upsertParentRecord(userId, 'coapplicant', {
            name: finalFatherName,
            aadharNumber: finalFatherAadhar,
            panNumber: finalFatherPan,
            relation: 'father',
          }).catch(() => {});
        }
      } else if (coappRelation === 'mother') {
        if (!coappObj.name && finalMotherName && !isInvalidParentName(finalMotherName)) coappObj.name = finalMotherName;
        if (!coappObj.aadhar && finalMotherAadhar) coappObj.aadhar = finalMotherAadhar;
        if (!coappObj.pan && finalMotherPan) coappObj.pan = finalMotherPan;
        if ((finalMotherName && !isInvalidParentName(finalMotherName)) || finalMotherAadhar || finalMotherPan) {
          this.upsertParentRecord(userId, 'coapplicant', {
            name: finalMotherName,
            aadharNumber: finalMotherAadhar,
            panNumber: finalMotherPan,
            relation: 'mother',
          }).catch(() => {});
        }
      }

      // Build dynamic parents & relatives map for all document types (father, mother, brother, sister, spouse, coapplicant, guarantor, etc.)
      const parentsMap: Record<string, { relation: string; name: string | null; aadharNumber: string | null; panNumber: string | null }> = {};

      for (const p of parentsList) {
        if (p?.relation) {
          parentsMap[p.relation] = {
            relation: p.relation,
            name: p.name || null,
            aadharNumber: p.aadharNumber || null,
            panNumber: p.panNumber || null,
          };
        }
      }

      parentsMap['father'] = {
        relation: 'father',
        name: finalFatherName || fatherRec?.name || null,
        aadharNumber: finalFatherAadhar || fatherRec?.aadharNumber || null,
        panNumber: finalFatherPan || fatherRec?.panNumber || null,
      };

      parentsMap['mother'] = {
        relation: 'mother',
        name: finalMotherName || motherRec?.name || null,
        aadharNumber: finalMotherAadhar || motherRec?.aadharNumber || null,
        panNumber: finalMotherPan || motherRec?.panNumber || null,
      };

      // Dynamically scan user documents for ANY relation (brother, sister, spouse, coapplicant, guarantor, etc.)
      for (const doc of (documents || [])) {
        const dt = (doc.docType || '').toLowerCase();
        if (dt.includes('_aadhar') || dt.includes('_aadhaar') || dt.includes('_pan')) {
          const parts = dt.split('_');
          const rel = parts[0];
          if (rel && rel !== 'student' && rel !== 'other') {
            if (!parentsMap[rel]) {
              parentsMap[rel] = { relation: rel, name: null, aadharNumber: null, panNumber: null };
            }
            const name = getDocFieldServer([`${rel}_aadhar`, `${rel}_aadhaar`, `${rel}_pan`], ['full_name', 'fullName', 'name', 'holder_name', 'printed_name', 'applicant_name']);
            const aadhar = getDocFieldServer([`${rel}_aadhar`, `${rel}_aadhaar`], ['aadhaarNumber', 'aadharNumber', 'document_number', 'aadhaar_number', 'aadhar_number', 'uid', 'id_number']);
            const pan = getDocFieldServer([`${rel}_pan`], ['panNumber', 'document_number', 'pan_number', 'pan', 'id_number', 'taxpayer_id']);

            if (!parentsMap[rel].name && name) parentsMap[rel].name = name;
            if (!parentsMap[rel].aadharNumber && aadhar) parentsMap[rel].aadharNumber = aadhar;
            if (!parentsMap[rel].panNumber && pan) parentsMap[rel].panNumber = pan;

            // Also ensure parent record exists in DB for this relation
            if (parentsMap[rel].name || parentsMap[rel].aadharNumber || parentsMap[rel].panNumber) {
              this.upsertParentRecord(userId, rel, {
                name: parentsMap[rel].name || undefined,
                aadharNumber: parentsMap[rel].aadharNumber || undefined,
                panNumber: parentsMap[rel].panNumber || undefined,
              }).catch(() => {});
            }
          }
        }
      }

      const updatedParentsList = Object.values(parentsMap);

      // Extract comprehensive passport details from passport document or user record
      const passportDoc = (documents || []).find((d: any) => {
        const type = (d.docType || '').toLowerCase().trim();
        return type === 'passport' || type.includes('passport');
      });

      let passportExtracted: any = {};
      if (passportDoc) {
        let meta = passportDoc.verificationMetadata;
        if (typeof meta === 'string') {
          try { meta = JSON.parse(meta); } catch { meta = {}; }
        }
        if (meta && typeof meta === 'object') {
          const details = meta.details || meta.ocrResult || meta.ocr_result || passportDoc.ocrResult || passportDoc.ocr_result || {};
          passportExtracted = details.extractedFields || details.extracted_fields || meta.extractedFields || meta.extracted_fields || details.extracted_data || meta.extracted_data || {};
        }
      }

      const passNumber = passportExtracted.passport_number || passportExtracted.passportNumber || passportExtracted.passport_no || passportExtracted.passportNo || passportExtracted.document_number || familyObj?.passport?.number || userWithActivity?.passportNumber || null;
      const passFullName = passportExtracted.full_name || passportExtracted.fullName || passportExtracted.name || (passportExtracted.given_names ? `${passportExtracted.given_names} ${passportExtracted.surname || ''}`.trim() : undefined) || familyObj?.passportOriginalName || familyObj?.passport?.fullName || userWithActivity?.passportOriginalName || userWithActivity?.nameAsInPassport || null;
      const passIssueDate = passportExtracted.date_of_issue || passportExtracted.issue_date || passportExtracted.passportIssueDate || passportExtracted.issueDate || familyObj?.passport?.issueDate || userWithActivity?.passportIssueDate || null;
      const passExpiryDate = passportExtracted.date_of_expiry || passportExtracted.expiry_date || passportExtracted.passportExpiry || passportExtracted.passportExpiryDate || passportExtracted.expiryDate || familyObj?.passport?.expiryDate || userWithActivity?.passportExpiryDate || null;
      const passIssueCountry = passportExtracted.issue_country || passportExtracted.country_of_issue || passportExtracted.issuing_country || passportExtracted.passportIssueCountry || familyObj?.passport?.issueCountry || userWithActivity?.passportIssueCountry || null;
      const passBirthCity = passportExtracted.birth_city || passportExtracted.place_of_birth || passportExtracted.birth_place || passportExtracted.passportBirthCity || familyObj?.passport?.birthCity || userWithActivity?.birthCity || userWithActivity?.passportBirthCity || null;
      const passBirthCountry = passportExtracted.birth_country || passportExtracted.country_of_birth || passportExtracted.passportBirthCountry || familyObj?.passport?.birthCountry || userWithActivity?.birthCountry || userWithActivity?.passportBirthCountry || null;

      const hasPassportData = !!(passNumber || passFullName || passIssueDate || passExpiryDate || passIssueCountry || passBirthCity || passBirthCountry);
      const passportObj = hasPassportData ? {
        number: passNumber || null,
        passportNumber: passNumber || null,
        fullName: passFullName || null,
        full_name: passFullName || null,
        issueDate: passIssueDate || null,
        passportIssueDate: passIssueDate || null,
        expiryDate: passExpiryDate || null,
        passportExpiryDate: passExpiryDate || null,
        issueCountry: passIssueCountry || null,
        passportIssueCountry: passIssueCountry || null,
        birthCity: passBirthCity || null,
        passportBirthCity: passBirthCity || null,
        birthCountry: passBirthCountry || null,
        passportBirthCountry: passBirthCountry || null,
      } : null;

      const sanitizedUser = userWithActivity ? {
        ...userWithActivity,
        family: familyObj,
        coApplicant: coappObj,
        motherName: finalMotherName,
        motherAadhar: finalMotherAadhar,
        motherPan: finalMotherPan,
        fatherName: finalFatherName,
        fatherAadhar: finalFatherAadhar,
        fatherPan: finalFatherPan,
        parents: updatedParentsList,
        passport: passportObj,
        passportNumber: passNumber || null,
        passportOriginalName: passFullName || null,
        nameAsInPassport: passFullName || null,
        passportIssueDate: passIssueDate || null,
        passportExpiryDate: passExpiryDate || null,
        passportIssueCountry: passIssueCountry || null,
        passportBirthCity: passBirthCity || null,
        passportBirthCountry: passBirthCountry || null,
      } : null;

      if (sanitizedUser) {
        const firstApp = applications[0] || {};
        if (!sanitizedUser.targetUniversity) {
          sanitizedUser.targetUniversity = firstApp.universityName || firstApp.targetUniversity || firstApp.university || null;
        }
        if (!sanitizedUser.studyDestination) {
          sanitizedUser.studyDestination = firstApp.country || firstApp.destinationCountry || null;
        }
        delete sanitizedUser.intakeSeason;
        delete sanitizedUser.courseName;
        delete sanitizedUser.password;
        delete sanitizedUser.refreshToken;
      }

      return {
        applications,
        documents,
        activity: activity.slice(0, 15),
        applicationCount: applications.length,
        user: sanitizedUser,
      };
    } catch (error) {
      console.error('Error in getUserDashboardData:', error);
      throw error;
    }
  }

  async deleteUser(userId: string) {
    // Clean up AuditLog rows referencing this user first (AuditLog.initiatedBy is NOT NULL with onDelete: SetNull)
    const { error: auditErr } = await this.db
      .from('AuditLog')
      .delete()
      .eq('initiatedBy', userId);

    if (auditErr) {
      console.warn(`[UsersService.deleteUser] Non-fatal error cleaning AuditLog for ${userId}:`, auditErr.message);
    }

    const { error } = await this.db
      .from('User')
      .delete()
      .eq('id', userId);

    if (error) {
      console.error(`[UsersService.deleteUser] Error deleting user ${userId}:`, error);
      throw new Error(error.message || 'Database error deleting user');
    }

    this.clearCache();
    return { success: true };
  }

  async updateUserStatus(userId: string, status: string, rejectionReason?: string) {
    const { data, error } = await this.db
      .from('User')
      .update({
        status,
        rejectionReason: status === 'rejected' ? (rejectionReason || null) : null,
        updatedAt: new Date().toISOString()
      })
      .eq('id', userId)
      .select()
      .single();

    if (error) {
      console.error(`[UsersService.updateUserStatus] Error updating status for user ${userId}:`, error);
      throw error;
    }

    this.clearCache();
    return data;
  }

  async upsertParentRecord(userId: string, relation: string, data: { name?: string; aadharNumber?: string; panNumber?: string; relation?: string }) {
    try {
      const relLower = (relation || '').toLowerCase().trim();
      const { data: parentsList } = await this.db
        .from('parents')
        .select('*')
        .eq('userId', userId);

      const existing = (parentsList || []).find((p: any) =>
        (p.relation || '').toLowerCase().trim() === relLower ||
        (relLower === 'coapplicant' && !['father', 'mother'].includes((p.relation || '').toLowerCase().trim()))
      );

      const payload: any = {
        userId,
        relation: relLower,
        updatedAt: new Date().toISOString(),
      };

      if (existing) {
        if (data.name !== undefined) payload.name = data.name;
        if (data.aadharNumber !== undefined) payload.aadharNumber = data.aadharNumber;
        if (data.panNumber !== undefined) payload.panNumber = data.panNumber;
        const { data: updated, error } = await this.db
          .from('parents')
          .update(payload)
          .eq('id', existing.id)
          .select()
          .maybeSingle();
        if (error) console.warn('[UsersService.upsertParentRecord] Update notice:', error.message);
        return updated || existing;
      } else {
        payload.id = randomUUID();
        if (data.name !== undefined) payload.name = data.name;
        if (data.aadharNumber !== undefined) payload.aadharNumber = data.aadharNumber;
        if (data.panNumber !== undefined) payload.panNumber = data.panNumber;
        payload.createdAt = new Date().toISOString();
        const { data: inserted, error } = await this.db
          .from('parents')
          .insert(payload)
          .select()
          .maybeSingle();
        if (error) console.warn('[UsersService.upsertParentRecord] Insert notice:', error.message);
        return inserted;
      }
    } catch (err: any) {
      console.warn('[UsersService.upsertParentRecord] Warning:', err?.message || err);
    }
  }

  async performCrossDocumentValidation(userId: string, currentDocType: string, currentExtractedData: any): Promise<{ issues: string[]; hardReject: boolean; rejectReason?: string }> {
    try {
      const user = await this.findById(userId);
      if (!user) return { issues: [], hardReject: false };

      const userDocs = await this.getUserDocuments(userId);
      const normDocType = (currentDocType || '').toLowerCase();

      // 1. Determine Reference Anchor (Aadhaar vs Passport based on which was uploaded first)
      const passportDoc = userDocs.find((d: any) =>
        d.docType.toLowerCase().includes('passport') && (d.uploaded || d.status === 'uploaded' || d.status === 'verified')
      );
      const aadharDoc = userDocs.find((d: any) =>
        (d.docType.toLowerCase().includes('aadhar') || d.docType.toLowerCase().includes('aadhaar') || d.docType.toLowerCase().includes('national_id')) &&
        (d.uploaded || d.status === 'uploaded' || d.status === 'verified')
      );

      let familyData: any = user.family;
      if (typeof familyData === 'string') {
        try { familyData = JSON.parse(familyData); } catch { familyData = {}; }
      }
      if (!familyData || typeof familyData !== 'object') familyData = {};

      let anchorDocType: 'aadhaar' | 'passport' | null = null;
      if (familyData.identityAnchorDoc === 'aadhaar') {
        anchorDocType = 'aadhaar';
      } else if (familyData.identityAnchorDoc === 'passport') {
        anchorDocType = 'passport';
      } else if (aadharDoc && !passportDoc) {
        anchorDocType = 'aadhaar';
      } else if (passportDoc && !aadharDoc) {
        anchorDocType = 'passport';
      } else if (aadharDoc && passportDoc) {
        const aadharTime = new Date(aadharDoc.createdAt || 0).getTime();
        const passportTime = new Date(passportDoc.createdAt || 0).getTime();
        anchorDocType = aadharTime <= passportTime ? 'aadhaar' : 'passport';
      }

      let refType = 'Profile';
      const fatherParent = (user.parents || []).find((p: any) => (p.relation || '').toLowerCase() === 'father');
      const motherParent = (user.parents || []).find((p: any) => (p.relation || '').toLowerCase() === 'mother');

      let refStudentName = (user.firstName && user.lastName) ? `${user.firstName} ${user.lastName}`.trim() : (familyData.passportOriginalName || familyData.aadhaarOriginalName || '');
      let refFatherName = fatherParent?.name || familyData.fatherName || '';
      let refMotherName = motherParent?.name || familyData.motherName || '';

      if (!refFatherName || !refMotherName) {
        try {
          const { data: userApp } = await this.db.from('LoanApplication').select('fatherName, motherName').eq('userId', userId).order('createdAt', { ascending: false }).limit(1).maybeSingle();
          if (userApp) {
            if (!refFatherName && userApp.fatherName) refFatherName = userApp.fatherName;
            if (!refMotherName && userApp.motherName) refMotherName = userApp.motherName;
          }
        } catch (_) {}
      }

      if (anchorDocType === 'aadhaar' && aadharDoc) {
        refType = 'Aadhaar Card';
        const meta = aadharDoc.verificationMetadata?.details?.extractedFields || aadharDoc.verificationMetadata?.extractedFields || {};
        const rawAadhaarFather = meta.father_name || meta.fatherName || meta.care_of || meta.guardian_name;
        const cleanFather = rawAadhaarFather ? rawAadhaarFather.replace(/^(c\/o|s\/o|d\/o|w\/o|care\s+of|son\s+of|daughter\s+of|wife\s+of)\s*[:\-\.]?\s*/i, '').trim() : '';

        refStudentName = familyData.identityAnchorName || familyData.aadhaarOriginalName || meta.full_name || meta.fullName || meta.name || refStudentName;
        refFatherName = cleanFather || meta.father_name || meta.fatherName || refFatherName;
        refMotherName = meta.mother_name || meta.motherName || refMotherName;
      } else if (anchorDocType === 'passport' && passportDoc) {
        refType = 'Passport';
        const meta = passportDoc.verificationMetadata?.details?.extractedFields || passportDoc.verificationMetadata?.extractedFields || {};
        refStudentName = familyData.identityAnchorName || familyData.passportOriginalName || meta.full_name || meta.fullName || (meta.given_names ? `${meta.given_names} ${meta.surname || ''}`.trim() : refStudentName);
        refFatherName = meta.father_name || meta.fatherName || refFatherName;
        refMotherName = meta.mother_name || meta.motherName || refMotherName;
      } else if (passportDoc) {
        refType = 'Passport';
        const meta = passportDoc.verificationMetadata?.details?.extractedFields || passportDoc.verificationMetadata?.extractedFields || {};
        refStudentName = meta.full_name || meta.fullName || (meta.given_names ? `${meta.given_names} ${meta.surname || ''}`.trim() : refStudentName);
        refFatherName = meta.father_name || meta.fatherName || refFatherName;
        refMotherName = meta.mother_name || meta.motherName || refMotherName;
      } else if (aadharDoc) {
        refType = 'Aadhaar Card';
        const meta = aadharDoc.verificationMetadata?.details?.extractedFields || aadharDoc.verificationMetadata?.extractedFields || {};
        refStudentName = meta.full_name || meta.fullName || meta.name || refStudentName;
      }

      if (!refStudentName || refStudentName.trim().length < 2) return { issues: [], hardReject: false };

      // Helper to clean and strip titles
      const cleanNameStr = (str: string) => {
        return (str || '')
          .toLowerCase()
          .replace(/\b(mr|ms|mrs|shri|shree|dr|kumar|kumari|s\/o|d\/o|w\/o)\b/gi, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      };

      // Comprehensive name matcher supporting token permutations, single-letter initials, and prefixes
      const namesMatch = (ref: string, target: string) => {
        if (!ref || !target) return true;
        const n1 = cleanNameStr(ref);
        const n2 = cleanNameStr(target);
        if (n1 === n2) return true;

        const t1 = n1.split(/\s+/).filter(Boolean);
        const t2 = n2.split(/\s+/).filter(Boolean);
        if (t1.length === 0 || t2.length === 0) return true;

        // Substring inclusion check (e.g. "GURUNAGA RAO" in "SEDAM GURUNAGA RAO")
        if (n1.includes(n2) || n2.includes(n1)) return true;

        let matchedCount = 0;
        for (const token of t1) {
          const matched = t2.some(dt => {
            if (dt === token) return true;
            // Initial match (e.g. "S" matches "SEDAM")
            if (token.length === 1 && dt.startsWith(token)) return true;
            if (dt.length === 1 && token.startsWith(dt)) return true;
            // Truncated/stem match
            if (token.length >= 3 && dt.length >= 3 && (dt.startsWith(token) || token.startsWith(dt))) return true;
            return false;
          });
          if (matched) matchedCount++;
        }

        // At least 50% of the reference name tokens must match the target
        return (matchedCount / Math.min(t1.length, t2.length)) >= 0.5;
      };

      const checkDocNameMismatch = (docType: string, meta: any) => {
        const dLower = (docType || '').toLowerCase().trim();
        if (
          dLower.startsWith('father_') || dLower.includes('_father') ||
          dLower.startsWith('mother_') || dLower.includes('_mother') ||
          dLower.startsWith('coapplicant_') || dLower.includes('_coapplicant') ||
          dLower.startsWith('co_applicant_') || dLower.includes('_co_applicant') ||
          dLower.startsWith('brother_') || dLower.startsWith('sister_') ||
          dLower.startsWith('spouse_') || dLower.startsWith('guarantor_')
        ) {
          return [];
        }

        const issues: string[] = [];
        const docLabel = docType.replace(/_/g, ' ').toUpperCase();
        const extractedStudentName = meta.full_name || meta.fullName || meta.name || meta.printed_name || (meta.given_names ? `${meta.given_names} ${meta.surname || ''}`.trim() : undefined);

        if (extractedStudentName && typeof extractedStudentName === 'string' && extractedStudentName.trim().length > 2) {
          if (!namesMatch(refStudentName, extractedStudentName)) {
            issues.push(`⚠️ Name Mismatch: Name on ${docLabel} ("${extractedStudentName}") does not match student verified name ("${refStudentName}").`);
          }
        }

        const extractedFather = meta.father_name || meta.fatherName;
        if (refFatherName && extractedFather && typeof extractedFather === 'string' && extractedFather.trim().length > 2) {
          if (!namesMatch(refFatherName, extractedFather)) {
            issues.push(`⚠️ Father Name Mismatch: Father name on ${docLabel} ("${extractedFather}") does not match reference father name ("${refFatherName}").`);
          }
        }

        const extractedMother = meta.mother_name || meta.motherName;
        if (refMotherName && extractedMother && typeof extractedMother === 'string' && extractedMother.trim().length > 2) {
          if (!namesMatch(refMotherName, extractedMother)) {
            issues.push(`⚠️ Mother Name Mismatch: Mother name on ${docLabel} ("${extractedMother}") does not match reference mother name ("${refMotherName}").`);
          }
        }

        return issues;
      };

      const isHardRejectDoc = (dt: string) => {
        const d = dt.toLowerCase().trim();
        // Never reject family/coapplicant/guarantor documents
        if (
          d.startsWith('father_') || d.includes('_father') ||
          d.startsWith('mother_') || d.includes('_mother') ||
          d.startsWith('coapplicant_') || d.includes('_coapplicant') ||
          d.startsWith('co_applicant_') || d.includes('_co_applicant') ||
          d.startsWith('guarantor_') || d.includes('_guarantor') ||
          d.startsWith('brother_') || d.startsWith('sister_') || d.startsWith('spouse_')
        ) {
          return false;
        }

        // Cross-checking between passport and aadhaar:
        if (d.includes('passport')) {
          return anchorDocType === 'aadhaar';
        }
        if (d.includes('aadhar') || d.includes('aadhaar') || d.includes('national_id')) {
          return anchorDocType === 'passport';
        }

        // All other student documents (PAN, marksheets, degree, certificates, scores, etc.)
        return true;
      };

      const isReferenceDocUpload = (normDocType.includes('passport') && anchorDocType === 'passport') ||
        ((normDocType.includes('aadhar') || normDocType.includes('aadhaar')) && anchorDocType === 'aadhaar');

      if (isReferenceDocUpload) {
        console.log(`[CrossDocValidation] ${normDocType} uploaded as reference ${refType}. Re-evaluating all student documents...`);
        for (const doc of userDocs) {
          if (doc.docType.toLowerCase() !== normDocType && (doc.uploaded || doc.status === 'uploaded' || doc.status === 'verified')) {
            const meta = doc.verificationMetadata?.details?.extractedFields || doc.verificationMetadata?.extractedFields || {};
            const issues = checkDocNameMismatch(doc.docType, meta);

            const existingMetadata = doc.verificationMetadata || {};
            const existingDetails = existingMetadata.details || {};
            const existingIssues = (existingDetails.ocr_issues || existingMetadata.ocr_issues || []).filter((i: string) => !i.includes('Name Mismatch'));
            const updatedIssues = Array.from(new Set([...existingIssues, ...issues]));

            const newMetadata = {
              ...existingMetadata,
              details: {
                ...existingDetails,
                ocr_issues: updatedIssues,
              },
            };

            await this.db
              .from('UserDocument')
              .update({ verificationMetadata: newMetadata })
              .eq('id', doc.id);
          }
        }
      }

      const currentIssues = checkDocNameMismatch(currentDocType, currentExtractedData);

      // For student docs (PAN, 10th, 12th, degree): hard reject if name mismatch detected
      if (currentIssues.length > 0 && isHardRejectDoc(currentDocType) && refStudentName) {
        const extractedStudentName =
          currentExtractedData.full_name || currentExtractedData.fullName ||
          currentExtractedData.name || currentExtractedData.printed_name ||
          (currentExtractedData.given_names ? `${currentExtractedData.given_names} ${currentExtractedData.surname || ''}`.trim() : undefined);

        if (extractedStudentName && !namesMatch(refStudentName, extractedStudentName)) {
          return {
            issues: currentIssues,
            hardReject: true,
            rejectReason: `Upload rejected: The name on this document ("${extractedStudentName}") does not match the student's verified name ("${refStudentName}"). All student documents must belong to the student. Please upload the student's document.`,
          };
        }
      }

      return { issues: currentIssues, hardReject: false };
    } catch (err: any) {
      console.error(`[CrossDocValidation] Error validating documents for user ${userId}:`, err.message);
      return { issues: [], hardReject: false };
    }
  }

  // ─── IT Personnel Credentials & Management ──────────────────────────────
  hashPassword(password: string): string {
    const salt = process.env.JWT_SECRET || 'vidyaloans_executive_secure_salt_2026';
    return createHash('sha256').update(password + salt).digest('hex');
  }

  verifyPassword(rawPassword: string, storedHash: string): boolean {
    if (!storedHash || !rawPassword) return false;
    const clean = rawPassword.trim();
    const primary = this.hashPassword(clean);
    const fallback = createHash('sha256').update(clean + 'vidyaloans_executive_secure_salt_2026').digest('hex');
    const plainHash = createHash('sha256').update(clean).digest('hex');
    return storedHash === primary || storedHash === fallback || storedHash === plainHash || storedHash === clean;
  }

  async createItUser(data: {
    email: string;
    password: string;
    firstName: string;
    lastName?: string;
    mobile?: string;
  }) {
    const cleanEmail = data.email.trim().toLowerCase();
    const existing = await this.findOne(cleanEmail);
    if (existing) {
      throw new BadRequestException('User with this email already exists');
    }
    const cleanPassword = data.password.trim();
    const hashedPassword = this.hashPassword(cleanPassword);
    const newUser = await this.create({
      email: cleanEmail,
      firstName: data.firstName.trim(),
      lastName: data.lastName ? data.lastName.trim() : '',
      mobile: data.mobile ? data.mobile.trim() : '',
      phoneNumber: data.mobile ? data.mobile.trim() : '',
      password: hashedPassword,
      role: 'it',
    });
    return newUser;
  }

  async findItUsers() {
    const { data, error } = await this.db
      .from('User')
      .select('id, email, firstName, lastName, phoneNumber, mobile, role, createdAt, updatedAt')
      .or('role.eq.it,role.eq.it_admin')
      .order('createdAt', { ascending: false });
    if (error) {
      console.error('[UsersService.findItUsers] Error fetching IT users:', error);
      return [];
    }
    return data || [];
  }

  async deleteItUser(id: string) {
    const user = await this.findById(id);
    if (!user) {
      throw new BadRequestException('IT User not found');
    }
    if (user.role !== 'it' && user.role !== 'it_admin') {
      throw new BadRequestException('User is not an IT account');
    }
    const { error } = await this.db.from('User').delete().eq('id', id);
    if (error) throw error;
    this.userCache.delete(user.email.toLowerCase());
    return { success: true, message: 'IT member removed successfully' };
  }

  async updateItPassword(id: string, newPassword: string) {
    const user = await this.findById(id);
    if (!user) {
      throw new BadRequestException('IT User not found');
    }
    const cleanPassword = newPassword.trim();
    const hashedPassword = this.hashPassword(cleanPassword);
    const { data, error } = await this.db
      .from('User')
      .update({
        password: hashedPassword,
        plainPassword: null,
        updatedAt: new Date().toISOString()
      })
      .eq('id', id)
      .select('id, email, firstName, lastName, role, updatedAt')
      .single();
    if (error) throw error;
    this.userCache.delete(user.email.toLowerCase());
    return { success: true, message: 'Password updated successfully', user: data };
  }

  async getUserActivity(id: string) {
    const user = await this.findById(id);
    if (!user) {
      return { success: false, message: 'User not found' };
    }

    const internalId = user.id;
    const studentId = user.studentId;
    const email = (user.email || '').trim().toLowerCase();
    const userIdFilter = studentId ? `userId.eq.${internalId},userId.eq.${studentId}` : `userId.eq.${internalId}`;

    const safeRows = async (fn: () => PromiseLike<{ data: any[] | null; error?: any }>): Promise<any[]> => {
      try {
        const res = await fn();
        return Array.isArray(res?.data) ? res.data : [];
      } catch {
        return [];
      }
    };

    const [
      applications,
      assignedApplications,
      documents,
      eligibilityChecks,
      onboardingRows,
      visaMockInterviews,
      universityInquiries,
      callbackRequests,
      forumPosts,
      forumComments,
      supportTickets,
      referrals,
      mentorBookings,
      auditLogs,
    ] = await Promise.all([
      safeRows(() =>
        this.db.from('LoanApplication').select('*').or(userIdFilter).order('createdAt', { ascending: false }).limit(50),
      ),
      ['staff', 'staff_admin', 'support', 'bank', 'partner_bank'].includes((user.role || '').toLowerCase()) ||
      (user.role || '').toLowerCase().startsWith('bank_')
        ? safeRows(() => {
            const isBankRole =
              ['bank', 'partner_bank'].includes((user.role || '').toLowerCase()) ||
              (user.role || '').toLowerCase().startsWith('bank_');
            const q = this.db
              .from('LoanApplication')
              .select('id, applicationNumber, bank, amount, country, status, firstName, lastName, email, createdAt, updatedAt');
            if (isBankRole && user.bank) {
              return q
                .or(`assignedStaffId.eq.${internalId},bank.ilike.%${String(user.bank).trim()}%`)
                .order('updatedAt', { ascending: false })
                .limit(50);
            }
            return q
              .eq('assignedStaffId', internalId)
              .order('updatedAt', { ascending: false })
              .limit(50);
          })
        : Promise.resolve([]),
      safeRows(() =>
        this.db.from('UserDocument').select('*').or(userIdFilter).order('uploadedAt', { ascending: false }).limit(100),
      ),
      safeRows(() =>
        this.db.from('LoanEligibilityCheck').select('*').eq('userId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        this.db.from('OnboardingApplication').select('*').eq('userId', internalId).limit(5),
      ),
      safeRows(() =>
        this.db.from('VisaMockInterviewResult').select('*').eq('userId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        email
          ? this.db.from('UniversityInquiry').select('*').or(`userId.eq.${internalId},email.eq.${email}`).order('createdAt', { ascending: false }).limit(30)
          : this.db.from('UniversityInquiry').select('*').eq('userId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        email
          ? this.db.from('CallbackRequest').select('*').or(`userId.eq.${internalId},email.eq.${email}`).order('createdAt', { ascending: false }).limit(30)
          : this.db.from('CallbackRequest').select('*').eq('userId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        this.db.from('ForumPost').select('*').eq('authorId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        this.db.from('ForumComment').select('*').eq('authorId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        email
          ? this.db
              .from('SupportTicket')
              .select('*')
              .or(`createdById.eq.${internalId},createdByEmail.eq.${email},assignedToId.eq.${internalId}`)
              .order('createdAt', { ascending: false })
              .limit(40)
          : this.db
              .from('SupportTicket')
              .select('*')
              .or(`createdById.eq.${internalId},assignedToId.eq.${internalId}`)
              .order('createdAt', { ascending: false })
              .limit(40),
      ),
      safeRows(() =>
        this.db
          .from('Referral')
          .select('*')
          .or(`referrerId.eq.${internalId},refereeId.eq.${internalId}`)
          .order('createdAt', { ascending: false })
          .limit(30),
      ),
      safeRows(() =>
        email
          ? this.db
              .from('MentorBooking')
              .select('*')
              .or(`userId.eq.${internalId},studentEmail.eq.${email}`)
              .order('createdAt', { ascending: false })
              .limit(30)
          : this.db.from('MentorBooking').select('*').eq('userId', internalId).order('createdAt', { ascending: false }).limit(30),
      ),
      safeRows(() =>
        this.db
          .from('AuditLog')
          .select('*')
          .or(`initiatedBy.eq.${internalId},entityId.eq.${internalId}`)
          .order('createdAt', { ascending: false })
          .limit(50),
      ),
    ]);

    type TimelineEvent = {
      id: string;
      category: 'account' | 'loans' | 'documents' | 'ai_tools' | 'support' | 'community' | 'referrals' | 'audit';
      type: string;
      title: string;
      description: string;
      status?: string;
      timestamp: string;
      metadata?: Record<string, any>;
    };

    const timeline: TimelineEvent[] = [];

    if (user.createdAt) {
      timeline.push({
        id: `account-created-${internalId}`,
        category: 'account',
        type: 'ACCOUNT_CREATED',
        title: 'Account Registered',
        description: `Joined platform as ${(user.role || 'user').toUpperCase()}${user.registeredAtIndia ? ` (${user.registeredAtIndia})` : ''}`,
        status: 'completed',
        timestamp: user.createdAt,
      });
    }

    if (user.last_login_at) {
      timeline.push({
        id: `account-login-${internalId}`,
        category: 'account',
        type: 'LAST_LOGIN',
        title: 'Most Recent Sign-In',
        description: [user.last_login_location, user.last_login_device, user.last_login_ip ? `IP ${user.last_login_ip}` : '']
          .filter(Boolean)
          .join(' · ') || 'Authenticated session recorded',
        status: 'active',
        timestamp: user.last_login_at,
        metadata: {
          ip: user.last_login_ip,
          device: user.last_login_device,
          location: user.last_login_location,
        },
      });
    }

    for (const app of applications) {
      timeline.push({
        id: `loan-${app.id}`,
        category: 'loans',
        type: 'LOAN_APPLICATION',
        title: `Loan Application · ${app.bank || 'Partner Bank'}`,
        description: `${app.loanType || 'Education Loan'} for ${app.country || 'Study Abroad'}${app.amount ? ` · ₹${Number(app.amount).toLocaleString('en-IN')}` : ''}${app.universityName ? ` (${app.universityName})` : ''}`,
        status: app.status || 'pending',
        timestamp: app.createdAt || app.date || new Date().toISOString(),
        metadata: { applicationId: app.id, applicationNumber: app.applicationNumber },
      });
    }

    for (const doc of documents) {
      timeline.push({
        id: `doc-${doc.id}`,
        category: 'documents',
        type: 'DOCUMENT_UPLOAD',
        title: `Uploaded Document · ${doc.docType || doc.fileName || 'Document'}`,
        description: `${doc.fileName || doc.docType || 'File'}${doc.status ? ` (${doc.status})` : ''}`,
        status: doc.status || 'uploaded',
        timestamp: doc.uploadedAt || doc.createdAt || new Date().toISOString(),
        metadata: { documentId: doc.id, docType: doc.docType },
      });
    }

    for (const check of eligibilityChecks) {
      timeline.push({
        id: `elig-${check.id}`,
        category: 'ai_tools',
        type: 'ELIGIBILITY_CHECK',
        title: 'Loan Eligibility Check',
        description: `Loan ₹${Number(check.loan || 0).toLocaleString('en-IN')} · Income ₹${Number(check.income || 0).toLocaleString('en-IN')} · Study: ${check.study || 'N/A'}`,
        status: check.eligible === false ? 'not_eligible' : 'eligible',
        timestamp: check.createdAt || new Date().toISOString(),
      });
    }

    for (const ob of onboardingRows) {
      timeline.push({
        id: `onboard-${ob.id}`,
        category: 'loans',
        type: 'ONBOARDING',
        title: 'Onboarding Profile Submitted',
        description: `${ob.targetCountry || ob.studyDestination || 'Study Abroad'}${ob.targetUniversity ? ` · ${ob.targetUniversity}` : ''}${ob.courseName ? ` · ${ob.courseName}` : ''}`,
        status: ob.status || 'submitted',
        timestamp: ob.createdAt || ob.updatedAt || new Date().toISOString(),
      });
    }

    for (const mock of visaMockInterviews) {
      timeline.push({
        id: `visa-${mock.id}`,
        category: 'ai_tools',
        type: 'VISA_MOCK_INTERVIEW',
        title: `AI Visa Mock Interview${mock.country ? ` (${mock.country})` : ''}`,
        description: `${mock.university || 'Visa Practice'}${mock.overallScore !== undefined ? ` · Score: ${mock.overallScore}/100` : ''}`,
        status: mock.verdict || 'completed',
        timestamp: mock.createdAt || new Date().toISOString(),
      });
    }

    for (const inq of universityInquiries) {
      timeline.push({
        id: `inq-${inq.id}`,
        category: 'loans',
        type: 'UNIVERSITY_INQUIRY',
        title: `Lead / Inquiry · ${inq.universityName || inq.type || 'Registration'}`,
        description: inq.message || inq.course || inq.type || 'Submitted inquiry',
        status: inq.status || 'new',
        timestamp: inq.createdAt || new Date().toISOString(),
      });
    }

    for (const cb of callbackRequests) {
      timeline.push({
        id: `cb-${cb.id}`,
        category: 'support',
        type: 'CALLBACK_REQUEST',
        title: 'Requested Callback',
        description: cb.reason || cb.preferredTime || cb.phone || 'Callback scheduled',
        status: cb.status || 'pending',
        timestamp: cb.createdAt || new Date().toISOString(),
      });
    }

    for (const post of forumPosts) {
      timeline.push({
        id: `post-${post.id}`,
        category: 'community',
        type: 'FORUM_POST',
        title: `Community Post · ${post.title || 'Discussion'}`,
        description: (post.content || '').slice(0, 140),
        status: post.category || 'published',
        timestamp: post.createdAt || new Date().toISOString(),
      });
    }

    for (const comment of forumComments) {
      timeline.push({
        id: `comment-${comment.id}`,
        category: 'community',
        type: 'FORUM_COMMENT',
        title: 'Commented on Community Post',
        description: (comment.content || '').slice(0, 140),
        status: 'published',
        timestamp: comment.createdAt || new Date().toISOString(),
      });
    }

    for (const ticket of supportTickets) {
      timeline.push({
        id: `ticket-${ticket.id}`,
        category: 'support',
        type: 'SUPPORT_TICKET',
        title: `Support Ticket ${ticket.ticketNumber || ''} · ${ticket.subject || 'Support Request'}`.trim(),
        description: `${ticket.category || 'General'} · Priority: ${ticket.priority || 'medium'}`,
        status: ticket.status || 'open',
        timestamp: ticket.createdAt || new Date().toISOString(),
        metadata: { ticketNumber: ticket.ticketNumber, priority: ticket.priority },
      });
    }

    for (const ref of referrals) {
      const isReferrer = ref.referrerId === internalId;
      timeline.push({
        id: `ref-${ref.id}`,
        category: 'referrals',
        type: 'REFERRAL',
        title: isReferrer ? 'Referred a Student' : 'Joined via Referral',
        description: ref.refereeEmail || ref.code || `Status: ${ref.status || 'pending'}`,
        status: ref.status || 'pending',
        timestamp: ref.createdAt || new Date().toISOString(),
      });
    }

    for (const booking of mentorBookings) {
      timeline.push({
        id: `mentor-${booking.id}`,
        category: 'community',
        type: 'MENTOR_BOOKING',
        title: 'Mentor Session Booking',
        description: `${booking.topic || booking.notes || '1:1 Mentorship Session'}${booking.scheduledAt ? ` · ${booking.scheduledAt}` : ''}`,
        status: booking.status || 'pending',
        timestamp: booking.createdAt || new Date().toISOString(),
      });
    }

    const aiToolsMap = new Map<
      string,
      {
        toolKey: string;
        toolName: string;
        route: string;
        usageCount: number;
        lastUsedAt: string;
        recentRuns: Array<{ id: string; summary: string; timestamp: string }>;
      }
    >();

    const recordAiTool = (
      toolKey: string,
      toolName: string,
      route: string,
      id: string,
      summary: string,
      timestamp: string,
    ) => {
      const existing = aiToolsMap.get(toolKey);
      if (!existing) {
        aiToolsMap.set(toolKey, {
          toolKey,
          toolName,
          route,
          usageCount: 1,
          lastUsedAt: timestamp,
          recentRuns: [{ id, summary, timestamp }],
        });
      } else {
        existing.usageCount += 1;
        if (new Date(timestamp).getTime() > new Date(existing.lastUsedAt).getTime()) {
          existing.lastUsedAt = timestamp;
        }
        if (existing.recentRuns.length < 10) {
          existing.recentRuns.push({ id, summary, timestamp });
        }
      }
    };

    for (const check of eligibilityChecks) {
      recordAiTool(
        'eligibility_checker',
        'Eligibility Checker',
        '/loan-eligibility',
        `elig-${check.id}`,
        `${check.study || 'Study Abroad'} · Loan ₹${Number(check.loan || 0).toLocaleString('en-IN')}`,
        check.createdAt || new Date().toISOString(),
      );
    }

    for (const interview of visaMockInterviews) {
      recordAiTool(
        'visa_interview',
        'AI Visa Interview Prep',
        '/visa-mock-interview',
        `visa-${interview.id}`,
        `Score: ${interview.overallScore ?? 'N/A'} · ${interview.visaType || 'F1 Student Visa'}`,
        interview.createdAt || new Date().toISOString(),
      );
    }

    for (const app of assignedApplications) {
      const applicantName = [app.firstName, app.lastName].filter(Boolean).join(' ').trim() || app.email || 'Applicant';
      timeline.push({
        id: `assigned-app-${app.id}`,
        category: 'loans',
        type: 'ASSIGNED_APPLICATION',
        title: `Assigned Loan Case · ${app.applicationNumber || app.id?.slice(0, 8)}`,
        description: `${applicantName} · ${app.bank || 'Bank Pending'} · ₹${Number(app.amount || 0).toLocaleString('en-IN')}`,
        status: app.status || 'pending',
        timestamp: app.updatedAt || app.createdAt || new Date().toISOString(),
        metadata: { applicationId: app.id, bank: app.bank, amount: app.amount },
      });
    }

    let aiToolAuditCount = 0;
    const hrRequests: any[] = [];
    for (const log of auditLogs) {
      if (log.entityType === 'staff_hr_request') {
        const c = (log.changes && typeof log.changes === 'object') ? log.changes : {};
        const reqType = c.requestType === 'resign' ? 'Resignation Request' : `${c.leaveType || 'Leave'} Request`;
        const dateInfo = c.requestType === 'resign'
          ? `Last working day: ${c.lastWorkingDay || '—'}`
          : `${c.startDate || '—'} → ${c.endDate || '—'}`;
        hrRequests.push({
          id: log.id,
          requestType: c.requestType || 'leave',
          leaveType: c.leaveType || null,
          startDate: c.startDate || null,
          endDate: c.endDate || null,
          lastWorkingDay: c.lastWorkingDay || null,
          reason: c.reason || '',
          handoverNotes: c.handoverNotes || '',
          status: c.status || 'pending',
          reviewedByName: c.reviewedByName || null,
          reviewedAt: c.reviewedAt || null,
          adminNote: c.adminNote || '',
          createdAt: log.createdAt,
        });
        timeline.push({
          id: `hr-${log.id}`,
          category: 'account',
          type: c.requestType === 'resign' ? 'STAFF_RESIGN_REQUEST' : 'STAFF_LEAVE_REQUEST',
          title: reqType,
          description: `${dateInfo}${c.reason ? ` · ${String(c.reason).slice(0, 100)}` : ''}`,
          status: c.status || 'pending',
          timestamp: log.createdAt || new Date().toISOString(),
        });
        continue;
      }

      if (log.entityType === 'ai_tool' || log.action === 'AI_TOOL_USED') {
        aiToolAuditCount += 1;
        const c = (log.changes && typeof log.changes === 'object') ? log.changes : {};
        const toolKey = c.toolKey || 'ai_tool';
        const toolName = c.toolName || 'AI Tool';
        const route = c.route || '/';
        const summary = c.summary || `Used ${toolName}`;
        const ts = log.createdAt || new Date().toISOString();

        // Avoid double-counting eligibility_checker / visa_interview if already recorded from dedicated tables
        if (!['eligibility_checker', 'visa_interview'].includes(toolKey) || !aiToolsMap.has(toolKey)) {
          recordAiTool(toolKey, toolName, route, `ai-${log.id}`, summary, ts);
        }

        timeline.push({
          id: `ai-${log.id}`,
          category: 'ai_tools',
          type: 'AI_TOOL_USED',
          title: toolName,
          description: summary,
          status: 'used',
          timestamp: ts,
          metadata: { toolKey, route, ...(c.metadata || {}) },
        });
        continue;
      }

      timeline.push({
        id: `audit-${log.id}`,
        category: 'audit',
        type: 'AUDIT_LOG',
        title: `${(log.action || 'ACTION').toUpperCase()} · ${log.entityType || 'system'}`,
        description: typeof log.changes === 'string'
          ? log.changes.slice(0, 140)
          : log.changes
            ? JSON.stringify(log.changes).slice(0, 140)
            : `Entity ${log.entityId}`,
        status: log.action || 'logged',
        timestamp: log.createdAt || new Date().toISOString(),
        metadata: { ipAddress: log.ipAddress, entityType: log.entityType, entityId: log.entityId },
      });
    }

    const aiToolsUsage = Array.from(aiToolsMap.values()).sort(
      (a, b) => new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime(),
    );

    timeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      success: true,
      data: {
        userId: internalId,
        counts: {
          timeline: timeline.length,
          applications: applications.length,
          assignedApplications: assignedApplications.length,
          documents: documents.length,
          eligibilityChecks: eligibilityChecks.length,
          visaMockInterviews: visaMockInterviews.length,
          aiToolsTotal: aiToolsUsage.reduce((sum, t) => sum + t.usageCount, 0),
          aiToolsUnique: aiToolsUsage.length,
          aiToolAuditCount,
          universityInquiries: universityInquiries.length,
          callbackRequests: callbackRequests.length,
          forumPosts: forumPosts.length,
          forumComments: forumComments.length,
          supportTickets: supportTickets.length,
          referrals: referrals.length,
          mentorBookings: mentorBookings.length,
          hrRequests: hrRequests.length,
          auditLogs: auditLogs.length,
        },
        timeline: timeline.slice(0, 150),
        sections: {
          applications,
          assignedApplications,
          documents,
          eligibilityChecks,
          onboarding: onboardingRows,
          visaMockInterviews,
          aiToolsUsage,
          universityInquiries,
          callbackRequests,
          forumPosts,
          forumComments,
          supportTickets,
          referrals,
          mentorBookings,
          hrRequests,
          auditLogs,
        },
      },
    };
  }

  /**
   * Global search across Students, Staff/Team members, and Loan Applications
   * for the Admin dashboard top navbar.
   */
  async adminGlobalSearch(q: string) {
    const clean = (q || '').trim();
    if (!clean) {
      return { students: [], staff: [], applications: [] };
    }

    // Strip characters that would break PostgREST .or() filter syntax
    const safe = clean.replace(/[,()]/g, ' ').trim();
    if (!safe) {
      return { students: [], staff: [], applications: [] };
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safe);

    const userOrParts = [
      `firstName.ilike.%${safe}%`,
      `lastName.ilike.%${safe}%`,
      `email.ilike.%${safe}%`,
      `phoneNumber.ilike.%${safe}%`,
      `mobile.ilike.%${safe}%`,
      `studentId.ilike.%${safe}%`,
      `staffId.ilike.%${safe}%`,
      `referralCode.ilike.%${safe}%`,
      `bank.ilike.%${safe}%`,
      `officeLocation.ilike.%${safe}%`,
    ];
    if (isUuid) {
      userOrParts.push(`id.eq.${safe}`);
    }

    const appOrParts = [
      `applicationNumber.ilike.%${safe}%`,
      `lanNumber.ilike.%${safe}%`,
      `firstName.ilike.%${safe}%`,
      `lastName.ilike.%${safe}%`,
      `email.ilike.%${safe}%`,
      `phone.ilike.%${safe}%`,
      `universityName.ilike.%${safe}%`,
      `bank.ilike.%${safe}%`,
      `userId.ilike.%${safe}%`,
      `assignedTo.ilike.%${safe}%`,
    ];
    if (isUuid) {
      appOrParts.push(`id.eq.${safe}`);
    }

    const staffOrParts = [
      `fullName.ilike.%${safe}%`,
      `email.ilike.%${safe}%`,
      `staffId.ilike.%${safe}%`,
      `phone.ilike.%${safe}%`,
      `department.ilike.%${safe}%`,
      `designation.ilike.%${safe}%`,
    ];

    const [usersRes, staffProfilesRes, appsRes] = await Promise.all([
      this.db
        .from('User')
        .select(
          'id, email, firstName, lastName, phoneNumber, mobile, role, studentId, staffId, officeLocation, bank, referralCode, isRegistered, emailVerified, phoneVerified, createdAt',
        )
        .or(userOrParts.join(','))
        .order('createdAt', { ascending: false })
        .limit(25),
      this.db
        .from('StaffProfile')
        .select('id, linkedUserId, staffId, fullName, email, phone, department, designation')
        .or(staffOrParts.join(','))
        .limit(10),
      this.db
        .from('LoanApplication')
        .select(
          'id, applicationNumber, lanNumber, userId, firstName, lastName, email, phone, bank, loanType, amount, status, stage, progress, universityName, country, assignedTo, createdAt',
        )
        .or(appOrParts.join(','))
        .order('createdAt', { ascending: false })
        .limit(15),
    ]);

    const users = usersRes.data || [];
    const students = users.filter((u: any) => !u.role || u.role === 'user');
    const staffMap = new Map<string, any>();

    for (const u of users) {
      if (u.role && u.role !== 'user') {
        staffMap.set(u.id, u);
      }
    }

    for (const sp of staffProfilesRes.data || []) {
      const targetId = sp.linkedUserId || sp.id;
      const existing = staffMap.get(targetId) || Array.from(staffMap.values()).find((x: any) => x.email && sp.email && x.email.toLowerCase() === sp.email.toLowerCase());
      if (existing) {
        existing.staffProfile = sp;
        if (!existing.staffId && sp.staffId) existing.staffId = sp.staffId;
      } else {
        const nameParts = (sp.fullName || '').trim().split(/\s+/);
        staffMap.set(targetId, {
          id: targetId,
          email: sp.email,
          firstName: nameParts[0] || sp.fullName || '',
          lastName: nameParts.slice(1).join(' '),
          phoneNumber: sp.phone,
          role: 'staff',
          staffId: sp.staffId,
          staffProfile: sp,
        });
      }
    }

    return {
      students: students.slice(0, 10),
      staff: Array.from(staffMap.values()).slice(0, 10),
      applications: appsRes.data || [],
    };
  }
}

