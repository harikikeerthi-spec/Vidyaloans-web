"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import AiDashboardShell from "@/components/ai-dashboard/AiDashboardShell";
import {
    loadStudentDashboardState,
    saveStudentProfile,
    saveConsentRecord,
    computeProfileCompletion,
    StudentAiProfile,
    ConsentRecord,
} from "@/lib/ai-dashboard/engine";
import { CheckCircle2, ShieldCheck, ShieldOff, Save } from "lucide-react";

export default function AiDashboardProfilePage() {
    const { user } = useAuth();
    const userId = user?.id || "guest";
    const defaultName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();

    const [mounted, setMounted] = useState(false);
    const [profile, setProfile] = useState<StudentAiProfile | null>(null);
    const [consent, setConsent] = useState<ConsentRecord | null>(null);
    const [savedToast, setSavedToast] = useState<string | null>(null);

    useEffect(() => {
        const state = loadStudentDashboardState(userId, defaultName);
        setProfile(state.profile);
        setConsent(state.consent);
        setMounted(true);
    }, [userId, defaultName]);

    const completion = useMemo(
        () => (profile ? computeProfileCompletion(profile) : { percent: 0, missing: [] }),
        [profile]
    );

    const handleSaveProfile = (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile) return;
        saveStudentProfile(userId, profile);
        setSavedToast("Profile saved successfully");
        setTimeout(() => setSavedToast(null), 2500);
    };

    const handleToggleConsent = (grant: boolean) => {
        if (!consent) return;
        const next: ConsentRecord = {
            ...consent,
            granted: grant,
            grantedAt: grant ? new Date().toISOString() : consent.grantedAt,
            withdrawnAt: grant ? null : new Date().toISOString(),
        };
        setConsent(next);
        saveConsentRecord(userId, next);
        setSavedToast(grant ? "DPDP Consent granted" : "DPDP Consent withdrawn");
        setTimeout(() => setSavedToast(null), 2500);
    };

    if (!mounted || !profile || !consent) {
        return (
            <AiDashboardShell>
                <div className="h-72 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
            </AiDashboardShell>
        );
    }

    return (
        <AiDashboardShell consentGranted={consent.granted} profilePercent={completion.percent}>
            {savedToast && (
                <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 border border-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    {savedToast}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Profile Form */}
                <form
                    onSubmit={handleSaveProfile}
                    className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6"
                >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">Student Academic & Budget Profile</h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Used by all three AI agents to match courses, scholarships, and loan rules
                            </p>
                        </div>
                        <span className="px-3 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold tabular-nums">
                            {completion.percent}% Complete
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Full Name
                            </label>
                            <input
                                type="text"
                                value={profile.fullName}
                                onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                                placeholder="Student name"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Target Country
                            </label>
                            <select
                                value={profile.country}
                                onChange={(e) => setProfile({ ...profile, country: e.target.value })}
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            >
                                <option value="">Select country</option>
                                <option value="USA">USA</option>
                                <option value="UK">UK</option>
                                <option value="Canada">Canada</option>
                                <option value="Australia">Australia</option>
                                <option value="Germany">Germany</option>
                                <option value="Ireland">Ireland</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Target Course / Degree
                            </label>
                            <input
                                type="text"
                                value={profile.course}
                                onChange={(e) => setProfile({ ...profile, course: e.target.value })}
                                placeholder="e.g. MS Computer Science"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Target Intake
                            </label>
                            <select
                                value={profile.intake}
                                onChange={(e) => setProfile({ ...profile, intake: e.target.value })}
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            >
                                <option value="Fall 2026">Fall 2026</option>
                                <option value="Spring 2027">Spring 2027</option>
                                <option value="Fall 2027">Fall 2027</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Academic Marks
                            </label>
                            <input
                                type="text"
                                value={profile.marks}
                                onChange={(e) => setProfile({ ...profile, marks: e.target.value })}
                                placeholder="e.g. 8.2 or 78%"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Marks Scale
                            </label>
                            <select
                                value={profile.marksScale}
                                onChange={(e) => setProfile({ ...profile, marksScale: e.target.value as any })}
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            >
                                <option value="CGPA (10)">CGPA (10)</option>
                                <option value="Percentage (%)">Percentage (%)</option>
                                <option value="GPA (4.0)">GPA (4.0)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Total Study Budget (₹)
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={profile.budgetInr || ""}
                                onChange={(e) => setProfile({ ...profile, budgetInr: Number(e.target.value) || 0 })}
                                placeholder="e.g. 5000000"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Family Contribution (₹)
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={profile.familyContributionInr || ""}
                                onChange={(e) =>
                                    setProfile({ ...profile, familyContributionInr: Number(e.target.value) || 0 })
                                }
                                placeholder="e.g. 1000000"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-6 pt-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={profile.hasCollateral}
                                onChange={(e) => setProfile({ ...profile, hasCollateral: e.target.checked })}
                                className="rounded border-slate-300 text-purple-600"
                            />
                            <span>Tangible Collateral Available (for secured loans)</span>
                        </label>

                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={profile.isUnder18}
                                onChange={(e) => setProfile({ ...profile, isUnder18: e.target.checked })}
                                className="rounded border-slate-300 text-purple-600"
                            />
                            <span>Student is under 18 (Parent/Guardian consent required)</span>
                        </label>
                    </div>

                    <div className="pt-2 flex justify-end">
                        <button
                            type="submit"
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-xs font-bold shadow-md shadow-purple-500/20 hover:opacity-95 cursor-pointer"
                        >
                            <Save className="w-4 h-4" />
                            <span>Save Profile</span>
                        </button>
                    </div>
                </form>

                {/* DPDP Act 2023 Consent Card */}
                <div
                    id="consent"
                    className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-4"
                >
                    <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${consent.granted ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                            {consent.granted ? <ShieldCheck className="w-5 h-5" /> : <ShieldOff className="w-5 h-5" />}
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">Data Consent (DPDP Act 2023)</h3>
                            <p className="text-[11px] text-slate-500">Required before sharing with any lender</p>
                        </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                        We collect your academic profile, budget, and funding plan solely to shortlist courses,
                        estimate scholarships, and match lender rules. Nothing is shared with any bank or partner
                        until you grant explicit consent below.
                    </p>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 space-y-1">
                        <p>
                            <strong>Status:</strong>{" "}
                            <span className={consent.granted ? "text-emerald-700 font-bold" : "text-amber-700 font-bold"}>
                                {consent.granted ? "Granted" : "Not Granted"}
                            </span>
                        </p>
                        {consent.grantedAt && <p>Granted: {new Date(consent.grantedAt).toLocaleString()}</p>}
                        {consent.withdrawnAt && <p>Withdrawn: {new Date(consent.withdrawnAt).toLocaleString()}</p>}
                    </div>

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => handleToggleConsent(true)}
                            disabled={consent.granted}
                            className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                            Grant Consent
                        </button>
                        <button
                            type="button"
                            onClick={() => handleToggleConsent(false)}
                            disabled={!consent.granted}
                            className="flex-1 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                        >
                            Withdraw
                        </button>
                    </div>
                </div>
            </div>
        </AiDashboardShell>
    );
}
