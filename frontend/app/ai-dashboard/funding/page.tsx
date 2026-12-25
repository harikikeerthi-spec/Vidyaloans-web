"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { referenceApi } from "@/lib/api";
import AiDashboardShell from "@/components/ai-dashboard/AiDashboardShell";
import {
    loadStudentDashboardState,
    SAMPLE_SCHOLARSHIPS,
    DEFAULT_LENDER_RULES,
    calculateFundingGap,
    calculateEmi,
    matchLenders,
    computeProfileCompletion,
    LenderRuleRecord,
} from "@/lib/ai-dashboard/engine";
import { Calculator, ShieldCheck, CheckCircle2, ArrowRight, AlertTriangle } from "lucide-react";

export default function AiDashboardFundingPage() {
    const router = useRouter();
    const { user } = useAuth();
    const userId = user?.id || "guest";
    const defaultName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();

    const [mounted, setMounted] = useState(false);
    const [totalCost, setTotalCost] = useState(5000000);
    const [familyMoney, setFamilyMoney] = useState(1000000);
    const [scholarshipMoney, setScholarshipMoney] = useState(0);
    const [hasCollateral, setHasCollateral] = useState(false);
    const [consentGranted, setConsentGranted] = useState(false);
    const [profilePercent, setProfilePercent] = useState(0);
    const [lenderRules, setLenderRules] = useState<LenderRuleRecord[]>(DEFAULT_LENDER_RULES);

    // Interactive EMI calculator controls
    const [ratePercent, setRatePercent] = useState(10.5);
    const [tenureMonths, setTenureMonths] = useState(120);
    const [studyPeriodMonths, setStudyPeriodMonths] = useState(0);
    const [compoundDuringStudy, setCompoundDuringStudy] = useState(false);
    const [draftMessage, setDraftMessage] = useState<string | null>(null);

    useEffect(() => {
        const state = loadStudentDashboardState(userId, defaultName);
        setConsentGranted(state.consent.granted);
        setHasCollateral(state.profile.hasCollateral);
        setProfilePercent(computeProfileCompletion(state.profile).percent);

        const shortlisted = state.shortlistedCourses || [];
        if (shortlisted.length > 0) {
            setTotalCost(shortlisted[0].tuitionInr + shortlisted[0].livingCostInr);
        } else if (state.profile.budgetInr > 0) {
            setTotalCost(state.profile.budgetInr);
        }

        if (state.profile.familyContributionInr >= 0 && state.profile.budgetInr > 0) {
            setFamilyMoney(state.profile.familyContributionInr);
        }

        const schTotal = SAMPLE_SCHOLARSHIPS.filter((s) =>
            state.selectedScholarshipIds.includes(s.id)
        ).reduce((sum, s) => sum + s.amountInr, 0);
        if (schTotal > 0) setScholarshipMoney(schTotal);

        setMounted(true);

        referenceApi
            .getBanks()
            .then((res: any) => {
                if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
                    const mapped: LenderRuleRecord[] = res.data.map((b: any) => ({
                        id: String(b.id || b.shortName || b.name),
                        lender: b.name || "Partner Lender",
                        shortName: b.shortName || b.name || "Lender",
                        minLoanInr: Number(b.minLoanAmount || 100000),
                        maxLoanInr: Number(b.maxLoanAmountNumeric || 15000000),
                        collateralFreeLimitInr: Number(b.collateralFreeLimitNumeric || 5000000),
                        rateMin: Number(b.interestRateMin || 9.5),
                        rateMax: Number(b.interestRateMax || 13.0),
                        collateralRule: b.collateralFreeLimit
                            ? `Collateral-free up to ${b.collateralFreeLimit}`
                            : "Subject to university & co-applicant profile",
                        interestMethod: "Simple during study",
                        dateChecked: "2026-12-01",
                        features: Array.isArray(b.features) ? b.features : ["Education Loan"],
                    }));
                    setLenderRules(mapped);
                }
            })
            .catch(() => {
                // Keep DEFAULT_LENDER_RULES fallback
            });
    }, [userId, defaultName]);

    const fundingGap = useMemo(
        () => calculateFundingGap(totalCost, familyMoney, scholarshipMoney),
        [totalCost, familyMoney, scholarshipMoney]
    );

    const emiResult = useMemo(
        () => calculateEmi(fundingGap, ratePercent, tenureMonths, studyPeriodMonths, compoundDuringStudy),
        [fundingGap, ratePercent, tenureMonths, studyPeriodMonths, compoundDuringStudy]
    );

    const matchedLenders = useMemo(
        () => matchLenders(fundingGap, { hasCollateral }, lenderRules),
        [fundingGap, hasCollateral, lenderRules]
    );

    const handleStartApplication = (lenderName: string) => {
        if (!consentGranted) {
            setDraftMessage("Consent required: Please grant DPDP consent in My Profile before sharing details with any lender.");
            return;
        }
        setDraftMessage(`Draft application prepared for ${lenderName} (Gap: ₹${fundingGap.toLocaleString("en-IN")}). Redirecting...`);
        setTimeout(() => {
            router.push(`/apply-loan?amount=${fundingGap}&bank=${encodeURIComponent(lenderName)}`);
        }, 700);
    };

    if (!mounted) {
        return (
            <AiDashboardShell>
                <div className="h-72 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
            </AiDashboardShell>
        );
    }

    return (
        <AiDashboardShell consentGranted={consentGranted} profilePercent={profilePercent}>
            {draftMessage && (
                <div className="bg-purple-50 border border-purple-200 text-purple-900 rounded-2xl p-4 text-xs font-semibold flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        {consentGranted ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <span>{draftMessage}</span>
                    </div>
                    {!consentGranted && (
                        <Link
                            href="/ai-dashboard/profile#consent"
                            className="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-bold shrink-0"
                        >
                            Grant Consent
                        </Link>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Funding Gap & EMI Calculator */}
                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-5">
                    <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                        <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center">
                            <Calculator className="w-4 h-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-slate-900">Deterministic Gap & EMI Calculator</h2>
                            <p className="text-[11px] text-slate-500">All numbers computed in code</p>
                        </div>
                    </div>

                    <div className="space-y-3">
                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                Total Course Cost (₹)
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={totalCost}
                                onChange={(e) => setTotalCost(Number(e.target.value) || 0)}
                                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-bold tabular-nums"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Family Money (₹)
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    value={familyMoney}
                                    onChange={(e) => setFamilyMoney(Number(e.target.value) || 0)}
                                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-bold tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Scholarships (₹)
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    value={scholarshipMoney}
                                    onChange={(e) => setScholarshipMoney(Number(e.target.value) || 0)}
                                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-bold tabular-nums"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-purple-50/50 border border-purple-200/80">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700">
                            Money Still Needed (Funding Gap)
                        </span>
                        <div className="text-2xl font-black text-purple-900 tabular-nums mt-1">
                            ₹{fundingGap.toLocaleString("en-IN")}
                        </div>
                    </div>

                    {/* EMI Controls */}
                    <div className="space-y-3 pt-2 border-t border-slate-100">
                        <div className="grid grid-cols-3 gap-2.5">
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Rate (% p.a.)</label>
                                <input
                                    type="number"
                                    step="0.1"
                                    min={0}
                                    value={ratePercent}
                                    onChange={(e) => setRatePercent(Number(e.target.value) || 0)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Tenure (mo)</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={tenureMonths}
                                    onChange={(e) => setTenureMonths(Number(e.target.value) || 1)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Study (mo)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={studyPeriodMonths}
                                    onChange={(e) => setStudyPeriodMonths(Number(e.target.value) || 0)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                                />
                            </div>
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={compoundDuringStudy}
                                onChange={(e) => setCompoundDuringStudy(e.target.checked)}
                                className="rounded border-slate-300 text-purple-600"
                            />
                            <span>Compound interest monthly during study period</span>
                        </label>

                        <div className="p-4 rounded-xl bg-slate-900 text-white space-y-1">
                            <div className="flex justify-between items-baseline">
                                <span className="text-xs text-slate-300 font-medium">Estimated Monthly EMI</span>
                                <span className="text-xl font-black tabular-nums">
                                    ₹{emiResult.monthlyEmiInr.toLocaleString("en-IN")}
                                </span>
                            </div>
                            <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                                <span>Total Interest: ₹{emiResult.totalInterestInr.toLocaleString("en-IN")}</span>
                                <span>Total: ₹{emiResult.totalPayableInr.toLocaleString("en-IN")}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Lender Options */}
                <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">Matched Lender Options</h3>
                            <p className="text-[11px] text-slate-500">
                                Rules checked against your ₹{fundingGap.toLocaleString("en-IN")} gap · Never guaranteed approval
                            </p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={hasCollateral}
                                onChange={(e) => setHasCollateral(e.target.checked)}
                                className="rounded border-slate-300 text-purple-600"
                            />
                            <span>Include Collateral</span>
                        </label>
                    </div>

                    <div className="space-y-3">
                        {matchedLenders.map((l) => (
                            <div
                                key={l.id}
                                className={`bg-white rounded-2xl border shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${l.fits ? "border-emerald-200/80" : "border-slate-200/80 opacity-85"
                                    }`}
                            >
                                <div className="space-y-1.5">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h4 className="text-sm font-bold text-slate-900">{l.lender}</h4>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${l.fits
                                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                : "bg-amber-50 text-amber-800 border border-amber-200"
                                                }`}
                                        >
                                            {l.fits ? "Fits Rules" : "Needs Review"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600">{l.reason}</p>
                                    <p className="text-[11px] text-slate-500 tabular-nums">
                                        ROI: <strong>{l.rateMin}%–{l.rateMax}%</strong> · {l.interestMethod} · Est. EMI{" "}
                                        <strong>₹{l.estimatedEmi.monthlyEmiInr.toLocaleString("en-IN")}/mo</strong>
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => handleStartApplication(l.lender)}
                                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-xs font-bold shadow-md shadow-purple-500/20 hover:opacity-95 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                                >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Start Draft</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </AiDashboardShell>
    );
}
