"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import CallerDashboard from "@/components/Caller/CallerDashboard";
import { DialerProvider } from "@/contexts/DialerContext";
import BankDialerToggle from "@/components/Caller/BankDialerToggle";

export default function CallerPortalPage() {
  const { user, isAuthenticated, isLoading, isStaff, isAdmin, logout } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 border-2 border-slate-200 border-t-indigo-600 rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">Loading Caller Portal...</p>
        </div>
      </div>
    );
  }

  const isCallerAuthorized =
    isAuthenticated &&
    ((user?.role || "").toLowerCase() === "caller" || isStaff || isAdmin);

  if (!isCallerAuthorized) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 flex items-center justify-center p-4 font-sans">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-md p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white flex items-center justify-center mx-auto shadow-md">
            <span className="material-symbols-outlined text-[28px]">headset_mic</span>
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">VidyaLoans Caller Portal</h1>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              Sign in with your Caller, Staff, or Admin account to access the bulk calling queue, dial prospects, and convert leads.
            </p>
          </div>

          {isAuthenticated && !isCallerAuthorized ? (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                Signed in as <strong>{user?.email}</strong> ({user?.role || "user"}). Caller Portal requires Caller, Staff, or Admin access.
              </div>
              <button
                type="button"
                onClick={() => logout()}
                className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Sign Out & Switch Account
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <Link
                href="/caller/login?redirect=/caller"
                className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">login</span>
                Sign In to Caller Dashboard
              </Link>
              <Link
                href="/"
                className="block text-xs font-semibold text-slate-500 hover:text-slate-800 pt-1"
              >
                ← Back to Home
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  const displayName =
    [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() ||
    user?.email ||
    "Caller";

  return (
    <DialerProvider dashboardType="Caller">
    <div className="min-h-screen bg-slate-50 font-sans">
      {/* Standalone Caller Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white flex items-center justify-center shadow-xs">
              <span className="material-symbols-outlined text-[19px]">headset_mic</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 tracking-tight">VidyaLoans Caller Portal</span>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Live Queue
                </span>
              </div>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                Outbound Dialer & Lead Acquisition Workspace
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <BankDialerToggle dashboardType="Caller" />
            <div className="text-right hidden sm:block">
              <p className="text-xs font-bold text-slate-900 leading-tight">{displayName}</p>
              <p className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                {user?.role || "Caller"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">logout</span>
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="p-4 sm:p-6 lg:p-8">
        <CallerDashboard />
      </main>
    </div>
    </DialerProvider>
  );
}
