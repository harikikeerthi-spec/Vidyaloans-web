import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { SupabaseService } from '../supabase/supabase.service';
import { buildEmailRegistrationMap, RegistrationStatusFields } from '../common/registration-status.helper';

export type CallerLeadStatus =
  | 'pending'
  | 'no_answer'
  | 'busy'
  | 'callback'
  | 'interested'
  | 'not_interested'
  | 'converted';

export interface CallHistoryEntry {
  id: string;
  timestamp: string;
  status: CallerLeadStatus;
  notes?: string;
  callerName?: string;
  callerEmail?: string;
  nextFollowUpAt?: string;
}

export interface CallerLead {
  id: string;
  batchId: string;
  batchName: string;
  name: string;
  phone: string;
  email?: string;
  country?: string;
  university?: string;
  loanAmount?: string;
  source?: string;
  notes?: string;
  status: CallerLeadStatus;
  assignedTo?: string;
  callAttempts: number;
  lastCalledAt?: string;
  nextFollowUpAt?: string;
  convertedAt?: string;
  convertedInquiryId?: string;
  callHistory: CallHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CallerBatch {
  id: string;
  name: string;
  importedBy?: string;
  totalImported: number;
  createdAt: string;
}

interface CallerStore {
  batches: CallerBatch[];
  leads: CallerLead[];
}

const VALID_STATUSES = new Set<CallerLeadStatus>([
  'pending',
  'no_answer',
  'busy',
  'callback',
  'interested',
  'not_interested',
  'converted',
]);

@Injectable()
export class CallerService {
  constructor(private readonly supabase: SupabaseService) {}

  private getStorePath(): string {
    const dir = path.join(process.cwd(), 'scratch');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'caller_leads.json');
  }

  private readStore(): CallerStore {
    const file = this.getStorePath();
    if (!fs.existsSync(file)) {
      return { batches: [], leads: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        batches: Array.isArray(parsed?.batches) ? parsed.batches : [],
        leads: Array.isArray(parsed?.leads) ? parsed.leads : [],
      };
    } catch {
      return { batches: [], leads: [] };
    }
  }

  private writeStore(store: CallerStore): void {
    const file = this.getStorePath();
    fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf8');
  }

  private normalizePhone(raw: string): string {
    return String(raw || '').replace(/[^\d+]/g, '').trim();
  }

  async getLeads(filters?: { status?: string; batchId?: string; search?: string }) {
    const store = this.readStore();
    const allLeads = store.leads;

    const statusFilter = (filters?.status || 'all').toLowerCase();
    const batchFilter = filters?.batchId || 'all';
    const q = (filters?.search || '').trim().toLowerCase();

    const filtered = allLeads.filter((lead) => {
      if (statusFilter !== 'all' && lead.status !== statusFilter) return false;
      if (batchFilter !== 'all' && lead.batchId !== batchFilter) return false;
      if (q) {
        const hay = `${lead.name} ${lead.phone} ${lead.email || ''} ${lead.country || ''} ${lead.university || ''} ${lead.batchName} ${lead.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Dynamically cross-check each lead email against User registration & OTP status
    const emails = Array.from(
      new Set(
        filtered
          .map((l) => String(l.email || '').trim().toLowerCase())
          .filter((e) => e.includes('@')),
      ),
    );
    let regMap = new Map<string, RegistrationStatusFields>();
    if (emails.length > 0) {
      try {
        const { data: matchedUsers, error } = await this.supabase
          .getClient()
          .from('User')
          .select('email, emailVerified, emailVerifiedAt, phoneVerified, phoneVerifiedAt, isRegistered, registrationSource, last_login_at, refreshToken')
          .in('email', emails);
        if (!error && Array.isArray(matchedUsers)) {
          regMap = buildEmailRegistrationMap(matchedUsers);
        }
      } catch {
        // Safe fallback: treat unmatched or unavailable schema as not_registered
      }
    }

    const enrichedLeads = filtered.map((lead) => {
      const emailKey = String(lead.email || '').trim().toLowerCase();
      const reg = emailKey ? regMap.get(emailKey) : undefined;
      return {
        ...lead,
        emailVerified: reg?.emailVerified ?? false,
        phoneVerified: reg?.phoneVerified ?? false,
        isRegistered: reg?.isRegistered ?? false,
        registrationStatus: reg?.registrationStatus ?? 'not_registered',
      };
    });

    const counts = {
      total: allLeads.length,
      pending: allLeads.filter((l) => l.status === 'pending').length,
      called: allLeads.filter((l) => l.callAttempts > 0).length,
      interested: allLeads.filter((l) => l.status === 'interested').length,
      callback: allLeads.filter((l) => l.status === 'callback').length,
      noAnswer: allLeads.filter((l) => l.status === 'no_answer' || l.status === 'busy').length,
      notInterested: allLeads.filter((l) => l.status === 'not_interested').length,
      converted: allLeads.filter((l) => l.status === 'converted').length,
    };

    return {
      success: true,
      data: {
        leads: enrichedLeads,
        batches: store.batches,
        counts,
      },
    };
  }

  async importBulk(
    payload: {
      batchName?: string;
      assignedTo?: string;
      rows: Array<Record<string, any>>;
    },
    actor?: { email?: string; firstName?: string; lastName?: string },
  ) {
    const rows = Array.isArray(payload?.rows) ? payload.rows : [];
    if (rows.length === 0) {
      throw new BadRequestException('No rows provided for import.');
    }

    const store = this.readStore();
    const now = new Date().toISOString();
    const batchId = `batch-${randomUUID().slice(0, 8)}`;
    const batchName =
      (payload?.batchName || '').trim() ||
      `Bulk Import · ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;

    const existingPhones = new Set(
      store.leads.map((l) => this.normalizePhone(l.phone)).filter(Boolean),
    );

    const newLeads: CallerLead[] = [];
    let skipped = 0;

    for (const row of rows) {
      const name = String(row.name || row.fullName || row.studentName || '').trim();
      const phone = this.normalizePhone(row.phone || row.mobile || row.phoneNumber || row.contact || '');
      if (!phone || phone.length < 7) {
        skipped++;
        continue;
      }

      if (existingPhones.has(phone)) {
        skipped++;
        continue;
      }
      existingPhones.add(phone);

      newLeads.push({
        id: randomUUID(),
        batchId,
        batchName,
        name: name || 'Unknown Contact',
        phone,
        email: String(row.email || '').trim().toLowerCase() || undefined,
        country: String(row.country || row.destination || '').trim() || undefined,
        university: String(row.university || '').trim() || undefined,
        loanAmount: String(row.loanAmount || row.amount || '').trim() || undefined,
        source: String(row.source || 'Bulk Import').trim(),
        notes: String(row.notes || '').trim() || undefined,
        status: 'pending',
        assignedTo: (payload?.assignedTo || '').trim() || actor?.email || undefined,
        callAttempts: 0,
        callHistory: [],
        createdAt: now,
        updatedAt: now,
      });
    }

    if (newLeads.length === 0) {
      return {
        success: false,
        message: 'All rows were either invalid (missing phone) or duplicate phone numbers.',
        importedCount: 0,
        skippedCount: skipped,
      };
    }

    const batch: CallerBatch = {
      id: batchId,
      name: batchName,
      importedBy: actor?.email || 'Admin',
      totalImported: newLeads.length,
      createdAt: now,
    };

    store.batches.unshift(batch);
    store.leads = [...newLeads, ...store.leads];
    this.writeStore(store);

    return {
      success: true,
      message: `Imported ${newLeads.length} contact(s) into "${batchName}"${skipped > 0 ? ` (${skipped} skipped)` : ''}.`,
      importedCount: newLeads.length,
      skippedCount: skipped,
      batch,
    };
  }

  async createSingleLead(
    payload: Record<string, any>,
    actor?: { email?: string },
  ) {
    const phone = this.normalizePhone(payload.phone || payload.mobile || '');
    if (!phone || phone.length < 7) {
      throw new BadRequestException('Valid phone number is required.');
    }

    const store = this.readStore();
    const now = new Date().toISOString();
    const lead: CallerLead = {
      id: randomUUID(),
      batchId: 'manual',
      batchName: 'Manual Entry',
      name: String(payload.name || '').trim() || 'Unknown Contact',
      phone,
      email: String(payload.email || '').trim().toLowerCase() || undefined,
      country: String(payload.country || '').trim() || undefined,
      university: String(payload.university || '').trim() || undefined,
      loanAmount: String(payload.loanAmount || '').trim() || undefined,
      source: 'Manual Entry',
      notes: String(payload.notes || '').trim() || undefined,
      status: 'pending',
      assignedTo: actor?.email || undefined,
      callAttempts: 0,
      callHistory: [],
      createdAt: now,
      updatedAt: now,
    };

    store.leads.unshift(lead);
    this.writeStore(store);

    return { success: true, data: lead };
  }

  async logCallOutcome(
    id: string,
    payload: {
      status?: string;
      notes?: string;
      nextFollowUpAt?: string;
      incrementAttempt?: boolean;
      name?: string;
      email?: string;
      country?: string;
      loanAmount?: string;
    },
    actor?: { email?: string; firstName?: string; lastName?: string },
  ) {
    const store = this.readStore();
    const idx = store.leads.findIndex((l) => l.id === id);
    if (idx === -1) {
      throw new NotFoundException('Caller lead not found.');
    }

    const lead = store.leads[idx];
    const now = new Date().toISOString();
    const nextStatus = (payload.status || lead.status) as CallerLeadStatus;
    if (!VALID_STATUSES.has(nextStatus)) {
      throw new BadRequestException(`Invalid status: ${payload.status}`);
    }

    const shouldIncrement = payload.incrementAttempt !== false;
    const callerName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ').trim() ||
      actor?.email ||
      'Caller';

    const historyEntry: CallHistoryEntry = {
      id: randomUUID(),
      timestamp: now,
      status: nextStatus,
      notes: (payload.notes || '').trim() || undefined,
      callerName,
      callerEmail: actor?.email,
      nextFollowUpAt: payload.nextFollowUpAt || undefined,
    };

    const updated: CallerLead = {
      ...lead,
      name: payload.name !== undefined ? String(payload.name).trim() || lead.name : lead.name,
      email: payload.email !== undefined ? String(payload.email).trim().toLowerCase() || undefined : lead.email,
      country: payload.country !== undefined ? String(payload.country).trim() || undefined : lead.country,
      loanAmount: payload.loanAmount !== undefined ? String(payload.loanAmount).trim() || undefined : lead.loanAmount,
      status: nextStatus,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : lead.notes,
      nextFollowUpAt: payload.nextFollowUpAt !== undefined ? payload.nextFollowUpAt || undefined : lead.nextFollowUpAt,
      callAttempts: shouldIncrement ? lead.callAttempts + 1 : lead.callAttempts,
      lastCalledAt: shouldIncrement ? now : lead.lastCalledAt,
      callHistory: shouldIncrement ? [historyEntry, ...(lead.callHistory || [])] : lead.callHistory,
      updatedAt: now,
    };

    store.leads[idx] = updated;
    this.writeStore(store);

    return { success: true, data: updated };
  }

  async convertToLead(
    id: string,
    actor?: { email?: string; firstName?: string; lastName?: string },
  ) {
    const store = this.readStore();
    const idx = store.leads.findIndex((l) => l.id === id);
    if (idx === -1) {
      throw new NotFoundException('Caller lead not found.');
    }

    const lead = store.leads[idx];
    const now = new Date().toISOString();
    let convertedInquiryId = lead.convertedInquiryId;

    // Best-effort sync into UniversityInquiry table so it also appears in Registration Leads
    try {
      const db = this.supabase.getClient();
      const inquiryId = randomUUID();
      const summary = [
        lead.country ? `Country: ${lead.country}` : null,
        lead.loanAmount ? `Loan: ${lead.loanAmount}` : null,
        lead.university ? `University: ${lead.university}` : null,
        `Source: Caller Dialer (${lead.batchName})`,
        lead.notes ? `Notes: ${lead.notes}` : null,
      ]
        .filter(Boolean)
        .join(' | ');

      const { error } = await db.from('UniversityInquiry').insert({
        id: inquiryId,
        name: lead.name,
        email: lead.email || `${lead.phone}@caller-lead.local`,
        mobile: lead.phone,
        universityName: summary,
        type: 'caller_converted',
        status: 'new',
        createdAt: now,
      });

      if (!error) {
        convertedInquiryId = inquiryId;
      }
    } catch {
      // Non-blocking if DB is offline or table differs
    }

    const callerName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ').trim() ||
      actor?.email ||
      'Caller';

    const updated: CallerLead = {
      ...lead,
      status: 'converted',
      convertedAt: now,
      convertedInquiryId,
      callHistory: [
        {
          id: randomUUID(),
          timestamp: now,
          status: 'converted',
          notes: 'Converted to Registration Lead',
          callerName,
          callerEmail: actor?.email,
        },
        ...(lead.callHistory || []),
      ],
      updatedAt: now,
    };

    store.leads[idx] = updated;
    this.writeStore(store);

    return {
      success: true,
      message: `${lead.name} converted to lead successfully.`,
      data: updated,
    };
  }

  async deleteLead(id: string) {
    const store = this.readStore();
    const before = store.leads.length;
    store.leads = store.leads.filter((l) => l.id !== id);
    if (store.leads.length === before) {
      throw new NotFoundException('Caller lead not found.');
    }
    this.writeStore(store);
    return { success: true, message: 'Lead deleted.' };
  }

  async deleteBatch(batchId: string) {
    const store = this.readStore();
    store.batches = store.batches.filter((b) => b.id !== batchId);
    store.leads = store.leads.filter((l) => l.batchId !== batchId);
    this.writeStore(store);
    return { success: true, message: 'Batch and its contacts deleted.' };
  }
}
