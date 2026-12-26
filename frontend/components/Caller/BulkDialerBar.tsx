"use client";

import React from "react";
import { useDialer, DialerLeadPayload } from "@/contexts/DialerContext";

interface BulkDialerBarProps {
  selectedLeads: DialerLeadPayload[];
  onClearSelection?: () => void;
}

export default function BulkDialerBar({
  selectedLeads,
  onClearSelection,
}: BulkDialerBarProps) {
  const {
    status,
    webConnected,
    mobileConnected,
    campaignState,
    startCampaign,
    stopCampaign,
    resumeCampaign,
  } = useDialer();

  const canBulkCall = status === "connected" && webConnected && mobileConnected;

  if (!campaignState.active && !campaignState.stopped && selectedLeads.length === 0) {
    return null;
  }

  return (
    <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
          <span className="material-symbols-outlined text-[18px]">phone_in_talk</span>
        </div>
        <div className="text-xs">
          {campaignState.active ? (
            <>
              <p className="font-bold">
                Calling {campaignState.currentLead?.name || campaignState.currentLead?.phone || "Lead"} (
                {campaignState.completed}/{campaignState.total})
              </p>
              <p className="text-[11px] text-slate-300">{campaignState.statusText}</p>
            </>
          ) : campaignState.stopped ? (
            <>
              <p className="font-bold text-amber-300">{campaignState.statusText}</p>
              <p className="text-[11px] text-slate-300">
                Progress: {campaignState.completed}/{campaignState.total}
              </p>
            </>
          ) : (
            <>
              <p className="font-bold">{selectedLeads.length} lead(s) selected for Universal Dialer</p>
              <p className="text-[11px] text-slate-300">
                {canBulkCall
                  ? "Web & Mobile APK are online — ready to bulk dial."
                  : "Pair your Mobile APK in Settings first to enable bulk calling."}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {campaignState.active ? (
          <button
            type="button"
            onClick={stopCampaign}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Stop (Hard Hangup)
          </button>
        ) : campaignState.stopped ? (
          <button
            type="button"
            onClick={resumeCampaign}
            disabled={!canBulkCall}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
          >
            Resume Calling
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => startCampaign(selectedLeads)}
              disabled={!canBulkCall || selectedLeads.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              Start Bulk Calling ({selectedLeads.length})
            </button>
            {onClearSelection && (
              <button
                type="button"
                onClick={onClearSelection}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Clear
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
