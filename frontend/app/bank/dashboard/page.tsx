"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { format, differenceInDays, parseISO } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { io, Socket } from "socket.io-client";
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    Title,
    Tooltip,
    Legend,
    ArcElement,
    Filler
} from 'chart.js';
import { Line, Doughnut } from 'react-chartjs-2';
import { adminApi, getToken } from "@/lib/api";
import ChatInterface from "@/components/Chat/ChatInterface";

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    Title,
    Tooltip,
    Legend,
    ArcElement,
    Filler
);

// --- Components ---

const QuickAction = ({ icon, label, sublabel, bgColor, iconColor, onClick }: any) => (
    <button
        onClick={onClick}
        className="glass-card p-6 rounded-[2.5rem] bg-white group hover:bg-[#6605c7]/5 transition-all text-left border-[#6605c7]/10 relative overflow-hidden"
    >
        <div className="relative z-10">
            <div className={`w-12 h-12 rounded-2xl ${bgColor || 'bg-[#6605c7]/10'} flex items-center justify-center mb-6 group-hover:scale-110 group-hover:rotate-6 transition-all duration-500`}>
                <span className={`material-symbols-outlined text-3xl opacity-80 ${iconColor || 'text-[#6605c7]'}`}>{icon}</span>
            </div>
            <div>
                <h4 className="text-sm font-black text-gray-900 group-hover:text-[#6605c7] transition-colors">{label}</h4>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">{sublabel}</p>
            </div>
        </div>
        <div className="absolute -right-4 -bottom-4 opacity-0 group-hover:opacity-[0.03] transition-opacity duration-700">
            <span className="material-symbols-outlined text-8xl">{icon}</span>
        </div>
    </button>
);

const StatMiniCard = ({ label, value, subtext, badgeText, badgeTone = "neutral", icon, bgColor, iconColor, delay = 0 }: any) => {
    const badgeStyles =
        badgeTone === "brand"
            ? "bg-[#FBEAEA] text-[#9D1D27] border-[#F3D1D4]"
            : badgeTone === "warning"
            ? "bg-amber-50 text-amber-800 border-amber-200"
            : "bg-slate-100 text-[#64748B] border-slate-200/80";

    return (
        <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay, duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
            className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full"
        >
            <div className="flex justify-between items-center mb-3">
                <p className="text-[#64748B] text-xs font-medium">{label}</p>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${bgColor || 'bg-slate-100'}`}>
                    <span className={`material-symbols-outlined text-[17px] ${iconColor || 'text-[#64748B]'}`}>{icon}</span>
                </div>
            </div>

            <div>
                <div className="text-2xl font-semibold text-[#0F172A] tabular-nums tracking-[-0.02em] leading-tight">
                    {value}
                </div>
                <div className="mt-3 flex items-center">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium border tabular-nums ${badgeStyles}`}>
                        {badgeText || subtext}
                    </span>
                </div>
            </div>
        </motion.div>
    );
};

interface AdminStatsResponse {
    success?: boolean;
    data?: any;
}



// --- Page ---

export default function BankDashboard() {
    const router = useRouter();
    const { user } = useAuth();
    const [stats, setStats] = useState<any>(null);
    const [portfolio, setPortfolio] = useState<any>(null);
    const [applications, setApplications] = useState<any[]>([]);
    const [pulseMode, setPulseMode] = useState<'Real-time' | 'Quarterly'>('Real-time');
    const [activeTab, setActiveTab] = useState<"urgent" | "new" | "queries" | "disbursements" | "pending">("urgent");
    const [loading, setLoading] = useState(true);
    const [mounted, setMounted] = useState(false);

    const [currentBankId] = useState<string>(
        typeof window !== 'undefined'
            ? (sessionStorage.getItem("selectedBank") || localStorage.getItem("selectedBank") || "idfc")
            : "idfc"
    );

    const [incomingAlert, setIncomingAlert] = useState<any | null>(null);
    const socketRef = useRef<Socket | null>(null);

    const commandInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                commandInputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const isNotificationForThisBank = useCallback((notif: any) => {
        let metadata = notif.metadata;
        if (typeof metadata === "string") {
            try { metadata = JSON.parse(metadata); } catch { }
        }

        let currentBankName: string | null = null;
        if (typeof window !== "undefined") {
            const map: Record<string, string> = {
                auxilo: "Auxilo Finserve",
                avanse: "Avanse Financial",
                credila: "HDFC Credila",
                idfc: "IDFC FIRST Bank",
                poonawalla: "Poonawalla Fincorp",
            };
            currentBankName = map[currentBankId] || null;
        }
        if (!currentBankName) {
            currentBankName = user?.bankName || user?.firstName || null;
        }

        const notifBankId = metadata?.bankId ? String(metadata.bankId).toLowerCase().replace(/[^a-z0-9_-]/g, '_') : null;
        const notifBankName = metadata?.bankName || metadata?.bank;

        if (!notifBankId && !notifBankName) return true;
        if (!currentBankId && !currentBankName) return true;

        if (notifBankId && currentBankId) {
            return notifBankId === currentBankId;
        }
        if (notifBankName && currentBankName) {
            return notifBankName.toLowerCase() === currentBankName.toLowerCase();
        }
        return true;
    }, [currentBankId, user]);

    useEffect(() => {
        const token = getToken();

        const baseApiUrl = typeof window !== "undefined" && (window.location.hostname.includes("localhost") || window.location.hostname.includes("127.0.0.1"))
            ? "http://localhost:5000"
            : (process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? window.location.origin : "http://localhost:5000"));

        const socketUrl = baseApiUrl.endsWith("/api")
            ? baseApiUrl.replace("/api", "/chat")
            : `${baseApiUrl.replace(/\/$/, "")}/chat`;

        const socket = io(socketUrl, {
            withCredentials: true,
            auth: token ? { token } : undefined,
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
        });

        socket.on("connect", () => {
            console.log("[BankDashboard] Connected to socket.io");
            socket.emit("joinRoom", "room_bank");

            const safeBankId = currentBankId.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
            const perBankRoom = `room_bank_${safeBankId}`;
            socket.emit("joinRoom", perBankRoom);
            console.log(`[BankDashboard] Joined per-bank room: ${perBankRoom}`);
        });

        socket.on("notification_received", (payload: any) => {
            console.log("[BankDashboard] Received notification:", payload);
            if (!isNotificationForThisBank(payload)) {
                return;
            }

            if (payload.type === "bank_application_received") {
                let metadata = payload.metadata;
                if (typeof metadata === "string") {
                    try { metadata = JSON.parse(metadata); } catch { }
                }

                setIncomingAlert({
                    id: payload.id,
                    title: payload.title,
                    body: payload.body,
                    applicationId: metadata?.applicationId || metadata?.submissionId,
                    timestamp: new Date().toISOString(),
                });

                // Soft refresh dashboard stats/metrics
                fetchAllData(currentBankId);
            }
        });

        socket.on("disconnect", () => {
            console.log("[BankDashboard] Disconnected from socket.io");
        });

        socketRef.current = socket;

        return () => {
            socket.disconnect();
        };
    }, [currentBankId, isNotificationForThisBank]);

    const fetchAllData = async (bankId: string) => {
        try {
            const [statsRes, portfolioRes, appsRes] = await Promise.all([
                adminApi.getApplicationStats(bankId).catch(err => { console.error("Stats API error:", err); return null; }),
                adminApi.getPortfolioAnalysis(bankId).catch(err => { console.error("Portfolio API error:", err); return null; }),
                adminApi.getApplications({ bank: bankId }).catch(err => { console.error("Apps API error:", err); return null; })
            ]) as [any, any, any];

            if (statsRes && statsRes.success) {
                setStats(statsRes.data);
            }
            if (portfolioRes && portfolioRes.success) {
                setPortfolio(portfolioRes.data);
            }
            if (appsRes && appsRes.success) {
                setApplications(appsRes.data || []);
            }
        } catch (error) {
            console.error("Failed to fetch dashboard metrics:", error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        setMounted(true);
        fetchAllData(currentBankId);
    }, []);

    // --- F13 Count + ₹ KPI Memos ---
    const excludeStatuses = ["draft"];

    const incomingApps = useMemo(() => {
        return applications.filter(app => !app.lanNumber && !["rejected", "approved", "sanctioned", "disbursed", "disbursement_confirmed", ...excludeStatuses].includes(app.status));
    }, [applications]);
    const incomingCount = incomingApps.length;
    const incomingVal = incomingApps.reduce((acc, app) => acc + (app.amount || 0), 0);

    const loggedApps = useMemo(() => {
        return applications.filter(app => app.lanNumber && !["approved", "sanctioned", "rejected", "disbursed", "disbursement_confirmed", ...excludeStatuses].includes(app.status));
    }, [applications]);
    const loggedCount = loggedApps.length;
    const loggedVal = loggedApps.reduce((acc, app) => acc + (app.amount || 0), 0);

    const sanctionedApps = useMemo(() => {
        return applications.filter(app => app.status === "approved" || app.status === "sanctioned" || app.status === "disbursed" || app.status === "disbursement_confirmed");
    }, [applications]);
    const sanctionedCount = sanctionedApps.length;
    const sanctionedVal = sanctionedApps.reduce((acc, app) => acc + (app.sanctionAmount || app.amount || 0), 0);

    const avgTAT = useMemo(() => {
        const decided = applications.filter(app => (app.status === "approved" || app.status === "sanctioned" || app.status === "disbursed" || app.status === "disbursement_confirmed" || app.status === "rejected") && (app.approvedAt || app.rejectedAt || app.disbursedAt || app.sanctionedAt));
        if (decided.length === 0) return null;
        const totalDays = decided.reduce((acc, app) => {
            const start = new Date(app.submittedAt || app.createdAt);
            const end = new Date(app.approvedAt || app.rejectedAt || app.disbursedAt || app.sanctionedAt);
            const diff = differenceInDays(end, start);
            return acc + (diff >= 0 ? diff : 0);
        }, 0);
        return parseFloat((totalDays / decided.length).toFixed(1));
    }, [applications]);

    const pipelineVal = useMemo(() => {
        const active = applications.filter(app => !["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", ...excludeStatuses].includes(app.status));
        return active.reduce((acc, app) => acc + (app.amount || 0), 0);
    }, [applications]);

    // --- F29 Priority Desk Queues ---
    const urgentQueue = useMemo(() => {
        return applications.filter(app => {
            const isHigh = app.priorityLevel === "high" || app.priority === "high";
            const dateStr = app.lanEnteredAt || app.submittedAt || app.createdAt;
            const diff = dateStr ? differenceInDays(new Date(), new Date(dateStr)) : 0;
            const isOld = diff >= 4;
            return (isHigh || isOld) && !["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", ...excludeStatuses].includes(app.status);
        });
    }, [applications]);

    const newQueue = useMemo(() => {
        return applications.filter(app => !app.lanNumber && !["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", ...excludeStatuses].includes(app.status));
    }, [applications]);

    const queryQueue = useMemo(() => {
        return applications.filter(app => app.stage === "query_raised" || (app.status === "processing" && (app.remarks || "").toLowerCase().includes("query")));
    }, [applications]);

    const disbursementQueue = useMemo(() => {
        return applications.filter(app => app.status === "approved" || app.status === "sanctioned" || app.status === "disbursed" || app.status === "disbursement_confirmed");
    }, [applications]);

    const pendingQueue = useMemo(() => {
        return applications.filter(app => app.lanNumber && !["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", ...excludeStatuses].includes(app.status));
    }, [applications]);

    // Derived Charts Data
    const statusDistribution = useMemo(() => {
        if (!stats?.statusStats) return null;

        const entries = Object.entries(stats.statusStats);
        const labels = entries.map(([s]) =>
            s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
        );
        const data = entries.map(([, v]) => v);
        const palette = entries.map(([s], idx) => {
            const key = s.toLowerCase();
            if (key.includes("query")) return "#D97706"; // muted amber for query raised
            if (key.includes("reject")) return "#6E141B"; // deep maroon
            if (key.includes("sanction") || key.includes("approv") || key.includes("disburs")) return "#9D1D27"; // primary maroon
            if (key.includes("log") || key.includes("review")) return "#475569"; // slate
            const fallbackPalette = ["#9D1D27", "#64748B", "#D98A90", "#94A3B8", "#CBD5E1"];
            return fallbackPalette[idx % fallbackPalette.length];
        });

        return {
            labels,
            datasets: [{
                data,
                backgroundColor: palette,
                hoverBackgroundColor: palette,
                borderWidth: 2,
                borderColor: "#FFFFFF",
                hoverOffset: 6
            }]
        };
    }, [stats]);

    const quarterlyDisbursement = useMemo(() => {
        const now = new Date();
        const buckets: Array<{ key: string; label: string; amountCr: number }> = [];
        const currentQ = Math.floor(now.getMonth() / 3);
        const currentYear = now.getFullYear();

        for (let i = 3; i >= 0; i--) {
            let q = currentQ - i;
            let y = currentYear;
            while (q < 0) {
                q += 4;
                y -= 1;
            }
            buckets.push({
                key: `${y}-Q${q + 1}`,
                label: `Q${q + 1} ${y}`,
                amountCr: 0,
            });
        }

        disbursementQueue.forEach((app: any) => {
            const rawDate = app.disbursedAt || app.sanctionedAt || app.approvedAt || app.updatedAt || app.createdAt;
            if (!rawDate) return;
            const d = new Date(rawDate);
            if (isNaN(d.getTime())) return;
            const key = `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
            const target = buckets.find((b) => b.key === key);
            if (target) {
                const amt = Number(app.disbursedAmount || app.sanctionAmount || app.amount || 0);
                target.amountCr += amt / 10000000;
            }
        });

        const totalFromApps = buckets.reduce((s, b) => s + b.amountCr, 0);
        if (totalFromApps === 0 && Array.isArray(portfolio?.disbursementTrend)) {
            portfolio.disbursementTrend.forEach((t: any, idx: number) => {
                const bIdx = Math.min(3, Math.floor((idx / Math.max(1, portfolio.disbursementTrend.length)) * 4));
                buckets[bIdx].amountCr += Number(t.amount || 0);
            });
        }

        return buckets.map((b) => ({
            label: b.label,
            amount: Number(b.amountCr.toFixed(2)),
        }));
    }, [disbursementQueue, portfolio]);

    const disbursementTrendRange = useMemo(() => {
        if (pulseMode === 'Quarterly') {
            return `${quarterlyDisbursement[0]?.label} to ${quarterlyDisbursement[quarterlyDisbursement.length - 1]?.label}`;
        }
        const labels = portfolio?.disbursementTrend?.length
            ? portfolio.disbursementTrend.map((t: any) => t.month)
            : ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return `${labels[0]} to ${labels[labels.length - 1]}`;
    }, [portfolio, pulseMode, quarterlyDisbursement]);

    const disbursementData = useMemo(() => {
        const isQuarterly = pulseMode === 'Quarterly';
        const hasData = portfolio?.disbursementTrend?.some((t: any) => t.amount > 0);
        const chartDataValues = isQuarterly
            ? quarterlyDisbursement.map((q) => q.amount)
            : hasData
            ? portfolio.disbursementTrend.map((t: any) => t.amount)
            : [0, 0, 0, 0, 0, 0];
        const chartLabels = isQuarterly
            ? quarterlyDisbursement.map((q) => q.label)
            : portfolio?.disbursementTrend?.length
            ? portfolio.disbursementTrend.map((t: any) => t.month)
            : ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

        return {
            labels: chartLabels,
            datasets: [{
                label: 'Capital flow (₹ Cr)',
                data: chartDataValues,
                borderColor: '#9D1D27',
                backgroundColor: (context: any) => {
                    const chart = context.chart;
                    const { ctx, chartArea } = chart;
                    if (!chartArea) return 'rgba(157, 29, 39, 0.04)';
                    const gradient = ctx.createLinearGradient(0, chartArea.bottom, 0, chartArea.top);
                    gradient.addColorStop(0, 'rgba(157, 29, 39, 0.0)');
                    gradient.addColorStop(1, 'rgba(157, 29, 39, 0.12)');
                    return gradient;
                },
                tension: 0.35,
                fill: true,
                pointRadius: 3,
                pointBackgroundColor: '#9D1D27',
                pointBorderColor: '#FFFFFF',
                pointBorderWidth: 1.5,
                pointHoverRadius: 6,
                pointHoverBackgroundColor: '#6E141B',
                pointHoverBorderColor: '#FFFFFF',
                pointHoverBorderWidth: 2,
                borderWidth: 2.5,
            }]
        };
    }, [portfolio, pulseMode, quarterlyDisbursement]);

    const statusColors: Record<string, string> = {
        pending: "bg-amber-50 text-amber-600 border-amber-100 shadow-[0_0_8px_rgba(245,158,11,0.1)]",
        processing: "bg-blue-50 text-blue-600 border-blue-100 shadow-[0_0_8px_rgba(59,130,246,0.1)]",
        under_bank_review: "bg-[#6605c7]/10 text-[#6605c7] border-[#6605c7]/20 shadow-[0_0_8px_rgba(102,5,199,0.1)]",
        approved: "bg-emerald-50 text-emerald-600 border-emerald-100 shadow-[0_0_8px_rgba(16,185,129,0.1)]",
        sanctioned: "bg-emerald-50 text-emerald-600 border-emerald-100 shadow-[0_0_8px_rgba(16,185,129,0.1)]",
        rejected: "bg-rose-50 text-rose-600 border-rose-100 shadow-[0_0_8px_rgba(239,68,68,0.1)]",
        disbursed: "bg-indigo-50 text-indigo-600 border-indigo-100 shadow-[0_0_8px_rgba(79,70,229,0.1)]",
        disbursement_confirmed: "bg-indigo-50 text-indigo-600 border-indigo-100 shadow-[0_0_8px_rgba(79,70,229,0.1)]",
    };

    if (loading) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center min-h-[600px] gap-6">
                <div className="relative">
                    <div className="w-20 h-20 border-4 border-[#6605c7]/5 border-t-[#6605c7] rounded-full animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                        <span className="material-symbols-outlined text-[#6605c7] animate-pulse">account_balance</span>
                    </div>
                </div>
                <div className="text-center space-y-2">
                    <h3 className="text-sm font-black uppercase tracking-[0.3em] text-gray-900 animate-pulse">Syncing Secure Nodes</h3>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Establishing encrypted tunnel...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full space-y-6 animate-fade-in relative z-10">
            {/* <AnimatePresence>
                {incomingAlert && (
                    <motion.div
                        initial={{ opacity: 0, y: -20, height: 0 }}
                        animate={{ opacity: 1, y: 0, height: "auto" }}
                        exit={{ opacity: 0, y: -20, height: 0 }}
                        className="overflow-hidden mb-4"
                    >
                        <div
                            className="p-4 rounded-2xl border text-white flex flex-col md:flex-row justify-between items-center gap-4 relative overflow-hidden"
                            style={{
                                background: "linear-gradient(135deg, #6605c7 0%, #8b24e5 100%)",
                                borderColor: "rgba(102,5,199,0.2)",
                                boxShadow: "0 10px 30px rgba(102,5,199,0.15)",
                            }}
                        >
                            <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-radial-gradient from-white/10 to-transparent pointer-events-none" />
                            
                            <div className="flex items-center gap-4">
                                <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center relative shrink-0">
                                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 absolute -top-0.5 -right-0.5 animate-pulse shadow-[0_0_8px_#4ade80]" />
                                    <span className="material-symbols-outlined text-white text-xl">download</span>
                                </div>
                                <div className="text-left">
                                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/70">Incoming Queue Alert</p>
                                    <h4 className="text-sm font-extrabold text-white mt-0.5 leading-none">{incomingAlert.title}</h4>
                                    <p className="text-[11.5px] text-white/90 font-medium mt-1.5">{incomingAlert.body}</p>
                                </div>
                            </div>
                            
                            <div className="flex items-center gap-3 shrink-0">
                                <button
                                    onClick={() => {
                                        router.push(`/bank/applications?id=${incomingAlert.applicationId}`);
                                        setIncomingAlert(null);
                                    }}
                                    className="px-4 py-2 bg-white text-[#6605c7] hover:bg-purple-50 text-[10px] font-black uppercase tracking-[0.15em] rounded-xl transition-all shadow-md active:scale-95"
                                >
                                    Review Application
                                </button>
                                <button
                                    onClick={() => setIncomingAlert(null)}
                                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all"
                                >
                                    <span className="material-symbols-outlined text-base">close</span>
                                </button>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence> */}

            {/* Header / Greet Section */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6">
                <div>
                    <h2 className="text-2xl lg:text-3xl font-semibold text-[#0F172A] tracking-tight leading-tight">
                        Portfolio Overview
                    </h2>
                    <p className="text-xs text-[#64748B] mt-1">
                        Real-time lending pipeline, sanctions, and SLA overview
                    </p>
                </div>
            </div>

            {/* Performance Matrix */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <StatMiniCard
                    label="Incoming queue"
                    value={incomingVal ? `₹${(incomingVal / 100000).toFixed(0)}L` : "₹0L"}
                    badgeText={incomingCount === 1 ? "1 pending file" : `${incomingCount} files pending`}
                    badgeTone="neutral"
                    icon="download"
                    iconColor="text-[#64748B]"
                    bgColor="bg-slate-100"
                    delay={0.05}
                />
                <StatMiniCard
                    label="Logged files"
                    value={loggedVal ? `₹${(loggedVal / 10000000).toFixed(2)} Cr` : "₹0.00 Cr"}
                    badgeText={loggedCount === 1 ? "1 active file" : `${loggedCount} active files`}
                    badgeTone="brand"
                    icon="assignment"
                    iconColor="text-[#9D1D27]"
                    bgColor="bg-[#FBEAEA]"
                    delay={0.1}
                />
                <StatMiniCard
                    label="Sanctioned"
                    value={sanctionedVal ? `₹${(sanctionedVal / 10000000).toFixed(2)} Cr` : "₹0.00 Cr"}
                    badgeText={sanctionedCount === 1 ? "1 file approved" : `${sanctionedCount} files approved`}
                    badgeTone="brand"
                    icon="verified"
                    iconColor="text-[#9D1D27]"
                    bgColor="bg-[#FBEAEA]"
                    delay={0.15}
                />
                <StatMiniCard
                    label="Average TAT"
                    value={avgTAT !== null ? `${avgTAT} Days` : "—"}
                    badgeText={avgTAT !== null ? (avgTAT <= 5.0 ? "SLA met (target 5.0d)" : "Above 5.0d target") : "No completed files"}
                    badgeTone={avgTAT !== null && avgTAT > 5.0 ? "warning" : "neutral"}
                    icon="schedule"
                    iconColor="text-[#64748B]"
                    bgColor="bg-slate-100"
                    delay={0.2}
                />
                <StatMiniCard
                    label="Pipeline value"
                    value={pipelineVal ? `₹${(pipelineVal / 10000000).toFixed(2)} Cr` : "₹0.00 Cr"}
                    badgeText={`${applications.filter(a => a.status !== "approved" && a.status !== "sanctioned" && a.status !== "disbursed" && a.status !== "disbursement_confirmed" && a.status !== "rejected").length} active files`}
                    badgeTone="neutral"
                    icon="account_balance_wallet"
                    iconColor="text-[#9D1D27]"
                    bgColor="bg-[#FBEAEA]"
                    delay={0.25}
                />
            </div>

            {/* Intelligence Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Capital Flow Visual */}
                <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25 }}
                    className="lg:col-span-8 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] relative overflow-hidden"
                >
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-[#FBEAEA] flex items-center justify-center text-[#9D1D27]">
                                <span className="material-symbols-outlined text-lg">monitoring</span>
                            </div>
                            <div>
                                <h3 className="text-base font-semibold text-[#0F172A] tracking-tight">Disbursement Capital Flow</h3>
                                <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                                    {pulseMode === 'Quarterly' ? 'Quarterly Summary' : 'Monthly Trend'} — {disbursementTrendRange}
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-1 p-1 bg-slate-100 rounded-lg border border-[#E2E8F0]">
                            {(['Real-time', 'Quarterly'] as const).map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setPulseMode(mode)}
                                    className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${pulseMode === mode ? 'bg-[#9D1D27] text-white shadow-2xs' : 'text-[#64748B] hover:text-[#0F172A]'}`}
                                >
                                    {mode}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="h-[220px]">
                        <Line
                            data={disbursementData}
                            options={{
                                responsive: true,
                                maintainAspectRatio: false,
                                plugins: {
                                    legend: { display: false },
                                    tooltip: {
                                        backgroundColor: '#FFFFFF',
                                        titleColor: '#0F172A',
                                        bodyColor: '#9D1D27',
                                        padding: 10,
                                        cornerRadius: 8,
                                        displayColors: false,
                                        borderColor: '#E2E8F0',
                                        borderWidth: 1,
                                        titleFont: { weight: 'bold', size: 11 },
                                        bodyFont: { weight: 'bold', size: 13 },
                                        callbacks: { label: (c) => `₹ ${c.formattedValue} Cr` }
                                    }
                                },
                                scales: {
                                    y: {
                                        border: { display: false },
                                        grid: { color: '#F1F5F9' },
                                        ticks: { font: { weight: 'normal', size: 11 }, color: '#64748B', padding: 6 },
                                        beginAtZero: true
                                    },
                                    x: {
                                        border: { display: false },
                                        grid: { display: false },
                                        ticks: { font: { weight: 'normal', size: 11 }, color: '#64748B', padding: 4 }
                                    }
                                }
                            }}
                        />
                    </div>
                </motion.div>

                {/* Status Matrix */}
                <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3 }}
                    className="lg:col-span-4 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col"
                >
                    <h3 className="text-sm font-semibold text-[#0F172A] mb-4">Application Status</h3>
                    <div className="relative flex items-center justify-center mb-5" style={{ height: 156 }}>
                        {statusDistribution && (
                            <div className="w-full max-w-[156px]">
                                <Doughnut
                                    data={statusDistribution}
                                    options={{
                                        cutout: '83%',
                                        plugins: { legend: { display: false } },
                                        animation: { animateScale: true, animateRotate: true }
                                    }}
                                />
                            </div>
                        )}
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-2xl font-semibold text-[#0F172A] tabular-nums tracking-tight leading-none">{stats?.total || 0}</span>
                            <span className="text-[11px] font-medium text-[#64748B] mt-1">Total</span>
                        </div>
                    </div>

                    <div className="space-y-2">
                        {statusDistribution?.labels?.map((label, i) => (
                            <div key={label} className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]/80">
                                <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: statusDistribution?.datasets?.[0]?.backgroundColor?.[i] as string }} />
                                <p className="text-xs font-medium text-[#475569] flex-1 truncate">{label}</p>
                                <p className="text-xs font-semibold text-[#0F172A] tabular-nums">{String(statusDistribution?.datasets?.[0]?.data?.[i] ?? 0)}</p>
                            </div>
                        ))}
                    </div>
                </motion.div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Priority Desk (F29 Today's Dashboard) */}
                <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35 }}
                    className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                    <div className="p-6 pb-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-[#FBEAEA] text-[#9D1D27] flex items-center justify-center">
                                <span className="material-symbols-outlined text-lg">priority_high</span>
                            </div>
                            <div>
                                <h3 className="text-base font-semibold text-[#0F172A] tracking-tight">Today&apos;s Priority Desk</h3>
                                <p className="text-xs text-[#64748B] mt-0.5">SLA focused underwriting worklists</p>
                            </div>
                        </div>
                    </div>

                    {/* F29 5-Tabs Grid */}
                    <div className="px-6 border-b border-[#E2E8F0] flex flex-wrap gap-2 pb-3">
                        {(["urgent", "new", "queries", "disbursements", "pending"] as const).map(tab => {
                            const queue =
                                tab === "urgent" ? urgentQueue :
                                    tab === "new" ? newQueue :
                                        tab === "queries" ? queryQueue :
                                            tab === "disbursements" ? disbursementQueue :
                                                pendingQueue;

                            const labels = {
                                urgent: "Urgent",
                                new: "New files",
                                queries: "Queries",
                                disbursements: "Disbursements",
                                pending: "Pending"
                            };

                            return (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab)}
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === tab
                                        ? "bg-[#9D1D27] text-white shadow-2xs"
                                        : "text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100"
                                        }`}
                                >
                                    <span>{labels[tab]}</span>
                                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${activeTab === tab ? "bg-white/20 text-white" : "bg-slate-100 text-[#64748B]"}`}>
                                        {queue.length}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="p-6 pt-3">
                        <div className="overflow-x-auto no-scrollbar max-h-[350px] overflow-y-auto">
                            {(() => {
                                const activeQueue =
                                    activeTab === "urgent" ? urgentQueue :
                                        activeTab === "new" ? newQueue :
                                            activeTab === "queries" ? queryQueue :
                                                activeTab === "disbursements" ? disbursementQueue :
                                                    pendingQueue;

                                if (activeQueue.length === 0) {
                                    return (
                                        <div className="py-12 text-center flex flex-col items-center justify-center">
                                            <span className="material-symbols-outlined text-slate-300 text-4xl mb-2">check_circle</span>
                                            <p className="text-xs font-semibold text-[#475569]">Queue clear</p>
                                            <p className="text-xs text-[#94A3B8] mt-1">No applications match this filter criteria.</p>
                                        </div>
                                    );
                                }

                                return (
                                    <table className="w-full text-left">
                                        <thead className="border-b border-[#E2E8F0] sticky top-0 bg-white z-10">
                                            <tr>
                                                <th className="px-4 py-3 text-xs font-semibold text-[#64748B]">Applicant</th>
                                                <th className="px-4 py-3 text-xs font-semibold text-[#64748B]">Loan amount</th>
                                                <th className="px-4 py-3 text-xs font-semibold text-[#64748B]">File age</th>
                                                <th className="px-4 py-3 text-xs font-semibold text-right text-[#64748B]">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {activeQueue.map((app, i) => {
                                                const dateStr = app.lanEnteredAt || app.submittedAt || app.createdAt;
                                                const ageDays = dateStr ? differenceInDays(new Date(), new Date(dateStr)) : 0;

                                                return (
                                                    <tr key={app.id || i} className="group hover:bg-[#F8FAFC] transition-colors">
                                                        <td className="px-4 py-3.5">
                                                            <div className="flex items-center gap-3">
                                                                <div className="w-9 h-9 rounded-lg bg-[#FBEAEA] flex items-center justify-center font-semibold text-[#9D1D27] text-xs border border-[#F3D1D4]">
                                                                    {app.firstName?.[0] || "A"}{app.lastName?.[0] || "P"}
                                                                </div>
                                                                <div>
                                                                    <p className="text-xs font-semibold text-[#0F172A]">{app.firstName} {app.lastName}</p>
                                                                    <p className="text-[11px] font-mono text-[#64748B] tabular-nums mt-0.5">{app.lanNumber || app.applicationNumber || "Pending LAN"}</p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3.5">
                                                            <p className="text-xs font-semibold text-[#0F172A] tabular-nums">₹{app.amount?.toLocaleString("en-IN")}</p>
                                                            <p className="text-[11px] text-[#64748B] mt-0.5">{app.universityName || "Global University"}</p>
                                                        </td>
                                                        <td className="px-4 py-3.5">
                                                            <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums ${ageDays >= 4 ? "bg-[#FBEAEA] text-[#9D1D27] border border-[#F3D1D4]" : "bg-slate-100 text-[#64748B] border border-slate-200"}`}>
                                                                {ageDays} {ageDays === 1 ? "day" : "days"} old
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3.5 text-right">
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => router.push(`/bank/chat?applicationId=${app.id}&applicationNumber=${app.applicationNumber || ''}&bank=${encodeURIComponent(app.bank || '')}`)}
                                                                    className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-[#475569] border border-[#E2E8F0] text-xs font-medium rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                                                                    title="Chat with Staff for this application"
                                                                >
                                                                    <span className="material-symbols-outlined text-[14px]">forum</span>
                                                                    Chat
                                                                </button>
                                                                <button
                                                                    onClick={() => router.push(`/bank/applications?id=${app.id}`)}
                                                                    className="px-3 py-1.5 bg-[#9D1D27] hover:bg-[#6E141B] text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    Review
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                );
                            })()}
                        </div>
                    </div>
                </motion.div>

                {/* Directive & Security Matrix */}
                <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.4 }}
                    className="space-y-4"
                >
                    {portfolio?.topUniversities && portfolio.topUniversities.length > 0 && (
                        <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                            <div className="flex justify-between items-center mb-3">
                                <h3 className="text-sm font-semibold text-[#0F172A]">Top university partners</h3>
                                <span className="text-xs font-medium text-[#64748B]">Approved %</span>
                            </div>
                            <div className="space-y-2.5">
                                {portfolio.topUniversities.map((uni: any, idx: number) => (
                                    <div key={idx} className="flex justify-between items-center gap-3">
                                        <div className="flex items-center gap-2 flex-1 min-w-0">
                                            <span className="material-symbols-outlined text-sm text-[#9D1D27]">school</span>
                                            <span className="text-xs font-medium text-[#334155] truncate">{uni.name}</span>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-[11px] text-[#64748B] tabular-nums">{uni.count} apps</span>
                                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums ${uni.approvalRate >= 70 ? 'bg-[#FBEAEA] text-[#9D1D27]' : 'bg-slate-100 text-[#475569]'}`}>
                                                {uni.approvalRate}%
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </motion.div>
            </div>

            {/* Mesh background subtle overlay */}
            <div className="fixed inset-0 bg-mesh-gradient opacity-[0.03] pointer-events-none -z-10" />

            {/* Quick Action Command Bar */}
            {/* <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-xl transition-transform duration-300">
                <div className="relative group">
                    <div className="absolute inset-0 bg-gradient-to-r from-[#6605c7] to-[#8b24e5] rounded-full blur-md opacity-20 group-hover:opacity-40 transition-opacity"></div>
                    <div className="relative bg-white/90 backdrop-blur-xl border border-gray-200/50 shadow-2xl rounded-full flex items-center px-6 py-4">
                        <span className="material-symbols-outlined text-[#6605c7] text-2xl mr-4">terminal</span>
                        <input
                            ref={commandInputRef}
                            type="text"
                            placeholder="Type a command (e.g. /distribute, /chat) or search..."
                            className="flex-1 bg-transparent border-none outline-none text-base font-bold text-gray-900 placeholder-gray-400"
                        />
                        <div className="flex items-center gap-1.5 ml-4 px-3 py-1.5 rounded-lg bg-gray-100/80 border border-gray-200/50 shrink-0">
                            <span className="text-xs font-bold text-gray-500 font-mono">⌘</span>
                            <span className="text-xs font-bold text-gray-500 font-mono">K</span>
                        </div>
                    </div>
                </div>
            </div> */}
        </div>
    );
}
