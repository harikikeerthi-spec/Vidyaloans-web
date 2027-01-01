"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { callerApi } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { io } from "socket.io-client";

export type DialerConnectionStatus = "disconnected" | "awaiting_pair" | "connected";

export interface DialerLeadPayload {
  phone: string;
  name?: string;
  externalRef?: string;
  consentSource?: string;
}

export interface DialerCampaignState {
  active: boolean;
  stopped: boolean;
  total: number;
  completed: number;
  currentLead: DialerLeadPayload | null;
  statusText: string;
}

export interface ActiveCallState {
  phoneNumber: string;
  leadName?: string;
  status: string;
  statusLabel: string;
  startedAt: number;
  ended: boolean;
}

interface DialerContextValue {
  status: DialerConnectionStatus;
  pairingCode: string | null;
  expiresAt: string | null;
  secondsRemaining: number;
  partnerSite: string | null;
  pairedPhone: string | null;
  dashboardType: string;
  mockMode: boolean;
  webConnected: boolean;
  mobileConnected: boolean;
  pairingLoading: boolean;
  error: string | null;
  campaignState: DialerCampaignState;
  activeCall: ActiveCallState | null;
  clearActiveCall: () => void;
  connect: (dashboardType?: string, phone?: string) => Promise<void>;
  disconnect: () => void;
  simulateMockPair: () => void;
  callSingle: (input: {
    phoneNumber: string;
    leadId?: string;
    leadName?: string;
    externalRef?: string;
    consentSource?: string;
  }) => Promise<{ message: string; mode: "live" | "mock" }>;
  startCampaign: (leads: DialerLeadPayload[]) => Promise<void>;
  stopCampaign: () => Promise<void>;
  resumeCampaign: () => Promise<void>;
}

const DEFAULT_CAMPAIGN: DialerCampaignState = {
  active: false,
  stopped: false,
  total: 0,
  completed: 0,
  currentLead: null,
  statusText: "",
};

const DialerContext = createContext<DialerContextValue | null>(null);

const SESSION_KEY_PREFIX = "vidyaloans_universal_dialer_session";

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if ((existing as any).dataset?.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)));
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export function DialerProvider({
  children,
  dashboardType = "Dashboard",
}: {
  children: React.ReactNode;
  dashboardType?: string;
}) {
  const { user } = useAuth();
  const normalizedDashboard = (dashboardType || "Dashboard").trim();
  const userScope = (user?.id || user?.email || "anon").toLowerCase();
  const sessionKey = `${SESSION_KEY_PREFIX}:${normalizedDashboard.toLowerCase()}:${userScope}`;

  const [status, setStatus] = useState<DialerConnectionStatus>("disconnected");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [partnerSite, setPartnerSite] = useState<string | null>(null);
  const [pairedPhone, setPairedPhone] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState(true);
  const [webConnected, setWebConnected] = useState(false);
  const [mobileConnected, setMobileConnected] = useState(false);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [campaignState, setCampaignState] = useState<DialerCampaignState>(DEFAULT_CAMPAIGN);
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [callElapsedSec, setCallElapsedSec] = useState(0);

  const dialerRef = useRef<any>(null);
  const webAccessTokenRef = useRef<string | null>(null);
  const pairedPhoneRef = useRef<string | null>(null);
  const savedLeadsRef = useRef<DialerLeadPayload[]>([]);
  const campaignIdRef = useRef<string | null>(null);
  const clearCallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearActiveCall = useCallback(() => {
    if (clearCallTimerRef.current) {
      clearTimeout(clearCallTimerRef.current);
      clearCallTimerRef.current = null;
    }
    setActiveCall(null);
    setCallElapsedSec(0);
  }, []);

  useEffect(() => {
    if (!activeCall || activeCall.ended) return;
    const tick = () => {
      setCallElapsedSec(Math.max(0, Math.floor((Date.now() - activeCall.startedAt) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall]);

  const cleanupSdk = useCallback(() => {
    if (dialerRef.current) {
      try {
        if (typeof dialerRef.current.disconnect === "function") {
          dialerRef.current.disconnect();
        } else if (typeof dialerRef.current.destroy === "function") {
          dialerRef.current.destroy();
        }
      } catch {
        // ignore cleanup error
      }
      dialerRef.current = null;
    }
  }, []);

  const persistConnectedSession = useCallback(
    (key: string) => {
      try {
        const raw = sessionStorage.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        sessionStorage.setItem(
          key,
          JSON.stringify({ ...parsed, status: "connected" })
        );
      } catch {
        // ignore
      }
    },
    []
  );

  const disconnect = useCallback(() => {
    cleanupSdk();
    campaignIdRef.current = null;
    webAccessTokenRef.current = null;
    pairedPhoneRef.current = null;
    setStatus("disconnected");
    setPairingCode(null);
    setExpiresAt(null);
    setSecondsRemaining(0);
    setPairedPhone(null);
    setWebConnected(false);
    setMobileConnected(false);
    setCampaignState(DEFAULT_CAMPAIGN);
    setError(null);
    clearActiveCall();
    try {
      sessionStorage.removeItem(sessionKey);
    } catch {
      // ignore
    }
  }, [cleanupSdk, sessionKey, clearActiveCall]);

  // When mobile APK disconnects after being connected, reset to disconnected so the toggle returns to OFF
  useEffect(() => {
    if (!mockMode && status === "connected" && !mobileConnected) {
      disconnect();
    }
  }, [mockMode, status, mobileConnected, disconnect]);

  // Poll / heartbeat while awaiting mobile APK pairing so UI updates immediately without page refresh
  useEffect(() => {
    if (mockMode || status !== "awaiting_pair") return;

    let cancelled = false;
    const checkPairingStatus = async () => {
      if (cancelled) return;
      const sdk = dialerRef.current;
      if (!sdk) return;

      try {
        if (sdk.socket?.connected) {
          sdk.socket.emit("heartbeat");
        } else if (typeof sdk.connect === "function" && !sdk.socket) {
          sdk.connect();
        }
      } catch {
        // ignore socket heartbeat errors
      }

      if (typeof sdk.getMe === "function") {
        try {
          const me: any = await sdk.getMe();
          if (cancelled) return;
          const sessions = me?.sessions || me?.session || me;
          const isPaired = Boolean(
            sessions?.ready ||
              sessions?.mobileConnected ||
              me?.mobileConnected ||
              me?.paired ||
              me?.status === "paired" ||
              me?.status === "connected"
          );
          if (isPaired) {
            setWebConnected(true);
            setMobileConnected(true);
            setStatus("connected");
            persistConnectedSession(sessionKey);
          }
        } catch {
          // ignore transient getMe polling errors
        }
      }
    };

    const id = setInterval(checkPairingStatus, 2500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [mockMode, status, sessionKey, persistConnectedSession]);

  // Countdown timer for 6-digit pairing code
  useEffect(() => {
    if (status !== "awaiting_pair" || !expiresAt) {
      setSecondsRemaining(0);
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setSecondsRemaining(diff);
      if (diff <= 0) {
        setStatus("disconnected");
        setPairingCode(null);
      }
    };
    updateTimer();
    const id = setInterval(updateTimer, 1000);
    return () => clearInterval(id);
  }, [status, expiresAt]);

  const mountLiveSdk = useCallback(
    async (dialerApiUrl: string, webAccessToken: string, activeSessionKey: string) => {
      cleanupSdk();
      webAccessTokenRef.current = webAccessToken;
      try {
        // Expose already-installed socket.io-client for Universal Dialer JS SDK
        if (typeof window !== "undefined" && !(window as any).io) {
          (window as any).io = io;
        }
        await loadScriptOnce(`${dialerApiUrl.replace(/\/+$/, "")}/sdk/universal-dialer.js`);

        const UniversalDialerCtor = (window as any).UniversalDialer;
        if (!UniversalDialerCtor || typeof UniversalDialerCtor.create !== "function") {
          throw new Error("UniversalDialer SDK did not initialize on window.");
        }

        const instance = UniversalDialerCtor.create({
          serverUrl: dialerApiUrl,
          webAccessToken,
        });

        dialerRef.current = instance;

        const on = (event: string, handler: (...args: any[]) => void) => {
          if (typeof instance.on === "function") instance.on(event, handler);
        };

        on("connect", () => {
          setWebConnected(true);
          try {
            if (instance?.socket?.connected) {
              instance.socket.emit("heartbeat");
            }
          } catch {
            // ignore
          }
        });
        on("connected", (data: any) => {
          setWebConnected(true);
          const s = data?.sessions || data;
          const isMobile = Boolean(s?.mobileConnected || s?.ready || s?.paired);
          if (isMobile) {
            setMobileConnected(true);
            setStatus("connected");
            persistConnectedSession(activeSessionKey);
          }
        });
        on("disconnect", () => {
          setWebConnected(false);
          setCampaignState((prev) =>
            prev.active ? { ...prev, active: false, stopped: true, statusText: "Paused (Web disconnected)" } : prev
          );
        });
        on("sessionStatus", (s: any) => {
          const isWeb = Boolean(s?.webConnected ?? true);
          const isMobile = Boolean(s?.mobileConnected || s?.ready);
          setWebConnected(isWeb);
          setMobileConnected(isMobile);
          if (s?.ready || isMobile) {
            setStatus("connected");
            persistConnectedSession(activeSessionKey);
          }
          if (s && !isMobile) {
            setCampaignState((prev) =>
              prev.active ? { ...prev, active: false, stopped: true, statusText: "Stopped (Mobile disconnected)" } : prev
            );
          }
        });
        on("paired", () => {
          setWebConnected(true);
          setMobileConnected(true);
          setStatus("connected");
          persistConnectedSession(activeSessionKey);
        });
        on("campaignState", (data: any) => {
          if (data?.campaignId) campaignIdRef.current = data.campaignId;
          const st = data?.status;
          if (st === "running") {
            setCampaignState((prev) => ({
              ...prev,
              active: true,
              stopped: false,
              statusText: "Calling...",
            }));
          } else if (st === "stopped" || st === "completed") {
            setActiveCall((prev) =>
              prev
                ? {
                    ...prev,
                    status: "ended",
                    statusLabel: st === "stopped" ? (data?.stopReason || "Call Ended") : "Call Ended",
                    ended: true,
                  }
                : null
            );
            if (clearCallTimerRef.current) clearTimeout(clearCallTimerRef.current);
            clearCallTimerRef.current = setTimeout(() => {
              setActiveCall(null);
            }, 3000);

            setCampaignState((prev) => ({
              ...prev,
              active: false,
              stopped: st === "stopped",
              statusText: st === "stopped" ? (data?.stopReason || "Campaign stopped") : "Campaign completed",
            }));
          }
        });
        on("callUpdate", (data: any) => {
          const st = String(data?.status || "");
          const lower = st.toLowerCase();
          const isDone = [
            "completed",
            "answered",
            "no_answer",
            "busy",
            "failed",
            "ended",
            "interrupted",
            "disconnected",
            "hangup",
            "rejected",
            "cancelled",
            "canceled",
            "timeout",
            "unreachable",
            "dropped",
          ].includes(lower);
          const isTerminal =
            [
              "completed",
              "no_answer",
              "busy",
              "failed",
              "ended",
              "interrupted",
              "disconnected",
              "hangup",
              "rejected",
              "cancelled",
              "canceled",
              "timeout",
              "unreachable",
              "dropped",
            ].includes(lower) ||
            Boolean(
              data?.ended ||
                data?.endedAt ||
                (lower === "answered" &&
                  (typeof data?.duration === "number" || typeof data?.durationSeconds === "number"))
            );
          const labelMap: Record<string, string> = {
            initiated: "Dialing...",
            queued: "Dialing...",
            dialing: "Dialing...",
            ringing: "Ringing...",
            answered: isTerminal ? "Call Ended" : "Speaking",
            in_progress: "Speaking",
            "in-progress": "Speaking",
            connected: "Speaking",
            speaking: "Speaking",
            active: "Speaking",
            completed: "Call Ended",
            ended: "Call Ended",
            disconnected: "Call Ended",
            hangup: "Call Ended",
            dropped: "Call Ended",
            no_answer: "No Answer",
            busy: "Line Busy",
            failed: "Call Failed",
            rejected: "Rejected",
            cancelled: "Cancelled",
            canceled: "Cancelled",
            timeout: "No Answer",
            unreachable: "Unreachable",
            interrupted: "Interrupted",
          };
          const statusLabel = labelMap[lower] || (st ? st : "Calling...");

          if (!isTerminal && clearCallTimerRef.current) {
            clearTimeout(clearCallTimerRef.current);
            clearCallTimerRef.current = null;
          }

          setActiveCall((prev) => {
            const next: ActiveCallState = {
              phoneNumber: prev?.phoneNumber || data?.phoneMasked || "Unknown",
              leadName: prev?.leadName || data?.name,
              status: lower || "calling",
              statusLabel,
              startedAt:
                !isTerminal &&
                (lower === "answered" || lower === "in_progress" || lower === "speaking" || lower === "connected")
                  ? Date.now()
                  : prev?.startedAt || Date.now(),
              ended: isTerminal,
            };
            return next;
          });

          if (isTerminal) {
            if (clearCallTimerRef.current) clearTimeout(clearCallTimerRef.current);
            clearCallTimerRef.current = setTimeout(() => {
              setActiveCall(null);
            }, 3000);
          }

          setCampaignState((prev) => ({
            ...prev,
            active: true,
            stopped: false,
            completed: isDone
              ? Math.min(prev.total || prev.completed + 1, prev.completed + 1)
              : prev.completed,
            currentLead: data?.phoneMasked
              ? { phone: data.phoneMasked, externalRef: data.contactId }
              : prev.currentLead,
            statusText: data?.phoneMasked
              ? `${data.phoneMasked}: ${st || "calling"}`
              : st || "Calling...",
          }));
        });
        on("hangup", (data: any) => {
          setActiveCall((prev) =>
            prev
              ? { ...prev, status: "ended", statusLabel: data?.reason || "Call Ended", ended: true }
              : null
          );
          if (clearCallTimerRef.current) clearTimeout(clearCallTimerRef.current);
          clearCallTimerRef.current = setTimeout(() => {
            setActiveCall(null);
          }, 4000);
          setCampaignState((prev) => ({
            ...prev,
            active: false,
            stopped: true,
            statusText: data?.reason || "Stopped (Hard Hangup)",
          }));
        });

        if (typeof instance.connect === "function") {
          instance.connect();
        }
        setWebConnected(true);
      } catch (err: any) {
        setError(err?.message || "Could not load Universal Dialer SDK");
      }
    },
    [cleanupSdk, persistConnectedSession]
  );

  // Restore active session on mount or when user/dashboard scope changes
  useEffect(() => {
    cleanupSdk();
    campaignIdRef.current = null;
    webAccessTokenRef.current = null;
    pairedPhoneRef.current = null;
    setStatus("disconnected");
    setPairingCode(null);
    setExpiresAt(null);
    setSecondsRemaining(0);
    setPartnerSite(null);
    setPairedPhone(null);
    setWebConnected(false);
    setMobileConnected(false);
    setCampaignState(DEFAULT_CAMPAIGN);
    setError(null);

    try {
      const raw = sessionStorage.getItem(sessionKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved?.status === "awaiting_pair" && saved?.expiresAt) {
        if (new Date(saved.expiresAt).getTime() <= Date.now()) {
          sessionStorage.removeItem(sessionKey);
          return;
        }
      }
      if (saved?.status === "connected" && saved?.mockMode) {
        setMockMode(true);
        setPartnerSite(saved.partnerSite || null);
        setPairedPhone(saved.agentPhone || null);
        pairedPhoneRef.current = saved.agentPhone || null;
        setStatus("connected");
        setWebConnected(true);
        setMobileConnected(true);
      } else if (saved?.dialerApiUrl && saved?.webAccessToken) {
        setMockMode(false);
        setPartnerSite(saved.partnerSite || null);
        setPairedPhone(saved.agentPhone || null);
        pairedPhoneRef.current = saved.agentPhone || null;
        setPairingCode(saved.code || null);
        setExpiresAt(saved.expiresAt || null);
        setStatus(saved.status || "awaiting_pair");
        mountLiveSdk(saved.dialerApiUrl, saved.webAccessToken, sessionKey);
      }
    } catch {
      // ignore invalid session storage
    }
    return () => {
      cleanupSdk();
    };
  }, [sessionKey, cleanupSdk, mountLiveSdk]);

  const connect = useCallback(
    async (overrideDashboard?: string, phone?: string) => {
      const targetDashboard = (overrideDashboard || normalizedDashboard).trim();
      setPairingLoading(true);
      setError(null);
      try {
        const res: any = await callerApi.pairDialer({
          dashboardType: targetDashboard,
          phone: phone?.trim() || undefined,
        });
        const code = String(res?.code || "");
        const exp = res?.expiresAt || new Date(Date.now() + 5 * 60 * 1000).toISOString();
        const isMock = Boolean(res?.mockMode);
        const resolvedPhone = res?.agentPhone || phone?.trim() || null;

        webAccessTokenRef.current = res?.webAccessToken || null;
        pairedPhoneRef.current = resolvedPhone;
        setPairingCode(code);
        setExpiresAt(exp);
        setPartnerSite(res?.partnerSite || `vidyaloans.in — ${targetDashboard}`);
        setPairedPhone(resolvedPhone);
        setMockMode(isMock);
        setStatus("awaiting_pair");
        setWebConnected(true);
        setMobileConnected(false);

        try {
          sessionStorage.setItem(
            sessionKey,
            JSON.stringify({
              code,
              expiresAt: exp,
              partnerSite: res?.partnerSite,
              agentPhone: resolvedPhone,
              dialerApiUrl: res?.dialerApiUrl,
              webAccessToken: res?.webAccessToken,
              mockMode: isMock,
              status: "awaiting_pair",
            })
          );
        } catch {
          // ignore
        }

        if (!isMock && res?.dialerApiUrl && res?.webAccessToken) {
          await mountLiveSdk(res.dialerApiUrl, res.webAccessToken, sessionKey);
        }
      } catch (err: any) {
        setError(err?.message || "Failed to generate pairing code.");
      } finally {
        setPairingLoading(false);
      }
    },
    [normalizedDashboard, sessionKey, mountLiveSdk]
  );

  const simulateMockPair = useCallback(() => {
    setStatus("connected");
    setWebConnected(true);
    setMobileConnected(true);
    try {
      sessionStorage.setItem(
        sessionKey,
        JSON.stringify({
          mockMode: true,
          status: "connected",
          partnerSite,
          agentPhone: pairedPhoneRef.current,
        })
      );
    } catch {
      // ignore
    }
  }, [partnerSite, sessionKey]);

  const callSingle = useCallback(
    async (input: {
      phoneNumber: string;
      leadId?: string;
      leadName?: string;
      externalRef?: string;
      consentSource?: string;
    }): Promise<{ message: string; mode: "live" | "mock" }> => {
      if (clearCallTimerRef.current) {
        clearTimeout(clearCallTimerRef.current);
        clearCallTimerRef.current = null;
      }

      // If live Universal Dialer SDK is paired & both Web + Mobile are green, dial directly via SDK
      if (!mockMode && status === "connected" && webConnected && mobileConnected && dialerRef.current) {
        const sdk = dialerRef.current;
        const contact = {
          phone: input.phoneNumber,
          name: input.leadName || "Lead",
          externalRef: input.externalRef || input.leadId,
          consentSource: input.consentSource || "vidyaloans_dashboard",
        };
        if (typeof sdk.createCampaign === "function" && typeof sdk.startCampaign === "function") {
          setActiveCall({
            phoneNumber: input.phoneNumber,
            leadName: input.leadName,
            status: "dialing",
            statusLabel: "Dialing...",
            startedAt: Date.now(),
            ended: false,
          });
          try {
            const camp = await sdk.createCampaign({
              name: `Call ${contact.name || contact.phone}`,
              callCategory: "service",
              contacts: [contact],
            });
            campaignIdRef.current = camp.id;
            await sdk.startCampaign(camp.id);
            return { message: `Dialing ${input.phoneNumber} via paired Mobile APK...`, mode: "live" };
          } catch (err) {
            setActiveCall(null);
            throw err;
          }
        }
      }

      // In live mode, never broadcast an un-paired call to all APKs
      if (!mockMode && (status !== "connected" || !mobileConnected)) {
        throw new Error(
          `Please connect your Mobile Dialer APK in this ${normalizedDashboard} dashboard first (click "Connect to Dialer").`
        );
      }

      setActiveCall({
        phoneNumber: input.phoneNumber,
        leadName: input.leadName,
        status: "dialing",
        statusLabel: mockMode ? "Calling (Mock)..." : "Dialing...",
        startedAt: Date.now(),
        ended: false,
      });

      // Fallback / backend proxy (with explicit paired session targeting) or mock mode
      try {
        const res: any = await callerApi.initiateDialerCall({
          phoneNumber: input.phoneNumber,
          leadId: input.leadId,
          leadName: input.leadName,
          externalRef: input.externalRef || input.leadId,
          agentPhone: pairedPhoneRef.current || undefined,
          webAccessToken: webAccessTokenRef.current || undefined,
          pairingCode: pairingCode || undefined,
          dashboardType: normalizedDashboard,
        });
        if (mockMode) {
          clearCallTimerRef.current = setTimeout(() => {
            setActiveCall(null);
          }, 5000);
        }
        return {
          message: res?.message || `Call initiated to ${input.phoneNumber}`,
          mode: res?.mode === "live" ? "live" : "mock",
        };
      } catch (err) {
        setActiveCall(null);
        throw err;
      }
    },
    [mockMode, status, webConnected, mobileConnected, pairingCode, normalizedDashboard]
  );

  const startCampaign = useCallback(
    async (leads: DialerLeadPayload[]) => {
      if (!leads.length) return;
      if (!mockMode && (status !== "connected" || !mobileConnected || !dialerRef.current)) {
        throw new Error(
          `Please connect your Mobile Dialer APK in this ${normalizedDashboard} dashboard first.`
        );
      }
      savedLeadsRef.current = leads;
      setCampaignState({
        active: true,
        stopped: false,
        total: leads.length,
        completed: 0,
        currentLead: leads[0],
        statusText: mockMode ? "Mock bulk calling started" : "Starting bulk calling...",
      });

      if (
        !mockMode &&
        dialerRef.current &&
        typeof dialerRef.current.createCampaign === "function" &&
        typeof dialerRef.current.startCampaign === "function"
      ) {
        const sdk = dialerRef.current;
        const camp = await sdk.createCampaign({
          name: "Vidyaloans Bulk Call",
          callCategory: "service",
          contacts: leads,
        });
        campaignIdRef.current = camp.id;
        await sdk.startCampaign(camp.id);
      } else if (mockMode) {
        // Trigger first lead via backend mock endpoint so it logs in DialerLogsPanel
        await callerApi.initiateDialerCall({
          phoneNumber: leads[0].phone,
          leadName: leads[0].name,
          externalRef: leads[0].externalRef,
        });
      }
    },
    [mockMode, status, mobileConnected, normalizedDashboard]
  );

  const stopCampaign = useCallback(async () => {
    if (
      !mockMode &&
      dialerRef.current &&
      typeof dialerRef.current.stopCampaign === "function" &&
      campaignIdRef.current
    ) {
      try {
        await dialerRef.current.stopCampaign(campaignIdRef.current);
      } catch {
        // ignore
      }
    }
    setCampaignState((prev) => ({
      ...prev,
      active: false,
      stopped: true,
      statusText: "Stopped (Hard Hangup)",
    }));
  }, [mockMode]);

  const resumeCampaign = useCallback(async () => {
    if (
      !mockMode &&
      dialerRef.current &&
      typeof dialerRef.current.resumeCampaign === "function" &&
      campaignIdRef.current
    ) {
      try {
        await dialerRef.current.resumeCampaign(campaignIdRef.current, {
          retryInterrupted: false,
        });
      } catch {
        // ignore
      }
    } else if (savedLeadsRef.current.length > 0) {
      await startCampaign(savedLeadsRef.current);
      return;
    }
    setCampaignState((prev) => ({
      ...prev,
      active: true,
      stopped: false,
      statusText: "Resumed calling...",
    }));
  }, [mockMode, startCampaign]);

  return (
    <DialerContext.Provider
      value={{
        status,
        pairingCode,
        expiresAt,
        secondsRemaining,
        partnerSite,
        pairedPhone,
        dashboardType: normalizedDashboard,
        mockMode,
        webConnected,
        mobileConnected,
        pairingLoading,
        error,
        campaignState,
        activeCall,
        clearActiveCall,
        connect,
        disconnect,
        simulateMockPair,
        callSingle,
        startCampaign,
        stopCampaign,
        resumeCampaign,
      }}
    >
      {children}
      {activeCall && (
        <div className="fixed bottom-5 right-5 z-[130] flex items-center gap-3 px-4 py-3 rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-700 min-w-[270px] max-w-sm">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${activeCall.ended
              ? "bg-slate-700 text-slate-300"
              : activeCall.statusLabel === "Speaking"
                ? "bg-emerald-500 text-white animate-pulse"
                : "bg-indigo-500 text-white animate-pulse"
              }`}
          >
            <span className="material-symbols-outlined text-[18px]">
              {activeCall.ended
                ? "call_end"
                : activeCall.statusLabel === "Speaking"
                  ? "record_voice_over"
                  : "phone_in_talk"}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider ${activeCall.ended
                  ? "text-slate-300"
                  : activeCall.statusLabel === "Speaking"
                    ? "text-emerald-400"
                    : "text-indigo-300"
                  }`}
              >
                {activeCall.statusLabel}
              </span>
              {!activeCall.ended && (
                <span className="text-[11px] font-mono text-slate-300">
                  {Math.floor(callElapsedSec / 60)}:
                  {String(callElapsedSec % 60).padStart(2, "0")}
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-white truncate">
              {activeCall.leadName ? `${activeCall.leadName} • ` : ""}
              <span className="font-mono">{activeCall.phoneNumber}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={clearActiveCall}
            className="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            title="Dismiss"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}
    </DialerContext.Provider>
  );
}

export function useDialer(): DialerContextValue {
  const ctx = useContext(DialerContext);
  if (!ctx) {
    // Safe fallback if a component is rendered outside DialerProvider
    return {
      status: "disconnected",
      pairingCode: null,
      expiresAt: null,
      secondsRemaining: 0,
      partnerSite: null,
      pairedPhone: null,
      dashboardType: "Dashboard",
      mockMode: true,
      webConnected: false,
      mobileConnected: false,
      pairingLoading: false,
      error: null,
      campaignState: DEFAULT_CAMPAIGN,
      activeCall: null,
      clearActiveCall: () => { },
      connect: async () => { },
      disconnect: () => { },
      simulateMockPair: () => { },
      callSingle: async (input) => {
        const res: any = await callerApi.initiateDialerCall({
          phoneNumber: input.phoneNumber,
          leadId: input.leadId,
          leadName: input.leadName,
          externalRef: input.externalRef || input.leadId,
        });
        return {
          message: res?.message || `Call initiated to ${input.phoneNumber}`,
          mode: res?.mode === "live" ? "live" : "mock",
        };
      },
      startCampaign: async () => { },
      stopCampaign: async () => { },
      resumeCampaign: async () => { },
    };
  }
  return ctx;
}
