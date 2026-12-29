"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { callerApi } from "@/lib/api";

export interface CallRecordingItem {
    id: string;
    externalCallId?: string | null;
    phoneNumber: string;
    leadId?: string | null;
    leadName?: string | null;
    callerId?: string | null;
    callerEmail?: string | null;
    callerName?: string | null;
    status: string;
    durationSeconds?: number | null;
    recordingUrl?: string | null;
    s3Key?: string | null;
    filename?: string | null;
    fileSizeBytes?: number | null;
    transcript?: string | null;
    summary?: string | null;
    sentiment?: string | null;
    actionItems?: string[] | null;
    transcriptionStatus?: "pending" | "processing" | "completed" | "failed" | null;
    transcriptionError?: string | null;
    transcribedAt?: string | null;
    notes?: string | null;
    mode?: string | null;
    startedAt: string;
    endedAt?: string | null;
}

interface CallRecordingsTabProps {
    phoneNumber?: string | null;
    leadId?: string | null;
    callerEmail?: string | null;
    studentName?: string | null;
    title?: string;
    subtitle?: string;
}

function formatDuration(seconds?: number | null): string {
    if (seconds === undefined || seconds === null || Number.isNaN(Number(seconds))) return "--";
    const total = Math.max(0, Math.floor(Number(seconds)));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatFileSize(bytes?: number | null): string {
    if (!bytes || bytes <= 0) return "--";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(value?: string | null): string {
    if (!value) return "--";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

function getStatusBadgeClass(status: string): string {
    const s = (status || "").toLowerCase();
    if (s === "completed" || s === "answered" || s === "connected") {
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
    }
    if (s === "in_progress" || s === "ringing" || s === "dialing" || s === "initiated") {
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
    }
    if (s === "s3_only" || s === "recorded") {
        return "bg-purple-50 text-purple-700 border-purple-200";
    }
    if (s === "failed" || s === "rejected" || s === "busy") {
        return "bg-rose-50 text-rose-700 border-rose-200";
    }
    if (s === "no_answer" || s === "missed") {
        return "bg-amber-50 text-amber-700 border-amber-200";
    }
    return "bg-slate-100 text-slate-700 border-slate-200";
}

export default function CallRecordingsTab({
    phoneNumber,
    leadId,
    callerEmail,
    studentName,
    title = "Call Recordings & Dialer History",
    subtitle = "Call logs and audio recordings fetched from AWS S3 and the Universal Dialer.",
}: CallRecordingsTabProps) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [calls, setCalls] = useState<CallRecordingItem[]>([]);
    const [s3Configured, setS3Configured] = useState(false);
    const [remoteError, setRemoteError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [onlyWithAudio, setOnlyWithAudio] = useState(false);
    const [transcribingId, setTranscribingId] = useState<string | null>(null);
    const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});

    const hasTarget = Boolean((phoneNumber && phoneNumber.trim()) || (leadId && leadId.trim()) || (callerEmail && callerEmail.trim()));

    const fetchRecordings = useCallback(async () => {
        if (!hasTarget) {
            setCalls([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const res: any = await callerApi.getDialerRecordings({
                phoneNumber: phoneNumber?.trim() || undefined,
                leadId: leadId?.trim() || undefined,
                callerEmail: callerEmail?.trim() || undefined,
                limit: 100,
            });
            setCalls(Array.isArray(res?.calls) ? res.calls : []);
            setS3Configured(Boolean(res?.s3Configured));
            setRemoteError(res?.remoteError || null);
        } catch (err: any) {
            setError(err?.message || "Failed to load call recordings");
        } finally {
            setLoading(false);
        }
    }, [hasTarget, phoneNumber, leadId, callerEmail]);

    useEffect(() => {
        fetchRecordings();
    }, [fetchRecordings]);

    const handleTranscribe = async (call: CallRecordingItem) => {
        if (!call.s3Key) return;
        setTranscribingId(call.id);
        setError(null);
        try {
            const res: any = await callerApi.transcribeDialerRecording({
                callId: call.id,
                s3Key: call.s3Key,
                filename: call.filename || undefined,
                phoneNumber: call.phoneNumber || undefined,
                leadName: call.leadName || studentName || undefined,
                callerName: call.callerName || undefined,
            });
            const updated = res?.call;
            if (updated) {
                setCalls((prev) =>
                    prev.map((c) =>
                        c.id === call.id || (c.s3Key && c.s3Key === call.s3Key)
                            ? {
                                  ...c,
                                  transcript: updated.transcript,
                                  summary: updated.summary,
                                  sentiment: updated.sentiment,
                                  actionItems: updated.actionItems,
                                  transcriptionStatus: updated.transcriptionStatus,
                                  transcriptionError: updated.transcriptionError,
                                  transcribedAt: updated.transcribedAt,
                              }
                            : c
                    )
                );
            } else {
                await fetchRecordings();
            }
        } catch (err: any) {
            setError(err?.message || "Failed to transcribe recording");
        } finally {
            setTranscribingId(null);
        }
    };

    const filteredCalls = useMemo(() => {
        const q = search.trim().toLowerCase();
        return calls.filter((c) => {
            if (onlyWithAudio && !c.recordingUrl) return false;
            if (statusFilter !== "all" && (c.status || "").toLowerCase() !== statusFilter) return false;
            if (!q) return true;
            const hay = [
                c.phoneNumber,
                c.leadName,
                c.callerName,
                c.callerEmail,
                c.status,
                c.notes,
                c.s3Key,
                c.externalCallId,
                c.mode,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        });
    }, [calls, search, statusFilter, onlyWithAudio]);

    const stats = useMemo(() => {
        const totalCalls = calls.length;
        const withRecordings = calls.filter((c) => Boolean(c.recordingUrl)).length;
        const totalDuration = calls.reduce((acc, c) => acc + (Number(c.durationSeconds) || 0), 0);
        return { totalCalls, withRecordings, totalDuration };
    }, [calls]);

    const uniqueStatuses = useMemo(() => {
        const set = new Set<string>();
        calls.forEach((c) => {
            if (c.status) set.add(c.status.toLowerCase());
        });
        return Array.from(set);
    }, [calls]);

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                            <span className="material-symbols-outlined text-[20px]">record_voice_over</span>
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-900">{title}</h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                                {subtitle}
                                {studentName ? ` • ${studentName}` : ""}
                                {phoneNumber ? ` (${phoneNumber})` : ""}
                            </p>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-2.5">
                    <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            s3Configured
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                    >
                        <span className={`w-1.5 h-1.5 rounded-full ${s3Configured ? "bg-emerald-500" : "bg-amber-500"}`} />
                        {s3Configured ? "S3 Bucket Connected" : "S3 Not Configured"}
                    </span>
                    <button
                        type="button"
                        onClick={fetchRecordings}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                        <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>
                            refresh
                        </span>
                        Refresh
                    </button>
                </div>
            </div>

            {/* Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Call Logs</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.totalCalls}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">S3 Audio Recordings</div>
                    <div className="text-2xl font-bold text-indigo-700 mt-1 tabular-nums">{stats.withRecordings}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Call Duration</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{formatDuration(stats.totalDuration)}</div>
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center gap-3">
                <div className="relative flex-1">
                    <span className="material-symbols-outlined text-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">
                        search
                    </span>
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by caller, phone, notes, S3 key, or call ID..."
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-indigo-500"
                    >
                        <option value="all">All Statuses</option>
                        {uniqueStatuses.map((st) => (
                            <option key={st} value={st}>
                                {st.replace(/_/g, " ").toUpperCase()}
                            </option>
                        ))}
                    </select>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={onlyWithAudio}
                            onChange={(e) => setOnlyWithAudio(e.target.checked)}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        With Audio Only
                    </label>
                </div>
            </div>

            {/* Warnings / Errors */}
            {remoteError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px]">warning</span>
                    <span>Dialer notice: {remoteError}</span>
                </div>
            )}
            {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px]">error</span>
                    <span>{error}</span>
                </div>
            )}

            {/* Content */}
            {!hasTarget ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <span className="material-symbols-outlined text-[36px] text-slate-300">phone_disabled</span>
                    <p className="text-sm font-semibold text-slate-700 mt-2">No phone number or lead ID available</p>
                    <p className="text-xs text-slate-500 mt-1">
                        Add a phone number to this profile to view call logs and S3 call recordings.
                    </p>
                </div>
            ) : loading ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-xs font-medium text-slate-500 mt-3">Fetching call logs & S3 recordings...</p>
                </div>
            ) : filteredCalls.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <span className="material-symbols-outlined text-[36px] text-slate-300">graphic_eq</span>
                    <p className="text-sm font-semibold text-slate-700 mt-2">No call recordings found</p>
                    <p className="text-xs text-slate-500 mt-1">
                        {calls.length > 0
                            ? "Try adjusting your search or status filter."
                            : "No calls or S3 recordings matched this phone number or lead yet."}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredCalls.map((call) => (
                        <div
                            key={call.id}
                            className="bg-white rounded-xl border border-slate-200 p-4 hover:border-indigo-200 transition-colors"
                        >
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                {/* Call Metadata */}
                                <div className="space-y-2 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span
                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${getStatusBadgeClass(
                                                call.status
                                            )}`}
                                        >
                                            {(call.status || "unknown").replace(/_/g, " ")}
                                        </span>
                                        {call.mode && (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 uppercase">
                                                {call.mode}
                                            </span>
                                        )}
                                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                                            {call.phoneNumber || "Unknown Number"}
                                        </span>
                                        {call.leadName && (
                                            <span className="text-xs font-medium text-slate-600">• {call.leadName}</span>
                                        )}
                                        <span className="text-xs text-slate-400">•</span>
                                        <span className="text-xs font-semibold text-indigo-700 tabular-nums">
                                            Duration: {formatDuration(call.durationSeconds)}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1 text-[11px] text-slate-600">
                                        <div>
                                            <span className="text-slate-400 font-medium">Started: </span>
                                            <span className="font-medium text-slate-700">{formatDateTime(call.startedAt)}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 font-medium">Ended: </span>
                                            <span className="font-medium text-slate-700">{formatDateTime(call.endedAt)}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 font-medium">Caller: </span>
                                            <span className="font-medium text-slate-700">
                                                {call.callerName || call.callerEmail || "System"}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 font-medium">File Size: </span>
                                            <span className="font-medium text-slate-700">{formatFileSize(call.fileSizeBytes)}</span>
                                        </div>
                                    </div>

                                    {call.notes && (
                                        <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-3 py-1.5">
                                            <span className="font-semibold text-slate-500 mr-1.5">Notes:</span>
                                            {call.notes}
                                        </p>
                                    )}

                                    {call.s3Key && (
                                        <div className="text-[11px] text-slate-400 font-mono truncate" title={call.s3Key}>
                                            S3 Key: {call.s3Key}
                                        </div>
                                    )}
                                </div>

                                {/* Audio Player & Download */}
                                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0 lg:w-80">
                                    {call.recordingUrl ? (
                                        <>
                                            <audio
                                                controls
                                                preload="none"
                                                src={call.recordingUrl}
                                                className="w-full h-9"
                                            />
                                            <a
                                                href={call.recordingUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                download
                                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 text-xs font-semibold transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-[16px]">download</span>
                                                Download Recording
                                            </a>
                                            {call.s3Key && !call.summary && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleTranscribe(call)}
                                                    disabled={transcribingId === call.id || call.transcriptionStatus === "processing"}
                                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                                                >
                                                    <span className={`material-symbols-outlined text-[16px] ${transcribingId === call.id ? "animate-spin" : ""}`}>
                                                        {transcribingId === call.id ? "progress_activity" : "auto_awesome"}
                                                    </span>
                                                    {transcribingId === call.id || call.transcriptionStatus === "processing"
                                                        ? "Summarizing..."
                                                        : "Generate AI Summary"}
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500 text-center">
                                            No audio recording attached
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* AI Call Summary & Transcript */}
                            {(call.summary || call.transcript || call.transcriptionStatus === "processing" || call.transcriptionStatus === "pending" || call.transcriptionStatus === "failed") && (
                                <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
                                    {(call.transcriptionStatus === "processing" || call.transcriptionStatus === "pending") && !call.summary && (
                                        <div className="flex items-center gap-2 text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2">
                                            <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                                            <span>Transcribing and generating AI call summary...</span>
                                        </div>
                                    )}

                                    {call.transcriptionStatus === "failed" && call.transcriptionError && !call.summary && (
                                        <div className="flex items-center justify-between gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2">
                                            <span>Transcription failed: {call.transcriptionError}</span>
                                            {call.s3Key && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleTranscribe(call)}
                                                    className="px-2 py-1 rounded bg-white border border-rose-200 text-[11px] font-semibold hover:bg-rose-100 cursor-pointer"
                                                >
                                                    Retry
                                                </button>
                                            )}
                                        </div>
                                    )}

                                    {call.summary && (
                                        <div className="bg-indigo-50/50 border border-indigo-100 rounded-lg p-3 space-y-2">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                                                    <span className="material-symbols-outlined text-[16px] text-indigo-600">summarize</span>
                                                    AI Call Summary
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {call.sentiment && (
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                                                call.sentiment === "positive"
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                    : call.sentiment === "negative"
                                                                      ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                      : "bg-slate-100 text-slate-700 border-slate-200"
                                                            }`}
                                                        >
                                                            {call.sentiment}
                                                        </span>
                                                    )}
                                                    {call.transcript && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setExpandedTranscripts((prev) => ({
                                                                    ...prev,
                                                                    [call.id]: !prev[call.id],
                                                                }))
                                                            }
                                                            className="text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                                                        >
                                                            {expandedTranscripts[call.id] ? "Hide Transcript" : "View Transcript"}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            <p className="text-xs text-slate-700 leading-relaxed">{call.summary}</p>
                                            {Array.isArray(call.actionItems) && call.actionItems.length > 0 && (
                                                <div className="pt-1">
                                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                                        Action Items
                                                    </div>
                                                    <ul className="list-disc list-inside space-y-0.5 text-xs text-slate-700">
                                                        {call.actionItems.map((item, idx) => (
                                                            <li key={idx}>{item}</li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {call.transcript && expandedTranscripts[call.id] && (
                                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                                Full Call Transcript
                                            </div>
                                            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                                                {call.transcript}
                                            </pre>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
