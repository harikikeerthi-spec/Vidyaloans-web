"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { authApi } from "@/lib/api";

function CallerLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, user, isAuthenticated, isStaff, isAdmin, isLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [step, setStep] = useState<"email" | "otp">("email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resendDisabled, setResendDisabled] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  const isCallerAuthorized =
    isAuthenticated &&
    ((user?.role || "").toLowerCase() === "caller" || isStaff || isAdmin);

  useEffect(() => {
    if (isLoading || !isCallerAuthorized) return;
    const redirectTo = searchParams.get("redirect");
    router.replace(redirectTo ? decodeURIComponent(redirectTo) : "/caller");
  }, [isCallerAuthorized, isLoading, router, searchParams]);

  useEffect(() => {
    if (countdown <= 0) {
      setResendDisabled(false);
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleEmailChange = (raw: string) => {
    const lowered = raw.toLowerCase();
    setEmail(lowered);
    if (!raw) {
      setEmailError("");
      return;
    }
    if (/[A-Z]/.test(raw)) {
      setEmailError("Email addresses must be lowercase. We've corrected it for you.");
      return;
    }
    if (/[^a-z0-9._%+\-@]/.test(lowered)) {
      setEmailError("Email contains invalid characters.");
      return;
    }
    setEmailError("");
  };

  const sendOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your caller email address.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = (await authApi.sendOtp(cleanEmail, "caller")) as {
        success: boolean;
        message?: string;
      };
      if (res && res.success === false) {
        setError(res.message || "Access Denied: No caller account found with this email.");
        return;
      }
      setStep("otp");
      setOtp(["", "", "", "", "", ""]);
      setResendDisabled(true);
      setCountdown(45);
      setTimeout(() => otpRefs.current[0]?.focus(), 100);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (forcedCode?: string) => {
    const code = forcedCode || otp.join("");
    if (code.length !== 6) {
      setError("Please enter the 6-digit OTP.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = (await authApi.verifyOtp(email.trim().toLowerCase(), code)) as {
        success: boolean;
        access_token: string;
        role: string;
        userId?: string;
        firstName?: string;
        lastName?: string;
        refresh_token?: string;
        message?: string;
      };

      if (data.success === false || !data.access_token) {
        throw new Error(data.message || "Invalid OTP. Please try again.");
      }

      const roleLower = (data.role || "").toLowerCase();
      if (!["caller", "staff", "staff_admin", "admin", "super_admin"].includes(roleLower)) {
        throw new Error("Access Denied: This account does not have Caller Portal privileges.");
      }

      login(data.access_token, {
        id: data.userId,
        email: email.trim().toLowerCase(),
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role as any,
        refresh_token: data.refresh_token,
      });

      const redirectTo = searchParams.get("redirect");
      router.replace(redirectTo ? decodeURIComponent(redirectTo) : "/caller");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Invalid or expired OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, "").slice(-1);
    const next = [...otp];
    next[index] = digit;
    setOtp(next);
    if (error) setError("");

    if (digit && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
    const joined = next.join("");
    if (joined.length === 6) {
      verifyOtp(joined);
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const next = ["", "", "", "", "", ""];
    pasted.split("").forEach((c, i) => {
      next[i] = c;
    });
    setOtp(next);
    otpRefs.current[Math.min(pasted.length, 5)]?.focus();
    if (pasted.length === 6) {
      verifyOtp(pasted);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "email") sendOtp();
    else verifyOtp();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50/60 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-xl p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white flex items-center justify-center mx-auto shadow-md">
            <span className="material-symbols-outlined text-[28px]">headset_mic</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Caller Portal Login</h1>
          <p className="text-xs text-slate-500">
            {step === "email"
              ? "Sign in with your registered caller email to access the dialing queue"
              : `Enter the 6-digit verification code sent to ${email}`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">
              Caller Email Address
            </label>
            <div className="relative">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                mail
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => handleEmailChange(e.target.value)}
                disabled={step === "otp" || loading}
                placeholder="caller@vidyaloans.in"
                className="w-full pl-10 pr-16 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white disabled:opacity-60"
              />
              {step === "otp" && (
                <button
                  type="button"
                  onClick={() => {
                    setStep("email");
                    setOtp(["", "", "", "", "", ""]);
                    setError("");
                  }}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                >
                  Edit
                </button>
              )}
            </div>
            {emailError && step === "email" && (
              <p className="text-[11px] font-medium text-amber-600 mt-1.5">{emailError}</p>
            )}
          </div>

          {step === "otp" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  6-Digit OTP
                </label>
                {resendDisabled ? (
                  <span className="text-[11px] font-semibold text-slate-400">
                    Resend in {countdown}s
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={sendOtp}
                    className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Resend OTP
                  </button>
                )}
              </div>

              <div className="flex gap-2 justify-between" onPaste={handleOtpPaste}>
                {otp.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      otpRefs.current[i] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    className="w-12 h-14 text-center text-xl font-bold font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 focus:bg-white"
                  />
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-medium flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-indigo-500/20 transition-all cursor-pointer disabled:opacity-50"
          >
            {loading
              ? step === "email"
                ? "Sending OTP..."
                : "Verifying..."
              : step === "email"
                ? "Send Login OTP"
                : "Verify & Open Caller Dashboard"}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 text-center">
          <Link href="/" className="text-xs font-semibold text-slate-500 hover:text-indigo-600">
            ← Back to VidyaLoans Home
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CallerLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-slate-200 border-t-indigo-600 rounded-full animate-spin" />
        </div>
      }
    >
      <CallerLoginContent />
    </Suspense>
  );
}
