"use client";

import React, { useState, useEffect, useCallback } from "react";
import { callerApi } from "@/lib/api";

export interface DialerCallLogItem {
  id: string;
  externalCallId?: string;
  phoneNumber: string;
  leadId?: string;
  leadName?: string;
  callerEmail?: string;
  callerName?: string;
  status: string;
  durationSeconds?: number;
  recordingUrl?: string;
  notes?: string;
  mode: "live" | "mock";
  startedAt: string;
  endedAt?: string;
}

interface DialerLogsPanelProps {
  refreshTrigger?: number;
  limit?: number;
}

export default function DialerLogsPanel({
  refreshTrigger = 0,
  limit = 25,
}: DialerLogsPanelProps) {
  const [logs, setLogs] = useState<DialerCallLogItem[]>([]);
  const [configured, setConfigured] = useState(false);
  const [mockMode, setMockMode] = useState(true);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await callerApi.getDialerLogs({ limit });
      setLogs(Array.isArray(res?.calls) ? res.calls : []);
      setConfigured(Boolean(res?.configured));
      setMockMode(Boolean(res?.mockMode));
      setRemoteError(res?.remoteError || null);
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, refreshTrigger]);

  const formatDuration = (sec?: number) => {
    if (typeof sec !== "number" || sec < 0) return "—";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <span className="material-symbols-outlined text-[18px]">phone_in_talk</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">Mobile APK Dialer Activity</h3>
              {configured && !mockMode ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Live Connected
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                  Pending APK Credentials (Mock Mode)
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              {configured && !mockMode
                ? "Calls clicked from the dashboard are routed to your mobile APK backend."
                : "Ready for your friend's DIALER_API_BASE_URL & DIALER_API_KEY in server/.env."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <span className={`material-symbols-outlined text-[15px] ${loading ? "animate-spin" : ""}`}>
            refresh
          </span>
          Refresh
        </button>
      </div>

      {remoteError && (
        <div className="px-5 py-2 bg-rose-50 border-b border-rose-100 text-xs text-rose-700">
          Remote dialer sync warning: {remoteError}
        </div>
      )}

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-500">Loading dialer call logs...</div>
      ) : logs.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">
          No dialer calls triggered yet. Click <strong>Call</strong> beside any phone number to test.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">Phone Number</th>
                <th className="py-2.5 px-4">Lead / Contact</th>
                <th className="py-2.5 px-4">Caller</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Duration</th>
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4 text-right">Recording</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">
                    {log.phoneNumber}
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{log.leadName || "—"}</td>
                  <td className="py-2.5 px-4 text-slate-600">{log.callerName || log.callerEmail || "—"}</td>
                  <td className="py-2.5 px-4">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {log.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{formatDuration(log.durationSeconds)}</td>
                  <td className="py-2.5 px-4 text-slate-500">
                    {new Date(log.startedAt).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {log.recordingUrl ? (
                      <a
                        href={log.recordingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-indigo-600 hover:underline font-semibold"
                      >
                        Listen
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
