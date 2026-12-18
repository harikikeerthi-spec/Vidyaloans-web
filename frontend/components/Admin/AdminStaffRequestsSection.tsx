"use client";

import { useCallback, useEffect, useState } from "react";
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

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-bold text-slate-900">Staff Leave & Resignation Requests</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Review pending staff leave applications and resignations. Approving automatically updates staff availability/status.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={loadRequests}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                >
                    <span className="material-symbols-outlined text-[16px]">refresh</span>
                    Refresh
                </button>
            </div>

            {/* KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Requests</p>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{counts.total}</p>
                </div>
                <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">Pending Review</p>
                    <p className="text-2xl font-extrabold text-amber-700 mt-1">{counts.pending}</p>
                </div>
                <div className="bg-white rounded-xl border border-emerald-200 p-4 shadow-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Approved</p>
                    <p className="text-2xl font-extrabold text-emerald-700 mt-1">{counts.approved}</p>
                </div>
                <div className="bg-white rounded-xl border border-rose-200 p-4 shadow-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">Rejected</p>
                    <p className="text-2xl font-extrabold text-rose-700 mt-1">{counts.rejected}</p>
                </div>
            </div>

            {toast && (
                <div
                    className={`rounded-xl px-4 py-3 text-sm font-medium border flex items-center gap-2 ${
                        toast.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span className="material-symbols-outlined text-[18px]">
                        {toast.type === "success" ? "check_circle" : "error"}
                    </span>
                    <span>{toast.text}</span>
                </div>
            )}

            {/* Filters */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                        search
                    </span>
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by staff name, ID, email, department, or reason..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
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
                        className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                        <option value="all">All Types</option>
                        <option value="leave">Leave ({counts.leave})</option>
                        <option value="resign">Resignation ({counts.resign})</option>
                    </select>
                </div>
            </div>

            {/* Requests List */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-400">
                    Loading staff leave & resignation requests...
                </div>
            ) : requests.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-12 text-center">
                    <span className="material-symbols-outlined text-4xl text-slate-300 mb-2">event_busy</span>
                    <p className="text-sm font-semibold text-slate-600">No matching leave or resignation requests.</p>
                </div>
            ) : (
                <div className="space-y-4">
                    {requests.map((req) => (
                        <div
                            key={req.id}
                            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
                        >
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="text-base font-bold text-slate-900">{req.staffName}</span>
                                    {req.staffId && (
                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-mono font-semibold">
                                            {req.staffId}
                                        </span>
                                    )}
                                    {req.department && (
                                        <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-600 text-[11px] font-medium">
                                            {req.department}
                                        </span>
                                    )}
                                    <span
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider border ${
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
                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${statusBadge(
                                            req.status
                                        )}`}
                                    >
                                        {req.status}
                                    </span>
                                </div>

                                <div className="text-xs text-slate-400">
                                    {req.staffEmail} · Submitted {formatIST(req.createdAt)} IST
                                </div>
                            </div>

                            <div className="text-xs font-semibold text-slate-700">
                                {req.requestType === "leave" ? (
                                    <span>
                                        Leave Period: {req.startDate} → {req.endDate}
                                    </span>
                                ) : (
                                    <span>Proposed Last Working Day: {req.lastWorkingDay}</span>
                                )}
                            </div>

                            <p className="text-sm text-slate-800">{req.reason}</p>

                            {req.handoverNotes && (
                                <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-100">
                                    <span className="font-semibold">Handover Notes:</span> {req.handoverNotes}
                                </p>
                            )}

                            {req.status === "pending" ? (
                                <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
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
                                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">check</span>
                                            Approve
                                        </button>
                                        <button
                                            type="button"
                                            disabled={processingId === req.id}
                                            onClick={() => handleReview(req.id, "rejected")}
                                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">close</span>
                                            Reject
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                (req.adminNote || req.reviewedByName) && (
                                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                                        Reviewed by <span className="font-semibold">{req.reviewedByName || "Admin"}</span>
                                        {req.reviewedAt ? ` on ${formatIST(req.reviewedAt)} IST` : ""}
                                        {req.adminNote ? ` — "${req.adminNote}"` : ""}
                                    </div>
                                )
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
