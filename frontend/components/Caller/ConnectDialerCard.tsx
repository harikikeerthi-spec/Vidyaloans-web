"use client";

import React, { useState, useEffect } from "react";
import { useDialer } from "@/contexts/DialerContext";
import { useAuth } from "@/contexts/AuthContext";

interface ConnectDialerCardProps {
  dashboardType?: string;
}

export default function ConnectDialerCard({
  dashboardType,
}: ConnectDialerCardProps) {
  const {
    status,
    pairingCode,
    secondsRemaining,
    partnerSite,
    pairedPhone,
    dashboardType: contextDashboardType,
    mockMode,
    webConnected,
    mobileConnected,
    pairingLoading,
    error,
    connect,
    disconnect,
    simulateMockPair,
  } = useDialer();

  const { user } = useAuth();
  const resolvedDashboard = (dashboardType || contextDashboardType || "Dashboard").trim();
  const userScope = ((user as any)?.id || (user as any)?.email || "anon").toLowerCase();
  const phoneStorageKey = `vidyaloans_universal_dialer_phone:${resolvedDashboard.toLowerCase()}:${userScope}`;
  const [agentPhone, setAgentPhone] = useState("");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(phoneStorageKey) || "";
      const profilePhone = (user as any)?.mobile || (user as any)?.phoneNumber || "";
      setAgentPhone(stored || profilePhone || "");
    } catch {
      // ignore
    }
  }, [user, phoneStorageKey]);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">phonelink_ring</span>
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Universal Dialer App Connection</h3>
            <p className="text-[11px] text-slate-500">
              Pair your mobile caller APK with {partnerSite || "this dashboard"} to place calls directly from your phone.
            </p>
          </div>
        </div>

        {mockMode && (
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
            Sandbox / Mock Mode
          </span>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {status === "disconnected" && (
        <div className="flex flex-col gap-3 bg-slate-50/80 p-4 rounded-xl border border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800">Pair your Mobile Dialer APK</p>
              <p>
                Enter the mobile number of the phone running the <strong>Universal Dialer APK</strong>, then click <strong>Connect to Dialer App</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  if (agentPhone.trim()) {
                    localStorage.setItem(phoneStorageKey, agentPhone.trim());
                  }
                } catch {
                  // ignore
                }
                connect(resolvedDashboard, agentPhone);
              }}
              disabled={pairingLoading}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer shadow-xs"
            >
              <span className={`material-symbols-outlined text-[16px] ${pairingLoading ? "animate-spin" : ""}`}>
                {pairingLoading ? "progress_activity" : "link"}
              </span>
              {pairingLoading ? "Generating Code..." : "Connect to Dialer App"}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-200/80">
            <label className="text-[11px] font-semibold text-slate-700 shrink-0">
              APK Mobile Number:
            </label>
            <input
              type="tel"
              value={agentPhone}
              onChange={(e) => setAgentPhone(e.target.value)}
              placeholder="e.g. +919876543210"
              className="flex-1 max-w-xs px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      )}

      {status === "awaiting_pair" && (
        <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                Enter this 6-digit code in Universal Dialer APK
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Open the Universal Dialer app on your phone and enter the code below. Expires in{" "}
                <strong className="font-mono text-indigo-800">{formatCountdown(secondsRemaining)}</strong>.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => connect(resolvedDashboard, agentPhone)}
                disabled={pairingLoading}
                className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer"
              >
                Regenerate
              </button>
              <button
                type="button"
                onClick={disconnect}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="px-5 py-3 rounded-xl bg-white border-2 border-indigo-300 font-mono text-3xl font-black tracking-[0.35em] text-indigo-900 shadow-xs">
              {pairingCode || "------"}
            </div>

            {mockMode && (
              <button
                type="button"
                onClick={simulateMockPair}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                Simulate Phone Paired (Mock Test)
              </button>
            )}
          </div>
        </div>
      )}

      {status === "connected" && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-emerald-900">
                Connected to Universal Dialer ({resolvedDashboard})
              </span>
              {pairedPhone && (
                <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-mono text-[11px] font-semibold text-emerald-800">
                  {pairedPhone}
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-slate-700">
                <span className={`w-2 h-2 rounded-full ${webConnected ? "bg-emerald-500" : "bg-rose-500"}`} />
                Web {webConnected ? "Online" : "Offline"}
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700">
                <span className={`w-2 h-2 rounded-full ${mobileConnected ? "bg-emerald-500" : "bg-rose-500"}`} />
                Mobile APK {mobileConnected ? "Online" : "Offline"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={disconnect}
            className="px-3.5 py-2 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer shrink-0"
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
