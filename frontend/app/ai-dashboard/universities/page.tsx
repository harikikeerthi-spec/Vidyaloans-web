"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { aiApi } from "@/lib/api";
import AiDashboardShell from "@/components/ai-dashboard/AiDashboardShell";
import {
    loadStudentDashboardState,
    saveShortlistedCourses,
    SAMPLE_SCHOLARSHIPS,
    searchCourses,
    calculateFundingGap,
    calculateEmi,
    computeProfileCompletion,
    UniversityCourseRecord,
    StudentAiProfile,
} from "@/lib/ai-dashboard/engine";
import {
    Search,
    Bookmark,
    Check,
    ExternalLink,
    Scale,
    GraduationCap,
    Sparkles,
    ArrowRight,
    Loader2,
} from "lucide-react";

export default function AiDashboardUniversitiesPage() {
    const { user } = useAuth();
    const userId = user?.id || "guest";
    const defaultName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();

    const [mounted, setMounted] = useState(false);
    const [profile, setProfile] = useState<StudentAiProfile | null>(null);
    const [shortlistedCourses, setShortlistedCourses] = useState<UniversityCourseRecord[]>([]);
    const [selectedScholarshipIds, setSelectedScholarshipIds] = useState<string[]>([]);
    const [compareIds, setCompareIds] = useState<string[]>([]);
    const [consentGranted, setConsentGranted] = useState(false);
    const [profilePercent, setProfilePercent] = useState(0);

    const [countryFilter, setCountryFilter] = useState("all");
    const [query, setQuery] = useState("");
    const [maxBudget, setMaxBudget] = useState<number>(0);
    const [sortBy, setSortBy] = useState<"cost_asc" | "cost_desc" | "duration_asc">("cost_asc");

    // Live AI Search & Compare state (100% AI-driven, no predefined university names)
    const [aiCourses, setAiCourses] = useState<UniversityCourseRecord[]>([]);
    const [searchingAi, setSearchingAi] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [aiCompareResult, setAiCompareResult] = useState<string | null>(null);
    const [comparingAi, setComparingAi] = useState(false);
    const latestSearchIdRef = useRef(0);

    const runAiUniversitySearch = useCallback(
        async (searchTerm: string, country: string, activeProfile?: StudentAiProfile | null) => {
            const effectiveTerm = (searchTerm || activeProfile?.course || "Computer Science").trim();
            const requestId = ++latestSearchIdRef.current;
            setSearchingAi(true);
            setAiError(null);
            try {
                const res: any = await aiApi.searchAdvice(effectiveTerm, "university", {
                    country: country !== "all" ? country : activeProfile?.country || undefined,
                    degree: "Master's",
                    budgetInr: activeProfile?.budgetInr || undefined,
                    marks: activeProfile?.marks || undefined,
                });
                if (requestId !== latestSearchIdRef.current) return;

                if (res?.success === false) {
                    setAiCourses([]);
                    setAiError(res?.message || "AI university search failed. Check OpenRouter API key in Admin Site Settings.");
                    return;
                }

                const items = res?.results || res?.universities || res?.data || [];
                if (Array.isArray(items) && items.length > 0) {
                    const mapped: UniversityCourseRecord[] = items.map((u: any, idx: number) => {
                        const rawTuition = Number(u.tuitionInr || u.tuitionFeeInr || u.estimatedTuitionInr);
                        const tuition = Number.isFinite(rawTuition) && rawTuition > 100000 ? rawTuition : 2600000;
                        const rawLiving = Number(u.livingCostInr || u.estimatedLivingInr);
                        const living = Number.isFinite(rawLiving) && rawLiving > 50000 ? rawLiving : 1200000;
                        const name = u.name || u.university || u.title || "University";
                        const ctry =
                            u.country || (country !== "all" ? country : activeProfile?.country || "International");
                        return {
                            id: `ai-uni-${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${idx}`,
                            university: name,
                            country: ctry,
                            course: u.course || u.program || effectiveTerm,
                            tuitionInr: tuition,
                            livingCostInr: living,
                            durationMonths: Number(u.durationMonths) || 24,
                            requirements:
                                u.requirements ||
                                u.eligibility ||
                                u.description ||
                                "Verify entry criteria on official admissions page",
                            intake: u.intake || activeProfile?.intake || "Fall 2026",
                            sourceUrl:
                                u.website ||
                                u.url ||
                                `https://www.google.com/search?q=${encodeURIComponent(name)}`,
                            dateChecked: new Date().toISOString().slice(0, 10),
                            isSampleData: false,
                        };
                    });
                    setAiCourses(mapped);
                } else {
                    setAiCourses([]);
                    setAiError("No universities returned by AI for this query. Try another course or country.");
                }
            } catch (err: any) {
                if (requestId !== latestSearchIdRef.current) return;
                setAiError(err?.message || "Could not reach the AI university search service. Please try again.");
            } finally {
                if (requestId === latestSearchIdRef.current) {
                    setSearchingAi(false);
                }
            }
        },
        []
    );

    useEffect(() => {
        const state = loadStudentDashboardState(userId, defaultName);
        setProfile(state.profile);
        setShortlistedCourses(state.shortlistedCourses || []);
        setSelectedScholarshipIds(state.selectedScholarshipIds);
        setConsentGranted(state.consent.granted);
        setProfilePercent(computeProfileCompletion(state.profile).percent);
        const initialCountry = state.profile.country || "all";
        setCountryFilter(initialCountry);
        setMounted(true);

        // Automatically fetch AI recommendations on page open
        runAiUniversitySearch(state.profile.course || "Computer Science", initialCountry, state.profile);
    }, [userId, defaultName, runAiUniversitySearch]);

    const confirmedScholarshipsInr = useMemo(
        () =>
            SAMPLE_SCHOLARSHIPS.filter((s) => selectedScholarshipIds.includes(s.id)).reduce(
                (sum, s) => sum + s.amountInr,
                0
            ),
        [selectedScholarshipIds]
    );

    const allVisibleCatalog = useMemo(() => {
        const seen = new Set<string>();
        const merged: UniversityCourseRecord[] = [];
        [...aiCourses, ...shortlistedCourses].forEach((c) => {
            const key = `${c.university.toLowerCase()}__${c.course.toLowerCase()}`;
            if (!seen.has(key)) {
                seen.add(key);
                merged.push(c);
            }
        });
        return merged;
    }, [aiCourses, shortlistedCourses]);

    const filteredCourses = useMemo(() => {
        const list = searchCourses(
            { country: countryFilter, query: "", maxBudgetInr: maxBudget },
            allVisibleCatalog
        );
        return [...list].sort((a, b) => {
            if (sortBy === "cost_asc") return a.tuitionInr + a.livingCostInr - (b.tuitionInr + b.livingCostInr);
            if (sortBy === "cost_desc") return b.tuitionInr + b.livingCostInr - (a.tuitionInr + a.livingCostInr);
            return a.durationMonths - b.durationMonths;
        });
    }, [countryFilter, maxBudget, sortBy, allVisibleCatalog]);

    const toggleShortlist = (course: UniversityCourseRecord) => {
        const exists = shortlistedCourses.some((c) => c.id === course.id);
        const next = exists
            ? shortlistedCourses.filter((c) => c.id !== course.id)
            : [...shortlistedCourses, course];
        setShortlistedCourses(next);
        saveShortlistedCourses(userId, next);
    };

    const toggleCompare = (id: string) => {
        setAiCompareResult(null);
        setCompareIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
        );
    };

    const comparedCourses = useMemo(
        () => allVisibleCatalog.filter((c) => compareIds.includes(c.id)),
        [compareIds, allVisibleCatalog]
    );

    const handleAiCompare = async () => {
        if (comparedCourses.length < 2) return;
        setComparingAi(true);
        setAiCompareResult(null);
        try {
            const res: any = await aiApi.compareShortlist(
                comparedCourses.map((c) => ({ name: c.university, course: c.course })),
                { gpa: profile?.marks || undefined, bachelors: profile?.course || undefined }
            );
            const text = res?.summary || res?.comparison || res?.analysis || res?.message;
            setAiCompareResult(
                typeof text === "string" && text.trim()
                    ? text
                    : "AI comparison complete. Review total cost, loan gap, and EMI side-by-side below."
            );
        } catch {
            setAiCompareResult("Live AI comparison is unavailable right now. Use the deterministic cost & EMI cards below.");
        } finally {
            setComparingAi(false);
        }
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
            {/* Search & Filters Toolbar */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
                <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    runAiUniversitySearch(query, countryFilter, profile);
                                }
                            }}
                            placeholder="Ask AI to find universities (e.g., MS Data Science, MBA, Robotics)..."
                            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={countryFilter}
                            onChange={(e) => {
                                const nextCountry = e.target.value;
                                setCountryFilter(nextCountry);
                                runAiUniversitySearch(query, nextCountry, profile);
                            }}
                            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white"
                        >
                            <option value="all">All Countries</option>
                            <option value="USA">USA</option>
                            <option value="UK">UK</option>
                            <option value="Canada">Canada</option>
                            <option value="Australia">Australia</option>
                            <option value="Germany">Germany</option>
                            <option value="Ireland">Ireland</option>
                        </select>
                        <select
                            value={maxBudget}
                            onChange={(e) => setMaxBudget(Number(e.target.value))}
                            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white"
                        >
                            <option value={0}>Any Total Cost</option>
                            <option value={2000000}>Under ₹20L</option>
                            <option value={4000000}>Under ₹40L</option>
                            <option value={5000000}>Under ₹50L</option>
                        </select>
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as any)}
                            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white"
                        >
                            <option value="cost_asc">Lowest Cost First</option>
                            <option value="cost_desc">Highest Cost First</option>
                            <option value="duration_asc">Shortest Duration</option>
                        </select>
                        <button
                            type="button"
                            onClick={() => runAiUniversitySearch(query, countryFilter, profile)}
                            disabled={searchingAi}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-xs font-bold shadow-md shadow-purple-500/20 hover:opacity-95 disabled:opacity-50 cursor-pointer"
                        >
                            {searchingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                            <span>{searchingAi ? "Searching AI..." : "AI Search"}</span>
                        </button>
                    </div>
                </div>

                {aiError && <p className="text-[11px] font-medium text-amber-700">{aiError}</p>}
            </div>

            {/* Shortlist Quick Summary Bar */}
            {shortlistedCourses.length > 0 && (
                <div className="bg-gradient-to-r from-purple-50 to-indigo-50/70 border border-purple-200/80 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-purple-950">
                        <strong>{shortlistedCourses.length} University Shortlisted</strong>{" "}
                        <span className="text-purple-700">
                            ({shortlistedCourses.map((c) => c.university).slice(0, 3).join(", ")}
                            {shortlistedCourses.length > 3 ? "…" : ""})
                        </span>
                    </div>
                    <Link
                        href="/ai-dashboard/funding"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-purple-200 text-xs font-bold text-[#6605c7] hover:bg-purple-50 shadow-xs"
                    >
                        <span>Plan Funding & EMI</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                </div>
            )}

            {/* Side-by-Side Compare Strip */}
            {comparedCourses.length > 0 && (
                <div className="bg-white rounded-2xl border border-purple-200/80 shadow-xs p-5 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                            <Scale className="w-4 h-4 text-[#6605c7]" />
                            <h3 className="text-xs font-bold uppercase tracking-wider text-purple-700">
                                Side-by-Side Comparison ({comparedCourses.length}/3)
                            </h3>
                        </div>
                        <div className="flex items-center gap-3">
                            {comparedCourses.length >= 2 && (
                                <button
                                    type="button"
                                    onClick={handleAiCompare}
                                    disabled={comparingAi}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-[11px] font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    {comparingAi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                    <span>{comparingAi ? "Analyzing..." : "AI Compare"}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    setCompareIds([]);
                                    setAiCompareResult(null);
                                }}
                                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                                Clear Compare
                            </button>
                        </div>
                    </div>
                    {aiCompareResult && (
                        <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 leading-relaxed">
                            <strong className="text-indigo-700">AI Comparison Insight:</strong> {aiCompareResult}
                        </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {comparedCourses.map((c) => {
                            const total = c.tuitionInr + c.livingCostInr;
                            const gap = calculateFundingGap(
                                total,
                                profile?.familyContributionInr || 0,
                                confirmedScholarshipsInr
                            );
                            const emi = calculateEmi(gap, 10.5, 120, 0, false);
                            return (
                                <div key={c.id} className="p-4 rounded-xl bg-purple-50/40 border border-purple-200/70 space-y-1.5 text-xs">
                                    <p className="font-bold text-slate-900">{c.university}</p>
                                    <p className="text-slate-600">{c.course} ({c.country}) · {c.durationMonths} mo</p>
                                    <p className="font-bold text-purple-800 tabular-nums">
                                        Total: ₹{total.toLocaleString("en-IN")}
                                    </p>
                                    <p className="text-[11px] text-slate-600 tabular-nums">
                                        Est. Loan Gap: <strong>₹{gap.toLocaleString("en-IN")}</strong> · EMI ~₹{emi.monthlyEmiInr.toLocaleString("en-IN")}/mo
                                    </p>
                                    <p className="text-[11px] text-slate-500">{c.requirements}</p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Results Grid */}
            {searchingAi ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="h-64 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
                    ))}
                </div>
            ) : filteredCourses.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center space-y-3">
                    <GraduationCap className="w-10 h-10 text-slate-300 mx-auto" />
                    <div>
                        <p className="text-sm font-bold text-slate-800">No universities loaded yet</p>
                        <p className="text-xs text-slate-500 mt-1">Click AI Search to discover programs tailored to your profile.</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => runAiUniversitySearch(query, countryFilter, profile)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-xs font-bold cursor-pointer"
                    >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Run Live AI Search</span>
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredCourses.map((c) => {
                        const isSaved = shortlistedCourses.some((s) => s.id === c.id);
                        const isCompared = compareIds.includes(c.id);
                        const totalCost = c.tuitionInr + c.livingCostInr;
                        const loanGap = calculateFundingGap(
                            totalCost,
                            profile?.familyContributionInr || 0,
                            confirmedScholarshipsInr
                        );
                        const estEmi = calculateEmi(loanGap, 10.5, 120, 0, false);
                        const hasBudget = (profile?.budgetInr || 0) > 0;
                        const withinBudget = hasBudget && totalCost <= (profile?.budgetInr || 0);

                        return (
                            <div
                                key={c.id}
                                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-purple-200 transition-all"
                            >
                                <div className="space-y-2.5">
                                    <div className="flex items-start justify-between gap-2">
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                                            {c.country} · {c.durationMonths} mo
                                        </span>
                                        <span className="text-[10px] font-semibold text-purple-600">
                                            Live AI · {c.dateChecked}
                                        </span>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900">{c.university}</h3>
                                        <p className="text-xs font-semibold text-[#6605c7]">{c.course}</p>
                                    </div>
                                    {hasBudget && (
                                        <span
                                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${withinBudget
                                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                : "bg-amber-50 text-amber-800 border border-amber-200"
                                                }`}
                                        >
                                            {withinBudget
                                                ? "Within Your Budget"
                                                : `₹${(totalCost - (profile?.budgetInr || 0)).toLocaleString("en-IN")} Over Budget`}
                                        </span>
                                    )}
                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1 text-xs">
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Est. Tuition + Living</span>
                                            <span className="font-bold text-slate-900 tabular-nums">₹{totalCost.toLocaleString("en-IN")}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Est. Loan Needed</span>
                                            <span className="font-bold text-purple-700 tabular-nums">₹{loanGap.toLocaleString("en-IN")}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Est. EMI (10.5% / 10y)</span>
                                            <span className="font-bold text-slate-800 tabular-nums">₹{estEmi.monthlyEmiInr.toLocaleString("en-IN")}/mo</span>
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-600">{c.requirements}</p>
                                </div>

                                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => toggleShortlist(c)}
                                        className={`flex-1 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${isSaved
                                            ? "bg-emerald-600 text-white"
                                            : "bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white shadow-xs"
                                            }`}
                                    >
                                        {isSaved ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                                        <span>{isSaved ? "Shortlisted" : "Save"}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => toggleCompare(c.id)}
                                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${isCompared
                                            ? "bg-purple-50 text-purple-700 border-purple-300"
                                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                                            }`}
                                    >
                                        {isCompared ? "Comparing" : "Compare"}
                                    </button>
                                    <a
                                        href={c.sourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-[#6605c7] hover:bg-slate-50"
                                        title="Official University Source"
                                    >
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
