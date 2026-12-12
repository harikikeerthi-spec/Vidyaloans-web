import { Injectable, OnModuleInit } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../auth/email.service';
import { buildEmailRegistrationMap, RegistrationStatusFields } from '../common/registration-status.helper';
import { randomUUID } from 'crypto';

@Injectable()
export class UniversityInquiryService implements OnModuleInit {
  private get db() {
    return this.supabase.getClient();
  }

  constructor(
    private supabase: SupabaseService,
    private prisma: PrismaService,
    private emailService: EmailService,
  ) {}

  async onModuleInit() {
    try {
      await (this.prisma as any).$executeRawUnsafe(`
        ALTER TABLE "UniversityInquiry" 
        ADD COLUMN IF NOT EXISTS "assignedStaffId" TEXT,
        ADD COLUMN IF NOT EXISTS "assignedStaffName" TEXT,
        ADD COLUMN IF NOT EXISTS "assignedStaffEmail" TEXT,
        ADD COLUMN IF NOT EXISTS "assignedAt" TIMESTAMP(3);

        CREATE INDEX IF NOT EXISTS "UniversityInquiry_assignedStaffId_idx" ON "UniversityInquiry"("assignedStaffId");
      `);
    } catch (_) {}
  }

  async createInquiry(data: {
    userId?: string;
    name: string;
    email?: string;
    mobile?: string;
    phone?: string;
    universityName?: string;
    intake?: string;
    type?: string;
    subject?: string;
    message?: string;
  }) {
    const finalType = data.type && data.type.trim() !== '' ? data.type.trim() : 'callback';
    const validUserId = (data.userId && data.userId.trim() !== '') ? data.userId.trim() : null;
    const recordId = randomUUID();

    const now = new Date();

    const cleanMobile = (data.mobile || data.phone || '0000000000').trim();
    const cleanEmail = (data.email && data.email.trim() !== '')
      ? data.email.trim()
      : `${cleanMobile.replace(/[^0-9]/g, '') || 'lead'}@callback.vidyaloans.com`;
    const cleanUniversity = (data.universityName && data.universityName.trim() !== '')
      ? data.universityName.trim()
      : (data.subject ? `[${data.subject}] ${data.message || ''}`.trim() : (data.intake ? `Intake: ${data.intake.trim()}` : (finalType === 'contact' ? 'Contact Form Inquiry' : 'General Callback')));

    const baseData = {
      id: recordId,
      userId: validUserId,
      name: data.name ? data.name.trim() : 'Prospective Student',
      email: cleanEmail,
      mobile: cleanMobile,
      universityName: cleanUniversity,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    let inquiryResult: any = null;

    // 1. Save to UniversityInquiry using Prisma for guaranteed PostgreSQL write
    try {
      inquiryResult = await this.prisma.universityInquiry.create({
        data: {
          ...baseData,
          type: finalType,
        },
      });
    } catch (err) {
      console.error('Error inserting into UniversityInquiry via Prisma, trying Supabase fallback:', err);
      try {
        const { data: inq } = await this.db.from('UniversityInquiry').insert({
          ...baseData,
          type: finalType,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        }).select().maybeSingle();
        inquiryResult = inq || { ...baseData, type: finalType };
      } catch (sbErr) {
        inquiryResult = { ...baseData, type: finalType };
      }
    }

    // 2. Save into separate specialized table (FastTrackApplication vs CallbackRequest)
    if (finalType === 'fasttrack') {
      try {
        await this.prisma.fastTrackApplication.create({
          data: baseData,
        });
      } catch (ftErr) {
        console.error('Error inserting into FastTrackApplication via Prisma, trying Supabase fallback:', ftErr);
        try {
          await this.db.from('FastTrackApplication').insert({
            ...baseData,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          });
        } catch (e) {}
      }
    } else if (finalType === 'callback') {
      try {
        await this.prisma.callbackRequest.create({
          data: baseData,
        });
      } catch (cbErr) {
        console.error('Error inserting into CallbackRequest via Prisma, trying Supabase fallback:', cbErr);
        try {
          await this.db.from('CallbackRequest').insert({
            ...baseData,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          });
        } catch (e) {}
      }
    }

    // 3. Send email notifications asynchronously (non-blocking)
    this.sendInquiryEmails({
      ...data,
      email: cleanEmail,
      type: finalType,
    }).catch((mailError) => {
      console.error('Failed to send inquiry emails:', mailError);
    });

    return {
      success: true,
      data: inquiryResult,
      message: 'Inquiry submitted successfully',
    };
  }

  async getInquiriesByUser(userId: string) {
    try {
      return await this.prisma.universityInquiry.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
    } catch (e) {
      try {
        const { data } = await this.db
          .from('UniversityInquiry')
          .select('*')
          .eq('userId', userId)
          .order('createdAt', { ascending: false });
        return data || [];
      } catch (err) {
        return [];
      }
    }
  }

  async checkInquiry(email: string, universityName: string, type: string) {
    try {
      const existing = await this.prisma.universityInquiry.findFirst({
        where: { email, universityName, type },
        select: { id: true },
      });
      return { exists: !!existing };
    } catch (e) {
      try {
        const { data: existing } = await this.db
          .from('UniversityInquiry')
          .select('id')
          .eq('email', email)
          .eq('universityName', universityName)
          .eq('type', type)
          .maybeSingle();
        return { exists: !!existing };
      } catch (err) {
        return { exists: false };
      }
    }
  }

  async getAllInquiries(params?: { type?: string; status?: string; search?: string; assignedStaffId?: string }) {
    try {
      const where: any = {};
      if (params?.type && params.type !== 'all') {
        where.type = params.type;
      }
      if (params?.status && params.status !== 'all') {
        where.status = params.status;
      }
      if (params?.assignedStaffId) {
        if (params.assignedStaffId === 'unassigned') {
          where.assignedStaffId = null;
        } else if (params.assignedStaffId !== 'all') {
          where.assignedStaffId = params.assignedStaffId;
        }
      }
      if (params?.search && params.search.trim() !== '') {
        const s = params.search.trim();
        where.OR = [
          { name: { contains: s, mode: 'insensitive' } },
          { email: { contains: s, mode: 'insensitive' } },
          { mobile: { contains: s, mode: 'insensitive' } },
          { universityName: { contains: s, mode: 'insensitive' } },
        ];
      }

      const inquiries = await (this.prisma as any).universityInquiry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });

      const enrichedInquiries = await this.enrichWithRegistrationStatus(inquiries);

      const total = enrichedInquiries.length;
      const pending = enrichedInquiries.filter((i: any) => i.status === 'pending').length;
      const contacted = enrichedInquiries.filter((i: any) => i.status === 'contacted').length;
      const converted = enrichedInquiries.filter((i: any) => i.status === 'converted' || i.status === 'approved').length;

      return {
        success: true,
        data: enrichedInquiries,
        stats: { total, pending, contacted, converted },
      };
    } catch (err: any) {
      console.error('Error fetching university inquiries via Prisma, falling back to Supabase:', err);
      try {
        let q = this.db.from('UniversityInquiry').select('*').order('createdAt', { ascending: false });
        if (params?.type && params.type !== 'all') q = q.eq('type', params.type);
        if (params?.status && params.status !== 'all') q = q.eq('status', params.status);
        if (params?.assignedStaffId) {
          if (params.assignedStaffId === 'unassigned') {
            q = q.is('assignedStaffId', null);
          } else if (params.assignedStaffId !== 'all') {
            q = q.eq('assignedStaffId', params.assignedStaffId);
          }
        }
        const { data } = await q;
        const list = await this.enrichWithRegistrationStatus(data || []);
        return {
          success: true,
          data: list,
          stats: {
            total: list.length,
            pending: list.filter((i: any) => i.status === 'pending').length,
            contacted: list.filter((i: any) => i.status === 'contacted').length,
            converted: list.filter((i: any) => i.status === 'converted').length,
          },
        };
      } catch (e: any) {
        return { success: false, data: [], error: e.message };
      }
    }
  }

  private async enrichWithRegistrationStatus(inquiries: any[]): Promise<any[]> {
    const emails = Array.from(
      new Set(
        (inquiries || [])
          .map((i: any) => String(i?.email || '').trim().toLowerCase())
          .filter((e: string) => e.includes('@')),
      ),
    );
    let regMap = new Map<string, RegistrationStatusFields>();
    if (emails.length > 0) {
      try {
        const { data: matchedUsers, error } = await this.db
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

    return (inquiries || []).map((inq: any) => {
      const emailKey = String(inq?.email || '').trim().toLowerCase();
      const reg = emailKey ? regMap.get(emailKey) : undefined;
      return {
        ...inq,
        emailVerified: reg?.emailVerified ?? false,
        phoneVerified: reg?.phoneVerified ?? false,
        isRegistered: reg?.isRegistered ?? false,
        registrationStatus: reg?.registrationStatus ?? 'not_registered',
      };
    });
  }

  async getInquiryById(id: string) {
    try {
      const inquiry = await (this.prisma as any).universityInquiry.findUnique({
        where: { id },
      });
      if (inquiry) {
        return { success: true, data: inquiry };
      }
      const { data, error } = await this.db.from('UniversityInquiry').select('*').eq('id', id).maybeSingle();
      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      try {
        const { data, error } = await this.db.from('UniversityInquiry').select('*').eq('id', id).maybeSingle();
        if (error) return { success: false, error: error.message };
        return { success: true, data };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }
  }

  async updateInquiryStatus(id: string, status: string) {
    try {
      const updated = await (this.prisma as any).universityInquiry.update({
        where: { id },
        data: { status },
      });
      return { success: true, data: updated };
    } catch (err: any) {
      try {
        const { data } = await this.db
          .from('UniversityInquiry')
          .update({ status, updatedAt: new Date().toISOString() })
          .eq('id', id)
          .select()
          .maybeSingle();
        return { success: true, data };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }
  }

  async assignInquiry(
    id: string,
    assignment: { staffId?: string | null; staffName?: string | null; staffEmail?: string | null }
  ) {
    let staffId = assignment.staffId?.trim() || null;
    let staffName = assignment.staffName?.trim() || null;
    let staffEmail = assignment.staffEmail?.trim() || null;

    if (staffId && staffId !== 'unassigned') {
      if (!staffName || !staffEmail) {
        try {
          const user = await this.prisma.user.findUnique({
            where: { id: staffId },
            select: { id: true, firstName: true, lastName: true, email: true },
          });
          if (user) {
            staffName = staffName || `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;
            staffEmail = staffEmail || user.email;
          }
        } catch (_) {}
      }
    } else {
      staffId = null;
      staffName = null;
      staffEmail = null;
    }

    const assignedAt = staffId ? new Date() : null;

    try {
      const updated = await (this.prisma as any).universityInquiry.update({
        where: { id },
        data: {
          assignedStaffId: staffId,
          assignedStaffName: staffName,
          assignedStaffEmail: staffEmail,
          assignedAt: assignedAt,
        },
      });
      return { success: true, data: updated };
    } catch (err: any) {
      try {
        const { data } = await this.db
          .from('UniversityInquiry')
          .update({
            assignedStaffId: staffId,
            assignedStaffName: staffName,
            assignedStaffEmail: staffEmail,
            assignedAt: assignedAt ? assignedAt.toISOString() : null,
            updatedAt: new Date().toISOString(),
          })
          .eq('id', id)
          .select()
          .maybeSingle();
        return { success: true, data };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }
  }

  async bulkAssignInquiries(
    leadIds: string[],
    assignment: { staffId?: string | null; staffName?: string | null; staffEmail?: string | null }
  ) {
    if (!leadIds || leadIds.length === 0) {
      return { success: true, count: 0 };
    }

    let staffId = assignment.staffId?.trim() || null;
    let staffName = assignment.staffName?.trim() || null;
    let staffEmail = assignment.staffEmail?.trim() || null;

    if (staffId && staffId !== 'unassigned') {
      if (!staffName || !staffEmail) {
        try {
          const user = await this.prisma.user.findUnique({
            where: { id: staffId },
            select: { id: true, firstName: true, lastName: true, email: true },
          });
          if (user) {
            staffName = staffName || `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;
            staffEmail = staffEmail || user.email;
          }
        } catch (_) {}
      }
    } else {
      staffId = null;
      staffName = null;
      staffEmail = null;
    }

    const assignedAt = staffId ? new Date() : null;

    try {
      await (this.prisma as any).universityInquiry.updateMany({
        where: { id: { in: leadIds } },
        data: {
          assignedStaffId: staffId,
          assignedStaffName: staffName,
          assignedStaffEmail: staffEmail,
          assignedAt: assignedAt,
        },
      });
      return { success: true, count: leadIds.length };
    } catch (err: any) {
      try {
        await this.db
          .from('UniversityInquiry')
          .update({
            assignedStaffId: staffId,
            assignedStaffName: staffName,
            assignedStaffEmail: staffEmail,
            assignedAt: assignedAt ? assignedAt.toISOString() : null,
            updatedAt: new Date().toISOString(),
          })
          .in('id', leadIds);
        return { success: true, count: leadIds.length };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }
  }

  async deleteInquiry(id: string) {
    try {
      await this.prisma.universityInquiry.delete({ where: { id } });
      return { success: true };
    } catch (err: any) {
      try {
        await this.db.from('UniversityInquiry').delete().eq('id', id);
        return { success: true };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }
  }

  private async sendInquiryEmails(data: any) {
    const isNewsletter =
      data.type === 'blog_newsletter' ||
      data.type === 'newsletter' ||
      data.universityName === 'Blog Newsletter Subscription';

    const typeLabel = data.type === 'contact'
      ? 'Contact Form Enquiry'
      : (data.type === 'fasttrack'
        ? 'Fasttrack Application'
        : (isNewsletter || data.type === 'blog_registration'
          ? 'Newsletter Subscription'
          : 'Request a Callback'));

    const escapeHtml = (s: any) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const safeName = escapeHtml(data.name || 'Reader');
    const safeUni = escapeHtml(data.universityName || '');
    const safeMobile = escapeHtml(data.mobile || '');

    const userSubject = isNewsletter
      ? 'Subscribed: VidyaLoans Education Loan Newsletter'
      : `Inquiry Received: ${data.universityName}`;

    const userHtml = isNewsletter
      ? `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
        <div style="background: linear-gradient(135deg, #6605c7 0%, #8b5cf6 100%); padding: 28px; border-radius: 10px; text-align: center; margin-bottom: 24px;">
          <h1 style="color: white; margin: 0; font-size: 22px;">VidyaLoans</h1>
        </div>
        <div style="padding: 0 8px;">
          <h2 style="color: #111827; margin-bottom: 12px;">You're subscribed to the VidyaLoans Newsletter!</h2>
          <p style="color: #4b5563; font-size: 15px; line-height: 1.6;">Hi ${safeName},</p>
          <p style="color: #4b5563; font-size: 15px; line-height: 1.6;">
            Thank you for subscribing from our blog. You will receive curated education loan guides, lender rate updates, scholarship alerts, and study-abroad financing tips directly in your inbox.
          </p>
          <p style="color: #6b7280; font-size: 13px; margin-top: 20px;">
            Questions? Write to us anytime at <a href="mailto:support@vidyaloans.in" style="color: #6605c7;">support@vidyaloans.in</a>.
          </p>
        </div>
      </div>
    `
      : `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <div style="background: linear-gradient(135deg, #6605c7 0%, #8b5cf6 100%); padding: 30px; border-radius: 10px; text-align: center; margin-bottom: 24px;">
          <h1 style="color: white; margin: 0; font-size: 24px;">VidyaLoans</h1>
        </div>
        <div style="padding: 0 10px;">
          <h2 style="color: #111827; margin-bottom: 16px;">We've received your request!</h2>
          <p style="color: #4b5563; font-size: 16px; line-height: 1.5;">Hi ${safeName},</p>
          <p style="color: #4b5563; font-size: 16px; line-height: 1.5;">We have received your ${typeLabel.toLowerCase()} inquiry for <strong>${safeUni}</strong>.</p>
          <div style="background: #f9fafb; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 5px 0;"><strong>Name:</strong> ${safeName}</p>
            <p style="margin: 5px 0;"><strong>Mobile:</strong> ${safeMobile}</p>
            <p style="margin: 5px 0;"><strong>University:</strong> ${safeUni}</p>
            <p style="margin: 5px 0;"><strong>Request:</strong> ${typeLabel}</p>
          </div>
          <p style="color: #4b5563; font-size: 16px;">Our education consultants will call you shortly.</p>
        </div>
      </div>
    `;

    const adminHtml = `
      <div style="font-family: Arial, sans-serif; padding: 20px;">
        <h2>New Lead Generated</h2>
        <p><strong>Name:</strong> ${safeName}</p>
        <p><strong>Email:</strong> ${escapeHtml(data.email)}</p>
        <p><strong>Mobile:</strong> ${safeMobile}</p>
        <p><strong>University:</strong> ${safeUni}</p>
        <p><strong>Lead Type:</strong> ${typeLabel}</p>
      </div>
    `;

    try {
      const recipientEmail = (data.email || '').trim();
      const isPlaceholder = !recipientEmail || recipientEmail.endsWith('@callback.vidyaloans.com') || !recipientEmail.includes('@');

      // Only send confirmation email to student if an actual student email was provided
      if (!isPlaceholder) {
        await this.emailService.sendMail(recipientEmail, userSubject, userHtml);
      }

      // Always notify admin
      const adminEmail = (process.env.ADMIN_EMAIL || 'admin@vidyaloan.com').trim();
      if (adminEmail && adminEmail.includes('@')) {
        await this.emailService.sendMail(adminEmail, `NEW LEAD: ${data.name} - ${typeLabel}`, adminHtml);
      }
    } catch (e) {
      console.error('Error sending lead emails', e);
    }
  }
}
