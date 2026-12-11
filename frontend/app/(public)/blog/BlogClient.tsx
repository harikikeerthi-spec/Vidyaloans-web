"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { blogApi, universityApi } from "@/lib/api";
import { trackLeadConversion } from "@/lib/analytics";
import { parseUTCDate } from "@/lib/utils";
import type { BlogPost } from "@/types";

const BLOGS_PER_PAGE = 10;

const pageTransitionVariants = {
    enter: (direction: number) => ({
        opacity: 0,
        x: direction > 0 ? 24 : -24,
    }),
    center: {
        opacity: 1,
        x: 0,
    },
    exit: (direction: number) => ({
        opacity: 0,
        x: direction > 0 ? -24 : 24,
    }),
};

export default function BlogClient() {
    const [blogs, setBlogs] = useState<BlogPost[]>([]);
    const [allCategories, setAllCategories] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [activeCategory, setActiveCategory] = useState("All");
    const [page, setPage] = useState(1);
    const [direction, setDirection] = useState(1);
    const [totalBlogs, setTotalBlogs] = useState<number | null>(null);
    const [hasMore, setHasMore] = useState(false);

    const [newsletterEmail, setNewsletterEmail] = useState("");
    const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);
    const [newsletterSuccess, setNewsletterSuccess] = useState(false);
    const [newsletterError, setNewsletterError] = useState<string | null>(null);

    useEffect(() => {
        const loadBlogs = async () => {
            setLoading(true);
            try {
                const data = await blogApi.getAll(page, BLOGS_PER_PAGE) as {
                    blogs?: BlogPost[];
                    data?: BlogPost[];
                    pagination?: { total?: number; limit?: number; offset?: number; hasMore?: boolean };
                };
                const list = data?.blogs || data?.data || [];
                setBlogs(list);
                if (typeof data?.pagination?.total === "number") {
                    setTotalBlogs(data.pagination.total);
                    setHasMore(Boolean(data.pagination.hasMore));
                } else {
                    setTotalBlogs(null);
                    setHasMore(list.length >= BLOGS_PER_PAGE);
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        loadBlogs();
    }, [page]);

    useEffect(() => {
        const loadCategories = async () => {
            try {
                const data = await blogApi.getAll(1, 100) as {
                    blogs?: BlogPost[];
                    data?: BlogPost[];
                };
                const list = data?.blogs || data?.data || [];
                const seen = new Set<string>();
                const extracted: string[] = [];
                for (const post of list) {
                    const cat = typeof post.category === "string" ? post.category.trim() : "";
                    if (cat && !seen.has(cat.toLowerCase())) {
                        seen.add(cat.toLowerCase());
                        extracted.push(cat);
                    }
                }
                setAllCategories(extracted);
            } catch {
                // Fallback to categories derived from the current page
            }
        };
        loadCategories();
    }, []);

    const categories = useMemo(() => {
        const seen = new Set<string>(["all"]);
        const dynamicCats: string[] = ["All"];
        const sourceCats = allCategories.length > 0
            ? allCategories
            : blogs.map((b) => (typeof b.category === "string" ? b.category.trim() : "")).filter(Boolean);

        for (const cat of sourceCats) {
            const key = cat.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                dynamicCats.push(cat);
            }
        }
        return dynamicCats;
    }, [allCategories, blogs]);

    const handlePageChange = (nextPage: number) => {
        if (nextPage === page || nextPage < 1) return;
        setDirection(nextPage > page ? 1 : -1);
        setPage(nextPage);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const totalPages = totalBlogs !== null
        ? Math.max(1, Math.ceil(totalBlogs / BLOGS_PER_PAGE))
        : (hasMore ? page + 1 : page);

    const filtered = blogs.filter((b) => {
        const matchesCategory =
            activeCategory === "All" ||
            b.category?.trim().toLowerCase() === activeCategory.toLowerCase() ||
            (b.tags && b.tags.some((t) => t.toLowerCase() === activeCategory.toLowerCase()));
        const matchesSearch = !search || b.title.toLowerCase().includes(search.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    const normalizeSrc = (s?: string, fallback?: string) => {
        const def = fallback || `https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=800&q=60`;
        if (!s) return def;
        try {
            const str = String(s).trim();
            if (!str) return def;
            if (/^https?:\/\//i.test(str) || str.startsWith('data:')) return str;
            // ensure leading slash for public assets
            return str.startsWith('/') ? str : `/${str}`;
        } catch {
            return def;
        }
    };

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
            console.error("Newsletter subscription error:", err);
            // Fallback direct POST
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

    return (
        <div className="pt-28 pb-20 bg-transparent">
            {/* Hero */}
            <div className="bg-[#1a1626] text-white py-16 px-6 mb-12 relative overflow-hidden rounded-xl mx-6 shadow-2xl">
                <div className="absolute inset-0 opacity-5 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] pointer-events-none"></div>
                <div className="max-w-6xl mx-auto relative z-10">
                    <div className="max-w-2xl px-6">
                        <span className="inline-flex items-center gap-2 px-3 py-1.5 bg-white/5 rounded-xl text-[10px] font-bold uppercase tracking-widest mb-6 border border-white/5 text-purple-200">
                            <span className="material-symbols-outlined text-[14px]">auto_stories</span>
                            Knowledge Hub
                        </span>
                        <h1 className="text-3xl md:text-5xl font-bold mb-6 leading-tight">
                            Insights & Resources for Your Study Abroad Journey
                        </h1>
                        <p className="text-[13px] text-white/60 mb-10 leading-relaxed max-w-xl">
                            Expert advice on education loans, financial planning, and inspiring student success stories to guide your global education path.
                        </p>
                        <div className="max-w-lg relative group">
                            <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-white/30 group-focus-within:text-white transition-colors text-[20px]">search</span>
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                                placeholder="Search articles, guides, tips..."
                                className="w-full pl-12 pr-6 py-3.5 rounded-xl bg-white/5 backdrop-blur-md border border-white/10 text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-[#6605c7]/50 transition-all font-medium text-[13px] outline-none"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="max-w-6xl mx-auto px-6">
                {/* Categories */}
                <div className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar mb-10 pb-2 border-b border-gray-50">
                    {categories.map((cat) => (
                        <button
                            key={cat}
                            onClick={() => { setActiveCategory(cat); setPage(1); }}
                            className={`shrink-0 min-h-[40px] px-4 py-2 rounded-xl text-[11px] font-bold uppercase tracking-widest whitespace-nowrap transition-all border inline-flex items-center justify-center cursor-pointer ${activeCategory === cat
                                ? "bg-[#6605c7] text-white border-[#6605c7] shadow-lg shadow-purple-500/20"
                                : "bg-white text-gray-400 border-transparent hover:text-gray-900 hover:bg-gray-50"
                                }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>

                {/* Loading State */}
                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {[...Array(6)].map((_, i) => (
                            <div key={i} className="bg-gray-50 rounded-xl animate-pulse h-80" />
                        ))}
                    </div>
                ) : !filtered.length ? (
                    <div className="text-center py-20 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                        <span className="material-symbols-outlined text-5xl text-gray-300 block mb-4">dynamic_feed</span>
                        <h3 className="text-lg font-bold mb-1 text-gray-900">No articles match your selection</h3>
                        <p className="text-[13px] text-gray-500">Try adjusting your search or switching categories</p>
                        <button onClick={() => { setSearch(""); setActiveCategory("All"); setPage(1); }} className="mt-6 text-[#6605c7] text-[11px] font-bold uppercase tracking-widest underline decoration-2 underline-offset-4">Reset all filters</button>
                    </div>
                ) : (
                    <AnimatePresence mode="wait" custom={direction}>
                        <motion.div
                            key={page}
                            custom={direction}
                            variants={pageTransitionVariants}
                            initial="enter"
                            animate="center"
                            exit="exit"
                            transition={{ duration: 0.28, ease: "easeInOut" }}
                            className="space-y-12"
                        >
                            {/* Featured Post */}
                            {page === 1 && activeCategory === "All" && !search && filtered[0] && (
                                <Link href={`/blog/${filtered[0].slug}`} className="group block bg-white rounded-[32px] overflow-hidden border border-slate-100 hover:border-purple-500/10 hover:shadow-2xl transition-all duration-500 shadow-sm">
                                    <div className="grid md:grid-cols-2 gap-0">
                                        <div className="aspect-[16/10] md:aspect-auto relative overflow-hidden bg-slate-950">
                                            <Image
                                                src={normalizeSrc(filtered[0].featuredImage || filtered[0].coverImage)}
                                                alt={filtered[0].title}
                                                fill
                                                className="object-cover group-hover:scale-105 transition-transform duration-1000 filter brightness-95 group-hover:brightness-90"
                                            />
                                            <div className="absolute top-6 left-6 z-10">
                                                <span className="bg-[#6605c7] text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-[0.15em] shadow-lg shadow-purple-500/20 border border-purple-400/20 flex items-center gap-1.5">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                                    Featured Article
                                                </span>
                                            </div>
                                        </div>
                                        <div className="p-10 md:p-14 flex flex-col justify-center bg-gradient-to-br from-white to-slate-50/50">
                                            <div className="flex items-center gap-3 text-[11px] font-extrabold text-[#6605c7] uppercase tracking-widest mb-5">
                                                <span className="px-2.5 py-1 bg-purple-50 border border-purple-100 rounded-lg">{filtered[0].category || "Education"}</span>
                                                <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                                <span className="text-slate-400">{parseUTCDate(filtered[0].createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", day: "numeric", year: "numeric" })}</span>
                                            </div>
                                            <h2 className="text-2xl md:text-3xl font-extrabold mb-5 group-hover:text-[#6605c7] transition-colors duration-300 leading-snug text-gray-900 tracking-tight">
                                                {filtered[0].title}
                                            </h2>
                                            <p className="text-gray-500 text-[13.5px] line-clamp-3 mb-8 leading-relaxed">
                                                {filtered[0].excerpt}
                                            </p>
                                            <div className="flex items-center gap-3.5 pt-6 border-t border-slate-100">
                                                <div className="w-11 h-11 bg-gradient-to-br from-[#6605c7]/10 to-purple-100 rounded-2xl flex items-center justify-center font-bold text-[#6605c7] text-base border border-purple-100 shadow-sm">
                                                    {(filtered[0].authorName || filtered[0].author || "V")[0] || "V"}
                                                </div>
                                                <div>
                                                    <p className="font-extrabold uppercase text-[9px] tracking-widest text-slate-400">Written by</p>
                                                    <p className="text-slate-700 font-extrabold text-[13px]">{filtered[0].authorName || filtered[0].author || "VidyaLoan Team"}</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </Link>
                            )}

                            {/* Standard Grid */}
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                {filtered.slice(0, BLOGS_PER_PAGE).slice((page === 1 && activeCategory === "All" && !search) ? 1 : 0).map((blog) => (
                                    <Link key={blog.id} href={`/blog/${blog.slug}`} className="group relative block h-[420px] rounded-3xl overflow-hidden shadow-md hover:shadow-2xl transition-all duration-500 border border-slate-100 hover:border-purple-500/20 bg-slate-950">
                                        {/* Cover Image Background */}
                                        <div className="absolute inset-0 z-0">
                                            <Image
                                                src={normalizeSrc(blog.featuredImage || blog.coverImage, `https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=600&q=60`)}
                                                alt={blog.title}
                                                fill
                                                className="object-cover transition-all duration-700 scale-100 group-hover:scale-105 filter brightness-[0.8] group-hover:brightness-[0.35] group-hover:blur-[0.5px]"
                                            />
                                        </div>

                                        {/* Float Category Badge */}
                                        {blog.category && (
                                            <div className="absolute top-5 left-5 z-20">
                                                <span className="bg-white/95 backdrop-blur-md text-gray-900 px-3 py-1.5 rounded-xl text-[9px] font-extrabold uppercase tracking-widest border border-gray-100/50 shadow-sm transition-all duration-300 group-hover:bg-[#6605c7] group-hover:text-white group-hover:border-[#6605c7]">
                                                    {blog.category}
                                                </span>
                                            </div>
                                        )}

                                        {/* Text Content Overlay */}
                                        <div className="absolute inset-0 z-10 flex flex-col justify-end p-6 bg-gradient-to-t from-slate-950 via-slate-950/45 to-transparent">
                                            {/* Title (Always visible) */}
                                            <h2 className="text-[17px] font-extrabold text-white leading-snug mb-2 group-hover:text-purple-300 transition-colors duration-300 drop-shadow-md">
                                                {blog.title}
                                            </h2>

                                            {/* Hover Reveal Area */}
                                            <div className="max-h-0 opacity-0 overflow-hidden group-hover:max-h-[160px] group-hover:opacity-100 transition-all duration-500 ease-in-out">
                                                <p className="text-slate-300 text-[12.5px] leading-relaxed mb-5 line-clamp-3">
                                                    {blog.excerpt}
                                                </p>
                                                <div className="flex items-center justify-between pt-4 border-t border-white/10">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="w-8 h-8 bg-white/10 rounded-xl flex items-center justify-center font-bold text-[11px] text-white border border-white/10">
                                                            {(blog.authorName || blog.author || "V")[0] || "V"}
                                                        </div>
                                                        <span className="text-[11.5px] font-bold text-slate-200">
                                                            {blog.authorName || blog.author || "VidyaLoan"}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-[12px]">calendar_today</span>
                                                        {parseUTCDate(blog.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short", day: "numeric" })}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </motion.div>
                    </AnimatePresence>
                )}

                {/* Pagination */}
                {!loading && filtered.length > 0 && (totalPages > 1 || page > 1 || hasMore) && (
                    <div className="flex justify-center items-center gap-2 sm:gap-3 mt-16">
                        <button
                            onClick={() => handlePageChange(page - 1)}
                            disabled={page === 1}
                            aria-label="Previous page"
                            className="w-10 h-10 flex items-center justify-center bg-white rounded-xl border border-gray-100 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-all shadow-sm cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                                <button
                                    key={pageNum}
                                    onClick={() => handlePageChange(pageNum)}
                                    aria-label={`Page ${pageNum}`}
                                    aria-current={pageNum === page ? "page" : undefined}
                                    className={`w-10 h-10 flex items-center justify-center rounded-xl text-[12px] font-bold transition-all cursor-pointer ${pageNum === page
                                        ? "bg-[#6605c7] text-white shadow-lg shadow-purple-500/20"
                                        : "bg-white text-gray-500 border border-gray-100 hover:bg-gray-50 hover:text-gray-900 shadow-sm"
                                        }`}
                                >
                                    {pageNum}
                                </button>
                            ))}
                        </div>

                        <button
                            onClick={() => handlePageChange(page + 1)}
                            disabled={!hasMore && page >= totalPages}
                            aria-label="Next page"
                            className="w-10 h-10 flex items-center justify-center bg-white rounded-xl border border-gray-100 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-all shadow-sm cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Newsletter Section */}
            <div className="max-w-6xl mx-auto px-6 mt-24">
                <div className="bg-[#1a1a2e] rounded-xl p-12 md:p-20 text-center relative overflow-hidden shadow-2xl">
                    <div className="absolute top-0 right-0 p-8 opacity-5">
                        <span className="material-symbols-outlined text-9xl text-white">mail</span>
                    </div>
                    <div className="relative z-10 max-w-xl mx-auto">
                        <span className="material-symbols-outlined text-4xl text-emerald-400 mb-6 block">email</span>
                        <h2 className="text-2xl md:text-3xl font-bold text-white mb-4">
                            Stay Ahead in Your Study Abroad Journey
                        </h2>
                        <p className="text-gray-400 text-[13px] mb-8 leading-relaxed">
                            Join 50,000+ students. Get the latest loan insights, university guides, and exclusive tips delivered to your inbox.
                        </p>

                        {newsletterSuccess ? (
                            <div className="p-6 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-center animate-fade-in">
                                <span className="material-symbols-outlined text-3xl text-emerald-400 mb-2 block">check_circle</span>
                                <h4 className="text-white font-bold text-base mb-1">Thanks for Subscribing!</h4>
                                <p className="text-emerald-300 text-xs">
                                    You have been added to our study abroad finance digest. Stay tuned!
                                </p>
                            </div>
                        ) : (
                            <form onSubmit={handleNewsletterSubmit} className="space-y-3">
                                <div className="flex flex-col sm:flex-row gap-3 p-1.5 bg-white/5 backdrop-blur-md rounded-xl border border-white/10">
                                    <input
                                        type="email"
                                        value={newsletterEmail}
                                        onChange={(e) => setNewsletterEmail(e.target.value)}
                                        placeholder="Enter your email address"
                                        className="flex-1 bg-transparent border-none px-5 py-3 text-white placeholder-gray-500 focus:ring-0 outline-none font-medium text-[13px]"
                                        required
                                        disabled={newsletterSubmitting}
                                    />
                                    <button
                                        type="submit"
                                        disabled={newsletterSubmitting}
                                        className="bg-[#6605c7] text-white px-8 py-3 rounded-xl font-bold uppercase tracking-widest text-[11px] hover:bg-[#5504a6] transition-all shadow-lg shadow-purple-500/10 cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                                    >
                                        {newsletterSubmitting ? (
                                            <>
                                                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                <span>Subscribing...</span>
                                            </>
                                        ) : "Subscribe Now"}
                                    </button>
                                </div>
                                {newsletterError && (
                                    <p className="text-rose-400 text-xs font-bold text-left px-2">{newsletterError}</p>
                                )}
                            </form>
                        )}

                        <p className="text-[11px] text-gray-400 mt-6 leading-relaxed font-medium">
                            By subscribing, you agree to our{" "}
                            <Link href="/privacy-policy" className="text-purple-400 hover:underline font-bold">
                                Privacy Policy
                            </Link>{" "}
                            and consent to receiving education loan insights in accordance with the DPDP Act 2023. Zero spam. Unsubscribe at any time.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
