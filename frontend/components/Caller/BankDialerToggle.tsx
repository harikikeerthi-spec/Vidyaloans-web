"use client";

import React, { useEffect, useState } from "react";
import { useDialer } from "@/contexts/DialerContext";
import { useAuth } from "@/contexts/AuthContext";
import { authApi } from "@/lib/api";
import ConnectDialerCard from "./ConnectDialerCard";

export default function BankDialerToggle({
  dashboardType = "Bank",
}: {
  dashboardType?: string;
}) {
  const {
    status,
    pairingCode,
    secondsRemaining,
    webConnected,
    mobileConnected,
    pairingLoading,
    connect,
    disconnect,
  } = useDialer();
  const { user } = useAuth();

  const resolvedDashboard = (dashboardType || "Bank").trim();
  const userScope = ((user as any)?.id || (user as any)?.email || "anon").toLowerCase();
  const phoneStorageKey = `vidyaloans_universal_dialer_phone:${resolvedDashboard.toLowerCase()}:${userScope}`;

  const sanitizeTenDigits = (val: string) => {
    const digits = String(val || "").replace(/\D/g, "");
    return digits.length > 10 ? digits.slice(-10) : digits;
  };

  const [registeredPhone, setRegisteredPhone] = useState("");
  const [openModal, setOpenModal] = useState(false);

  useEffect(() => {
    let active = true;
    const resolvePhone = async () => {
      try {
        const stored = localStorage.getItem(phoneStorageKey) || "";
        const direct =
          (user as any)?.mobile ||
          (user as any)?.phoneNumber ||
          (user as any)?.phone ||
          (user as any)?.contactNumber ||
          "";
        let resolved = sanitizeTenDigits(stored || direct);

        if (resolved.length !== 10 && user?.email) {
          const dashRes: any = await authApi.getDashboard(user.email).catch(() => null);
          const fresh = dashRes?.user || dashRes?.data || {};
          const fetchedPhone =
            fresh.mobile || fresh.phoneNumber || fresh.phone || fresh.contactNumber || "";
          resolved = sanitizeTenDigits(fetchedPhone);
        }

        if (active && resolved) {
          setRegisteredPhone(resolved);
          if (!stored && resolved.length === 10) {
            localStorage.setItem(phoneStorageKey, resolved);
          }
        }
      } catch {
        // ignore
      }
    };
    resolvePhone();
    return () => {
      active = false;
    };
  }, [user, phoneStorageKey]);

  const isOn = status === "connected" || status === "awaiting_pair";
  const isHealthy = status === "connected" && webConnected && mobileConnected;
  const isMobileOffline = status === "connected" && !mobileConnected;

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const handleToggle = async () => {
    if (pairingLoading) return;
    if (isOn) {
      disconnect();
      return;
    }

    let clean = sanitizeTenDigits(
      (typeof window !== "undefined" ? localStorage.getItem(phoneStorageKey) : "") ||
        registeredPhone
    );

    if (clean.length !== 10 && user?.email) {
      try {
        const dashRes: any = await authApi.getDashboard(user.email);
        const fresh = dashRes?.user || dashRes?.data || {};
        clean = sanitizeTenDigits(
          fresh.mobile || fresh.phoneNumber || fresh.phone || fresh.contactNumber || ""
        );
      } catch {
        // ignore
      }
    }

    setOpenModal(true);
    if (clean.length === 10) {
      try {
        localStorage.setItem(phoneStorageKey, clean);
      } catch {
        // ignore
      }
      setRegisteredPhone(clean);
      await connect(resolvedDashboard, clean);
    }
  };

  return (
    <>
      {/* Top Navbar: Toggle Button Only */}
      <div
        className={`hidden md:flex items-center gap-3 px-3.5 py-1.5 rounded-full border transition-all shadow-xs ${
          isHealthy
            ? "border-indigo-200 bg-[#EEF2FF]"
            : isMobileOffline
              ? "border-rose-200 bg-rose-50"
              : status === "awaiting_pair"
                ? "border-indigo-200 bg-indigo-50/70"
                : "border-[#E2E8F0] bg-white"
        }`}
      >
        <button
          type="button"
          onClick={() => setOpenModal(true)}
          className="flex items-center gap-2 text-left cursor-pointer"
          title="Open Universal Dialer settings"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isHealthy
                ? "bg-[#4F46E5] animate-pulse"
                : isMobileOffline
                  ? "bg-rose-500"
                  : status === "awaiting_pair"
                    ? "bg-amber-500 animate-pulse"
                    : "bg-slate-300"
            }`}
          />
          <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">
            {isHealthy
              ? "Dialer ON"
              : isMobileOffline
                ? "Mobile Disconnected"
                : status === "awaiting_pair"
                  ? `Pair: ${pairingCode || "------"} (${formatCountdown(secondsRemaining)})`
                  : "Dialer"}
          </span>
        </button>

        {/* On / Off Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          disabled={pairingLoading}
          onClick={handleToggle}
          title={isOn ? "Turn Dialer OFF" : "Turn Dialer ON"}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
            isOn
              ? isMobileOffline
                ? "bg-rose-500"
                : "bg-[#4F46E5]"
              : "bg-slate-300"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
              isOn ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {/* Dialer Popup Modal */}
      {openModal && (
        <div
          className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setOpenModal(false)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#4F46E5] text-[20px]">
                  phonelink_ring
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  Connect to Universal Dialer ({resolvedDashboard})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-5">
              <ConnectDialerCard dashboardType={resolvedDashboard} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
