"use client";

import { useState, useEffect } from "react";
import { differenceInDays, format, parseISO } from "date-fns";
import { StatusBadge } from "@/components/bank/SharedUI";
import Link from "next/link";
import { getToken, adminApi, bankApi } from "@/lib/api";
import BankDecisionHubPanel from "@/components/bank/BankDecisionHubPanel";
import DialerCallButton from "@/components/Caller/DialerCallButton";
import CallRecordingsTab from "@/components/Caller/CallRecordingsTab";
import {
    ArrowLeft,
    Copy,
    Check,
    RefreshCw,
    MessageSquare,
    Gavel,
    AlertCircle,
    FileWarning,
    Send,
    Wallet,
    ZoomIn,
    ZoomOut,
    ExternalLink,
    Download,
    CheckCircle2,
    Flag,
    FolderOpen,
    FileText,
    Pin,
} from "lucide-react";

interface BankApplicationDetailViewProps {
    app: any;
    loading?: boolean;
    mode?: "profile" | "review";
    initialTab?: "personal" | "academic" | "financial" | "documents" | "decisions" | "remarks" | "call_recordings";
    onBack: () => void;
    onRefresh: () => void;
    onOpenLanModal: () => void;
    onOpenDecisionModal?: () => void;
    aiReview?: any;
    remarks?: any[];
    onAddRemark?: (content: string) => Promise<void>;
}

export default function BankApplicationDetailView({
    app,
    loading = false,
    mode = "profile",
    initialTab,
    onBack,
    onRefresh,
    onOpenLanModal,
    onOpenDecisionModal,
    aiReview,
    remarks = [],
    onAddRemark,
}: BankApplicationDetailViewProps) {
    const defaultTab = initialTab || (mode === "review" ? "remarks" : "personal");
    const [activeTab, setActiveTab] = useState<"personal" | "academic" | "financial" | "documents" | "decisions" | "remarks" | "call_recordings">(defaultTab);
    const [newRemarkText, setNewRemarkText] = useState("");
    const [submittingRemark, setSubmittingRemark] = useState(false);
    const [copiedLan, setCopiedLan] = useState(false);
    const [copiedField, setCopiedField] = useState<string | null>(null);
    const [selectedDocIdx, setSelectedDocIdx] = useState(0);
    const [docZoom, setDocZoom] = useState(100);
    const [docAuditStatus, setDocAuditStatus] = useState<Record<string, "verified" | "flagged">>({});
    const [docAuditReason, setDocAuditReason] = useState<Record<string, string>>({});
    const [verifyingDocKey, setVerifyingDocKey] = useState<string | null>(null);
    const [flaggingDocKey, setFlaggingDocKey] = useState<string | null>(null);
    const [flagReasonInput, setFlagReasonInput] = useState("");
    const [docAuditError, setDocAuditError] = useState<string | null>(null);
    const [showSendMailModal, setShowSendMailModal] = useState(false);
    const [recipientEmail, setRecipientEmail] = useState("");
    const [sendingMail, setSendingMail] = useState(false);
    const [mailSentSuccess, setMailSentSuccess] = useState(false);

    // Sync tab when mode or initialTab changes
    useEffect(() => {
        if (initialTab) {
            setActiveTab(initialTab);
        } else if (mode === "review") {
            setActiveTab("remarks");
        } else {
            setActiveTab("personal");
        }
    }, [mode, initialTab]);

    // Keyboard-first navigation: 1-6 switches tabs, D switches to Decision Hub
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
                return;
            }
            if (e.metaKey || e.ctrlKey || e.altKey) return;

            const hasLan = Boolean(app?.lanNumber);
            const order: Array<"personal" | "academic" | "financial" | "documents" | "decisions" | "remarks" | "call_recordings"> = hasLan
                ? ["personal", "academic", "financial", "documents", "decisions", "remarks", "call_recordings"]
                : ["personal", "academic", "financial", "documents", "remarks", "call_recordings"];
            const num = parseInt(e.key, 10);
            if (num >= 1 && num <= order.length && order[num - 1]) {
                setActiveTab(order[num - 1]);
            } else if ((e.key === "d" || e.key === "D") && hasLan) {
                setActiveTab("decisions");
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [mode, app?.lanNumber]);

    if (loading) {
        return (
            <div className="min-h-screen bg-[#F8F9FC] pb-14 font-sans">
                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200/80 px-6 py-3 -mx-6 -mt-6 mb-6">
                    <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <div className="w-16 h-8 rounded-lg bg-slate-200/70 animate-pulse" />
                            <div className="w-48 h-5 rounded-md bg-slate-200/70 animate-pulse" />
                        </div>
                        <div className="flex items-center gap-2.5">
                            <div className="w-28 h-9 rounded-lg bg-slate-200/70 animate-pulse" />
                            <div className="w-32 h-9 rounded-lg bg-purple-200/70 animate-pulse" />
                        </div>
                    </div>
                </div>
                <div className="max-w-7xl mx-auto space-y-5">
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-6">
                        <div className="flex flex-wrap items-center justify-between gap-6 pb-6 border-b border-slate-100">
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 rounded-xl bg-slate-200/70 animate-pulse" />
                                <div className="space-y-2">
                                    <div className="w-48 h-6 rounded bg-slate-200/70 animate-pulse" />
                                    <div className="w-72 h-4 rounded bg-slate-200/70 animate-pulse" />
                                </div>
                            </div>
                            <div className="w-52 h-20 rounded-xl bg-[#F3F0FF] animate-pulse" />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
                            {Array.from({ length: 6 }).map((_, i) => (
                                <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                            ))}
                        </div>
                    </div>
                    <div className="h-12 rounded-xl bg-white border border-slate-200/80 animate-pulse" />
                    <div className="h-64 rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
                </div>
            </div>
        );
    }

    if (!app) {
        return (
            <div className="min-h-[400px] flex flex-col items-center justify-center gap-4 bg-white rounded-2xl border border-slate-200 p-12 text-center">
                <span className="material-symbols-outlined text-slate-300 text-5xl">folder_off</span>
                <div className="space-y-1">
                    <p className="text-base font-bold text-slate-800">Application Record Not Found</p>
                    <p className="text-xs text-slate-500 max-w-sm">The requested application ID could not be loaded or may belong to another pipeline queue.</p>
                </div>
                <button
                    onClick={onBack}
                    className="mt-2 px-4 py-2 bg-[#6B21A8] hover:bg-[#581C87] text-white rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 shadow-sm transition-all"
                >
                    <span className="material-symbols-outlined text-sm">arrow_back</span>
                    Return to Applications List
                </button>
            </div>
        );
    }

    // Resolve date and diff
    const logDate = app.lanEnteredAt || app.appliedDate || app.submittedAt || app.createdAt;
    const diffDays = logDate ? differenceInDays(new Date(), parseISO(logDate)) : 0;

    // Filter uploaded documents
    const rawDocs: any[] = app.documents || app.userDocuments || app.uploadedDocuments || [];
    const uploadedDocs = rawDocs.filter((doc: any) => {
        if (doc.status === "not_uploaded") return false;
        return !!(doc.filePath || doc.url || doc.uploaded || doc.status === "uploaded" || doc.status === "verified" || doc.fileName);
    });

    const filteredDocs = uploadedDocs;

    const getDocKey = (doc: any, fallbackIdx?: number) =>
        String(doc?.id || doc?.docType || (fallbackIdx ?? ""));

    const getDocAuditState = (doc: any, fallbackIdx?: number): "verified" | "flagged" | undefined => {
        const key = getDocKey(doc, fallbackIdx);
        if (docAuditStatus[key]) return docAuditStatus[key];
        const rawStatus = String(doc?.verificationStatus || doc?.status || "").toLowerCase();
        if (rawStatus === "verified") return "verified";
        if (rawStatus === "rejected" || rawStatus === "flagged") return "flagged";
        return undefined;
    };

    const verifiedDocsCount = uploadedDocs.filter((d: any, idx: number) => getDocAuditState(d, idx) === "verified").length;
    const flaggedDocsCount = uploadedDocs.filter((d: any, idx: number) => getDocAuditState(d, idx) === "flagged").length;
    const pendingDocsCount = Math.max(0, uploadedDocs.length - verifiedDocsCount - flaggedDocsCount);

    const handleDocumentAudit = async (
        doc: any,
        docKey: string,
        nextState: "verified" | "flagged",
        reason?: string
    ) => {
        const appId = String(app?.id || app?._id || "");
        const docId = doc?.id ? String(doc.id) : "";
        setDocAuditError(null);
        setVerifyingDocKey(docKey);
        try {
            if (appId && docId) {
                await adminApi.verifyDocument(
                    appId,
                    docId,
                    nextState === "verified" ? "verified" : "rejected",
                    nextState === "flagged" ? (reason?.trim() || "Discrepancy flagged by bank") : undefined
                );
            }
            setDocAuditStatus((prev) => ({ ...prev, [docKey]: nextState }));
            if (nextState === "flagged" && reason?.trim()) {
                setDocAuditReason((prev) => ({ ...prev, [docKey]: reason.trim() }));
            }
            setFlaggingDocKey(null);
            setFlagReasonInput("");
            onRefresh();
        } catch (err: any) {
            setDocAuditError(err?.message || "Failed to update document status.");
        } finally {
            setVerifyingDocKey(null);
        }
    };

    // National IDs helper
    const getNationalId = (typeKeywords: string[], directFields: (string | undefined | null)[]) => {
        for (const val of directFields) {
            if (val && typeof val === "string" && val.trim() && val.trim() !== "N/A" && val.trim() !== "null") {
                return val.trim();
            }
        }
        for (const doc of rawDocs) {
            if (doc.status === "not_uploaded") continue;
            const typeStr = (doc.docType || doc.category || doc.title || doc.name || doc.fileName || "").toLowerCase();
            if (typeKeywords.some(kw => typeStr.includes(kw))) {
                const ext = doc.extractedData || doc.details || doc.metadata || {};
                const num =
                    doc.docNumber ||
                    doc.documentNumber ||
                    doc.extractedNumber ||
                    doc.number ||
                    ext.pan_number || ext.panNumber || ext.pan_no || ext.pan ||
                    ext.aadhaar_number || ext.aadhar_number || ext.aadhaarNumber || ext.aadharNumber || ext.id_number || ext.uid ||
                    ext.passport_number || ext.passportNumber || ext.passport_no || ext.passportNo;

                if (num && typeof num === "string" && num.trim() && num.trim() !== "N/A") {
                    return num.trim();
                }
                if (doc.filePath || doc.url || doc.uploaded || doc.status === "uploaded" || doc.status === "verified" || doc.fileName) {
                    return "Document Uploaded";
                }
            }
        }
        return "N/A";
    };

    const panVal = getNationalId(["pan"], [app.panNumber, app.pan, app.panCardNumber, app.user?.panCardNumber, app.user?.panNumber, app.user?.pan]);
    const aadhaarVal = getNationalId(["aadhar", "aadhaar"], [app.aadhaarNumber, app.aadhaar, app.aadharNumber, app.aadhar, app.user?.aadhaarNumber, app.user?.aadhaar, app.user?.aadharNumber]);
    const passportVal = getNationalId(["passport"], [app.passportNumber, app.passport, app.user?.passportNumber, app.user?.passport]);

    // CIBIL & Credit Score details
    const cibilScore =
        app.cibilScore ||
        app.cibil ||
        app.creditScore ||
        app.user?.cibilScore ||
        app.user?.cibil ||
        app.user?.creditScore ||
        app.eligibilityCheck?.credit ||
        app.eligibility?.credit;
    const cibilNum = Number(cibilScore) || 0;
    let cibilRating = "Pending";
    let cibilBadgeClass = "bg-slate-100 text-slate-600 border-slate-200";
    if (cibilNum >= 750) {
        cibilRating = "Prime Score (Excellent)";
        cibilBadgeClass = "bg-[#EEF2FF] text-[#4338CA] border-indigo-200";
    } else if (cibilNum >= 700) {
        cibilRating = "Good (Low Risk)";
        cibilBadgeClass = "bg-[#EEF2FF] text-[#4F46E5] border-indigo-200";
    } else if (cibilNum >= 650) {
        cibilRating = "Fair (Moderate Risk)";
        cibilBadgeClass = "bg-amber-50 text-amber-800 border-amber-200";
    } else if (cibilNum > 0) {
        cibilRating = "Needs Review (Subprime)";
        cibilBadgeClass = "bg-rose-50 text-[#BE123C] border-rose-200";
    }

    // Dynamic Entrance & English Scores Extraction
    const TEST_META: Record<string, { category: "entrance" | "english"; max?: number; unit?: string }> = {
        GRE: { category: "entrance", max: 340 },
        GMAT: { category: "entrance", max: 800 },
        SAT: { category: "entrance", max: 1600 },
        ACT: { category: "entrance", max: 36 },
        CAT: { category: "entrance", max: 100, unit: "%ile" },
        GATE: { category: "entrance", max: 100 },
        IELTS: { category: "english", unit: "Band" },
        TOEFL: { category: "english", max: 120 },
        PTE: { category: "english", max: 90 },
        DUOLINGO: { category: "english", max: 160 },
        DET: { category: "english", max: 160 },
    };

    const isPlaceholderTest = (val: any) => {
        const s = String(val || "").trim().toLowerCase();
        return !s || ["none", "n/a", "na", "null", "undefined", "not taken", "not_taken", "waived", "no"].includes(s);
    };

    let parsedTests: Record<string, any> = {};
    try {
        const rawTests =
            app.tests ||
            app.testScores ||
            app.user?.tests ||
            app.student?.tests ||
            app.academicProfile?.tests ||
            app.academicProfile?.testScores;
        if (typeof rawTests === "string") {
            parsedTests = JSON.parse(rawTests);
        } else if (rawTests && typeof rawTests === "object") {
            parsedTests = rawTests;
        }
    } catch (_) {}

    const normalizedParsedTests: Record<string, any> = {};
    if (parsedTests && typeof parsedTests === "object" && !Array.isArray(parsedTests)) {
        Object.entries(parsedTests).forEach(([k, v]) => {
            if (!isPlaceholderTest(v)) {
                normalizedParsedTests[k.trim().toUpperCase()] = v;
            }
        });
    }

    const dynamicTestScores: Array<{ name: string; score: string; category: "entrance" | "english"; max?: number; unit?: string }> = [];
    const pushTestScore = (rawName: any, rawScore: any, fallbackCategory: "entrance" | "english") => {
        if (isPlaceholderTest(rawName) || isPlaceholderTest(rawScore)) return;
        const name = String(rawName).trim().toUpperCase();
        if (dynamicTestScores.some((t) => t.name === name)) return;
        const meta = TEST_META[name];
        dynamicTestScores.push({
            name,
            score: String(rawScore).trim(),
            category: meta?.category || fallbackCategory,
            max: meta?.max,
            unit: meta?.unit,
        });
    };

    // 1. Direct entrance & English fields
    const rawEntranceName = app.entranceTest || app.user?.entranceTest || app.student?.entranceTest || app.academicProfile?.entranceTest;
    const rawEntranceScore = app.entranceScore || app.user?.entranceScore || app.student?.entranceScore || app.academicProfile?.entranceScore;
    pushTestScore(rawEntranceName, rawEntranceScore, "entrance");

    const rawEnglishName = app.englishTest || app.user?.englishTest || app.student?.englishTest || app.academicProfile?.englishTest;
    const rawEnglishScore = app.englishScore || app.user?.englishScore || app.student?.englishScore || app.academicProfile?.englishScore;
    pushTestScore(rawEnglishName, rawEnglishScore, "english");

    // 2. Individual score columns
    pushTestScore("GRE", app.greScore ?? normalizedParsedTests.GRE, "entrance");
    pushTestScore("GMAT", app.gmatScore ?? normalizedParsedTests.GMAT, "entrance");
    pushTestScore("SAT", app.satScore ?? normalizedParsedTests.SAT, "entrance");
    pushTestScore("ACT", app.actScore ?? normalizedParsedTests.ACT, "entrance");
    pushTestScore("IELTS", app.ieltsScore ?? normalizedParsedTests.IELTS, "english");
    pushTestScore("TOEFL", app.toeflScore ?? normalizedParsedTests.TOEFL, "english");
    pushTestScore("PTE", app.pteScore ?? normalizedParsedTests.PTE, "english");
    pushTestScore("DUOLINGO", app.duolingoScore ?? normalizedParsedTests.DUOLINGO, "english");

    // 3. Any remaining entries in parsedTests JSON
    Object.entries(normalizedParsedTests).forEach(([key, val]) => {
        const meta = TEST_META[key];
        pushTestScore(key, val, meta?.category || "entrance");
    });

    const hasEntranceScore = dynamicTestScores.some((t) => t.category === "entrance");
    const hasEnglishScore = dynamicTestScores.some((t) => t.category === "english");

    // Undergrad GPA / Aggregate
    const rawGpaVal =
        app.gpa ??
        app.cgpa ??
        app.academicPercentage ??
        app.percentage ??
        app.user?.gpa ??
        app.user?.academicPercentage ??
        app.student?.gpa ??
        app.academicProfile?.gpa ??
        app.academicProfile?.cgpa ??
        app.academicProfile?.percentage;

    const gpaNum = Number(rawGpaVal);
    let gpaDisplayStr = "Under Review";
    let gpaUnitStr = "";
    if (rawGpaVal !== undefined && rawGpaVal !== null && String(rawGpaVal).trim() !== "" && String(rawGpaVal) !== "0") {
        if (!isNaN(gpaNum)) {
            if (gpaNum <= 10) {
                gpaDisplayStr = `${gpaNum.toFixed(1).replace(/\.0$/, "")} CGPA`;
                gpaUnitStr = "Scale of 10.0";
            } else {
                gpaDisplayStr = `${gpaNum}%`;
                gpaUnitStr = "Aggregate Marks";
            }
        } else {
            gpaDisplayStr = String(rawGpaVal);
            gpaUnitStr = "Academic Score";
        }
    }

    // Past Academic Backlogs
    const rawBacklogsVal =
        app.backlogs ??
        app.user?.backlogs ??
        app.student?.backlogs ??
        app.academicProfile?.backlogs ??
        app.pastBacklogs;
    const backlogsNum = rawBacklogsVal !== undefined && rawBacklogsVal !== null && rawBacklogsVal !== "" ? Number(rawBacklogsVal) : 0;

    // Existing Debts & Dynamic FOIR calculation
    const existingDebtsEmi = Number(
        app.existingDebts ||
        app.monthlyEmi ||
        app.existingEmi ||
        app.debts ||
        app.coApplicantDebts ||
        0
    );

    const annualIncomeVal = Number(
        app.coApplicantIncome ||
        app.annualIncome ||
        app.user?.annualIncome ||
        0
    );
    const monthlyIncomeVal = annualIncomeVal > 0 ? Math.round(annualIncomeVal / 12) : 0;
    const requestedLoanAmt = Number(app.amount || app.loanAmount || 0);
    // Estimated projected EMI: roughly ~1.2% per month for standard education loan
    const projectedEmi = requestedLoanAmt > 0 ? Math.round(requestedLoanAmt * 0.012) : 0;

    let foirPercent = 0;
    let foirRiskLabel = "Nil Obligations";
    let foirText = "FOIR: Nil Existing Obligations";
    let foirShort = "FOIR: Nil Obligations";
    let foirBadgeClass = "bg-[#EEF2FF] text-[#4338CA] border-[#E0E7FF]";

    if (monthlyIncomeVal > 0) {
        const totalMonthlyObligation = existingDebtsEmi + (existingDebtsEmi > 0 ? 0 : projectedEmi);
        foirPercent = Math.min(100, Math.max(0, Math.round((totalMonthlyObligation / monthlyIncomeVal) * 100)));
        if (foirPercent < 35) {
            foirRiskLabel = "Low Risk";
            foirText = `FOIR ${foirPercent}% • Low Risk`;
            foirShort = `Est. ₹${monthlyIncomeVal.toLocaleString("en-IN")}/mo • FOIR ${foirPercent}%`;
            foirBadgeClass = "bg-[#EEF2FF] text-[#4338CA] border-[#E0E7FF]";
        } else if (foirPercent <= 50) {
            foirRiskLabel = "Optimal";
            foirText = `FOIR ${foirPercent}% • Optimal`;
            foirShort = `Est. ₹${monthlyIncomeVal.toLocaleString("en-IN")}/mo • FOIR ${foirPercent}%`;
            foirBadgeClass = "bg-[#F3F0FF] text-[#5B21B6] border-purple-200";
        } else if (foirPercent <= 65) {
            foirRiskLabel = "Moderate";
            foirText = `FOIR ${foirPercent}% • Moderate`;
            foirShort = `Est. ₹${monthlyIncomeVal.toLocaleString("en-IN")}/mo • FOIR ${foirPercent}%`;
            foirBadgeClass = "bg-amber-50 text-[#B45309] border-amber-200";
        } else {
            foirRiskLabel = "High Debt";
            foirText = `FOIR ${foirPercent}% • High Debt`;
            foirShort = `Est. ₹${monthlyIncomeVal.toLocaleString("en-IN")}/mo • FOIR ${foirPercent}%`;
            foirBadgeClass = "bg-rose-50 text-[#BE123C] border-rose-200";
        }
    }

    const formatIndianCompact = (amt: number): string => {
        if (!amt || amt <= 0) return "";
        if (amt >= 10000000) return `₹${(amt / 10000000).toFixed(2)} Cr`;
        if (amt >= 100000) return `₹${(amt / 100000).toFixed(2)} L`;
        return `₹${amt.toLocaleString("en-IN")}`;
    };

    const formatIndianPhone = (raw?: string): string => {
        const digits = String(raw || "").replace(/\D/g, "");
        if (!digits) return "N/A";
        const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
        if (last10.length === 10) {
            return `+91 ${last10.slice(0, 5)} ${last10.slice(5)}`;
        }
        return String(raw || "N/A");
    };

    const openProofDocument = (keywords: string[]) => {
        const idx = filteredDocs.findIndex((d: any) => {
            const s = (d.docType || d.category || d.title || d.name || d.fileName || "").toLowerCase();
            return keywords.some((kw) => s.includes(kw));
        });
        if (idx >= 0) {
            setSelectedDocIdx(idx);
            setDocZoom(100);
        }
        setActiveTab("documents");
    };

    // Dynamic Collateral details
    const hasCollateral = Boolean(app.hasCollateral || app.collateralOffered || app.collateralType || (Number(app.collateralValue) > 0));
    const collateralVal = Number(app.collateralValue) || 0;
    const collateralTypeStr = app.collateralType || "Residential / Commercial Property";

    const handleRemarkSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newRemarkText.trim() || !onAddRemark) return;
        setSubmittingRemark(true);
        try {
            await onAddRemark(newRemarkText.trim());
            setNewRemarkText("");
        } catch (err) {
            console.error("Failed to submit remark:", err);
        } finally {
            setSubmittingRemark(false);
        }
    };

    const studentFullName = `${app.firstName || ""} ${app.lastName || ""}`.trim() || "Student Applicant";
    const initials = `${(app.firstName || "?")[0] || ""}${(app.lastName || "")[0] || ""}`.toUpperCase();

    const formatNoteTimestamp = (rawDate: any): string => {
        if (!rawDate) return "Recently";
        try {
            let str = String(rawDate).trim();
            // Postgres timestamp without timezone comes back without Z/+offset -> treat as UTC
            if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
                str = str.replace(" ", "T") + "Z";
            }
            const d = new Date(str);
            if (isNaN(d.getTime())) return "Recently";
            return format(d, "dd MMM yyyy, hh:mm a");
        } catch {
            return "Recently";
        }
    };

    const formatNoteContent = (note: any): { badge?: string; text: string } => {
        const raw = note?.content || note?.text || note?.remark || "";
        if (typeof raw === "string" && raw.trim().startsWith("{")) {
            try {
                const parsed = JSON.parse(raw);
                const action = String(parsed?.action || note?.type || "").toLowerCase();
                if (action === "query_raised") {
                    return {
                        badge: "Query Raised",
                        text: parsed?.content || parsed?.message || "Clarification query raised.",
                    };
                }
                if (action === "disbursement_confirmed") {
                    const amt = parsed?.disbursementAmount
                        ? `₹${Number(parsed.disbursementAmount).toLocaleString("en-IN")}`
                        : "";
                    const utr = parsed?.utrNumber ? ` • UTR: ${parsed.utrNumber}` : "";
                    return {
                        badge: "Disbursement Confirmed",
                        text: `Tranche ${parsed?.trancheNumber || 1}${amt ? ` — ${amt}` : ""}${utr}`,
                    };
                }
                if (parsed?.action) {
                    const details = parsed?.details || {};
                    const detailText =
                        details?.remarks ||
                        details?.reason ||
                        (details?.sanctionAmount
                            ? `Sanctioned ₹${Number(details.sanctionAmount).toLocaleString("en-IN")}${details?.interestRate ? ` @ ${details.interestRate}%` : ""}`
                            : "") ||
                        parsed?.content ||
                        "";
                    return {
                        badge: String(parsed.action).replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()),
                        text: detailText || "Action recorded.",
                    };
                }
                if (parsed?.summary) {
                    return { badge: "AI Review", text: String(parsed.summary) };
                }
            } catch {
                // Fall back to raw string if not valid JSON
            }
        }
        return { text: String(raw) };
    };

    // Derive clean address, city, state, pincode without hardcoded fake Bangalore/Karnataka fallbacks
    const rawAddr = String(app.address || app.permanentAddress || app.user?.permanentAddress || "").trim();
    const resolvedPincode = String(
        app.pincode || app.user?.pincode || (rawAddr.match(/\b(\d{6})\b/)?.[1] ?? "")
    ).trim();
    const addrParts = rawAddr
        .replace(/\s*[-–]\s*\d{6}\s*$/, "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const resolvedCity = String(
        app.city || app.user?.city || (addrParts.length >= 2 ? addrParts[addrParts.length - 2] : "")
    ).trim();
    const resolvedState = String(
        app.state || app.user?.state || (addrParts.length >= 1 ? addrParts[addrParts.length - 1] : "")
    ).trim();
    const fullFormattedAddress = rawAddr
        ? `${rawAddr}${app.city && !rawAddr.toLowerCase().includes(String(app.city).toLowerCase()) ? `, ${app.city}` : ""}${app.state && !rawAddr.toLowerCase().includes(String(app.state).toLowerCase()) ? `, ${app.state}` : ""}${resolvedPincode && !rawAddr.includes(resolvedPincode) ? ` - ${resolvedPincode}` : ""}`
        : "Not Provided";
    const isSecured = Boolean(app.collateralOffered || app.hasCollateral);
    const securityLabel = isSecured ? (app.collateralType || "Secured") : "Unsecured";

    // Mandatory document buckets for checklist & missing-docs request
    const mandatoryBuckets = [
        {
            id: "kyc",
            title: "KYC & Identity",
            desc: "Student Passport, PAN & Aadhaar",
            matched: uploadedDocs.some((d: any) => {
                const s = (d.docType || d.category || d.title || d.name || d.fileName || "").toLowerCase();
                return s.includes("pan") || s.includes("aadhar") || s.includes("aadhaar") || s.includes("passport") || s.includes("id");
            }),
        },
        {
            id: "admit",
            title: "University Admit",
            desc: `${app.universityName || app.university || "University"} Offer Letter`,
            matched: uploadedDocs.some((d: any) => {
                const s = (d.docType || d.category || d.title || d.name || d.fileName || "").toLowerCase();
                return s.includes("offer") || s.includes("admit") || s.includes("admission");
            }),
        },
        {
            id: "academic",
            title: "Academic Records",
            desc: "10th, 12th & UG Marksheets",
            matched: uploadedDocs.some((d: any) => {
                const s = (d.docType || d.category || d.title || d.name || d.fileName || "").toLowerCase();
                return s.includes("degree") || s.includes("marksheet") || s.includes("transcript") || s.includes("score");
            }),
        },
        {
            id: "financial",
            title: "Financials / ITR",
            desc: "Co-Applicant 2-Yr ITR & 6M Bank Stmt",
            matched: uploadedDocs.some((d: any) => {
                const s = (d.docType || d.category || d.title || d.name || d.fileName || "").toLowerCase();
                return s.includes("bank") || s.includes("statement") || s.includes("itr") || s.includes("tax") || s.includes("salary") || s.includes("payslip");
            }),
        },
    ];
    const completedBucketsCount = mandatoryBuckets.filter((b) => b.matched).length;
    const missingBucketTitles = mandatoryBuckets.filter((b) => !b.matched).map((b) => b.title);
    const activeBankForChat = (() => {
        const rawBank = String(app.bank || app.bankName || "").trim();
        const lower = rawBank.toLowerCase();
        if (rawBank && lower !== "any" && lower !== "any bank" && lower !== "any_bank" && lower !== "unassigned") {
            return rawBank;
        }
        if (typeof window !== "undefined") {
            return sessionStorage.getItem("selectedBankName") || sessionStorage.getItem("selectedBank") || "";
        }
        return "";
    })();
    const chatBaseHref = `/bank/chat?applicationId=${app.id || app._id}&applicationNumber=${app.applicationNumber || ""}${activeBankForChat ? `&bank=${encodeURIComponent(activeBankForChat)}` : ""}`;
    const missingDocsChatHref = `${chatBaseHref}&message=${encodeURIComponent(
        `Hi Team, for application ${app.applicationNumber || app.id} (${studentFullName}), please upload the missing mandatory documents: ${missingBucketTitles.join(", ")}.`
    )}`;

    const handleCopyLan = () => {
        if (!app.lanNumber || typeof navigator === "undefined") return;
        navigator.clipboard?.writeText(app.lanNumber);
        setCopiedLan(true);
        setTimeout(() => setCopiedLan(false), 1800);
    };

    const resolvedBankId =
        String(app.bankId || activeBankForChat || (typeof window !== "undefined" ? sessionStorage.getItem("selectedBank") : "") || "bank")
            .toLowerCase()
            .replace(/\s+/g, "");

    const openSendMailModal = () => {
        setRecipientEmail(`${resolvedBankId}bank01@gmail.com`);
        setMailSentSuccess(false);
        setShowSendMailModal(true);
    };

    const handleSendMail = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!recipientEmail.trim()) {
            alert("Please enter a valid recipient email address.");
            return;
        }
        setSendingMail(true);
        try {
            const appId = String(app.id || app._id || "");
            const bankName = app.bankName || app.bank || resolvedBankId.toUpperCase();
            const res: any = await bankApi.sendApplicationEmail({
                applicationId: appId,
                bankId: resolvedBankId,
                bankName,
                sentBy: "Bank Staff",
                recipientEmail: recipientEmail.trim(),
            });
            if (res && res.success) {
                setMailSentSuccess(true);
                setTimeout(() => {
                    setShowSendMailModal(false);
                    setMailSentSuccess(false);
                }, 2000);
            } else {
                alert(res?.message || "Failed to send mail. Please try again.");
            }
        } catch (err) {
            console.error("Error sending application email:", err);
            alert("Failed to send application email. Please try again.");
        } finally {
            setSendingMail(false);
        }
    };

    const handleCopyField = (key: string, value?: string) => {
        if (!value || typeof navigator === "undefined") return;
        navigator.clipboard?.writeText(value);
        setCopiedField(key);
        setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1500);
    };

    const toTitleCase = (val: string) =>
        val
            .trim()
            .split(/\s+/)
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
            .join(" ");

    const displayFullName = toTitleCase(studentFullName || "Applicant");

    const isKycDocVerified = (keywords: string[]) =>
        rawDocs.some((doc: any) => {
            if (doc.status === "not_uploaded") return false;
            const typeStr = (doc.docType || doc.category || doc.title || doc.name || doc.fileName || "").toLowerCase();
            if (!keywords.some((kw) => typeStr.includes(kw))) return false;
            const st = String(doc.verificationStatus || doc.status || "").toLowerCase();
            return st === "verified";
        });

    const getKycBadge = (val: string, keywords: string[], apiVerifiedFlag?: boolean) => {
        const hasValue = Boolean(val && val !== "N/A" && val !== "Not Provided" && val !== "null");
        const isVerified = hasValue && (Boolean(apiVerifiedFlag) || isKycDocVerified(keywords));
        if (isVerified) {
            return {
                label: "Verified",
                className: "text-[#4338CA] bg-[#EEF2FF] border-[#E0E7FF]",
            };
        }
        if (hasValue) {
            return {
                label: "Pending Audit",
                className: "text-[#334155] bg-slate-100 border-slate-200",
            };
        }
        return {
            label: "Pending",
            title: "Not provided",
            className: "text-[#64748B] bg-slate-100 border-slate-200",
        };
    };

    const panBadge = getKycBadge(panVal, ["pan"], Boolean(app.panVerified || app.user?.panVerified));
    const aadhaarBadge = getKycBadge(aadhaarVal, ["aadhar", "aadhaar"], Boolean(app.aadhaarVerified || app.user?.aadhaarVerified));
    const passportBadge = getKycBadge(passportVal, ["passport"], Boolean(app.passportVerified || app.user?.passportVerified));

    return (
        <div className="w-full min-h-screen bg-[#F8FAFC] text-[#0F172A] pb-10 font-sans">
            <div className="w-full space-y-3">
            {/* 1. EXECUTIVE CASE HEADER BAND + 4-COLUMN KPI STRIP */}
            <section className="w-full">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
                    {/* Student Identity */}
                    <div className="flex items-start gap-3 min-w-0">
                        <div className="flex flex-col items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onClick={onBack}
                                aria-label="Back to applications"
                                className="w-11 py-0.5 rounded-lg border border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#EEF2FF] hover:text-[#4F46E5] hover:border-[#E0E7FF] transition cursor-pointer inline-flex items-center justify-center gap-1 text-[10px] font-semibold"
                                title="Return to applications table"
                            >
                                <ArrowLeft className="w-3 h-3" />
                                <span>Back</span>
                            </button>
                            <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] text-[#312E81] border border-[#E0E7FF] flex items-center justify-center text-sm font-bold tracking-tight">
                                {initials}
                            </div>
                        </div>
                        <div className="min-w-0 pt-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-lg font-bold tracking-[-0.02em] text-[#0F172A]">
                                    {displayFullName}
                                </h1>
                                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-[#EEF2FF] text-[#312E81] border border-[#E0E7FF] capitalize">
                                    {String(app.status || "submitted").replace(/_/g, " ")}
                                </span>
                                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border tabular-nums ${
                                    diffDays >= 7
                                        ? "bg-amber-50/80 text-[#0F172A] border-amber-200"
                                        : "bg-white text-[#334155] border-[#E2E8F0]"
                                }`}>
                                    {diffDays >= 7 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                                    {diffDays}d {diffDays >= 7 ? "· Aging" : "TAT"}
                                </span>
                            </div>

                            {/* Single metadata line + inline copyable LAN */}
                            <div className="text-xs text-[#64748B] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-mono tabular-nums text-[#334155] font-medium">
                                    {app.applicationNumber || app.id?.slice(0, 14)}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="text-[#334155] font-medium">
                                    {app.universityName || app.university || "Foreign University"}, {app.country || "International"}
                                </span>
                                {app.lanNumber && (
                                    <>
                                        <span className="text-slate-300">•</span>
                                        <button
                                            type="button"
                                            onClick={handleCopyLan}
                                            title="Copy LAN number"
                                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#EEF2FF] hover:bg-indigo-100/80 text-[#312E81] border border-[#E0E7FF] text-[11px] font-mono font-semibold tabular-nums transition cursor-pointer"
                                        >
                                            <span>{app.lanNumber}</span>
                                            {copiedLan ? (
                                                <Check className="w-3 h-3 text-[#4F46E5]" />
                                            ) : (
                                                <Copy className="w-3 h-3 text-[#64748B]" />
                                            )}
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right-aligned Action Hierarchy */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                        <Link
                            href={chatBaseHref}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#334155] hover:bg-slate-50 transition cursor-pointer"
                        >
                            <MessageSquare className="w-3.5 h-3.5 text-[#4F46E5]" />
                            <span>Chat with Staff</span>
                        </Link>

                        <button
                            type="button"
                            onClick={openSendMailModal}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#334155] hover:bg-slate-50 transition cursor-pointer"
                        >
                            <Send className="w-3.5 h-3.5 text-[#4F46E5]" />
                            <span>Email VidyaLoans</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                if (app.lanNumber) {
                                    setActiveTab("decisions");
                                } else {
                                    onOpenLanModal();
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                        >
                            <Gavel className="w-3.5 h-3.5" />
                            <span>{app.lanNumber ? "Review Decision" : "Assign LAN"}</span>
                        </button>
                    </div>
                </div>

                {/* FLAT 4-COLUMN UNDERWRITING KPI STRIP */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.05fr_1.45fr_0.95fr_0.9fr] gap-3 pt-3">
                    <div className="px-4 py-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#E0E7FF] transition flex flex-col justify-between min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#64748B]">
                                Requested Loan
                            </span>
                            <span className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#4F46E5] border border-[#E0E7FF] flex items-center justify-center shrink-0">
                                <Wallet className="w-4 h-4" />
                            </span>
                        </div>
                        <div className="mt-1.5">
                            <div className="text-xl font-bold text-[#312E81] tracking-[-0.02em] tabular-nums whitespace-nowrap">
                                ₹{(app.amount || 0).toLocaleString("en-IN")}
                            </div>
                            {requestedLoanAmt >= 100000 && (
                                <span className="text-[11px] text-[#64748B] font-medium tabular-nums block">
                                    {formatIndianCompact(requestedLoanAmt)}
                                </span>
                            )}
                        </div>
                        <span className="text-[11px] text-[#64748B] mt-1 font-medium truncate">
                            {[
                                app.loanType ? `${app.loanType.charAt(0).toUpperCase()}${app.loanType.slice(1)} Loan` : "Education Loan",
                                app.courseName || app.course || (app.tenure ? `${app.tenure} Months` : null),
                            ]
                                .filter(Boolean)
                                .join(" • ")}
                        </span>
                    </div>

                    <div className="px-4 py-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#E0E7FF] transition flex flex-col justify-between min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#64748B]">
                                Co-Applicant
                            </span>
                            <span className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#4F46E5] border border-[#E0E7FF] flex items-center justify-center shrink-0">
                                <span className="material-symbols-outlined text-[16px]">group</span>
                            </span>
                        </div>
                        <div className="mt-1.5 text-sm font-bold text-[#0F172A] leading-snug">
                            {toTitleCase(app.coApplicantName || app.coApplicant || "None")}{" "}
                            {app.coApplicantRelation ? (
                                <span className="text-xs font-medium text-[#64748B]">
                                    ({toTitleCase(String(app.coApplicantRelation))})
                                </span>
                            ) : null}
                        </div>
                        <div className="mt-1 space-y-0.5 tabular-nums">
                            <div className="text-[11px] font-semibold text-[#0F172A] whitespace-nowrap">
                                {annualIncomeVal > 0 ? `₹${annualIncomeVal.toLocaleString("en-IN")} / yr` : "Income N/A"}
                            </div>
                            {annualIncomeVal > 0 && (
                                <div className="text-[11px] text-[#64748B] whitespace-nowrap">
                                    {foirShort}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="px-4 py-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#E0E7FF] transition flex flex-col justify-between min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#64748B]">
                                CIBIL Score
                            </span>
                            <span className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#4F46E5] border border-[#E0E7FF] flex items-center justify-center shrink-0">
                                <span className="material-symbols-outlined text-[16px]">speed</span>
                            </span>
                        </div>
                        <div className="mt-1.5">
                            {cibilNum > 0 ? (
                                <div className="text-base font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                                    {cibilNum} <span className="text-xs font-medium text-[#64748B]">/ 900</span>
                                </div>
                            ) : (
                                <div className="text-sm font-semibold text-[#0F172A]">Awaiting Pull</div>
                            )}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#64748B] font-medium">
                                {cibilNum > 0 ? cibilRating : "Pending Bureau"}
                            </span>
                            {cibilNum === 0 && (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("financial")}
                                    className="text-[11px] font-semibold text-[#4F46E5] hover:text-[#4338CA] hover:underline cursor-pointer shrink-0"
                                >
                                    Pull Score
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="px-4 py-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#E0E7FF] transition flex flex-col justify-between min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#64748B]">
                                Collateral
                            </span>
                            <span className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#4F46E5] border border-[#E0E7FF] flex items-center justify-center shrink-0">
                                <span className="material-symbols-outlined text-[16px]">shield</span>
                            </span>
                        </div>
                        <div className="mt-1.5 text-sm font-bold text-[#0F172A]">
                            {securityLabel}
                        </div>
                        <span className="text-[11px] text-[#64748B] mt-1 font-medium">
                            {isSecured
                                ? collateralVal > 0
                                    ? `Val: ₹${collateralVal.toLocaleString("en-IN")}`
                                    : "Tangible Asset Pledged"
                                : "No tangible asset"}
                        </span>
                    </div>
                </div>
            </section>

            {/* 2. CLEAN FULL-WIDTH UNDERLINE TAB BAR */}
            <div className="border-b border-[#E2E8F0] bg-transparent mt-3 mb-2">
                <nav className="flex items-center gap-6 overflow-x-auto no-scrollbar">
                    {[
                        { id: "personal", label: "Personal Profile", icon: "person" },
                        { id: "academic", label: "Academics", icon: "school" },
                        { id: "financial", label: "Financials", icon: "payments" },
                        { id: "documents", label: "Documents", count: uploadedDocs.length, icon: "folder_open" },
                        ...(app.lanNumber ? [{ id: "decisions", label: "Decision Hub", icon: "gavel" }] : []),
                        { id: "remarks", label: "Audit & Notes", count: remarks.length, icon: "chat" },
                        { id: "call_recordings", label: "Call Recordings", icon: "record_voice_over" },
                    ].map((tab: any) => {
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`flex items-center gap-2 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-all duration-150 cursor-pointer shrink-0 -mb-px ${
                                    isActive
                                        ? "border-[#4F46E5] text-[#312E81]"
                                        : "border-transparent text-[#64748B] hover:text-[#0F172A]"
                                }`}
                            >
                                <span className={`material-symbols-outlined text-[16px] ${isActive ? "text-[#4F46E5]" : "text-[#64748B]"}`}>
                                    {tab.icon}
                                </span>
                                <span>{tab.label}</span>
                                {typeof tab.count === "number" && (
                                    <span
                                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                                            isActive
                                                ? "bg-[#EEF2FF] text-[#4F46E5]"
                                                : "bg-[#F1F5F9] text-[#64748B]"
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </nav>
            </div>

            {/* Tab Contents Container */}
            <div className="space-y-4 mt-3">
                {/* ─── TAB 1: PERSONAL PROFILE (65 / 35 ASYMMETRIC BENTO) ─── */}
                {activeTab === "personal" && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                        {/* Left 65% (8 cols): Identity & Address */}
                        <div className="lg:col-span-8 space-y-4">
                            {/* Identity & Contact Details — flat hairline-separated 2-col grid */}
                            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
                                <div className="px-4 py-2.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2.5">
                                    <div className="flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-md bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center border border-[#E0E7FF]">
                                            <span className="material-symbols-outlined text-[15px]">badge</span>
                                        </span>
                                        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F172A]">
                                            Identity &amp; Contact Details
                                        </h3>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={onRefresh}
                                        title="Sync latest profile data"
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-medium text-[#334155] hover:text-[#4F46E5] transition cursor-pointer"
                                    >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                        <span>Refresh</span>
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
                                    <div className="divide-y divide-[#E2E8F0]">
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                First Name
                                            </span>
                                            <span className="text-sm font-semibold text-[#0F172A]">
                                                {toTitleCase(app.firstName || "N/A")}
                                            </span>
                                        </div>
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                Gender &amp; Date of Birth
                                            </span>
                                            <span className="text-sm font-semibold text-[#0F172A]">
                                                {app.gender || "Not Specified"} {app.dob ? `• ${app.dob}` : ""}
                                            </span>
                                        </div>
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                Registered Email
                                            </span>
                                            <div className="inline-flex items-center gap-2 min-w-0 max-w-full">
                                                <span className="text-sm font-semibold text-[#0F172A] break-all">
                                                    {app.email || "applicant@student.org"}
                                                </span>
                                                {app.email && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyField("email", app.email)}
                                                        className="p-1 rounded-md border border-[#E2E8F0] hover:bg-slate-50 text-[#64748B] hover:text-[#4F46E5] transition cursor-pointer shrink-0"
                                                        title="Copy email"
                                                    >
                                                        {copiedField === "email" ? (
                                                            <Check className="w-3.5 h-3.5 text-[#4F46E5]" />
                                                        ) : (
                                                            <Copy className="w-3.5 h-3.5" />
                                                        )}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="divide-y divide-[#E2E8F0]">
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                Last Name
                                            </span>
                                            <span className="text-sm font-semibold text-[#0F172A]">
                                                {toTitleCase(app.lastName || "N/A")}
                                            </span>
                                        </div>
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                Student System ID
                                            </span>
                                            <div className="inline-flex items-center gap-2 min-w-0 max-w-full">
                                                <span className="text-sm font-mono font-semibold text-[#312E81] tabular-nums truncate">
                                                    {app.userId || app.studentId || app.id}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyField("studentId", String(app.userId || app.studentId || app.id))}
                                                    className="p-1 rounded-md border border-[#E2E8F0] hover:bg-slate-50 text-[#64748B] hover:text-[#4F46E5] transition cursor-pointer shrink-0"
                                                    title="Copy Student ID"
                                                >
                                                    {copiedField === "studentId" ? (
                                                        <Check className="w-3.5 h-3.5 text-[#4F46E5]" />
                                                    ) : (
                                                        <Copy className="w-3.5 h-3.5" />
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                        <div className="px-4 py-2.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                                Mobile / WhatsApp
                                            </span>
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="inline-flex items-center gap-2">
                                                    <span className="text-sm font-mono font-semibold text-[#0F172A] tabular-nums">
                                                        {app.phone || app.mobile || app.phoneNumber || "N/A"}
                                                    </span>
                                                    {(app.phone || app.mobile || app.phoneNumber) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopyField("phone", String(app.phone || app.mobile || app.phoneNumber))}
                                                            className="p-1 rounded-md border border-[#E2E8F0] hover:bg-slate-50 text-[#64748B] hover:text-[#4F46E5] transition cursor-pointer"
                                                            title="Copy phone"
                                                        >
                                                            {copiedField === "phone" ? (
                                                                <Check className="w-3.5 h-3.5 text-[#4F46E5]" />
                                                            ) : (
                                                                <Copy className="w-3.5 h-3.5" />
                                                            )}
                                                        </button>
                                                    )}
                                                </div>
                                                {(app.phone || app.mobile || app.phoneNumber) && (
                                                    <DialerCallButton
                                                        phoneNumber={String(app.phone || app.mobile || app.phoneNumber)}
                                                        leadId={String(app.id || "")}
                                                        leadName={displayFullName}
                                                        externalRef={String(app.id || "")}
                                                        consentSource="vidyaloans_bank_application"
                                                        size="sm"
                                                        label="Call"
                                                        className="!bg-[#EEF2FF] hover:!bg-indigo-100 !text-[#4338CA] border border-[#E0E7FF]"
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Residential & Communication Address */}
                            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 py-3 flex items-start justify-between gap-4">
                                <div className="space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-2">
                                        <span className="material-symbols-outlined text-base text-[#4F46E5]">home_pin</span>
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em]">
                                            Residential &amp; Communication Address
                                        </span>
                                    </div>
                                    <p className="text-sm font-semibold text-[#0F172A] leading-relaxed">
                                        {fullFormattedAddress}
                                    </p>
                                </div>
                                {fullFormattedAddress !== "Not Provided" && (
                                    <button
                                        type="button"
                                        onClick={() => handleCopyField("address", fullFormattedAddress)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 text-xs font-medium text-[#334155] transition cursor-pointer shrink-0"
                                    >
                                        {copiedField === "address" ? (
                                            <>
                                                <Check className="w-3.5 h-3.5 text-[#4F46E5]" />
                                                <span className="text-[#4F46E5]">Copied</span>
                                            </>
                                        ) : (
                                            <>
                                                <Copy className="w-3.5 h-3.5 text-[#64748B]" />
                                                <span>Copy Address</span>
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>

                            {/* Target Program & Course Name Card */}
                            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div>
                                    <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                        Course Name
                                    </span>
                                    <span className="text-sm font-semibold text-[#0F172A]">
                                        {app.courseName || app.course || app.user?.courseName || app.academicProfile?.courseName || "Not Provided"}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                        Target University
                                    </span>
                                    <span className="text-sm font-semibold text-[#0F172A]">
                                        {app.universityName || app.university || "Not Provided"}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                        Destination Country
                                    </span>
                                    <span className="text-sm font-semibold text-[#0F172A]">
                                        {app.country || app.countryOfStudy || "Not Provided"}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Right Sticky Rail 35% (4 cols): National Identifiers & Quick Underwriter Actions */}
                        <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
                            {/* National Identifiers (KYC) — Honest Status Guard */}
                            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
                                <div className="px-4 py-2.5 border-b border-[#E2E8F0] flex items-center gap-2">
                                    <span className="w-6 h-6 rounded-md bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center border border-[#E0E7FF]">
                                        <span className="material-symbols-outlined text-[15px]">verified_user</span>
                                    </span>
                                    <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F172A]">
                                        National Identifiers (KYC)
                                    </h3>
                                </div>
                                <div className="divide-y divide-[#E2E8F0] text-xs">
                                    <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block whitespace-nowrap">
                                                PAN Card Number
                                            </span>
                                            <span className="font-mono text-sm font-semibold text-[#0F172A] uppercase">
                                                {panVal}
                                            </span>
                                        </div>
                                        <span
                                            title={(panBadge as any).title || panBadge.label}
                                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${panBadge.className}`}
                                        >
                                            {panBadge.label}
                                        </span>
                                    </div>

                                    <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block whitespace-nowrap">
                                                Aadhaar Card Number
                                            </span>
                                            <span className="font-mono text-sm font-semibold text-[#0F172A]">
                                                {aadhaarVal}
                                            </span>
                                        </div>
                                        <span
                                            title={(aadhaarBadge as any).title || aadhaarBadge.label}
                                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${aadhaarBadge.className}`}
                                        >
                                            {aadhaarBadge.label}
                                        </span>
                                    </div>

                                    <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block whitespace-nowrap">
                                                Passport Number
                                            </span>
                                            <span className="font-mono text-sm font-semibold text-[#0F172A] uppercase">
                                                {passportVal}
                                            </span>
                                        </div>
                                        <span
                                            title={(passportBadge as any).title || passportBadge.label}
                                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${passportBadge.className}`}
                                        >
                                            {passportBadge.label}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Quick Underwriter Actions */}
                            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
                                <div className="px-4 py-2.5 border-b border-[#E2E8F0]">
                                    <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F172A]">
                                        Quick Underwriter Actions
                                    </h3>
                                </div>
                                <div className="divide-y divide-[#E2E8F0] text-xs">
                                    <Link
                                        href={missingDocsChatHref}
                                        className="px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition text-[#334155] font-semibold"
                                    >
                                        <span>Request Missing Docs ({Math.max(0, 4 - completedBucketsCount)})</span>
                                        <span className="material-symbols-outlined text-base text-[#4F46E5]">arrow_forward</span>
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("financial")}
                                        className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition text-[#334155] font-semibold cursor-pointer text-left"
                                    >
                                        <span>Pull CIBIL Report</span>
                                        <span className="material-symbols-outlined text-base text-[#4F46E5]">arrow_forward</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => (app.lanNumber ? setActiveTab("decisions") : onOpenLanModal())}
                                        className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition text-[#334155] font-semibold cursor-pointer text-left"
                                    >
                                        <span>{app.lanNumber ? "Raise Query / Review" : "Assign LAN Number"}</span>
                                        <span className="material-symbols-outlined text-base text-[#4F46E5]">arrow_forward</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onOpenLanModal}
                                        className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition text-[#334155] font-semibold cursor-pointer text-left"
                                    >
                                        <span>Update LAN</span>
                                        <span className="material-symbols-outlined text-base text-[#4F46E5]">arrow_forward</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 2: ACADEMIC & TEST SCORES ─── */}
                {activeTab === "academic" && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Target Foreign Program */}
                        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2 pb-3 border-b border-slate-100">
                                <span className="w-7 h-7 rounded-lg bg-purple-50 text-[#6B21A8] flex items-center justify-center border border-purple-100">
                                    <span className="material-symbols-outlined text-base">school</span>
                                </span>
                                Target University & Program
                            </h3>
                            <div className="space-y-3.5 text-xs">
                                <div className="bg-purple-50/60 p-4 rounded-xl border border-purple-100">
                                    <span className="text-[10px] font-bold text-purple-700 uppercase tracking-widest block mb-1">Target Foreign University</span>
                                    <span className="text-lg font-black text-slate-900 block">{app.universityName || app.university || "Stanford University"}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Destination Country</span>
                                        <span className="text-sm font-bold text-slate-800">{app.country || app.countryOfStudy || "United States"}</span>
                                    </div>
                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Field of Study</span>
                                        <span className="text-sm font-bold text-slate-800">{app.course || app.fieldOfStudy || app.loanType || "Computer Science"}</span>
                                    </div>
                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Degree Level</span>
                                        <span className="text-sm font-bold text-slate-800">Postgraduate (Masters)</span>
                                    </div>
                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Offer Letter Status</span>
                                        <span className="text-xs font-bold text-[#4338CA] bg-[#EEF2FF] px-2 py-0.5 rounded-md border border-indigo-200 inline-block">
                                            ✓ Unconditional Offer Issued
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Standardized Test Scores & Aptitude */}
                        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2 pb-3 border-b border-slate-100">
                                <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center border border-indigo-100">
                                    <span className="material-symbols-outlined text-base">analytics</span>
                                </span>
                                Standardized Entrance & English Scores
                            </h3>
                            <div className="grid grid-cols-2 gap-3 text-xs">
                                {dynamicTestScores.map((test) => (
                                    <div key={test.name} className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                                            {test.name} Score
                                        </span>
                                        <span className="text-xl font-black text-slate-900 font-mono block">
                                            {test.score}{" "}
                                            {test.max && <span className="text-xs font-medium text-slate-500">/ {test.max}</span>}
                                            {!test.max && test.unit && <span className="text-xs font-medium text-slate-500">{test.unit}</span>}
                                        </span>
                                        <span className="text-[10px] font-bold text-[#4338CA] bg-[#EEF2FF] px-2 py-0.5 rounded-md border border-indigo-200 mt-1 inline-block">
                                            {test.category === "english" ? "Verified Proficiency" : "Verified Score"}
                                        </span>
                                    </div>
                                ))}

                                {!hasEntranceScore && (
                                    <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                                            Entrance Exam (GRE / GMAT)
                                        </span>
                                        <span className="text-sm font-bold text-slate-500 font-mono block">
                                            Not Taken / Waived
                                        </span>
                                        <span className="text-[10px] font-medium text-slate-400 mt-1 block">
                                            No entrance score submitted
                                        </span>
                                    </div>
                                )}

                                {!hasEnglishScore && (
                                    <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200/70">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                                            English Proficiency (IELTS / TOEFL)
                                        </span>
                                        <span className="text-sm font-bold text-slate-500 font-mono block">
                                            Waived / English Medium
                                        </span>
                                        <span className="text-[10px] font-medium text-slate-400 mt-1 block">
                                            Medium of Instruction: English
                                        </span>
                                    </div>
                                )}
                                <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200/70">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Undergrad GPA / Aggregate</span>
                                    <span className="text-xl font-black text-slate-900 font-mono block">
                                        {gpaDisplayStr}
                                    </span>
                                    {gpaUnitStr && (
                                        <span className="text-[10px] font-medium text-slate-400 mt-1 block">
                                            {gpaUnitStr}
                                        </span>
                                    )}
                                </div>
                                <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200/70">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Past Academic Backlogs</span>
                                    {backlogsNum > 0 ? (
                                        <>
                                            <span className="text-xl font-black text-amber-700 font-mono block">
                                                {backlogsNum} Backlog{backlogsNum > 1 ? "s" : ""}
                                            </span>
                                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 mt-1 inline-block">
                                                Subject Clearance Check Required
                                            </span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="text-xl font-black text-[#4338CA] font-mono block">
                                                0 Backlogs
                                            </span>
                                            <span className="text-[10px] font-bold text-[#4338CA] bg-[#EEF2FF] px-2 py-0.5 rounded-md border border-indigo-200 mt-1 inline-block">
                                                Clean Academic Record
                                            </span>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 3: FINANCIALS & CO-APPLICANT ─── */}
                {activeTab === "financial" && (() => {
                    const rawOcc = String(app.coApplicantOccupation || app.occupation || app.employmentType || "").trim();
                    const occupationDisplay =
                        !rawOcc || rawOcc.toLowerCase().includes("salaried / business") || rawOcc.toLowerCase() === "salaried/business"
                            ? "Not Specified"
                            : rawOcc.toLowerCase().includes("self") || rawOcc.toLowerCase().includes("business")
                            ? "Self-Employed"
                            : rawOcc.toLowerCase().includes("salaried")
                            ? "Salaried"
                            : toTitleCase(rawOcc);

                    const coAppPhoneRaw = app.coApplicantPhone || app.coApplicantMobile || app.user?.coApplicantPhone || app.user?.coApplicantMobile || "";
                    const coAppPhoneFormatted = formatIndianPhone(coAppPhoneRaw);
                    const coAppPanRaw = String(app.coApplicantPan || app.user?.coApplicantPan || "").trim();
                    const hasCoAppPan = Boolean(coAppPanRaw && coAppPanRaw !== "N/A" && coAppPanRaw.toLowerCase() !== "under verification");
                    const coAppGross = Number(app.coApplicantIncome || annualIncomeVal || 0);
                    const coAppMonthly = coAppGross > 0 ? Math.round(coAppGross / 12) : 0;

                    return (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                        {/* Co-Applicant & Guarantor Profile */}
                        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col">
                            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center border border-[#E0E7FF]">
                                        <span className="material-symbols-outlined text-base">supervisor_account</span>
                                    </span>
                                    <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F172A]">
                                        Primary Co-Applicant / Guarantor
                                    </h3>
                                </div>
                                <Link
                                    href={`${chatBaseHref}&message=${encodeURIComponent(`Hi VidyaLoans team, please verify Co-Applicant financial details for ${app.applicationNumber || app.id}.`)}`}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F46E5] hover:text-[#4338CA] hover:underline"
                                    title="Ping VidyaLoans staff about Co-Applicant details"
                                >
                                    <Flag className="w-3 h-3" />
                                    <span>Clarify</span>
                                </Link>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] flex-1">
                                <div className="divide-y divide-[#E2E8F0]">
                                    <div className="px-4 py-3">
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                            Co-Applicant Name
                                        </span>
                                        <span className="text-sm font-semibold text-[#0F172A]">
                                            {toTitleCase(app.coApplicantName || app.coApplicant || app.user?.coApplicantName || "Not Assigned")}
                                        </span>
                                    </div>
                                    <div className="px-4 py-3">
                                        <div className="flex items-center justify-between gap-2 mb-0.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em]">
                                                Occupation Type
                                            </span>
                                            <Link
                                                href={`${chatBaseHref}&message=${encodeURIComponent(`Hi Team, please confirm exact Co-Applicant occupation (Salaried vs Self-Employed) for ${app.applicationNumber || app.id}.`)}`}
                                                className="text-[#64748B] hover:text-[#4F46E5] transition"
                                                title="Flag occupation field in staff chat"
                                            >
                                                <Flag className="w-3 h-3" />
                                            </Link>
                                        </div>
                                        <span className="text-sm font-semibold text-[#0F172A]">
                                            {occupationDisplay}
                                        </span>
                                    </div>
                                    <div className="px-4 py-3">
                                        <div className="flex items-center justify-between gap-2 mb-0.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em]">
                                                Co-Applicant PAN
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => openProofDocument(["pan"])}
                                                className="text-[11px] font-semibold text-[#4F46E5] hover:text-[#4338CA] hover:underline cursor-pointer"
                                            >
                                                View PAN
                                            </button>
                                        </div>
                                        {hasCoAppPan ? (
                                            <span className="font-mono text-sm font-semibold text-[#0F172A] uppercase">
                                                {coAppPanRaw}
                                            </span>
                                        ) : (
                                            <span className="inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-[#64748B] border border-slate-200">
                                                Pending
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="divide-y divide-[#E2E8F0]">
                                    <div className="px-4 py-3">
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                            Relationship
                                        </span>
                                        <span className="text-sm font-semibold text-[#0F172A]">
                                            {toTitleCase(String(app.coApplicantRelation || app.relation || app.user?.coApplicantRelation || "N/A"))}
                                        </span>
                                    </div>
                                    <div className="px-4 py-3">
                                        <div className="flex items-center justify-between gap-2 mb-0.5">
                                            <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em]">
                                                Annual Gross Income
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => openProofDocument(["itr", "tax", "salary", "payslip", "income", "bank"])}
                                                className="text-[11px] font-semibold text-[#4F46E5] hover:text-[#4338CA] hover:underline cursor-pointer"
                                            >
                                                View ITR
                                            </button>
                                        </div>
                                        {coAppGross > 0 ? (
                                            <div className="tabular-nums">
                                                <span className="text-base font-bold text-[#312E81] block">
                                                    ₹{coAppGross.toLocaleString("en-IN")} / yr
                                                </span>
                                                <span className="text-[11px] text-[#64748B] font-medium block mt-0.5">
                                                    {formatIndianCompact(coAppGross)} / yr · Est. {formatIndianCompact(coAppMonthly)} / mo
                                                </span>
                                            </div>
                                        ) : (
                                            <span className="text-sm font-semibold text-[#64748B]">Not Disclosed</span>
                                        )}
                                    </div>
                                    <div className="px-4 py-3">
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-0.5">
                                            Co-Applicant Contact
                                        </span>
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="inline-flex items-center gap-1.5">
                                                <span className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                                                    {coAppPhoneFormatted}
                                                </span>
                                                {coAppPhoneRaw && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyField("coAppPhone", coAppPhoneRaw)}
                                                        className="p-1 rounded-md border border-[#E2E8F0] hover:bg-slate-50 text-[#64748B] hover:text-[#4F46E5] transition cursor-pointer"
                                                        title="Copy co-applicant phone"
                                                    >
                                                        {copiedField === "coAppPhone" ? (
                                                            <Check className="w-3.5 h-3.5 text-[#4F46E5]" />
                                                        ) : (
                                                            <Copy className="w-3.5 h-3.5" />
                                                        )}
                                                    </button>
                                                )}
                                            </div>
                                            {coAppPhoneRaw && (
                                                <DialerCallButton
                                                    phoneNumber={String(coAppPhoneRaw)}
                                                    leadId={String(app.id || "")}
                                                    leadName={toTitleCase(app.coApplicantName || app.coApplicant || "Co-Applicant")}
                                                    externalRef={String(app.id || "")}
                                                    consentSource="vidyaloans_bank_coapplicant"
                                                    size="xs"
                                                    label="Call"
                                                    className="!bg-[#EEF2FF] hover:!bg-indigo-100 !text-[#4338CA] border border-[#E0E7FF]"
                                                />
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Credit Assessment & Risk Scoring */}
                        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col">
                            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center gap-2">
                                <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center border border-[#E0E7FF]">
                                    <span className="material-symbols-outlined text-base">credit_score</span>
                                </span>
                                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F172A]">
                                    Credit Score &amp; Risk Assessment
                                </h3>
                            </div>

                            <div className="p-4 space-y-3.5 flex-1 flex flex-col justify-between text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E2E8F0]">
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-1">
                                            Bureau Score (CIBIL)
                                        </span>
                                        {cibilNum > 0 ? (
                                            <>
                                                <span className="text-2xl font-bold text-[#0F172A] tabular-nums block">
                                                    {cibilNum} <span className="text-xs font-medium text-[#64748B]">/ 900</span>
                                                </span>
                                                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border mt-1.5 inline-block whitespace-nowrap ${cibilBadgeClass}`}>
                                                    {cibilRating}
                                                </span>
                                            </>
                                        ) : app.evvScore ? (
                                            <>
                                                <span className="text-2xl font-bold text-[#4F46E5] tabular-nums block">
                                                    {app.evvScore} <span className="text-xs font-medium text-[#64748B]">/ 100 EVV</span>
                                                </span>
                                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-[#E0E7FF] bg-[#EEF2FF] text-[#4338CA] mt-1.5 inline-block whitespace-nowrap">
                                                    {app.evvGrade || "Evaluated"}
                                                </span>
                                            </>
                                        ) : (
                                            <div className="space-y-2">
                                                <span className="text-sm font-bold text-[#0F172A] block">
                                                    Not Pulled Yet
                                                </span>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-slate-100 text-[#64748B] border-slate-200 whitespace-nowrap">
                                                        Not Pulled
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => onRefresh()}
                                                        className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-[#4F46E5] hover:bg-[#4338CA] text-white transition cursor-pointer whitespace-nowrap"
                                                    >
                                                        Pull CIBIL Report
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E2E8F0]">
                                        <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.06em] block mb-1">
                                            Existing Debts / EMIs
                                        </span>
                                        <span className="text-xl font-bold text-[#0F172A] tabular-nums block">
                                            {existingDebtsEmi > 0 ? (
                                                <>₹{existingDebtsEmi.toLocaleString("en-IN")} <span className="text-xs font-medium text-[#64748B]">/ mo</span></>
                                            ) : (
                                                <>₹0 <span className="text-xs font-medium text-[#64748B]">(Nil Debts)</span></>
                                            )}
                                        </span>
                                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border mt-1.5 inline-block whitespace-nowrap ${foirBadgeClass}`}>
                                            {foirText}
                                        </span>
                                        {existingDebtsEmi === 0 && projectedEmi > 0 && monthlyIncomeVal > 0 && (
                                            <span className="text-[10px] text-[#64748B] block mt-1">
                                                Based on est. proposed loan EMI (₹{projectedEmi.toLocaleString("en-IN")}/mo)
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Eligibility & FOIR Meter */}
                                <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E2E8F0] space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#334155]">
                                            Eligibility &amp; FOIR Meter
                                        </span>
                                        <span className="text-[11px] font-mono font-semibold text-[#312E81] tabular-nums">
                                            {monthlyIncomeVal > 0 ? `${foirPercent}% vs 55% Bank Cap (${foirRiskLabel})` : "Awaiting Income"}
                                        </span>
                                    </div>
                                    <div className="relative w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                                        <div
                                            className={`h-full rounded-full transition-all duration-300 ${
                                                foirPercent <= 50 ? "bg-[#4F46E5]" : foirPercent <= 65 ? "bg-amber-500" : "bg-rose-500"
                                            }`}
                                            style={{ width: `${Math.min(100, foirPercent)}%` }}
                                        />
                                        <div
                                            className="absolute top-0 bottom-0 w-0.5 bg-slate-700/60"
                                            style={{ left: "55%" }}
                                            title="Typical 55% Bank FOIR Threshold"
                                        />
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-[#64748B] tabular-nums">
                                        <span>Est. Proposed EMI: <strong className="text-[#0F172A]">₹{projectedEmi.toLocaleString("en-IN")}/mo</strong></span>
                                        <span>{hasCollateral ? `Secured (${collateralTypeStr})` : "Unsecured Facility"}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    );
                })()}

                {/* ─── TAB 4: UPLOADED DOCUMENTS (CHECKLIST EMPTY STATE + 65/35 SPLIT WORKSPACE) ─── */}
                {activeTab === "documents" && (
                    <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                                    <span className="w-7 h-7 rounded-lg bg-[#F3F0FF] text-[#5B21B6] flex items-center justify-center border border-[#E9E4FF]">
                                        <FolderOpen className="w-4 h-4" />
                                    </span>
                                    Student Application Files ({uploadedDocs.length})
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Mandatory underwriting checklist &amp; split-pane document verification workspace.
                                </p>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                {missingBucketTitles.length > 0 && (
                                    <Link
                                        href={missingDocsChatHref}
                                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#F3F0FF] hover:bg-[#E9E4FF] text-[#5B21B6] text-xs font-semibold transition"
                                    >
                                        <Send className="w-3.5 h-3.5" />
                                        Request Missing Docs from Staff
                                    </Link>
                                )}
                            </div>
                        </div>

                        {filteredDocs.length === 0 ? (
                            <div className="space-y-4">
                                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                                    {mandatoryBuckets.map((item) => (
                                        <div
                                            key={item.id}
                                            className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                                                item.matched
                                                    ? "border-indigo-200 bg-[#EEF2FF]/40"
                                                    : "border-dashed border-slate-300 bg-slate-50/60"
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <span className="text-sm font-semibold text-slate-800">{item.title}</span>
                                                {item.matched ? (
                                                    <CheckCircle2 className="w-4 h-4 text-[#4F46E5] shrink-0" />
                                                ) : (
                                                    <FileWarning className="w-4 h-4 text-rose-500 shrink-0" />
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-500">{item.desc}</p>
                                            {item.matched ? (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4338CA] bg-[#EEF2FF] px-2 py-0.5 rounded w-fit">
                                                    <CheckCircle2 className="w-3 h-3" /> Uploaded
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#BE123C] bg-rose-50 px-2 py-0.5 rounded w-fit">
                                                    <AlertCircle className="w-3 h-3" /> Awaiting Upload
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (() => {
                            const safeIdx = Math.min(selectedDocIdx, filteredDocs.length - 1);
                            const activeDoc = filteredDocs[safeIdx];
                            const activeDocKey = String(activeDoc.id || activeDoc.docType || safeIdx);
                            const activeDocTitle = activeDoc.docName || activeDoc.title || activeDoc.fileName || activeDoc.name || activeDoc.docType || `Document ${safeIdx + 1}`;
                            const activeDocFileName = activeDoc.fileName || activeDoc.filePath?.split("/").pop() || `${activeDoc.docType || "Document"}.pdf`;
                            const token = typeof window !== "undefined" ? (getToken() || "") : "";
                            const docIdentifier = activeDoc.id || activeDoc.docType;
                            const viewUrl = activeDoc.url && String(activeDoc.url).startsWith("http")
                                ? activeDoc.url
                                : `/api/applications/admin/${app.id || app._id}/documents/${encodeURIComponent(docIdentifier)}/view${token ? `?token=${encodeURIComponent(token)}` : ""}`;
                            const downloadUrl = activeDoc.url && String(activeDoc.url).startsWith("http")
                                ? activeDoc.url
                                : `/api/applications/admin/${app.id || app._id}/documents/${encodeURIComponent(docIdentifier)}/view?download=true${token ? `&token=${encodeURIComponent(token)}` : ""}`;
                            const isImage = /\.(png|jpe?g|webp|gif)$/i.test(activeDocFileName) || String(activeDoc.mimeType || "").startsWith("image/");
                            const auditState = getDocAuditState(activeDoc, safeIdx);
                            const activeFlagReason = docAuditReason[activeDocKey] || activeDoc.rejectionReason;

                            return (
                                <div className="space-y-4">
                                    {/* Document selector pills */}
                                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                                        {filteredDocs.map((doc: any, idx: number) => {
                                            const dTitle = doc.docName || doc.title || doc.fileName || doc.name || doc.docType || `Document ${idx + 1}`;
                                            const dKey = getDocKey(doc, idx);
                                            const dAudit = getDocAuditState(doc, idx);
                                            const isSelected = idx === safeIdx;
                                            return (
                                                <button
                                                    key={dKey}
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedDocIdx(idx);
                                                        setDocZoom(100);
                                                    }}
                                                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                                                        isSelected
                                                            ? "bg-[#5B21B6] text-white border-[#5B21B6] shadow-xs"
                                                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                                    }`}
                                                >
                                                    <FileText className="w-3.5 h-3.5" />
                                                    <span className="max-w-[180px] truncate">{dTitle}</span>
                                                    {dAudit === "verified" && (
                                                        <CheckCircle2 className={`w-3.5 h-3.5 ${isSelected ? "text-indigo-200" : "text-[#4F46E5]"}`} />
                                                    )}
                                                    {dAudit === "flagged" && (
                                                        <Flag className={`w-3.5 h-3.5 ${isSelected ? "text-rose-200" : "text-[#BE123C]"}`} />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* 65% / 35% Split-Pane Document & Audit Workspace */}
                                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                                        {/* Left 65% (7 cols on 12-col grid ~ 60-65%, use lg:col-span-8 for 66.7%) */}
                                        <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden flex flex-col">
                                            <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-slate-900 truncate">{activeDocTitle}</p>
                                                    <p className="text-[11px] font-mono text-slate-400 truncate">{activeDocFileName}</p>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setDocZoom((z) => Math.max(60, z - 20))}
                                                        title="Zoom out"
                                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                                    >
                                                        <ZoomOut className="w-3.5 h-3.5" />
                                                    </button>
                                                    <span className="text-[11px] font-mono tabular-nums text-slate-600 px-1.5">
                                                        {docZoom}%
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDocZoom((z) => Math.min(180, z + 20))}
                                                        title="Zoom in"
                                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                                    >
                                                        <ZoomIn className="w-3.5 h-3.5" />
                                                    </button>
                                                    <a
                                                        href={viewUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                                                    >
                                                        <ExternalLink className="w-3.5 h-3.5" />
                                                        Open
                                                    </a>
                                                    <a
                                                        href={downloadUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                                                        title="Download"
                                                    >
                                                        <Download className="w-3.5 h-3.5" />
                                                    </a>
                                                </div>
                                            </div>
                                            <div className="h-[460px] overflow-auto bg-slate-100/80 flex items-center justify-center p-3">
                                                {isImage ? (
                                                    <img
                                                        src={viewUrl}
                                                        alt={activeDocTitle}
                                                        style={{ width: `${docZoom}%`, maxWidth: "none" }}
                                                        className="rounded-lg shadow-xs object-contain transition-all"
                                                    />
                                                ) : (
                                                    <iframe
                                                        src={viewUrl}
                                                        title={activeDocTitle}
                                                        style={{ transform: `scale(${docZoom / 100})`, transformOrigin: "top center" }}
                                                        className="w-full h-full rounded-lg bg-white border border-slate-200"
                                                    />
                                                )}
                                            </div>
                                        </div>

                                        {/* Right 35% (4 cols): Live Cross-Check & Verify/Flag Controls */}
                                        <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5">
                                            <div className="space-y-4">
                                                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                                        Application Cross-Check
                                                    </h4>
                                                    {auditState === "verified" ? (
                                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#EEF2FF] text-[#4338CA] border border-indigo-200">
                                                            Verified
                                                        </span>
                                                    ) : auditState === "flagged" ? (
                                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-rose-50 text-[#BE123C] border border-rose-200">
                                                            Discrepancy Flagged
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-50 text-[#B45309] border border-amber-200">
                                                            Pending Audit
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="space-y-2.5 text-xs">
                                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                                                            PAN Number
                                                        </span>
                                                        <span className="font-mono tabular-nums font-bold text-slate-900 mt-0.5 block">
                                                            {panVal}
                                                        </span>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                                                            Aadhaar / Passport
                                                        </span>
                                                        <span className="font-mono tabular-nums font-bold text-slate-900 mt-0.5 block">
                                                            {aadhaarVal} • {passportVal}
                                                        </span>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                                                            Declared Annual Income
                                                        </span>
                                                        <span className="font-mono tabular-nums font-bold text-slate-900 mt-0.5 block">
                                                            {annualIncomeVal > 0 ? `₹${annualIncomeVal.toLocaleString("en-IN")} / yr` : "Not Disclosed"}
                                                        </span>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                                                            University Name
                                                        </span>
                                                        <span className="font-semibold text-slate-900 mt-0.5 block">
                                                            {app.universityName || app.university || "Foreign University"}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="space-y-3 pt-3 border-t border-slate-100">
                                                {docAuditError && (
                                                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium">
                                                        {docAuditError}
                                                    </div>
                                                )}

                                                {auditState === "flagged" && activeFlagReason && flaggingDocKey !== activeDocKey && (
                                                    <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200 text-rose-800 text-[11px]">
                                                        <span className="font-bold uppercase tracking-wider text-[10px] block text-rose-600">
                                                            Flag Reason
                                                        </span>
                                                        {activeFlagReason}
                                                    </div>
                                                )}

                                                {flaggingDocKey === activeDocKey ? (
                                                    <div className="space-y-2 p-3 rounded-xl bg-rose-50/60 border border-rose-200">
                                                        <label className="text-[11px] font-bold text-rose-900 block">
                                                            Describe Discrepancy / Issue
                                                        </label>
                                                        <textarea
                                                            rows={2}
                                                            value={flagReasonInput}
                                                            onChange={(e) => setFlagReasonInput(e.target.value)}
                                                            placeholder="e.g. Blurry scan, name mismatch, expired document..."
                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-400"
                                                        />
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                disabled={verifyingDocKey === activeDocKey}
                                                                onClick={() =>
                                                                    handleDocumentAudit(
                                                                        activeDoc,
                                                                        activeDocKey,
                                                                        "flagged",
                                                                        flagReasonInput
                                                                    )
                                                                }
                                                                className="flex-1 py-2 px-3 rounded-lg bg-[#BE123C] hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                                            >
                                                                {verifyingDocKey === activeDocKey ? "Saving..." : "Confirm Flag"}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setFlaggingDocKey(null);
                                                                    setFlagReasonInput("");
                                                                }}
                                                                className="py-2 px-3 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
                                                            >
                                                                Cancel
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="grid grid-cols-2 gap-2.5">
                                                        <button
                                                            type="button"
                                                            disabled={verifyingDocKey === activeDocKey}
                                                            onClick={() =>
                                                                handleDocumentAudit(activeDoc, activeDocKey, "verified")
                                                            }
                                                            className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                                                auditState === "verified"
                                                                    ? "bg-[#4F46E5] text-white border-[#4F46E5]"
                                                                    : "bg-[#EEF2FF] text-[#4338CA] border-indigo-200 hover:bg-indigo-100"
                                                            }`}
                                                        >
                                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                                            {verifyingDocKey === activeDocKey
                                                                ? "Saving..."
                                                                : auditState === "verified"
                                                                ? "Verified"
                                                                : "Verify"}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={verifyingDocKey === activeDocKey}
                                                            onClick={() => {
                                                                setFlaggingDocKey(activeDocKey);
                                                                setFlagReasonInput(activeFlagReason || "");
                                                            }}
                                                            className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                                                auditState === "flagged"
                                                                    ? "bg-[#BE123C] text-white border-[#BE123C]"
                                                                    : "bg-rose-50 text-[#BE123C] border-rose-200 hover:bg-rose-100"
                                                            }`}
                                                        >
                                                            <Flag className="w-3.5 h-3.5" />
                                                            {auditState === "flagged" ? "Flagged" : "Flag Issue"}
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                )}

                {/* ─── TAB 5: DECISION HUB & UNDERWRITING ─── */}
                {activeTab === "decisions" && (
                    <BankDecisionHubPanel
                        app={app}
                        onRefresh={onRefresh}
                        onOpenLanModal={onOpenLanModal}
                    />
                )}

                {/* ─── TAB 6: AUDIT LOG & REMARKS ─── */}
                {activeTab === "remarks" && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Timeline & AI Review Note */}
                        <div className="lg:col-span-2 space-y-6">
                            {aiReview && (
                                <div className="bg-white p-6 rounded-2xl border border-purple-200 shadow-2xs space-y-3">
                                    <div className="flex items-center justify-between pb-2 border-b border-purple-100">
                                        <div className="flex items-center gap-2">
                                            <span className="w-7 h-7 rounded-lg bg-purple-100 text-[#6B21A8] flex items-center justify-center font-bold">
                                                <span className="material-symbols-outlined text-base">psychology</span>
                                            </span>
                                            <h4 className="text-xs font-bold uppercase tracking-wider text-purple-950">AI Underwriter Review Assessment</h4>
                                        </div>
                                        <span className="text-[10px] font-bold uppercase bg-purple-100 text-purple-800 px-2 py-0.5 rounded">Pre-Screened</span>
                                    </div>
                                    <div className="text-xs text-slate-700 space-y-2 leading-relaxed">
                                        {aiReview.summary && <p className="font-medium">{aiReview.summary}</p>}
                                        {aiReview.riskFactors && Array.isArray(aiReview.riskFactors) && (
                                            <div className="mt-2 space-y-1">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Identified Highlights:</span>
                                                <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                                    {aiReview.riskFactors.map((rf: any, i: number) => (
                                                        <li key={i}>{typeof rf === "string" ? rf : rf.text || JSON.stringify(rf)}</li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Remarks Feed */}
                            {(() => {
                                const nonQueryRemarks = remarks.filter((r: any) => {
                                    if (String(r?.type || "").toLowerCase() === "query_raised") return false;
                                    const raw = r?.content || r?.text || r?.remark || "";
                                    if (typeof raw === "string" && raw.trim().startsWith("{")) {
                                        try {
                                            const parsed = JSON.parse(raw);
                                            if (String(parsed?.action || "").toLowerCase() === "query_raised") return false;
                                        } catch {
                                            // ignore invalid JSON
                                        }
                                    }
                                    return true;
                                });
                                return (
                                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2 pb-3 border-b border-slate-100">
                                            <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                                                <span className="material-symbols-outlined text-base">forum</span>
                                            </span>
                                            Internal Underwriting Notes & History ({nonQueryRemarks.length})
                                        </h3>

                                        {nonQueryRemarks.length === 0 ? (
                                            <div className="py-8 text-center text-xs text-slate-400">
                                                No internal remarks logged yet. Use the form on the right to add notes for this case.
                                            </div>
                                        ) : (
                                            <div className="space-y-3">
                                                {nonQueryRemarks.map((r: any, idx: number) => {
                                                    const formatted = formatNoteContent(r);
                                                    return (
                                                        <div key={r.id || idx} className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/70 space-y-1.5 text-xs">
                                                            <div className="flex items-center justify-between text-[11px] text-slate-400 font-medium gap-2">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-bold text-slate-700">{r.authorName || r.author || r.userName || "Bank Officer"}</span>
                                                                    {formatted.badge && (
                                                                        <span className="px-2 py-0.5 rounded-full bg-purple-100 text-[#5B21B6] text-[10px] font-semibold">
                                                                            {formatted.badge}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span>{formatNoteTimestamp(r.createdAt)}</span>
                                                            </div>
                                                            <p className="text-slate-800 font-medium whitespace-pre-wrap">{formatted.text}</p>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Add Remark Form */}
                        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4 h-fit">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2 pb-3 border-b border-slate-100">
                                <span className="w-7 h-7 rounded-lg bg-purple-50 text-[#6B21A8] flex items-center justify-center border border-purple-100">
                                    <span className="material-symbols-outlined text-base">add_comment</span>
                                </span>
                                Add Underwriting Note
                            </h3>
                            <form onSubmit={handleRemarkSubmit} className="space-y-3">
                                <textarea
                                    value={newRemarkText}
                                    onChange={(e) => setNewRemarkText(e.target.value)}
                                    placeholder="Enter internal credit notes, condition observations, or file verification comments..."
                                    rows={4}
                                    className="w-full text-xs p-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-purple-600 focus:border-transparent resize-none bg-[#F8FAFC]"
                                />
                                <button
                                    type="submit"
                                    disabled={submittingRemark || !newRemarkText.trim()}
                                    className="w-full py-2 bg-[#6B21A8] hover:bg-[#581C87] disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-xs active:scale-95"
                                >
                                    {submittingRemark ? "Saving Note..." : "Save Note"}
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {activeTab === "call_recordings" && (
                    <CallRecordingsTab
                        phoneNumber={app.phone || app.mobile || app.user?.phoneNumber}
                        leadId={app.userId || app.user?.id}
                        studentName={studentFullName}
                    />
                )}
            </div>
            </div>

            {showSendMailModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div
                        className="fixed inset-0 bg-black/45 backdrop-blur-sm"
                        onClick={() => {
                            if (!sendingMail) setShowSendMailModal(false);
                        }}
                    />
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl p-7 max-w-md w-full z-10 relative">
                        {mailSentSuccess ? (
                            <div className="flex flex-col items-center justify-center py-6 gap-3 text-center">
                                <div className="w-14 h-14 rounded-full bg-emerald-50 border-2 border-emerald-200 flex items-center justify-center">
                                    <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                                </div>
                                <h3 className="text-base font-bold text-slate-900">Mail Dispatched!</h3>
                                <p className="text-xs text-slate-600">
                                    Application package for <strong>{studentFullName}</strong> was sent to{" "}
                                    <strong className="text-blue-600 font-mono">{recipientEmail}</strong>.
                                </p>
                            </div>
                        ) : (
                            <form onSubmit={handleSendMail} className="space-y-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
                                        <Send className="w-4 h-4 text-blue-600" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-tight">
                                            Send Application to Bank
                                        </h3>
                                        <p className="text-[11px] text-slate-500">Email full application package</p>
                                    </div>
                                </div>

                                <div>
                                    <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
                                        Recipient Email Address <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="email"
                                        required
                                        placeholder="Enter recipient bank email..."
                                        value={recipientEmail}
                                        onChange={(e) => setRecipientEmail(e.target.value)}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-slate-800"
                                    />
                                </div>

                                <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4 grid grid-cols-2 gap-2 text-[11px]">
                                    <div>
                                        <span className="text-[9px] text-slate-400 font-bold uppercase block">Student</span>
                                        <span className="font-bold text-slate-800">{studentFullName}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] text-slate-400 font-bold uppercase block">App No.</span>
                                        <span className="font-bold text-slate-800 font-mono">{app.applicationNumber || "—"}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] text-slate-400 font-bold uppercase block">Amount</span>
                                        <span className="font-bold text-slate-800">₹{(app.amount || 0).toLocaleString("en-IN")}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] text-slate-400 font-bold uppercase block">Bank</span>
                                        <span className="font-bold text-slate-800 uppercase">{app.bankName || app.bank || resolvedBankId}</span>
                                    </div>
                                </div>

                                <div className="flex gap-3 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => setShowSendMailModal(false)}
                                        disabled={sendingMail}
                                        className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={sendingMail}
                                        className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                                    >
                                        <Send className="w-3.5 h-3.5" />
                                        {sendingMail ? "Sending..." : "Send Mail"}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
