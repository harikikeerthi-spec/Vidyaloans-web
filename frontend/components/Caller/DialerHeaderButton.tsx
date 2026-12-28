"use client";

import React, { useState } from "react";
import { useDialer } from "@/contexts/DialerContext";
import ConnectDialerCard from "./ConnectDialerCard";

interface DialerHeaderButtonProps {
  dashboardType: string;
  className?: string;
}

export default function DialerHeaderButton({
  dashboardType,
  className = "",
}: DialerHeaderButtonProps) {
  const {
    status,
    pairingCode,
    secondsRemaining,
    webConnected,
    mobileConnected,
    pairingLoading,
    connect,
  } = useDialer();

  const [open, setOpen] = useState(false);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const handleClick = () => {
    setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={pairingLoading}
        className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all shadow-sm cursor-pointer ${
          status === "connected"
            ? webConnected && mobileConnected
              ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
              : "bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200"
            : status === "awaiting_pair"
              ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200"
              : "bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-200 hover:border-emerald-200"
        } ${className}`}
        title="Connect to Universal Dialer Mobile APK"
      >
        <span
          className={`w-2 h-2 rounded-full ${
            status === "connected"
              ? webConnected && mobileConnected
                ? "bg-emerald-500 animate-pulse"
                : "bg-rose-500"
              : status === "awaiting_pair"
                ? "bg-indigo-500 animate-pulse"
                : "bg-slate-400"
          }`}
        />
        <span className="material-symbols-outlined text-[15px]">
          {pairingLoading
            ? "progress_activity"
            : status === "connected" && !mobileConnected
              ? "phonelink_off"
              : "phonelink_ring"}
        </span>
        {status === "connected" ? (
          <span>
            {!mobileConnected
              ? "Mobile Disconnected"
              : !webConnected
                ? "Reconnecting..."
                : "Dialer Connected"}
          </span>
        ) : status === "awaiting_pair" ? (
          <span className="font-mono">
            Pair: {pairingCode} ({formatCountdown(secondsRemaining)})
          </span>
        ) : (
          <span>{pairingLoading ? "Connecting..." : "Connect to Dialer"}</span>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-emerald-600 text-[20px]">
                  phonelink_ring
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  Connect to Universal Dialer ({dashboardType})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-5">
              <ConnectDialerCard dashboardType={dashboardType} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
