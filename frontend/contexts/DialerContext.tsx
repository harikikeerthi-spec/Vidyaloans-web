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

interface DialerContextValue {
  status: DialerConnectionStatus;
  pairingCode: string | null;
  expiresAt: string | null;
  secondsRemaining: number;
  partnerSite: string | null;
  mockMode: boolean;
  webConnected: boolean;
  mobileConnected: boolean;
  pairingLoading: boolean;
  error: string | null;
  campaignState: DialerCampaignState;
  connect: (dashboardType?: string) => Promise<void>;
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
  stopCampaign: () => void;
  resumeCampaign: () => void;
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

const SESSION_KEY = "vidyaloans_universal_dialer_session";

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
  const [status, setStatus] = useState<DialerConnectionStatus>("disconnected");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [partnerSite, setPartnerSite] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState(true);
  const [webConnected, setWebConnected] = useState(false);
  const [mobileConnected, setMobileConnected] = useState(false);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [campaignState, setCampaignState] = useState<DialerCampaignState>(DEFAULT_CAMPAIGN);

  const dialerRef = useRef<any>(null);
  const savedLeadsRef = useRef<DialerLeadPayload[]>([]);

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

  const disconnect = useCallback(() => {
    cleanupSdk();
    setStatus("disconnected");
    setPairingCode(null);
    setExpiresAt(null);
    setSecondsRemaining(0);
    setWebConnected(false);
    setMobileConnected(false);
    setCampaignState(DEFAULT_CAMPAIGN);
    setError(null);
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }, [cleanupSdk]);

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
    async (dialerApiUrl: string, webAccessToken: string) => {
      cleanupSdk();
      try {
        // Expose already-installed socket.io-client for Universal Dialer JS SDK
        if (typeof window !== "undefined" && !(window as any).io) {
          (window as any).io = io;
        }
        await loadScriptOnce(`${dialerApiUrl.replace(/\/+$/, "")}/sdk/universal-dialer.js`);

        const UniversalDialerCtor = (window as any).UniversalDialer;
        if (!UniversalDialerCtor) {
          throw new Error("UniversalDialer SDK did not initialize on window.");
        }

        const instance = new UniversalDialerCtor({
          serverUrl: dialerApiUrl,
          token: webAccessToken,
          webAccessToken,
        });

        dialerRef.current = instance;

        const on = (event: string, handler: (...args: any[]) => void) => {
          if (typeof instance.on === "function") instance.on(event, handler);
        };

        on("connect", () => setWebConnected(true));
        on("web:connected", () => setWebConnected(true));
        on("disconnect", () => {
          setWebConnected(false);
          setCampaignState((prev) =>
            prev.active ? { ...prev, active: false, stopped: true, statusText: "Paused (Web disconnected)" } : prev
          );
        });
        on("mobile:connected", () => {
          setMobileConnected(true);
          setStatus("connected");
        });
        on("paired", () => {
          setWebConnected(true);
          setMobileConnected(true);
          setStatus("connected");
        });
        on("mobile:disconnected", () => {
          setMobileConnected(false);
          setCampaignState((prev) =>
            prev.active ? { ...prev, active: false, stopped: true, statusText: "Stopped (Mobile disconnected)" } : prev
          );
        });
        on("campaign:progress", (data: any) => {
          setCampaignState((prev) => ({
            ...prev,
            active: true,
            stopped: false,
            completed: Number(data?.completed ?? prev.completed),
            total: Number(data?.total ?? prev.total),
            currentLead: data?.currentLead || prev.currentLead,
            statusText: data?.statusText || "Calling...",
          }));
        });
        on("campaign:stopped", (data: any) => {
          setCampaignState((prev) => ({
            ...prev,
            active: false,
            stopped: true,
            statusText: data?.reason || "Campaign stopped",
          }));
        });
        on("campaign:completed", () => {
          setCampaignState((prev) => ({
            ...prev,
            active: false,
            stopped: false,
            statusText: "Campaign completed",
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
    [cleanupSdk]
  );

  // Restore active session on mount if not expired
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved?.status === "connected" && saved?.mockMode) {
        setMockMode(true);
        setPartnerSite(saved.partnerSite || null);
        setStatus("connected");
        setWebConnected(true);
        setMobileConnected(true);
      } else if (saved?.dialerApiUrl && saved?.webAccessToken) {
        setMockMode(false);
        setPartnerSite(saved.partnerSite || null);
        setPairingCode(saved.code || null);
        setExpiresAt(saved.expiresAt || null);
        setStatus(saved.status || "awaiting_pair");
        mountLiveSdk(saved.dialerApiUrl, saved.webAccessToken);
      }
    } catch {
      // ignore invalid session storage
    }
    return () => {
      cleanupSdk();
    };
  }, [cleanupSdk, mountLiveSdk]);

  const connect = useCallback(
    async (overrideDashboard?: string) => {
      setPairingLoading(true);
      setError(null);
      try {
        const res: any = await callerApi.pairDialer({
          dashboardType: overrideDashboard || dashboardType,
        });
        const code = String(res?.code || "");
        const exp = res?.expiresAt || new Date(Date.now() + 5 * 60 * 1000).toISOString();
        const isMock = Boolean(res?.mockMode);

        setPairingCode(code);
        setExpiresAt(exp);
        setPartnerSite(res?.partnerSite || `vidyaloans.in — ${overrideDashboard || dashboardType}`);
        setMockMode(isMock);
        setStatus("awaiting_pair");
        setWebConnected(true);
        setMobileConnected(false);

        try {
          sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
              code,
              expiresAt: exp,
              partnerSite: res?.partnerSite,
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
          await mountLiveSdk(res.dialerApiUrl, res.webAccessToken);
        }
      } catch (err: any) {
        setError(err?.message || "Failed to generate pairing code.");
      } finally {
        setPairingLoading(false);
      }
    },
    [dashboardType, mountLiveSdk]
  );

  const simulateMockPair = useCallback(() => {
    setStatus("connected");
    setWebConnected(true);
    setMobileConnected(true);
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ mockMode: true, status: "connected", partnerSite })
      );
    } catch {
      // ignore
    }
  }, [partnerSite]);

  const callSingle = useCallback(
    async (input: {
      phoneNumber: string;
      leadId?: string;
      leadName?: string;
      externalRef?: string;
      consentSource?: string;
    }): Promise<{ message: string; mode: "live" | "mock" }> => {
      // If live Universal Dialer SDK is paired & both Web + Mobile are green, dial directly via SDK
      if (!mockMode && status === "connected" && webConnected && mobileConnected && dialerRef.current) {
        const sdk = dialerRef.current;
        const contact = {
          phone: input.phoneNumber,
          phoneNumber: input.phoneNumber,
          name: input.leadName || "Lead",
          externalRef: input.externalRef || input.leadId,
          consentSource: input.consentSource || "vidyaloans_dashboard",
        };
        if (typeof sdk.call === "function") {
          await sdk.call(contact);
          return { message: `Dialing ${input.phoneNumber} via paired Mobile APK...`, mode: "live" };
        }
        if (typeof sdk.startCampaign === "function") {
          await sdk.startCampaign([contact]);
          return { message: `Dialing ${input.phoneNumber} via paired Mobile APK...`, mode: "live" };
        }
      }

      // Fallback / backend proxy (or mock mode)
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
    [mockMode, status, webConnected, mobileConnected]
  );

  const startCampaign = useCallback(
    async (leads: DialerLeadPayload[]) => {
      if (!leads.length) return;
      savedLeadsRef.current = leads;
      setCampaignState({
        active: true,
        stopped: false,
        total: leads.length,
        completed: 0,
        currentLead: leads[0],
        statusText: mockMode ? "Mock bulk calling started" : "Starting bulk calling...",
      });

      if (!mockMode && dialerRef.current && typeof dialerRef.current.startCampaign === "function") {
        await dialerRef.current.startCampaign(leads);
      } else if (mockMode) {
        // Trigger first lead via backend mock endpoint so it logs in DialerLogsPanel
        await callerApi.initiateDialerCall({
          phoneNumber: leads[0].phone,
          leadName: leads[0].name,
          externalRef: leads[0].externalRef,
        });
      }
    },
    [mockMode]
  );

  const stopCampaign = useCallback(() => {
    if (!mockMode && dialerRef.current && typeof dialerRef.current.stopCampaign === "function") {
      try {
        dialerRef.current.stopCampaign();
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

  const resumeCampaign = useCallback(() => {
    if (!mockMode && dialerRef.current && typeof dialerRef.current.resumeCampaign === "function") {
      try {
        dialerRef.current.resumeCampaign();
      } catch {
        // ignore
      }
    } else if (savedLeadsRef.current.length > 0) {
      startCampaign(savedLeadsRef.current);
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
        mockMode,
        webConnected,
        mobileConnected,
        pairingLoading,
        error,
        campaignState,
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
      mockMode: true,
      webConnected: false,
      mobileConnected: false,
      pairingLoading: false,
      error: null,
      campaignState: DEFAULT_CAMPAIGN,
      connect: async () => {},
      disconnect: () => {},
      simulateMockPair: () => {},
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
      startCampaign: async () => {},
      stopCampaign: () => {},
      resumeCampaign: () => {},
    };
  }
  return ctx;
}
