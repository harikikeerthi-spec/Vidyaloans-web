"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { blogApi, universityApi } from "@/lib/api";
import { trackLeadConversion } from "@/lib/analytics";
import { parseUTCDate } from "@/lib/utils";
import type { BlogPost } from "@/types";

interface TopicDef {
    key: string;
    name: string;
    icon: string;
    color: string;
    bg: string;
    desc: string;
    subs: string[];
    keywords: string[];
}

const TOPICS: Record<string, TopicDef> = {
    loans: {
        key: "loans",
        name: "Education Loans",
        icon: "₹",
        color: "#6605c7",
        bg: "#efe6ff",
        desc: "Loan types, interest rates, documents, eligibility and the full loan process.",
        subs: ["Loan types", "Interest rates", "Documents", "Eligibility", "Bank vs NBFC", "Loan process"],
        keywords: ["loan", "collateral", "nbfc", "bank", "sanction", "disbursement", "interest rate", "education loan"],
    },
    emi: {
        key: "emi",
        name: "EMI & Repayment",
        icon: "🧾",
        color: "#7c3aed",
        bg: "#f3e8ff",
        desc: "Plan EMIs, pay less interest, save tax under Section 80E and repay from abroad.",
        subs: ["EMI planning", "Paying during studies", "Pre-payment", "Tax benefit"],
        keywords: ["emi", "repay", "repayment", "moratorium", "80e", "prepay", "tax"],
    },
    visa: {
        key: "visa",
        name: "Visa Guidance",
        icon: "✈️",
        color: "#0284c7",
        bg: "#e0f2fe",
        desc: "Visa steps, interview questions, document checklists and proof of funds.",
        subs: ["Interview questions", "Document checklists", "Proof of funds", "Visa rejections", "Visa process"],
        keywords: ["visa", "f-1", "f1", "study permit", "proof of funds", "immigration"],
    },
    uni: {
        key: "uni",
        name: "Universities & Courses",
        icon: "🎓",
        color: "#059669",
        bg: "#dcfce7",
        desc: "Best universities by country, top courses, fees and salary after study.",
        subs: ["By country", "Top courses", "ROI & salary", "Low-cost"],
        keywords: ["universit", "college", "course", "ms ", "mba", "data science", "roi", "tuition"],
    },
    admit: {
        key: "admit",
        name: "Admissions & SOP",
        icon: "📝",
        color: "#0d9488",
        bg: "#ccfbf1",
        desc: "SOP and LOR writing, intakes, application timelines and admit tips.",
        subs: ["SOP & LOR", "Intakes", "Timelines"],
        keywords: ["sop", "lor", "admission", "admit", "intake", "fall", "spring", "timeline"],
    },
    scholar: {
        key: "scholar",
        name: "Scholarships",
        icon: "🏆",
        color: "#ca8a04",
        bg: "#fef9c3",
        desc: "Scholarships by country and university, government schemes and how to apply.",
        subs: ["Country-wise", "Government schemes", "How to apply"],
        keywords: ["scholarship", "fellowship", "grant", "chevening", "fulbright", "funding"],
    },
    exams: {
        key: "exams",
        name: "Exams (IELTS, GRE)",
        icon: "📊",
        color: "#4f46e5",
        bg: "#e0e7ff",
        desc: "Which exam you need, scores required, dates and preparation tips.",
        subs: ["Which exam", "Score needed", "Preparation"],
        keywords: ["ielts", "gre", "toefl", "gmat", "pte", "sat", "exam", "score"],
    },
    country: {
        key: "country",
        name: "Country Guides",
        icon: "🌍",
        color: "#2563eb",
        bg: "#dbeafe",
        desc: "One complete guide per country: cost, visa, jobs and PR.",
        subs: ["USA", "UK", "Canada", "Germany", "Australia", "Ireland"],
        keywords: ["study in ", "country guide", "abroad guide", "living in "],
    },
    money: {
        key: "money",
        name: "Money & Living Abroad",
        icon: "💡",
        color: "#b45309",
        bg: "#fef3c7",
        desc: "Monthly budgets, forex cards, bank accounts, blocked accounts and part-time jobs.",
        subs: ["Budget", "Forex & banking", "Blocked account", "Part-time jobs"],
        keywords: ["forex", "blocked account", "budget", "living", "part-time", "bank account"],
    },
    career: {
        key: "career",
        name: "Jobs & Career",
        icon: "💼",
        color: "#475569",
        bg: "#e2e8f0",
        desc: "Work permits after study, salaries, job search and PR paths.",
        subs: ["Work permits", "Salaries", "PR paths"],
        keywords: ["opt", "stem", "work permit", "salary", "salaries", "job", "career", "post-study"],
    },
    stories: {
        key: "stories",
        name: "Success Stories",
        icon: "🌟",
        color: "#e11d48",
        bg: "#ffe4e6",
        desc: "Real student journeys and loan success stories.",
        subs: ["Loan success", "Student journey", "Repayment"],
        keywords: ["story", "stories", "journey", "success", "testimonial"],
    },
    news: {
        key: "news",
        name: "News & Updates",
        icon: "📢",
        color: "#dc2626",
        bg: "#fee2e2",
        desc: "Visa rule changes, interest rate updates and important deadlines.",
        subs: ["Visa rules", "Interest rates", "Deadlines"],
        keywords: ["news", "update", "rule", "deadline", "policy", "announcement"],
    },
};

const TOPIC_ORDER = Object.keys(TOPICS);
const ROWS_A = ["loans", "visa", "uni", "scholar"];
const ROWS_B = ["country", "stories", "news"];
const COUNTRIES = ["USA", "UK", "Canada", "Germany", "Australia", "Ireland"];

const FAQS = [
    ["How much education loan can I get?", "Most lenders give ₹20 lakh to ₹1.5 crore. Without collateral you can usually get up to ₹75 lakh, depending on your university and co-applicant income."],
    ["Can I get a loan without collateral?", "Yes. NBFCs and some banks give collateral-free loans to students admitted to good universities."],
    ["When do I start paying EMI?", "Usually after your course plus 6 to 12 months. Paying simple interest during studies reduces your total cost."],
    ["Is the loan amount accepted as proof of funds for a visa?", "Yes. A loan sanction letter is accepted as proof of funds by most countries, including the USA, UK and Canada."],
    ["Can I save tax on my education loan?", "Yes. Under Section 80E, the full interest you pay is tax-deductible for up to 8 years."],
];

const FALLBACK_IMAGES = [
    "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=900&q=75",
    "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=900&q=75",
    "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=900&q=75",
    "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=900&q=75",
];

function normalizeSrc(s?: string, index = 0): string {
    const def = FALLBACK_IMAGES[index % FALLBACK_IMAGES.length];
    if (!s) return def;
    const str = String(s).trim();
    if (!str) return def;
    if (/^https?:\/\//i.test(str) || str.startsWith("data:")) return str;
    return str.startsWith("/") ? str : `/${str}`;
}

function resolveTopicKey(post: BlogPost): string {
    const cat = (post.category || "").toLowerCase().trim();
    const tags = (post.tags || []).map((t) => t.toLowerCase()).join(" ");
    const hay = `${cat} ${tags} ${(post.title || "").toLowerCase()}`;

    for (const [key, def] of Object.entries(TOPICS)) {
        if (cat === key || cat === def.name.toLowerCase()) return key;
    }
    for (const [key, def] of Object.entries(TOPICS)) {
        if (def.keywords.some((kw) => hay.includes(kw))) return key;
    }
    return "loans";
}

function postMatchesCountry(post: BlogPost, country: string): boolean {
    if (country === "all") return true;
    const c = country.toLowerCase();
    const hay = `${post.category || ""} ${(post.tags || []).join(" ")} ${post.title || ""} ${post.excerpt || ""}`.toLowerCase();
    if (c === "usa") return /\busa\b|\bunited states\b|\bus\b|\bf-1\b|\bf1\b|\bopt\b|\bstem\b/.test(hay);
    if (c === "uk") return /\buk\b|\bunited kingdom\b|\bbritain\b|\bchevening\b/.test(hay);
    return hay.includes(c);
}

function estimateReadTime(post: BlogPost): number {
    if (typeof post.readTime === "number" && post.readTime > 0) return post.readTime;
    const words = (post.content || post.excerpt || "").replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(3, Math.ceil(words / 200));
}

function formatPostDate(dateStr?: string): string {
    if (!dateStr) return "Recent";
    try {
        return parseUTCDate(dateStr).toLocaleDateString("en-IN", {
            timeZone: "Asia/Kolkata",
            month: "short",
            day: "numeric",
            year: "numeric",
        });
    } catch {
        return "Recent";
    }
}

interface HorizontalRowProps {
    id: string;
    title: string;
    desc: string;
    posts: BlogPost[];
    onViewAll?: () => void;
}

function HorizontalRow({ id, title, desc, posts, onViewAll }: HorizontalRowProps) {
    const stripRef = useRef<HTMLDivElement>(null);
    const [canPrev, setCanPrev] = useState(false);
    const [canNext, setCanNext] = useState(true);

    const updateButtons = () => {
        const el = stripRef.current;
        if (!el) return;
        setCanPrev(el.scrollLeft > 5);
        setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 5);
    };

    useEffect(() => {
        updateButtons();
    }, [posts]);

    if (!posts.length) return null;

    const scrollByDir = (dir: number) => {
        const el = stripRef.current;
        if (!el) return;
        el.scrollBy({ left: dir * el.clientWidth * 0.88, behavior: "smooth" });
    };

    return (
        <section id={id} className="mt-9">
            <div className="flex items-end justify-between gap-3 mb-3">
                <div>
                    <h3 className="text-[19px] font-bold text-[#1a1626] tracking-tight">{title}</h3>
                    <p className="text-[13px] text-[#8e89a0]">{desc}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {onViewAll && (
                        <button
                            type="button"
                            onClick={onViewAll}
                            className="text-[14px] text-[#6605c7] font-semibold hover:underline whitespace-nowrap cursor-pointer"
                        >
                            View all →
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => scrollByDir(-1)}
                        disabled={!canPrev}
                        aria-label="Scroll back"
                        className="hidden md:grid place-items-center w-[38px] h-[38px] rounded-full bg-white border border-[#eeeaf6] text-[17px] text-[#1a1626] hover:border-[#6605c7] hover:text-[#6605c7] disabled:opacity-35 disabled:cursor-default transition-colors cursor-pointer"
                    >
                        ‹
                    </button>
                    <button
                        type="button"
                        onClick={() => scrollByDir(1)}
                        disabled={!canNext}
                        aria-label="Scroll forward"
                        className="hidden md:grid place-items-center w-[38px] h-[38px] rounded-full bg-white border border-[#eeeaf6] text-[17px] text-[#1a1626] hover:border-[#6605c7] hover:text-[#6605c7] disabled:opacity-35 disabled:cursor-default transition-colors cursor-pointer"
                    >
                        ›
                    </button>
                </div>
            </div>

            <div
                ref={stripRef}
                onScroll={updateButtons}
                className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth -mx-4 px-4 pb-3 no-scrollbar"
            >
                {posts.map((post, idx) => (
                    <div key={post.id} className="flex-none w-[74%] md:w-[calc((100%-28px)/3)] lg:w-[calc((100%-42px)/4)] snap-start">
                        <ArticleCard post={post} index={idx} />
                    </div>
                ))}
            </div>
        </section>
    );
}

function ArticleCard({ post, index }: { post: BlogPost; index: number }) {
    const topicKey = resolveTopicKey(post);
    const topic = TOPICS[topicKey] || TOPICS.loans;
    const readMins = estimateReadTime(post);
    const displayTag = post.category || topic.subs[0];

    return (
        <Link
            href={`/blog/${post.slug}`}
            className="group bg-white rounded-[20px] overflow-hidden shadow-[0_4px_16px_rgba(26,22,38,0.06)] hover:-translate-y-1 hover:shadow-[0_14px_30px_rgba(102,5,199,0.14)] transition-all duration-200 flex flex-col h-full border border-[#eeeaf6]/80"
        >
            <div className="h-[165px] relative overflow-hidden bg-[#e9e4f5]">
                <img
                    src={normalizeSrc(post.featuredImage || post.coverImage, index)}
                    alt={post.title}
                    loading="lazy"
                    onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.fallbackApplied) return;
                        img.dataset.fallbackApplied = "1";
                        img.src = FALLBACK_IMAGES[index % FALLBACK_IMAGES.length];
                    }}
                    className="w-full h-full object-cover block group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/35 pointer-events-none" />
                <span
                    className="absolute left-2.5 top-2.5 z-10 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full shadow-xs"
                    style={{ backgroundColor: topic.color }}
                >
                    {topic.name}
                </span>
                <span className="absolute right-2.5 bottom-2.5 z-10 bg-white/95 text-[#1a1626] text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                    {readMins} min
                </span>
            </div>
            <div className="p-4 flex flex-col flex-1">
                <h4 className="text-[15.5px] leading-[1.4] font-semibold text-[#1a1626] group-hover:text-[#6605c7] transition-colors mb-2.5 line-clamp-2">
                    {post.title}
                </h4>
                <div className="mt-auto flex gap-1.5 flex-wrap text-[11.5px] text-[#8e89a0]">
                    {displayTag && (
                        <span className="bg-[#f7f5fc] px-2 py-0.5 rounded-md truncate max-w-[140px]">
                            {displayTag}
                        </span>
                    )}
                    <span className="bg-[#f7f5fc] px-2 py-0.5 rounded-md">
                        {formatPostDate(post.publishedAt || post.createdAt)}
                    </span>
                </div>
            </div>
        </Link>
    );
}

export default function BlogClient() {
    const [blogs, setBlogs] = useState<BlogPost[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [activeCountry, setActiveCountry] = useState<string>("all");
    const [activeTopicKey, setActiveTopicKey] = useState<string | null>(null);
    const [activeSubTopic, setActiveSubTopic] = useState<string>("all");
    const [topicSearch, setTopicSearch] = useState<string>("");

    // Hero Slider state
    const [slideIdx, setSlideIdx] = useState(0);
    const touchStartX = useRef<number | null>(null);
    const touchMoved = useRef(false);

    // Browse by Topic horizontal scroll state
    const topicScrollRef = useRef<HTMLDivElement | null>(null);
    const [isTopicHovered, setIsTopicHovered] = useState(false);

    useEffect(() => {
        if (activeTopicKey || isTopicHovered) return;
        const container = topicScrollRef.current;
        if (!container) return;

        let rafId: number;
        let lastTime = performance.now();
        const step = (now: number) => {
            const dt = now - lastTime;
            lastTime = now;
            if (container.scrollWidth > container.clientWidth) {
                container.scrollLeft += (dt * 0.035);
                if (container.scrollLeft >= container.scrollWidth - container.clientWidth - 1) {
                    container.scrollLeft = 0;
                }
            }
            rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
        return () => cancelAnimationFrame(rafId);
    }, [activeTopicKey, isTopicHovered]);

    // Newsletter state
    const [newsletterEmail, setNewsletterEmail] = useState("");
    const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);
    const [newsletterSuccess, setNewsletterSuccess] = useState(false);
    const [newsletterError, setNewsletterError] = useState<string | null>(null);

    useEffect(() => {
        const loadBlogs = async () => {
            setLoading(true);
            setError(null);
            try {
                const data = (await blogApi.getAll(1, 100)) as {
                    blogs?: BlogPost[];
                    data?: BlogPost[];
                };
                const list = data?.blogs || data?.data || [];
                setBlogs(Array.isArray(list) ? list : []);
            } catch (err: any) {
                console.error("Failed to fetch blogs:", err);
                setError(err?.message || "Could not load blog articles right now.");
            } finally {
                setLoading(false);
            }
        };
        loadBlogs();
    }, []);

    // Sync hash routing (#topic-loans)
    useEffect(() => {
        const syncFromHash = () => {
            const h = window.location.hash.replace(/^#/, "");
            const match = h.match(/^topic-(\w+)$/);
            if (match && TOPICS[match[1]]) {
                setActiveTopicKey(match[1]);
                setActiveSubTopic("all");
                setTopicSearch("");
                window.scrollTo({ top: 0, behavior: "smooth" });
            } else if (!h) {
                setActiveTopicKey(null);
            }
        };
        syncFromHash();
        window.addEventListener("hashchange", syncFromHash);
        return () => window.removeEventListener("hashchange", syncFromHash);
    }, []);

    const openTopic = (key: string) => {
        setActiveTopicKey(key);
        setActiveSubTopic("all");
        setTopicSearch("");
        window.history.pushState(null, "", `#topic-${key}`);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const closeTopic = () => {
        setActiveTopicKey(null);
        window.history.pushState(null, "", "/blog");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const heroSlides = useMemo(() => {
        if (!blogs.length) return [];
        const featured = blogs.filter((b) => b.isFeatured);
        const rest = blogs.filter((b) => !b.isFeatured);
        return [...featured, ...rest].slice(0, 4);
    }, [blogs]);

    useEffect(() => {
        if (heroSlides.length <= 1 || activeTopicKey) return;
        const timer = setInterval(() => {
            setSlideIdx((prev) => (prev + 1) % heroSlides.length);
        }, 5000);
        return () => clearInterval(timer);
    }, [heroSlides.length, activeTopicKey]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (activeTopicKey || heroSlides.length <= 1) return;
            if (e.key === "ArrowLeft") setSlideIdx((p) => (p - 1 + heroSlides.length) % heroSlides.length);
            if (e.key === "ArrowRight") setSlideIdx((p) => (p + 1) % heroSlides.length);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [activeTopicKey, heroSlides.length]);

    const countryFiltered = useMemo(
        () => blogs.filter((b) => postMatchesCountry(b, activeCountry)),
        [blogs, activeCountry],
    );

    const postsByTopic = useMemo(() => {
        const map: Record<string, BlogPost[]> = {};
        for (const key of TOPIC_ORDER) map[key] = [];
        for (const post of blogs) {
            const k = resolveTopicKey(post);
            if (!map[k]) map[k] = [];
            map[k].push(post);
        }
        return map;
    }, [blogs]);

    const mostRead = useMemo(() => {
        return [...blogs]
            .sort((a, b) => (b.views || 0) - (a.views || 0))
            .slice(0, 5);
    }, [blogs]);

    const handleNewsletterSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setNewsletterError(null);
        const cleanEmail = newsletterEmail.trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            setNewsletterError("Please enter a valid email address.");
            return;
        }
        setNewsletterSubmitting(true);
        try {
            const res: any = await universityApi.submitInquiry({
                name: cleanEmail.split("@")[0] || "Newsletter Subscriber",
                email: cleanEmail,
                mobile: "0000000000",
                universityName: "Blog Newsletter Subscription",
                type: "blog_registration",
            });
            if (res && res.success === false) {
                throw new Error(res.message || "Failed to subscribe. Please try again.");
            }
            setNewsletterSuccess(true);
            setNewsletterEmail("");
            trackLeadConversion("blog_newsletter", { email: cleanEmail });
        } catch (err: any) {
            try {
                const fb = await fetch("/api/university-inquiry", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name: cleanEmail.split("@")[0] || "Newsletter Subscriber",
                        email: cleanEmail,
                        mobile: "0000000000",
                        universityName: "Blog Newsletter Subscription",
                        type: "blog_registration",
                    }),
                });
                if (fb.ok) {
                    setNewsletterSuccess(true);
                    setNewsletterEmail("");
                    trackLeadConversion("blog_newsletter", { email: cleanEmail });
                    return;
                }
            } catch (_) {}
            setNewsletterError(err?.message || "Something went wrong. Please try again.");
        } finally {
            setNewsletterSubmitting(false);
        }
    };

    const currentTopic = activeTopicKey ? TOPICS[activeTopicKey] : null;
    const topicFilteredPosts = useMemo(() => {
        if (!activeTopicKey) return [];
        const base = postsByTopic[activeTopicKey] || [];
        const q = topicSearch.trim().toLowerCase();
        return base.filter((p) => {
            const hay = `${p.title} ${p.excerpt || ""} ${p.category || ""} ${(p.tags || []).join(" ")}`.toLowerCase();
            const matchSub = activeSubTopic === "all" || hay.includes(activeSubTopic.toLowerCase());
            const matchQ = !q || hay.includes(q);
            return matchSub && matchQ;
        });
    }, [activeTopicKey, postsByTopic, activeSubTopic, topicSearch]);

    return (
        <div className="min-h-screen bg-transparent text-[#1a1626] pt-20 pb-10">
            <div className="max-w-[1200px] mx-auto px-4">
                {currentTopic ? (
                    /* ============ TOPIC VIEW ============ */
                    <div>
                        <section
                            className="mt-4 rounded-[24px] p-6 md:px-12 md:py-10 text-white shadow-lg"
                            style={{ background: `linear-gradient(135deg, ${currentTopic.color}, #1a1626)` }}
                        >
                            <button
                                type="button"
                                onClick={closeTopic}
                                className="inline-block bg-white/20 hover:bg-white/30 px-3.5 py-1.5 rounded-full text-[13px] font-semibold mb-4 transition-colors cursor-pointer"
                            >
                                ← Blog home
                            </button>
                            <h1 className="text-[28px] md:text-[38px] font-bold leading-tight">
                                {currentTopic.icon} {currentTopic.name}
                            </h1>
                            <p className="opacity-90 mt-1.5 text-[15px] max-w-[600px]">{currentTopic.desc}</p>
                            <label className="mt-4 flex items-center gap-2 bg-white rounded-[14px] px-3.5 h-[50px] text-[#1a1626] max-w-xl shadow-sm">
                                <span aria-hidden="true">🔍</span>
                                <input
                                    type="search"
                                    value={topicSearch}
                                    onChange={(e) => setTopicSearch(e.target.value)}
                                    placeholder={`Search in ${currentTopic.name}`}
                                    className="flex-1 border-0 outline-none text-[15px] bg-transparent"
                                />
                            </label>
                        </section>

                        <p className="text-[13px] font-semibold text-[#8e89a0] mt-6 mb-2">Sub-topics</p>
                        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 no-scrollbar">
                            {["all", ...currentTopic.subs].map((sub) => {
                                const on = activeSubTopic === sub;
                                return (
                                    <button
                                        key={sub}
                                        type="button"
                                        onClick={() => setActiveSubTopic(sub)}
                                        className={`flex-none flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-full border text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                            on
                                                ? "bg-[#1a1626] border-[#1a1626] text-white"
                                                : "bg-white border-[#eeeaf6] text-[#5b5670] hover:border-[#6605c7] hover:text-[#6605c7]"
                                        }`}
                                    >
                                        {sub === "all" ? "All" : sub}
                                    </button>
                                );
                            })}
                        </div>

                        <p className="text-[13px] text-[#8e89a0] mt-4">
                            {topicFilteredPosts.length} article{topicFilteredPosts.length === 1 ? "" : "s"}
                        </p>

                        {topicFilteredPosts.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
                                {topicFilteredPosts.map((post, idx) => (
                                    <ArticleCard key={post.id} post={post} index={idx} />
                                ))}
                            </div>
                        ) : (
                            <div className="mt-5 p-8 text-center text-[#5b5670] bg-white rounded-[18px] border border-[#eeeaf6]">
                                No articles match this filter yet. New posts on this topic will appear here.
                            </div>
                        )}
                    </div>
                ) : (
                    /* ============ BLOG HOME ============ */
                    <div>
                        {/* Hero Slider */}
                        {loading ? (
                            <div className="mt-4 h-[360px] md:h-[420px] rounded-[24px] bg-[#e9e4f5] animate-pulse" />
                        ) : error ? (
                            <div className="mt-4 p-8 rounded-[24px] bg-white border border-rose-200 text-center">
                                <p className="text-sm font-semibold text-rose-600">{error}</p>
                            </div>
                        ) : heroSlides.length > 0 ? (
                            <section
                                className="relative mt-4 rounded-[24px] overflow-hidden shadow-[0_12px_34px_rgba(102,5,199,0.16)]"
                                onTouchStart={(e) => {
                                    touchStartX.current = e.touches[0].clientX;
                                    touchMoved.current = false;
                                }}
                                onTouchMove={(e) => {
                                    if (touchStartX.current !== null && Math.abs(e.touches[0].clientX - touchStartX.current) > 10) {
                                        touchMoved.current = true;
                                    }
                                }}
                                onTouchEnd={(e) => {
                                    if (touchStartX.current === null) return;
                                    const dx = e.changedTouches[0].clientX - touchStartX.current;
                                    if (Math.abs(dx) > 40) {
                                        setSlideIdx((p) => (p + (dx < 0 ? 1 : -1) + heroSlides.length) % heroSlides.length);
                                    }
                                    touchStartX.current = null;
                                }}
                            >
                                <div
                                    className="flex transition-transform duration-500 ease-[cubic-bezier(.22,.8,.3,1)]"
                                    style={{ transform: `translateX(-${slideIdx * 100}%)` }}
                                >
                                    {heroSlides.map((slide, i) => {
                                        const t = TOPICS[resolveTopicKey(slide)] || TOPICS.loans;
                                        return (
                                            <Link
                                                key={slide.id}
                                                href={`/blog/${slide.slug}`}
                                                onClick={(e) => {
                                                    if (touchMoved.current) e.preventDefault();
                                                }}
                                                className="flex-none w-full min-h-[360px] md:min-h-[420px] px-6 pt-7 pb-16 md:px-12 md:pt-11 md:pb-20 text-white flex flex-col justify-end relative bg-cover bg-center"
                                                style={{ backgroundImage: `url(${normalizeSrc(slide.featuredImage || slide.coverImage, i)})` }}
                                            >
                                                <div
                                                    className="absolute inset-0 pointer-events-none"
                                                    style={{
                                                        background:
                                                            "linear-gradient(90deg, rgba(20,6,40,.9) 0%, rgba(20,6,40,.55) 60%, rgba(20,6,40,.18) 100%)",
                                                    }}
                                                />
                                                <div className="relative z-10">
                                                    <span
                                                        className="inline-block px-3.5 py-1 rounded-full text-[12px] font-semibold mb-3 text-white"
                                                        style={{ backgroundColor: t.color }}
                                                    >
                                                        {t.name}
                                                    </span>
                                                    <h2 className="text-[26px] md:text-[38px] font-bold leading-[1.22] max-w-[660px]">
                                                        {slide.title}
                                                    </h2>
                                                    {slide.excerpt && (
                                                        <p className="opacity-90 text-[14px] md:text-[16px] mt-2 max-w-[540px] line-clamp-2">
                                                            {slide.excerpt}
                                                        </p>
                                                    )}
                                                    <span className="inline-block mt-4 bg-white text-[#1a1626] px-5 py-2.5 rounded-[12px] font-semibold text-[14px] shadow-sm">
                                                        Read article →
                                                    </span>
                                                </div>
                                            </Link>
                                        );
                                    })}
                                </div>

                                {heroSlides.length > 1 && (
                                    <>
                                        <div className="absolute bottom-6 left-6 md:left-12 flex gap-1.5 z-20">
                                            {heroSlides.map((s, n) => (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    onClick={() => setSlideIdx(n)}
                                                    aria-label={`Slide ${n + 1}`}
                                                    className={`h-2 rounded-full transition-all cursor-pointer ${
                                                        n === slideIdx ? "w-[26px] bg-white" : "w-2 bg-white/50"
                                                    }`}
                                                />
                                            ))}
                                        </div>
                                        <div className="absolute right-4 md:right-10 bottom-3.5 md:bottom-5 flex gap-2 z-20">
                                            <button
                                                type="button"
                                                onClick={() => setSlideIdx((p) => (p - 1 + heroSlides.length) % heroSlides.length)}
                                                aria-label="Previous slide"
                                                className="w-11 h-11 rounded-full bg-white/20 hover:bg-white/40 text-white text-[20px] grid place-items-center transition-colors cursor-pointer"
                                            >
                                                ‹
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setSlideIdx((p) => (p + 1) % heroSlides.length)}
                                                aria-label="Next slide"
                                                className="w-11 h-11 rounded-full bg-white/20 hover:bg-white/40 text-white text-[20px] grid place-items-center transition-colors cursor-pointer"
                                            >
                                                ›
                                            </button>
                                        </div>
                                    </>
                                )}
                            </section>
                        ) : null}

                        {/* Browse by Topic */}
                        <div className="flex items-center justify-between mt-6 mb-2">
                            <p className="text-[13px] font-semibold text-[#8e89a0]">Browse by topic</p>
                            <div className="hidden sm:flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => topicScrollRef.current?.scrollBy({ left: -260, behavior: "smooth" })}
                                    aria-label="Scroll topics left"
                                    className="w-7 h-7 rounded-full bg-white border border-[#eeeaf6] hover:border-[#6605c7] text-[#5b5670] hover:text-[#6605c7] grid place-items-center text-sm transition-colors cursor-pointer"
                                >
                                    ‹
                                </button>
                                <button
                                    type="button"
                                    onClick={() => topicScrollRef.current?.scrollBy({ left: 260, behavior: "smooth" })}
                                    aria-label="Scroll topics right"
                                    className="w-7 h-7 rounded-full bg-white border border-[#eeeaf6] hover:border-[#6605c7] text-[#5b5670] hover:text-[#6605c7] grid place-items-center text-sm transition-colors cursor-pointer"
                                >
                                    ›
                                </button>
                            </div>
                        </div>
                        <div
                            ref={topicScrollRef}
                            onMouseEnter={() => setIsTopicHovered(true)}
                            onMouseLeave={() => setIsTopicHovered(false)}
                            onTouchStart={() => setIsTopicHovered(true)}
                            onTouchEnd={() => setIsTopicHovered(false)}
                            className="flex gap-2 overflow-x-auto -mx-4 px-4 no-scrollbar scroll-smooth"
                        >
                            <a
                                href="#row-latest"
                                className="flex-none flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-full bg-white border border-[#eeeaf6] text-[14px] font-medium text-[#5b5670] hover:border-[#6605c7] hover:text-[#6605c7] whitespace-nowrap transition-colors"
                            >
                                🆕 Latest
                            </a>
                            {TOPIC_ORDER.map((key) => {
                                const t = TOPICS[key];
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => openTopic(key)}
                                        className="flex-none flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-full bg-white border border-[#eeeaf6] text-[14px] font-medium text-[#5b5670] hover:border-[#6605c7] hover:text-[#6605c7] whitespace-nowrap transition-colors cursor-pointer"
                                    >
                                        <span>{t.icon}</span>
                                        <span>{t.name}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Filter by Country */}
                        <p className="text-[13px] font-semibold text-[#8e89a0] mt-5 mb-2">Filter by country</p>
                        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 no-scrollbar">
                            {[["all", "🌐 All countries"], ...COUNTRIES.map((c) => [c, c])].map(([k, label]) => {
                                const on = activeCountry === k;
                                return (
                                    <button
                                        key={k}
                                        type="button"
                                        onClick={() => setActiveCountry(k)}
                                        className={`flex-none flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-full border text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                            on
                                                ? "bg-[#1a1626] border-[#1a1626] text-white"
                                                : "bg-white border-[#eeeaf6] text-[#5b5670] hover:border-[#6605c7] hover:text-[#6605c7]"
                                        }`}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Rows A */}
                        {!loading && countryFiltered.length === 0 ? (
                            <div className="mt-8 p-8 text-center text-[#5b5670] bg-white rounded-[18px] border border-[#eeeaf6]">
                                No articles for {activeCountry === "all" ? "this selection" : activeCountry} yet.
                                {activeCountry !== "all" && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveCountry("all")}
                                        className="ml-2 text-[#6605c7] font-semibold underline cursor-pointer"
                                    >
                                        Show all countries
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                <HorizontalRow
                                    id="row-latest"
                                    title="🆕 Latest articles"
                                    desc="Newest posts from every topic."
                                    posts={countryFiltered.slice(0, 8)}
                                />
                                {ROWS_A.map((key) => {
                                    const t = TOPICS[key];
                                    const list = countryFiltered.filter((p) => resolveTopicKey(p) === key).slice(0, 8);
                                    return (
                                        <HorizontalRow
                                            key={key}
                                            id={`row-${key}`}
                                            title={`${t.icon} ${t.name}`}
                                            desc={t.desc}
                                            posts={list}
                                            onViewAll={() => openTopic(key)}
                                        />
                                    );
                                })}
                            </>
                        )}

                        {/* Free Tools for Students */}
                        <section className="mt-10 bg-[#1a1626] rounded-[24px] p-6 text-white">
                            <h3 className="text-[19px] font-bold">Free tools for students</h3>
                            <p className="opacity-70 text-[14px] mt-0.5 mb-4">Plan your loan and application in minutes.</p>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                                {[
                                    { href: "/emi", icon: "🧮", title: "EMI Calculator", sub: "Plan monthly repayments" },
                                    { href: "/loan-eligibility", icon: "✅", title: "Eligibility Checker", sub: "Check your loan chances" },
                                    { href: "/sop-writer", icon: "✍️", title: "AI SOP Writer", sub: "Write your SOP fast" },
                                    { href: "/admit-predictor", icon: "🎯", title: "Admit Predictor", sub: "See your admit chances" },
                                ].map((tool) => (
                                    <Link
                                        key={tool.href}
                                        href={tool.href}
                                        className="bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] rounded-[16px] p-3.5 transition-colors block"
                                    >
                                        <b className="block text-[22px] font-normal">{tool.icon}</b>
                                        <strong className="block text-[14px] mt-1.5 font-semibold">{tool.title}</strong>
                                        <span className="text-[12px] opacity-70">{tool.sub}</span>
                                    </Link>
                                ))}
                            </div>
                        </section>

                        {/* Rows B */}
                        {ROWS_B.map((key) => {
                            const t = TOPICS[key];
                            const list = countryFiltered.filter((p) => resolveTopicKey(p) === key).slice(0, 8);
                            return (
                                <HorizontalRow
                                    key={key}
                                    id={`row-${key}`}
                                    title={`${t.icon} ${t.name}`}
                                    desc={t.desc}
                                    posts={list}
                                    onViewAll={() => openTopic(key)}
                                />
                            );
                        })}

                        {/* All Topics Grid */}
                        <section className="mt-9">
                            <div className="mb-3">
                                <h3 className="text-[19px] font-bold text-[#1a1626]">📚 All topics</h3>
                                <p className="text-[13px] text-[#8e89a0]">Every article has a home. Pick a topic to see all its articles.</p>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                                {TOPIC_ORDER.map((key) => {
                                    const t = TOPICS[key];
                                    const count = postsByTopic[key]?.length || 0;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            onClick={() => openTopic(key)}
                                            className="bg-white rounded-[16px] p-3.5 flex gap-3 items-center text-left border border-transparent hover:border-[#d8ccf5] transition-colors cursor-pointer shadow-[0_2px_10px_rgba(26,22,38,0.03)]"
                                        >
                                            <span
                                                className="flex-none w-[42px] h-[42px] rounded-[12px] grid place-items-center text-[20px]"
                                                style={{ backgroundColor: t.bg, color: t.color }}
                                            >
                                                {t.icon}
                                            </span>
                                            <span className="min-w-0">
                                                <strong className="block text-[14px] leading-[1.3] text-[#1a1626] truncate">
                                                    {t.name}
                                                </strong>
                                                <span className="text-[12px] text-[#8e89a0]">
                                                    {count} article{count === 1 ? "" : "s"}
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </section>

                        {/* Most Read + FAQ */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-10">
                            <section className="bg-white rounded-[20px] p-5 border border-[#eeeaf6]">
                                <h3 className="text-[18px] font-bold mb-3">🔥 Most read</h3>
                                <div>
                                    {mostRead.map((post, idx) => {
                                        const t = TOPICS[resolveTopicKey(post)] || TOPICS.loans;
                                        return (
                                            <Link
                                                key={post.id}
                                                href={`/blog/${post.slug}`}
                                                className={`group flex gap-3.5 py-3 ${idx > 0 ? "border-t border-[#eeeaf6]" : ""}`}
                                            >
                                                <b className="text-[22px] text-[#cdbdf2] leading-none min-w-[26px] font-bold">
                                                    {idx + 1}
                                                </b>
                                                <div className="min-w-0">
                                                    <strong className="text-[14px] font-semibold block leading-[1.4] text-[#1a1626] group-hover:text-[#6605c7] transition-colors">
                                                        {post.title}
                                                    </strong>
                                                    <span className="text-[12px] text-[#8e89a0]">
                                                        {t.name} · {estimateReadTime(post)} min read
                                                    </span>
                                                </div>
                                            </Link>
                                        );
                                    })}
                                    {!loading && mostRead.length === 0 && (
                                        <p className="text-xs text-[#8e89a0] py-4">No articles published yet.</p>
                                    )}
                                </div>
                            </section>

                            <section className="bg-white rounded-[20px] p-5 border border-[#eeeaf6]">
                                <h3 className="text-[18px] font-bold mb-3">❓ Common questions</h3>
                                <div>
                                    {FAQS.map(([q, a], idx) => (
                                        <details
                                            key={q}
                                            className={`py-3 group ${idx > 0 ? "border-t border-[#eeeaf6]" : ""}`}
                                        >
                                            <summary className="font-semibold text-[14.5px] cursor-pointer list-none flex justify-between items-center gap-2.5 text-[#1a1626]">
                                                <span>{q}</span>
                                                <span className="text-[#6605c7] text-[20px] leading-none group-open:hidden">+</span>
                                                <span className="text-[#6605c7] text-[20px] leading-none hidden group-open:inline">−</span>
                                            </summary>
                                            <p className="text-[14px] text-[#5b5670] mt-2 leading-relaxed">{a}</p>
                                        </details>
                                    ))}
                                </div>
                            </section>
                        </div>

                        {/* Newsletter */}
                        <section className="mt-10 bg-[#efe6ff] rounded-[24px] p-6 md:px-8 md:py-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
                            <div>
                                <h3 className="text-[20px] font-bold text-[#1a1626]">Get new guides every Friday</h3>
                                <p className="text-[#5b5670] text-[14px] mt-1">
                                    Loan tips, visa updates and scholarship deadlines in your inbox.
                                </p>
                            </div>
                            <div className="md:w-[440px] shrink-0">
                                {newsletterSuccess ? (
                                    <div className="bg-white rounded-[12px] px-4 py-3 text-[13px] font-semibold text-emerald-700 border border-emerald-200">
                                        ✓ Subscribed! You will receive our Friday study abroad digest.
                                    </div>
                                ) : (
                                    <form onSubmit={handleNewsletterSubmit} className="flex gap-2 flex-wrap">
                                        <input
                                            type="email"
                                            value={newsletterEmail}
                                            onChange={(e) => setNewsletterEmail(e.target.value)}
                                            placeholder="Your email address"
                                            aria-label="Email address"
                                            required
                                            disabled={newsletterSubmitting}
                                            className="flex-1 min-w-[200px] h-12 border border-[#d8ccf5] rounded-[12px] px-3.5 text-[15px] bg-white text-[#1a1626] outline-none focus:border-[#6605c7]"
                                        />
                                        <button
                                            type="submit"
                                            disabled={newsletterSubmitting}
                                            className="h-12 px-5 rounded-[12px] bg-[#6605c7] hover:bg-[#5204a3] text-white font-semibold text-[14px] transition-colors cursor-pointer disabled:opacity-60"
                                        >
                                            {newsletterSubmitting ? "Subscribing..." : "Subscribe"}
                                        </button>
                                    </form>
                                )}
                                {newsletterError ? (
                                    <small className="block mt-2 text-rose-600 text-[12px] font-medium">{newsletterError}</small>
                                ) : (
                                    <small className="block mt-2 text-[#8e89a0] text-[12px]">
                                        Zero spam. Unsubscribe anytime.
                                    </small>
                                )}
                            </div>
                        </section>

                        {/* Help CTA */}
                        <section className="mt-5 rounded-[24px] p-6 md:p-7 text-white text-center bg-gradient-to-br from-[#1a1626] to-[#3b0a7a]">
                            <h3 className="text-[20px] font-bold">Have a question about your loan?</h3>
                            <p className="opacity-75 text-[14px] mt-1 mb-4">
                                Talk to our loan expert for free. Call or WhatsApp +91 81437 97779
                            </p>
                            <div className="flex gap-2.5 justify-center">
                                <a
                                    href="https://wa.me/918143797779"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 max-w-[200px] py-3 px-4 rounded-[12px] font-semibold text-[14px] bg-[#22c55e] hover:bg-[#16a34a] text-white transition-colors"
                                >
                                    💬 WhatsApp
                                </a>
                                <a
                                    href="tel:+918143797779"
                                    className="flex-1 max-w-[200px] py-3 px-4 rounded-[12px] font-semibold text-[14px] bg-white hover:bg-slate-100 text-[#6605c7] transition-colors"
                                >
                                    📞 Call us
                                </a>
                            </div>
                        </section>
                    </div>
                )}
            </div>
        </div>
    );
}
