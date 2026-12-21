"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { staffProfileApi } from "@/lib/api";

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

interface Teammate {
    id: string;
    name: string;
    email?: string;
    isResigned?: boolean;
}

const LEAVE_TYPES = [
    { value: "casual", label: "Casual Leave", dot: "bg-blue-500", pill: "bg-blue-50 text-blue-700 border-blue-200", quota: 12 },
    { value: "sick", label: "Sick Leave", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-700 border-amber-200", quota: 8 },
    { value: "earned", label: "Earned Leave", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 border-emerald-200", quota: 15 },
    { value: "emergency", label: "Emergency Leave", dot: "bg-purple-500", pill: "bg-purple-50 text-purple-700 border-purple-200", quota: 5 },
    { value: "unpaid", label: "Loss of Pay / Unpaid", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700 border-rose-200", quota: 0 },
];

function countWorkingDays(startStr?: string | null, endStr?: string | null): number {
    if (!startStr || !endStr) return 0;
    const start = new Date(startStr + "T00:00:00");
    const end = new Date(endStr + "T00:00:00");
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
    let working = 0;
    const cur = new Date(start);
    while (cur <= end) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) working += 1;
        cur.setDate(cur.getDate() + 1);
    }
    return working;
}

function formatCompactDateRange(startStr?: string | null, endStr?: string | null): string {
    if (!startStr) return "—";
    const s = new Date(startStr + "T00:00:00");
    if (Number.isNaN(s.getTime())) return `${startStr} → ${endStr || ""}`;
    const sDay = s.getDate();
    const sMon = s.toLocaleString("en-IN", { month: "short" });
    if (!endStr || endStr === startStr) return `${sDay} ${sMon}`;
    const e = new Date(endStr + "T00:00:00");
    if (Number.isNaN(e.getTime())) return `${startStr} → ${endStr}`;
    const eDay = e.getDate();
    const eMon = e.toLocaleString("en-IN", { month: "short" });
    if (sMon === eMon && s.getFullYear() === e.getFullYear()) {
        return `${sDay}–${eDay} ${sMon}`;
    }
    return `${sDay} ${sMon} – ${eDay} ${eMon}`;
}

export default function StaffLeaveResignPage() {
    const [requestType, setRequestType] = useState<"leave" | "resign">("leave");
    const [leaveType, setLeaveType] = useState("casual");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [lastWorkingDay, setLastWorkingDay] = useState("");
    const [reason, setReason] = useState("");
    const [backupTeammate, setBackupTeammate] = useState("");
    const [teammateSearch, setTeammateSearch] = useState("");
    const [teammateDropdownOpen, setTeammateDropdownOpen] = useState(false);
    const [handoverNotes, setHandoverNotes] = useState("");

    const [teammates, setTeammates] = useState<Teammate[]>([]);
    const [requests, setRequests] = useState<HrRequest[]>([]);
    const [staffStatus, setStaffStatus] = useState<StaffStatus | null>(null);
    const [historyFilter, setHistoryFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
    const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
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
            setLastSyncedAt(new Date());
        } catch (err: any) {
            setFeedback({ type: "error", text: err?.message || "Failed to load your requests." });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadRequests();
        staffProfileApi
            .getStaffMembersList()
            .then((res: any) => {
                const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
                setTeammates(list.filter((m: Teammate) => !m.isResigned));
            })
            .catch(() => {});
    }, [loadRequests]);

    const workingDays = useMemo(() => countWorkingDays(startDate, endDate), [startDate, endDate]);
    const totalCalendarDays = useMemo(() => {
        if (!startDate || !endDate) return 0;
        const s = new Date(startDate + "T00:00:00");
        const e = new Date(endDate + "T00:00:00");
        if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
        return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    }, [startDate, endDate]);

    // Dynamic leave balances computed from approved leave requests
    const balances = useMemo(() => {
        const used = { casual: 0, sick: 0, earned: 0 };
        let pendingCount = 0;
        for (const r of requests) {
            if (r.status === "pending") pendingCount += 1;
            if (r.requestType === "leave" && r.status === "approved") {
                const d = countWorkingDays(r.startDate, r.endDate) || 1;
                if (r.leaveType === "casual") used.casual += d;
                else if (r.leaveType === "sick") used.sick += d;
                else if (r.leaveType === "earned") used.earned += d;
            }
        }
        return {
            casualLeft: Math.max(0, 12 - used.casual),
            sickLeft: Math.max(0, 8 - used.sick),
            earnedLeft: Math.max(0, 15 - used.earned),
            pendingCount,
        };
    }, [requests]);

    const filteredTeammates = useMemo(() => {
        const q = teammateSearch.trim().toLowerCase();
        if (!q) return teammates;
        return teammates.filter(
            (t) =>
                t.name?.toLowerCase().includes(q) ||
                t.email?.toLowerCase().includes(q)
        );
    }, [teammates, teammateSearch]);

    const filteredHistory = useMemo(() => {
        if (historyFilter === "all") return requests;
        return requests.filter((r) => r.status === historyFilter);
    }, [requests, historyFilter]);

    const clearForm = () => {
        setStartDate("");
        setEndDate("");
        setLastWorkingDay("");
        setReason("");
        setBackupTeammate("");
        setTeammateSearch("");
        setHandoverNotes("");
        setFeedback(null);
    };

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

        const combinedHandover = [
            backupTeammate ? `Backup: ${backupTeammate}` : "",
            handoverNotes.trim(),
        ]
            .filter(Boolean)
            .join(" · ");

        setSubmitting(true);
        try {
            await staffProfileApi.submitHrRequest({
                requestType,
                leaveType: requestType === "leave" ? leaveType : undefined,
                startDate: requestType === "leave" ? startDate : undefined,
                endDate: requestType === "leave" ? endDate : undefined,
                lastWorkingDay: requestType === "resign" ? lastWorkingDay : undefined,
                reason: reason.trim(),
                handoverNotes: combinedHandover || undefined,
            });
            setFeedback({
                type: "success",
                text:
                    requestType === "leave"
                        ? "Leave application submitted to Admin for review."
                        : "Resignation request submitted to Admin for review.",
            });
            clearForm();
            setRequestType("leave");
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
            setFeedback({ type: "success", text: "Pending request cancelled." });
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

    const selectedLeaveMeta = LEAVE_TYPES.find((l) => l.value === leaveType) || LEAVE_TYPES[0];

    return (
        <div className="min-h-full bg-[#F8FAFC] p-5 lg:p-7">
            <div className="max-w-7xl mx-auto space-y-5">
                {/* Page Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h1 className="text-[20px] font-semibold text-slate-900 tracking-tight">
                            Leave &amp; Resignation Portal
                        </h1>
                        <p className="text-xs text-[#64748B] mt-0.5">
                            Assign a backup teammate, submit leave or resignation requests, and track Admin approvals.
                        </p>
                    </div>

                    {staffStatus && (
                        <div className="flex flex-wrap items-center gap-2">
                            {staffStatus.staffId && (
                                <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-xs font-mono font-semibold text-slate-700">
                                    {staffStatus.staffId}
                                </span>
                            )}
                            {staffStatus.department && (
                                <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-xs font-medium text-slate-600">
                                    {staffStatus.department}
                                </span>
                            )}
                            <span
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider border ${
                                    staffStatus.isResigned
                                        ? "bg-[#FFF1F2] text-[#E11D48] border-rose-200"
                                        : staffStatus.isOnLeave
                                          ? "bg-amber-50 text-amber-700 border-amber-200"
                                          : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                }`}
                            >
                                {staffStatus.isResigned ? "Resigned" : staffStatus.isOnLeave ? "On Leave" : "Active on Duty"}
                            </span>
                        </div>
                    )}
                </div>

                {feedback && (
                    <div
                        className={`rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium border flex items-center justify-between gap-2 ${
                            feedback.type === "success"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-[#FFF1F2] text-[#E11D48] border-rose-200"
                        }`}
                    >
                        <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-[17px]">
                                {feedback.type === "success" ? "check_circle" : "error"}
                            </span>
                            <span>{feedback.text}</span>
                        </div>
                        <button type="button" onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
                            <span className="material-symbols-outlined text-[16px]">close</span>
                        </button>
                    </div>
                )}

                {/* 60 / 40 Split Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left (~58%): Application Form */}
                    <form
                        onSubmit={handleSubmit}
                        className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4"
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                                <span
                                    className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                                        requestType === "resign"
                                            ? "bg-[#FFF1F2] text-[#E11D48]"
                                            : "bg-indigo-50 text-[#4F46E5]"
                                    }`}
                                >
                                    <span className="material-symbols-outlined text-[18px]">
                                        {requestType === "resign" ? "exit_to_app" : "beach_access"}
                                    </span>
                                </span>
                                <div>
                                    <h2 className="text-sm font-semibold text-slate-900">
                                        {requestType === "resign" ? "Staff Offboarding & Resignation" : "Apply for Leave"}
                                    </h2>
                                    <p className="text-[11px] text-[#64748B]">
                                        {requestType === "resign"
                                            ? "Submit your formal notice to the Admin team."
                                            : "Select dates and assign a backup teammate for coverage."}
                                    </p>
                                </div>
                            </div>

                            {requestType === "resign" && (
                                <button
                                    type="button"
                                    onClick={() => setRequestType("leave")}
                                    className="text-xs font-semibold text-[#4F46E5] hover:text-[#4338CA] cursor-pointer"
                                >
                                    ← Back to Leave
                                </button>
                            )}
                        </div>

                        {requestType === "leave" ? (
                            <>
                                {/* Leave Type Dropdown */}
                                <div>
                                    <label
                                        htmlFor="staff-leave-type"
                                        className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B] mb-1.5"
                                    >
                                        Leave Type
                                    </label>
                                    <div className="relative">
                                        <span
                                            className={`w-2.5 h-2.5 rounded-full ${selectedLeaveMeta.dot} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                                        />
                                        <select
                                            id="staff-leave-type"
                                            value={leaveType}
                                            onChange={(e) => setLeaveType(e.target.value)}
                                            className="w-full h-10 pl-8 pr-9 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] appearance-none cursor-pointer transition-all"
                                        >
                                            {LEAVE_TYPES.map((lt) => (
                                                <option key={lt.value} value={lt.value}>
                                                    {lt.label}
                                                </option>
                                            ))}
                                        </select>
                                        <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px] pointer-events-none">
                                            expand_more
                                        </span>
                                    </div>
                                </div>

                                {/* Dates + Live Working Day Counter */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                                    <div>
                                        <label className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B] mb-1.5">
                                            Start Date <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="date"
                                            required
                                            value={startDate}
                                            onChange={(e) => setStartDate(e.target.value)}
                                            className="w-full h-10 px-3 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] transition-all"
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
                                                End Date <span className="text-rose-500">*</span>
                                            </label>
                                            {totalCalendarDays > 0 && (
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-[#4F46E5] border border-indigo-100">
                                                    {workingDays} working {workingDays === 1 ? "day" : "days"}
                                                    {totalCalendarDays > workingDays ? ` (${totalCalendarDays} total)` : ""}
                                                </span>
                                            )}
                                        </div>
                                        <input
                                            type="date"
                                            required
                                            value={endDate}
                                            min={startDate || undefined}
                                            onChange={(e) => setEndDate(e.target.value)}
                                            className="w-full h-10 px-3 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] transition-all"
                                        />
                                    </div>
                                </div>
                            </>
                        ) : (
                            <div className="p-3.5 rounded-xl bg-[#FFF1F2]/60 border border-rose-200 space-y-2">
                                <label className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#E11D48]">
                                    Proposed Last Working Day <span className="text-rose-600">*</span>
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={lastWorkingDay}
                                    onChange={(e) => setLastWorkingDay(e.target.value)}
                                    className="w-full h-10 px-3 rounded-[10px] border border-rose-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#E11D48]"
                                />
                                <p className="text-[11px] text-rose-700">
                                    Once approved by Admin, your staff account is transitioned to resigned status.
                                </p>
                            </div>
                        )}

                        {/* Reason */}
                        <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B] mb-1.5">
                                Reason <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                required
                                rows={2}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder={
                                    requestType === "leave"
                                        ? `Brief reason for ${selectedLeaveMeta.label.toLowerCase()}...`
                                        : "State your reason for resignation..."
                                }
                                className="w-full p-3 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] transition-all"
                            />
                        </div>

                        {/* Backup Teammate Dropdown + Optional Handover Note */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="relative">
                                <label className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B] mb-1.5">
                                    Backup Teammate
                                </label>
                                <div className="relative">
                                    <input
                                        type="text"
                                        value={backupTeammate || teammateSearch}
                                        onFocus={() => setTeammateDropdownOpen(true)}
                                        onChange={(e) => {
                                            setBackupTeammate("");
                                            setTeammateSearch(e.target.value);
                                            setTeammateDropdownOpen(true);
                                        }}
                                        placeholder="Search colleague for coverage..."
                                        className="w-full h-10 pl-3 pr-8 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] transition-all"
                                    />
                                    {(backupTeammate || teammateSearch) ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setBackupTeammate("");
                                                setTeammateSearch("");
                                            }}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">close</span>
                                        </button>
                                    ) : (
                                        <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px] pointer-events-none">
                                            expand_more
                                        </span>
                                    )}
                                </div>

                                {teammateDropdownOpen && filteredTeammates.length > 0 && (
                                    <>
                                        <div
                                            className="fixed inset-0 z-20"
                                            onClick={() => setTeammateDropdownOpen(false)}
                                        />
                                        <div className="absolute z-30 mt-1 w-full max-h-44 overflow-y-auto bg-white border border-[#E2E8F0] rounded-xl shadow-lg py-1">
                                            {filteredTeammates.slice(0, 12).map((tm) => (
                                                <button
                                                    key={tm.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setBackupTeammate(tm.name);
                                                        setTeammateSearch("");
                                                        setTeammateDropdownOpen(false);
                                                    }}
                                                    className="w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 flex items-center justify-between gap-2 cursor-pointer"
                                                >
                                                    <span className="font-semibold text-slate-800 truncate">{tm.name}</span>
                                                    {tm.email && (
                                                        <span className="text-[10px] text-slate-400 truncate">{tm.email}</span>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    </>
                                )}
                            </div>

                            <div>
                                <label className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B] mb-1.5">
                                    Handover Notes (Optional)
                                </label>
                                <input
                                    type="text"
                                    value={handoverNotes}
                                    onChange={(e) => setHandoverNotes(e.target.value)}
                                    placeholder="Active files or urgent follow-ups..."
                                    className="w-full h-10 px-3 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-[#4F46E5] transition-all"
                                />
                            </div>
                        </div>

                        {/* Actionable Footer + De-emphasized Resign Link */}
                        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={clearForm}
                                className="px-3.5 py-2 rounded-[10px] text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                Clear Form
                            </button>

                            <button
                                type="submit"
                                disabled={submitting}
                                className={`px-5 py-2.5 rounded-[10px] text-xs font-semibold text-white transition-all cursor-pointer disabled:opacity-50 shadow-xs ${
                                    requestType === "leave"
                                        ? "bg-[#4F46E5] hover:bg-[#4338CA]"
                                        : "bg-[#E11D48] hover:bg-rose-700"
                                }`}
                            >
                                {submitting
                                    ? "Submitting..."
                                    : requestType === "leave"
                                      ? "Submit Leave Application"
                                      : "Submit Resignation Request"}
                            </button>
                        </div>

                        {requestType === "leave" && (
                            <div className="pt-1 text-right">
                                <button
                                    type="button"
                                    onClick={() => setRequestType("resign")}
                                    className="text-[11px] font-medium text-slate-400 hover:text-[#E11D48] transition-colors cursor-pointer"
                                >
                                    Need to resign? Start offboarding →
                                </button>
                            </div>
                        )}
                    </form>

                    {/* Right (~42%): Request History Panel */}
                    <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-semibold text-slate-900">Request History</h2>
                                <p className="text-[11px] text-[#64748B]">
                                    {lastSyncedAt
                                        ? `Updated ${lastSyncedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
                                        : "Syncing..."}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={loadRequests}
                                title="Refresh requests"
                                aria-label="Refresh requests"
                                className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer transition-colors"
                            >
                                <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>
                                    refresh
                                </span>
                            </button>
                        </div>

                        {/* Filter Pills */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                            {(["all", "pending", "approved", "rejected"] as const).map((pill) => {
                                const active = historyFilter === pill;
                                return (
                                    <button
                                        key={pill}
                                        type="button"
                                        onClick={() => setHistoryFilter(pill)}
                                        className={`px-3 py-1 rounded-full text-[11px] font-semibold capitalize border transition-all cursor-pointer ${
                                            active
                                                ? "bg-[#4F46E5] text-white border-[#4F46E5]"
                                                : "bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0] hover:bg-slate-100"
                                        }`}
                                    >
                                        {pill}
                                    </button>
                                );
                            })}
                        </div>

                        {loading ? (
                            <div className="py-10 text-center text-xs text-slate-400">Loading your requests...</div>
                        ) : filteredHistory.length === 0 ? (
                            <div className="py-10 px-4 text-center border border-dashed border-[#E2E8F0] rounded-xl bg-[#F8FAFC]/60">
                                <span className="material-symbols-outlined text-2xl text-slate-300 mb-1.5">inbox</span>
                                <p className="text-xs font-semibold text-slate-600">No requests found</p>
                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                    Submitted requests and admin remarks will appear here.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
                                {filteredHistory.map((req) => {
                                    const reqDays =
                                        req.requestType === "leave" ? countWorkingDays(req.startDate, req.endDate) : null;
                                    const leaveLabel =
                                        LEAVE_TYPES.find((l) => l.value === req.leaveType)?.label ||
                                        `${req.leaveType || "Leave"} Leave`;

                                    return (
                                        <div
                                            key={req.id}
                                            className="rounded-xl border border-[#E2E8F0] p-3.5 hover:border-slate-300 transition-colors space-y-2 bg-white"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="text-xs font-semibold text-slate-900">
                                                    {req.requestType === "resign" ? (
                                                        <span className="text-[#E11D48]">
                                                            Resignation · LWD {req.lastWorkingDay || "—"}
                                                        </span>
                                                    ) : (
                                                        <span>
                                                            {leaveLabel} · {formatCompactDateRange(req.startDate, req.endDate)}
                                                        </span>
                                                    )}
                                                </div>
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border shrink-0 ${statusBadge(
                                                        req.status
                                                    )}`}
                                                >
                                                    {req.status}
                                                </span>
                                            </div>

                                            <div className="text-[12px] text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                {reqDays !== null && (
                                                    <span>
                                                        {reqDays} working {reqDays === 1 ? "day" : "days"}
                                                    </span>
                                                )}
                                                {req.handoverNotes && (
                                                    <span className="truncate">· {req.handoverNotes}</span>
                                                )}
                                            </div>

                                            <p className="text-xs text-slate-700 line-clamp-2">{req.reason}</p>

                                            {req.adminNote && (
                                                <p className="text-[11px] text-slate-700 bg-indigo-50/70 border border-indigo-100 rounded-lg px-2.5 py-1.5">
                                                    <span className="font-semibold">
                                                        {req.reviewedByName || "Admin"}:
                                                    </span>{" "}
                                                    {req.adminNote}
                                                </p>
                                            )}

                                            {req.status === "pending" && (
                                                <div className="flex justify-end pt-0.5">
                                                    <button
                                                        type="button"
                                                        disabled={cancellingId === req.id}
                                                        onClick={() => handleCancel(req.id)}
                                                        className="text-[11px] font-semibold text-slate-500 hover:text-[#E11D48] transition-colors cursor-pointer disabled:opacity-50"
                                                    >
                                                        {cancellingId === req.id ? "Cancelling..." : "Withdraw"}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
