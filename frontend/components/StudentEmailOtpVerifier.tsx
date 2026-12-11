"use client";

import { useState, useEffect, useRef } from "react";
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
 * Admin, Staff Onboarding, Registration, and Agent Lead Submission portals.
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
    const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
    const [sending, setSending] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [verifiedEmail, setVerifiedEmail] = useState<string>(() =>
        verificationToken && isEmailValid ? cleanEmail : ""
    );

    const otpRefs = useRef<(HTMLInputElement | null)[]>([]);
    const otpCode = otpDigits.join("");
    const isVerified = Boolean(verificationToken) && isEmailValid && verifiedEmail === cleanEmail;

    // Reset verification if the email address changes
    useEffect(() => {
        if (verifiedEmail && cleanEmail !== verifiedEmail) {
            setVerifiedEmail("");
            setOtpSent(false);
            setOtpDigits(["", "", "", "", "", ""]);
            setError(null);
            onReset();
        }
    }, [cleanEmail, verifiedEmail, onReset]);

    // Sync local state if verificationToken is cleared externally
    useEffect(() => {
        if (!verificationToken && verifiedEmail) {
            setVerifiedEmail("");
            setOtpSent(false);
            setOtpDigits(["", "", "", "", "", ""]);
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
                setOtpDigits(["", "", "", "", "", ""]);
                setCooldown(45);
                setTimeout(() => otpRefs.current[0]?.focus(), 80);
            } else {
                setError(res?.message || "Failed to send verification OTP.");
            }
        } catch (err: any) {
            setError(err?.message || "Failed to send verification OTP.");
        } finally {
            setSending(false);
        }
    };

    const handleVerifyOtp = async (forcedCode?: string) => {
        if (verifying) return;
        const cleanOtp = (forcedCode ?? otpCode).replace(/\D/g, "").slice(0, 6);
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

    const handleDigitChange = (index: number, rawValue: string) => {
        const cleaned = rawValue.replace(/\D/g, "");
        if (error) setError(null);

        if (cleaned.length > 1) {
            const next = [...otpDigits];
            const start = cleaned.length >= 6 ? 0 : index;
            cleaned.slice(0, 6 - start).split("").forEach((digit, offset) => {
                next[start + offset] = digit;
            });
            setOtpDigits(next);
            const focusIdx = Math.min(start + cleaned.length, 5);
            otpRefs.current[focusIdx]?.focus();
            const joined = next.join("");
            if (joined.length === 6) {
                handleVerifyOtp(joined);
            }
            return;
        }

        const next = [...otpDigits];
        next[index] = cleaned;
        setOtpDigits(next);

        if (cleaned && index < 5) {
            otpRefs.current[index + 1]?.focus();
        }

        const joined = next.join("");
        if (joined.length === 6) {
            handleVerifyOtp(joined);
        }
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Backspace") {
            if (!otpDigits[index] && index > 0) {
                e.preventDefault();
                const next = [...otpDigits];
                next[index - 1] = "";
                setOtpDigits(next);
                otpRefs.current[index - 1]?.focus();
            }
        } else if (e.key === "ArrowLeft" && index > 0) {
            e.preventDefault();
            otpRefs.current[index - 1]?.focus();
        } else if (e.key === "ArrowRight" && index < 5) {
            e.preventDefault();
            otpRefs.current[index + 1]?.focus();
        } else if (e.key === "Enter" && otpCode.length === 6 && !verifying) {
            e.preventDefault();
            handleVerifyOtp(otpCode);
        }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (!pasted) return;
        if (error) setError(null);

        const next = ["", "", "", "", "", ""];
        pasted.split("").forEach((digit, idx) => {
            next[idx] = digit;
        });
        setOtpDigits(next);
        otpRefs.current[Math.min(pasted.length, 5)]?.focus();

        if (pasted.length === 6) {
            handleVerifyOtp(pasted);
        }
    };

    return (
        <div className={`mt-2.5 ${className}`}>
            {isVerified ? (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/90 border border-emerald-200/90 text-emerald-800 shadow-xs">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[15px]">verified</span>
                        </span>
                        <div className="min-w-0">
                            <p className="text-xs font-bold leading-tight">Email verified</p>
                            <p className="text-[11px] text-emerald-700/80 truncate">{cleanEmail}</p>
                        </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">
                        Verified
                    </span>
                </div>
            ) : (
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 border border-indigo-100/90 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                otpSent
                                    ? "bg-indigo-100 text-indigo-600"
                                    : isEmailValid
                                        ? "bg-[#6605c7]/10 text-[#6605c7]"
                                        : "bg-slate-100 text-slate-400"
                            }`}>
                                <span className="material-symbols-outlined text-[18px]">
                                    {otpSent ? "mark_email_read" : "mail_lock"}
                                </span>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-800 leading-tight">
                                    {otpSent ? "Enter 6-digit verification code" : "Email OTP verification"}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                    {otpSent
                                        ? `Sent to ${cleanEmail}`
                                        : isEmailValid
                                            ? `Send a 6-digit code to ${cleanEmail}`
                                            : "Enter a valid email address above to verify"}
                                </p>
                            </div>
                        </div>

                        {!otpSent ? (
                            <button
                                type="button"
                                onClick={handleSendOtp}
                                disabled={sending || !isEmailValid}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6605c7] hover:bg-[#5204a0] text-white text-xs font-semibold shadow-sm shadow-purple-500/20 transition-all cursor-pointer disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed shrink-0"
                            >
                                {sending ? (
                                    <>
                                        <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                                        <span>Sending</span>
                                    </>
                                ) : (
                                    <>
                                        <span className="material-symbols-outlined text-[15px]">send</span>
                                        <span>Send OTP</span>
                                    </>
                                )}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={handleSendOtp}
                                disabled={sending || cooldown > 0}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer disabled:text-slate-400 disabled:hover:bg-transparent disabled:cursor-not-allowed shrink-0"
                            >
                                <span className="material-symbols-outlined text-[14px]">
                                    {cooldown > 0 ? "schedule" : "refresh"}
                                </span>
                                <span>
                                    {sending
                                        ? "Sending..."
                                        : cooldown > 0
                                            ? `Resend in ${cooldown}s`
                                            : "Resend"}
                                </span>
                            </button>
                        )}
                    </div>

                    {otpSent && (
                        <div className="pt-1 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                                <div
                                    className="flex items-center gap-1.5 sm:gap-2"
                                    onPaste={handlePaste}
                                >
                                    {otpDigits.map((digit, idx) => (
                                        <input
                                            key={idx}
                                            ref={(el) => {
                                                otpRefs.current[idx] = el;
                                            }}
                                            type="text"
                                            inputMode="numeric"
                                            autoComplete={idx === 0 ? "one-time-code" : "off"}
                                            maxLength={6}
                                            aria-label={`OTP digit ${idx + 1}`}
                                            value={digit}
                                            onChange={(e) => handleDigitChange(idx, e.target.value)}
                                            onKeyDown={(e) => handleKeyDown(idx, e)}
                                            disabled={verifying}
                                            className={`w-9 h-11 sm:w-10 sm:h-11 text-center text-base font-bold font-mono rounded-xl border transition-all focus:outline-none focus:ring-3 disabled:opacity-60 ${
                                                error
                                                    ? "border-rose-300 bg-rose-50/40 text-rose-700 focus:border-rose-500 focus:ring-rose-500/15"
                                                    : digit
                                                        ? "border-indigo-400 bg-indigo-50/40 text-slate-900 focus:border-[#6605c7] focus:ring-purple-500/15"
                                                        : "border-slate-200 bg-white text-slate-900 focus:border-[#6605c7] focus:ring-purple-500/15"
                                            }`}
                                        />
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => handleVerifyOtp()}
                                    disabled={verifying || otpCode.length !== 6}
                                    className="h-11 px-4 rounded-xl bg-[#6605c7] hover:bg-[#5204a0] text-white text-xs font-semibold shadow-sm shadow-purple-500/20 transition-all cursor-pointer disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 shrink-0 w-full sm:w-auto"
                                >
                                    {verifying ? (
                                        <>
                                            <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                                            <span>Verifying</span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="material-symbols-outlined text-[16px]">check_circle</span>
                                            <span>Verify</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 text-[11px] font-medium">
                            <span className="material-symbols-outlined text-[14px] shrink-0">error</span>
                            <span>{error}</span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
