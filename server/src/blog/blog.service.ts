  // @ts-nocheck
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../auth/email.service';
import { AuthService } from '../auth/auth.service';
import { UsersService } from '../users/users.service';
import { randomUUID } from 'crypto';
import { sanitizeBlogContentWithMetadata } from '../common/utils/html-sanitizer.util';

/**
 * Prevents a blog post from storing our own homepage, `/blog` index, or internal
 * paths as its `canonicalUrl`. Returns `''` so the frontend defaults to the post's
 * own `/blog/<slug>` self-canonical; only external syndication URLs are preserved.
 */
function sanitizeBlogCanonicalUrl(rawCanonical: unknown): string {
  const raw = typeof rawCanonical === 'string' ? rawCanonical.trim() : '';
  if (!raw) return '';
  if (raw.startsWith('/')) return '';

  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const isOwnDomain =
      host === 'vidyaloans.in' ||
      host === 'vidyaloans.com' ||
      host === 'localhost' ||
      host === '127.0.0.1';
    if (isOwnDomain) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

@Injectable()
export class BlogService {
  private get db() {
    return this.supabase.getClient();
  }

  constructor(
    private supabase: SupabaseService,
    private prisma: PrismaService,
    private emailService: EmailService,
    private authService: AuthService,
    private usersService: UsersService,
  ) {}

  async createBlogInquiry(data: {
    name?: string;
    fullName?: string;
    phone?: string;
    mobile?: string;
    phoneNumber?: string;
    email?: string;
    country?: string;
    targetCountry?: string;
    amount?: string;
    loanAmount?: string;
    university?: string;
    targetCourse?: string;
    blogTitle?: string;
    blogSlug?: string;
    source?: string;
    details?: Record<string, any>;
    [key: string]: any;
  }) {
    const rawData = data || {};
    const leadName = (rawData.name || rawData.fullName || rawData['student_full_name'] || rawData['student_name'] || '').trim();
    const leadMobile = (rawData.phone || rawData.mobile || rawData.phoneNumber || rawData['mobile_number'] || '').trim();

    if (!leadName || !leadMobile) {
      throw new BadRequestException('Student name and mobile/phone number are required');
    }

    const leadEmail = (rawData.email || '').trim() || `blog-lead-${Date.now()}@vidyaloans.com`;
    const leadCountry = rawData.country || rawData.targetCountry || rawData['target_country'] || rawData.university || 'Study Abroad';
    const leadAmount = rawData.amount || rawData.loanAmount || rawData['loan_amount'] || rawData['loan_amount_required'] || rawData.targetCourse || 'Not Specified';
    const recordId = randomUUID();

    const isRegistrationPage = rawData.source === 'registration_page' || rawData.blogSlug === '/registration';
    const leadType = isRegistrationPage ? 'registration_lead' : 'blog_registration';

    if (isRegistrationPage) {
      const cleanRegEmail = (rawData.email || '').trim().toLowerCase();
      if (!cleanRegEmail) {
        throw new BadRequestException('A valid email address is required for registration');
      }
      this.authService.verifyStudentEmailToken(rawData.emailVerificationToken, cleanRegEmail);
    }

    const parts = [leadCountry];
    if (leadAmount && leadAmount !== 'Not Specified') parts.push(`[${leadAmount}]`);
    if (rawData.targetCourse) parts.push(`[${rawData.targetCourse}]`);
    if (rawData.blogTitle && !isRegistrationPage) parts.push(`(Blog: ${rawData.blogTitle})`);
    else if (isRegistrationPage) parts.push(`(Source: Registration Form)`);
    const universityDescriptor = parts.filter(Boolean).join(' ');

    // Store standard UTC timestamp; frontend formats in Asia/Kolkata (IST)
    const now = new Date();

    const inquiryRecord = {
      id: recordId,
      name: leadName,
      email: leadEmail,
      mobile: leadMobile,
      universityName: universityDescriptor.substring(0, 255),
      type: leadType,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    let savedResult: any = null;

    // 1. Persist in UniversityInquiry table via Prisma
    try {
      savedResult = await this.prisma.universityInquiry.create({
        data: inquiryRecord,
      });
    } catch (prismaErr) {
      console.warn('Prisma UniversityInquiry write failed, falling back to Supabase:', prismaErr);
      try {
        const { data: sbInq } = await this.db.from('UniversityInquiry').insert({
          ...inquiryRecord,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        }).select().maybeSingle();
        savedResult = sbInq || inquiryRecord;
      } catch (sbErr) {
        savedResult = inquiryRecord;
      }
    }

    // 1.5 If registration page submission, ensure a Student User record exists so it appears in /admin/users/students
    if (isRegistrationPage && data.email) {
      const cleanRegEmail = data.email.trim().toLowerCase();
      try {
        const existingUser = await this.usersService.findOne(cleanRegEmail);
        if (!existingUser) {
          const nameParts = leadName.split(/\s+/).filter(Boolean);
          const firstName = nameParts[0] || leadName;
          const lastName = nameParts.slice(1).join(' ') || '';
          await this.usersService.create({
            email: cleanRegEmail,
            firstName,
            lastName,
            phoneNumber: leadMobile,
            mobile: leadMobile,
            role: 'user',
          });
          void this.emailService
            .sendDashboardWelcomeEmail(cleanRegEmail, firstName, lastName)
            .catch((err) => console.warn('[BlogService] Student welcome email failed:', err?.message));
        }
      } catch (userErr) {
        console.warn('[BlogService.createBlogInquiry] Non-fatal error creating student user from registration:', userErr);
      }
    }

    // 2. Also register in CallbackRequest for CRM follow-up queues
    try {
      await this.prisma.callbackRequest.create({
        data: {
          id: randomUUID(),
          name: leadName,
          email: leadEmail,
          mobile: leadMobile,
          universityName: universityDescriptor.substring(0, 255),
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        },
      });
    } catch (cbErr) {
      try {
        await this.db.from('CallbackRequest').insert({
          id: randomUUID(),
          name: leadName,
          email: leadEmail,
          mobile: leadMobile,
          universityName: universityDescriptor.substring(0, 255),
          status: 'pending',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      } catch (e) {}
    }

    // 3. Send notifications asynchronously (non-blocking)
    try {
      this.sendBlogInquiryNotifications({
        name: leadName,
        phone: leadMobile,
        email: data.email ? leadEmail : null,
        country: leadCountry,
        amount: leadAmount,
        blogTitle: data.blogTitle || 'Education Loan Guide',
        details: data.details,
      }).catch((mailErr) => {
        console.error('Failed to dispatch blog lead emails:', mailErr);
      });
    } catch (e) {
      // ignore async email failure
    }

    return {
      success: true,
      message: 'Your registration has been submitted successfully! Our education loan advisor will contact you within 15 minutes.',
      data: {
        id: recordId,
        name: leadName,
        status: 'pending',
      },
    };
  }

  private async sendBlogInquiryNotifications(info: {
    name: string;
    phone: string;
    email?: string | null;
    country: string;
    amount: string;
    blogTitle: string;
    details?: any;
  }) {
    if (!this.emailService) return;

    const adminEmail = process.env.ADMIN_EMAIL || 'support@vidyaloans.in';
    const adminHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 24px; text-align: center; color: #ffffff;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.025em;">⚡ New Blog Lead Registration</h2>
          <p style="margin: 6px 0 0; font-size: 13px; color: #e0e7ff;">Captured from VidyaLoans Knowledge Base</p>
        </div>
        <div style="padding: 24px;">
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin-bottom: 20px;">
            <p style="margin: 6px 0; font-size: 14px;"><strong>Student Name:</strong> ${info.name}</p>
            <p style="margin: 6px 0; font-size: 14px;"><strong>Phone / WhatsApp:</strong> <a href="tel:${info.phone}" style="color: #4f46e5; text-decoration: none; font-weight: 700;">${info.phone}</a></p>
            ${info.email ? `<p style="margin: 6px 0; font-size: 14px;"><strong>Email:</strong> ${info.email}</p>` : ''}
            <p style="margin: 6px 0; font-size: 14px;"><strong>Target Country / Program:</strong> ${info.country}</p>
            <p style="margin: 6px 0; font-size: 14px;"><strong>Required Loan Amount:</strong> ${info.amount}</p>
            <p style="margin: 6px 0; font-size: 14px;"><strong>Source Article:</strong> ${info.blogTitle}</p>
          </div>
          <p style="font-size: 12px; color: #64748b; text-align: center; margin: 0;">VidyaLoans CRM • Instant Lead Notification</p>
        </div>
      </div>
    `;

    try {
      await this.emailService.sendMail(
        adminEmail,
        `⚡ NEW LEAD: ${info.name} (${info.country} - ${info.amount})`,
        adminHtml,
      );
    } catch (err) {
      console.warn('Could not send admin lead email:', err);
    }

    if (info.email && info.email.includes('@') && !info.email.startsWith('blog-lead-')) {
      const studentHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.05);">
          <div style="background: linear-gradient(135deg, #6605c7 0%, #7c3aed 100%); padding: 32px 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.02em;">VidyaLoans</h1>
            <p style="margin: 8px 0 0; font-size: 13px; color: #ede9fe; font-weight: 500;">Registration Confirmed • Dedicated Loan Advisory</p>
          </div>
          <div style="padding: 28px 24px;">
            <h2 style="color: #1a1626; font-size: 18px; margin-top: 0; font-weight: 700;">Hi ${info.name},</h2>
            <p style="color: #334155; font-size: 14px; line-height: 1.6; margin-bottom: 16px;">
              Thank you for registering your education loan consultation request with VidyaLoans.
            </p>
            
            <div style="background: #faf8fd; border: 1px solid #ede9fe; border-radius: 12px; padding: 18px; margin: 20px 0;">
              <h3 style="margin: 0 0 12px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #6605c7; font-weight: 700;">Your Registered Details</h3>
              <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
                <tr>
                  <td style="padding: 5px 0; color: #64748b; font-weight: 600; width: 40%;">Full Name:</td>
                  <td style="padding: 5px 0; font-weight: 700; color: #1a1626;">${info.name}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Phone / WhatsApp:</td>
                  <td style="padding: 5px 0; font-weight: 700; color: #1a1626;">${info.phone}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Target Country:</td>
                  <td style="padding: 5px 0; font-weight: 700; color: #1a1626;">${info.country}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Required Loan Amount:</td>
                  <td style="padding: 5px 0; font-weight: 700; color: #6605c7;">${info.amount}</td>
                </tr>
                ${info.details?.location ? `<tr><td style="padding: 5px 0; color: #64748b; font-weight: 600;">Location:</td><td style="padding: 5px 0; font-weight: 700; color: #1a1626;">${info.details.location}</td></tr>` : ''}
              </table>
            </div>

            <p style="color: #334155; font-size: 14px; line-height: 1.6;">
              A certified VidyaLoans Education Loan Specialist is reviewing pre-approved options for you across 15+ partner banks (SBI, HDFC Credila, Axis Bank, ICICI Bank, Avanse, Auxilo, and international lenders). We will contact you at <strong>${info.phone}</strong> within <strong>15 minutes</strong>.
            </p>
            
            <div style="background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 10px; padding: 14px 16px; margin: 24px 0 20px;">
              <p style="margin: 0; font-size: 12px; color: #5b21b6; font-weight: 600; line-height: 1.5;">
                🔒 100% Free Doorstep Support • Zero CIBIL Impact • Best Interest Rate Guarantee
              </p>
            </div>
            
            <p style="color: #64748b; font-size: 13px; margin: 20px 0 0; line-height: 1.5;">
              Warm regards,<br />
              <strong style="color: #1a1626;">Team VidyaLoans</strong><br />
              <span style="font-size: 12px; color: #94a3b8;">Overseas Education Financing Platform</span>
            </p>
          </div>
        </div>
      `;
      try {
        await this.emailService.sendMail(
          info.email,
          `Loan Assessment & Counselling Registration Confirmed - VidyaLoans`,
          studentHtml,
        );
      } catch (e) {
        console.warn('Could not send user confirmation email:', e);
      }
    }
  }

  private normalizeTagName(tag: string) {
    return (tag || '').trim().replace(/^#/, '').toLowerCase();
  }

  private slugifyTag(tag: string) {
    return this.normalizeTagName(tag).replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }

  private async upsertTags(tagNames: string[]) {
    const normalized = Array.from(new Set((tagNames || []).map((t) => this.normalizeTagName(t)).filter(Boolean)));
    if (!normalized.length) return [];

    return Promise.all(
      normalized.map(async (name) => {
        const { data: existing } = await this.db.from('Tag').select('id').eq('name', name).single();
        if (existing) return existing;
        const { data: created } = await this.db.from('Tag').insert({ name, slug: this.slugifyTag(name) }).select('id').single();
        return created;
      }),
    );
  }

  private convertBlocksToHtml(blocks: any[]): string {
    if (!Array.isArray(blocks)) return '';
    return blocks
      .map((block) => {
        const styleStr = block.style
          ? Object.entries(block.style)
              .map(([k, v]) => {
                const cssKey = k.replace(/([A-Z])/g, '-$1').toLowerCase();
                return `${cssKey}: ${v};`;
              })
              .join(' ')
          : '';
        const styleAttr = styleStr ? ` style="${styleStr}"` : '';

        const getLinkAttrs = (targetUrl?: string, inNewTab?: boolean, nofollow?: boolean) => {
          if (!targetUrl) return '';
          const target = inNewTab ? ' target="_blank"' : '';
          const relParts = [];
          if (inNewTab) relParts.push('noopener', 'noreferrer');
          if (nofollow) relParts.push('nofollow');
          const rel = relParts.length ? ` rel="${relParts.join(' ')}"` : '';
          return ` href="${targetUrl}"${target}${rel}`;
        };

        switch (block.type) {
          case 'heading': {
            const linkAttrs = getLinkAttrs(block.url || block.link, block.openInNewTab, block.addNofollow);
            const inner = linkAttrs ? `<a${linkAttrs}>${block.content || ''}</a>` : (block.content || '');
            const rawLvl = Number(block.level || (block.headingType ? block.headingType.replace('h', '') : 2));
            const lvl = Math.min(Math.max(isNaN(rawLvl) ? 2 : rawLvl, 1), 6);
            const headingId = (block.content || `heading-${lvl}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/(^-|-$)/g, '');
            return `<h${lvl} id="${headingId}"${styleAttr}>${inner}</h${lvl}>`;
          }
          case 'text':
            return `<p${styleAttr}>${block.content || ''}</p>`;
          case 'table_of_contents': {
            const tocTitle = block.title || block.tocOptions?.title || 'Table of Contents';
            const headings = blocks
              .filter((b) => b.type === 'heading' && b.content?.trim())
              .map((b) => {
                const rawLvl = Number(b.level || (b.headingType ? b.headingType.replace('h', '') : 2));
                const lvl = Math.min(Math.max(isNaN(rawLvl) ? 2 : rawLvl, 1), 6);
                const headingId = (b.content || `heading-${lvl}`)
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/(^-|-$)/g, '');
                return { title: b.content, level: lvl, id: headingId };
              });

            const linksHtml = headings.length > 0
              ? headings.map((h, i) => {
                  const paddingLeft = Math.max(0, (h.level - 1) * 12);
                  return `<li style="padding-left: ${paddingLeft}px" class="py-1">
                    <a href="#${h.id}" class="text-indigo-600 hover:text-indigo-800 hover:underline text-sm font-semibold flex items-center gap-1.5">
                      <span class="text-xs text-slate-400 font-mono">${i + 1}.</span>
                      <span>${h.title}</span>
                    </a>
                  </li>`;
                }).join('')
              : '<li class="text-xs text-slate-400 italic">No headings found in article yet</li>';

            return `<nav class="blog-toc my-6 p-5 bg-gradient-to-br from-slate-50 to-indigo-50/30 rounded-2xl border border-indigo-100 shadow-xs"${styleAttr}>
              <div class="text-sm font-black text-slate-900 mb-3 flex items-center gap-2">
                <span class="material-symbols-outlined text-indigo-600 text-lg">toc</span>
                <span>${tocTitle}</span>
              </div>
              <ul class="space-y-1 list-none pl-0 mb-0">${linksHtml}</ul>
            </nav>`;
          }
          case 'table': {
            const tableData = block.tableData || {
              headers: ['Feature', 'Bank Rate', 'Details'],
              rows: [
                ['Collateral-Free Limit', 'Up to ₹75 Lakhs', 'Instant pre-approval'],
                ['Interest Rate', 'From 8.5% p.a.', 'Tax benefit under 80E'],
                ['Moratorium Period', 'Course + 1 Year', 'Zero payment during study'],
              ],
              hasHeader: true,
              isStriped: true,
            };
            const headers = Array.isArray(tableData.headers) ? tableData.headers : [];
            const rows = Array.isArray(tableData.rows) ? tableData.rows : [];
            const hasHeader = tableData.hasHeader !== false;
            const isStriped = !!tableData.isStriped;

            const headerHtml = hasHeader && headers.length > 0
              ? `<thead class="bg-slate-100 text-slate-800 text-xs font-bold uppercase tracking-wider">
                  <tr>${headers.map((h: string) => `<th class="px-4 py-3 text-left border-b border-slate-200">${h}</th>`).join('')}</tr>
                </thead>`
              : '';

            const rowsHtml = rows.map((row: string[], rIdx: number) => {
              const bgClass = isStriped && rIdx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white';
              const cells = (Array.isArray(row) ? row : []).map((cell: string) => `<td class="px-4 py-3 text-slate-700 text-sm border-b border-slate-200/80">${cell}</td>`).join('');
              return `<tr class="${bgClass} hover:bg-slate-50 transition-colors">${cells}</tr>`;
            }).join('');

            return `<div class="blog-table-wrapper my-6 overflow-x-auto rounded-xl border border-slate-200 shadow-xs"${styleAttr}>
              <table class="min-w-full divide-y divide-slate-200 text-left border-collapse">
                ${headerHtml}
                <tbody class="divide-y divide-slate-100">${rowsHtml}</tbody>
              </table>
            </div>`;
          }
          case 'cover_image': {
            const aspect = block.style?.aspectRatio || '21/9';
            const maxH = block.style?.maxHeight || '380px';
            const rad = block.style?.borderRadius || '20px';
            const overlay = block.title ? `<div class="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-900/30 to-transparent flex items-end p-6"><h2 class="text-white text-xl sm:text-2xl font-bold">${block.title}</h2></div>` : '';
            return `<div class="blog-cover-page my-8 not-prose"><div class="relative overflow-hidden shadow-xl" style="border-radius: ${rad};"><img src="${block.content || ''}" class="w-full block object-cover" style="aspect-ratio: ${aspect}; max-height: ${maxH};" alt="${block.title || 'Cover'}" />${overlay}</div></div>`;
          }
          case 'journey_card': {
            const cardTitle = block.title || 'Start Your Education Loan Journey';
            const cardDesc = block.content || 'Explore education financing assistance through VidyaLoans.';
            const btnText = block.buttonText || 'Visit VidyaLoans →';
            const btnUrl = block.buttonUrl || '/apply-loan';
            const bgGradient = block.bgGradient || 'linear-gradient(135deg, #0d213f 0%, #152e55 100%)';
            return `<div class="blog-cta-card not-prose my-10 rounded-2xl p-6 md:p-8 shadow-xl" style="background: ${bgGradient}; border: 1px solid rgba(255, 255, 255, 0.08); color: #ffffff;">
              <h3 class="text-xl md:text-2xl font-bold tracking-tight mb-2" style="color: #ffffff !important; margin-top: 0;">${cardTitle}</h3>
              <p class="text-sm md:text-base leading-relaxed mb-6" style="color: #cbd5e1 !important;">${cardDesc}</p>
              <div class="mb-2">
                <a href="${btnUrl}" target="_blank" rel="noopener noreferrer" style="color: #38bdf8 !important; font-weight: 700; text-decoration: none;">
                  <span>${btnText}</span>
                </a>
              </div>
            </div>`;
          }
          case 'image': {
            const linkAttrs = getLinkAttrs(block.url || block.link, block.openInNewTab, block.addNofollow);
            const imgTag = `<img src="${block.content || ''}" alt="Blog Image"${styleAttr} />`;
            const inner = linkAttrs ? `<a${linkAttrs}>${imgTag}</a>` : imgTag;
            return `<div class="blog-image-wrapper">${inner}</div>`;
          }
          case 'video': {
            const content = block.content || '';
            const isNativeVideo = content.startsWith('data:video/') || content.startsWith('blob:') || /\.(mp4|webm|ogg|mov)(\?|$)/i.test(content);
            if (isNativeVideo) {
              return `<div class="blog-video-wrapper my-4"><video controls src="${content}" class="w-full rounded-xl"${styleAttr}></video></div>`;
            }
            let embedUrl = content;
            const ytMatch = content.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
            if (ytMatch && ytMatch[1]) {
              embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
            } else {
              const vimeoMatch = content.match(/vimeo\.com\/(?:video\/)?([0-9]+)/i);
              if (vimeoMatch && vimeoMatch[1]) {
                embedUrl = `https://player.vimeo.com/video/${vimeoMatch[1]}`;
              }
            }
            return `<div class="blog-video-wrapper my-4 aspect-video w-full rounded-xl overflow-hidden shadow-sm"><iframe src="${embedUrl}" class="w-full h-full" frameborder="0" allowfullscreen${styleAttr}></iframe></div>`;
          }
          case 'button': {
            const btnUrl = block.buttonUrl || block.url || block.link || '/apply-loan';
            const isNewTab = block.buttonNewTab ?? block.openInNewTab ?? true;
            const linkAttrs = getLinkAttrs(btnUrl, isNewTab, block.addNofollow);
            const btnText = block.buttonText || block.content || 'Explore Loan Options';
            return `<div class="my-8 text-center not-prose blog-button-wrapper"><a${linkAttrs} class="blog-btn inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl shadow-xl shadow-indigo-600/25 text-sm uppercase tracking-wider transition-all transform hover:-translate-y-0.5" style="background-color: #4f46e5 !important; color: #ffffff !important; display: inline-flex; align-items: center; justify-content: center; padding: 14px 32px; border-radius: 16px; font-weight: 700; text-decoration: none; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; box-shadow: 0 10px 25px -5px rgba(79, 70, 229, 0.4);${styleAttr ? styleAttr.replace(/^style="/, '; ') : '"'}>${btnText} &rarr;</a></div>`;
          }
          case 'link': {
            const linkAttrs = getLinkAttrs(block.url || block.link || '#', block.openInNewTab, block.addNofollow);
            return `<div class="blog-link-wrapper"><a${linkAttrs} class="blog-link font-bold text-indigo-600 hover:underline"${styleAttr}>${block.content || block.url || 'Learn More'} &rarr;</a></div>`;
          }
          case 'cta': {
            const ctaUrl = block.buttonUrl || block.url || block.link || '/apply-loan';
            const isNewTab = block.buttonNewTab ?? block.openInNewTab ?? true;
            const linkAttrs = getLinkAttrs(ctaUrl, isNewTab, block.addNofollow);
            const btnText = block.buttonText || 'Apply Now &rarr;';
            return `<div class="blog-cta-card not-prose p-6 sm:p-8 my-8 bg-gradient-to-r from-indigo-50 to-purple-50 rounded-3xl border border-indigo-100 shadow-md text-center"${styleAttr}>
              <h3 class="text-xl sm:text-2xl font-extrabold text-indigo-950 mb-2">${block.title || 'Ready to Fund Your Education?'}</h3>
              <p class="text-sm text-slate-600 mb-6 max-w-xl mx-auto">${block.content || 'Compare pre-approved loan options from 15+ top banks with 100% paperless verification.'}</p>
              <div><a${linkAttrs} class="inline-flex items-center gap-2 px-8 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/30 transition-all" style="background-color: #4f46e5 !important; color: #ffffff !important; display: inline-flex; padding: 12px 28px; border-radius: 14px; font-weight: 700; text-decoration: none;">${btnText}</a></div>
            </div>`;
          }
          case 'alert':
            return `<div class="blog-alert-box p-4 my-4 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-950 text-xs font-semibold"${styleAttr}><strong>${block.title || 'Important'}:</strong> ${block.content || ''}</div>`;
          case 'list': {
            const isOrdered = block.listType === 'ordered';
            const items = (block.items && block.items.length > 0)
              ? block.items.map((it: any) => `<li>${it.title || it.content || it}</li>`).join('')
              : (block.content || '')
                  .split('\n')
                  .filter((s: string) => s.trim().length > 0)
                  .map((item: string) => `<li>${item.replace(/^[•\-\*\d+\.]\s*/, '')}</li>`)
                  .join('');
            return isOrdered ? `<ol${styleAttr}>${items}</ol>` : `<ul${styleAttr}>${items}</ul>`;
          }
          case 'quote':
            return `<blockquote${styleAttr}>${block.content || ''}</blockquote>`;
          case 'code':
            return `<pre${styleAttr}><code>${block.content || ''}</code></pre>`;
          case 'image_box': {
            return `<div class="blog-image-box p-4 my-4 rounded-2xl border border-slate-200"${styleAttr}>${block.url ? `<img src="${block.url}" alt="${block.title || 'Image'}" class="w-full rounded-xl mb-3" />` : ''}<h3 class="text-lg font-bold text-slate-900">${block.title || ''}</h3><p class="text-sm text-slate-600 mt-1">${block.content || ''}</p></div>`;
          }
          case 'testimonial': {
            return `<div class="blog-testimonial p-6 my-4 bg-purple-50/50 border border-purple-100 rounded-2xl"${styleAttr}><div class="text-amber-400 mb-2">★★★★★</div><p class="italic text-slate-700 mb-3">"${block.content || ''}"</p><strong>${block.title || ''}</strong><div class="text-xs text-slate-500">${block.subtitle || ''}</div></div>`;
          }
          case 'icon': {
            return `<div class="blog-icon-box text-center my-4"${styleAttr}><span class="material-symbols-outlined text-4xl text-rose-600">${block.iconName || 'verified'}</span><p class="font-bold text-sm mt-1">${block.title || ''}</p></div>`;
          }
          case 'icon_box': {
            return `<div class="blog-icon-card flex items-start gap-4 p-4 my-4 rounded-xl border border-slate-200"${styleAttr}><span class="material-symbols-outlined text-3xl text-indigo-600 shrink-0">${block.iconName || 'account_balance'}</span><div><h4 class="font-bold text-slate-900">${block.title || ''}</h4><p class="text-sm text-slate-600 mt-1">${block.content || ''}</p></div></div>`;
          }
          case 'social_icons': {
            const links = (block.items || []).map((it: any) => `<a href="${it.url || '#'}" target="_blank" class="px-3 py-1 bg-slate-100 rounded-lg text-xs font-bold text-slate-700">${it.title}</a>`).join(' ');
            return `<div class="blog-social-links my-4"${styleAttr}><p class="text-xs font-bold mb-2">${block.title || 'Follow Us'}:</p><div class="flex gap-2 flex-wrap">${links}</div></div>`;
          }
          case 'image_gallery': {
            const imgs = (block.items || []).map((it: any) => `<img src="${it.url}" alt="${it.title || 'Gallery'}" class="rounded-xl object-cover w-full h-40" />`).join('');
            return `<div class="blog-gallery grid grid-cols-2 sm:grid-cols-3 gap-3 my-4"${styleAttr}>${imgs}</div>`;
          }
          case 'image_carousel': {
            const items = block.items || [];
            if (!items.length) return '';
            const carouselId = `msn_slideshow_${block.id || Math.random().toString(36).substring(2, 8)}`;
            const total = items.length;

            const slidesHtml = items.map((it: any, idx: number) => {
              const detailsHtml = Array.isArray(it.details) && it.details.length > 0
                ? `<div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <p class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Key Highlights & Duties</p>
                    <ul class="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      ${it.details.map((d: string) => `<li class="flex items-start gap-1.5"><span class="text-emerald-500 font-bold">✓</span><span>${d}</span></li>`).join('')}
                    </ul>
                  </div>`
                : '';

              return `
                <div class="slideshow-slide ${idx === 0 ? 'block' : 'hidden'}" data-slide-index="${idx}">
                  <!-- Hero Image Container -->
                  <div class="relative w-full h-80 sm:h-96 bg-slate-900 rounded-t-xl overflow-hidden group">
                    <img src="${it.url || 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?w=1200'}" alt="${it.title || 'Slide'}" class="w-full h-full object-cover" />
                    <div class="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none"></div>

                    <!-- Slide Badge -->
                    <div class="absolute top-4 left-4 z-10 flex items-center gap-2">
                      <span class="px-3 py-1 bg-slate-900/80 backdrop-blur-md text-white text-xs font-bold rounded-full border border-white/20">
                        Slide ${idx + 1} of ${total}
                      </span>
                      ${it.salary ? `<span class="px-3 py-1 bg-emerald-600/90 backdrop-blur-md text-white text-xs font-bold rounded-full shadow-sm">💰 ${it.salary}</span>` : ''}
                    </div>

                    <!-- Prev/Next Controls inside Hero -->
                    <div class="absolute inset-y-0 left-0 right-0 flex items-center justify-between px-3 pointer-events-none">
                      <button type="button" class="btn-prev pointer-events-auto p-2.5 rounded-full bg-black/60 hover:bg-indigo-600 text-white shadow-lg transition backdrop-blur-sm cursor-pointer" aria-label="Previous Slide">
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
                      </button>
                      <button type="button" class="btn-next pointer-events-auto p-2.5 rounded-full bg-black/60 hover:bg-indigo-600 text-white shadow-lg transition backdrop-blur-sm cursor-pointer" aria-label="Next Slide">
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
                      </button>
                    </div>

                    <!-- Caption & Credit -->
                    ${it.caption || it.credit ? `
                      <div class="absolute bottom-3 left-4 right-4 z-10 text-[11px] text-slate-300 flex items-center justify-between">
                        <span>${it.caption || ''}</span>
                        ${it.credit ? `<span class="opacity-75">Photo: ${it.credit}</span>` : ''}
                      </div>
                    ` : ''}
                  </div>

                  <!-- Story Text & Information -->
                  <div class="p-6 bg-white dark:bg-slate-900 border-x border-b border-slate-200 dark:border-slate-800 rounded-b-xl">
                    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
                      <h3 class="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                        ${idx + 1}. ${it.title || ''}
                      </h3>
                      <div class="flex items-center gap-2">
                        ${it.salary ? `<span class="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold rounded-lg">💰 ${it.salary}</span>` : ''}
                        ${it.requirements ? `<span class="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-semibold rounded-lg">🎓 ${it.requirements}</span>` : ''}
                      </div>
                    </div>
                    <p class="text-slate-700 dark:text-slate-300 text-sm sm:text-base leading-relaxed">
                      ${it.content || ''}
                    </p>
                    ${detailsHtml}
                  </div>
                </div>
              `;
            }).join('');

            const sidebarThumbnailsHtml = items.map((it: any, idx: number) => `
              <button type="button" class="sidebar-item w-full text-left p-2.5 rounded-xl border transition flex items-center gap-3 cursor-pointer ${idx === 0 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 ring-2 ring-indigo-500/20' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'}" data-goto-index="${idx}">
                <div class="w-14 h-12 rounded-lg overflow-hidden shrink-0 bg-slate-800 relative">
                  <img src="${it.url || 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?w=200'}" alt="${it.title || ''}" class="w-full h-full object-cover" />
                  <span class="absolute bottom-0.5 right-0.5 px-1 bg-black/70 text-[9px] font-bold text-white rounded">${idx + 1}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-bold text-slate-900 dark:text-white truncate">${it.title || `Slide ${idx + 1}`}</p>
                  ${it.salary ? `<p class="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">💰 ${it.salary}</p>` : `<p class="text-[11px] text-slate-500 truncate">${it.requirements || ''}</p>`}
                </div>
              </button>
            `).join('');

            return `
              <div id="${carouselId}" class="msn-story-slideshow my-8 bg-slate-50/60 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm"${styleAttr}>
                <!-- Top Header Bar -->
                <div class="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div class="flex items-center gap-2">
                    <span class="px-2.5 py-1 bg-indigo-600 text-white text-[11px] font-black uppercase tracking-wider rounded-md">MSN Story</span>
                    <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${block.title || 'Slide Story Gallery'}</h4>
                  </div>
                  <div class="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                    <span>Use arrows or sidebar to explore</span>
                  </div>
                </div>

                <!-- 2-Column Responsive Layout: Slide Viewport + Sidebar Outline -->
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <!-- Main Slide Area -->
                  <div class="lg:col-span-8">
                    ${slidesHtml}
                  </div>

                  <!-- Sidebar Navigation Outline -->
                  <div class="lg:col-span-4 flex flex-col">
                    <div class="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex-1 flex flex-col">
                      <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
                        <span class="text-xs font-black uppercase tracking-wider text-slate-500">All Slides (${total})</span>
                        <span class="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">Click to read</span>
                      </div>
                      <div class="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                        ${sidebarThumbnailsHtml}
                      </div>
                    </div>
                  </div>
                </div>

                <script>
                  (function() {
                    var root = document.getElementById('${carouselId}');
                    if (!root) return;
                    var slides = root.querySelectorAll('.slideshow-slide');
                    var sidebarItems = root.querySelectorAll('.sidebar-item');
                    var prevBtns = root.querySelectorAll('.btn-prev');
                    var nextBtns = root.querySelectorAll('.btn-next');
                    var currentIndex = 0;
                    var total = slides.length;

                    function showSlide(index) {
                      if (index < 0) index = total - 1;
                      if (index >= total) index = 0;
                      currentIndex = index;

                      slides.forEach(function(s, i) {
                        if (i === currentIndex) {
                          s.classList.remove('hidden');
                          s.classList.add('block');
                        } else {
                          s.classList.add('hidden');
                          s.classList.remove('block');
                        }
                      });

                      sidebarItems.forEach(function(b, i) {
                        if (i === currentIndex) {
                          b.classList.add('bg-indigo-50/80', 'dark:bg-indigo-950/40', 'border-indigo-300', 'dark:border-indigo-700', 'ring-2', 'ring-indigo-500/20');
                          b.classList.remove('bg-slate-50', 'dark:bg-slate-800/60', 'border-slate-200', 'dark:border-slate-700');
                          try { b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch(e) {}
                        } else {
                          b.classList.remove('bg-indigo-50/80', 'dark:bg-indigo-950/40', 'border-indigo-300', 'dark:border-indigo-700', 'ring-2', 'ring-indigo-500/20');
                          b.classList.add('bg-slate-50', 'dark:bg-slate-800/60', 'border-slate-200', 'dark:border-slate-700');
                        }
                      });
                    }

                    prevBtns.forEach(function(btn) {
                      btn.addEventListener('click', function(e) {
                        e.stopPropagation();
                        showSlide(currentIndex - 1);
                      });
                    });

                    nextBtns.forEach(function(btn) {
                      btn.addEventListener('click', function(e) {
                        e.stopPropagation();
                        showSlide(currentIndex + 1);
                      });
                    });

                    sidebarItems.forEach(function(item) {
                      item.addEventListener('click', function() {
                        var target = parseInt(item.getAttribute('data-goto-index') || '0', 10);
                        showSlide(target);
                      });
                    });
                  })();
                </script>
              </div>
            `;
          }
          case 'icon_list': {
            const listItems = (block.items || []).map((it: any) => `<li class="flex items-center gap-2 text-sm text-slate-700"><span class="text-emerald-600 font-bold">✓</span><span>${it.title}</span></li>`).join('');
            return `<div class="blog-icon-list my-4"${styleAttr}><p class="font-bold text-xs mb-2">${block.title || 'Highlights'}:</p><ul class="space-y-1.5 list-none pl-0">${listItems}</ul></div>`;
          }
          case 'counter': {
            return `<div class="blog-counter text-center p-6 my-4 bg-slate-50 rounded-2xl border border-slate-200"${styleAttr}><div class="text-4xl font-extrabold text-indigo-600 font-mono">${block.prefix || ''}${block.value || ''}${block.suffix || ''}</div><p class="text-sm font-semibold text-slate-700 mt-1">${block.title || ''}</p></div>`;
          }
          case 'progress_bar': {
            return `<div class="blog-progress my-4 p-4 rounded-xl border border-slate-100"${styleAttr}><div class="flex justify-between text-xs font-bold mb-1"><span>${block.title || ''}</span><span>${block.value || 94}%</span></div><div class="w-full bg-slate-200 rounded-full h-3"><div class="bg-indigo-600 h-3 rounded-full" style="width: ${block.value || 94}%"></div></div></div>`;
          }
          case 'nested_tabs': {
            const tabsHtml = (block.items || []).map((t: any) => `<div class="my-2 p-3 bg-slate-50 rounded-xl"><strong class="text-xs text-indigo-600">${t.title}:</strong> <span class="text-xs text-slate-700">${t.content || ''}</span></div>`).join('');
            return `<div class="blog-tabs my-4 border border-slate-200 rounded-2xl p-4"${styleAttr}><h4 class="font-bold text-sm mb-2">${block.title || ''}</h4>${tabsHtml}</div>`;
          }
          case 'nested_accordion': {
            const accHtml = (block.items || []).map((a: any) => `<details class="border border-slate-200 rounded-xl p-3 bg-slate-50 my-1.5"><summary class="font-bold text-xs cursor-pointer text-slate-800">${a.title}</summary><div class="pt-2 text-xs text-slate-600">${a.content || ''}</div></details>`).join('');
            return `<div class="blog-accordion my-4"${styleAttr}><h4 class="font-bold text-sm mb-2">${block.title || ''}</h4>${accHtml}</div>`;
          }
          case 'rating': {
            return `<div class="blog-rating text-center p-4 my-4 bg-amber-50/50 rounded-2xl border border-amber-200"${styleAttr}><div class="text-amber-500 text-xl font-bold">★ ★ ★ ★ ★</div><p class="font-bold text-sm text-slate-800">${block.title || '4.9 / 5 Rating'}</p><p class="text-xs text-slate-500">${block.subtitle || ''}</p></div>`;
          }
          case 'html': {
            return block.content || '';
          }
          case 'shortcode': {
            return `<div class="blog-shortcode my-4 p-3 bg-slate-100 border border-slate-300 rounded-xl font-mono text-xs text-slate-700">${block.content || ''}</div>`;
          }
          case 'menu_anchor': {
            return `<a id="${block.content || 'anchor'}" class="blog-anchor"></a>`;
          }
          case 'read_more': {
            return `<!--more-->`;
          }
          case 'sidebar': {
            return `<div class="blog-sidebar-callout p-4 my-4 bg-slate-50 border border-slate-200 rounded-xl"${styleAttr}><h4 class="font-bold text-xs text-indigo-600 uppercase mb-1">${block.title || 'Sidebar'}</h4><p class="text-xs text-slate-600">${block.content || ''}</p></div>`;
          }
          case 'google_maps': {
            return `<div class="blog-map my-4 rounded-xl overflow-hidden aspect-video border border-slate-200"${styleAttr}><iframe src="https://maps.google.com/maps?q=${encodeURIComponent(block.content || 'London')}&t=&z=13&ie=UTF8&iwloc=&output=embed" class="w-full h-full border-0"></iframe></div>`;
          }
          case 'soundcloud': {
            return `<div class="blog-audio my-4 p-4 bg-orange-50 border border-orange-200 rounded-xl"${styleAttr}><p class="font-bold text-xs text-orange-700">${block.title || 'SoundCloud Audio'}</p><audio controls src="${block.content || ''}" class="w-full mt-2"></audio></div>`;
          }
          case 'text_path': {
            return `<div class="blog-text-path my-4 text-center text-sm font-bold tracking-widest text-indigo-700"${styleAttr}>${block.title || block.content || ''}</div>`;
          }
          case 'link_bio': {
            const bioLinks = (block.items || []).map((it: any) => `<a href="${it.url || '/apply'}" class="block py-2.5 px-4 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-indigo-700 shadow-xs mb-2">${it.title}</a>`).join('');
            return `<div class="blog-link-in-bio my-6 p-6 bg-gradient-to-b from-indigo-50 to-purple-50 rounded-3xl text-center max-w-md mx-auto border border-indigo-200"${styleAttr}><h3 class="font-extrabold text-lg text-slate-900 mb-1">${block.title || ''}</h3><p class="text-xs text-slate-500 mb-4">${block.subtitle || ''}</p><div>${bioLinks}</div></div>`;
          }
          case 'tags': {
            const rawTags = Array.isArray(block.tags) && block.tags.length > 0
              ? block.tags
              : (Array.isArray(block.items) && block.items.length > 0
                  ? block.items.map((it: any) => it.title || it)
                  : (block.content ? block.content.split(',').map((s: string) => s.trim()).filter(Boolean) : []));
            const pills = rawTags.map((t: string) => `<span class="inline-flex items-center px-3 py-1 bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-purple-800 text-xs font-bold rounded-full mr-2 mb-2 transition-colors border border-slate-200">#${t.replace(/^#/, '')}</span>`).join('');
            return `<div class="blog-tags-widget my-6 pt-4 border-t border-slate-100"${styleAttr}><p class="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">${block.title || 'Tags & Topics'}</p><div class="flex flex-wrap gap-1">${pills}</div></div>`;
          }
          case 'split_content':
          case 'container': {
            const config = block.splitConfig || {};
            const layout = config.layoutType || 'image_text';
            const ratio = config.ratio || '50_50';
            const vAlign = config.verticalAlign || 'center';
            const cardStyle = config.cardStyle || 'clean';

            let leftSpan = 'md:col-span-6';
            let rightSpan = 'md:col-span-6';
            if (ratio === '40_60') { leftSpan = 'md:col-span-5'; rightSpan = 'md:col-span-7'; }
            else if (ratio === '60_40') { leftSpan = 'md:col-span-7'; rightSpan = 'md:col-span-5'; }
            else if (ratio === '33_67') { leftSpan = 'md:col-span-4'; rightSpan = 'md:col-span-8'; }

            const alignClass = vAlign === 'top' ? 'items-start' : vAlign === 'bottom' ? 'items-end' : 'items-center';

            let containerClass = 'blog-split-container not-prose my-8 p-5 sm:p-7 rounded-3xl transition-all';
            if (cardStyle === 'card') {
              containerClass += ' bg-white border border-slate-200/80 shadow-md shadow-slate-100/50';
            } else if (cardStyle === 'gradient') {
              containerClass += ' bg-gradient-to-br from-indigo-50/70 via-purple-50/40 to-slate-50 border border-indigo-100 shadow-sm';
            } else if (cardStyle === 'bordered') {
              containerClass += ' bg-slate-50/40 border-2 border-dashed border-slate-200';
            } else {
              containerClass += ' bg-transparent';
            }

            const renderImageCol = (imgUrl?: string, caption?: string, alt?: string) => {
              const src = imgUrl || 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?q=80&w=800';
              return `<div class="relative w-full overflow-hidden rounded-2xl shadow-md border border-slate-200/60 bg-slate-100 group">
                <img src="${src}" alt="${alt || 'Blog illustration'}" class="w-full h-full object-cover max-h-[440px] transition-transform duration-500 hover:scale-[1.02]" />
                ${caption ? `<div class="p-2.5 bg-slate-900/75 backdrop-blur-xs text-white text-[11px] font-medium text-center">${caption}</div>` : ''}
              </div>`;
            };

            const renderContentCol = (title?: string, content?: string, items?: string[], btnText?: string, btnUrl?: string, btnNewTab?: boolean) => {
              const titleHtml = title ? `<h3 class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mb-3 leading-snug">${title}</h3>` : '';
              const contentHtml = content ? `<p class="text-slate-600 text-sm sm:text-base leading-relaxed mb-4 whitespace-pre-line">${content}</p>` : '';
              const itemsHtml = (items && items.length > 0)
                ? `<ul class="space-y-2 mb-5 pl-0 list-none">
                    ${items.map(it => `<li class="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 font-medium">
                      <span class="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-2xs">✓</span>
                      <span>${it}</span>
                    </li>`).join('')}
                  </ul>`
                : '';
              const btnHtml = btnText ? `<div class="pt-1">
                <a href="${btnUrl || '/apply'}"${btnNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''} class="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-indigo-600/20 transition-all hover:scale-[1.02]">
                  <span>${btnText}</span>
                  <span class="material-symbols-outlined text-[16px]">arrow_forward</span>
                </a>
              </div>` : '';

              return `<div class="flex flex-col justify-center">${titleHtml}${contentHtml}${itemsHtml}${btnHtml}</div>`;
            };

            let leftColHtml = '';
            let rightColHtml = '';

            if (layout === 'image_text') {
              leftColHtml = renderImageCol(config.leftImageUrl, config.leftImageCaption, config.leftImageAlt);
              rightColHtml = renderContentCol(config.rightTitle, config.rightContent, config.rightItems, config.buttonText, config.buttonUrl, config.buttonNewTab);
            } else if (layout === 'text_image') {
              leftColHtml = renderContentCol(config.leftTitle, config.leftContent, config.leftItems, config.buttonText, config.buttonUrl, config.buttonNewTab);
              rightColHtml = renderImageCol(config.rightImageUrl, config.rightImageCaption, config.rightImageAlt);
            } else {
              // text_text: Left side matter and Right side matter
              leftColHtml = renderContentCol(config.leftTitle, config.leftContent, config.leftItems);
              rightColHtml = renderContentCol(config.rightTitle, config.rightContent, config.rightItems, config.buttonText, config.buttonUrl, config.buttonNewTab);
            }

            return `<div class="${containerClass}"${styleAttr}>
              <div class="grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8 ${alignClass}">
                <div class="${leftSpan} w-full">${leftColHtml}</div>
                <div class="${rightSpan} w-full">${rightColHtml}</div>
              </div>
            </div>`;
          }
          case 'registration_form': {
            const fConfig = block.formConfig || {
              formTitle: 'Instant Loan Inquiry & Registration',
              formSubtitle: 'Fill details for instant loan eligibility assessment & expert callback within 15 minutes.',
              formButtonText: 'Register & Check Eligibility',
              badgeText: 'Instant Assessment',
              footerNote: '🔒 100% Free Service • No CIBIL Impact • Doorstep Support',
              fields: [
                { id: "f_name", label: "Student Full Name", name: "name", type: "text", placeholder: "Enter student full name", required: true, colSpan: "full" },
                { id: "f_phone", label: "Mobile / WhatsApp Number", name: "phone", type: "tel", placeholder: "+91 98765 43210", required: true, colSpan: "half" },
                { id: "f_email", label: "Email Address", name: "email", type: "email", placeholder: "student@example.com", required: false, colSpan: "half" },
                { id: "f_country", label: "Target Country", name: "country", type: "select", options: ["USA", "United Kingdom", "Canada", "Australia", "Germany", "Ireland", "India"], required: true, colSpan: "half" },
                { id: "f_amount", label: "Loan Amount Required", name: "amount", type: "select", options: ["₹10L - ₹25L", "₹25L - ₹50L", "₹50L - ₹75L", "₹75 Lakhs+"], required: true, colSpan: "half" },
              ],
            };
            const fields = fConfig.fields && fConfig.fields.length > 0 ? fConfig.fields : [];
            const fieldsHtml = fields.map((f: any) => {
              const colClass = f.colSpan === 'full' ? 'md:col-span-2' : 'md:col-span-1';
              const reqAttr = f.required ? 'required' : '';
              const reqStar = f.required ? '<span class="text-rose-500 ml-0.5">*</span>' : '';
              const fieldName = f.name || f.label.toLowerCase().replace(/[^a-z0-9]/g, '_');
              if (f.type === 'select') {
                const opts = (f.options && f.options.length > 0 ? f.options : ['Option 1', 'Option 2'])
                  .map((opt: string) => `<option value="${opt}">${opt}</option>`)
                  .join('');
                return `<div class="${colClass}">
                  <label class="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">${f.label}${reqStar}</label>
                  <select name="${fieldName}" ${reqAttr} class="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-2 focus:ring-indigo-100 transition-all">${opts}</select>
                </div>`;
              }
              return `<div class="${colClass}">
                <label class="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">${f.label}${reqStar}</label>
                <input type="${f.type}" name="${fieldName}" ${reqAttr} placeholder="${f.placeholder || ''}" class="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-2 focus:ring-indigo-100 transition-all" />
              </div>`;
            }).join('');

            return `<div class="blog-inquiry-widget not-prose bg-white p-6 md:p-8 rounded-3xl border border-indigo-100 shadow-xl shadow-indigo-100/50 relative overflow-hidden transition-all max-w-2xl mx-auto my-10"${styleAttr}>
              <div class="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600"></div>
              <div class="mb-5">
                <span class="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 text-[10px] font-black uppercase tracking-wider rounded-full mb-2.5 border border-indigo-100">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  ${fConfig.badgeText || 'Instant Assessment'}
                </span>
                <h3 class="text-xl md:text-2xl font-extrabold text-slate-900 mb-1.5 tracking-tight">${fConfig.formTitle || 'Instant Loan Inquiry & Registration'}</h3>
                <p class="text-slate-500 text-xs leading-relaxed">${fConfig.formSubtitle || 'Fill details for instant loan eligibility assessment & expert callback within 15 minutes.'}</p>
              </div>
              <div class="blog-form-error hidden mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"></div>
              <form action="/api/blogs/inquiry" method="POST" class="blog-inquiry-form space-y-3.5" onsubmit="return window.handleBlogLeadSubmit ? window.handleBlogLeadSubmit(this, event) : true;">
                <input type="hidden" name="source" value="blog_register_standalone" />
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">${fieldsHtml}</div>
                <button type="submit" class="btn-submit-inquiry w-full mt-3 py-3.5 px-5 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700 hover:from-emerald-700 hover:to-indigo-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-600/25 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer">
                  <span class="btn-text font-bold">${fConfig.formButtonText || 'Register & Check Eligibility'}</span>
                  <span class="btn-arrow font-bold">&rarr;</span>
                </button>
                <p class="text-[11px] text-center text-slate-400 mt-2.5 flex items-center justify-center gap-1.5">${fConfig.footerNote || '🔒 100% Free Service • No CIBIL Impact • Doorstep Support'}</p>
              </form>
              <div class="blog-form-success hidden text-center py-8 px-6 bg-gradient-to-br from-emerald-50/90 to-teal-50/90 rounded-2xl border border-emerald-200/90 shadow-sm animate-fade-in">
                <div class="w-14 h-14 bg-gradient-to-tr from-emerald-500 to-teal-500 text-white rounded-full flex items-center justify-center mx-auto mb-3.5 shadow-lg shadow-emerald-500/25 text-xl font-black">✓</div>
                <span class="inline-block px-3 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wider rounded-full mb-2">Registration Confirmed</span>
                <h4 class="text-xl font-extrabold text-slate-900 mb-1.5">Inquiry Registered Successfully!</h4>
                <p class="text-slate-600 text-xs leading-relaxed max-w-md mx-auto mb-4">
                  Thank you, <span class="lead-submitted-name font-bold text-slate-900">Student</span>! Your loan consultation request has been stored in our system. A certified VidyaLoans advisor will contact you within <strong class="text-emerald-700 font-bold">15 minutes</strong>.
                </p>
                <div class="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white/90 rounded-lg border border-emerald-200 text-[11px] font-semibold text-emerald-700 shadow-2xs mb-4">
                  <span>🔒 100% Free Service • No CIBIL Impact • Doorstep Support</span>
                </div>
                <div>
                  <button type="button" class="btn-reset-inquiry px-4 py-2 text-xs font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-100 hover:bg-emerald-200/80 rounded-xl transition-all cursor-pointer">
                    + Submit Another Inquiry
                  </button>
                </div>
              </div>
            </div>`;
          }
          case 'divider':
            return `<hr${styleAttr} />`;
          case 'spacer':
            return `<div class="blog-spacer"${styleAttr}></div>`;
          default:
            return `<div${styleAttr}>${block.content || ''}</div>`;
        }
      })
      .join('\n');
  }

  private mapTags(blog: any) {
    if (!blog) return blog;
    const mapped = {
      ...blog,
      tags: (blog.tags || []).map((t: any) => (t.tag ? t.tag.name : t.name || t)),
    };

    // Parse blocks from content metadata comment
    let content = blog.content || '';
    const match = content.match(/<!--BLOCKS_JSON_START-->([\s\S]*?)<!--BLOCKS_JSON_END-->/);
    if (match) {
      try {
        mapped.blocks = JSON.parse(match[1]);
      } catch (e) {
        mapped.blocks = [];
      }
    } else {
      mapped.blocks = [];
    }

    // Parse SEO metadata from content comment
    const seoMatch = content.match(/<!--SEO_JSON_START-->([\s\S]*?)<!--SEO_JSON_END-->/);
    if (seoMatch) {
      try {
        const seoData = JSON.parse(seoMatch[1]);
        mapped.metaTitle = seoData.metaTitle || blog.metaTitle || '';
        mapped.metaDescription = seoData.metaDescription || blog.metaDescription || '';
        mapped.focusKeyword = seoData.focusKeyword || blog.focusKeyword || '';
        mapped.canonicalUrl = sanitizeBlogCanonicalUrl(seoData.canonicalUrl || blog.canonicalUrl);
        mapped.noIndex = seoData.noIndex !== undefined ? seoData.noIndex : !!blog.noIndex;
      } catch (e) {
        // Fallback
      }
    } else {
      mapped.metaTitle = blog.metaTitle || '';
      mapped.metaDescription = blog.metaDescription || '';
      mapped.focusKeyword = blog.focusKeyword || '';
      mapped.canonicalUrl = sanitizeBlogCanonicalUrl(blog.canonicalUrl);
      mapped.noIndex = !!blog.noIndex;
    }

    // Strip ALL embedded metadata comments, fragments, and trailing JSON
    content = content
      .replace(/<!--BLOCKS_JSON_START-->[\s\S]*?<!--BLOCKS_JSON_END-->/g, '')
      .replace(/<!--SEO_JSON_START-->[\s\S]*?<!--SEO_JSON_END-->/g, '')
      .replace(/<!--\s*BLOCKS_DATA:[\s\S]*?-->/g, '')
      .replace(/<!--\s*SEO_DATA:[\s\S]*?-->/g, '')
      .replace(/<!--StartFragment-->/gi, '')
      .replace(/<!--EndFragment-->/gi, '')
      .replace(/<!--BLOCKS_JSON_(?:START|END)-->/gi, '')
      .replace(/<!--SEO_JSON_(?:START|END)-->/gi, '')
      .replace(/(?:\[\s*\]|\{\s*\})?\s*\{[\s\S]*?"metaTitle"[\s\S]*?\}/gi, '')
      .trim();

    mapped.content = content;

    const cleanExcerpt = (blog.excerpt || '')
      .replace(/<!--StartFragment-->/gi, '')
      .replace(/<!--EndFragment-->/gi, '')
      .replace(/<[^>]+>/g, '')
      .trim();

    // Set subtitle/coverImage for compatibility with IT dashboard
    mapped.excerpt = cleanExcerpt;
    mapped.subtitle = cleanExcerpt;
    mapped.coverImage = blog.featuredImage || blog.coverImage || '';
    mapped.featuredImage = blog.featuredImage || blog.coverImage || '';

    return mapped;
  }

  async getAllBlogs(options?: { category?: string; featured?: boolean; limit?: number; offset?: number }) {
    const { category, featured, limit = 10, offset = 0 } = options || {};

    let query = this.db
      .from('Blog')
      .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, isFeatured, isPublished, publishedAt, createdAt, tags:BlogTag(tag:Tag(name))', { count: 'exact' })
      .order('createdAt', { ascending: false })
      .order('publishedAt', { ascending: false, nullsFirst: false })
      .range(offset, offset + limit - 1);

    if (category) query = query.eq('category', category);
    if (featured !== undefined) query = query.eq('isFeatured', featured);

    const { data: blogs, count } = await query;
    return {
      success: true,
      data: (blogs || []).map((b) => this.mapTags(b)),
      pagination: { total: count || 0, limit, offset, hasMore: offset + (blogs?.length || 0) < (count || 0) },
    };
  }

  async getFeaturedBlog() {
    const { data: blog } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, authorName, authorImage, authorRole, featuredImage, readTime, views, publishedAt, tags:BlogTag(tag:Tag(name))')
      .eq('isPublished', true)
      .eq('isFeatured', true)
      .order('publishedAt', { ascending: false })
      .limit(1)
      .single();

    if (!blog) return { success: false, message: 'No featured blog found', data: null };
    return { success: true, data: this.mapTags(blog) };
  }

  async getBlogBySlug(rawSlug: string) {
    const slug = (rawSlug || '').trim();
    if (!slug) throw new NotFoundException('Blog not found');

    let blog: any = null;

    // 1. Exact slug match with relations
    const { data: exactMatch } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name)), comments:Comment(id, author, content, createdAt)')
      .eq('slug', slug)
      .maybeSingle();
    blog = exactMatch;

    // 2. Case-insensitive slug match with relations
    if (!blog) {
      const { data: ilikeMatch } = await this.db
        .from('Blog')
        .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name)), comments:Comment(id, author, content, createdAt)')
        .ilike('slug', slug)
        .maybeSingle();
      blog = ilikeMatch;
    }

    // 3. Fallback direct select without relation joins
    if (!blog) {
      const { data: directMatch } = await this.db
        .from('Blog')
        .select('*')
        .ilike('slug', slug)
        .maybeSingle();
      if (directMatch) {
        blog = directMatch;
      }
    }

    // 4. Fallback: match by UUID if slug looks like a UUID
    if (!blog) {
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug);
      if (isUUID) {
        const { data: byId } = await this.db
          .from('Blog')
          .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name)), comments:Comment(id, author, content, createdAt)')
          .eq('id', slug)
          .maybeSingle();
        blog = byId;

        if (!blog) {
          const { data: directById } = await this.db
            .from('Blog')
            .select('*')
            .eq('id', slug)
            .maybeSingle();
          blog = directById;
        }
      }
    }

    if (!blog) throw new NotFoundException('Blog not found');

    // Increment view count (fire-and-forget)
    if (blog.slug) {
      this.db.from('Blog').update({ views: (blog.views || 0) + 1 }).eq('slug', blog.slug).then(() => {});
    }

    return { success: true, data: this.mapTags(blog) };
  }

  async getBlogById(rawId: string) {
    const id = (rawId || '').trim();
    if (!id) throw new NotFoundException('Blog not found');

    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
    let blog: any = null;

    if (isUUID) {
      const { data } = await this.db
        .from('Blog')
        .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, isFeatured, isPublished, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name))')
        .eq('id', id)
        .maybeSingle();
      blog = data;
    }

    if (!blog) {
      const { data } = await this.db
        .from('Blog')
        .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, isFeatured, isPublished, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name))')
        .ilike('slug', id)
        .maybeSingle();
      blog = data;
    }

    if (!blog) {
      const { data } = await this.db
        .from('Blog')
        .select('*')
        .or(`id.eq.${id},slug.ilike.${id}`)
        .maybeSingle();
      blog = data;
    }

    if (!blog) throw new NotFoundException('Blog not found');
    return { success: true, data: this.mapTags(blog) };
  }

  async getPopularBlogs(limit = 10) {
    const { data: blogs } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, authorName, authorImage, featuredImage, readTime, views, publishedAt, tags:BlogTag(tag:Tag(name))')
      .eq('isPublished', true)
      .order('views', { ascending: false })
      .limit(limit);
    return { success: true, data: (blogs || []).map((b) => this.mapTags(b)) };
  }

  async getBlogStats(id: string) {
    const { data: blog } = await this.db
      .from('Blog')
      .select('id, title, slug, views, category, publishedAt, createdAt, updatedAt, isFeatured, isPublished')
      .eq('id', id)
      .single();

    if (!blog) throw new NotFoundException('Blog not found');
    return {
      success: true,
      data: {
        ...blog,
        daysSincePublished: blog.publishedAt
          ? Math.floor((Date.now() - new Date(blog.publishedAt).getTime()) / (1000 * 60 * 60 * 24))
          : null,
      },
    };
  }

  async incrementBlogView(id: string) {
    const { data: blog } = await this.db.from('Blog').select('views').eq('id', id).single();
    if (!blog) throw new NotFoundException('Blog not found');
    const { data: updated } = await this.db.from('Blog').update({ views: (blog.views || 0) + 1 }).eq('id', id).select('views').single();
    return { success: true, views: updated?.views };
  }

  async getCategories() {
    const { data: blogs } = await this.db.from('Blog').select('category').eq('isPublished', true);
    const counts: Record<string, number> = {};
    for (const b of blogs || []) {
      counts[b.category] = (counts[b.category] || 0) + 1;
    }
    return { success: true, data: Object.entries(counts).map(([name, count]) => ({ name, count })) };
  }

  async getRelatedBlogs(category: string, excludeSlug: string, limit = 3) {
    const { data: blogs } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, featuredImage, readTime, publishedAt, tags:BlogTag(tag:Tag(name))')
      .eq('isPublished', true)
      .eq('category', category)
      .neq('slug', excludeSlug)
      .order('publishedAt', { ascending: false })
      .limit(limit);
    return { success: true, data: (blogs || []).map((b) => this.mapTags(b)) };
  }

  async createBlog(data: any) {
    const dbData: any = {};
    const now = new Date().toISOString();
    dbData.id = randomUUID();       // @default(uuid()) is Prisma-only — Supabase JS needs it supplied
    dbData.createdAt = now;         // @default(now()) is Prisma-only — must supply
    dbData.updatedAt = now;         // @updatedAt is Prisma-only — must supply
    dbData.title = data.title || 'Untitled Article';

    // Ensure slug is uniquely available
    let baseSlug = (data.slug || data.title || 'article')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    if (!baseSlug) baseSlug = `article-${Date.now()}`;

    let candidateSlug = baseSlug;
    let counter = 1;
    while (true) {
      const { data: existing } = await this.db.from('Blog').select('id').eq('slug', candidateSlug).maybeSingle();
      if (!existing) break;
      candidateSlug = `${baseSlug}-${counter}`;
      counter++;
    }
    dbData.slug = candidateSlug;

    dbData.category = data.category || 'Loan Guidance';
    dbData.authorName = data.authorName || 'IT Staff';

    // Safely check authorId: must exist in User table else set to null to avoid foreign key failure
    if (data.authorId) {
      try {
        const { data: userExists } = await this.db
          .from('User')
          .select('id')
          .eq('id', data.authorId)
          .maybeSingle();
        dbData.authorId = userExists?.id || null;
      } catch {
        dbData.authorId = null;
      }
    } else {
      dbData.authorId = null;
    }

    dbData.authorImage = data.authorImage || null;
    dbData.authorRole = data.authorRole || null;
    dbData.readTime = data.readTime !== undefined ? data.readTime : 5;
    dbData.isFeatured = !!data.isFeatured;
    
    // Map published to isPublished
    const isPub = data.published !== undefined ? !!data.published : (data.isPublished !== undefined ? !!data.isPublished : false);
    const requestedStatus = isPub ? 'published' : (data.status === 'pending' ? 'pending' : 'draft');
    dbData.isPublished = isPub;
    dbData.status = requestedStatus;
    dbData.visibility = isPub ? 'public' : 'private';
    dbData.publishedAt = isPub ? now : null;
    if (requestedStatus === 'pending') {
      dbData.submittedAt = now;
    }

    // Map coverImage to featuredImage
    dbData.featuredImage = data.coverImage || data.featuredImage || '';

    // Map subtitle to excerpt, guarantee non-empty and strip clipboard fragments
    const rawExcerpt = data.excerpt || data.subtitle || data.title || 'Educational loan guide';
    dbData.excerpt = (typeof rawExcerpt === 'string' ? rawExcerpt : '')
      .replace(/<!--StartFragment-->/gi, '')
      .replace(/<!--EndFragment-->/gi, '')
      .replace(/&lt;!--StartFragment--&gt;/gi, '')
      .replace(/&lt;!--EndFragment--&gt;/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;[^&gt;]+&gt;/g, '')
      .trim();
    if (!dbData.excerpt) dbData.excerpt = 'Educational loan guidance article';

    // Map blocks/content
    let htmlContent = '';
    let blocksArr: any[] = [];
    if (data.blocks && Array.isArray(data.blocks) && data.blocks.length > 0) {
      blocksArr = data.blocks;
      htmlContent = this.convertBlocksToHtml(blocksArr);
    } else {
      htmlContent = data.content || '';
      const bMatch = htmlContent.match(/<!--BLOCKS_JSON_START-->([\s\S]*?)<!--BLOCKS_JSON_END-->/);
      if (bMatch) {
        try {
          blocksArr = JSON.parse(bMatch[1]);
        } catch (_) {}
      }
    }

    // Strip pre-existing metadata comments and clipboard artifacts from htmlContent
    htmlContent = htmlContent
      .replace(/<!--BLOCKS_JSON_START-->[\s\S]*?<!--BLOCKS_JSON_END-->/g, '')
      .replace(/<!--SEO_JSON_START-->[\s\S]*?<!--SEO_JSON_END-->/g, '')
      .replace(/<!--\s*BLOCKS_DATA:[\s\S]*?-->/g, '')
      .replace(/<!--\s*SEO_DATA:[\s\S]*?-->/g, '')
      .replace(/<!--StartFragment-->/gi, '')
      .replace(/<!--EndFragment-->/gi, '')
      .replace(/&lt;!--StartFragment--&gt;/gi, '')
      .replace(/&lt;!--EndFragment--&gt;/gi, '')
      .replace(/(?:\[\s*\]|\{\s*\})?\s*\{[\s\S]*?"metaTitle"[\s\S]*?\}/gi, '')
      .trim();

    // Sanitize rich text HTML content on save
    htmlContent = sanitizeBlogContentWithMetadata(htmlContent);

    // Append metadata blocks & SEO JSON
    const seoObj = {
      metaTitle: data.metaTitle || '',
      metaDescription: data.metaDescription || '',
      focusKeyword: data.focusKeyword || '',
      canonicalUrl: sanitizeBlogCanonicalUrl(data.canonicalUrl),
      noIndex: !!data.noIndex,
    };
    dbData.content = `${htmlContent}\n\n<!--BLOCKS_JSON_START-->${JSON.stringify(blocksArr)}<!--BLOCKS_JSON_END-->\n<!--SEO_JSON_START-->${JSON.stringify(seoObj)}<!--SEO_JSON_END-->`;

    const { tags = [] } = data;
    const { data: blog, error } = await this.db
      .from('Blog')
      .insert(dbData)
      .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, isFeatured, isPublished, publishedAt, createdAt')
      .single();

    if (error) {
      console.error('Supabase Blog Insert Error:', error);
      throw new BadRequestException(error.message || 'Failed to create blog');
    }

    if (tags.length > 0) {
      const tagRecords = await this.upsertTags(tags);
      await this.db.from('BlogTag').insert(tagRecords.filter(Boolean).map((t) => ({ blogId: blog.id, tagId: t.id })));
    }

    const { data: finalBlog } = await this.db
      .from('Blog')
      .select('*, tags:BlogTag(tag:Tag(name))')
      .eq('id', blog.id)
      .single();

    return { success: true, message: 'Blog created successfully', data: this.mapTags(finalBlog) };
  }

  async updateBlog(id: string, data: any) {
    const { data: existingBlog } = await this.db.from('Blog').select('id, publishedAt, content, slug').eq('id', id).single();
    if (!existingBlog) throw new NotFoundException('Blog not found');

    const dbData: any = {};
    if (data.title !== undefined) dbData.title = data.title;
    
    // Ensure slug is uniquely available if changed
    if (data.slug !== undefined && data.slug !== existingBlog.slug) {
      let baseSlug = (data.slug || data.title || 'article')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      if (!baseSlug) baseSlug = `article-${Date.now()}`;

      let candidateSlug = baseSlug;
      let counter = 1;
      while (true) {
        const { data: existing } = await this.db
          .from('Blog')
          .select('id')
          .eq('slug', candidateSlug)
          .neq('id', id)
          .maybeSingle();
        if (!existing) break;
        candidateSlug = `${baseSlug}-${counter}`;
        counter++;
      }
      dbData.slug = candidateSlug;
    }

    if (data.category !== undefined) dbData.category = data.category;
    if (data.authorName !== undefined) dbData.authorName = data.authorName;

    // Safely check authorId: must exist in User table else set to null
    if (data.authorId !== undefined) {
      if (data.authorId) {
        try {
          const { data: userExists } = await this.db
            .from('User')
            .select('id')
            .eq('id', data.authorId)
            .maybeSingle();
          dbData.authorId = userExists?.id || null;
        } catch {
          dbData.authorId = null;
        }
      } else {
        dbData.authorId = null;
      }
    }

    if (data.authorImage !== undefined) dbData.authorImage = data.authorImage;
    if (data.authorRole !== undefined) dbData.authorRole = data.authorRole;
    if (data.readTime !== undefined) dbData.readTime = data.readTime;
    if (data.isFeatured !== undefined) dbData.isFeatured = !!data.isFeatured;

    // Map published to isPublished
    if (data.published !== undefined || data.isPublished !== undefined) {
      const isPublished = data.published !== undefined ? !!data.published : !!data.isPublished;
      dbData.isPublished = isPublished;
      dbData.status = isPublished ? 'published' : 'draft';
      dbData.visibility = isPublished ? 'public' : 'private';
      if (isPublished && !existingBlog.publishedAt) {
        dbData.publishedAt = new Date().toISOString();
      } else if (!isPublished) {
        dbData.publishedAt = null;
      }
    }

    // Map coverImage to featuredImage
    if (data.coverImage !== undefined || data.featuredImage !== undefined) {
      dbData.featuredImage = data.coverImage !== undefined ? data.coverImage : data.featuredImage;
    }

    // Map subtitle to excerpt, stripping any clipboard fragment markers
    if (data.subtitle !== undefined || data.excerpt !== undefined) {
      const rawExcerpt = (data.excerpt !== undefined ? data.excerpt : data.subtitle) || 'Educational loan guide';
      dbData.excerpt = (typeof rawExcerpt === 'string' ? rawExcerpt : '')
        .replace(/<!--StartFragment-->/gi, '')
        .replace(/<!--EndFragment-->/gi, '')
        .replace(/&lt;!--StartFragment--&gt;/gi, '')
        .replace(/&lt;!--EndFragment--&gt;/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;[^&gt;]+&gt;/g, '')
        .trim();
      if (!dbData.excerpt) dbData.excerpt = 'Educational loan guidance article';
    }

    // Map blocks/content
    if (data.blocks !== undefined || data.content !== undefined || data.metaTitle !== undefined || data.metaDescription !== undefined) {
      let htmlContent = '';
      let blocksArr: any[] = [];
      if (data.blocks !== undefined && Array.isArray(data.blocks) && data.blocks.length > 0) {
        blocksArr = data.blocks;
        htmlContent = this.convertBlocksToHtml(blocksArr);
      } else {
        htmlContent = data.content || '';
        const bMatch = htmlContent.match(/<!--BLOCKS_JSON_START-->([\s\S]*?)<!--BLOCKS_JSON_END-->/);
        if (bMatch) {
          try {
            blocksArr = JSON.parse(bMatch[1]);
          } catch (_) {}
        }
      }

      // Strip pre-existing metadata comments and clipboard artifacts from htmlContent
      htmlContent = htmlContent
        .replace(/<!--BLOCKS_JSON_START-->[\s\S]*?<!--BLOCKS_JSON_END-->/g, '')
        .replace(/<!--SEO_JSON_START-->[\s\S]*?<!--SEO_JSON_END-->/g, '')
        .replace(/<!--\s*BLOCKS_DATA:[\s\S]*?-->/g, '')
        .replace(/<!--\s*SEO_DATA:[\s\S]*?-->/g, '')
        .replace(/<!--StartFragment-->/gi, '')
        .replace(/<!--EndFragment-->/gi, '')
        .replace(/&lt;!--StartFragment--&gt;/gi, '')
        .replace(/&lt;!--EndFragment--&gt;/gi, '')
        .replace(/(?:\[\s*\]|\{\s*\})?\s*\{[\s\S]*?"metaTitle"[\s\S]*?\}/gi, '')
        .trim();

      // Sanitize rich text HTML content on save
      htmlContent = sanitizeBlogContentWithMetadata(htmlContent);
      const seoObj = {
        metaTitle: data.metaTitle !== undefined ? data.metaTitle : (existingBlog.metaTitle || ''),
        metaDescription: data.metaDescription !== undefined ? data.metaDescription : (existingBlog.metaDescription || ''),
        focusKeyword: data.focusKeyword !== undefined ? data.focusKeyword : (existingBlog.focusKeyword || ''),
        canonicalUrl: sanitizeBlogCanonicalUrl(data.canonicalUrl !== undefined ? data.canonicalUrl : existingBlog.canonicalUrl),
        noIndex: data.noIndex !== undefined ? !!data.noIndex : false,
      };
      dbData.content = `${htmlContent}\n\n<!--BLOCKS_JSON_START-->${JSON.stringify(blocksArr)}<!--BLOCKS_JSON_END-->\n<!--SEO_JSON_START-->${JSON.stringify(seoObj)}<!--SEO_JSON_END-->`;
    }

    dbData.updatedAt = new Date().toISOString(); // @updatedAt is Prisma-only — must set manually for Supabase JS client

    const { error: updateError } = await this.db.from('Blog').update(dbData).eq('id', id);
    if (updateError) {
      console.error('Supabase Blog Update Error:', updateError);
      throw new BadRequestException(updateError.message || 'Failed to update blog');
    }

    const { tags } = data;
    if (tags !== undefined) {
      const tagRecords = await this.upsertTags(tags);
      await this.db.from('BlogTag').delete().eq('blogId', id);
      if (tagRecords.length) {
        await this.db.from('BlogTag').insert(tagRecords.filter(Boolean).map((t) => ({ blogId: id, tagId: t.id })));
      }
    }

    const { data: blog } = await this.db.from('Blog').select('*, tags:BlogTag(tag:Tag(name))').eq('id', id).single();
    return { success: true, message: 'Blog updated successfully', data: this.mapTags(blog) };
  }

  async deleteBlog(id: string) {
    const { data: blog } = await this.db.from('Blog').select('id').eq('id', id).single();
    if (!blog) throw new NotFoundException('Blog not found');

    // 1. Delete associated BlogTags first to satisfy foreign key constraints
    try {
      await this.db.from('BlogTag').delete().eq('blogId', id);
    } catch (e) {
      console.warn(`[BlogService.deleteBlog] Could not delete BlogTag for ${id}:`, e);
    }

    // 2. Delete associated Comments and CommentLikes
    try {
      const { data: comments } = await this.db.from('Comment').select('id').eq('blogId', id);
      if (comments && comments.length > 0) {
        const cIds = comments.map((c: any) => c.id);
        await this.db.from('CommentLike').delete().in('commentId', cIds);
        await this.db.from('Comment').delete().eq('blogId', id);
      }
    } catch (e) {
      console.warn(`[BlogService.deleteBlog] Could not delete Comments for ${id}:`, e);
    }

    // 3. Delete the Blog record
    const { error: delError } = await this.db.from('Blog').delete().eq('id', id);
    if (delError) {
      console.error(`[BlogService.deleteBlog] Delete failed for ${id}:`, delError);
      throw new BadRequestException(delError.message || 'Failed to delete blog');
    }

    return { success: true, message: 'Blog deleted successfully' };
  }

  async searchBlogs(query: string, limit = 10) {
    const { data: blogs } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, featuredImage, readTime, publishedAt, tags:BlogTag(tag:Tag(name))')
      .eq('isPublished', true)
      .or(`title.ilike.%${query}%,excerpt.ilike.%${query}%,content.ilike.%${query}%`)
      .order('publishedAt', { ascending: false })
      .limit(limit);
    return { success: true, data: (blogs || []).map((b) => this.mapTags(b)), count: blogs?.length || 0 };
  }

  async getAllTags(limit?: number) {
    const { data: tags } = await this.db
      .from('Tag')
      .select('id, name, slug, blogs:BlogTag(blogId, blog:Blog(isPublished))')
      .order('name', { ascending: true });

    let tagsWithCount = (tags || [])
      .map((tag: any) => ({
        name: tag.name,
        slug: tag.slug,
        count: (tag.blogs || []).filter((b: any) => b.blog?.isPublished).length,
      }))
      .filter((t) => t.count > 0)
      .sort((a, b) => b.count - a.count);

    if (limit) tagsWithCount = tagsWithCount.slice(0, limit);
    return { success: true, data: tagsWithCount };
  }

  async searchBlogsByTag(tag: string, limit = 10, offset = 0) {
    const normalizedTag = this.normalizeTagName(tag);
    if (!normalizedTag) return { success: true, data: [], count: 0, pagination: { total: 0, limit, offset, hasMore: false } };

    // Get all blogs with the tag via junction table
    const { data: tagRecord } = await this.db.from('Tag').select('id').eq('name', normalizedTag).single();
    if (!tagRecord) return { success: true, data: [], count: 0, pagination: { total: 0, limit, offset, hasMore: false } };

    const { data: blogTags } = await this.db.from('BlogTag').select('blogId').eq('tagId', tagRecord.id);
    const blogIds = (blogTags || []).map((bt: any) => bt.blogId);
    if (!blogIds.length) return { success: true, data: [], count: 0, pagination: { total: 0, limit, offset, hasMore: false } };

    const { data: blogs, count } = await this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, featuredImage, readTime, publishedAt, tags:BlogTag(tag:Tag(name))', { count: 'exact' })
      .eq('isPublished', true)
      .in('id', blogIds)
      .order('publishedAt', { ascending: false })
      .range(offset, offset + limit - 1);

    return {
      success: true,
      data: (blogs || []).map((b) => this.mapTags(b)),
      count: count || 0,
      pagination: { total: count || 0, limit, offset, hasMore: offset + (blogs?.length || 0) < (count || 0) },
    };
  }

  async addCommentToBlog(blogId: string, data: { author: string; content: string }) {
    const { data: blog } = await this.db.from('Blog').select('id').eq('id', blogId).single();
    if (!blog) throw new NotFoundException('Blog not found');

    const { data: comment, error } = await this.db
      .from('Comment')
      .insert({ blogId, author: data.author, content: data.content })
      .select('id, author, content, createdAt')
      .single();

    if (error) throw error;
    return { success: true, message: 'Comment added successfully', data: comment };
  }

  async addReplyToComment(commentId: string, data: { author: string; content: string }) {
    const { data: parent } = await this.db.from('Comment').select('id, blogId').eq('id', commentId).single();
    if (!parent) throw new NotFoundException('Comment not found');

    const { data: reply, error } = await this.db
      .from('Comment')
      .insert({ blogId: parent.blogId, parentId: commentId, author: data.author, content: data.content })
      .select('id, author, content, likes, createdAt')
      .single();

    if (error) throw error;
    return { success: true, message: 'Reply added successfully', data: reply };
  }

  async deleteComment(commentId: string) {
    const { data: comment } = await this.db.from('Comment').select('id').eq('id', commentId).single();
    if (!comment) throw new NotFoundException('Comment not found');

    // Delete likes and replies first, then the comment
    await this.db.from('CommentLike').delete().eq('commentId', commentId);
    await this.db.from('Comment').delete().eq('parentId', commentId);
    await this.db.from('Comment').delete().eq('id', commentId);

    return { success: true, message: 'Comment deleted successfully' };
  }

  async toggleCommentLike(commentId: string, userId: string) {
    const { data: comment } = await this.db.from('Comment').select('id, likes').eq('id', commentId).single();
    if (!comment) throw new NotFoundException('Comment not found');

    const { data: existing } = await this.db
      .from('CommentLike')
      .select('id')
      .eq('commentId', commentId)
      .eq('userId', userId)
      .single();

    const currentLikes = comment.likes || 0;

    if (existing) {
      await this.db.from('CommentLike').delete().eq('id', existing.id);
      await this.db.from('Comment').update({ likes: Math.max(0, currentLikes - 1) }).eq('id', commentId);
      return { success: true, message: 'Comment unliked', liked: false, likesCount: Math.max(0, currentLikes - 1) };
    } else {
      await this.db.from('CommentLike').insert({ commentId, userId });
      await this.db.from('Comment').update({ likes: currentLikes + 1 }).eq('id', commentId);
      return { success: true, message: 'Comment liked', liked: true, likesCount: currentLikes + 1 };
    }
  }

  async getCommentsForBlog(blogId: string, limit = 20, offset = 0) {
    const { data: blog } = await this.db.from('Blog').select('id').eq('id', blogId).single();
    if (!blog) throw new NotFoundException('Blog not found');

    const { data: comments, count } = await this.db
      .from('Comment')
      .select('id, author, content, likes, createdAt, replies:Comment!parentId(id, author, content, likes, createdAt)', { count: 'exact' })
      .eq('blogId', blogId)
      .is('parentId', null)
      .order('createdAt', { ascending: false })
      .range(offset, offset + limit - 1);

    const total = count || 0;
    return {
      success: true,
      data: comments || [],
      pagination: { total, limit, offset, hasMore: offset + (comments?.length || 0) < total },
    };
  }

  // ==================== ADMIN METHODS ====================

  async getAllBlogsAdmin(options?: { limit?: number; offset?: number; status?: string; timeRange?: string }) {
    const { limit = 50, offset = 0, status, timeRange } = options || {};

    let query = this.db
      .from('Blog')
      .select('id, title, slug, excerpt, content, category, authorName, authorImage, authorRole, featuredImage, readTime, views, isFeatured, isPublished, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name))', { count: 'exact' })
      .order('createdAt', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status === 'published') query = query.eq('isPublished', true);
    if (status === 'draft') query = query.eq('isPublished', false);

    if (timeRange && timeRange !== 'all') {
      const now = new Date();
      let fromDate: Date;
      if (timeRange === 'today') fromDate = new Date(now.setHours(0, 0, 0, 0));
      else if (timeRange === 'week') fromDate = new Date(now.setDate(now.getDate() - 7));
      else if (timeRange === 'month') fromDate = new Date(now.setMonth(now.getMonth() - 1));
      else if (timeRange === 'year') fromDate = new Date(now.setFullYear(now.getFullYear() - 1));
      
      if (fromDate) {
        query = query.gte('createdAt', fromDate.toISOString());
      }
    }

    const { data: blogs, count } = await query;

    return {
      success: true,
      data: (blogs || []).map((b) => this.mapTags(b)),
      pagination: { total: count || 0, limit, offset, hasMore: offset + (blogs?.length || 0) < (count || 0) },
    };
  }

  async getBlogStatistics() {
    try {
      const { data: blogs } = await this.db
        .from('Blog')
        .select('isPublished, isFeatured, views');

      const all = blogs || [];
      const total = all.length;
      const published = all.filter((b: any) => b.isPublished).length;
      const draft = all.filter((b: any) => !b.isPublished).length;
      const featured = all.filter((b: any) => b.isFeatured && b.isPublished).length;
      const totalViews = all.reduce((sum: number, b: any) => sum + (b.views || 0), 0);

      return { success: true, data: { total, published, draft, featured, totalViews } };
    } catch (e) {
      console.error('[getBlogStatistics] Exception:', e);
      return { success: true, data: { total: 0, published: 0, draft: 0, featured: 0, totalViews: 0 } };
    }
  }

  async bulkDeleteBlogs(blogIds: string[]) {
    if (!blogIds || blogIds.length === 0) return { success: false, message: 'No blog IDs provided' };

    try {
      await this.db.from('BlogTag').delete().in('blogId', blogIds);
    } catch (e) {
      console.warn('[BlogService.bulkDeleteBlogs] Could not delete BlogTags:', e);
    }

    try {
      const { data: comments } = await this.db.from('Comment').select('id').in('blogId', blogIds);
      if (comments && comments.length > 0) {
        const cIds = comments.map((c: any) => c.id);
        await this.db.from('CommentLike').delete().in('commentId', cIds);
        await this.db.from('Comment').delete().in('blogId', blogIds);
      }
    } catch (e) {
      console.warn('[BlogService.bulkDeleteBlogs] Could not delete Comments:', e);
    }

    const { error } = await this.db.from('Blog').delete().in('id', blogIds);
    if (error) throw error;
    return { success: true, message: `${blogIds.length} blog(s) deleted successfully`, deleted: blogIds.length };
  }

  async bulkUpdateStatus(blogIds: string[], isPublished: boolean) {
    if (!blogIds || blogIds.length === 0) return { success: false, message: 'No blog IDs provided' };

    const updateData: any = { isPublished };
    if (isPublished) {
      // Set publishedAt only for blogs that don't have it yet
      const { data: withoutDate } = await this.db.from('Blog').select('id').in('id', blogIds).is('publishedAt', null);
      const withoutDateIds = (withoutDate || []).map((b: any) => b.id);
      if (withoutDateIds.length) {
        await this.db.from('Blog').update({ isPublished: true, publishedAt: new Date().toISOString() }).in('id', withoutDateIds);
      }
      const withDateIds = blogIds.filter((id) => !withoutDateIds.includes(id));
      if (withDateIds.length) {
        await this.db.from('Blog').update({ isPublished: true }).in('id', withDateIds);
      }
      return { success: true, message: `${blogIds.length} blog(s) published successfully`, updated: blogIds.length };
    } else {
      await this.db.from('Blog').update({ isPublished: false }).in('id', blogIds);
      return { success: true, message: `${blogIds.length} blog(s) unpublished successfully`, updated: blogIds.length };
    }
  }

  async submitForApproval(blogId: string, notes?: string) {
    const { data: blog } = await this.db.from('Blog').select('id, status').eq('id', blogId).single();
    if (!blog) throw new Error('Blog not found');
    if (blog.status !== 'draft') throw new Error('Only draft blogs can be submitted for approval');
    const { data, error } = await this.db
      .from('Blog')
      .update({ status: 'pending', submittedAt: new Date().toISOString() })
      .eq('id', blogId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async publishBlog(blogId: string, visibility: 'private' | 'public' = 'public') {
    const { data: blog } = await this.db.from('Blog').select('id').eq('id', blogId).single();
    if (!blog) throw new Error('Blog not found');
    const { data, error } = await this.db
      .from('Blog')
      .update({ status: 'published', visibility, isPublished: visibility === 'public', publishedAt: new Date().toISOString() })
      .eq('id', blogId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async unpublishBlog(blogId: string, reason?: string) {
    const { data: blog } = await this.db.from('Blog').select('id, status').eq('id', blogId).single();
    if (!blog) throw new Error('Blog not found');
    if (blog.status !== 'published') throw new Error('Only published blogs can be unpublished');
    const { data, error } = await this.db
      .from('Blog')
      .update({ status: 'draft', isPublished: false, publishedAt: null })
      .eq('id', blogId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async approveBlog(blogId: string, approvedBy: string, notes?: string) {
    const now = new Date().toISOString();
    const { data, error } = await this.db
      .from('Blog')
      .update({
        status: 'published',
        isPublished: true,
        visibility: 'public',
        publishedAt: now,
        approvedAt: now,
        approvedBy,
      })
      .eq('id', blogId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async rejectBlog(blogId: string, reason: string) {
    const { data, error } = await this.db
      .from('Blog')
      .update({ status: 'draft', rejectionReason: reason, approvedAt: null, approvedBy: null })
      .eq('id', blogId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async getAdminBlogs(filter: any, options: { limit?: number; offset?: number } = {}) {
    const { limit = 20, offset = 0 } = options;

    let query = this.db
      .from('Blog')
      .select('id, title, slug, excerpt, category, authorName, authorImage, authorRole, authorId, featuredImage, status, visibility, isPublished, readTime, views, publishedAt, createdAt, updatedAt, tags:BlogTag(tag:Tag(name))', { count: 'exact' })
      .order('updatedAt', { ascending: false })
      .range(offset, offset + limit - 1);

    // Apply filter conditions
    if (filter.isPublished !== undefined) query = query.eq('isPublished', filter.isPublished);
    if (filter.status) query = query.eq('status', filter.status);
    if (filter.authorId) query = query.eq('authorId', filter.authorId);

    const { data: blogs, count } = await query;
    return {
      success: true,
      data: (blogs || []).map((b) => this.mapTags(b)),
      pagination: { total: count || 0, limit, offset, hasMore: offset + (blogs?.length || 0) < (count || 0) },
    };
  }

  async getAdminBlogDetail(blogId: string) {
    const { data } = await this.db
      .from('Blog')
      .select('*, tags:BlogTag(tag:Tag(name))')
      .eq('id', blogId)
      .single();
    return data ? this.mapTags(data) : null;
  }
}
