"use client";

import React, { useState } from "react";
import { callerApi } from "@/lib/api";

interface DialerCallButtonProps {
  phoneNumber: string;
  leadId?: string;
  leadName?: string;
  size?: "xs" | "sm" | "md";
  label?: string;
  className?: string;
  onSuccess?: (message: string, mode: "live" | "mock") => void;
  onError?: (message: string) => void;
}

export default function DialerCallButton({
  phoneNumber,
  leadId,
  leadName,
  size = "sm",
  label = "Call",
  className = "",
  onSuccess,
  onError,
}: DialerCallButtonProps) {
  const [calling, setCalling] = useState(false);

  const handleDial = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!phoneNumber || calling) return;

    setCalling(true);
    try {
      const res: any = await callerApi.initiateDialerCall({
        phoneNumber,
        leadId,
        leadName,
      });
      const msg =
        res?.message || `Call initiated to ${phoneNumber}`;
      onSuccess?.(msg, res?.mode === "live" ? "live" : "mock");
    } catch (err: any) {
      const msg = err?.message || "Failed to connect to mobile dialer";
      onError?.(msg);
    } finally {
      setCalling(false);
    }
  };

  const sizeClasses =
    size === "xs"
      ? "px-2 py-1 text-[10px] rounded-md gap-1"
      : size === "md"
        ? "px-3.5 py-2 text-xs rounded-xl gap-1.5"
        : "px-2.5 py-1.5 text-[11px] rounded-lg gap-1";

  return (
    <button
      type="button"
      onClick={handleDial}
      disabled={calling || !phoneNumber}
      title={`Call ${phoneNumber} via Mobile APK Dialer`}
      className={`inline-flex items-center font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors cursor-pointer shadow-2xs ${sizeClasses} ${className}`}
    >
      <span
        className={`material-symbols-outlined ${
          size === "xs" ? "text-[13px]" : "text-[15px]"
        } ${calling ? "animate-spin" : ""}`}
      >
        {calling ? "progress_activity" : "call"}
      </span>
      <span>{calling ? "Dialing..." : label}</span>
    </button>
  );
}
