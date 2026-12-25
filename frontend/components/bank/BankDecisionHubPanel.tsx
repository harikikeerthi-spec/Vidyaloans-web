"use client";

import { useState, useEffect } from "react";
import { bankApi } from "@/lib/api";
import { StatusBadge } from "@/components/bank/SharedUI";

interface ConditionItem {
    id: string;
    text: string;
    type: "mandatory" | "advisory";
    deadline: string;
}

interface BankDecisionHubPanelProps {
    app: any;
    onRefresh: () => void;
    onOpenLanModal?: () => void;
}

export default function BankDecisionHubPanel({
    app,
    onRefresh,
    onOpenLanModal,
}: BankDecisionHubPanelProps) {
    const appId = app?.id || app?._id;
    const [hubTab, setHubTab] = useState<
        "sanction" | "conditional" | "counter_offer" | "reject" | "queries" | "quality_hold" | "letter"
    >("sanction");

    const normalizedStatus = String(app?.status || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
    const isSanctionedState = ["sanctioned", "approved", "disbursed", "disbursement_confirmed"].includes(normalizedStatus);
    const effectiveSanctionedAmount = Number(
        app?.sanctionAmount || app?.sanctionedAmount || app?.approvedAmount || (isSanctionedState ? app?.amount : 0) || 0
    );
    const effectiveInterestRate = Number(
        app?.sanctionedInterestRate || app?.roiEffective || app?.interestRate || 9.55
    );
    const effectiveProcessingFee = Number(app?.processingFee ?? 15000);

    // Sanction & ROI
    const [sanctionAmount, setSanctionAmount] = useState<string>(
        String(effectiveSanctionedAmount || app?.amount || "")
    );
    const [roiType, setRoiType] = useState<"floating" | "fixed">(
        app?.roiType === "fixed" ? "fixed" : "floating"
    );
    const [interestRate, setInterestRate] = useState<string>(
        String(effectiveInterestRate)
    );
    const [hasSubsidy, setHasSubsidy] = useState<boolean>(false);
    const [subsidyPercentage, setSubsidyPercentage] = useState<string>("1.50");
    const [feeAmount, setFeeAmount] = useState<string>(String(effectiveProcessingFee));
    const [feeMode, setFeeMode] = useState<"deducted" | "upfront" | "waived">("deducted");

    // Conditional Sanction (dynamically hydrated from app.conditional_sanctions)
    const defaultDeadline = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

    const parseExistingConditions = (sourceApp: any): ConditionItem[] => {
        const records = Array.isArray(sourceApp?.conditional_sanctions) ? sourceApp.conditional_sanctions : [];
        if (records.length === 0) return [];
        const latest = records[0];
        const rawList = Array.isArray(latest?.conditionsList) ? latest.conditionsList : [];
        const fallbackDeadline = latest?.deadline ? String(latest.deadline).slice(0, 10) : defaultDeadline;
        return rawList
            .map((item: any, idx: number): ConditionItem | null => {
                if (typeof item === "string") {
                    return item.trim()
                        ? { id: `cond-${latest.id || idx}-${idx}`, text: item.trim(), type: "mandatory", deadline: fallbackDeadline }
                        : null;
                }
                if (item && typeof item === "object" && (item.text || item.condition || item.title)) {
                    return {
                        id: item.id || `cond-${latest.id || idx}-${idx}`,
                        text: String(item.text || item.condition || item.title),
                        type: item.type === "advisory" ? "advisory" : "mandatory",
                        deadline: item.deadline ? String(item.deadline).slice(0, 10) : fallbackDeadline,
                    };
                }
                return null;
            })
            .filter(Boolean) as ConditionItem[];
    };

    const [conditions, setConditions] = useState<ConditionItem[]>(() => parseExistingConditions(app));
    const [newCondText, setNewCondText] = useState("");
    const [newCondType, setNewCondType] = useState<"mandatory" | "advisory">("mandatory");
    const [newCondDeadline, setNewCondDeadline] = useState(defaultDeadline);

    // Counter-Offer
    const [counterAmount, setCounterAmount] = useState<string>(
        String(app?.amount ? Math.round(Number(app.amount) * 0.85) : "")
    );
    const [counterRate, setCounterRate] = useState<string>("9.25");
    const [counterTenure, setCounterTenure] = useState<string>("120");

    // Reject
    const [rejectionReason, setRejectionReason] = useState<string>("");

    // Queries
    const [queries, setQueries] = useState<any[]>(Array.isArray(app?.queries) ? app.queries : []);
    const [newQueryText, setNewQueryText] = useState("");
    const [queryLoading, setQueryLoading] = useState(false);

    // Quality & Hold
    const [qCompleteness, setQCompleteness] = useState(4);
    const [qKyc, setQKyc] = useState(5);
    const [qIncome, setQIncome] = useState(4);
    const [qCollateral, setQCollateral] = useState(4);
    const [qComments, setQComments] = useState("");
    const [holdReason, setHoldReason] = useState("");
    const [consentAccepted, setConsentAccepted] = useState(false);

    const [submitting, setSubmitting] = useState(false);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
        null
    );

    useEffect(() => {
        setSanctionAmount(String(effectiveSanctionedAmount || app?.amount || ""));
        setInterestRate(String(effectiveInterestRate));
        setFeeAmount(String(effectiveProcessingFee));
        setRoiType(app?.roiType === "fixed" ? "fixed" : "floating");
        setQueries(Array.isArray(app?.queries) ? app.queries : []);
        setConditions(parseExistingConditions(app));
    }, [app?.id, app?.status, app?.sanctionAmount, app?.sanctionedAmount, app?.approvedAmount, app?.amount, app?.sanctionedInterestRate, app?.roiEffective, app?.interestRate, app?.processingFee, app?.roiType, app?.queries, app?.conditional_sanctions]);

    const showMsg = (type: "success" | "error", text: string) => {
        setFeedback({ type, text });
        setTimeout(() => setFeedback(null), 4000);
    };

    const handleSubmitSanction = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!appId) return;
        const amt = parseFloat(sanctionAmount);
        const rate = parseFloat(interestRate);
        if (!amt || amt <= 0) return showMsg("error", "Enter a valid sanction amount.");
        if (!rate || rate <= 0) return showMsg("error", "Enter a valid interest rate.");

        setSubmitting(true);
        try {
            const effectiveRate = hasSubsidy
                ? Math.max(0, rate - (parseFloat(subsidyPercentage) || 0))
                : rate;
            const feePayload = {
                amount: feeMode === "waived" ? 0 : parseFloat(feeAmount) || 0,
                paymentMode: feeMode,
                waived: feeMode === "waived",
            };

            await Promise.all([
                bankApi.setRoi(appId, {
                    roiType,
                    roiBase: rate,
                    roiEffective: effectiveRate,
                }).catch(() => null),
                bankApi
                    .setProcessingFee(appId, feePayload)
                    .catch(() => bankApi.updateProcessingFee(appId, feePayload).catch(() => null)),
            ]);

            const res: any = await bankApi.submitDecision({
                applicationId: appId,
                decisionType: "sanction",
                details: {
                    sanctionAmount: amt,
                    interestRate: effectiveRate,
                    roiType,
                    processingFee: feePayload.amount,
                },
            });
            if (res && res.success === false) {
                showMsg("error", res.message || "Failed to record sanction.");
            } else {
                showMsg("success", "Loan sanctioned and ROI/fee details saved.");
                onRefresh();
            }
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to submit sanction.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleConditionalSanction = async () => {
        if (!appId || conditions.length === 0) {
            return showMsg("error", "Add at least one condition before issuing.");
        }
        setSubmitting(true);
        try {
            const res: any = await bankApi.conditionalSanction({
                applicationId: appId,
                conditions,
                deadline: newCondDeadline,
            });
            if (res && res.success === false) {
                showMsg("error", res.message || "Failed to issue conditional sanction.");
            } else {
                showMsg("success", "Conditional sanction issued.");
                onRefresh();
            }
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to issue conditional sanction.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleCounterOffer = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!appId) return;
        const amt = parseFloat(counterAmount);
        const rate = parseFloat(counterRate);
        const tenure = parseInt(counterTenure, 10) || 120;
        if (!amt || amt <= 0) return showMsg("error", "Enter a valid counter-offer amount.");

        setSubmitting(true);
        try {
            const res: any = await bankApi.counterOffer({
                applicationId: appId,
                offeredAmount: amt,
                offeredRate: rate,
                tenureMonths: tenure,
            });
            if (res && res.success === false) {
                showMsg("error", res.message || "Failed to send counter-offer.");
            } else {
                showMsg("success", "Counter-offer sent successfully.");
                onRefresh();
            }
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to send counter-offer.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleReject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!appId || !rejectionReason.trim()) {
            return showMsg("error", "Please enter a rejection reason.");
        }
        setSubmitting(true);
        try {
            const res: any = await bankApi.submitDecision({
                applicationId: appId,
                decisionType: "reject",
                details: { reason: rejectionReason.trim() },
            });
            if (res && res.success === false) {
                showMsg("error", res.message || "Failed to reject application.");
            } else {
                showMsg("success", "Application marked as rejected.");
                setRejectionReason("");
                onRefresh();
            }
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to reject application.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleRaiseQuery = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!appId || !newQueryText.trim()) return;
        setQueryLoading(true);
        try {
            const res: any = await bankApi.raiseQuery({
                applicationId: appId,
                content: newQueryText.trim(),
            });
            if (res && res.success === false) {
                showMsg("error", res.message || "Failed to raise query.");
            } else {
                setNewQueryText("");
                showMsg("success", "Clarification query raised.");
                onRefresh();
            }
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to raise query.");
        } finally {
            setQueryLoading(false);
        }
    };

    const handleResolveQuery = async (queryId: string) => {
        setQueryLoading(true);
        try {
            await bankApi.resolveQuery(queryId);
            showMsg("success", "Query marked as resolved.");
            onRefresh();
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to resolve query.");
        } finally {
            setQueryLoading(false);
        }
    };

    const handleSaveQualityScore = async () => {
        if (!appId) return;
        setSubmitting(true);
        try {
            const avg = Number(((qCompleteness + qKyc + qIncome + qCollateral) / 4).toFixed(1));
            await bankApi.fileQualityScore({
                applicationId: appId,
                rating: avg,
                feedback: JSON.stringify({
                    completeness: qCompleteness,
                    kyc: qKyc,
                    income: qIncome,
                    collateral: qCollateral,
                    comments: qComments,
                }),
            });
            showMsg("success", `Quality score (${avg}/5) saved.`);
            onRefresh();
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to save quality score.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleToggleHold = async () => {
        if (!appId) return;
        const isCurrentlyHold = (app?.status || "").toLowerCase() === "on_hold";
        setSubmitting(true);
        try {
            const nextStatus = isCurrentlyHold ? "under_bank_review" : "on_hold";
            const note = isCurrentlyHold
                ? "[Bank System]: Application resumed from hold."
                : `[Bank System - Hold]: ${holdReason.trim() || "Placed on temporary hold"}`;
            const mergedRemarks = app?.remarks ? `${app.remarks}\n${note}` : note;
            await bankApi.updateApplication(appId, { status: nextStatus, remarks: mergedRemarks });
            showMsg("success", isCurrentlyHold ? "Application resumed." : "Application placed on hold.");
            setHoldReason("");
            onRefresh();
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to update hold status.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleVerifyConsent = async () => {
        if (!appId) return;
        setSubmitting(true);
        try {
            await bankApi.recordConsent(appId, { consentType: "officer_override" });
            setConsentAccepted(true);
            showMsg("success", "Data consent verified.");
        } catch (err: any) {
            showMsg("error", err?.message || "Failed to verify data consent.");
        } finally {
            setSubmitting(false);
        }
    };

    const isHold = (app?.status || "").toLowerCase() === "on_hold";

    return (
        <div className="space-y-5">
            {feedback && (
                <div
                    className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                        feedback.type === "success"
                            ? "bg-indigo-50 border-indigo-200 text-indigo-800"
                            : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                >
                    <span>{feedback.text}</span>
                    <button type="button" onClick={() => setFeedback(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">
                        ✕
                    </button>
                </div>
            )}

            {/* Top Summary Strip: LAN + Current Verdict */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex items-center justify-between gap-4">
                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Loan Account Number (LAN)
                        </p>
                        <p className="mt-1 font-mono text-sm font-bold text-indigo-800">
                            {app?.lanNumber || "Pending Assignment"}
                        </p>
                    </div>
                    {onOpenLanModal && (
                        <button
                            type="button"
                            onClick={onOpenLanModal}
                            className="px-3.5 py-2 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B21B6] border border-purple-200 text-xs font-semibold transition cursor-pointer"
                        >
                            {app?.lanNumber ? "Update LAN" : "Assign LAN"}
                        </button>
                    )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex items-center justify-between gap-4">
                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Current Credit Verdict
                        </p>
                        <div className="mt-1.5">
                            <StatusBadge status={app?.status} />
                        </div>
                    </div>
                    <div className="text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Sanctioned Amount
                        </p>
                        <p className={`mt-1 text-sm font-bold font-mono tabular-nums ${isSanctionedState ? "text-[#4338CA]" : "text-slate-900"}`}>
                            {effectiveSanctionedAmount > 0 ? `₹${effectiveSanctionedAmount.toLocaleString("en-IN")}` : "Not Sanctioned"}
                        </p>
                    </div>
                </div>
            </div>

            {/* Decision Hub Inner Workspace */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                <div className="border-b border-slate-100 px-5 pt-3 flex items-center gap-5 overflow-x-auto no-scrollbar bg-slate-50/50">
                    {[
                        { id: "sanction", label: "Sanction & ROI" },
                        { id: "conditional", label: "Conditional Sanction" },
                        { id: "counter_offer", label: "Counter-Offer" },
                        { id: "reject", label: "Reject" },
                        { id: "queries", label: `Queries (${queries.length})` },
                        { id: "quality_hold", label: "Quality & Hold" },
                        { id: "letter", label: isSanctionedState ? "Sanction Letter" : "Sanction Letter (Locked)" },
                    ].map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setHubTab(t.id as any)}
                            className={`py-3 text-xs font-semibold border-b-2 whitespace-nowrap transition cursor-pointer ${
                                hubTab === t.id
                                    ? "border-[#5B21B6] text-[#5B21B6]"
                                    : "border-transparent text-slate-500 hover:text-slate-800"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                <div className="p-6">
                    {/* 1. SANCTION & ROI */}
                    {hubTab === "sanction" && (
                        <form onSubmit={handleSubmitSanction} className="space-y-5">
                            {isSanctionedState && (
                                <div className="rounded-xl border border-indigo-200 bg-[#EEF2FF]/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2 h-2 rounded-full bg-[#4F46E5]" />
                                            <span className="text-xs font-bold uppercase tracking-wider text-[#4338CA]">
                                                {normalizedStatus === "disbursed" || normalizedStatus === "disbursement_confirmed"
                                                    ? "Loan Disbursed"
                                                    : "Loan Sanctioned"}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-600">
                                            Approved for{" "}
                                            <strong className="font-mono tabular-nums text-slate-900">
                                                ₹{effectiveSanctionedAmount.toLocaleString("en-IN")}
                                            </strong>{" "}
                                            at{" "}
                                            <strong className="font-mono tabular-nums text-slate-900">
                                                {effectiveInterestRate}% p.a.
                                            </strong>{" "}
                                            ({roiType === "fixed" ? "Fixed" : "Floating"}) • Processing Fee:{" "}
                                            <strong className="font-mono tabular-nums text-slate-900">
                                                ₹{effectiveProcessingFee.toLocaleString("en-IN")}
                                            </strong>
                                        </p>
                                    </div>
                                    <span className="px-3 py-1 rounded-full text-[11px] font-bold uppercase bg-white text-[#4338CA] border border-indigo-200 shrink-0">
                                        Terms Active
                                    </span>
                                </div>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Sanction Amount (₹)
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        value={sanctionAmount}
                                        onChange={(e) => setSanctionAmount(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold text-slate-900 focus:outline-none focus:border-[#5B21B6]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        ROI Type
                                    </label>
                                    <select
                                        value={roiType}
                                        onChange={(e) => setRoiType(e.target.value as any)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:outline-none focus:border-[#5B21B6]"
                                    >
                                        <option value="floating">Floating (MCLR / EBLR)</option>
                                        <option value="fixed">Fixed Rate</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Interest Rate (% p.a.)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        required
                                        value={interestRate}
                                        onChange={(e) => setInterestRate(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold text-slate-900 focus:outline-none focus:border-[#5B21B6]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Processing Fee (₹)
                                    </label>
                                    <input
                                        type="number"
                                        disabled={feeMode === "waived"}
                                        value={feeMode === "waived" ? "0" : feeAmount}
                                        onChange={(e) => setFeeAmount(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold text-slate-900 disabled:opacity-50 focus:outline-none focus:border-[#5B21B6]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Fee Collection Mode
                                    </label>
                                    <select
                                        value={feeMode}
                                        onChange={(e) => setFeeMode(e.target.value as any)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:outline-none focus:border-[#5B21B6]"
                                    >
                                        <option value="deducted">Deducted from Disbursement</option>
                                        <option value="upfront">Paid Upfront</option>
                                        <option value="waived">Fee Waived</option>
                                    </select>
                                </div>
                                <div className="flex flex-col justify-end">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer mb-2">
                                        <input
                                            type="checkbox"
                                            checked={hasSubsidy}
                                            onChange={(e) => setHasSubsidy(e.target.checked)}
                                            className="rounded text-[#5B21B6]"
                                        />
                                        Apply Interest Subsidy (CSIS)
                                    </label>
                                    {hasSubsidy && (
                                        <input
                                            type="number"
                                            step="0.05"
                                            value={subsidyPercentage}
                                            onChange={(e) => setSubsidyPercentage(e.target.value)}
                                            placeholder="Subsidy %"
                                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs"
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="flex justify-end pt-2">
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-5 py-2.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold shadow-sm disabled:opacity-60 transition cursor-pointer"
                                >
                                    {submitting ? "Saving..." : isSanctionedState ? "Update Sanction Terms" : "Approve & Sanction Loan"}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* 2. CONDITIONAL SANCTION */}
                    {hubTab === "conditional" && (
                        <div className="space-y-4 text-xs">
                            {Array.isArray(app?.conditional_sanctions) && app.conditional_sanctions.length > 0 && (
                                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <span className="font-bold text-amber-900 uppercase tracking-wider text-[10px] block">
                                            Active Conditional Sanction
                                        </span>
                                        <p className="text-[11px] text-amber-800 mt-0.5 tabular-nums">
                                            Status:{" "}
                                            <strong className="capitalize">
                                                {String(app.conditional_sanctions[0]?.status || "pending").replace(/_/g, " ")}
                                            </strong>{" "}
                                            • Due:{" "}
                                            {app.conditional_sanctions[0]?.deadline
                                                ? new Date(app.conditional_sanctions[0].deadline).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
                                                : newCondDeadline}
                                        </p>
                                    </div>
                                    <span className="px-2.5 py-1 rounded-full bg-white border border-amber-200 text-amber-800 text-[11px] font-semibold tabular-nums">
                                        {conditions.length} Condition{conditions.length === 1 ? "" : "s"}
                                    </span>
                                </div>
                            )}

                            {conditions.length === 0 ? (
                                <div className="py-6 text-center bg-slate-50/70 border border-dashed border-slate-200 rounded-xl text-slate-500">
                                    No sanction conditions added yet. Add a condition below to issue a conditional sanction.
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {conditions.map((c) => (
                                        <div
                                            key={c.id}
                                            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80"
                                        >
                                            <div>
                                                <p className="font-semibold text-slate-800">{c.text}</p>
                                                <p className="text-[11px] text-slate-500 mt-0.5 capitalize tabular-nums">
                                                    {c.type} • Deadline: {c.deadline}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setConditions((prev) => prev.filter((x) => x.id !== c.id))}
                                                className="text-rose-600 hover:text-rose-700 font-semibold text-xs cursor-pointer"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2">
                                <input
                                    type="text"
                                    value={newCondText}
                                    onChange={(e) => setNewCondText(e.target.value)}
                                    placeholder="Add sanction condition..."
                                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                                />
                                <select
                                    value={newCondType}
                                    onChange={(e) => setNewCondType(e.target.value as any)}
                                    className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                                >
                                    <option value="mandatory">Mandatory</option>
                                    <option value="advisory">Advisory</option>
                                </select>
                                <input
                                    type="date"
                                    value={newCondDeadline}
                                    onChange={(e) => setNewCondDeadline(e.target.value)}
                                    className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs tabular-nums"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!newCondText.trim()) return;
                                        setConditions((prev) => [
                                            ...prev,
                                            {
                                                id: `cond-${Date.now()}`,
                                                text: newCondText.trim(),
                                                type: newCondType,
                                                deadline: newCondDeadline,
                                            },
                                        ]);
                                        setNewCondText("");
                                    }}
                                    className="px-3 py-2 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B21B6] border border-purple-200 font-semibold cursor-pointer"
                                >
                                    + Add Condition
                                </button>
                            </div>

                            <div className="flex justify-end pt-2">
                                <button
                                    type="button"
                                    disabled={submitting || conditions.length === 0}
                                    onClick={handleConditionalSanction}
                                    className="px-5 py-2.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold shadow-sm disabled:opacity-60 transition cursor-pointer"
                                >
                                    {submitting ? "Submitting..." : "Issue Conditional Sanction"}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 3. COUNTER-OFFER */}
                    {hubTab === "counter_offer" && (
                        <form onSubmit={handleCounterOffer} className="space-y-4 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Offered Amount (₹)
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        value={counterAmount}
                                        onChange={(e) => setCounterAmount(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Offered ROI (% p.a.)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        required
                                        value={counterRate}
                                        onChange={(e) => setCounterRate(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                        Tenure (Months)
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        value={counterTenure}
                                        onChange={(e) => setCounterTenure(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-semibold"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-5 py-2.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold shadow-sm disabled:opacity-60 transition cursor-pointer"
                                >
                                    {submitting ? "Sending..." : "Send Counter-Offer"}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* 4. REJECT */}
                    {hubTab === "reject" && (
                        <form onSubmit={handleReject} className="space-y-4 text-xs">
                            <div>
                                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                                    Rejection Reason
                                </label>
                                <textarea
                                    rows={3}
                                    required
                                    value={rejectionReason}
                                    onChange={(e) => setRejectionReason(e.target.value)}
                                    placeholder="Specify credit, KYC, or eligibility grounds for rejection..."
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-rose-500"
                                />
                            </div>
                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm disabled:opacity-60 transition cursor-pointer"
                                >
                                    {submitting ? "Rejecting..." : "Confirm Rejection"}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* 5. QUERIES */}
                    {hubTab === "queries" && (
                        <div className="space-y-4 text-xs">
                            <div className="space-y-2 max-h-64 overflow-y-auto">
                                {queries.length === 0 ? (
                                    <p className="text-slate-400 text-center py-4">No queries raised for this file yet.</p>
                                ) : (
                                    queries.map((q: any, idx: number) => (
                                        <div
                                            key={q.id || idx}
                                            className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3"
                                        >
                                            <div>
                                                <p className="font-semibold text-slate-800">{q.content || q.text}</p>
                                                <p className="text-[11px] text-slate-400 mt-0.5 uppercase">
                                                    {q.status || "OPEN"}
                                                </p>
                                            </div>
                                            {q.id && q.status !== "resolved" && (
                                                <button
                                                    type="button"
                                                    disabled={queryLoading}
                                                    onClick={() => handleResolveQuery(q.id)}
                                                    className="px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px] cursor-pointer"
                                                >
                                                    Resolve
                                                </button>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                            <form onSubmit={handleRaiseQuery} className="flex gap-2">
                                <input
                                    type="text"
                                    value={newQueryText}
                                    onChange={(e) => setNewQueryText(e.target.value)}
                                    placeholder="Raise clarification query for student/staff..."
                                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                                />
                                <button
                                    type="submit"
                                    disabled={queryLoading || !newQueryText.trim()}
                                    className="px-4 py-2 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-semibold disabled:opacity-50 cursor-pointer"
                                >
                                    Raise Query
                                </button>
                            </form>
                        </div>
                    )}

                    {/* 6. QUALITY & HOLD */}
                    {hubTab === "quality_hold" && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                            <div className="space-y-3">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    4-Dimensional File Quality Rating
                                </p>
                                {[
                                    { label: "Completeness", val: qCompleteness, set: setQCompleteness },
                                    { label: "KYC Verification", val: qKyc, set: setQKyc },
                                    { label: "Income & Financials", val: qIncome, set: setQIncome },
                                    { label: "Collateral / Security", val: qCollateral, set: setQCollateral },
                                ].map((dim) => (
                                    <div key={dim.label} className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
                                        <span className="font-semibold text-slate-700">{dim.label}</span>
                                        <div className="flex items-center gap-1">
                                            {[1, 2, 3, 4, 5].map((star) => (
                                                <button
                                                    key={star}
                                                    type="button"
                                                    onClick={() => dim.set(star)}
                                                    className={`text-sm cursor-pointer ${
                                                        star <= dim.val ? "text-[#5B21B6]" : "text-slate-300"
                                                    }`}
                                                >
                                                    ★
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                                <input
                                    type="text"
                                    value={qComments}
                                    onChange={(e) => setQComments(e.target.value)}
                                    placeholder="Quality review comments..."
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
                                />
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={handleSaveQualityScore}
                                    className="px-4 py-2 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-semibold cursor-pointer"
                                >
                                    Save Quality Score
                                </button>
                            </div>

                            <div className="space-y-4">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Hold / Pause Application
                                    </p>
                                    {!isHold && (
                                        <input
                                            type="text"
                                            value={holdReason}
                                            onChange={(e) => setHoldReason(e.target.value)}
                                            placeholder="Reason for placing file on hold..."
                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                                        />
                                    )}
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={handleToggleHold}
                                        className={`px-4 py-2 rounded-lg font-semibold text-white cursor-pointer ${
                                            isHold
                                                ? "bg-indigo-600 hover:bg-indigo-700"
                                                : "bg-amber-600 hover:bg-amber-700"
                                        }`}
                                    >
                                        {isHold ? "Resume Application" : "Place File on Hold"}
                                    </button>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                                    <div>
                                        <p className="font-semibold text-slate-800">Officer Data Consent</p>
                                        <p className="text-[11px] text-slate-500">
                                            {consentAccepted ? "Verified & recorded" : "Verify underwriting data consent"}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={submitting || consentAccepted}
                                        onClick={handleVerifyConsent}
                                        className="px-3.5 py-2 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B21B6] border border-purple-200 font-semibold disabled:opacity-60 cursor-pointer"
                                    >
                                        {consentAccepted ? "Verified" : "Verify Consent"}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                    {/* 7. SANCTION LETTER PREVIEW (Only opens after loan is sanctioned) */}
                    {hubTab === "letter" && (
                        !isSanctionedState ? (
                            <div className="py-12 px-6 text-center bg-slate-50/70 border border-dashed border-slate-200 rounded-2xl space-y-3">
                                <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                                    <span className="material-symbols-outlined text-xl">lock</span>
                                </div>
                                <h4 className="text-sm font-bold text-slate-800">
                                    Sanction Letter Unavailable
                                </h4>
                                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                                    The digital sanction letter is generated and unlocked only after the loan application is officially sanctioned. Current status:{" "}
                                    <strong className="text-slate-700 capitalize">{(app?.status || "pending").replace(/_/g, " ")}</strong>.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setHubTab("sanction")}
                                    className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold transition cursor-pointer"
                                >
                                    Go to Sanction &amp; ROI
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                                    <div>
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                            Digital Sanction Memorandum
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Official sanction terms issued for {app?.firstName} {app?.lastName}.
                                        </p>
                                    </div>
                                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase border bg-[#EEF2FF] text-[#4338CA] border-indigo-200">
                                        Active Sanction
                                    </span>
                                </div>

                                <div className="border border-slate-200 rounded-2xl p-6 bg-slate-50/50 space-y-4 text-xs leading-relaxed text-slate-700">
                                    <div className="text-center border-b border-slate-200 pb-3">
                                        <h5 className="font-bold text-sm text-[#5B21B6] uppercase tracking-wider">
                                            {(app?.bank || "VidyaLoans Partner Bank").toUpperCase()} — SANCTION MEMORANDUM
                                        </h5>
                                        <p className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
                                            Reference: VL-SAN-{app?.applicationNumber || appId?.slice(0, 8)}
                                            {app?.lanNumber ? ` • LAN: ${app.lanNumber}` : ""}
                                            {(app?.sanctionedAt || app?.approvedAt || app?.updatedAt)
                                                ? ` • Date: ${new Date(app.sanctionedAt || app.approvedAt || app.updatedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`
                                                : ""}
                                        </p>
                                    </div>

                                    <div className="space-y-3">
                                        <div className="flex flex-wrap justify-between gap-3">
                                            <div>
                                                <strong>To,</strong><br />
                                                <span className="font-semibold text-slate-900">
                                                    {app?.firstName || ""} {app?.lastName || ""}
                                                </span>
                                                {(app?.email || app?.phone) && (
                                                    <span className="block text-[11px] text-slate-500">
                                                        {[app?.email, app?.phone].filter(Boolean).join(" • ")}
                                                    </span>
                                                )}
                                                {(app?.coApplicantName || app?.fatherName) && (
                                                    <span className="block text-[11px] text-slate-500">
                                                        Co-Applicant: {app?.coApplicantName || app?.fatherName}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-right text-[11px] text-slate-500">
                                                <span className="block font-semibold text-slate-700">Subject: Sanction of Education Loan Facility</span>
                                                <span>Application #{app?.applicationNumber || appId?.slice(0, 8)}</span>
                                            </div>
                                        </div>

                                        <p>
                                            We are pleased to inform you that your education loan application has been sanctioned by{" "}
                                            <strong>{app?.bank || "the lending institution"}</strong> under the following approved terms:
                                        </p>

                                        <div className="p-4 bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Approved Principal</span>
                                                <strong className="text-slate-900 font-mono tabular-nums">
                                                    ₹{(effectiveSanctionedAmount || Number(sanctionAmount) || Number(app?.amount) || 0).toLocaleString("en-IN")}
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Interest Rate (ROI)</span>
                                                <strong className="text-slate-900 font-mono tabular-nums">
                                                    {effectiveInterestRate}% p.a. ({(app?.roiType || roiType) === "fixed" ? "Fixed" : "Floating"})
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Processing Fee</span>
                                                <strong className="text-slate-900 font-mono tabular-nums">
                                                    ₹{(feeMode === "waived" ? 0 : effectiveProcessingFee).toLocaleString("en-IN")} ({feeMode})
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Loan Tenure</span>
                                                <strong className="text-slate-900 font-mono tabular-nums">
                                                    {app?.tenure || app?.loanTenure || 120} Months
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Target Institution</span>
                                                <strong className="text-slate-900">
                                                    {app?.universityName || app?.university || "—"}
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 text-[10px] uppercase block">Course &amp; Destination</span>
                                                <strong className="text-slate-900">
                                                    {[app?.course || app?.program, app?.country].filter(Boolean).join(" • ") || "Higher Education"}
                                                </strong>
                                            </div>
                                        </div>

                                        <p className="text-[11px] text-slate-500">
                                            This sanction is subject to compliance verification, execution of loan covenants, and disbursement conditions.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex justify-end gap-2.5">
                                    {app?.sanctionLetterUrl && (
                                        <a
                                            href={app.sanctionLetterUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
                                        >
                                            Open Uploaded Letter
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => typeof window !== "undefined" && window.print()}
                                        className="px-4 py-2 rounded-lg border border-purple-200 bg-[#F3F0FF] hover:bg-[#E9E4FF] text-[#5B21B6] text-xs font-semibold transition cursor-pointer"
                                    >
                                        Print / Save PDF
                                    </button>
                                </div>
                            </div>
                        )
                    )}
                </div>
            </div>
        </div>
    );
}
