"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import Navbar from "@/components/Navbar";
import { authApi } from "@/lib/api";
import { isPhoneValid } from "@/lib/validation";
import { auth, RecaptchaVerifier, signInWithPhoneNumber } from "@/lib/firebase";
import type { ConfirmationResult } from "firebase/auth";


import DatePicker from "@/components/DatePicker";

const COUNTRY_CODES = [
    { code: "+91", label: "+91 (IN)" },
    // { code: "+1", label: "+1 (US/CA)" },
    // { code: "+44", label: "+44 (UK)" },
    // { code: "+61", label: "+61 (AU)" },
    // { code: "+971", label: "+971 (UAE)" },
];

function parsePhoneWithCountryCode(raw?: string): { countryCode: string; phoneNumber: string } {
    if (!raw) return { countryCode: "+91", phoneNumber: "" };
    const trimmed = raw.trim();
    // Match longest country code first so +971 matches before +91/+1 if ever overlapping
    const sorted = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
    for (const cc of sorted) {
        if (trimmed.startsWith(cc.code)) {
            const rest = trimmed.slice(cc.code.length).replace(/\D/g, "");
            return {
                countryCode: cc.code,
                phoneNumber: cc.code === "+91" ? rest.slice(0, 10) : rest.slice(0, 15),
            };
        }
    }
    const digits = trimmed.replace(/\D/g, "");
    if (digits.startsWith("91") && digits.length === 12) {
        return { countryCode: "+91", phoneNumber: digits.slice(2) };
    }
    return { countryCode: "+91", phoneNumber: digits.slice(0, 10) };
}


export default function UserDetailsPage() {
    const { user, token, refreshUser } = useAuth();
    const router = useRouter();

    const [countryCode, setCountryCode] = useState("+91");
    const [form, setForm] = useState({
        firstName: "",
        lastName: "",
        phoneNumber: "",
        dateOfBirth: "",
    });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);

    // Mobile OTP verification state
    const [phoneVerified, setPhoneVerified] = useState(false);
    const [otpSent, setOtpSent] = useState(false);
    const [otpCode, setOtpCode] = useState("");
    const [sendingOtp, setSendingOtp] = useState(false);
    const [verifyingOtp, setVerifyingOtp] = useState(false);
    const [otpError, setOtpError] = useState<string | null>(null);
    const [countdown, setCountdown] = useState(0);

    const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
    const confirmationResultRef = useRef<ConfirmationResult | null>(null);

    const formatDateToDdMmYyyy = (dateStr?: string): string => {
        if (!dateStr) return "";
        try {
            if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
                return dateStr;
            }
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return "";
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            return `${day}-${month}-${year}`;
        } catch {
            return "";
        }
    };

    useEffect(() => {
        if (user && !success) {
            const hasAll = Boolean(
                user.firstName?.trim() &&
                user.lastName?.trim() &&
                user.phoneNumber?.trim() &&
                user.dateOfBirth?.trim()
            );
            if (hasAll) {
                // already completed; redirect somewhere sensible
                router.replace("/");
                return;
            }

            const parsedPhone = parsePhoneWithCountryCode(user.phoneNumber);
            setCountryCode(parsedPhone.countryCode);
            setForm({
                firstName: user.firstName || "",
                lastName: user.lastName || "",
                phoneNumber: parsedPhone.phoneNumber,
                dateOfBirth: formatDateToDdMmYyyy(user.dateOfBirth),
            });
        }
    }, [user, router]);

    useEffect(() => {
        if (countdown <= 0) return;
        const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
        return () => clearTimeout(timer);
    }, [countdown]);

    const clearRecaptcha = () => {
        if (recaptchaVerifierRef.current) {
            try {
                recaptchaVerifierRef.current.clear();
            } catch { }
            recaptchaVerifierRef.current = null;
        }
    };

    const createRecaptchaMountNode = (): HTMLElement | string => {
        if (typeof document === "undefined") return "user-details-recaptcha-container";
        const container = document.getElementById("user-details-recaptcha-container");
        if (!container) return "user-details-recaptcha-container";
        const mountNode = document.createElement("div");
        container.replaceChildren(mountNode);
        return mountNode;
    };

    useEffect(() => {
        return () => {
            clearRecaptcha();
        };
    }, []);

    const isLocalPhoneValid = (cc: string, localNum: string): boolean => {
        if (!localNum) return false;
        if (cc === "+91") return isPhoneValid(localNum);
        return /^\d{7,15}$/.test(localNum);
    };

    const handleSendPhoneOtp = async () => {
        setOtpError(null);
        setError(null);
        if (!isLocalPhoneValid(countryCode, form.phoneNumber)) {
            setOtpError(
                countryCode === "+91"
                    ? "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9"
                    : "Please enter a valid mobile number (7–15 digits)"
            );
            return;
        }
        if (!auth) {
            setOtpError("Phone OTP is not configured. Please add your Firebase API keys to .env.local");
            return;
        }

        const fullPhone = `${countryCode}${form.phoneNumber}`;
        setSendingOtp(true);
        try {
            clearRecaptcha();
            const mountNode = createRecaptchaMountNode();
            const verifier = new RecaptchaVerifier(auth, mountNode, {
                size: "invisible",
            });
            recaptchaVerifierRef.current = verifier;

            const confirmation = await signInWithPhoneNumber(auth, fullPhone, verifier);
            confirmationResultRef.current = confirmation;
            setOtpSent(true);
            setOtpCode("");
            setCountdown(60);
        } catch (e: any) {
            clearRecaptcha();
            const code = e?.code || "";
            let msg = e instanceof Error ? e.message : "Failed to send OTP";
            if (code === "auth/invalid-phone-number") {
                msg = "Invalid phone number format. Please check the country code and digits.";
            } else if (code === "auth/too-many-requests") {
                msg = "Too many OTP requests. Please wait a bit before trying again.";
            } else if (code === "auth/quota-exceeded") {
                msg = "SMS quota exceeded. Please try again later.";
            } else if (code === "auth/captcha-check-failed") {
                msg = "reCAPTCHA verification failed. Please refresh and try again.";
            } else if (code === "auth/invalid-app-credential") {
                msg = "Firebase Phone Auth verification failed (auth/invalid-app-credential). Verify Identity Toolkit API, reCAPTCHA Enterprise API, and API key domain restrictions.";
            }
            setOtpError(msg);
        } finally {
            setSendingOtp(false);
        }
    };

    const handleVerifyPhoneOtp = async () => {
        const cleanCode = otpCode.replace(/\D/g, "");
        if (cleanCode.length !== 6) {
            setOtpError("Please enter the 6-digit OTP");
            return;
        }
        if (!confirmationResultRef.current) {
            setOtpError("OTP session expired. Please request a new OTP.");
            return;
        }
        setVerifyingOtp(true);
        setOtpError(null);
        try {
            await confirmationResultRef.current.confirm(cleanCode);
            setPhoneVerified(true);
            setOtpSent(false);
            setOtpCode("");
            clearRecaptcha();
        } catch (e: any) {
            const errCode = e?.code || "";
            let msg = e instanceof Error ? e.message : "Invalid OTP";
            if (errCode === "auth/invalid-verification-code") {
                msg = "Invalid OTP code. Please check the SMS and try again.";
            } else if (errCode === "auth/code-expired") {
                msg = "OTP has expired. Please click Resend.";
            }
            setOtpError(msg);
        } finally {
            setVerifyingOtp(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.email) return;

        // Validate first name
        if (!form.firstName || form.firstName.trim().length < 3) {
            setError("First name must be at least 3 characters");
            return;
        }
        if (/[^A-Za-z\s.-]/.test(form.firstName)) {
            setError("First name must only contain letters, spaces, dots, or hyphens");
            return;
        }

        // Validate last name
        if (!form.lastName || !form.lastName.trim()) {
            setError("Last name is required");
            return;
        }
        if (/[^A-Za-z\s.-]/.test(form.lastName)) {
            setError("Last name must only contain letters, spaces, dots, or hyphens");
            return;
        }

        // Validate phone number
        if (!form.phoneNumber || !isLocalPhoneValid(countryCode, form.phoneNumber)) {
            setError("Please enter a valid phone number");
            return;
        }

        if (!phoneVerified) {
            setError("Please verify your mobile number with OTP before completing your profile.");
            return;
        }

        // Validate date of birth (must be 18–40 years old)
        if (!form.dateOfBirth) {
            setError("Date of birth is required");
            return;
        } else {
            const [dd, mm, yyyy] = form.dateOfBirth.split("-").map(Number);
            const dob = new Date(yyyy, mm - 1, dd);
            const today = new Date();
            const ageMs = today.getTime() - dob.getTime();
            const age = new Date(ageMs).getUTCFullYear() - 1970;
            if (age < 18) {
                setError("You must be at least 18 years old to apply for a loan");
                return;
            }
            if (age > 40) {
                setError("Applicants above 40 years are not eligible for this loan");
                return;
            }
        }

        setSaving(true);
        setError(null);

        const fullPhone = `${countryCode}${form.phoneNumber.trim()}`;

        try {
            const res = await authApi.updateDetails(user.email, {
                firstName: form.firstName,
                lastName: form.lastName,
                phoneNumber: fullPhone,
                dateOfBirth: form.dateOfBirth,
            }) as any;

            if (res && res.success === false) {
                setError(res.message || "Failed to update profile. Please check your information.");
                return;
            }

            const updatedProfile = {
                firstName: form.firstName.trim(),
                lastName: form.lastName.trim(),
                phoneNumber: fullPhone,
                dateOfBirth: form.dateOfBirth.trim(),
                ...(typeof res === 'object' ? res : {})
            };

            await refreshUser(updatedProfile);
            setSuccess(true);
            // brief delay so user sees the success message
            setTimeout(() => {
                router.replace("/dashboard");
            }, 800);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-transparent">
            <Navbar />
            <div className="pt-32 pb-16 px-6">
                <div className="max-w-md mx-auto">
                    <div className="bg-white rounded-2xl p-8 shadow-xl shadow-black/[0.03] border border-gray-100">
                        <h1 className="text-2xl font-bold font-display mb-1.5 tracking-tight text-gray-900">
                            Complete Your Profile
                        </h1>
                        <p className="text-gray-500 text-[13px] mb-8 font-normal">Please provide your details to continue</p>

                        {error && (
                            <div className="mb-6 px-4 py-2.5 bg-red-50 border border-red-100 rounded-xl text-red-600 text-xs font-medium flex items-center gap-2">
                                <span className="material-symbols-outlined text-base">error</span>
                                {error}
                            </div>
                        )}
                        {success && (
                            <div className="mb-6 px-4 py-2.5 bg-green-50 border border-green-100 rounded-xl text-green-600 text-xs font-medium flex items-center gap-2">
                                <span className="material-symbols-outlined text-base">check_circle</span>
                                Profile completed successfully!
                            </div>
                        )}
                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400 ml-1">
                                        First Name
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="John"
                                        value={form.firstName}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(/[^A-Za-z\s.-]/g, "");
                                            setForm((p) => ({ ...p, firstName: val }));
                                        }}
                                        required
                                        maxLength={50}
                                        className={`w-full px-4 py-3 bg-gray-50/50 border ${form.firstName && (form.firstName.length < 3 || /[^A-Za-z\s.-]/.test(form.firstName)) ? 'border-rose-300 focus:border-rose-500' : 'border-gray-100 focus:border-[#6605c7]'} rounded-xl text-gray-900 text-sm placeholder-gray-400 focus:outline-none focus:ring-4 focus:ring-[#6605c7]/5 transition-all`}
                                    />
                                    {form.firstName && (form.firstName.length < 3 || /[^A-Za-z\s.-]/.test(form.firstName)) && (
                                        <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2">
                                            <span className="material-symbols-outlined text-rose-600 text-sm">error</span>
                                            <span className="text-rose-600 text-xs font-medium">
                                                {form.firstName.length < 3
                                                    ? "First name must be at least 3 characters"
                                                    : "Only letters, spaces, dots, and hyphens allowed"}
                                            </span>
                                        </div>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400 ml-1">
                                        Last Name
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="Doe"
                                        value={form.lastName}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(/[^A-Za-z\s.-]/g, "");
                                            setForm((p) => ({ ...p, lastName: val }));
                                        }}
                                        required
                                        maxLength={50}
                                        className={`w-full px-4 py-3 bg-gray-50/50 border ${form.lastName && /[^A-Za-z\s.-]/.test(form.lastName) ? 'border-rose-300 focus:border-rose-500' : 'border-gray-100 focus:border-[#6605c7]'} rounded-xl text-gray-900 text-sm placeholder-gray-400 focus:outline-none focus:ring-4 focus:ring-[#6605c7]/5 transition-all`}
                                    />
                                    {form.lastName && /[^A-Za-z\s.-]/.test(form.lastName) && (
                                        <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2">
                                            <span className="material-symbols-outlined text-rose-600 text-sm">error</span>
                                            <span className="text-rose-600 text-xs font-medium">
                                                Only letters, spaces, dots, and hyphens allowed
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400 ml-1">
                                        Phone Number
                                    </label>
                                    {phoneVerified && (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                            <span className="material-symbols-outlined text-xs">verified</span>
                                            Verified
                                        </span>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                    <select
                                        value={countryCode}
                                        onChange={(e) => {
                                            const nextCc = e.target.value;
                                            setCountryCode(nextCc);
                                            setPhoneVerified(false);
                                            setOtpSent(false);
                                            setOtpCode("");
                                            setOtpError(null);
                                            setForm((p) => ({
                                                ...p,
                                                phoneNumber: nextCc === "+91" ? p.phoneNumber.slice(0, 10) : p.phoneNumber,
                                            }));
                                        }}
                                        disabled={phoneVerified || sendingOtp || verifyingOtp}
                                        className="px-3 py-3 bg-gray-50/50 border border-gray-100 rounded-xl text-gray-900 font-semibold text-sm focus:outline-none focus:border-[#6605c7] focus:ring-4 focus:ring-[#6605c7]/5 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                                    >
                                        {COUNTRY_CODES.map((cc) => (
                                            <option key={cc.code} value={cc.code}>
                                                {cc.label}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        type="tel"
                                        placeholder="9876543210"
                                        value={form.phoneNumber}
                                        onChange={(e) => {
                                            const maxLen = countryCode === "+91" ? 10 : 15;
                                            const cleaned = e.target.value.replace(/\D/g, "").slice(0, maxLen);
                                            setForm((p) => ({ ...p, phoneNumber: cleaned }));
                                            setPhoneVerified(false);
                                            setOtpSent(false);
                                            setOtpCode("");
                                            setOtpError(null);
                                        }}
                                        required
                                        readOnly={phoneVerified}
                                        maxLength={countryCode === "+91" ? 10 : 15}
                                        inputMode="numeric"
                                        className={`flex-1 min-w-0 px-4 py-3 bg-gray-50/50 border ${form.phoneNumber && !isLocalPhoneValid(countryCode, form.phoneNumber) ? 'border-rose-300 focus:border-rose-500' : 'border-gray-100 focus:border-[#6605c7]'} rounded-xl text-gray-900 text-sm placeholder-gray-400 focus:outline-none focus:ring-4 focus:ring-[#6605c7]/5 transition-all ${phoneVerified ? 'opacity-70 cursor-not-allowed' : ''}`}
                                    />
                                    {!phoneVerified ? (
                                        <button
                                            type="button"
                                            onClick={handleSendPhoneOtp}
                                            disabled={sendingOtp || !isLocalPhoneValid(countryCode, form.phoneNumber) || (otpSent && countdown > 0)}
                                            className="px-3.5 py-3 bg-[#6605c7]/10 text-[#6605c7] hover:bg-[#6605c7]/15 rounded-xl font-bold text-xs whitespace-nowrap transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            {sendingOtp ? "Sending..." : otpSent ? (countdown > 0 ? `${countdown}s` : "Resend") : "Send OTP"}
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setPhoneVerified(false);
                                                setOtpSent(false);
                                                setOtpCode("");
                                                setOtpError(null);
                                            }}
                                            className="px-3 py-3 text-xs font-bold text-[#6605c7] hover:underline whitespace-nowrap cursor-pointer"
                                        >
                                            Change
                                        </button>
                                    )}
                                </div>
                                {form.phoneNumber && !isLocalPhoneValid(countryCode, form.phoneNumber) && (
                                    <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2">
                                        <span className="material-symbols-outlined text-rose-600 text-sm">error</span>
                                        <span className="text-rose-600 text-xs font-medium">
                                            {countryCode === "+91"
                                                ? form.phoneNumber.length < 10
                                                    ? "Phone number must be 10 digits"
                                                    : form.phoneNumber[0] < '6'
                                                        ? "Phone number must start with 6, 7, 8, or 9"
                                                        : "This phone number is not realistic"
                                                : "Phone number must be 7 to 15 digits"}
                                        </span>
                                    </div>
                                )}
                                {otpSent && !phoneVerified && (
                                    <div className="p-3 bg-purple-50/60 border border-purple-100 rounded-xl space-y-2.5">
                                        <p className="text-xs font-medium text-gray-700">
                                            Enter the 6-digit OTP sent to <span className="font-bold">{countryCode} {form.phoneNumber}</span>
                                        </p>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                maxLength={6}
                                                placeholder="Enter 6-digit OTP"
                                                value={otpCode}
                                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                className="flex-1 px-3.5 py-2.5 bg-white border border-purple-200 rounded-xl text-gray-900 text-sm font-semibold tracking-widest placeholder-gray-400 focus:outline-none focus:border-[#6605c7]"
                                            />
                                            <button
                                                type="button"
                                                onClick={handleVerifyPhoneOtp}
                                                disabled={verifyingOtp || otpCode.length !== 6}
                                                className="px-4 py-2.5 bg-[#6605c7] text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-[#5a04b1] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                            >
                                                {verifyingOtp ? "Verifying..." : "Verify"}
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {otpError && (
                                    <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2">
                                        <span className="material-symbols-outlined text-rose-600 text-sm">error</span>
                                        <span className="text-rose-600 text-xs font-medium">{otpError}</span>
                                    </div>
                                )}
                                <div id="user-details-recaptcha-container" />
                            </div>

                            <DatePicker
                                label="Date of Birth"
                                value={form.dateOfBirth}
                                onChange={(val) => setForm(p => ({ ...p, dateOfBirth: val }))}
                                required
                                disabled={!!user?.dateOfBirth}
                                placeholder="Select DOB"
                            />

                            <button
                                type="submit"
                                disabled={saving || !phoneVerified}
                                className="w-full py-3.5 bg-[#6605c7] text-white rounded-xl font-bold uppercase tracking-widest text-[11px] hover:bg-[#5a04b1] active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed shadow-lg shadow-[#6605c7]/20 mt-4 cursor-pointer"
                            >
                                {saving ? "Updating..." : "Complete Profile"}
                            </button>
                            {!phoneVerified && (
                                <p className="text-center text-[11px] text-gray-500 -mt-2">
                                    Verify your mobile number via OTP to enable profile submission.
                                </p>
                            )}
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
}
