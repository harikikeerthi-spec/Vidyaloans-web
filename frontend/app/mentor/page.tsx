"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { communityApi } from "@/lib/api";

interface MentorProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  university?: string;
  degree?: string;
  country?: string;
  category?: string;
  bio?: string;
  expertise?: string[];
  linkedIn?: string;
  image?: string;
  rating?: number;
  studentsMentored?: number;
  isActive?: boolean;
  isApproved?: boolean;
}

interface MentorBooking {
  id: string;
  mentorId: string;
  studentName: string;
  studentEmail: string;
  studentPhone?: string;
  preferredDate: string;
  preferredTime: string;
  message?: string;
  status: string;
  createdAt?: string;
}

interface ForumCommentItem {
  id: string;
  content: string;
  createdAt?: string;
  author?: { firstName?: string; lastName?: string; role?: string };
}

interface ForumPost {
  id: string;
  title: string;
  content?: string;
  category?: string;
  isMentorOnly?: boolean;
  isExpertOnly?: boolean;
  commentCount?: number;
  comments?: ForumCommentItem[];
  createdAt?: string;
  author?: { firstName?: string; lastName?: string };
}

const STORAGE_KEY = "vidyaloans_mentor_session";

export default function MentorDashboardPage() {
  // Auth state
  const [mentorId, setMentorId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authInfo, setAuthInfo] = useState("");
  const [initializing, setInitializing] = useState(true);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<"bookings" | "questions" | "profile">("bookings");
  const [mentor, setMentor] = useState<MentorProfile | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({
    total: 0,
    pending: 0,
    confirmed: 0,
    completed: 0,
  });
  const [bookings, setBookings] = useState<MentorBooking[]>([]);
  const [bookingFilter, setBookingFilter] = useState<string>("all");
  const [bookingSearch, setBookingSearch] = useState<string>("");
  const [loadingData, setLoadingData] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  // Ask Mentors / Forum questions
  const [questions, setQuestions] = useState<ForumPost[]>([]);
  const [mentorOnlyQuestions, setMentorOnlyQuestions] = useState<ForumPost[]>([]);
  const [questionsFilter, setQuestionsFilter] = useState<"mentor_only" | "all">("mentor_only");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingPostId, setReplyingPostId] = useState<string | null>(null);
  const [replyFeedback, setReplyFeedback] = useState<Record<string, { type: "ok" | "err"; text: string }>>({});

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    phone: "",
    bio: "",
    expertiseText: "",
    linkedIn: "",
    isActive: true,
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.id) {
          setMentorId(parsed.id);
        }
      }
    } catch {
      // Ignore invalid stored session
    } finally {
      setInitializing(false);
    }
  }, []);

  const loadDashboard = useCallback(async (id: string, statusFilter?: string, silent = false) => {
    if (!silent) setLoadingData(true);
    try {
      const [profileRes, bookingsRes, postsRes, mentorQuestionsRes]: any[] = await Promise.all([
        communityApi.getMentorProfile(id),
        communityApi.getMentorBookings(id, {
          status: statusFilter && statusFilter !== "all" ? statusFilter : undefined,
          limit: 50,
        }),
        communityApi.getForumPosts({ limit: 30, sort: "latest" }).catch(() => ({ data: [] })),
        communityApi.getMentorQuestions(id).catch(() => ({ data: [] })),
      ]);

      if (profileRes?.data?.mentor) {
        const m = profileRes.data.mentor as MentorProfile;
        setMentor(m);
        setStats(profileRes.data.stats || { total: 0, pending: 0, confirmed: 0, completed: 0 });
        setProfileForm({
          phone: m.phone || "",
          bio: m.bio || "",
          expertiseText: Array.isArray(m.expertise) ? m.expertise.join(", ") : "",
          linkedIn: m.linkedIn || "",
          isActive: m.isActive !== false,
        });
      }

      setBookings(Array.isArray(bookingsRes?.data) ? bookingsRes.data : []);
      const postList = Array.isArray(postsRes) ? postsRes : postsRes?.data || [];
      setQuestions(postList);
      const mentorQList = Array.isArray(mentorQuestionsRes?.data) ? mentorQuestionsRes.data : [];
      setMentorOnlyQuestions(mentorQList);
      setLastSynced(new Date());
    } catch (err: any) {
      console.error("Failed to load mentor dashboard:", err);
    } finally {
      if (!silent) setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!mentorId) return;
    loadDashboard(mentorId, bookingFilter);
    const interval = setInterval(() => {
      loadDashboard(mentorId, bookingFilter, true);
    }, 30000);
    return () => clearInterval(interval);
  }, [mentorId, bookingFilter, loadDashboard]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setAuthError("Please enter your registered mentor email address.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await communityApi.requestMentorOtp(clean);
      setOtpSent(true);
      setAuthInfo(res?.message || "OTP sent to your email. Please check your inbox.");
    } catch (err: any) {
      setAuthError(err?.message || "Could not send OTP. Verify your mentor email is approved.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const cleanOtp = otp.replace(/\D/g, "").slice(0, 6);
    if (cleanOtp.length !== 6) {
      setAuthError("Please enter the 6-digit OTP sent to your email.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await communityApi.verifyMentorOtp(email.trim().toLowerCase(), cleanOtp);
      if (res?.success && res?.data?.id) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(res.data));
        setMentorId(res.data.id);
        setOtp("");
        setOtpSent(false);
      } else {
        setAuthError(res?.message || "Invalid OTP. Please try again.");
      }
    } catch (err: any) {
      setAuthError(err?.message || "Verification failed. Please check your OTP.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem(STORAGE_KEY);
    setMentorId(null);
    setMentor(null);
    setBookings([]);
    setEmail("");
    setOtp("");
    setOtpSent(false);
    setAuthError("");
    setAuthInfo("");
  };

  const handleBookingStatus = async (bookingId: string, status: string) => {
    if (!mentorId) return;
    setUpdatingBookingId(bookingId);
    try {
      await communityApi.updateMentorBookingStatus(mentorId, bookingId, status);
      await loadDashboard(mentorId, bookingFilter);
    } catch (err: any) {
      alert(err?.message || "Failed to update booking status");
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mentorId) return;
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const expertise = profileForm.expertiseText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      await communityApi.updateMentorProfile(mentorId, {
        phone: profileForm.phone.trim(),
        bio: profileForm.bio.trim(),
        expertise,
        linkedIn: profileForm.linkedIn.trim(),
        isActive: profileForm.isActive,
      });

      setProfileMsg({ type: "ok", text: "Profile updated successfully." });
      await loadDashboard(mentorId, bookingFilter);
    } catch (err: any) {
      setProfileMsg({ type: "err", text: err?.message || "Failed to update profile." });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleMentorReplySubmit = async (postId: string) => {
    if (!mentorId) return;
    const text = (replyDrafts[postId] || "").trim();
    if (!text) return;
    setReplyingPostId(postId);
    setReplyFeedback((prev) => {
      const next = { ...prev };
      delete next[postId];
      return next;
    });
    try {
      await communityApi.replyToForumPostAsMentor(mentorId, postId, text);
      setReplyDrafts((prev) => ({ ...prev, [postId]: "" }));
      setReplyFeedback((prev) => ({
        ...prev,
        [postId]: { type: "ok", text: "Your mentor reply is now live in the community discussion." },
      }));
      await loadDashboard(mentorId, bookingFilter, true);
    } catch (err: any) {
      setReplyFeedback((prev) => ({
        ...prev,
        [postId]: { type: "err", text: err?.message || "Failed to post reply." },
      }));
    } finally {
      setReplyingPostId(null);
    }
  };

  const mentorOnlyCount =
    mentorOnlyQuestions.length > 0
      ? mentorOnlyQuestions.length
      : questions.filter((q) => q.isMentorOnly || q.isExpertOnly).length;

  const filteredQuestions =
    questionsFilter === "mentor_only"
      ? (mentorOnlyQuestions.length > 0
          ? mentorOnlyQuestions
          : questions.filter((q) => q.isMentorOnly || q.isExpertOnly))
      : questions;

  const visibleBookings = bookingSearch.trim()
    ? bookings.filter((b) => {
        const q = bookingSearch.toLowerCase();
        return (
          (b.studentName || "").toLowerCase().includes(q) ||
          (b.studentEmail || "").toLowerCase().includes(q) ||
          (b.message || "").toLowerCase().includes(q)
        );
      })
    : bookings;

  const statusBadge = (status: string) => {
    const s = (status || "pending").toLowerCase();
    if (s === "confirmed" || s === "approved")
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (s === "completed")
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    if (s === "cancelled" || s === "rejected")
      return "bg-rose-50 text-rose-700 border-rose-200";
    return "bg-amber-50 text-amber-700 border-amber-200";
  };

  return (
    <div className="min-h-screen text-gray-900 bg-transparent relative flex flex-col">
      <Navbar hideMegaMenu />

      <main id="main-content" tabIndex={-1} className="relative z-10 flex-1 pt-28 pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto focus:outline-none">
        {initializing ? (
          <div className="flex items-center justify-center py-24">
            <div className="w-8 h-8 border-2 border-slate-200 border-t-[#6605c7] rounded-full animate-spin" />
          </div>
        ) : !mentorId ? (
          /* ─── Mentor Login Card ─── */
          <div className="max-w-md mx-auto mt-8 bg-white rounded-3xl border border-slate-200/80 shadow-xl shadow-slate-200/40 p-8">
            <div className="text-center mb-6">
              <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-[#7c3aed] to-[#6605c7] text-white flex items-center justify-center shadow-lg shadow-purple-500/20">
                <span className="material-symbols-outlined text-2xl">school</span>
              </div>
              <span className="inline-block px-3 py-1 rounded-full bg-[#6605c7]/10 text-[#6605c7] text-[10px] font-bold uppercase tracking-widest mb-2">
                Mentor Portal
              </span>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                Mentor Dashboard Sign In
              </h1>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Sign in with your approved mentor email to manage student mentorship requests and answer Ask Mentors questions.
              </p>
            </div>

            {authError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {authError}
              </div>
            )}
            {authInfo && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
                {authInfo}
              </div>
            )}

            {!otpSent ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Mentor Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="mentor@university.edu"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white transition-all"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3 rounded-xl bg-[#6605c7] hover:bg-[#5504a8] disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider shadow-md shadow-purple-600/20 transition-all cursor-pointer"
                >
                  {authLoading ? "Sending OTP..." : "Send Login OTP"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 truncate">{email}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp("");
                      setAuthError("");
                      setAuthInfo("");
                    }}
                    className="text-[#6605c7] font-bold hover:underline shrink-0 ml-2 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    6-Digit OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white transition-all"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading || otp.length !== 6}
                  className="w-full py-3 rounded-xl bg-[#6605c7] hover:bg-[#5504a8] disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider shadow-md shadow-purple-600/20 transition-all cursor-pointer"
                >
                  {authLoading ? "Verifying..." : "Verify & Open Dashboard"}
                </button>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleRequestOtp}
                  className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-[#6605c7] cursor-pointer"
                >
                  Resend OTP
                </button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-slate-100 text-center">
              <Link
                href="/community/mentors"
                className="text-xs font-bold text-slate-500 hover:text-[#6605c7] transition-colors"
              >
                ← Back to Community Mentors
              </Link>
            </div>
          </div>
        ) : (
          /* ─── Authenticated Mentor Dashboard ─── */
          <div className="space-y-6">
            {/* Top Header */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#7c3aed] to-[#6605c7] text-white flex items-center justify-center font-black text-xl shadow-md">
                  {(mentor?.name || "M").charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl font-black text-slate-900 tracking-tight">
                      {mentor?.name || "Mentor Dashboard"}
                    </h1>
                    {mentor?.isApproved && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold uppercase">
                        Verified Mentor
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                        mentor?.isActive !== false
                          ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                          : "bg-slate-100 border-slate-200 text-slate-500"
                      }`}
                    >
                      {mentor?.isActive !== false ? "Available" : "Paused"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {[mentor?.university, mentor?.degree, mentor?.country].filter(Boolean).join(" · ") || mentor?.email}
                    {mentor?.rating ? ` · ⭐ ${mentor.rating}` : ""}
                    {lastSynced ? ` · Synced ${lastSynced.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => mentorId && loadDashboard(mentorId, bookingFilter)}
                  disabled={loadingData}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Refresh dashboard"
                >
                  <span className={`material-symbols-outlined text-[15px] ${loadingData ? "animate-spin" : ""}`}>refresh</span>
                  Refresh
                </button>
                <Link
                  href="/community/mentors"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[15px]">groups</span>
                  Public Mentors
                </Link>
                <Link
                  href="/community/discussions"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[15px]">forum</span>
                  Community Forum
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[15px]">logout</span>
                  Sign Out
                </button>
              </div>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: "Total Requests", value: stats.total || 0, icon: "calendar_month", color: "text-slate-700 bg-slate-100" },
                { label: "Pending Review", value: stats.pending || 0, icon: "hourglass_top", color: "text-amber-700 bg-amber-50" },
                { label: "Confirmed", value: (stats.confirmed || 0) + (stats.approved || 0), icon: "event_available", color: "text-emerald-700 bg-emerald-50" },
                { label: "Completed", value: stats.completed || 0, icon: "task_alt", color: "text-indigo-700 bg-indigo-50" },
              ].map((card) => (
                <div key={card.label} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {card.label}
                    </p>
                    <p className="text-2xl font-black text-slate-900 mt-1">{card.value}</p>
                  </div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.color}`}>
                    <span className="material-symbols-outlined text-[20px]">{card.icon}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200/70 pb-3 flex-wrap">
              {[
                { id: "bookings", label: "Mentorship Bookings", icon: "event_note", count: stats.pending || 0 },
                { id: "questions", label: "Ask Mentors Q&A", icon: "help", count: mentorOnlyCount },
                { id: "profile", label: "Profile Settings", icon: "manage_accounts", count: 0 },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as any)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === t.id
                      ? "bg-[#6605c7] text-white shadow-sm"
                      : "bg-white/90 text-slate-600 border border-slate-200 hover:bg-white"
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">{t.icon}</span>
                  <span>{t.label}</span>
                  {t.count > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      activeTab === t.id ? "bg-white/20 text-white" : "bg-[#6605c7]/10 text-[#6605c7]"
                    }`}>
                      {t.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Tab 1: Bookings */}
            {activeTab === "bookings" && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Student Session Requests
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Confirm, complete, or cancel mentorship sessions booked by students.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      type="text"
                      value={bookingSearch}
                      onChange={(e) => setBookingSearch(e.target.value)}
                      placeholder="Search student..."
                      className="px-3 py-1 rounded-lg border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-[#6605c7] w-40"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                    {["all", "pending", "confirmed", "completed", "cancelled"].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setBookingFilter(st)}
                        className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                          bookingFilter === st
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                    </div>
                  </div>
                </div>

                {loadingData ? (
                  <div className="p-12 text-center">
                    <div className="w-7 h-7 border-2 border-slate-200 border-t-[#6605c7] rounded-full animate-spin mx-auto" />
                  </div>
                ) : visibleBookings.length === 0 ? (
                  <div className="p-12 text-center">
                    <span className="material-symbols-outlined text-3xl text-slate-300 block mb-2">event_busy</span>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      No bookings found for this filter
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {visibleBookings.map((b) => (
                      <div key={b.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">{b.studentName}</span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${statusBadge(b.status)}`}>
                              {b.status}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                            <span className="flex items-center gap-1">
                              <span className="material-symbols-outlined text-[14px]">mail</span>
                              {b.studentEmail}
                            </span>
                            {b.studentPhone && (
                              <span className="flex items-center gap-1">
                                <span className="material-symbols-outlined text-[14px]">call</span>
                                {b.studentPhone}
                              </span>
                            )}
                            <span className="flex items-center gap-1 font-semibold text-slate-700">
                              <span className="material-symbols-outlined text-[14px]">schedule</span>
                              {b.preferredDate} · {b.preferredTime}
                            </span>
                          </div>
                          {b.message && (
                            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 mt-1">
                              “{b.message}”
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {b.status === "pending" && (
                            <>
                              <button
                                type="button"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleBookingStatus(b.id, "confirmed")}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleBookingStatus(b.id, "cancelled")}
                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-bold cursor-pointer transition-colors"
                              >
                                Decline
                              </button>
                            </>
                          )}
                          {(b.status === "confirmed" || b.status === "approved") && (
                            <>
                              <button
                                type="button"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleBookingStatus(b.id, "completed")}
                                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
                              >
                                Mark Completed
                              </button>
                              <button
                                type="button"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleBookingStatus(b.id, "cancelled")}
                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-bold cursor-pointer transition-colors"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Ask Mentors Q&A */}
            {activeTab === "questions" && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Ask Mentors & Community Questions
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Review student questions marked for mentors and open the discussion to reply.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuestionsFilter("mentor_only")}
                      className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                        questionsFilter === "mentor_only"
                          ? "bg-[#6605c7] text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      Mentor-Only Questions
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuestionsFilter("all")}
                      className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                        questionsFilter === "all"
                          ? "bg-[#6605c7] text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      All Discussions
                    </button>
                  </div>
                </div>

                {filteredQuestions.length === 0 ? (
                  <div className="p-12 text-center">
                    <span className="material-symbols-outlined text-3xl text-slate-300 block mb-2">quiz</span>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      {questionsFilter === "mentor_only"
                        ? "No mentor-only questions right now"
                        : "No discussions found"}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredQuestions.map((q) => (
                      <div key={q.id} className="p-5 space-y-3 hover:bg-slate-50/40 transition-colors">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {(q.isMentorOnly || q.isExpertOnly) && (
                                <span className="px-2 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-[#6605c7] text-[10px] font-bold uppercase">
                                  Ask Mentors
                                </span>
                              )}
                              {q.category && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                                  {q.category}
                                </span>
                              )}
                            </div>
                            <h3 className="text-sm font-bold text-slate-900">{q.title}</h3>
                            {q.content && (
                              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                                {q.content}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-400">
                              Asked by {`${q.author?.firstName || "Student"} ${q.author?.lastName || ""}`.trim()} ·{" "}
                              {q.commentCount ?? q.comments?.length ?? 0} replies
                            </p>
                          </div>
                          <Link
                            href={`/community/discussions/${q.id}`}
                            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold shrink-0 text-center transition-colors"
                          >
                            Open Thread →
                          </Link>
                        </div>

                        {/* Existing replies */}
                        {q.comments && q.comments.length > 0 && (
                          <div className="space-y-2 pl-3 border-l-2 border-purple-200">
                            {q.comments.map((c) => (
                              <div key={c.id} className="bg-slate-50 border border-slate-100 rounded-xl px-3.5 py-2.5 text-xs">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="font-bold text-slate-800">
                                    {`${c.author?.firstName || "User"} ${c.author?.lastName || ""}`.trim()}
                                  </span>
                                  {c.author?.role === "mentor" && (
                                    <span className="px-1.5 py-0.5 rounded bg-purple-100 text-[#6605c7] text-[9px] font-extrabold uppercase">
                                      Verified Mentor
                                    </span>
                                  )}
                                </div>
                                <p className="text-slate-700 whitespace-pre-line">{c.content}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Inline Mentor Reply Box */}
                        <div className="pt-1 space-y-2">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <textarea
                              rows={2}
                              value={replyDrafts[q.id] || ""}
                              onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                              placeholder="Write your verified mentor reply..."
                              className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#6605c7] text-xs resize-none"
                            />
                            <button
                              type="button"
                              disabled={replyingPostId === q.id || !(replyDrafts[q.id] || "").trim()}
                              onClick={() => handleMentorReplySubmit(q.id)}
                              className="px-4 py-2 rounded-xl bg-[#6605c7] hover:bg-[#5504a8] disabled:opacity-50 text-white text-xs font-bold shrink-0 cursor-pointer transition-colors self-end sm:self-stretch"
                            >
                              {replyingPostId === q.id ? "Posting..." : "Post Mentor Reply"}
                            </button>
                          </div>
                          {replyFeedback[q.id] && (
                            <p
                              className={`text-[11px] font-semibold ${
                                replyFeedback[q.id].type === "ok" ? "text-emerald-600" : "text-rose-600"
                              }`}
                            >
                              {replyFeedback[q.id].text}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Profile Settings */}
            {activeTab === "profile" && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 max-w-2xl">
                <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider mb-1">
                  Mentor Profile Settings
                </h2>
                <p className="text-xs text-slate-500 mb-5">
                  Update your availability and public mentor details shown to students.
                </p>

                {profileMsg && (
                  <div
                    className={`mb-4 p-3 rounded-xl border text-xs font-semibold ${
                      profileMsg.type === "ok"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {profileMsg.text}
                  </div>
                )}

                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Available for New Sessions</p>
                      <p className="text-[11px] text-slate-500">
                        Turn off if you want to temporarily pause student bookings.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={profileForm.isActive}
                      onChange={(e) => setProfileForm((f) => ({ ...f, isActive: e.target.checked }))}
                      className="w-4 h-4 accent-[#6605c7] cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Phone / WhatsApp Number
                    </label>
                    <input
                      type="text"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="+91 9876543210"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Expertise Areas (comma separated)
                    </label>
                    <input
                      type="text"
                      value={profileForm.expertiseText}
                      onChange={(e) => setProfileForm((f) => ({ ...f, expertiseText: e.target.value }))}
                      placeholder="Education Loans, US Admissions, SOP Review"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      LinkedIn Profile URL
                    </label>
                    <input
                      type="url"
                      value={profileForm.linkedIn}
                      onChange={(e) => setProfileForm((f) => ({ ...f, linkedIn: e.target.value }))}
                      placeholder="https://linkedin.com/in/..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Bio
                    </label>
                    <textarea
                      rows={4}
                      value={profileForm.bio}
                      onChange={(e) => setProfileForm((f) => ({ ...f, bio: e.target.value }))}
                      placeholder="Share your university, loan journey, and how you can help students..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#6605c7] focus:bg-white resize-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-6 py-2.5 rounded-xl bg-[#6605c7] hover:bg-[#5504a8] disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider shadow-sm cursor-pointer transition-colors"
                  >
                    {savingProfile ? "Saving..." : "Save Profile"}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
