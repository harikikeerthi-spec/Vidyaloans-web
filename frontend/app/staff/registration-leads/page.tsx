"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useStaffLayout } from "@/app/staff/layout";
import { universityInquiryApi } from "@/lib/api";
import {
    Search,
    RefreshCw,
    Phone,
    Mail,
    Calendar,
    CheckCircle2,
    Clock,
    PhoneCall,
    Eye,
    X,
    Copy,
    Check,
    UserCheck,
    GraduationCap,
    Sparkles,
    Users,
} from "lucide-react";

interface LeadInquiry {
    id: string;
    name: string;
    email: string;
    mobile: string;
    universityName: string;
    type: string;
    status: string;
    assignedStaffId?: string | null;
    assignedStaffName?: string | null;
    assignedStaffEmail?: string | null;
    assignedAt?: string | null;
    createdAt: string;
    updatedAt: string;
}

const STATUS_STYLES: Record<string, string> = {
    pending: "bg-amber-50 text-amber-700 border-amber-200",
    contacted: "bg-sky-50 text-sky-700 border-sky-200",
    converted: "bg-emerald-50 text-emerald-700 border-emerald-200",
    approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
    closed: "bg-slate-100 text-slate-600 border-slate-200",
};

const TYPE_STYLES: Record<string, string> = {
    fasttrack: "bg-purple-50 text-purple-700 border-purple-200",
    callback: "bg-indigo-50 text-indigo-700 border-indigo-200",
    registration: "bg-emerald-50 text-emerald-700 border-emerald-200",
    contact: "bg-slate-100 text-slate-700 border-slate-200",
};

function formatDateIST(dateVal?: string | null): string {
    if (!dateVal) return "—";
    try {
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return "—";
        return new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        }).format(d);
    } catch {
        return "—";
    }
}

export default function StaffRegistrationLeadsPage() {
    const { user } = useAuth();
    const { fetchBadgeStats } = useStaffLayout();

    const [leads, setLeads] = useState<LeadInquiry[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [typeFilter, setTypeFilter] = useState<string>("all");
    const [scopeFilter, setScopeFilter] = useState<"mine" | "all">("mine");
    const [selectedLead, setSelectedLead] = useState<LeadInquiry | null>(null);
    const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    const isAdminOrLead = ["admin", "super_admin", "staff_admin"].includes(
        (user?.role || "").toLowerCase()
    );

    const showToast = (msg: string) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(null), 3000);
    };

    const fetchLeads = useCallback(async (isManual = false) => {
        if (isManual) setRefreshing(true);
        try {
            const json: any = await universityInquiryApi.getInquiries();
            if (json && json.success && Array.isArray(json.data)) {
                setLeads(json.data);
            } else if (Array.isArray(json)) {
                setLeads(json);
            }
        } catch (err) {
            console.error("Failed to fetch assigned leads:", err);
        } finally {
            setLoading(false);
            if (isManual) {
                setTimeout(() => setRefreshing(false), 300);
                showToast("Leads refreshed");
            }
        }
    }, []);

    useEffect(() => {
        fetchLeads();
        const interval = setInterval(() => fetchLeads(false), 25000);
        return () => clearInterval(interval);
    }, [fetchLeads]);

    const staffLeads = useMemo(() => {
        const staffId = (user?.id || "").toLowerCase();
        const staffEmail = (user?.email || "").toLowerCase();

        return leads.filter((lead) => {
            if (isAdminOrLead && scopeFilter === "all") return true;
            const assignedId = (lead.assignedStaffId || "").toLowerCase();
            const assignedEmail = (lead.assignedStaffEmail || "").toLowerCase();
            if (!assignedId && !assignedEmail) return false;
            return (
                (staffId && assignedId === staffId) ||
                (staffEmail && assignedId === staffEmail) ||
                (staffEmail && assignedEmail === staffEmail)
            );
        });
    }, [leads, user?.id, user?.email, isAdminOrLead, scopeFilter]);

    const filteredLeads = useMemo(() => {
        return staffLeads.filter((lead) => {
            if (statusFilter !== "all" && (lead.status || "").toLowerCase() !== statusFilter) {
                return false;
            }
            if (typeFilter !== "all" && (lead.type || "").toLowerCase() !== typeFilter) {
                return false;
            }
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const hay = [
                    lead.name,
                    lead.email,
                    lead.mobile,
                    lead.universityName,
                    lead.type,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [staffLeads, statusFilter, typeFilter, searchQuery]);

    const stats = useMemo(() => {
        const total = staffLeads.length;
        const pending = staffLeads.filter((l) => (l.status || "pending").toLowerCase() === "pending").length;
        const contacted = staffLeads.filter((l) => (l.status || "").toLowerCase() === "contacted").length;
        const converted = staffLeads.filter((l) => {
            const s = (l.status || "").toLowerCase();
            return s === "converted" || s === "approved";
        }).length;
        return { total, pending, contacted, converted };
    }, [staffLeads]);

    const handleUpdateStatus = async (id: string, newStatus: string) => {
        setActionLoadingId(id);
        try {
            const json: any = await universityInquiryApi.updateInquiryStatus(id, newStatus);
            if (json && json.success) {
                setLeads((prev) =>
                    prev.map((item) => (item.id === id ? { ...item, status: newStatus } : item))
                );
                if (selectedLead && selectedLead.id === id) {
                    setSelectedLead((prev) => (prev ? { ...prev, status: newStatus } : null));
                }
                showToast(`Lead marked as ${newStatus}`);
                fetchBadgeStats().catch(() => {});
            } else {
                showToast("Failed to update status");
            }
        } catch (err) {
            console.error("Failed to update lead status:", err);
            showToast("Failed to update status");
        } finally {
            setActionLoadingId(null);
        }
    };

    const handleCopy = (key: string, value: string) => {
        if (!value) return;
        navigator.clipboard.writeText(value);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1500);
    };

    return (
        <div className="space-y-6">
            {toastMessage && (
                <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    {toastMessage}
                </div>
            )}

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                        <UserCheck className="w-5 h-5 text-indigo-600" />
                        Assigned Registration Leads
                    </h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                        Student inquiries and registration leads assigned to you from Admin.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    {isAdminOrLead && (
                        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
                            <button
                                onClick={() => setScopeFilter("mine")}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    scopeFilter === "mine"
                                        ? "bg-indigo-600 text-white"
                                        : "text-slate-600 hover:bg-slate-100"
                                }`}
                            >
                                My Assigned
                            </button>
                            <button
                                onClick={() => setScopeFilter("all")}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    scopeFilter === "all"
                                        ? "bg-indigo-600 text-white"
                                        : "text-slate-600 hover:bg-slate-100"
                                }`}
                            >
                                All Leads
                            </button>
                        </div>
                    )}

                    <button
                        onClick={() => fetchLeads(true)}
                        disabled={refreshing}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Assigned</span>
                        <Users className="w-4 h-4 text-indigo-500" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 mt-2">{stats.total}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Pending</span>
                        <Clock className="w-4 h-4 text-amber-500" />
                    </div>
                    <p className="text-2xl font-bold text-amber-600 mt-2">{stats.pending}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Contacted</span>
                        <PhoneCall className="w-4 h-4 text-sky-500" />
                    </div>
                    <p className="text-2xl font-bold text-sky-600 mt-2">{stats.contacted}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Converted</span>
                        <Sparkles className="w-4 h-4 text-emerald-500" />
                    </div>
                    <p className="text-2xl font-bold text-emerald-600 mt-2">{stats.converted}</p>
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by student name, email, phone, or university..."
                        className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                </div>
                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="contacted">Contacted</option>
                    <option value="converted">Converted</option>
                    <option value="closed">Closed</option>
                </select>
                <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                    <option value="all">All Types</option>
                    <option value="callback">Callback</option>
                    <option value="fasttrack">Fast-Track</option>
                    <option value="registration">Registration</option>
                    <option value="contact">Contact</option>
                </select>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-slate-500 text-sm">
                        Loading assigned leads...
                    </div>
                ) : filteredLeads.length === 0 ? (
                    <div className="p-12 text-center">
                        <UserCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                        <p className="text-sm font-semibold text-slate-700">No assigned leads found</p>
                        <p className="text-xs text-slate-500 mt-1">
                            Leads assigned to you in Admin → Registration Leads will appear here.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    <th className="py-3.5 px-4">Student</th>
                                    <th className="py-3.5 px-4">Contact</th>
                                    <th className="py-3.5 px-4">University / Inquiry</th>
                                    <th className="py-3.5 px-4">Type</th>
                                    <th className="py-3.5 px-4">Assigned At</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {filteredLeads.map((lead) => {
                                    const statusKey = (lead.status || "pending").toLowerCase();
                                    const typeKey = (lead.type || "contact").toLowerCase();
                                    return (
                                        <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                                            <td className="py-3.5 px-4">
                                                <div className="font-semibold text-slate-900">{lead.name || "Unnamed"}</div>
                                                <div className="text-xs text-slate-400">
                                                    Created {formatDateIST(lead.createdAt)}
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-center gap-1.5 text-slate-700 text-xs">
                                                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                    <span className="truncate max-w-[180px]">{lead.email || "—"}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 text-slate-600 text-xs mt-1">
                                                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                    <span>{lead.mobile || "—"}</span>
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-start gap-1.5 max-w-[260px]">
                                                    <GraduationCap className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                                                    <span className="text-xs text-slate-700 line-clamp-2">
                                                        {lead.universityName || "—"}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <span
                                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${
                                                        TYPE_STYLES[typeKey] || TYPE_STYLES.contact
                                                    }`}
                                                >
                                                    {lead.type || "contact"}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                                                {formatDateIST(lead.assignedAt || lead.updatedAt)}
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <select
                                                    value={statusKey}
                                                    disabled={actionLoadingId === lead.id}
                                                    onChange={(e) => handleUpdateStatus(lead.id, e.target.value)}
                                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer focus:outline-none ${
                                                        STATUS_STYLES[statusKey] || STATUS_STYLES.pending
                                                    }`}
                                                >
                                                    <option value="pending">Pending</option>
                                                    <option value="contacted">Contacted</option>
                                                    <option value="converted">Converted</option>
                                                    <option value="closed">Closed</option>
                                                </select>
                                            </td>
                                            <td className="py-3.5 px-4 text-right">
                                                <button
                                                    onClick={() => setSelectedLead(lead)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition-colors cursor-pointer"
                                                >
                                                    <Eye className="w-3.5 h-3.5" />
                                                    Details
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Lead Details Modal */}
            {selectedLead && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">{selectedLead.name}</h2>
                                <p className="text-xs text-slate-500">Lead ID: {selectedLead.id}</p>
                            </div>
                            <button
                                onClick={() => setSelectedLead(null)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-6 space-y-4 text-sm">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <span className="text-[11px] font-semibold text-slate-400 uppercase">Email</span>
                                    <div className="flex items-center justify-between gap-2 mt-1">
                                        <a
                                            href={`mailto:${selectedLead.email}`}
                                            className="text-xs font-semibold text-indigo-600 hover:underline truncate"
                                        >
                                            {selectedLead.email || "—"}
                                        </a>
                                        {selectedLead.email && (
                                            <button
                                                onClick={() => handleCopy("email", selectedLead.email)}
                                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                            >
                                                {copiedKey === "email" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <span className="text-[11px] font-semibold text-slate-400 uppercase">Mobile</span>
                                    <div className="flex items-center justify-between gap-2 mt-1">
                                        <a
                                            href={`tel:${selectedLead.mobile}`}
                                            className="text-xs font-semibold text-indigo-600 hover:underline"
                                        >
                                            {selectedLead.mobile || "—"}
                                        </a>
                                        {selectedLead.mobile && (
                                            <button
                                                onClick={() => handleCopy("mobile", selectedLead.mobile)}
                                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                            >
                                                {copiedKey === "mobile" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[11px] font-semibold text-slate-400 uppercase">University / Inquiry Details</span>
                                <p className="text-xs text-slate-800 mt-1 whitespace-pre-wrap">
                                    {selectedLead.universityName || "—"}
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <span className="text-[11px] font-semibold text-slate-400 uppercase">Assigned At</span>
                                    <p className="text-slate-700 font-medium mt-1 flex items-center gap-1.5">
                                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                        {formatDateIST(selectedLead.assignedAt || selectedLead.updatedAt)}
                                    </p>
                                </div>
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <span className="text-[11px] font-semibold text-slate-400 uppercase">Lead Type</span>
                                    <p className="text-slate-700 font-medium mt-1 capitalize">{selectedLead.type || "contact"}</p>
                                </div>
                            </div>

                            <div>
                                <span className="text-[11px] font-semibold text-slate-400 uppercase block mb-2">
                                    Update Lead Status
                                </span>
                                <div className="flex flex-wrap gap-2">
                                    {["pending", "contacted", "converted", "closed"].map((st) => (
                                        <button
                                            key={st}
                                            disabled={actionLoadingId === selectedLead.id}
                                            onClick={() => handleUpdateStatus(selectedLead.id, st)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border capitalize transition-colors cursor-pointer ${
                                                (selectedLead.status || "pending").toLowerCase() === st
                                                    ? "bg-indigo-600 text-white border-indigo-600"
                                                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                            }`}
                                        >
                                            {st}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
