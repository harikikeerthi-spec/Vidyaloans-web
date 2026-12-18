"use client";

import { useCallback, useEffect, useState } from "react";
import { staffProfileApi } from "@/lib/api";
import { formatIST } from "@/lib/utils";

interface HrRequest {
    id: string;
    requestType: "leave" | "resign";
    leaveType?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    lastWorkingDay?: string | null;
    reason: string;
    handoverNotes?: string;
    status: "pending" | "approved" | "rejected" | "cancelled";
    reviewedByName?: string | null;
    reviewedAt?: string | null;
    adminNote?: string;
    createdAt: string;
}

interface StaffStatus {
    isOnLeave: boolean;
    isResigned: boolean;
    status: string;
    staffId: string;
    department: string;
    designation: string;
}

const LEAVE_TYPES = [
    { value: "casual", label: "Casual Leave" },
    { value: "sick", label: "Sick Leave" },
    { value: "earned", label: "Earned / Privilege Leave" },
    { value: "emergency", label: "Emergency Leave" },
    { value: "unpaid", label: "Loss of Pay / Unpaid" },
];

export default function StaffLeaveResignPage() {
    const [requestType, setRequestType] = useState<"leave" | "resign">("leave");
    const [leaveType, setLeaveType] = useState("casual");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [lastWorkingDay, setLastWorkingDay] = useState("");
    const [reason, setReason] = useState("");
    const [handoverNotes, setHandoverNotes] = useState("");

    const [requests, setRequests] = useState<HrRequest[]>([]);
    const [staffStatus, setStaffStatus] = useState<StaffStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [cancellingId, setCancellingId] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

    const loadRequests = useCallback(async () => {
        setLoading(true);
        try {
            const res: any = await staffProfileApi.getMyHrRequests();
            setRequests(Array.isArray(res?.requests) ? res.requests : []);
            if (res?.staffStatus) setStaffStatus(res.staffStatus);
        } catch (err: any) {
            setFeedback({ type: "error", text: err?.message || "Failed to load your requests." });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadRequests();
    }, [loadRequests]);

    const leaveDays = (() => {
        if (!startDate || !endDate) return 0;
        const s = new Date(startDate);
        const e = new Date(endDate);
        if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
        return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    })();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFeedback(null);

        if (!reason.trim()) {
            setFeedback({ type: "error", text: "Please provide a reason for your request." });
            return;
        }
        if (requestType === "leave") {
            if (!startDate || !endDate) {
                setFeedback({ type: "error", text: "Please select both start date and end date." });
                return;
            }
            if (new Date(endDate) < new Date(startDate)) {
                setFeedback({ type: "error", text: "End date cannot be earlier than start date." });
                return;
            }
        } else if (!lastWorkingDay) {
            setFeedback({ type: "error", text: "Please select your proposed last working day." });
            return;
        }

        setSubmitting(true);
        try {
            await staffProfileApi.submitHrRequest({
                requestType,
                leaveType: requestType === "leave" ? leaveType : undefined,
                startDate: requestType === "leave" ? startDate : undefined,
                endDate: requestType === "leave" ? endDate : undefined,
                lastWorkingDay: requestType === "resign" ? lastWorkingDay : undefined,
                reason: reason.trim(),
                handoverNotes: handoverNotes.trim() || undefined,
            });
            setFeedback({
                type: "success",
                text:
                    requestType === "leave"
                        ? "Leave application submitted to Admin for review."
                        : "Resignation request submitted to Admin for review.",
            });
            setStartDate("");
            setEndDate("");
            setLastWorkingDay("");
            setReason("");
            setHandoverNotes("");
            await loadRequests();
        } catch (err: any) {
            setFeedback({ type: "error", text: err?.message || "Failed to submit request." });
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancel = async (id: string) => {
        setCancellingId(id);
        setFeedback(null);
        try {
            await staffProfileApi.cancelMyHrRequest(id);
            setFeedback({ type: "success", text: "Request cancelled." });
            await loadRequests();
        } catch (err: any) {
            setFeedback({ type: "error", text: err?.message || "Could not cancel request." });
        } finally {
            setCancellingId(null);
        }
    };

    const statusBadge = (status: HrRequest["status"]) => {
        if (status === "approved") return "bg-emerald-50 text-emerald-700 border-emerald-200";
        if (status === "rejected") return "bg-rose-50 text-rose-700 border-rose-200";
        if (status === "cancelled") return "bg-slate-100 text-slate-500 border-slate-200";
        return "bg-amber-50 text-amber-700 border-amber-200";
    };

    return (
        <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
            {/* Header + Current Status */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                            <span className="material-symbols-outlined text-[22px]">event_available</span>
                        </div>
                        <div>
                            <h1 className="text-xl font-bold text-slate-900">Leave & Resignation Portal</h1>
                            <p className="text-xs text-slate-500">
                                Submit leave applications or resignation requests directly to the Admin team.
                            </p>
                        </div>
                    </div>
                </div>

                {staffStatus && (
                    <div className="flex flex-wrap items-center gap-2.5">
                        {staffStatus.staffId && (
                            <span className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono font-semibold text-slate-700">
                                {staffStatus.staffId}
                            </span>
                        )}
                        {staffStatus.department && (
                            <span className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600">
                                {staffStatus.department}
                            </span>
                        )}
                        <span
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider border ${
                                staffStatus.isResigned
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : staffStatus.isOnLeave
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}
                        >
                            {staffStatus.isResigned ? "Resigned" : staffStatus.isOnLeave ? "On Leave" : "Active"}
                        </span>
                    </div>
                )}
            </div>

            {feedback && (
                <div
                    className={`rounded-xl px-4 py-3 text-sm font-medium border flex items-center gap-2.5 ${
                        feedback.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span className="material-symbols-outlined text-[18px]">
                        {feedback.type === "success" ? "check_circle" : "error"}
                    </span>
                    <span>{feedback.text}</span>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left: Application Form */}
                <form
                    onSubmit={handleSubmit}
                    className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5"
                >
                    <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setRequestType("leave")}
                            className={`py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                requestType === "leave"
                                    ? "bg-white text-indigo-600 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <span className="material-symbols-outlined text-[16px]">beach_access</span>
                            Apply for Leave
                        </button>
                        <button
                            type="button"
                            onClick={() => setRequestType("resign")}
                            className={`py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                requestType === "resign"
                                    ? "bg-white text-rose-600 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <span className="material-symbols-outlined text-[16px]">exit_to_app</span>
                            Resign
                        </button>
                    </div>

                    {requestType === "leave" ? (
                        <>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Leave Type
                                </label>
                                <select
                                    value={leaveType}
                                    onChange={(e) => setLeaveType(e.target.value)}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                >
                                    {LEAVE_TYPES.map((lt) => (
                                        <option key={lt.value} value={lt.value}>
                                            {lt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Start Date <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        End Date <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={endDate}
                                        min={startDate || undefined}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                            </div>

                            {leaveDays > 0 && (
                                <p className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2">
                                    Duration: {leaveDays} {leaveDays === 1 ? "day" : "days"}
                                </p>
                            )}
                        </>
                    ) : (
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                Proposed Last Working Day <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="date"
                                required
                                value={lastWorkingDay}
                                onChange={(e) => setLastWorkingDay(e.target.value)}
                                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                            />
                            <p className="text-[11px] text-slate-500 mt-1.5">
                                Once approved by Admin, your staff account will be marked as resigned.
                            </p>
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                            Reason <span className="text-rose-500">*</span>
                        </label>
                        <textarea
                            required
                            rows={3}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder={
                                requestType === "leave"
                                    ? "Explain the reason for your leave..."
                                    : "State your reason for resignation..."
                            }
                            className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                            Handover / Coverage Notes (Optional)
                        </label>
                        <textarea
                            rows={2}
                            value={handoverNotes}
                            onChange={(e) => setHandoverNotes(e.target.value)}
                            placeholder="Mention active student files or backup teammate..."
                            className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold uppercase tracking-wider text-white transition-all cursor-pointer disabled:opacity-50 ${
                            requestType === "leave"
                                ? "bg-indigo-600 hover:bg-indigo-700"
                                : "bg-rose-600 hover:bg-rose-700"
                        }`}
                    >
                        {submitting
                            ? "Submitting..."
                            : requestType === "leave"
                              ? "Submit Leave Application"
                              : "Submit Resignation Request"}
                    </button>
                </form>

                {/* Right: My Request History */}
                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">My Request History</h2>
                            <p className="text-xs text-slate-500">Live approval status from Admin</p>
                        </div>
                        <button
                            type="button"
                            onClick={loadRequests}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[15px]">refresh</span>
                            Refresh
                        </button>
                    </div>

                    {loading ? (
                        <div className="py-12 text-center text-sm text-slate-400">Loading your requests...</div>
                    ) : requests.length === 0 ? (
                        <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl">
                            <span className="material-symbols-outlined text-3xl text-slate-300 mb-2">inbox</span>
                            <p className="text-sm font-medium text-slate-600">No leave or resignation requests yet.</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {requests.map((req) => (
                                <div
                                    key={req.id}
                                    className="rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition-colors space-y-2.5"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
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
                                        <span className="text-[11px] text-slate-400">
                                            Submitted {formatIST(req.createdAt)} IST
                                        </span>
                                    </div>

                                    <div className="text-xs font-semibold text-slate-700">
                                        {req.requestType === "leave" ? (
                                            <span>
                                                Dates: {req.startDate} → {req.endDate}
                                            </span>
                                        ) : (
                                            <span>Proposed Last Working Day: {req.lastWorkingDay}</span>
                                        )}
                                    </div>

                                    <p className="text-sm text-slate-700">{req.reason}</p>

                                    {req.handoverNotes && (
                                        <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
                                            <span className="font-semibold">Handover:</span> {req.handoverNotes}
                                        </p>
                                    )}

                                    {req.adminNote && (
                                        <p className="text-xs text-slate-700 bg-indigo-50/70 border border-indigo-100 rounded-lg px-3 py-2">
                                            <span className="font-semibold">
                                                Admin Note ({req.reviewedByName || "Admin"}):
                                            </span>{" "}
                                            {req.adminNote}
                                        </p>
                                    )}

                                    {req.status === "pending" && (
                                        <div className="pt-1 flex justify-end">
                                            <button
                                                type="button"
                                                disabled={cancellingId === req.id}
                                                onClick={() => handleCancel(req.id)}
                                                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {cancellingId === req.id ? "Cancelling..." : "Cancel Request"}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
