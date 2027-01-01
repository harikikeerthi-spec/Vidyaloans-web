"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useRouter, usePathname } from "next/navigation";
import { authApi, referenceApi } from "@/lib/api";

interface DynamicPartner {
    slug: string;
    name: string;
    rate: string;
    initials: string;
    color: string;
    bgColor: string;
    logo?: string;
}

const DEFAULT_PARTNERS: DynamicPartner[] = [
    { slug: "auxilo", name: "Auxilo Finserve", rate: "10.25% p.a.", initials: "AX", color: "text-blue-600", bgColor: "bg-blue-500/10", logo: "/banks/auxilo.png" },
    { slug: "poonawalla", name: "Poonawalla Fincorp", rate: "10.25% p.a.", initials: "PF", color: "text-orange-600", bgColor: "bg-orange-500/10", logo: "/banks/poonawalla.jpg" },
    { slug: "avanse", name: "Avanse Financial", rate: "10.25% p.a.", initials: "AV", color: "text-green-600", bgColor: "bg-green-500/10", logo: "/banks/avanse.png" },
    { slug: "credila", name: "Credila (HDFC)", rate: "10.25% p.a.", initials: "CR", color: "text-indigo-600", bgColor: "bg-indigo-500/10", logo: "/banks/credila.png" },
    { slug: "idfc", name: "IDFC First Bank", rate: "10.25% p.a.", initials: "IF", color: "text-red-600", bgColor: "bg-red-500/10", logo: "/banks/idfc.png" },
];

const COLOR_CYCLE = [
    { color: "text-red-600", bgColor: "bg-red-500/10" },
    { color: "text-blue-600", bgColor: "bg-blue-500/10" },
    { color: "text-green-600", bgColor: "bg-green-500/10" },
    { color: "text-indigo-600", bgColor: "bg-indigo-500/10" },
    { color: "text-orange-600", bgColor: "bg-orange-500/10" },
    { color: "text-purple-600", bgColor: "bg-purple-500/10" },
];

export default function Navbar({ hideMegaMenu = false, compact = false }: { hideMegaMenu?: boolean; compact?: boolean } = {}) {
    const { user, isAuthenticated, logout } = useAuth();
    const { settings } = useSiteSettings();
    const router = useRouter();
    const pathname = usePathname();
    const isMentorPortal = hideMegaMenu || pathname === "/mentor" || pathname?.startsWith("/mentor/");
    const [scrolled, setScrolled] = useState(false);
    const [profileOpen, setProfileOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [hasApplied, setHasApplied] = useState<boolean>(() => {
        if (typeof window === 'undefined') return false;
        try {
            if (localStorage.getItem('has_applied_loan')) {
                localStorage.removeItem('has_applied_loan');
            }
            const raw = localStorage.getItem('recent_application_submitted');
            if (raw) {
                const parsed = JSON.parse(raw);
                if ((parsed.userId === user?.id || (user?.email && parsed.email === user.email)) && Date.now() - (parsed.timestamp || 0) < 2592000000) return true;
            }
        } catch { }
        return false;
    });
    const profileRef = useRef<HTMLDivElement>(null);
    const navRef = useRef<HTMLDivElement>(null);
    const [lendingPartners, setLendingPartners] = useState<DynamicPartner[]>(DEFAULT_PARTNERS);
    const [activeDesktopMenu, setActiveDesktopMenu] = useState<string | null>(null);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (navRef.current && !navRef.current.contains(e.target as Node)) {
                setActiveDesktopMenu(null);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setActiveDesktopMenu(null);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, []);

    useEffect(() => {
        let isMounted = true;
        const fetchPartners = async () => {
            try {
                type BankItem = {
                    shortName?: string;
                    name?: string;
                    interestRateMin?: number | string;
                    logoUrl?: string;
                    logo?: string;
                };
                const res = (await referenceApi.getBanks()) as { data?: BankItem[] } | BankItem[];
                const list = Array.isArray(res) ? res : (res?.data || []);
                if (Array.isArray(list) && list.length > 0 && isMounted) {
                    const mapped: DynamicPartner[] = list.map((b: BankItem, idx: number) => {
                        const style = COLOR_CYCLE[idx % COLOR_CYCLE.length];
                        const rateStr = b.interestRateMin ? `${b.interestRateMin}% p.a.` : "10.25% p.a.";
                        const slug = (b.shortName || b.name?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bank").toLowerCase();
                        const initials = (b.shortName ? b.shortName.slice(0, 2) : b.name?.slice(0, 2) || "BK").toUpperCase();
                        return {
                            slug,
                            name: b.name || "Partner Bank",
                            rate: rateStr,
                            initials,
                            color: style.color,
                            bgColor: style.bgColor,
                            logo: b.logoUrl || b.logo || (slug ? `/banks/${slug}.png` : undefined)
                        };
                    });
                    setLendingPartners(mapped);
                }
            } catch (err) {
                console.error("Failed to load dynamic bank partners in Navbar:", err);
            }
        };

        fetchPartners();
        return () => { isMounted = false; };
    }, []);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 50);
        window.addEventListener("scroll", onScroll);
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
                setProfileOpen(false);
            }
        };
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, []);

    const isUserDetailsPage = pathname === "/user-details";
    const isIncompleteStudent = Boolean(
        isAuthenticated &&
        user &&
        user.role !== "admin" &&
        user.role !== "super_admin" &&
        user.role !== "staff" &&
        user.role !== "staff_admin" &&
        user.role !== "bank" &&
        user.role !== "partner_bank" &&
        user.role !== "agent" &&
        user.role !== "partner_agent" &&
        user.role !== "it" &&
        user.role !== "analyst" &&
        user.role !== "marketing" &&
        !(user.firstName?.trim() && user.lastName?.trim() && user.phoneNumber?.trim() && user.dateOfBirth?.trim())
    );

    type UserWithExtras = NonNullable<typeof user> & {
        applications?: unknown[];
        loanApplications?: unknown[];
        family?: unknown;
        aadhaarOriginalName?: string;
        nameAsInAadhaar?: string;
    };

    const userAny = user as UserWithExtras | null;
    const hasUserApps = Boolean(
        (userAny?.applications && userAny.applications.length > 0) ||
        (userAny?.loanApplications && userAny.loanApplications.length > 0)
    );

    useEffect(() => {
        if (!isAuthenticated || !user?.id || isUserDetailsPage || isIncompleteStudent) {
            return;
        }

        let cancelled = false;
        const checkApplication = async () => {
            let hasRecentLocal = false;
            try {
                if (localStorage.getItem('has_applied_loan')) {
                    localStorage.removeItem('has_applied_loan');
                }
                const raw = localStorage.getItem('recent_application_submitted');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if ((parsed.userId === user.id || (user.email && parsed.email === user.email)) && (Date.now() - (parsed.timestamp || 0)) < 2592000000) {
                        hasRecentLocal = true;
                    }
                }
            } catch { }

            if (!cancelled && hasRecentLocal) setHasApplied(true);

            try {
                const res = (await authApi.getDashboardData(user.id)) as { data?: { applications?: unknown[] } };
                const apps = res?.data?.applications || [];
                const isApplied = apps.length > 0 || hasRecentLocal || hasUserApps;
                if (!cancelled) setHasApplied(isApplied);
            } catch (err) {
                console.error("Navbar failed to check application status:", err);
                if (!cancelled) setHasApplied(hasRecentLocal || hasUserApps);
            }
        };
        void checkApplication();

        const handleDataChange = () => { void checkApplication(); };
        window.addEventListener('dashboard-data-changed', handleDataChange);
        return () => {
            cancelled = true;
            window.removeEventListener('dashboard-data-changed', handleDataChange);
        };
    }, [isAuthenticated, user?.id, user?.email, hasUserApps, isUserDetailsPage, isIncompleteStudent]);

    const effectiveHasApplied = isAuthenticated ? (hasApplied || hasUserApps) : false;

    const handleLogout = () => {
        logout();
        router.push("/login");
    };

    const rawFamily = userAny?.family;
    const parsedFamily = typeof rawFamily === 'string' ? (() => { try { return JSON.parse(rawFamily); } catch { return {}; } })() : (rawFamily || {});

    const displayName = user
        ? (
            parsedFamily.identityAnchorName ||
            user.passportOriginalName ||
            user.nameAsInPassport ||
            parsedFamily.passportOriginalName ||
            userAny?.aadhaarOriginalName ||
            userAny?.nameAsInAadhaar ||
            parsedFamily.aadhaarOriginalName ||
            (user.firstName && user.lastName
                ? `${user.firstName} ${user.lastName}`
                : user.firstName || user.email?.split('@')[0])
        )
        : "";

    const userInitials = (() => {
        if (!displayName) return (user?.email?.[0]?.toUpperCase() || "U");
        const clean = displayName.replace(/^(mr|ms|mrs|dr|shri)\.?\s+/i, '').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    })();

    return (
        <nav
            id="mainNav"
            className={`fixed top-0 w-full px-6 flex justify-center items-center z-50 transition-all duration-500 ${compact
                ? "h-[60px] py-0 bg-white/95 backdrop-blur-xl border-b border-[#E8E5F8]"
                : scrolled
                    ? "py-6 bg-white/90 backdrop-blur-xl border-b border-black/5 shadow-[0_4px_20px_rgba(0,0,0,0.05)] !py-4"
                    : "py-6 bg-transparent"
                }`}
        >
            <div className="w-full max-w-7xl flex justify-between items-center">
                {/* Logo */}
                <div className="flex items-center gap-8 lg:gap-12">
                    <Link href={isUserDetailsPage || isIncompleteStudent ? "/user-details" : "/"} className="flex items-center gap-2 group cursor-pointer relative z-10">
                        <Image
                            src={settings?.logoLightUrl || "/images/vidyaloans-logo-transparent.png"}
                            alt={`${settings?.siteName || "VidyaLoans"} Logo`}
                            width={40}
                            height={40}
                            className="w-10 h-10 object-contain drop-shadow-sm"
                            priority
                        />
                        <span className="font-bold text-2xl tracking-tight font-display transition-colors duration-500 text-[#1a1626]">
                            {settings?.siteName || "VidyaLoans"}
                        </span>
                    </Link>

                    {/* Desktop Nav Links */}
                    {isUserDetailsPage || isIncompleteStudent ? (
                        <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-purple-700 bg-purple-50 px-3.5 py-1.5 rounded-full border border-purple-100">
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">badge</span>
                            <span>Profile Setup In Progress</span>
                        </div>
                    ) : isMentorPortal ? (
                        <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-purple-700 bg-white/70 backdrop-blur-sm px-3.5 py-1.5 rounded-full border border-purple-200/80 shadow-2xs">
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">school</span>
                            <span>Mentor Portal</span>
                        </div>
                    ) : (
                        <div ref={navRef} className="hidden lg:flex items-center gap-1">
                            {/* Loans Mega Menu */}
                            <div className="group/nav relative px-3 py-4">
                                <button
                                    type="button"
                                    onClick={() => setActiveDesktopMenu(m => m === 'loans' ? null : 'loans')}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            setActiveDesktopMenu(m => m === 'loans' ? null : 'loans');
                                        } else if (e.key === 'Escape') {
                                            setActiveDesktopMenu(null);
                                        }
                                    }}
                                    aria-expanded={activeDesktopMenu === 'loans'}
                                    aria-haspopup="true"
                                    className="nav-link flex items-center gap-1 text-[13px] font-semibold uppercase tracking-wider transition-colors duration-500 text-[#190f23]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] rounded-md px-1 py-0.5"
                                >
                                    Loans
                                    {/* <span className="material-symbols-outlined text-sm" aria-hidden="true">expand_more</span> */}
                                </button>
                                <div className={`absolute top-full left-0 w-[850px] pt-4 transition-all duration-300 ease-out z-50 ${activeDesktopMenu === 'loans' ? 'opacity-100 visible translate-y-0' : 'opacity-0 invisible translate-y-2 group-hover/nav:opacity-100 group-hover/nav:visible group-hover/nav:translate-y-0 focus-within:opacity-100 focus-within:visible focus-within:translate-y-0'}`}>
                                    <div className="bg-white/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-xl p-6">
                                        <div className="grid grid-cols-3 gap-6">
                                            {/* Column 1: Calculators */}
                                            <div>
                                                <div className="text-[11px] font-bold uppercase tracking-widest text-gray-600 mb-4 pl-3">Calculators</div>
                                                <NavItem href="/emi" icon="calculate" title="EMI Calculator" desc="Plan your monthly repayments" />
                                                <NavItem href="/loan-eligibility" icon="smart_toy" title="Eligibility Checker" desc="Check your approval chances" color="text-blue-500" comingSoon />
                                            </div>

                                            {/* Column 2: Compare & Apply */}
                                            <div className="flex flex-col justify-between">
                                                <div>
                                                    <div className="text-[11px] font-bold uppercase tracking-widest text-gray-600 mb-4 pl-3">Compare & Apply</div>
                                                    <NavItem href="/compare-loans" icon="compare" title="Compare Loans" desc="Find the best interest rates" color="text-orange-500" />
                                                    <NavItem href="/bank-reviews" icon="rate_review" title="Bank Reviews" desc="Real feedback from students" color="text-green-500" />
                                                </div>
                                                <Link href="/apply-loan" className="mt-4 flex items-center justify-center w-full py-2.5 bg-gradient-to-r from-primary to-purple-600 text-white text-[11px] font-bold uppercase tracking-widest rounded-lg hover:opacity-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
                                                    Apply Now <span className="material-symbols-outlined text-xs ml-1" aria-hidden="true">arrow_forward</span>
                                                </Link>
                                            </div>

                                            {/* Column 3: Our Lending Partners */}
                                            <div className="bg-gray-50/80 -mr-6 -my-6 p-6 border-l border-gray-100 rounded-r-3xl flex flex-col justify-between max-h-[420px] overflow-y-auto no-scrollbar">
                                                <div>
                                                    <div className="flex items-center justify-between mb-4 pl-3 pr-2">
                                                        <div className="text-[11px] font-bold uppercase tracking-widest text-gray-600">Our Lending Partners</div>
                                                        {/* <span className="text-[10px] font-black text-[#6605c7] bg-purple-50 px-2 py-0.5 rounded-full border border-purple-100">
                                                            {lendingPartners.length} Partners
                                                        </span> */}
                                                    </div>
                                                    <div className="space-y-1">
                                                        {lendingPartners.map((p) => (
                                                            <PartnerItem
                                                                key={p.slug}
                                                                href={`/bank/${p.slug}`}
                                                                initials={p.initials}
                                                                name={p.name}
                                                                rate={p.rate}
                                                                color={p.color}
                                                                bgColor={p.bgColor}
                                                                logo={p.logo}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Services Mega Menu */}
                            <div className="group/nav relative px-3 py-4">
                                <button
                                    type="button"
                                    onClick={() => setActiveDesktopMenu(m => m === 'services' ? null : 'services')}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            setActiveDesktopMenu(m => m === 'services' ? null : 'services');
                                        } else if (e.key === 'Escape') {
                                            setActiveDesktopMenu(null);
                                        }
                                    }}
                                    aria-expanded={activeDesktopMenu === 'services'}
                                    aria-haspopup="true"
                                    className="nav-link flex items-center gap-1 text-[13px] font-semibold uppercase tracking-wider transition-colors duration-500 text-[#190f23]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] rounded-md px-1 py-0.5"
                                >
                                    Services
                                    {/* <span className="material-symbols-outlined text-sm" aria-hidden="true">expand_more</span> */}
                                </button>
                                <div className={`absolute top-full left-0 w-[850px] pt-4 transition-all duration-300 ease-out z-50 ${activeDesktopMenu === 'services' ? 'opacity-100 visible translate-y-0' : 'opacity-0 invisible translate-y-2 group-hover/nav:opacity-100 group-hover/nav:visible group-hover/nav:translate-y-0 focus-within:opacity-100 focus-within:visible focus-within:translate-y-0'}`}>
                                    <div className="bg-white/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-xl p-8">
                                        <div className="grid grid-cols-3 gap-8">
                                            <div>
                                                <div className="text-[11px] font-bold uppercase tracking-widest text-[#6605c7] mb-4 border-b border-primary/10 pb-2">Planning</div>
                                                <NavItem href="/onboarding" icon="rocket_launch" title="Get Started" desc="Personalized loan journey" />
                                                <NavItem href="/repayment-stress" icon="monitoring" title="Stress Simulator" desc="Test repayment scenarios" />
                                                <NavItem href="/grade-converter" icon="grade" title="Grade Converter" desc="Convert GPA to percentage" />
                                            </div>
                                            <div>
                                                <div className="text-[11px] font-bold uppercase tracking-widest text-pink-600 mb-4 border-b border-pink-500/10 pb-2">Application</div>
                                                <NavItem href="/sop-writer" icon="auto_fix_high" title="AI SOP Writer" desc="Generate statements instantly" color="text-pink-500" />
                                                <NavItem href="/sop-analyzer" icon="analytics" title="SOP Analyser" desc="Analyze your existing SOP" color="text-pink-500" />
                                                <NavItem href="/admit-predictor" icon="insights" title="Admit Predictor" desc="Chance of acceptance" color="text-pink-500" />
                                            </div>
                                            <div>
                                                <div className="text-[11px] font-bold uppercase tracking-widest text-purple-600 mb-4 border-b border-purple-500/10 pb-2">Research</div>
                                                <NavItem href="/compare-universities" icon="school" title="Compare Universities" desc="Find your best fit" color="text-purple-500" />
                                                <NavItem href="/search-universities" icon="verified" title="Insights" desc="ROI & Data intelligence" color="text-purple-600 font-black" />
                                                <div className="px-3 opacity-50">
                                                    <div className="flex items-center gap-2 mt-4">
                                                        <span className="material-symbols-outlined text-sm text-gray-500" aria-hidden="true">paid</span>
                                                        <span className="text-[10px] font-bold uppercase text-gray-600">Scholarships</span>
                                                        <span className="text-[8px] bg-gray-100 text-gray-600 px-1 py-0.5 rounded">SOON</span>
                                                    </div>
                                                    <div className="flex items-center gap-2 mt-4">
                                                        <span className="material-symbols-outlined text-sm text-gray-500" aria-hidden="true">record_voice_over</span>
                                                        <span className="text-[10px] font-bold uppercase text-gray-600">Visa Interview Prep</span>
                                                        <span className="text-[8px] bg-gray-100 text-gray-600 px-1 py-0.5 rounded">SOON</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Community */}
                            <div className="group/nav relative px-3 py-4">
                                <button
                                    type="button"
                                    onClick={() => setActiveDesktopMenu(m => m === 'community' ? null : 'community')}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            setActiveDesktopMenu(m => m === 'community' ? null : 'community');
                                        } else if (e.key === 'Escape') {
                                            setActiveDesktopMenu(null);
                                        }
                                    }}
                                    aria-expanded={activeDesktopMenu === 'community'}
                                    aria-haspopup="true"
                                    className="nav-link flex items-center gap-1 text-[13px] font-semibold uppercase tracking-wider transition-colors duration-500 text-[#190f23]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] rounded-md px-1 py-0.5"
                                >
                                    Community
                                    {/* <span className="material-symbols-outlined text-sm" aria-hidden="true">expand_more</span> */}
                                </button>
                                <div className={`absolute top-full left-0 w-[500px] pt-4 transition-all duration-300 ease-out z-50 ${activeDesktopMenu === 'community' ? 'opacity-100 visible translate-y-0' : 'opacity-0 invisible translate-y-2 group-hover/nav:opacity-100 group-hover/nav:visible group-hover/nav:translate-y-0 focus-within:opacity-100 focus-within:visible focus-within:translate-y-0'}`}>
                                    <div className="bg-white/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-xl overflow-hidden">
                                        <div className="grid grid-cols-5 h-full">
                                            <div className="col-span-2 bg-gradient-to-br from-primary to-purple-800 p-6 flex flex-col justify-between">
                                                <div>
                                                    <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center text-white mb-4">
                                                        <span className="material-symbols-outlined text-xl" aria-hidden="true">groups</span>
                                                    </div>
                                                    <div className="text-white font-display text-lg font-bold mb-2">Join the Club</div>
                                                    <p className="text-blue-100 text-[11px] leading-relaxed">Connect with 10k+ students worldwide.</p>
                                                </div>
                                                <Link href="/community" className="mt-6 px-4 py-2.5 bg-white text-[#6605c7] rounded-xl text-[10px] font-bold text-center hover:bg-gray-50 uppercase tracking-wider focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
                                                    Join Community
                                                </Link>
                                            </div>
                                            <div className="col-span-3 p-6 flex flex-col gap-2">
                                                <NavItem href="/community/discussions" icon="forum" title="Discussions" desc="Ask questions, get answers" color="text-yellow-500" />
                                                <Link href="/connected" target="_blank" rel="noopener noreferrer" className="flex items-start gap-3 p-3 rounded-xl hover:bg-gray-50 transition-all group/item focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
                                                    <div className="w-9 h-9 rounded-lg bg-current/5 flex items-center justify-center text-orange-600 transition-all">
                                                        <span className="material-symbols-outlined text-lg" aria-hidden="true">handshake</span>
                                                    </div>
                                                    <div>
                                                        <div className="font-semibold text-gray-900 text-[13px] group-hover/item:text-[#6605c7] transition-colors flex items-center gap-1">
                                                            connectED <span className="material-symbols-outlined text-[10px]" aria-hidden="true">open_in_new</span>
                                                        </div>
                                                        <div className="text-[11px] text-gray-600 leading-tight mt-0.5">Exclusive offline community</div>
                                                    </div>
                                                </Link>
                                                <NavItem href="/blog" icon="article" title="Blogs" desc="Latest news and guides" color="text-blue-500" />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <Link href="/about-us" className={`nav-link px-3 py-4 text-[13px] font-semibold uppercase tracking-wider transition-colors duration-500 text-[#190f23]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] rounded-md`}>Company</Link>
                        </div>
                    )}
                </div>

                {/* Right side */}
                <div className="flex items-center gap-4">
                    {isMentorPortal ? null : !isAuthenticated ? (
                        <div className="flex items-center gap-3">
                            <Link
                                href="/login"
                                className="px-5 py-2.5 text-[11px] font-bold bg-white text-[#6605c7] border border-gray-200 rounded-xl shadow-[0_4px_0_#e2e8f0] hover:-translate-y-0.5 hover:shadow-[0_5px_0_#cbd5e1] active:translate-y-0.5 active:shadow-none transition-all uppercase tracking-wider cursor-pointer"
                            >
                                Login
                            </Link>
                            <Link
                                href="/apply-loan"
                                className="hidden lg:flex items-center justify-center px-5 py-2.5 bg-gradient-to-r from-[#7c3aed] via-[#a855f7] to-[#f43f5e] text-white text-[11px] font-bold uppercase tracking-wider rounded-xl shadow-[0_4px_0_#4c1d95] hover:shadow-[0_8px_20px_rgba(124,58,237,0.35),0_6px_0_#4c1d95] border-t border-white/20 translate-y-0 hover:-translate-y-1 hover:brightness-105 active:translate-y-0.5 active:shadow-none transition-all duration-150 ease-out cursor-pointer"
                            >
                                Apply Now
                            </Link>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3 bg-white/40 backdrop-blur-md p-1.5 rounded-full border border-purple-500/10 shadow-[0_8px_32px_rgba(102,5,199,0.08)] shrink-0 select-none">
                            {/* 3D Profile Pill Button */}
                            <div className="relative" ref={profileRef}>
                                <button
                                    onClick={() => setProfileOpen((p) => !p)}
                                    className={`relative flex items-center gap-2.5 px-4 py-2 rounded-full border transition-all duration-150 ease-out select-none group cursor-pointer ${profileOpen
                                        ? "bg-[#f4ebff] border-[#6605c7]/30 shadow-inner translate-y-0.5 scale-[0.98]"
                                        : "bg-white border-gray-200 shadow-[0_4px_0_#cbd5e1] translate-y-0 hover:-translate-y-1 hover:shadow-[0_5px_0_#cbd5e1] hover:border-[#6605c7]/20 active:translate-y-0.5 active:shadow-none"
                                        }`}
                                >
                                    <div className={`w-8 h-8 rounded-full text-white flex items-center justify-center font-bold text-xs shadow-md transition-all duration-300 ${profileOpen
                                        ? "bg-gradient-to-tr from-[#6605c7] to-[#8b24e5] scale-110 shadow-purple-500/30"
                                        : "bg-gradient-to-tr from-[#6605c7] via-[#a855f7] to-[#fbbf24] shadow-purple-500/10 group-hover:rotate-12 group-hover:scale-110"
                                        }`}>
                                        {userInitials}
                                    </div>
                                    <span className={`text-xs font-extrabold tracking-tight transition-colors duration-150 ${profileOpen ? "text-[#6605c7]" : "text-gray-800"
                                        }`}>
                                        {displayName && displayName.length > 15 ? `${displayName.substring(0, 12)}...` : displayName || "User"}
                                    </span>
                                </button>

                                {profileOpen && (
                                    <div className="absolute top-16 right-0 bg-white rounded-2xl shadow-2xl border border-gray-200 z-50 w-64 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                                        <div className="p-4 border-b border-gray-200 bg-gradient-to-r from-primary/5 to-purple-500/5">
                                            <p className="text-[10px] uppercase tracking-wider text-gray-500 font-bold mb-1">Logged in as</p>
                                            <p className="text-sm font-bold text-gray-900 truncate">{user?.email}</p>
                                        </div>
                                        <div className="py-2">
                                            {isUserDetailsPage || isIncompleteStudent ? (
                                                <ProfileDropItem href="/user-details" icon="info" label="Complete Profile" iconClass="text-yellow-500" />
                                            ) : (
                                                <>
                                                    <ProfileDropItem
                                                        href={user?.role === 'bank' || user?.role === 'partner_bank' ? "/bank/dashboard" : "/dashboard"}
                                                        icon="dashboard"
                                                        label="Dashboard"
                                                        iconClass="text-[#6605c7]"
                                                    />
                                                    <ProfileDropItem href="/support-tickets" icon="confirmation_number" label="Support Tickets" iconClass="text-indigo-500" />
                                                    <ProfileDropItem href="/referral" icon="redeem" label="Refer & Earn" iconClass="text-pink-500" comingSoon />
                                                    <ProfileDropItem href="/profile" icon="person" label="My Profile" iconClass="text-[#6605c7]" />
                                                    {!(user?.firstName && user?.lastName && user?.phoneNumber && user?.dateOfBirth) && (
                                                        <ProfileDropItem href="/user-details" icon="info" label="Complete Profile" iconClass="text-yellow-500" />
                                                    )}
                                                </>
                                            )}
                                        </div>
                                        <div className="border-t border-gray-200 p-2">
                                            <button
                                                onClick={handleLogout}
                                                className="flex items-center justify-center gap-2 w-full px-4 py-2 text-xs font-bold text-white bg-red-500 hover:bg-red-600 rounded-xl transition-colors uppercase tracking-wider border-0 cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-sm" aria-hidden="true">logout</span>
                                                Sign Out
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* 3D Apply Now Button */}
                            {!effectiveHasApplied && !isUserDetailsPage && !isIncompleteStudent && (
                                <Link
                                    href="/apply-loan"
                                    className="relative px-5 py-2.5 bg-gradient-to-r from-[#7c3aed] via-[#a855f7] to-[#f43f5e] text-white text-[11px] font-extrabold uppercase tracking-widest rounded-full shadow-[0_4px_0_#4c1d95] hover:shadow-[0_8px_20px_rgba(124,58,237,0.35),0_6px_0_#4c1d95] border-t border-white/20 translate-y-0 hover:-translate-y-1 hover:brightness-105 active:translate-y-0.5 active:shadow-none transition-all duration-150 ease-out cursor-pointer select-none"
                                >
                                    Apply Now
                                </Link>
                            )}
                        </div>
                    )}

                    {/* Mobile hamburger */}
                    <button
                        className={`lg:hidden w-9 h-9 rounded-full flex items-center justify-center transition-colors bg-[#190f23]/5 text-[#190f23]`}
                        onClick={() => setMobileOpen((o) => !o)}
                        aria-label={mobileOpen ? "Close menu" : "Open menu"}
                        aria-expanded={mobileOpen}
                    >
                        <span className="material-symbols-outlined text-xl" aria-hidden="true">{mobileOpen ? "close" : "menu"}</span>
                    </button>
                </div>
            </div>

            {/* Mobile menu panel */}
            {mobileOpen && (
                <div className="lg:hidden bg-white border-b border-gray-200 px-4 pt-3 pb-6 flex flex-col gap-2">
                    {isUserDetailsPage || isIncompleteStudent ? (
                        <>
                            <div className="py-2.5 text-xs font-semibold text-purple-700 bg-purple-50 px-3.5 rounded-lg border border-purple-100 mb-1">
                                Complete your profile details to unlock all services
                            </div>
                            <button onClick={handleLogout} className="text-left text-red-500 font-bold text-sm py-2">Sign Out</button>
                        </>
                    ) : isMentorPortal ? (
                        <>
                            <MobileLink href="/" label="Home" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/community/mentors" label="Public Mentors" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/community/discussions" label="Community Forum" onClick={() => setMobileOpen(false)} />
                        </>
                    ) : (
                        <>
                            <MobileLink href="/" label="Home" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/registration" label="Free Counselling Form" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/emi" label="EMI Calculator" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/compare-loans" label="Compare Loans" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/community" label="Community" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/blog" label="Blog" onClick={() => setMobileOpen(false)} />
                            <MobileLink href="/sop-writer" label="AI Tools" onClick={() => setMobileOpen(false)} />
                            {isAuthenticated ? (
                                <>
                                    <MobileLink
                                        href={user?.role === 'bank' || user?.role === 'partner_bank' ? "/bank/dashboard" : "/dashboard"}
                                        label="Dashboard"
                                        onClick={() => setMobileOpen(false)}
                                    />
                                    <MobileLink href="/support-tickets" label="Support Tickets" onClick={() => setMobileOpen(false)} />
                                    <button onClick={handleLogout} className="text-left text-red-500 font-bold text-sm">Sign Out</button>
                                </>
                            ) : (
                                <MobileLink href="/login" label="Login" onClick={() => setMobileOpen(false)} />
                            )}
                        </>
                    )}
                </div>
            )}
        </nav>
    );
}

function NavItem({ href, icon, title, desc, color = "text-[#6605c7]", comingSoon }: {
    href: string; icon: string; title: string; desc: string; color?: string; comingSoon?: boolean;
}) {
    if (comingSoon) {
        return (
            <div
                aria-disabled="true"
                title="Feature Coming Soon"
                className="flex items-start gap-3 p-3 rounded-xl opacity-60 cursor-not-allowed select-none"
            >
                <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                    <span className="material-symbols-outlined text-lg" aria-hidden="true">{icon}</span>
                </div>
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-gray-700 text-[13px]">{title}</span>
                        <span className="text-[9px] font-extrabold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200/90 px-1.5 py-0.5 rounded-full shrink-0">
                            Coming Soon
                        </span>
                    </div>
                    <div className="text-[11px] text-gray-500 leading-tight mt-0.5">{desc}</div>
                </div>
            </div>
        );
    }

    return (
        <Link href={href} className="flex items-start gap-3 p-3 rounded-xl hover:bg-gray-50 transition-all group/item focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
            <div className={`w-9 h-9 rounded-lg bg-current/5 flex items-center justify-center ${color} transition-all`}>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">{icon}</span>
            </div>
            <div>
                <div className={`font-semibold text-gray-900 text-[13px] group-hover/item:text-[#6605c7] transition-colors`}>{title}</div>
                <div className="text-[11px] text-gray-600 leading-tight mt-0.5">{desc}</div>
            </div>
        </Link>
    );
}

function ProfileDropItem({ href, icon, label, iconClass, comingSoon }: {
    href: string; icon: string; label: string; iconClass?: string; comingSoon?: boolean;
}) {
    return (
        <Link
            href={comingSoon ? "#" : href}
            onClick={(e) => { if (comingSoon) e.preventDefault(); }}
            className={`flex items-center justify-between px-4 py-2.5 text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] ${comingSoon
                ? "text-gray-500 bg-gray-50/50 cursor-not-allowed select-none"
                : "text-gray-700 hover:bg-gray-50"
                }`}
            title={comingSoon ? "Locked — Feature Coming Soon" : undefined}
        >
            <div className="flex items-center gap-3">
                <span className={`material-symbols-outlined text-lg ${comingSoon ? "text-gray-500" : iconClass}`} aria-hidden="true">{icon}</span>
                <span className="font-medium">{label}</span>
            </div>
            {comingSoon && (
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-700 bg-amber-50 border border-amber-200/90 px-2 py-0.5 rounded-full uppercase tracking-wider shadow-xs">
                    <span className="material-symbols-outlined text-[11px] text-amber-600" aria-hidden="true">lock</span>
                    Locked
                </span>
            )}
        </Link>
    );
}

function MobileLink({ href, label, onClick }: { href: string; label: string; onClick: () => void }) {
    return (
        <Link href={href} onClick={onClick} className="text-gray-900 font-semibold text-[13px] py-2.5 border-b border-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
            {label}
        </Link>
    );
}

function PartnerItem({ href, initials, name, rate, color, bgColor, logo }: {
    href: string; initials: string; name: string; rate: string; color: string; bgColor: string; logo?: string;
}) {
    const [imgFailed, setImgFailed] = useState(false);

    return (
        <Link href={href} className="flex items-center gap-3 p-2 rounded-lg hover:bg-white transition-all group/partner focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7]">
            <div className={`w-7 h-7 rounded bg-current/5 flex items-center justify-center flex-shrink-0 overflow-hidden ${color} ${bgColor}`}>
                {logo && !imgFailed ? (
                    <img
                        src={logo}
                        alt={name}
                        className="w-full h-full object-contain p-0.5"
                        onError={() => setImgFailed(true)}
                    />
                ) : (
                    <span className={`text-[10px] font-bold`}>{initials}</span>
                )}
            </div>
            <div className="flex-1 min-w-0">
                <div className="text-[12px] font-semibold text-gray-900 group-hover/partner:text-[#6605c7] transition-colors truncate">{name}</div>
                <div className="text-[11px] text-gray-600 font-medium">{rate}</div>
            </div>
        </Link>
    );
}
