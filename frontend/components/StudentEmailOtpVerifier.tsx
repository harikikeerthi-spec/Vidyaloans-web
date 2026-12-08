"use client";

import { useState, useEffect } from "react";
import { authApi } from "@/lib/api";

interface StudentEmailOtpVerifierProps {
    email: string;
    verificationToken: string;
    onVerified: (token: string, verifiedEmail: string) => void;
    onReset: () => void;
    createUserOnVerify?: boolean;
    name?: string;
    phone?: string;
    className?: string;
}

/**
 * Reusable 1-place Student Email OTP verification widget used across
 * Admin, Staff Onboarding, and Agent Lead Submission portals.
 */
export default function StudentEmailOtpVerifier({
    email,
    verificationToken,
    onVerified,
    onReset,
    createUserOnVerify = false,
    name,
    phone,
    className = "",
}: StudentEmailOtpVerifierProps) {
    const cleanEmail = (email || "").trim().toLowerCase();
    const isEmailValid = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanEmail);

    const [otpSent, setOtpSent] = useState(false);
    const [otp, setOtp] = useState("");
    const [sending, setSending] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [verifiedEmail, setVerifiedEmail] = useState<string>(() =>
        verificationToken && isEmailValid ? cleanEmail : ""
    );

    const isVerified = Boolean(verificationToken) && isEmailValid && verifiedEmail === cleanEmail;

    // Reset verification if the email address changes
    useEffect(() => {
        if (verifiedEmail && cleanEmail !== verifiedEmail) {
            setVerifiedEmail("");
            setOtpSent(false);
            setOtp("");
            setError(null);
            onReset();
        }
    }, [cleanEmail, verifiedEmail, onReset]);

    // Sync local state if verificationToken is cleared externally
    useEffect(() => {
        if (!verificationToken && verifiedEmail) {
            setVerifiedEmail("");
            setOtpSent(false);
            setOtp("");
            setError(null);
        }
    }, [verificationToken, verifiedEmail]);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    const handleSendOtp = async () => {
        if (!isEmailValid) {
            setError("Enter a valid student email address first.");
            return;
        }
        setSending(true);
        setError(null);
        try {
            const res = await authApi.sendStudentEmailOtp(cleanEmail);
            if (res?.success) {
                setOtpSent(true);
                setCooldown(45);
            } else {
                setError(res?.message || "Failed to send verification OTP.");
            }
        } catch (err: any) {
            setError(err?.message || "Failed to send verification OTP.");
        } finally {
            setSending(false);
        }
    };

    const handleVerifyOtp = async () => {
        const cleanOtp = otp.replace(/\D/g, "").slice(0, 6);
        if (cleanOtp.length !== 6) {
            setError("Enter the 6-digit OTP sent to the student's email.");
            return;
        }
        setVerifying(true);
        setError(null);
        try {
            const res = await authApi.verifyStudentEmailOtp(
                cleanEmail,
                cleanOtp,
                createUserOnVerify ? { createUser: true, name, phone } : undefined,
            );
            if (res?.success && res?.emailVerificationToken) {
                setVerifiedEmail(cleanEmail);
                onVerified(res.emailVerificationToken, cleanEmail);
            } else {
                setError(res?.message || "Invalid OTP. Please try again.");
            }
        } catch (err: any) {
            setError(err?.message || "Invalid or expired OTP.");
        } finally {
            setVerifying(false);
        }
    };

    return (
        <div className={`mt-2 space-y-2 ${className}`}>
            {isVerified ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                    <span className="material-symbols-outlined text-[14px]">verified</span>
                    <span>Student email verified via OTP</span>
                </div>
            ) : (
                <div className="p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-100 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold text-indigo-900 flex items-center gap-1">
                            <span className="material-symbols-outlined text-[14px] text-indigo-600">mark_email_read</span>
                            Student Email OTP Verification Required
                        </span>
                        <button
                            type="button"
                            onClick={handleSendOtp}
                            disabled={sending || !isEmailValid || cooldown > 0}
                            className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#3730A3] text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                            {sending
                                ? "Sending..."
                                : cooldown > 0
                                    ? `Resend (${cooldown}s)`
                                    : otpSent
                                        ? "Resend OTP"
                                        : "Send OTP"}
                        </button>
                    </div>

                    {otpSent && (
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={otp}
                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                placeholder="Enter 6-digit OTP"
                                className="flex-1 h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono tracking-widest text-slate-900 focus:outline-none focus:border-[#3730A3]"
                            />
                            <button
                                type="button"
                                onClick={handleVerifyOtp}
                                disabled={verifying || otp.length !== 6}
                                className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                            >
                                {verifying ? "Verifying..." : "Verify OTP"}
                            </button>
                        </div>
                    )}

                    {error && (
                        <p className="text-[11px] font-medium text-rose-600">{error}</p>
                    )}
                </div>
            )}
        </div>
    );
}
