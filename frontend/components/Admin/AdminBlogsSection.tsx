"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { adminApi, blogApi } from "@/lib/api";
import { formatIST } from "@/lib/utils";
import AdminBlogBuilder from "@/components/AdminBlogBuilder";

interface AdminBlogsSectionProps {
    blogs: any[];
    loading: boolean;
    filterTime: string;
    onFilterTimeChange: (t: string) => void;
    onRefresh: () => void;
}

export default function AdminBlogsSection({
    blogs,
    loading,
    filterTime,
    onFilterTimeChange,
    onRefresh,
}: AdminBlogsSectionProps) {
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | "published" | "pending" | "draft">("all");
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
    const [bulkLoading, setBulkLoading] = useState(false);
    const [builderOpen, setBuilderOpen] = useState(false);
    const [editingBlog, setEditingBlog] = useState<any | null>(null);

    const handleOpenEdit = async (blog: any) => {
        const id = blog.id || blog._id;
        if (!id) return;
        setActionLoadingId(id);
        try {
            const res: any = await adminApi.getBlog(id).catch(() => null);
            const fullBlog = res?.data || res?.blog || (res?.id ? res : null) || blog;
            setEditingBlog(fullBlog);
            setBuilderOpen(true);
        } finally {
            setActionLoadingId(null);
        }
    };

    const filteredBlogs = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (blogs || []).filter((item) => {
            const isPub = Boolean(item.isPublished ?? item.published);
            const isPending = !isPub && item.status === "pending";
            if (statusFilter === "published" && !isPub) return false;
            if (statusFilter === "pending" && !isPending) return false;
            if (statusFilter === "draft" && (isPub || isPending)) return false;

            if (!q) return true;
            return (
                (item.title || "").toLowerCase().includes(q) ||
                (item.slug || "").toLowerCase().includes(q) ||
                (item.category || "").toLowerCase().includes(q) ||
                (item.authorName || "").toLowerCase().includes(q)
            );
        });
    }, [blogs, searchQuery, statusFilter]);

    const stats = useMemo(() => {
        const total = (blogs || []).length;
        const live = (blogs || []).filter((b) => Boolean(b.isPublished ?? b.published)).length;
        const pending = (blogs || []).filter((b) => !(b.isPublished ?? b.published) && b.status === "pending").length;
        const draft = total - live - pending;
        return { total, live, pending, draft };
    }, [blogs]);

    const toggleSelectAll = () => {
        if (selectedIds.length === filteredBlogs.length && filteredBlogs.length > 0) {
            setSelectedIds([]);
        } else {
            setSelectedIds(filteredBlogs.map((b) => b.id || b._id).filter(Boolean));
        }
    };

    const toggleSelectOne = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    };

    const handleTogglePublish = async (blog: any) => {
        const id = blog.id || blog._id;
        if (!id) return;
        const isPub = Boolean(blog.isPublished ?? blog.published);
        setActionLoadingId(id);
        try {
            await adminApi.bulkUpdateBlogStatus([id], !isPub);
            onRefresh();
        } catch (err: any) {
            alert(err?.message || "Failed to update blog status");
        } finally {
            setActionLoadingId(null);
        }
    };

    const handleToggleFeatured = async (blog: any) => {
        const id = blog.id || blog._id;
        if (!id) return;
        setActionLoadingId(id);
        try {
            await blogApi.update(id, { isFeatured: !blog.isFeatured });
            onRefresh();
        } catch (err: any) {
            alert(err?.message || "Failed to update featured status");
        } finally {
            setActionLoadingId(null);
        }
    };

    const handleDelete = async (blog: any) => {
        const id = blog.id || blog._id;
        if (!id) return;
        if (!confirm(`Delete "${blog.title || "this blog"}"? This action cannot be undone.`)) return;
        setActionLoadingId(id);
        try {
            await adminApi.deleteBlog(id);
            setSelectedIds((prev) => prev.filter((x) => x !== id));
            onRefresh();
        } catch (err: any) {
            alert(err?.message || "Failed to delete blog");
        } finally {
            setActionLoadingId(null);
        }
    };

    const handleBulkStatus = async (publish: boolean) => {
        if (selectedIds.length === 0) return;
        setBulkLoading(true);
        try {
            await adminApi.bulkUpdateBlogStatus(selectedIds, publish);
            setSelectedIds([]);
            onRefresh();
        } catch (err: any) {
            alert(err?.message || "Bulk status update failed");
        } finally {
            setBulkLoading(false);
        }
    };

    const handleBulkDelete = async () => {
        if (selectedIds.length === 0) return;
        if (!confirm(`Delete ${selectedIds.length} selected blog(s)? This cannot be undone.`)) return;
        setBulkLoading(true);
        try {
            await Promise.all(selectedIds.map((id) => adminApi.deleteBlog(id)));
            setSelectedIds([]);
            onRefresh();
        } catch (err: any) {
            alert(err?.message || "Bulk delete failed");
        } finally {
            setBulkLoading(false);
        }
    };

    if (builderOpen) {
        return (
            <div className="h-[calc(100vh-5.5rem)] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <AdminBlogBuilder
                    key={editingBlog?.id || editingBlog?._id || "new-blog"}
                    initialBlog={editingBlog || undefined}
                    backHref="/admin/blogs"
                    onBack={() => {
                        setBuilderOpen(false);
                        setEditingBlog(null);
                    }}
                    onPublished={() => {
                        setBuilderOpen(false);
                        setEditingBlog(null);
                        onRefresh();
                    }}
                />
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-fade-in max-w-[1400px] mx-auto">
            {/* Header */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-semibold text-slate-900 tracking-tight">Blog Management</h2>
                    <p className="text-slate-500 text-[11px] mt-1 font-medium flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[14px]">history_edu</span>
                        Admin moderation &amp; lifecycle control: view, publish, unpublish, feature, and delete blogs
                    </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex bg-white rounded border border-slate-200 overflow-hidden shadow-sm">
                        {[
                            { key: "all", label: "All Time" },
                            { key: "week", label: "Weekly" },
                            { key: "month", label: "Monthly" },
                            { key: "year", label: "Yearly" },
                        ].map((t, idx) => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => onFilterTimeChange(t.key)}
                                className={`px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${idx > 0 ? "border-l border-slate-200" : ""
                                    } ${filterTime === t.key
                                        ? "bg-slate-900 text-white"
                                        : "text-slate-600 hover:bg-slate-50"
                                    }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={onRefresh}
                        title="Refresh blogs"
                        className="w-9 h-9 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-all bg-white border border-slate-200 rounded-lg shadow-sm cursor-pointer"
                    >
                        <span className="material-symbols-outlined text-[18px]">refresh</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setEditingBlog(null);
                            setBuilderOpen(true);
                        }}
                        className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                    >
                        <span className="material-symbols-outlined text-[16px]">edit_square</span>
                        Write Blog
                    </button>
                </div>
            </div>

            {/* Summary Pills + Search */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                        { key: "all", label: "All", count: stats.total },
                        { key: "published", label: "Live", count: stats.live },
                        { key: "pending", label: "Pending", count: stats.pending },
                        { key: "draft", label: "Draft", count: stats.draft },
                    ].map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setStatusFilter(tab.key as any)}
                            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${statusFilter === tab.key
                                ? "bg-slate-900 text-white"
                                : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                                }`}
                        >
                            <span>{tab.label}</span>
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${statusFilter === tab.key
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-200 text-slate-700"
                                    }`}
                            >
                                {tab.count}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="relative w-full lg:w-72">
                    <span className="material-symbols-outlined text-[17px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">
                        search
                    </span>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search title, slug, author..."
                        className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                </div>
            </div>

            {/* Bulk Actions Bar */}
            {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <span className="text-xs font-bold text-indigo-900">
                        {selectedIds.length} blog{selectedIds.length > 1 ? "s" : ""} selected
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={bulkLoading}
                            onClick={() => handleBulkStatus(true)}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50"
                        >
                            Publish Selected
                        </button>
                        <button
                            type="button"
                            disabled={bulkLoading}
                            onClick={() => handleBulkStatus(false)}
                            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50"
                        >
                            Unpublish Selected
                        </button>
                        <button
                            type="button"
                            disabled={bulkLoading}
                            onClick={handleBulkDelete}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50"
                        >
                            Delete Selected
                        </button>
                    </div>
                </div>
            )}

            {/* Blogs Table */}
            <div className="rounded-lg border border-slate-200 shadow-sm bg-white overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                            <tr>
                                <th className="pl-4 pr-2 py-3 w-20">
                                    <input
                                        type="checkbox"
                                        checked={filteredBlogs.length > 0 && selectedIds.length === filteredBlogs.length}
                                        onChange={toggleSelectAll}
                                        className="rounded accent-indigo-600 cursor-pointer"
                                        aria-label="Select all blogs"
                                    />
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider">
                                    Post Metadata
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider">
                                    Category
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider">
                                    Status
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider">
                                    Created (IST)
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider text-right">
                                    Views
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-600 text-[10px] uppercase tracking-wider text-right">
                                    Admin Operations
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {loading ? (
                                <tr>
                                    <td colSpan={7} className="px-6 py-12 text-center">
                                        <div className="flex flex-col items-center">
                                            <div className="w-8 h-8 border-4 border-[#6605c7]/10 border-t-[#6605c7] rounded-full animate-spin mb-3" />
                                            <p className="text-[12px] font-bold text-slate-500">Loading publications...</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredBlogs.length > 0 ? (
                                filteredBlogs.map((item: any) => {
                                    const id = item.id || item._id;
                                    const isPub = Boolean(item.isPublished ?? item.published);
                                    const isPending = !isPub && item.status === "pending";
                                    const isBusy = actionLoadingId === id;

                                    return (
                                        <tr key={id} className="hover:bg-slate-50/70 transition-colors">
                                            <td className="pl-4 pr-2 py-3">
                                                <div className="flex items-center gap-2.5">
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedIds.includes(id)}
                                                        onChange={() => toggleSelectOne(id)}
                                                        className="rounded accent-indigo-600 cursor-pointer"
                                                        aria-label={`Select ${item.title}`}
                                                    />
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleToggleFeatured(item)}
                                                        title={item.isFeatured ? "Remove from Featured" : "Mark as Featured"}
                                                        className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${item.isFeatured
                                                            ? "bg-amber-50 border-amber-200 text-amber-600"
                                                            : "bg-white border-slate-200 text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                                                            }`}
                                                    >
                                                        <span className="material-symbols-outlined text-[15px]">star</span>
                                                    </button>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 max-w-[360px]">
                                                <div className="flex items-center gap-2">
                                                    <Link
                                                        href={`/blog/${item.slug || id}`}
                                                        target="_blank"
                                                        className="text-xs font-semibold text-slate-900 hover:text-indigo-600 hover:underline truncate transition-colors"
                                                        title="Open blog"
                                                    >
                                                        {item.title || "Untitled"}
                                                    </Link>
                                                    {item.isFeatured && (
                                                        <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[9px] font-bold uppercase shrink-0">
                                                            Featured
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                                    Writer: {item.authorName || "Staff"} &bull; <span className="font-mono">/blog/{item.slug || id}</span>
                                                </p>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-semibold">
                                                    {item.category || "General"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider border ${isPub
                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                        : isPending
                                                            ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                            : "bg-slate-50 text-slate-600 border-slate-200"
                                                        }`}
                                                >
                                                    {isPub ? "Live" : isPending ? "Pending" : "Draft"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                                                {item.createdAt || item.publishedAt
                                                    ? formatIST(item.createdAt || item.publishedAt, true)
                                                    : "—"}
                                            </td>
                                            <td className="px-4 py-3 text-right font-semibold text-slate-800 tabular-nums">
                                                {item.views || 0}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleOpenEdit(item)}
                                                        title="Edit blog"
                                                    // className="px-2.5 py-1.5 rounded-lg border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">edit</span>

                                                    </button>

                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleTogglePublish(item)}
                                                        title={isPub ? "Unpublish (move to Draft)" : "Publish Live"}
                                                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${isPub
                                                            ? "bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200"
                                                            : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200"
                                                            }`}
                                                    >
                                                        {isPub ? "Unpublish" : "Publish"}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleDelete(item)}
                                                        title="Delete blog"
                                                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">delete</span>

                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={7} className="px-6 py-16 text-center">
                                        <span className="material-symbols-outlined text-4xl mb-3 opacity-20 block">history_edu</span>
                                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">
                                            No matching posts found
                                        </p>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
