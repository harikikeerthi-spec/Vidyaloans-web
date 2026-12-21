"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { staffProfileApi } from "@/lib/api";
import { formatIST } from "@/lib/utils";

interface HrRequest {
    id: string;
    staffUserId: string;
    requestType: "leave" | "resign";
    leaveType?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    lastWorkingDay?: string | null;
    reason: string;
    handoverNotes?: string;
    status: "pending" | "approved" | "rejected" | "cancelled";
    staffName: string;
    staffEmail: string;
    staffId: string;
    department: string;
    designation: string;
    reviewedByName?: string | null;
    reviewedAt?: string | null;
    adminNote?: string;
    createdAt: string;
}

interface Counts {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    leave: number;
    resign: number;
}

interface TodayStaffItem {
    id: string;
    name: string;
    email: string;
    staffId: string;
    department: string;
    designation: string;
    isOnLeave: boolean;
    leaveDates?: string | null;
    leaveType?: string | null;
}

interface TodaySummary {
    date: string;
    totalStaff: number;
    presentCount: number;
    onLeaveCount: number;
    staffList: TodayStaffItem[];
}

function getDurationDays(start?: string | null, end?: string | null): number | null {
    if (!start || !end) return null;
    const s = new Date(start);
    const e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
    return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export default function AdminStaffRequestsSection({
    onPendingCountChange,
    onRequestReviewed,
}: {
    onPendingCountChange?: (count: number) => void;
    onRequestReviewed?: () => void;
}) {
    const [requests, setRequests] = useState<HrRequest[]>([]);
    const [counts, setCounts] = useState<Counts>({
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        leave: 0,
        resign: 0,
    });
    const [todaySummary, setTodaySummary] = useState<TodaySummary>({
        date: "",
        totalStaff: 0,
        presentCount: 0,
        onLeaveCount: 0,
        staffList: [],
    });
    const [selectedTodayView, setSelectedTodayView] = useState<"all" | "present" | "leave" | null>(null);
    const [statusFilter, setStatusFilter] = useState("all");
    const [typeFilter, setTypeFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

    const loadRequests = useCallback(async () => {
        setLoading(true);
        try {
            const res: any = await staffProfileApi.getAllHrRequests({
                status: statusFilter,
                requestType: typeFilter,
                search: search.trim() || undefined,
            });
            setRequests(Array.isArray(res?.requests) ? res.requests : []);
            if (res?.counts) {
                setCounts(res.counts);
                onPendingCountChange?.(res.counts.pending || 0);
            }
            if (res?.todaySummary) {
                setTodaySummary(res.todaySummary);
            }
        } catch (err: any) {
            setToast({ type: "error", text: err?.message || "Failed to load staff requests." });
        } finally {
            setLoading(false);
        }
    }, [statusFilter, typeFilter, search, onPendingCountChange]);

    useEffect(() => {
        loadRequests();
    }, [loadRequests]);

    const handleReview = async (id: string, decision: "approved" | "rejected") => {
        setProcessingId(id);
        setToast(null);
        try {
            const note = reviewNotes[id] || "";
            await staffProfileApi.reviewHrRequest(id, decision, note);
            setToast({
                type: "success",
                text: `Request ${decision === "approved" ? "approved" : "rejected"} successfully.`,
            });
            await loadRequests();
            onRequestReviewed?.();
        } catch (err: any) {
            setToast({ type: "error", text: err?.message || "Failed to update request." });
        } finally {
            setProcessingId(null);
        }
    };

    const statusBadge = (status: HrRequest["status"]) => {
        if (status === "approved") return "bg-emerald-50 text-emerald-700 border-emerald-200";
        if (status === "rejected") return "bg-rose-50 text-rose-700 border-rose-200";
        if (status === "cancelled") return "bg-slate-100 text-slate-500 border-slate-200";
        return "bg-amber-50 text-amber-700 border-amber-200";
    };

    const visibleTodayStaff =
        selectedTodayView === "present"
            ? todaySummary.staffList.filter((s) => !s.isOnLeave)
            : selectedTodayView === "leave"
              ? todaySummary.staffList.filter((s) => s.isOnLeave)
              : selectedTodayView === "all"
                ? todaySummary.staffList
                : [];

    const attendancePct =
        todaySummary.totalStaff > 0
            ? Math.round((todaySummary.presentCount / todaySummary.totalStaff) * 100)
            : 100;

    return (
        <div className="space-y-6">
            {/* Top Tab: Today's Live Staff Attendance */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center">
                            <span className="material-symbols-outlined text-[18px] text-indigo-300">today</span>
                        </div>
                        <div>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                                Today&apos;s Staff Roster {todaySummary.date ? `· ${todaySummary.date}` : ""}
                            </h3>
                            <p className="text-[11px] text-slate-300">
                                Click any status card below to inspect matching team members
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            {attendancePct}% On Duty
                        </span>
                        {selectedTodayView && (
                            <button
                                type="button"
                                onClick={() => setSelectedTodayView(null)}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                            >
                                Collapse
                            </button>
                        )}
                    </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <button
                            type="button"
                            onClick={() => setSelectedTodayView((v) => (v === "all" ? null : "all"))}
                            className={`group text-left rounded-xl border p-4 transition-all cursor-pointer ${
                                selectedTodayView === "all"
                                    ? "bg-indigo-50/70 border-indigo-400 ring-2 ring-indigo-500/20 shadow-xs"
                                    : "bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white"
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Total Active Staff
                                </span>
                                <div className="w-8 h-8 rounded-lg bg-indigo-100/80 text-indigo-600 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">groups</span>
                                </div>
                            </div>
                            <div className="flex items-end justify-between mt-2">
                                <p className="text-3xl font-black text-slate-900 tabular-nums">{todaySummary.totalStaff}</p>
                                <span className="text-[11px] font-semibold text-indigo-600 inline-flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                                    {selectedTodayView === "all" ? "Showing" : "View all"}
                                    <span className="material-symbols-outlined text-[14px]">
                                        {selectedTodayView === "all" ? "expand_less" : "chevron_right"}
                                    </span>
                                </span>
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => setSelectedTodayView((v) => (v === "present" ? null : "present"))}
                            className={`group text-left rounded-xl border p-4 transition-all cursor-pointer ${
                                selectedTodayView === "present"
                                    ? "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/20 shadow-xs"
                                    : "bg-emerald-50/35 border-emerald-200/80 hover:border-emerald-300 hover:bg-emerald-50/60"
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                                    Present Today
                                </span>
                                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">task_alt</span>
                                </div>
                            </div>
                            <div className="flex items-end justify-between mt-2">
                                <p className="text-3xl font-black text-emerald-700 tabular-nums">{todaySummary.presentCount}</p>
                                <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                                    {selectedTodayView === "present" ? "Showing" : "View present"}
                                    <span className="material-symbols-outlined text-[14px]">
                                        {selectedTodayView === "present" ? "expand_less" : "chevron_right"}
                                    </span>
                                </span>
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => setSelectedTodayView((v) => (v === "leave" ? null : "leave"))}
                            className={`group text-left rounded-xl border p-4 transition-all cursor-pointer ${
                                selectedTodayView === "leave"
                                    ? "bg-amber-50 border-amber-400 ring-2 ring-amber-500/20 shadow-xs"
                                    : "bg-amber-50/35 border-amber-200/80 hover:border-amber-300 hover:bg-amber-50/60"
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                                    On Leave Today
                                </span>
                                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">beach_access</span>
                                </div>
                            </div>
                            <div className="flex items-end justify-between mt-2">
                                <p className="text-3xl font-black text-amber-700 tabular-nums">{todaySummary.onLeaveCount}</p>
                                <span className="text-[11px] font-semibold text-amber-700 inline-flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                                    {selectedTodayView === "leave" ? "Showing" : "View on leave"}
                                    <span className="material-symbols-outlined text-[14px]">
                                        {selectedTodayView === "leave" ? "expand_less" : "chevron_right"}
                                    </span>
                                </span>
                            </div>
                        </button>
                    </div>

                    {selectedTodayView && (
                        <div className="border-t border-slate-100 pt-4">
                            {visibleTodayStaff.length === 0 ? (
                                <div className="py-6 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
                                    <p className="text-xs font-medium text-slate-500">
                                        No staff members match this status today.
                                    </p>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {visibleTodayStaff.map((s) => (
                                        <Link
                                            key={s.id}
                                            href={`/admin/user-details/${s.id}?tab=leave_requests`}
                                            className="p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-xs bg-white flex items-center justify-between gap-3 transition-all group"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <img
                                                    src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(s.email || s.name)}`}
                                                    alt=""
                                                    className="w-9 h-9 rounded-full border border-slate-200 bg-slate-50 shrink-0"
                                                />
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 truncate transition-colors">
                                                        {s.name}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500 truncate">
                                                        {s.staffId || s.email}
                                                        {s.department ? ` · ${s.department}` : ""}
                                                    </p>
                                                    {s.isOnLeave && s.leaveDates && (
                                                        <p className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                                            {s.leaveType ? `${s.leaveType} · ` : ""}
                                                            {s.leaveDates}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 border ${
                                                    s.isOnLeave
                                                        ? "bg-amber-50 text-amber-700 border-amber-200"
                                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                }`}
                                            >
                                                {s.isOnLeave ? "On Leave" : "Present"}
                                            </span>
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Interactive Request Metric Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                    { key: "all", label: "Total Requests", val: counts.total, icon: "inventory_2", accent: "border-l-slate-700", iconCls: "bg-slate-100 text-slate-700", valCls: "text-slate-900" },
                    { key: "pending", label: "Pending Review", val: counts.pending, icon: "hourglass_top", accent: "border-l-amber-500", iconCls: "bg-amber-50 text-amber-600", valCls: "text-amber-700" },
                    { key: "approved", label: "Approved", val: counts.approved, icon: "check_circle", accent: "border-l-emerald-500", iconCls: "bg-emerald-50 text-emerald-600", valCls: "text-emerald-700" },
                    { key: "rejected", label: "Rejected", val: counts.rejected, icon: "cancel", accent: "border-l-rose-500", iconCls: "bg-rose-50 text-rose-600", valCls: "text-rose-700" },
                ].map((m) => {
                    const active = statusFilter === m.key;
                    return (
                        <button
                            key={m.key}
                            type="button"
                            onClick={() => setStatusFilter(m.key)}
                            className={`text-left bg-white rounded-xl border border-slate-200 border-l-4 ${m.accent} p-4 shadow-2xs hover:shadow-xs transition-all cursor-pointer ${
                                active ? "ring-2 ring-indigo-500/20 border-indigo-300" : ""
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{m.label}</span>
                                <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${m.iconCls}`}>
                                    <span className="material-symbols-outlined text-[16px]">{m.icon}</span>
                                </span>
                            </div>
                            <p className={`text-2xl font-black mt-1.5 tabular-nums ${m.valCls}`}>{m.val}</p>
                        </button>
                    );
                })}
            </div>

            {toast && (
                <div
                    className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border flex items-center justify-between gap-2 shadow-2xs ${
                        toast.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px]">
                            {toast.type === "success" ? "check_circle" : "error"}
                        </span>
                        <span>{toast.text}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setToast(null)}
                        className="text-current/60 hover:text-current cursor-pointer"
                    >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                </div>
            )}

            {/* Unified Filter & Refresh Toolbar */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-xs flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                        search
                    </span>
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by staff name, ID, email, department, or reason..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                    >
                        <option value="all">All Statuses</option>
                        <option value="pending">Pending ({counts.pending})</option>
                        <option value="approved">Approved ({counts.approved})</option>
                        <option value="rejected">Rejected ({counts.rejected})</option>
                        <option value="cancelled">Cancelled</option>
                    </select>

                    <select
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                    >
                        <option value="all">All Types</option>
                        <option value="leave">Leave ({counts.leave})</option>
                        <option value="resign">Resignation ({counts.resign})</option>
                    </select>

                    <button
                        type="button"
                        onClick={loadRequests}
                        disabled={loading}
                        className="h-10 px-4 rounded-xl border border-slate-200 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                    >
                        <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>refresh</span>
                        Refresh
                    </button>
                </div>
            </div>

            {/* Requests Feed */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-3">
                    <div className="w-8 h-8 border-2 border-slate-200 border-t-indigo-600 rounded-full animate-spin mx-auto" />
                    <p className="text-xs font-medium text-slate-400">Loading staff leave & resignation requests...</p>
                </div>
            ) : requests.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-14 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto mb-3">
                        <span className="material-symbols-outlined text-2xl">event_busy</span>
                    </div>
                    <p className="text-sm font-bold text-slate-700">No matching leave or resignation requests</p>
                    <p className="text-xs text-slate-400 mt-1">Try adjusting your search or filter criteria.</p>
                </div>
            ) : (
                <div className="space-y-3.5">
                    {requests.map((req) => {
                        const days = req.requestType === "leave" ? getDurationDays(req.startDate, req.endDate) : null;
                        return (
                            <div
                                key={req.id}
                                className="bg-white rounded-2xl border border-slate-200/90 hover:border-slate-300 p-5 shadow-2xs hover:shadow-sm transition-all space-y-3.5"
                            >
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <img
                                            src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(req.staffEmail || req.staffName)}`}
                                            alt=""
                                            className="w-10 h-10 rounded-full border border-slate-200 bg-slate-50 shrink-0"
                                        />
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Link
                                                    href={`/admin/user-details/${req.staffUserId}?tab=leave_requests`}
                                                    className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition-colors"
                                                >
                                                    {req.staffName}
                                                </Link>
                                                {req.staffId && (
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">
                                                        {req.staffId}
                                                    </span>
                                                )}
                                                {req.department && (
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                                                        {req.department}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[11px] text-slate-400 mt-0.5">
                                                {req.staffEmail} · Submitted {formatIST(req.createdAt)} IST
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                        <span
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border ${
                                                req.requestType === "resign"
                                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                                    : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                            }`}
                                        >
                                            {req.requestType === "resign"
                                                ? "Resignation"
                                                : `${req.leaveType || "Leave"} Leave`}
                                        </span>
                                        <span
                                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusBadge(
                                                req.status
                                            )}`}
                                        >
                                            {req.status}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 font-semibold text-slate-700">
                                        <span className="material-symbols-outlined text-[15px] text-indigo-500">date_range</span>
                                        {req.requestType === "leave"
                                            ? `${req.startDate} → ${req.endDate}`
                                            : `Last Working Day: ${req.lastWorkingDay}`}
                                    </span>
                                    {days !== null && (
                                        <span className="px-2.5 py-1.5 rounded-lg bg-indigo-50/70 border border-indigo-100 text-[11px] font-bold text-indigo-700">
                                            {days} {days === 1 ? "day" : "days"}
                                        </span>
                                    )}
                                </div>

                                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{req.reason}</p>

                                {req.handoverNotes && (
                                    <div className="text-xs text-slate-600 bg-slate-50/80 rounded-xl px-3.5 py-2.5 border border-slate-200/70 flex items-start gap-2">
                                        <span className="material-symbols-outlined text-[16px] text-slate-400 mt-0.5">assignment_turned_in</span>
                                        <span>
                                            <strong className="text-slate-700">Handover:</strong> {req.handoverNotes}
                                        </span>
                                    </div>
                                )}

                                {req.status === "pending" ? (
                                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                                        <input
                                            type="text"
                                            value={reviewNotes[req.id] || ""}
                                            onChange={(e) =>
                                                setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                                            }
                                            placeholder="Optional admin remark / approval note..."
                                            className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                disabled={processingId === req.id}
                                                onClick={() => handleReview(req.id, "approved")}
                                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-2xs transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-[15px]">check</span>
                                                Approve
                                            </button>
                                            <button
                                                type="button"
                                                disabled={processingId === req.id}
                                                onClick={() => handleReview(req.id, "rejected")}
                                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-2xs transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-[15px]">close</span>
                                                Reject
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    (req.adminNote || req.reviewedByName) && (
                                        <div className="pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 flex items-center gap-1.5">
                                            <span className="material-symbols-outlined text-[14px] text-slate-400">verified_user</span>
                                            <span>
                                                Reviewed by <strong className="text-slate-800">{req.reviewedByName || "Admin"}</strong>
                                                {req.reviewedAt ? ` on ${formatIST(req.reviewedAt)} IST` : ""}
                                                {req.adminNote ? ` — "${req.adminNote}"` : ""}
                                            </span>
                                        </div>
                                    )
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
