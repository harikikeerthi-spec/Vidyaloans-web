"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { callerApi } from "@/lib/api";
import { format } from "date-fns";
import DialerCallButton from "./DialerCallButton";
import DialerLogsPanel from "./DialerLogsPanel";
import ConnectDialerCard from "./ConnectDialerCard";
import BulkDialerBar from "./BulkDialerBar";

type CallerLeadStatus =
  | "pending"
  | "no_answer"
  | "busy"
  | "callback"
  | "interested"
  | "not_interested"
  | "converted";

interface CallHistoryEntry {
  id: string;
  timestamp: string;
  status: CallerLeadStatus;
  notes?: string;
  callerName?: string;
  nextFollowUpAt?: string;
}

interface CallerLead {
  id: string;
  batchId: string;
  batchName: string;
  name: string;
  phone: string;
  email?: string;
  country?: string;
  university?: string;
  loanAmount?: string;
  source?: string;
  notes?: string;
  status: CallerLeadStatus;
  callAttempts: number;
  lastCalledAt?: string;
  nextFollowUpAt?: string;
  convertedAt?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  isRegistered?: boolean;
  registrationStatus?: "registered" | "pending_mobile_otp" | "not_registered";
  callHistory: CallHistoryEntry[];
  createdAt: string;
}

interface CallerBatch {
  id: string;
  name: string;
  importedBy?: string;
  totalImported: number;
  createdAt: string;
}

const STATUS_META: Record<
  CallerLeadStatus,
  { label: string; badge: string; dot: string }
> = {
  pending: {
    label: "Pending Call",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
  },
  interested: {
    label: "Interested",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  callback: {
    label: "Callback",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
  },
  no_answer: {
    label: "No Answer",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    dot: "bg-blue-500",
  },
  busy: {
    label: "Busy / Switched Off",
    badge: "bg-orange-50 text-orange-700 border-orange-200",
    dot: "bg-orange-500",
  },
  not_interested: {
    label: "Not Interested",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
  },
  converted: {
    label: "Converted Lead",
    badge: "bg-purple-50 text-purple-700 border-purple-200",
    dot: "bg-purple-600",
  },
};

function parseBulkText(raw: string): Array<Record<string, string>> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes("\t") ? "\t" : ",";
  const splitLine = (line: string) =>
    line
      .split(delimiter)
      .map((cell) => cell.replace(/^"|"$/g, "").trim());

  const firstCols = splitLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.some((c) =>
    ["name", "full name", "student", "phone", "mobile", "contact", "email"].includes(c),
  );

  const startIndex = hasHeader ? 1 : 0;
  const rows: Array<Record<string, string>> = [];

  for (let i = startIndex; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    if (cols.every((c) => !c)) continue;

    if (hasHeader) {
      const rowObj: Record<string, string> = {};
      firstCols.forEach((header, idx) => {
        const val = cols[idx] || "";
        if (["name", "full name", "student", "student name"].includes(header)) {
          rowObj.name = val;
        } else if (["phone", "mobile", "phone number", "contact", "number"].includes(header)) {
          rowObj.phone = val;
        } else if (header.includes("email")) {
          rowObj.email = val;
        } else if (header.includes("country") || header.includes("destination")) {
          rowObj.country = val;
        } else if (header.includes("university")) {
          rowObj.university = val;
        } else if (header.includes("amount") || header.includes("loan")) {
          rowObj.loanAmount = val;
        } else if (header.includes("note")) {
          rowObj.notes = val;
        }
      });
      if (rowObj.phone || rowObj.name) rows.push(rowObj);
    } else {
      // Positional fallback: Name, Phone, Email, Country, Loan Amount, Notes
      // If first column looks like a phone number and second doesn't, swap
      const c0 = cols[0] || "";
      const c1 = cols[1] || "";
      const c0IsPhone = /^[\d+\-\s()]{7,}$/.test(c0) && !/[a-zA-Z]/.test(c0);
      rows.push({
        name: c0IsPhone ? c1 || "Unknown Contact" : c0,
        phone: c0IsPhone ? c0 : c1,
        email: cols[2] || "",
        country: cols[3] || "",
        loanAmount: cols[4] || "",
        notes: cols[5] || "",
      });
    }
  }

  return rows;
}

export default function CallerDashboard() {
  const [leads, setLeads] = useState<CallerLead[]>([]);
  const [batches, setBatches] = useState<CallerBatch[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  // Active Calling Workspace State
  const [activeLead, setActiveLead] = useState<CallerLead | null>(null);
  const [callStatus, setCallStatus] = useState<CallerLeadStatus>("interested");
  const [callNotes, setCallNotes] = useState<string>("");
  const [followUpAt, setFollowUpAt] = useState<string>("");
  const [savingCall, setSavingCall] = useState(false);

  // Bulk Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [batchName, setBatchName] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  // Single Contact Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [singleForm, setSingleForm] = useState({
    name: "",
    phone: "",
    email: "",
    country: "",
    loanAmount: "",
    notes: "",
  });
  const [addingSingle, setAddingSingle] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [showDialerLogs, setShowDialerLogs] = useState(false);
  const [dialerRefresh, setDialerRefresh] = useState(0);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await callerApi.getLeads();
      if (res?.success && res?.data) {
        setLeads(Array.isArray(res.data.leads) ? res.data.leads : []);
        setBatches(Array.isArray(res.data.batches) ? res.data.batches : []);
        setCounts(res.data.counts || {});
      }
    } catch (err) {
      console.error("Failed to load caller leads:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const parsedPreview = useMemo(() => parseBulkText(bulkText), [bulkText]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      if (batchFilter !== "all" && l.batchId !== batchFilter) return false;
      if (q) {
        const hay = `${l.name} ${l.phone} ${l.email || ""} ${l.country || ""} ${l.batchName} ${l.notes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, statusFilter, batchFilter, search]);

  const openCallerForLead = (lead: CallerLead) => {
    setActiveLead(lead);
    setCallStatus(lead.status === "pending" ? "interested" : lead.status);
    setCallNotes(lead.notes || "");
    setFollowUpAt(lead.nextFollowUpAt || "");
  };

  const startCallingQueue = () => {
    const nextPending =
      filteredLeads.find((l) => l.status === "pending") ||
      filteredLeads.find((l) => l.status === "callback") ||
      filteredLeads[0];
    if (!nextPending) {
      showToast("No contacts in the current queue to call.");
      return;
    }
    openCallerForLead(nextPending);
  };

  const handleSaveCallOutcome = async (moveNext: boolean) => {
    if (!activeLead) return;
    setSavingCall(true);
    try {
      const res: any = await callerApi.updateLeadCall(activeLead.id, {
        status: callStatus,
        notes: callNotes,
        nextFollowUpAt: callStatus === "callback" ? followUpAt : undefined,
        incrementAttempt: true,
      });

      if (res?.success && res?.data) {
        const updatedLead: CallerLead = res.data;
        const nextLeads = leads.map((l) => (l.id === updatedLead.id ? updatedLead : l));
        setLeads(nextLeads);
        showToast(`Saved call outcome for ${updatedLead.name}`);

        if (moveNext) {
          const next = nextLeads.find(
            (l) => l.id !== updatedLead.id && (l.status === "pending" || l.status === "callback"),
          );
          if (next) {
            openCallerForLead(next);
          } else {
            setActiveLead(null);
            showToast("Queue complete! No more pending or callback contacts.");
          }
        } else {
          setActiveLead(updatedLead);
        }
        loadData();
      }
    } catch (err: any) {
      alert(err?.message || "Failed to save call outcome.");
    } finally {
      setSavingCall(false);
    }
  };

  const handleConvertToLead = async (lead: CallerLead) => {
    try {
      const res: any = await callerApi.convertLead(lead.id);
      if (res?.success) {
        showToast(res.message || `${lead.name} converted to lead!`);
        if (activeLead?.id === lead.id && res.data) {
          setActiveLead(res.data);
        }
        loadData();
      }
    } catch (err: any) {
      alert(err?.message || "Failed to convert lead.");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!batchName) {
      setBatchName(file.name.replace(/\.(csv|txt)$/i, ""));
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || "");
      setBulkText(content);
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedPreview.length === 0) return;
    setImporting(true);
    setImportMessage(null);
    try {
      const res: any = await callerApi.importBulk({
        batchName: batchName.trim() || undefined,
        rows: parsedPreview,
      });
      if (res?.success) {
        setShowImportModal(false);
        setBulkText("");
        setBatchName("");
        showToast(res.message || `Imported ${res.importedCount} contacts`);
        loadData();
      } else {
        setImportMessage(res?.message || "No valid rows could be imported.");
      }
    } catch (err: any) {
      setImportMessage(err?.message || "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handleAddSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleForm.phone.trim()) return;
    setAddingSingle(true);
    try {
      const res: any = await callerApi.createLead(singleForm);
      if (res?.success) {
        setShowAddModal(false);
        setSingleForm({ name: "", phone: "", email: "", country: "", loanAmount: "", notes: "" });
        showToast("Contact added to calling queue");
        loadData();
      }
    } catch (err: any) {
      alert(err?.message || "Failed to add contact");
    } finally {
      setAddingSingle(false);
    }
  };

  const handleDeleteLead = async (id: string) => {
    if (!confirm("Remove this contact from the caller queue?")) return;
    try {
      await callerApi.deleteLead(id);
      if (activeLead?.id === id) setActiveLead(null);
      loadData();
    } catch (err: any) {
      alert(err?.message || "Failed to delete contact");
    }
  };

  const downloadSampleCsv = () => {
    const sample = [
      "Name,Phone,Email,Country,Loan Amount,Notes",
      "Aarav Sharma,+919876543210,aarav@example.com,USA,45 Lakhs,MS CS Fall 2026",
      "Priya Nair,+919123456789,priya@example.com,Germany,25 Lakhs,TU Munich admit",
      "Rohan Verma,+919988776655,rohan@example.com,UK,35 Lakhs,Asked for callback",
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "caller-bulk-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const conversionRate =
    (counts.total || 0) > 0
      ? Math.round((((counts.interested || 0) + (counts.converted || 0)) / (counts.total || 1)) * 100)
      : 0;

  return (
    <div className="space-y-6 font-sans max-w-[1400px] mx-auto animate-fade-in">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-xl flex items-center gap-2 border border-slate-700">
          <span className="material-symbols-outlined text-emerald-400 text-[18px]">check_circle</span>
          <span>{toast}</span>
        </div>
      )}

      {/* Executive Header */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white flex items-center justify-center shadow-sm shrink-0">
            <span className="material-symbols-outlined text-[24px]">headset_mic</span>
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">Caller Dialer & Lead Acquisition</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                Outbound Queue
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
              Import bulk contact lists (CSV or pasted rows), dial prospects directly from the queue, log call outcomes, and convert interested callers into qualified student leads.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">person_add</span>
            Add Contact
          </button>
          <button
            type="button"
            onClick={() => {
              setImportMessage(null);
              setShowImportModal(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">upload_file</span>
            Import Bulk Data
          </button>
          <button
            type="button"
            onClick={() => setShowDialerLogs((prev) => !prev)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showDialerLogs
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">phone_in_talk</span>
            APK Dialer Logs
          </button>
          <button
            type="button"
            onClick={startCallingQueue}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm shadow-indigo-500/20 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">call</span>
            Start Calling Queue
          </button>
        </div>
      </div>

      {showDialerLogs && (
        <div className="space-y-4">
          <ConnectDialerCard dashboardType="Caller" />
          <BulkDialerBar
            selectedLeads={filteredLeads
              .filter((l) => l.phone)
              .slice(0, 50)
              .map((l) => ({
                phone: l.phone,
                name: l.name,
                externalRef: l.id,
                consentSource: "vidyaloans_caller_queue",
              }))}
          />
          <DialerLogsPanel refreshTrigger={dialerRefresh} />
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {[
          { label: "Total Contacts", value: counts.total || 0, icon: "contacts", color: "text-slate-700", bg: "bg-slate-100" },
          { label: "Pending Calls", value: counts.pending || 0, icon: "pending_actions", color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Interested Leads", value: counts.interested || 0, icon: "local_fire_department", color: "text-emerald-600", bg: "bg-emerald-50" },
          { label: "Callbacks", value: counts.callback || 0, icon: "event_repeat", color: "text-amber-600", bg: "bg-amber-50" },
          { label: "Converted", value: counts.converted || 0, icon: "verified", color: "text-purple-600", bg: "bg-purple-50" },
          { label: "Interest Rate", value: `${conversionRate}%`, icon: "trending_up", color: "text-indigo-600", bg: "bg-indigo-50" },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">{kpi.label}</span>
              <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{kpi.value}</p>
            </div>
            <div className={`w-9 h-9 rounded-xl ${kpi.bg} ${kpi.color} flex items-center justify-center shrink-0`}>
              <span className="material-symbols-outlined text-[19px]">{kpi.icon}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Active Power-Dialer Panel */}
      {activeLead && (
        <div className="bg-gradient-to-br from-indigo-50/80 via-white to-purple-50/60 rounded-2xl border-2 border-indigo-200 p-6 shadow-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-indigo-100 pb-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white font-black text-lg flex items-center justify-center shadow-sm">
                {(activeLead.name?.[0] || "C").toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900">{activeLead.name}</h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${STATUS_META[activeLead.status]?.badge}`}>
                    {STATUS_META[activeLead.status]?.label}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    · {activeLead.callAttempts} attempt{activeLead.callAttempts === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-1 flex-wrap text-xs text-slate-600">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeLead.phone);
                      showToast(`Copied ${activeLead.phone}`);
                    }}
                    className="inline-flex items-center gap-1 font-mono font-bold text-slate-800 hover:text-indigo-700 cursor-pointer"
                    title="Copy phone number"
                  >
                    <span>{activeLead.phone}</span>
                    <span className="material-symbols-outlined text-[14px] text-slate-400">content_copy</span>
                  </button>
                  <DialerCallButton
                    phoneNumber={activeLead.phone}
                    leadId={activeLead.id}
                    leadName={activeLead.name}
                    size="xs"
                    label="Dial APK"
                    onSuccess={(msg) => {
                      showToast(msg);
                      setDialerRefresh((n) => n + 1);
                    }}
                    onError={(msg) => showToast(msg)}
                  />
                  {activeLead.email && (
                    <span className="inline-flex items-center gap-1.5">
                      <span>· {activeLead.email}</span>
                      {activeLead.isRegistered ? (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                          title="Registered — Email OTP & Mobile OTP verified"
                        >
                          <span className="material-symbols-outlined text-[11px] text-emerald-600">check_circle</span>
                          Registered
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200"
                          title="Not registered on the platform yet"
                        >
                          Not Registered
                        </span>
                      )}
                    </span>
                  )}
                  {activeLead.country && <span>· Destination: <strong>{activeLead.country}</strong></span>}
                  {activeLead.loanAmount && <span>· Loan: <strong>{activeLead.loanAmount}</strong></span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeLead.status !== "converted" && (
                <button
                  type="button"
                  onClick={() => handleConvertToLead(activeLead)}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">person_check</span>
                  Convert to Lead
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveLead(null)}
                className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
                title="Close Dialer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Select Call Disposition
                </label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "interested", label: "Interested (Hot Lead)" },
                      { id: "callback", label: "Callback Scheduled" },
                      { id: "no_answer", label: "No Answer" },
                      { id: "busy", label: "Busy / Switched Off" },
                      { id: "not_interested", label: "Not Interested" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCallStatus(opt.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        callStatus === opt.id
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {callStatus === "callback" && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Callback Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    value={followUpAt}
                    onChange={(e) => setFollowUpAt(e.target.value)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Call Notes & Discussion Summary
                </label>
                <textarea
                  rows={3}
                  value={callNotes}
                  onChange={(e) => setCallNotes(e.target.value)}
                  placeholder="E.g. Student has offer from TU Munich, looking for ₹30L non-collateral loan..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  disabled={savingCall}
                  onClick={() => handleSaveCallOutcome(true)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px]">skip_next</span>
                  {savingCall ? "Saving..." : "Save & Next Contact"}
                </button>
                <button
                  type="button"
                  disabled={savingCall}
                  onClick={() => handleSaveCallOutcome(false)}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Save Outcome Only
                </button>
              </div>
            </div>

            {/* Call History */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 max-h-64 overflow-y-auto">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Call History ({activeLead.callHistory?.length || 0})
              </h4>
              {activeLead.callHistory && activeLead.callHistory.length > 0 ? (
                <div className="space-y-2">
                  {activeLead.callHistory.map((h) => (
                    <div key={h.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">
                          {STATUS_META[h.status]?.label || h.status}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {format(new Date(h.timestamp), "dd MMM, hh:mm a")}
                        </span>
                      </div>
                      {h.notes && <p className="text-slate-600 mt-1">{h.notes}</p>}
                      {h.callerName && (
                        <p className="text-[10px] text-slate-400 mt-0.5">By {h.callerName}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">No previous call attempts logged.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">search</span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, phone, email, country, or batch..."
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-indigo-500 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-indigo-500 cursor-pointer"
          >
            <option value="all">All Batches ({batches.length})</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.totalImported})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-indigo-500 cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {Object.entries(STATUS_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadData}
            className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>refresh</span>
            Refresh
          </button>
        </div>
      </div>

      {/* Contacts Queue Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-xs font-semibold text-slate-500">
            <div className="w-8 h-8 border-2 border-slate-200 border-t-indigo-600 rounded-full animate-spin mx-auto mb-3" />
            Loading caller queue...
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="py-16 text-center space-y-3 px-4">
            <span className="material-symbols-outlined text-4xl text-slate-300">phone_in_talk</span>
            <p className="text-sm font-bold text-slate-700">No contacts in your calling queue yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Upload a CSV file or paste rows from Excel/Google Sheets to start dialing prospects and converting leads.
            </p>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">upload_file</span>
              Import Bulk Data
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-5">Contact</th>
                  <th className="py-3.5 px-4">Phone</th>
                  <th className="py-3.5 px-4">Destination & Loan</th>
                  <th className="py-3.5 px-4">Batch</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Attempts / Notes</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLeads.map((lead) => {
                  const meta = STATUS_META[lead.status] || STATUS_META.pending;
                  return (
                    <tr
                      key={lead.id}
                      className={`hover:bg-slate-50/70 transition-colors ${activeLead?.id === lead.id ? "bg-indigo-50/40" : ""}`}
                    >
                      <td className="py-3.5 px-5">
                        <p className="font-bold text-slate-900">{lead.name}</p>
                        {lead.email && (
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <p className="text-[11px] text-slate-500">{lead.email}</p>
                            {lead.isRegistered ? (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                                title="Registered — Email OTP & Mobile OTP verified"
                              >
                                <span className="material-symbols-outlined text-[11px] text-emerald-600">check_circle</span>
                                Registered
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200"
                                title="Not registered on the platform yet"
                              >
                                Not Registered
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(lead.phone);
                              showToast(`Copied ${lead.phone}`);
                            }}
                            className="font-mono font-semibold text-slate-800 hover:text-indigo-700 inline-flex items-center gap-1.5 cursor-pointer"
                            title="Copy phone number"
                          >
                            <span>{lead.phone}</span>
                            <span className="material-symbols-outlined text-[13px] text-slate-400">content_copy</span>
                          </button>
                          <DialerCallButton
                            phoneNumber={lead.phone}
                            leadId={lead.id}
                            leadName={lead.name}
                            size="xs"
                            label="Call"
                            onSuccess={(msg) => {
                              showToast(msg);
                              setDialerRefresh((n) => n + 1);
                            }}
                            onError={(msg) => showToast(msg)}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-800">{lead.country || "—"}</p>
                        {lead.loanAmount && <p className="text-[11px] text-slate-500">{lead.loanAmount}</p>}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                          {lead.batchName}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${meta.badge}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-[220px]">
                        <p className="text-[11px] font-semibold text-slate-700">
                          {lead.callAttempts} call{lead.callAttempts === 1 ? "" : "s"}
                        </p>
                        {lead.notes && (
                          <p className="text-[11px] text-slate-500 truncate" title={lead.notes}>
                            {lead.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCallerForLead(lead)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[14px]">edit_note</span>
                            Log Call
                          </button>
                          {(lead.status === "interested" || lead.status === "callback") && (
                            <button
                              type="button"
                              onClick={() => handleConvertToLead(lead)}
                              className="px-2.5 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold cursor-pointer"
                              title="Convert to Registration Lead"
                            >
                              Convert
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteLead(lead.id)}
                            className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Delete"
                          >
                            <span className="material-symbols-outlined text-[16px]">delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bulk Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" onClick={() => setShowImportModal(false)}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 space-y-4 my-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Import Bulk Calling Data</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload a CSV file or paste rows directly from Excel / Google Sheets. Duplicate phone numbers are skipped automatically.
                </p>
              </div>
              <button type="button" onClick={() => setShowImportModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleImportSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Batch / Campaign Name</label>
                  <input
                    type="text"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    placeholder="E.g. Fall 2026 Leads - Batch 1"
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Upload CSV / TXT File</label>
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleFileUpload}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-semibold cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-500">
                    Paste CSV / Excel Rows (Name, Phone, Email, Country, Loan Amount, Notes)
                  </label>
                  <button
                    type="button"
                    onClick={downloadSampleCsv}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Download Sample CSV
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"Name,Phone,Email,Country,Loan Amount,Notes\nAarav Sharma,+919876543210,aarav@example.com,USA,45 Lakhs,MS CS"}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl font-mono text-[11px] focus:outline-none focus:border-indigo-500"
                />
              </div>

              {parsedPreview.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <p className="text-[11px] font-bold text-slate-700">
                    Preview: {parsedPreview.length} valid contact(s) detected
                  </p>
                  <div className="max-h-32 overflow-y-auto space-y-1 text-[11px]">
                    {parsedPreview.slice(0, 5).map((r, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-100">
                        <span className="font-semibold text-slate-800">{r.name || "Unknown"}</span>
                        <span className="font-mono text-indigo-700">{r.phone}</span>
                        <span className="text-slate-500">{r.country || "—"}</span>
                      </div>
                    ))}
                    {parsedPreview.length > 5 && (
                      <p className="text-[10px] text-slate-400 text-center">
                        + {parsedPreview.length - 5} more rows
                      </p>
                    )}
                  </div>
                </div>
              )}

              {importMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {importMessage}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={importing || parsedPreview.length === 0}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {importing ? "Importing..." : `Import ${parsedPreview.length} Contacts`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Single Contact Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setShowAddModal(false)}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Add Contact to Calling Queue</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">✕</button>
            </div>
            <form onSubmit={handleAddSingleSubmit} className="space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="Full Name *"
                value={singleForm.name}
                onChange={(e) => setSingleForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
              />
              <input
                type="tel"
                required
                placeholder="Phone Number * (e.g. +919876543210)"
                value={singleForm.phone}
                onChange={(e) => setSingleForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                value={singleForm.email}
                onChange={(e) => setSingleForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Target Country"
                  value={singleForm.country}
                  onChange={(e) => setSingleForm((f) => ({ ...f, country: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
                />
                <input
                  type="text"
                  placeholder="Loan Amount"
                  value={singleForm.loanAmount}
                  onChange={(e) => setSingleForm((f) => ({ ...f, loanAmount: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Notes..."
                value={singleForm.notes}
                onChange={(e) => setSingleForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl resize-none"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer">Cancel</button>
                <button type="submit" disabled={addingSingle} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-semibold disabled:opacity-50 cursor-pointer">
                  {addingSingle ? "Adding..." : "Add Contact"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
