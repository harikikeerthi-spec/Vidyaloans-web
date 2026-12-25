"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { aiApi } from "@/lib/api";
import AiDashboardShell from "@/components/ai-dashboard/AiDashboardShell";
import {
    loadStudentDashboardState,
    SAMPLE_SCHOLARSHIPS,
    DEFAULT_LENDER_RULES,
    calculateFundingGap,
    calculateEmi,
    findScholarships,
    matchLenders,
    computeProfileCompletion,
    StudentAiProfile,
    UniversityCourseRecord,
    ConsentRecord,
} from "@/lib/ai-dashboard/engine";
import {
    Sparkles,
    Send,
    GraduationCap,
    Award,
    Wallet,
    AlertTriangle,
    ArrowRight,
    Bot,
    User,
    ShieldAlert,
    PhoneCall,
} from "lucide-react";

interface ChatMessage {
    id: string;
    role: "user" | "assistant";
    agentName?: "University Research Agent" | "Scholarship & Cost Agent" | "Education Loan Agent" | "Advisor Handoff";
    content: string;
    bullets?: string[];
    toolsUsed?: string[];
    disclaimer?: string;
    ctaHref?: string;
    ctaLabel?: string;
}

export default function AiDashboardHubPage() {
    const { user } = useAuth();
    const userId = user?.id || "guest";
    const defaultName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();

    const [mounted, setMounted] = useState(false);
    const [profile, setProfile] = useState<StudentAiProfile | null>(null);
    const [shortlistedCourses, setShortlistedCourses] = useState<UniversityCourseRecord[]>([]);
    const [selectedScholarshipIds, setSelectedScholarshipIds] = useState<string[]>([]);
    const [consent, setConsent] = useState<ConsentRecord | null>(null);

    const [input, setInput] = useState("");
    const [thinking, setThinking] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([
        {
            id: "welcome",
            role: "assistant",
            agentName: "University Research Agent",
            content:
                "Ask me anything about shortlisting universities, finding scholarships, or planning your education loan. All numbers are calculated deterministically by code—never guessed.",
            bullets: [
                "Try: \"Find MS Computer Science universities under ₹50L\"",
                "Try: \"What scholarships match my profile?\"",
                "Try: \"Calculate my funding gap and EMI for 10 years\"",
            ],
            disclaimer:
                "Safety Notice: I never guarantee admission, scholarship awards, or loan approval. Always verify final terms with official portals or a human advisor.",
        },
    ]);

    useEffect(() => {
        const state = loadStudentDashboardState(userId, defaultName);
        setProfile(state.profile);
        setShortlistedCourses(state.shortlistedCourses || []);
        setSelectedScholarshipIds(state.selectedScholarshipIds);
        setConsent(state.consent);
        setMounted(true);
    }, [userId, defaultName]);

    const completion = useMemo(
        () => (profile ? computeProfileCompletion(profile) : { percent: 0, missing: [] }),
        [profile]
    );

    const confirmedScholarshipsInr = useMemo(
        () =>
            SAMPLE_SCHOLARSHIPS.filter((s) => selectedScholarshipIds.includes(s.id)).reduce(
                (sum, s) => sum + s.amountInr,
                0
            ),
        [selectedScholarshipIds]
    );

    const effectiveTotalCost = useMemo(() => {
        if (shortlistedCourses.length > 0) {
            const first = shortlistedCourses[0];
            return first.tuitionInr + first.livingCostInr;
        }
        return profile?.budgetInr || 0;
    }, [shortlistedCourses, profile]);

    const fundingGap = useMemo(
        () =>
            calculateFundingGap(
                effectiveTotalCost,
                profile?.familyContributionInr || 0,
                confirmedScholarshipsInr
            ),
        [effectiveTotalCost, profile, confirmedScholarshipsInr]
    );

    const estEmi = useMemo(
        () => calculateEmi(fundingGap, 10.5, 120, 0, false),
        [fundingGap]
    );

    const runAgentQuery = async (queryText: string) => {
        const q = queryText.trim();
        if (!q || !profile) return;

        const userMsg: ChatMessage = {
            id: `u-${Date.now()}`,
            role: "user",
            content: q,
        };
        setMessages((prev) => [...prev, userMsg]);
        setInput("");
        setThinking(true);

        const lower = q.toLowerCase();
        let reply: ChatMessage;

        try {
            if (lower.includes("compare") && shortlistedCourses.length >= 2) {
                const shortlistPayload = shortlistedCourses.map((c) => ({
                    name: c.university,
                    course: c.course,
                }));
                let aiSummary = "";
                const tools = ["compare_shortlist (AI)", "calculate_funding_gap (code)"];
                try {
                    const aiRes: any = await aiApi.compareShortlist(shortlistPayload, {
                        gpa: profile.marks || undefined,
                        bachelors: profile.course || undefined,
                    });
                    aiSummary = aiRes?.summary || aiRes?.comparison || aiRes?.analysis || aiRes?.message || "";
                } catch {
                    // Fallback to deterministic comparison
                }
                reply = {
                    id: `a-${Date.now()}`,
                    role: "assistant",
                    agentName: "University Research Agent",
                    content: aiSummary || `Compared your ${shortlistedCourses.length} shortlisted universities:`,
                    bullets: shortlistedCourses.map((c) => {
                        const total = c.tuitionInr + c.livingCostInr;
                        const gap = calculateFundingGap(total, profile.familyContributionInr || 0, confirmedScholarshipsInr);
                        return `${c.university} (${c.country}) — Total ₹${total.toLocaleString("en-IN")} · Funding Gap ₹${gap.toLocaleString("en-IN")}`;
                    }),
                    toolsUsed: tools,
                    disclaimer: "Admission and final costs are subject to official university confirmation.",
                    ctaHref: "/ai-dashboard/universities",
                    ctaLabel: "Open Side-by-Side Compare",
                };
            } else if (lower.includes("scholarship") || lower.includes("grant") || lower.includes("fellowship")) {
                const matches = findScholarships(profile);
                const tools = ["find_scholarships (code)"];
                let aiCourseTip = "";
                try {
                    const aiRes: any = await aiApi.searchAdvice(
                        `scholarships for ${profile.course || "masters"} in ${profile.country || "abroad"}`,
                        "course",
                        { country: profile.country }
                    );
                    const first = (aiRes?.results || [])[0];
                    if (first) {
                        tools.push("search_advice (AI)");
                        aiCourseTip = `AI Insight: ${first.name || first.title || first.university || ""} ${first.description ? `— ${first.description}` : ""}`.trim();
                    }
                } catch {
                    // Ignore AI fallback failure
                }
                reply = {
                    id: `a-${Date.now()}`,
                    role: "assistant",
                    agentName: "Scholarship & Cost Agent",
                    content:
                        matches.length > 0
                            ? `Found ${matches.length} possible scholarship match(es) for ${profile.country || "Global"} (checked 2026-12-01):`
                            : "No direct scholarship matches found for your current country filter. Check with an advisor for institution-specific waivers.",
                    bullets: [
                        ...matches.slice(0, 4).map((s) => `${s.name} — ${s.amountLabel} (Deadline: ${s.deadline})`),
                        ...(aiCourseTip ? [aiCourseTip] : []),
                    ],
                    toolsUsed: tools,
                    disclaimer:
                        "Scholarships are competitive and never guaranteed. Confirm eligibility on the official scholarship website.",
                    ctaHref: "/ai-dashboard/scholarships",
                    ctaLabel: "Open Scholarships Page",
                };
            } else if (
                lower.includes("loan") ||
                lower.includes("emi") ||
                lower.includes("gap") ||
                lower.includes("lender") ||
                lower.includes("funding") ||
                lower.includes("eligib")
            ) {
                if (effectiveTotalCost <= 0) {
                    reply = {
                        id: `a-${Date.now()}`,
                        role: "assistant",
                        agentName: "Advisor Handoff",
                        content:
                            "Your total course cost / budget is missing, so I cannot calculate your funding gap or EMI accurately instead of guessing.",
                        bullets: [
                            "Save your target budget in My Profile, OR",
                            "Shortlist a university course so I can use its tuition + living cost.",
                        ],
                        toolsUsed: ["calculate_funding_gap (blocked: missing cost)"],
                        ctaHref: "/ai-dashboard/profile",
                        ctaLabel: "Complete My Profile",
                    };
                } else {
                    const lenders = matchLenders(fundingGap, profile, DEFAULT_LENDER_RULES);
                    const fitting = lenders.filter((l) => l.fits);
                    const tools = ["calculate_funding_gap (code)", "calculate_emi (code)", "match_lenders (rules)"];
                    let aiEligSummary = "";
                    try {
                        const eligRes: any = await aiApi.loanEligibility({
                            loanAmount: fundingGap,
                            country: profile.country || "USA",
                            course: profile.course || "Master's",
                            coApplicantIncome: profile.coApplicantIncomeInr || 1200000,
                            hasCollateral: profile.hasCollateral,
                        });
                        if (eligRes?.summary || eligRes?.recommendation || eligRes?.eligibilityStatus) {
                            tools.push("loan_eligibility (AI)");
                            aiEligSummary = `AI Eligibility Assessment: ${eligRes.summary || eligRes.recommendation || eligRes.eligibilityStatus}`;
                        }
                    } catch {
                        // Deterministic calculations still succeed
                    }
                    reply = {
                        id: `a-${Date.now()}`,
                        role: "assistant",
                        agentName: "Education Loan Agent",
                        content: `Deterministic Funding Calculation: Total Cost ₹${effectiveTotalCost.toLocaleString("en-IN")} − Family ₹${(profile.familyContributionInr || 0).toLocaleString("en-IN")} − Scholarships ₹${confirmedScholarshipsInr.toLocaleString("en-IN")} = Funding Gap ₹${fundingGap.toLocaleString("en-IN")}.`,
                        bullets: [
                            `Estimated EMI (at 10.5% p.a. for 120 months, no study moratorium): ₹${estEmi.monthlyEmiInr.toLocaleString("en-IN")}/month`,
                            `${fitting.length} of ${lenders.length} lender rule(s) fit your profile (rules checked 2026-12-01).`,
                            ...fitting.slice(0, 2).map((l) => `${l.lender}: ${l.rateMin}%–${l.rateMax}% (${l.interestMethod})`),
                            ...(aiEligSummary ? [aiEligSummary] : []),
                        ],
                        toolsUsed: tools,
                        disclaimer:
                            "Lenders treat study-period interest differently and final approval depends on underwriting. Never guaranteed.",
                        ctaHref: "/ai-dashboard/funding",
                        ctaLabel: "Open Funding & EMI Planner",
                    };
                }
            } else {
                const tools = ["search_advice (AI)"];
                let aiResults: string[] = [];
                try {
                    const aiRes: any = await aiApi.searchAdvice(
                        q || profile.course || "Computer Science",
                        "university",
                        { country: profile.country || undefined, degree: "Master's" }
                    );
                    const items = aiRes?.results || aiRes?.universities || [];
                    if (Array.isArray(items) && items.length > 0) {
                        aiResults = items.slice(0, 5).map((u: any) => {
                            const name = u.name || u.university || u.title || "University";
                            const loc = u.country || u.location || profile.country || "";
                            const desc = u.description || u.course || "";
                            return `${name}${loc ? ` (${loc})` : ""}${desc ? ` — ${desc}` : ""}`;
                        });
                    }
                } catch {
                    // Handled below
                }

                reply = {
                    id: `a-${Date.now()}`,
                    role: "assistant",
                    agentName: "University Research Agent",
                    content:
                        aiResults.length > 0
                            ? `Live AI university recommendations for ${profile.country || "your target"}:`
                            : "Could not fetch live AI university results right now. Please try again or open the Universities page.",
                    bullets: aiResults,
                    toolsUsed: tools,
                    disclaimer:
                        "Admission is never guaranteed. Verify entry requirements and fees on the university's official page.",
                    ctaHref: "/ai-dashboard/universities",
                    ctaLabel: "Explore & Compare Universities",
                };
            }
        } finally {
            setThinking(false);
        }

        setMessages((prev) => [...prev, reply]);
    };

    if (!mounted) {
        return (
            <AiDashboardShell>
                <div className="h-64 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
            </AiDashboardShell>
        );
    }

    return (
        <AiDashboardShell
            consentGranted={Boolean(consent?.granted)}
            profilePercent={completion.percent}
        >
            {/* Missing Profile / Safety Banner */}
            {completion.missing.length > 0 && (
                <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                            <p className="text-xs font-bold text-amber-900">
                                Complete your profile for accurate agent results ({completion.percent}% done)
                            </p>
                            <p className="text-[11px] text-amber-800/80 mt-0.5">
                                Missing: {completion.missing.join(", ")}
                            </p>
                        </div>
                    </div>
                    <Link
                        href="/ai-dashboard/profile"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shrink-0"
                    >
                        <span>Complete Profile</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                </div>
            )}

            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Link
                    href="/ai-dashboard/universities"
                    className="bg-white p-5 rounded-2xl border border-purple-200/80 bg-gradient-to-br from-white to-purple-50/30 shadow-xs hover:border-purple-300 transition-all"
                >
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-purple-700">My Shortlist</span>
                        <div className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center text-purple-700">
                            <GraduationCap className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-purple-900 tabular-nums">{shortlistedCourses.length}</div>
                    <p className="text-[11px] text-purple-700/80 mt-1 font-medium">
                        {shortlistedCourses[0]?.university || "Save universities to compare"}
                    </p>
                </Link>

                <Link
                    href="/ai-dashboard/scholarships"
                    className="bg-white p-5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/30 shadow-xs hover:border-emerald-300 transition-all"
                >
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Scholarships</span>
                        <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700">
                            <Award className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-emerald-900 tabular-nums">
                        ₹{confirmedScholarshipsInr.toLocaleString("en-IN")}
                    </div>
                    <p className="text-[11px] text-emerald-700/80 mt-1 font-medium">
                        {selectedScholarshipIds.length} scholarship(s) selected
                    </p>
                </Link>

                <Link
                    href="/ai-dashboard/funding"
                    className="bg-white p-5 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white to-amber-50/30 shadow-xs hover:border-amber-300 transition-all"
                >
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Funding Gap</span>
                        <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-700">
                            <Wallet className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-amber-800 tabular-nums">
                        ₹{fundingGap.toLocaleString("en-IN")}
                    </div>
                    <p className="text-[11px] text-amber-700/80 mt-1 font-medium">
                        Total ₹{effectiveTotalCost.toLocaleString("en-IN")} − Family ₹{(profile?.familyContributionInr || 0).toLocaleString("en-IN")}
                    </p>
                </Link>

                <Link
                    href="/ai-dashboard/funding"
                    className="bg-white p-5 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white to-indigo-50/30 shadow-xs hover:border-indigo-300 transition-all"
                >
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">Est. Monthly EMI</span>
                        <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-700">
                            <Sparkles className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-indigo-900 tabular-nums">
                        ₹{estEmi.monthlyEmiInr.toLocaleString("en-IN")}
                    </div>
                    <p className="text-[11px] text-indigo-700/80 mt-1 font-medium">10.5% p.a. · 120 months</p>
                </Link>
            </div>

            {/* Unified 3-Agent AI Assistant + Side Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
                    <div className="px-6 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#6605c7] to-indigo-600 text-white flex items-center justify-center">
                                <Bot className="w-4 h-4" />
                            </div>
                            <div>
                                <h2 className="text-sm font-bold text-slate-900">Unified 3-Agent Assistant</h2>
                                <p className="text-[11px] text-slate-500">Routes automatically to Research, Scholarship, or Loan Agent</p>
                            </div>
                        </div>
                        <Link
                            href="/contact"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                            <PhoneCall className="w-3.5 h-3.5 text-[#6605c7]" />
                            <span>Talk to Human Advisor</span>
                        </Link>
                    </div>

                    {/* Messages */}
                    <div className="p-6 space-y-4 max-h-[440px] overflow-y-auto">
                        {messages.map((m) => (
                            <div key={m.id} className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                                {m.role === "assistant" && (
                                    <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 mt-0.5">
                                        <Bot className="w-4 h-4" />
                                    </div>
                                )}
                                <div
                                    className={`max-w-[85%] rounded-2xl p-4 text-xs space-y-2 ${m.role === "user"
                                        ? "bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white"
                                        : "bg-slate-50 border border-slate-200/80 text-slate-800"
                                        }`}
                                >
                                    {m.agentName && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                                                {m.agentName}
                                            </span>
                                            {m.toolsUsed?.map((tool) => (
                                                <span
                                                    key={tool}
                                                    className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200"
                                                >
                                                    {tool}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <p className="font-medium leading-relaxed">{m.content}</p>
                                    {m.bullets && m.bullets.length > 0 && (
                                        <ul className="space-y-1 pl-4 list-disc text-slate-700">
                                            {m.bullets.map((b, i) => (
                                                <li key={i}>{b}</li>
                                            ))}
                                        </ul>
                                    )}
                                    {m.disclaimer && (
                                        <div className="flex items-start gap-1.5 pt-2 border-t border-slate-200/80 text-[11px] text-slate-500">
                                            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                            <span>{m.disclaimer}</span>
                                        </div>
                                    )}
                                    {m.ctaHref && m.ctaLabel && (
                                        <div className="pt-1">
                                            <Link
                                                href={m.ctaHref}
                                                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6605c7] hover:underline"
                                            >
                                                <span>{m.ctaLabel}</span>
                                                <ArrowRight className="w-3.5 h-3.5" />
                                            </Link>
                                        </div>
                                    )}
                                </div>
                                {m.role === "user" && (
                                    <div className="w-8 h-8 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                                        <User className="w-4 h-4" />
                                    </div>
                                )}
                            </div>
                        ))}
                        {thinking && (
                            <div className="text-xs text-slate-500 font-medium animate-pulse">
                                Running agent tools & deterministic calculations...
                            </div>
                        )}
                    </div>

                    {/* Quick Prompt Chips & Input */}
                    <div className="p-4 border-t border-slate-200/80 bg-white space-y-3">
                        <div className="flex flex-wrap gap-2">
                            {[
                                "Find universities for my profile",
                                "Find matching scholarships",
                                "Calculate my funding gap & EMI",
                            ].map((prompt) => (
                                <button
                                    key={prompt}
                                    type="button"
                                    onClick={() => runAgentQuery(prompt)}
                                    className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                >
                                    {prompt}
                                </button>
                            ))}
                        </div>
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                runAgentQuery(input);
                            }}
                            className="flex items-center gap-2"
                        >
                            <input
                                type="text"
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                placeholder="Ask about universities, scholarships, funding gap, or lender rules..."
                                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                            />
                            <button
                                type="submit"
                                disabled={!input.trim() || thinking}
                                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white text-xs font-bold shadow-md shadow-purple-500/20 hover:opacity-95 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Send className="w-3.5 h-3.5" />
                                <span>Ask</span>
                            </button>
                        </form>
                    </div>
                </div>

                {/* Right Column: Safety & Quick Links */}
                <div className="lg:col-span-4 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            DPDP Act 2023 & Safety Guardrails
                        </h3>
                        <ul className="space-y-2 text-xs text-slate-600">
                            <li className="flex items-start gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-600 mt-1.5 shrink-0" />
                                <span>All EMI and funding gap numbers are computed in code—AI only explains results.</span>
                            </li>
                            <li className="flex items-start gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-600 mt-1.5 shrink-0" />
                                <span>No student details are shared with any lender without explicit consent.</span>
                            </li>
                            <li className="flex items-start gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-600 mt-1.5 shrink-0" />
                                <span>Your profile and shortlist are isolated to your account session.</span>
                            </li>
                        </ul>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Your Shortlisted Courses
                        </h3>
                        {shortlistedCourses.length === 0 ? (
                            <div className="text-xs text-slate-500 py-4 text-center space-y-2">
                                <p>No universities shortlisted yet.</p>
                                <Link
                                    href="/ai-dashboard/universities"
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#6605c7] hover:underline"
                                >
                                    <span>Browse Universities</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                </Link>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {shortlistedCourses.map((c) => (
                                    <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                                        <p className="text-xs font-bold text-slate-900">{c.university}</p>
                                        <p className="text-[11px] text-slate-600">{c.course} · {c.country}</p>
                                        <p className="text-[11px] font-bold text-purple-700 mt-1 tabular-nums">
                                            Est. ₹{(c.tuitionInr + c.livingCostInr).toLocaleString("en-IN")}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </AiDashboardShell>
    );
}
