"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import AiDashboardShell from "@/components/ai-dashboard/AiDashboardShell";
import {
    loadStudentDashboardState,
    saveSelectedScholarshipIds,
    SAMPLE_SCHOLARSHIPS,
    findScholarships,
    computeProfileCompletion,
} from "@/lib/ai-dashboard/engine";
import { Award, ExternalLink, Check, Plus, ShieldAlert, Search } from "lucide-react";

export default function AiDashboardScholarshipsPage() {
    const { user } = useAuth();
    const userId = user?.id || "guest";
    const defaultName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();

    const [mounted, setMounted] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [countryFilter, setCountryFilter] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [consentGranted, setConsentGranted] = useState(false);
    const [profilePercent, setProfilePercent] = useState(0);

    useEffect(() => {
        const state = loadStudentDashboardState(userId, defaultName);
        setSelectedIds(state.selectedScholarshipIds);
        setConsentGranted(state.consent.granted);
        setProfilePercent(computeProfileCompletion(state.profile).percent);
        if (state.profile.country) setCountryFilter(state.profile.country);
        setMounted(true);
    }, [userId, defaultName]);

    const matched = useMemo(() => {
        const byCountry = findScholarships(
            { country: countryFilter === "all" ? "" : countryFilter },
            SAMPLE_SCHOLARSHIPS
        );
        const q = searchQuery.trim().toLowerCase();
        if (!q) return byCountry;
        return byCountry.filter(
            (s) =>
                s.name.toLowerCase().includes(q) ||
                s.eligibility.toLowerCase().includes(q) ||
                s.country.toLowerCase().includes(q)
        );
    }, [countryFilter, searchQuery]);

    const totalSelectedAmount = useMemo(
        () =>
            SAMPLE_SCHOLARSHIPS.filter((s) => selectedIds.includes(s.id)).reduce(
                (sum, s) => sum + s.amountInr,
                0
            ),
        [selectedIds]
    );

    const toggleSelect = (id: string) => {
        const next = selectedIds.includes(id)
            ? selectedIds.filter((x) => x !== id)
            : [...selectedIds, id];
        setSelectedIds(next);
        saveSelectedScholarshipIds(userId, next);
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
            {/* Disclaimer + Search & Country Filter */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-slate-600">
                        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                            <strong>Possible matches only:</strong> Scholarships are never guaranteed. Verify deadlines and
                            requirements on the official link before applying.
                        </span>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 tabular-nums shrink-0">
                        Selected in Plan: ₹{totalSelectedAmount.toLocaleString("en-IN")}
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search scholarship name, eligibility, or country..."
                            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                        />
                    </div>
                    <select
                        value={countryFilter}
                        onChange={(e) => setCountryFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white shrink-0"
                    >
                        <option value="all">All Countries</option>
                        <option value="USA">USA</option>
                        <option value="UK">UK</option>
                        <option value="Australia">Australia</option>
                        <option value="Germany">Germany</option>
                        <option value="Global">Global</option>
                    </select>
                </div>
            </div>

            {matched.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center">
                    <Award className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-bold text-slate-800">No scholarships matched for this filter</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {matched.map((s) => {
                        const isSelected = selectedIds.includes(s.id);
                        return (
                            <div
                                key={s.id}
                                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-emerald-200 transition-all"
                            >
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            {s.country}
                                        </span>
                                        <span className="text-[10px] font-semibold text-slate-400">
                                            Labelled Sample · Checked {s.dateChecked}
                                        </span>
                                    </div>
                                    <h3 className="text-sm font-bold text-slate-900">{s.name}</h3>
                                    <p className="text-base font-black text-emerald-700 tabular-nums">{s.amountLabel}</p>
                                    <p className="text-[11px] text-slate-600 leading-relaxed">{s.eligibility}</p>
                                    <p className="text-[11px] font-semibold text-amber-700">Deadline: {s.deadline}</p>
                                </div>

                                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => toggleSelect(s.id)}
                                        className={`flex-1 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${isSelected
                                            ? "bg-emerald-600 text-white"
                                            : "bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white shadow-xs"
                                            }`}
                                    >
                                        {isSelected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                                        <span>{isSelected ? "Added to Plan" : "Include in Plan"}</span>
                                    </button>
                                    <a
                                        href={s.officialLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                                    >
                                        <span>Official</span>
                                        <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </AiDashboardShell>
    );
}
