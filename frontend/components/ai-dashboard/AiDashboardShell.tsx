"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    Sparkles,
    User,
    GraduationCap,
    Award,
    Wallet,
    ShieldCheck,
    ArrowLeft,
} from "lucide-react";

interface AiDashboardShellProps {
    children: React.ReactNode;
    consentGranted?: boolean;
    profilePercent?: number;
}

const NAV_ITEMS = [
    { href: "/ai-dashboard", label: "AI Assistant", icon: Sparkles },
    { href: "/ai-dashboard/profile", label: "My Profile", icon: User },
    { href: "/ai-dashboard/universities", label: "Universities", icon: GraduationCap },
    { href: "/ai-dashboard/scholarships", label: "Scholarships", icon: Award },
    { href: "/ai-dashboard/funding", label: "Funding Plan", icon: Wallet },
];

export default function AiDashboardShell({
    children,
    consentGranted = false,
    profilePercent,
}: AiDashboardShellProps) {
    const pathname = usePathname();

    return (
        <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans pb-16">
            {/* Top Sticky Header */}
            <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <Link
                            href="/dashboard"
                            className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-all shadow-xs"
                            title="Back to Student Dashboard"
                        >
                            <ArrowLeft className="w-4 h-4" />
                        </Link>
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#6605c7] to-indigo-600 flex items-center justify-center text-white shadow-md shadow-purple-500/20 shrink-0">
                            <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                                    AI Student Planner
                                </h1>
                                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200 tracking-wider">
                                    3-Agent Workspace
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-500 font-medium">
                                University research, scholarship matching & deterministic loan planning
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        {typeof profilePercent === "number" && (
                            <Link
                                href="/ai-dashboard/profile"
                                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                            >
                                <span>Profile:</span>
                                <span className="font-black text-[#6605c7] tabular-nums">{profilePercent}%</span>
                            </Link>
                        )}
                        <Link
                            href="/ai-dashboard/profile#consent"
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${consentGranted
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                                }`}
                        >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{consentGranted ? "DPDP Consent Active" : "Consent Required to Apply"}</span>
                        </Link>
                    </div>
                </div>

                {/* Sub-navigation Tabs */}
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 border-t border-slate-100 flex items-center gap-2 overflow-x-auto py-2">
                    {NAV_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const active = pathname === item.href;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 ${active
                                    ? "bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white shadow-sm shadow-purple-500/20"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                                    }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{item.label}</span>
                            </Link>
                        );
                    })}
                </div>
            </header>

            <main className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-6 space-y-6 animate-fade-in">
                {children}
            </main>
        </div>
    );
}
