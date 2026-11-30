"use client";

import { useState, useEffect, Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import Link from "next/link";
import { supportApi, blogApi } from "@/lib/api";

interface NavItemProps {
    icon: string;
    label: string;
    path: string;
    active: boolean;
    expanded: boolean;
    badge?: number | string;
    onClick?: () => void;
}

const NavItem = ({ icon, label, path, active, expanded, badge, onClick }: NavItemProps) => {
    return (
        <Link
            href={path}
            onClick={onClick}
            title={label}
            className={`w-full text-left px-3 py-2 rounded-xl flex items-center gap-3 transition-colors text-sm font-semibold ${active
                ? "bg-indigo-500/10 text-indigo-400 font-bold"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
        >
            <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                <span className={`material-symbols-outlined text-[18px] ${active ? "text-indigo-400" : "text-slate-400"}`}>
                    {icon}
                </span>
            </div>
            <span
                className={`flex-1 transition-all duration-200 whitespace-nowrap truncate ${expanded ? "opacity-100" : "opacity-0 w-0 group-hover/sidebar:opacity-100 group-hover/sidebar:w-auto"
                    }`}
            >
                {label}
            </span>
            {(typeof badge === "number" ? badge > 0 : !!badge) && (
                <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold shrink-0 transition-opacity duration-200 ${active ? "bg-indigo-500 text-white" : "bg-slate-700 text-slate-300"
                        } ${expanded ? "inline-flex" : "hidden group-hover/sidebar:inline-flex"}`}
                >
                    {typeof badge === "number" && badge > 99 ? "99+" : badge}
                </span>
            )}
        </Link>
    );
};

function SidebarNav({
    expanded,
    openTicketsCount,
    blogsCount,
    onNavigate,
}: {
    expanded: boolean;
    openTicketsCount: number;
    blogsCount: number;
    onNavigate?: () => void;
}) {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const action = searchParams?.get("action");

    const sections = [
        {
            title: "Operations",
            items: [
                {
                    icon: "space_dashboard",
                    label: "IT Overview",
                    path: "/it",
                    active: pathname === "/it",
                },
                {
                    icon: "confirmation_number",
                    label: "Support Tickets",
                    path: "/it/tickets",
                    badge: openTicketsCount,
                    active: pathname.startsWith("/it/tickets"),
                },
            ],
        },
        {
            title: "Content & CMS",
            items: [
                {
                    icon: "newspaper",
                    label: "Blog CMS",
                    path: "/it/blogs",
                    badge: blogsCount,
                    active: pathname === "/it/blogs" && action !== "create",
                },
                {
                    icon: "edit_square",
                    label: "Create Blog Post",
                    path: "/it/blogs?action=create",
                    active: pathname.startsWith("/it/blogs") && (action === "create" || pathname === "/it/blogs/create"),
                },
            ],
        },
    ];

    return (
        <nav className="flex-1 px-2 py-4 space-y-0.5 overflow-y-auto custom-scrollbar">
            {sections.map((section, idx) => (
                <div key={section.title}>
                    <div
                        className={`px-3 ${idx === 0 ? "mt-1" : "mt-6"} mb-2 text-[11px] font-semibold text-slate-500 uppercase tracking-widest leading-none whitespace-nowrap transition-all duration-300 ${expanded ? "opacity-100" : "opacity-0 group-hover/sidebar:opacity-100"
                            }`}
                    >
                        {section.title}
                    </div>
                    <div className="space-y-0.5">
                        {section.items.map((item) => (
                            <NavItem
                                key={item.path}
                                {...item}
                                expanded={expanded}
                                onClick={onNavigate}
                            />
                        ))}
                    </div>
                </div>
            ))}
        </nav>
    );
}

export default function ITLayout({ children }: { children: React.ReactNode }) {
    const { user, isAuthenticated, isLoading, logout } = useAuth();
    const { settings: siteSettings } = useSiteSettings();
    const router = useRouter();
    const pathname = usePathname();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const [openTicketsCount, setOpenTicketsCount] = useState(0);
    const [blogsCount, setBlogsCount] = useState(0);

    const isItAuthorized = Boolean(
        user &&
        (user.role === "it" ||
            user.role === "it_admin" ||
            user.role === "admin" ||
            user.role === "super_admin")
    );

    // Route guard: Redirect unauthorized visitors to /it/login
    useEffect(() => {
        if (!isLoading && pathname !== "/it/login") {
            if (!isAuthenticated || !isItAuthorized) {
                router.replace("/it/login");
            }
        }
    }, [isLoading, isAuthenticated, isItAuthorized, router, pathname]);

    useEffect(() => {
        if (!isLoading && isAuthenticated && isItAuthorized) {
            supportApi.getTickets()
                .then((res: any) => {
                    const list = res.data || [];
                    const open = list.filter((t: any) => t.status === "open" || t.status === "in_progress").length;
                    setOpenTicketsCount(open);
                })
                .catch(() => { });

            blogApi.getAll(1, 100)
                .then((res: any) => {
                    setBlogsCount(res?.pagination?.total ?? (res.data || []).length);
                })
                .catch(() => { });
        }
    }, [isLoading, isAuthenticated, isItAuthorized]);

    // If on IT login page, render clean login view without the dashboard shell
    if (pathname === "/it/login") {
        return <>{children}</>;
    }

    if (isLoading || (!isAuthenticated || !isItAuthorized)) {
        return (
            <div className="h-screen flex items-center justify-center bg-[#f8f9ff] bg-mesh-gradient">
                <div className="w-12 h-12 border-4 border-[#6605c7]/20 border-t-[#6605c7] rounded-full animate-spin" />
            </div>
        );
    }

    const displayUser = user || { firstName: "IT", lastName: "Member", email: "it@vidyaloans.com", role: "it" };

    const handleSignOut = async () => {
        await logout();
        if (typeof window !== "undefined") {
            localStorage.removeItem("itUserEmail");
            localStorage.removeItem("itUserId");
            localStorage.removeItem("itAuthUser");
        }
        router.replace("/it/login");
    };

    return (
        <div className="min-h-screen flex bg-[#f8f9ff] font-sans relative overflow-x-hidden bg-mesh-gradient text-slate-900">
            {/* Ambient Background Glows */}
            <div className="fixed -top-32 -left-32 w-96 h-96 bg-[#6605c7]/10 rounded-full blur-[100px] pointer-events-none z-0" />
            <div className="fixed top-1/3 -right-32 w-96 h-96 bg-amber-400/10 rounded-full blur-[100px] pointer-events-none z-0" />
            <div className="fixed -bottom-32 left-1/3 w-96 h-96 bg-indigo-500/10 rounded-full blur-[100px] pointer-events-none z-0" />

            {/* Mobile Backdrop */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Sidebar — Admin / Analyst / Marketing UI Style */}
            <aside
                className={`fixed inset-y-0 left-0 z-50 bg-[#0f172a] text-slate-300 flex flex-col py-0 px-0
                    shadow-xl border-r border-slate-800 group/sidebar
                    transition-all duration-300 ease-in-out overflow-hidden
                    ${sidebarOpen ? "w-[240px] translate-x-0" : "w-[68px] lg:translate-x-0 -translate-x-full hover:w-[240px]"}`}
            >
                {/* Header Logo */}
                <div className="h-14 px-4 flex items-center border-b border-slate-800 flex-shrink-0 gap-2.5">
                    <img
                        src={siteSettings?.logoLightUrl || "/images/vidyaloans-logo-transparent.png"}
                        alt={`${siteSettings?.siteName || "VidyaLoans"} Logo`}
                        className="w-7 h-7 object-contain flex-shrink-0"
                    />
                    <span
                        className={`font-semibold text-[14px] text-white tracking-wide whitespace-nowrap transition-all duration-300 ${sidebarOpen ? "opacity-100" : "opacity-0 w-0 group-hover/sidebar:opacity-100 group-hover/sidebar:w-auto"
                            }`}
                    >
                        {siteSettings?.siteName || "VidyaLoans"}<span className="text-indigo-400"> IT</span>
                    </span>
                </div>

                {/* Navigation */}
                <Suspense fallback={<div className="flex-1 px-2 py-4" />}>
                    <SidebarNav
                        expanded={sidebarOpen}
                        openTicketsCount={openTicketsCount}
                        blogsCount={blogsCount}
                        onNavigate={() => setSidebarOpen(false)}
                    />
                </Suspense>

                {/* Avatar + Sign-out Footer */}
                <div className="p-4 border-t border-slate-800 bg-slate-900/50 flex-shrink-0">
                    <div className="flex items-center gap-3 mb-3 p-1">
                        <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 font-bold text-xs flex items-center justify-center flex-shrink-0">
                            {displayUser.firstName ? displayUser.firstName[0].toUpperCase() : "I"}
                        </div>
                        <div
                            className={`min-w-0 flex-1 transition-opacity duration-300 ${sidebarOpen ? "opacity-100" : "opacity-0 w-0 group-hover/sidebar:opacity-100 group-hover/sidebar:w-auto"
                                }`}
                        >
                            <p className="text-[12px] font-medium text-slate-200 truncate">
                                {displayUser.firstName} {displayUser.lastName || ""}
                            </p>
                            <p className="text-[10px] text-indigo-400 font-mono truncate">IT Operations</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleSignOut}
                        className={`w-full px-3 py-2 rounded bg-slate-800 hover:bg-rose-500/10 hover:text-rose-400 text-slate-300 border border-slate-700 hover:border-rose-500/30 transition-all text-[11px] font-semibold flex items-center justify-center gap-2 cursor-pointer ${sidebarOpen ? "opacity-100" : "opacity-0 group-hover/sidebar:opacity-100"
                            }`}
                        title="Sign Out"
                    >
                        <span className="material-symbols-outlined text-[16px]">logout</span>
                        <span className={`whitespace-nowrap ${sidebarOpen ? "inline" : "hidden group-hover/sidebar:inline"}`}>
                            Sign Out
                        </span>
                    </button>
                </div>
            </aside>

            {/* Main Content Area */}
            <div className={`flex-1 transition-all duration-300 ${sidebarOpen ? "lg:ml-[240px]" : "lg:ml-[68px]"} min-h-screen relative z-10 flex flex-col`}>
                {/* Top Navigation Bar */}
                <header className="sticky top-0 z-40 bg-white/75 backdrop-blur-xl border-b border-purple-100/60 px-4 sm:px-6 py-3.5 flex items-center justify-between shadow-[0_2px_15px_rgba(102,5,199,0.02)]">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setSidebarOpen((o) => !o)}
                            className="lg:hidden w-9 h-9 rounded-xl bg-white border border-slate-200/80 text-slate-600 hover:text-slate-900 flex items-center justify-center shadow-2xs cursor-pointer"
                            aria-label="Toggle Menu"
                        >
                            <span className="material-symbols-outlined text-[20px]">menu</span>
                        </button>
                        {/* <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-[11px] font-bold uppercase tracking-wider shadow-2xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            System Operational
                        </div> */}
                        <span className="hidden sm:inline-block text-xs text-slate-300 font-medium">&bull;</span>
                        <span className="hidden sm:inline-block text-xs font-semibold text-slate-600">
                            IT Operations Command Center
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        {/* <Link
                            href="/"
                            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-purple-100 hover:bg-purple-50/50 text-slate-600 hover:text-[#6605c7] text-xs font-semibold transition-all"
                            title="View Public Site"
                        >
                            <span className="material-symbols-outlined text-[16px]">public</span>
                            <span>Public Site</span>
                        </Link> */}

                        <div className="flex items-center gap-2.5 bg-white/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-purple-500/10 shadow-[0_4px_16px_rgba(102,5,199,0.06)] shrink-0 select-none">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#6605c7] to-indigo-600 text-white font-extrabold text-[11px] flex items-center justify-center shadow-2xs">
                                {(displayUser.firstName || "I")[0].toUpperCase()}
                            </div>
                            <span className="text-xs font-bold text-slate-800">
                                {displayUser.firstName} {displayUser.lastName || ""}
                            </span>
                        </div>
                    </div>
                </header>

                <main id="main-content" tabIndex={-1} className="flex-1 p-6 md:p-8 focus:outline-none">
                    {children}
                </main>
            </div>
        </div>
    );
}
