import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';
import { SiteSettingsService } from '../site-settings/site-settings.service';

export interface EmiPdfUser {
  id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
}

export interface EmiScheduleInput {
  principal: number;
  rate: number;
  tenure: number; // in years
}

interface AmortizationRow {
  month: number;
  principal: number;
  interest: number;
  emi: number;
  balance: number;
}

@Injectable()
export class EmiPdfService {
  private readonly logger = new Logger(EmiPdfService.name);

  constructor(private readonly siteSettingsService: SiteSettingsService) {}

  /**
   * Generate a dynamic, branded PDF amortization schedule in real time.
   */
  async generateSchedulePdf(input: EmiScheduleInput, user?: EmiPdfUser): Promise<Buffer> {
    const principal = Number(input.principal);
    const rate = Number(input.rate);
    const tenure = Number(input.tenure);

    if (!Number.isFinite(principal) || principal < 1000 || principal > 500_000_000) {
      throw new BadRequestException('Principal must be between 1,000 and 500,000,000');
    }
    if (!Number.isFinite(rate) || rate <= 0 || rate > 50) {
      throw new BadRequestException('Interest rate must be between 0.01% and 50%');
    }
    if (!Number.isFinite(tenure) || tenure < 1 || tenure > 40) {
      throw new BadRequestException('Tenure must be between 1 and 40 years');
    }

    const months = Math.round(tenure * 12);
    const monthlyRate = rate / 12 / 100;
    const factor = Math.pow(1 + monthlyRate, months);
    const emiValue = (principal * monthlyRate * factor) / (factor - 1);
    const totalPayable = emiValue * months;
    const totalInterest = totalPayable - principal;

    const schedule: AmortizationRow[] = [];
    let balance = principal;
    for (let i = 1; i <= months; i++) {
      const interest = balance * monthlyRate;
      const subPrincipal = emiValue - interest;
      balance = Math.max(0, balance - subPrincipal);
      schedule.push({
        month: i,
        principal: subPrincipal,
        interest,
        emi: emiValue,
        balance,
      });
    }

    const settings = await this.siteSettingsService.getPublicSettings();
    const siteName = settings?.siteName || 'VidyaLoans';
    const primaryColor = this.normalizeHexColor(settings?.primaryColor) || '#6605c7';
    const logoBuffer = await this.loadLogoBuffer(settings?.logoLightUrl);

    return this.buildPdfBuffer({
      principal,
      rate,
      tenure,
      months,
      emiValue,
      totalInterest,
      totalPayable,
      schedule,
      siteName,
      tagline: settings?.tagline || 'Education Loan Portal',
      supportEmail: settings?.supportEmail || '',
      phone: settings?.phone || '',
      copyrightText: settings?.copyrightText || `© ${new Date().getFullYear()} ${siteName}. All rights reserved.`,
      primaryColor,
      logoBuffer,
      user,
    });
  }

  private normalizeHexColor(color?: string): string | null {
    if (!color || typeof color !== 'string') return null;
    const trimmed = color.trim();
    return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : null;
  }

  private async loadLogoBuffer(logoUrl?: string): Promise<Buffer | null> {
    const candidates: string[] = [];
    if (logoUrl && typeof logoUrl === 'string') {
      const trimmed = logoUrl.trim();
      if (trimmed.startsWith('data:image/')) {
        try {
          const base64 = trimmed.split(',')[1];
          if (base64) return Buffer.from(base64, 'base64');
        } catch {
          return null;
        }
      }
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          const res = await fetch(trimmed, { signal: controller.signal });
          clearTimeout(timer);
          if (res.ok) {
            const arr = await res.arrayBuffer();
            return Buffer.from(arr);
          }
        } catch (err) {
          this.logger.warn(`Failed to fetch remote logo (${trimmed}): ${(err as Error).message}`);
        }
      } else if (trimmed.startsWith('/')) {
        const rel = trimmed.replace(/^\/+/, '');
        candidates.push(
          path.resolve(process.cwd(), '../frontend/public', rel),
          path.resolve(process.cwd(), 'frontend/public', rel),
          path.resolve(process.cwd(), 'public', rel),
        );
      }
    }

    // Fallback to default local transparent logo
    candidates.push(
      path.resolve(process.cwd(), '../frontend/public/images/vidyaloans-logo-transparent.png'),
      path.resolve(process.cwd(), 'frontend/public/images/vidyaloans-logo-transparent.png'),
    );

    for (const filePath of candidates) {
      try {
        if (fs.existsSync(filePath)) {
          return fs.readFileSync(filePath);
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  }

  private formatINR(value: number): string {
    return `INR ${Math.round(value).toLocaleString('en-IN')}`;
  }

  private buildPdfBuffer(data: {
    principal: number;
    rate: number;
    tenure: number;
    months: number;
    emiValue: number;
    totalInterest: number;
    totalPayable: number;
    schedule: AmortizationRow[];
    siteName: string;
    tagline: string;
    supportEmail: string;
    phone: string;
    copyrightText: string;
    primaryColor: string;
    logoBuffer: Buffer | null;
    user?: EmiPdfUser;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          margins: { top: 45, bottom: 45, left: 45, right: 45 },
          size: 'A4',
          bufferPages: true,
        });
        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', (err) => reject(err));

        const primaryColor = data.primaryColor;
        const textColor = '#111827';
        const mutedColor = '#4b5563';
        const borderColor = '#e5e7eb';
        const lightBg = '#f9fafb';
        const pageLeft = 45;
        const contentWidth = doc.page.width - pageLeft * 2; // ~505

        const drawWatermark = () => {
          doc.save();
          const cx = doc.page.width / 2;
          const cy = doc.page.height / 2;
          doc.translate(cx, cy);
          doc.rotate(-30);

          if (data.logoBuffer) {
            try {
              doc.opacity(0.12);
              doc.image(data.logoBuffer, -55, -115, { fit: [110, 110], align: 'center', valign: 'center' });
            } catch {
              // ignore unsupported image format in watermark
            }
          }

          doc.opacity(0.11);
          doc.fillColor(primaryColor);
          doc.font('Helvetica-Bold').fontSize(48);
          doc.text(data.siteName.toUpperCase(), -240, data.logoBuffer ? 5 : -24, {
            width: 480,
            align: 'center',
            lineBreak: false,
          });
          doc.font('Helvetica');
          doc.restore();
        };

        // --- Header ---
        let headerTextX = pageLeft;
        if (data.logoBuffer) {
          try {
            doc.image(data.logoBuffer, pageLeft, 40, { fit: [36, 36] });
            headerTextX = pageLeft + 46;
          } catch {
            // fallback to text-only header
          }
        }

        doc.fillColor(primaryColor)
          .font('Helvetica-Bold')
          .fontSize(20)
          .text(data.siteName, headerTextX, 42);

        doc.fillColor(mutedColor)
          .font('Helvetica')
          .fontSize(9)
          .text(data.tagline, headerTextX, 65, { width: 250 });

        doc.fillColor(textColor)
          .font('Helvetica-Bold')
          .fontSize(13)
          .text('EMI AMORTIZATION SCHEDULE', pageLeft, 44, { width: contentWidth, align: 'right' });

        const generatedDate = new Date().toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
        doc.fillColor(mutedColor)
          .font('Helvetica')
          .fontSize(9)
          .text(`Generated on: ${generatedDate}`, pageLeft, 62, { width: contentWidth, align: 'right' });

        doc.strokeColor(primaryColor)
          .lineWidth(1.5)
          .moveTo(pageLeft, 88)
          .lineTo(pageLeft + contentWidth, 88)
          .stroke();

        // --- Prepared For & Loan Summary ---
        let y = 102;
        const fullName = [data.user?.firstName, data.user?.lastName].filter(Boolean).join(' ').trim();
        if (fullName || data.user?.email) {
          doc.fillColor(mutedColor).font('Helvetica-Bold').fontSize(8.5).text('PREPARED FOR', pageLeft, y);
          y += 12;
          doc.fillColor(textColor).font('Helvetica-Bold').fontSize(10.5).text(fullName || data.user?.email || '', pageLeft, y);
          if (fullName && data.user?.email) {
            doc.fillColor(mutedColor).font('Helvetica').fontSize(9).text(data.user.email, pageLeft, y + 14);
            y += 30;
          } else {
            y += 18;
          }
        }

        // Summary Box
        doc.fillColor(lightBg).roundedRect(pageLeft, y, contentWidth, 74, 6).fill();
        doc.strokeColor(borderColor).lineWidth(0.75).roundedRect(pageLeft, y, contentWidth, 74, 6).stroke();

        const colW = contentWidth / 3;
        const summaryItems = [
          { label: 'LOAN AMOUNT', value: this.formatINR(data.principal), x: pageLeft + 14, row: 0 },
          { label: 'INTEREST RATE', value: `${data.rate}% p.a.`, x: pageLeft + colW + 14, row: 0 },
          { label: 'TENURE', value: `${data.tenure} Yrs (${data.months} Mos)`, x: pageLeft + colW * 2 + 14, row: 0 },
          { label: 'MONTHLY EMI', value: this.formatINR(data.emiValue), x: pageLeft + 14, row: 1, highlight: true },
          { label: 'TOTAL INTEREST', value: this.formatINR(data.totalInterest), x: pageLeft + colW + 14, row: 1 },
          { label: 'TOTAL PAYABLE', value: this.formatINR(data.totalPayable), x: pageLeft + colW * 2 + 14, row: 1 },
        ];

        for (const item of summaryItems) {
          const itemY = y + 10 + item.row * 32;
          doc.fillColor(mutedColor).font('Helvetica-Bold').fontSize(7.5).text(item.label, item.x, itemY);
          doc.fillColor(item.highlight ? primaryColor : textColor)
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .text(item.value, item.x, itemY + 10);
        }

        y += 90;

        // --- Table Helpers ---
        const colWidths = [55, 112, 112, 108, 118]; // sums to 505
        const drawTableHeader = (headerY: number) => {
          doc.fillColor(primaryColor).rect(pageLeft, headerY, contentWidth, 24).fill();
          doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);

          const headers = ['Month', 'Principal (INR)', 'Interest (INR)', 'EMI (INR)', 'Balance (INR)'];
          let x = pageLeft;
          headers.forEach((h, idx) => {
            doc.text(h, x + 8, headerY + 7, {
              width: colWidths[idx] - 16,
              align: idx === 0 ? 'left' : 'right',
            });
            x += colWidths[idx];
          });
          return headerY + 24;
        };

        y = drawTableHeader(y);

        const rowHeight = 20;
        const bottomLimit = doc.page.height - 65;

        data.schedule.forEach((row, index) => {
          if (y + rowHeight > bottomLimit) {
            doc.addPage();
            y = drawTableHeader(45);
          }

          if (index % 2 === 1) {
            doc.fillColor(lightBg).rect(pageLeft, y, contentWidth, rowHeight).fill();
          }

          doc.strokeColor(borderColor).lineWidth(0.4).moveTo(pageLeft, y + rowHeight).lineTo(pageLeft + contentWidth, y + rowHeight).stroke();

          doc.fillColor(textColor).font('Helvetica').fontSize(8.5);
          const cells = [
            String(row.month),
            Math.round(row.principal).toLocaleString('en-IN'),
            Math.round(row.interest).toLocaleString('en-IN'),
            Math.round(row.emi).toLocaleString('en-IN'),
            Math.round(row.balance).toLocaleString('en-IN'),
          ];

          let x = pageLeft;
          cells.forEach((val, idx) => {
            if (idx === 0) doc.font('Helvetica-Bold');
            else doc.font('Helvetica');
            doc.text(val, x + 8, y + 6, {
              width: colWidths[idx] - 16,
              align: idx === 0 ? 'left' : 'right',
            });
            x += colWidths[idx];
          });

          y += rowHeight;
        });

        // --- Watermark & Footer on every page (drawn after content so it's never clipped or hidden) ---
        const pageRange = doc.bufferedPageRange();
        for (let i = 0; i < pageRange.count; i++) {
          doc.switchToPage(i);
          doc.page.margins.bottom = 0;

          // Watermark with logo + website name
          drawWatermark();

          const footerY = doc.page.height - 32;
          doc.save();
          doc.strokeColor(borderColor).lineWidth(0.5).moveTo(pageLeft, footerY - 8).lineTo(pageLeft + contentWidth, footerY - 8).stroke();

          const contactParts = [data.copyrightText, data.supportEmail, data.phone].filter(Boolean);
          doc.fillColor(mutedColor)
            .font('Helvetica')
            .fontSize(7.5)
            .text(contactParts.join('  •  '), pageLeft, footerY, {
              width: contentWidth - 70,
              align: 'left',
              lineBreak: false,
            });

          doc.text(`Page ${i + 1} of ${pageRange.count}`, pageLeft, footerY, {
            width: contentWidth,
            align: 'right',
            lineBreak: false,
          });
          doc.restore();
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
