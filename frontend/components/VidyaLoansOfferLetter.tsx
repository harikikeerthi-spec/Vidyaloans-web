"use client";

import React from "react";
import { initializeCsrf } from "@/lib/api";

export interface OfferLetterOverrides {
  sanctionedAmount?: number;
  interestRate?: number | string;
  roiType?: string;
  processingFee?: number;
  feeMode?: string;
}

interface ResolvedOfferData {
  studentName: string;
  email: string;
  phone: string;
  coApplicant: string;
  appNumber: string;
  lanNumber: string;
  refNumber: string;
  issueDate: string;
  bankName: string;
  approvedAmount: number;
  interestRate: string;
  roiTypeLabel: string;
  processingFeeText: string;
  tenureMonths: number;
  securityType: string;
  university: string;
  courseAndCountry: string;
  statusLabel: string;
}

export function resolveOfferLetterData(
  app: any,
  overrides?: OfferLetterOverrides
): ResolvedOfferData {
  const studentName =
    [app?.firstName, app?.lastName].filter(Boolean).join(" ").trim() ||
    app?.studentName ||
    app?.name ||
    "Applicant";
  const email = app?.email || app?.user?.email || "";
  const phone = app?.phone || app?.mobile || app?.phoneNumber || "";
  const coApplicant =
    app?.coApplicantName || app?.fatherName || app?.motherName || "";

  const rawId = String(app?.id || app?._id || "").slice(0, 8).toUpperCase();
  const appNumber = String(app?.applicationNumber || rawId || "VL-APP");
  const lanNumber = String(app?.lanNumber || "");
  const refNumber = `VL-SAN-${appNumber}`;

  const rawDate = app?.sanctionedAt || app?.approvedAt || app?.updatedAt || app?.createdAt;
  const issueDate = rawDate
    ? new Date(rawDate).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

  const bankName = String(
    app?.bankName || app?.bank || "VidyaLoans Partner Bank"
  ).trim();

  const approvedAmount = Number(
    overrides?.sanctionedAmount ??
      app?.sanctionedAmount ??
      app?.sanctionAmount ??
      app?.amount ??
      0
  );

  const rawRoi =
    overrides?.interestRate ??
    app?.sanctionedInterestRate ??
    app?.roiEffective ??
    app?.interestRate ??
    9.5;
  const interestRate = `${rawRoi}% p.a.`;

  const rawRoiType = String(overrides?.roiType || app?.roiType || "floating").toLowerCase();
  const roiTypeLabel = rawRoiType === "fixed" ? "Fixed" : "Floating";

  const feeMode = String(overrides?.feeMode || "percentage").toLowerCase();
  const feeAmount = Number(
    overrides?.processingFee ?? app?.processingFee ?? 0
  );
  const processingFeeText =
    feeMode === "waived"
      ? "₹0 (Waived)"
      : `₹${feeAmount.toLocaleString("en-IN")}`;

  const tenureMonths = Number(app?.tenure || app?.loanTenure || 120);
  const securityType =
    app?.collateralOffered || app?.hasCollateral
      ? app?.collateralType || "Secured"
      : "Unsecured";

  const university =
    app?.universityName || app?.university || app?.targetUniversity || "—";
  const courseAndCountry =
    [app?.course || app?.program || app?.courseName, app?.country || app?.studyDestination]
      .filter(Boolean)
      .join(" • ") || "Higher Education";

  const statusLabel = String(app?.status || "sanctioned")
    .replace(/_/g, " ")
    .toUpperCase();

  return {
    studentName,
    email,
    phone,
    coApplicant,
    appNumber,
    lanNumber,
    refNumber,
    issueDate,
    bankName,
    approvedAmount,
    interestRate,
    roiTypeLabel,
    processingFeeText,
    tenureMonths,
    securityType,
    university,
    courseAndCountry,
    statusLabel,
  };
}

function escapeHtml(val: string): string {
  return String(val || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function downloadVidyaLoansOfferLetterPdf(
  app: any,
  overrides?: OfferLetterOverrides
): Promise<void> {
  if (typeof window === "undefined") return;
  const appId = String(app?.id || app?._id || "");
  if (!appId) return;

  const d = resolveOfferLetterData(app, overrides);
  const csrfToken = await initializeCsrf().catch(() => null);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }

  const res = await fetch(`/api/applications/${encodeURIComponent(appId)}/offer-letter/pdf`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(overrides || {}),
  });

  if (!res.ok) {
    throw new Error(`Failed to generate PDF (HTTP ${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${d.refNumber}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function printVidyaLoansOfferLetter(
  app: any,
  overrides?: OfferLetterOverrides
): void {
  if (typeof window === "undefined") return;
  const d = resolveOfferLetterData(app, overrides);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(d.refNumber)} - VidyaLoans Official Offer Letter</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .sheet {
      position: relative;
      border: 1.5px solid #cbd5e1;
      border-radius: 12px;
      padding: 28px 32px;
      min-height: 260mm;
      overflow: hidden;
      background: #ffffff;
    }
    .watermark-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-around;
      align-items: center;
      opacity: 0.065;
    }
    .watermark-row {
      white-space: nowrap;
      font-size: 34px;
      font-weight: 900;
      letter-spacing: 0.18em;
      color: #5b21b6;
      transform: rotate(-28deg);
      user-select: none;
    }
    .content {
      position: relative;
      z-index: 1;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #5b21b6;
      padding-bottom: 16px;
      margin-bottom: 18px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-mark {
      width: 42px;
      height: 42px;
      border-radius: 10px;
      background: linear-gradient(135deg, #6605c7, #4338ca);
      color: #ffffff;
      font-weight: 900;
      font-size: 18px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 900;
      color: #4c1d95;
      letter-spacing: 0.04em;
      margin: 0;
    }
    .brand-sub {
      font-size: 11px;
      color: #64748b;
      margin: 2px 0 0;
      font-weight: 600;
    }
    .meta {
      text-align: right;
      font-size: 11px;
      color: #475569;
      line-height: 1.5;
    }
    .badge {
      display: inline-block;
      margin-top: 4px;
      padding: 3px 10px;
      border-radius: 999px;
      background: #eef2ff;
      color: #4338ca;
      border: 1px solid #c7d2fe;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.06em;
    }
    .doc-title {
      text-align: center;
      margin: 14px 0 18px;
    }
    .doc-title h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #0f172a;
      text-transform: uppercase;
    }
    .doc-title p {
      margin: 4px 0 0;
      font-size: 11px;
      color: #64748b;
    }
    .parties {
      display: flex;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 16px;
      font-size: 12px;
      line-height: 1.6;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin: 16px 0 20px;
    }
    .cell {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .cell-label {
      display: block;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #64748b;
      font-weight: 700;
      margin-bottom: 4px;
    }
    .cell-value {
      font-size: 12.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .terms {
      font-size: 11.5px;
      color: #334155;
      line-height: 1.65;
      margin-bottom: 28px;
    }
    .terms ul {
      margin: 8px 0 0 18px;
      padding: 0;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-top: 1px solid #e2e8f0;
      padding-top: 18px;
      margin-top: 24px;
      font-size: 11px;
      color: #475569;
    }
    .seal {
      border: 1.5px dashed #6d28d9;
      border-radius: 10px;
      padding: 8px 14px;
      text-align: center;
      color: #5b21b6;
      font-weight: 800;
      font-size: 10px;
      letter-spacing: 0.06em;
      background: #faf5ff;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="watermark-layer">
      <div class="watermark-row">VIDYALOANS • OFFICIAL OFFER LETTER • VIDYALOANS</div>
      <div class="watermark-row">VIDYALOANS • ${escapeHtml(d.refNumber)} • VIDYALOANS</div>
      <div class="watermark-row">VIDYALOANS • OFFICIAL OFFER LETTER • VIDYALOANS</div>
      <div class="watermark-row">VIDYALOANS • ${escapeHtml(d.refNumber)} • VIDYALOANS</div>
    </div>
    <div class="content">
      <div class="header">
        <div class="brand">
          <div class="brand-mark">VL</div>
          <div>
            <h1 class="brand-title">VIDYALOANS</h1>
            <p class="brand-sub">Education Finance &amp; Sanction Desk • Partner: ${escapeHtml(d.bankName)}</p>
          </div>
        </div>
        <div class="meta">
          <div><strong>Ref:</strong> ${escapeHtml(d.refNumber)}</div>
          ${d.lanNumber ? `<div><strong>LAN:</strong> ${escapeHtml(d.lanNumber)}</div>` : ""}
          <div><strong>Date:</strong> ${escapeHtml(d.issueDate)}</div>
          <span class="badge">${escapeHtml(d.statusLabel)}</span>
        </div>
      </div>

      <div class="doc-title">
        <h2>Official Education Loan Offer / Sanction Letter</h2>
        <p>Issued digitally via VidyaLoans Portal in coordination with ${escapeHtml(d.bankName)}</p>
      </div>

      <div class="parties">
        <div>
          <strong>To,</strong><br />
          <strong style="font-size:13px;">${escapeHtml(d.studentName)}</strong><br />
          ${d.email || d.phone ? `${escapeHtml([d.email, d.phone].filter(Boolean).join(" • "))}<br />` : ""}
          ${d.coApplicant ? `Co-Applicant: ${escapeHtml(d.coApplicant)}` : ""}
        </div>
        <div style="text-align:right;">
          <strong>Application No:</strong> ${escapeHtml(d.appNumber)}<br />
          <strong>Lending Partner:</strong> ${escapeHtml(d.bankName)}<br />
          <strong>Facility Type:</strong> ${escapeHtml(d.securityType)} Education Loan
        </div>
      </div>

      <p style="font-size:12px;line-height:1.65;color:#1e293b;">
        Dear <strong>${escapeHtml(d.studentName)}</strong>,<br />
        We are pleased to inform you that your education loan application through <strong>VidyaLoans</strong> has been approved/sanctioned by <strong>${escapeHtml(d.bankName)}</strong> under the terms summarized below:
      </p>

      <div class="grid">
        <div class="cell">
          <span class="cell-label">Approved Loan Amount</span>
          <span class="cell-value">₹${d.approvedAmount.toLocaleString("en-IN")}</span>
        </div>
        <div class="cell">
          <span class="cell-label">Interest Rate (ROI)</span>
          <span class="cell-value">${escapeHtml(d.interestRate)} (${escapeHtml(d.roiTypeLabel)})</span>
        </div>
        <div class="cell">
          <span class="cell-label">Processing Fee</span>
          <span class="cell-value">${escapeHtml(d.processingFeeText)}</span>
        </div>
        <div class="cell">
          <span class="cell-label">Loan Tenure</span>
          <span class="cell-value">${d.tenureMonths} Months</span>
        </div>
        <div class="cell">
          <span class="cell-label">Target Institution</span>
          <span class="cell-value">${escapeHtml(d.university)}</span>
        </div>
        <div class="cell">
          <span class="cell-label">Course &amp; Destination</span>
          <span class="cell-value">${escapeHtml(d.courseAndCountry)}</span>
        </div>
      </div>

      <div class="terms">
        <strong>Standard Terms &amp; Conditions:</strong>
        <ul>
          <li>Disbursement is subject to completion of KYC verification, academic admission confirmation, and execution of loan agreement covenants.</li>
          <li>Interest rate and repayment schedule are governed by the partner bank's prevailing terms on the date of disbursement.</li>
          <li>This is a system-generated digital sanction offer issued via VidyaLoans (${escapeHtml(d.refNumber)}) and is valid for verification on the VidyaLoans portal.</li>
        </ul>
      </div>

      <div class="footer">
        <div>
          <strong>Issued By:</strong><br />
          VidyaLoans Sanction &amp; Partner Desk<br />
          On behalf of ${escapeHtml(d.bankName)}
        </div>
        <div class="seal">
          VIDYALOANS VERIFIED<br />
          DIGITAL SANCTION SEAL<br />
          ${escapeHtml(d.issueDate)}
        </div>
      </div>
    </div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

  const printWin = window.open("", "_blank", "width=900,height=720");
  if (!printWin) return;
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}

export function VidyaLoansOfferLetter({
  app,
  overrides,
}: {
  app: any;
  overrides?: OfferLetterOverrides;
}) {
  const d = resolveOfferLetterData(app, overrides);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 text-xs text-slate-700 shadow-xs">
      {/* Diagonal VidyaLoans Logo + Text Watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 flex flex-col justify-around items-center opacity-[0.06] overflow-hidden"
      >
        <img
          src="/images/vidyaloans-logo-transparent.png"
          alt=""
          className="w-40 h-40 object-contain -rotate-24 opacity-80"
        />
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="whitespace-nowrap text-2xl sm:text-3xl font-black tracking-[0.2em] text-[#5B21B6] -rotate-24"
          >
            VIDYALOANS • OFFICIAL OFFER LETTER • {d.refNumber}
          </div>
        ))}
      </div>

      <div className="relative z-10 space-y-5">
        {/* Letterhead */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#5B21B6] pb-4">
          <div className="flex items-center gap-3">
            <img
              src="/images/vidyaloans-logo-transparent.png"
              alt="VidyaLoans Logo"
              className="w-11 h-11 rounded-xl object-contain bg-[#FAF5FF] p-1 border border-purple-200 shadow-xs"
            />
            <div>
              <h5 className="font-black text-base text-[#4C1D95] tracking-wide">
                VIDYALOANS
              </h5>
              <p className="text-[11px] font-semibold text-slate-500">
                Education Finance &amp; Sanction Desk • Partner: {d.bankName}
              </p>
            </div>
          </div>

          <div className="text-right text-[11px] font-mono text-slate-500 space-y-0.5 tabular-nums">
            <div>
              <strong className="text-slate-700">Ref:</strong> {d.refNumber}
            </div>
            {d.lanNumber && (
              <div>
                <strong className="text-slate-700">LAN:</strong> {d.lanNumber}
              </div>
            )}
            <div>
              <strong className="text-slate-700">Date:</strong> {d.issueDate}
            </div>
            <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#EEF2FF] text-[#4338CA] border border-indigo-200 font-sans">
              {d.statusLabel}
            </span>
          </div>
        </div>

        <div className="text-center">
          <h6 className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
            Official Education Loan Offer / Sanction Letter
          </h6>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Issued digitally via VidyaLoans Portal in coordination with {d.bankName}
          </p>
        </div>

        {/* Addressee & Application Metadata */}
        <div className="flex flex-wrap justify-between gap-4">
          <div className="space-y-0.5">
            <strong className="text-slate-800">To,</strong>
            <div className="font-bold text-sm text-slate-900">{d.studentName}</div>
            {(d.email || d.phone) && (
              <div className="text-[11px] text-slate-500">
                {[d.email, d.phone].filter(Boolean).join(" • ")}
              </div>
            )}
            {d.coApplicant && (
              <div className="text-[11px] text-slate-500">
                Co-Applicant: {d.coApplicant}
              </div>
            )}
          </div>
          <div className="text-right text-[11px] text-slate-500 space-y-0.5">
            <div>
              <strong className="text-slate-700">Application No:</strong>{" "}
              <span className="font-mono">{d.appNumber}</span>
            </div>
            <div>
              <strong className="text-slate-700">Lending Partner:</strong> {d.bankName}
            </div>
            <div>
              <strong className="text-slate-700">Facility Type:</strong> {d.securityType} Loan
            </div>
          </div>
        </div>

        <p className="leading-relaxed">
          Dear <strong className="text-slate-900">{d.studentName}</strong>, we are pleased to inform
          you that your education loan application through{" "}
          <strong className="text-[#5B21B6]">VidyaLoans</strong> has been sanctioned by{" "}
          <strong className="text-slate-900">{d.bankName}</strong> under the following approved terms:
        </p>

        {/* Approved Terms Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50/80 border border-slate-200">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Approved Loan Amount
            </span>
            <strong className="text-sm text-slate-900 font-mono tabular-nums">
              ₹{d.approvedAmount.toLocaleString("en-IN")}
            </strong>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Interest Rate (ROI)
            </span>
            <strong className="text-sm text-slate-900 font-mono tabular-nums">
              {d.interestRate} ({d.roiTypeLabel})
            </strong>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Processing Fee
            </span>
            <strong className="text-sm text-slate-900 font-mono tabular-nums">
              {d.processingFeeText}
            </strong>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Loan Tenure
            </span>
            <strong className="text-slate-900 font-mono tabular-nums">
              {d.tenureMonths} Months
            </strong>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Target Institution
            </span>
            <strong className="text-slate-900">{d.university}</strong>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Course &amp; Destination
            </span>
            <strong className="text-slate-900">{d.courseAndCountry}</strong>
          </div>
        </div>

        {/* Footer & Seal */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4 text-[11px] text-slate-500">
          <div>
            <strong className="text-slate-700 block">Issued By:</strong>
            VidyaLoans Sanction &amp; Partner Desk
            <span className="block">On behalf of {d.bankName}</span>
          </div>
          <div className="px-3.5 py-2 rounded-xl border border-dashed border-[#6D28D9] bg-[#FAF5FF] text-center text-[#5B21B6] font-extrabold text-[10px] tracking-wider">
            VIDYALOANS VERIFIED
            <span className="block font-semibold text-[9px]">
              DIGITAL SANCTION SEAL • {d.issueDate}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function VidyaLoansOfferLetterModal({
  open,
  app,
  overrides,
  onClose,
}: {
  open: boolean;
  app: any;
  overrides?: OfferLetterOverrides;
  onClose: () => void;
}) {
  if (!open || !app) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/images/vidyaloans-logo-transparent.png"
              alt="VidyaLoans Logo"
              className="w-8 h-8 rounded-lg object-contain bg-[#FAF5FF] p-0.5 border border-purple-200"
            />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                VidyaLoans Official Offer / Sanction Letter
              </h3>
              <p className="text-[11px] text-slate-500">
                Dynamic sanction memorandum with VidyaLoans watermark
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadVidyaLoansOfferLetterPdf(app, overrides)}
              className="px-3.5 py-2 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">download</span>
              Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              aria-label="Close"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        <div className="p-6 max-h-[80vh] overflow-y-auto bg-slate-50/70">
          <VidyaLoansOfferLetter app={app} overrides={overrides} />
        </div>
      </div>
    </div>
  );
}
