// GA4 and GTM Analytics Helpers

declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
  }
}

/**
 * Pushes custom events and parameters directly to Google Tag Manager dataLayer.
 */
export function pushToDataLayer(data: Record<string, any>) {
  if (typeof window !== "undefined") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(data);
  }
}

/**
 * Pushes user_id to dataLayer and GA4 when a user successfully logs in.
 */
export function trackUserLogin(userId: string | number, role?: string) {
  if (typeof window === "undefined" || !userId) return;

  const idStr = String(userId);

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "login",
    user_id: idStr,
    user_role: role || undefined,
  });

  console.log('User-ID successfully pushed to dataLayer:', idStr);

  if (typeof window.gtag === "function") {
    window.gtag("set", "user_properties", {
      user_id: idStr,
    });
  }
}

/**
 * Sets user_id in dataLayer when an existing session is restored on page refresh or load.
 */
export function syncUserSessionToDataLayer(userId: string | number | undefined | null) {
  if (typeof window === "undefined" || !userId) return;

  const idStr = String(userId);

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    user_id: idStr,
  });

  if (typeof window.gtag === "function") {
    window.gtag("set", "user_properties", {
      user_id: idStr,
    });
  }
}

/**
 * Clears user_id and fires a logout event when the user logs out.
 */
export function trackUserLogout() {
  if (typeof window === "undefined") return;

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "logout",
    user_id: null,
  });

  if (typeof window.gtag === "function") {
    window.gtag("set", "user_properties", {
      user_id: null,
    });
  }
}

/**
 * Checks whether the visitor has granted analytical or marketing cookie consent.
 */
function hasUserDataConsent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem("cookie-preferences");
    if (!raw) return false;
    const prefs = JSON.parse(raw);
    return Boolean(prefs?.marketing || prefs?.analytical);
  } catch {
    return false;
  }
}

/**
 * Normalizes a phone number into E.164 format (defaults to +91 for 10-digit Indian numbers).
 */
function normalizePhoneE164(rawPhone?: string | null): string | undefined {
  if (!rawPhone) return undefined;
  const trimmed = String(rawPhone).trim();
  if (!trimmed) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return undefined;
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return undefined;
}

/**
 * Builds a GA4 / GTM-compatible User-Provided Data (UPD) object from lead/form fields.
 */
export function buildUserProvidedData(details?: Record<string, any>): Record<string, any> | undefined {
  if (!details) return undefined;
  const emailRaw = details.email || details.userEmail;
  const email = typeof emailRaw === "string" && emailRaw.includes("@") ? emailRaw.trim().toLowerCase() : undefined;
  const phone_number = normalizePhoneE164(details.phone_number || details.phone || details.mobile || details.phoneNumber);

  const fullName = typeof details.name === "string" ? details.name.trim() : "";
  const firstName = (details.firstName || details.first_name || (fullName ? fullName.split(/\s+/)[0] : ""))?.trim();
  const lastName = (details.lastName || details.last_name || (fullName && fullName.includes(" ") ? fullName.split(/\s+/).slice(1).join(" ") : ""))?.trim();
  const address: Record<string, string> = {};
  if (firstName) address.first_name = firstName;
  if (lastName) address.last_name = lastName;
  if (details.city) address.city = String(details.city).trim();
  if (details.country) address.country = String(details.country).trim();
  if (details.pincode || details.postalCode) address.postal_code = String(details.pincode || details.postalCode).trim();

  if (!email && !phone_number) return undefined;

  return {
    ...(email ? { email } : {}),
    ...(phone_number ? { phone_number } : {}),
    ...(Object.keys(address).length > 0 ? { address } : {}),
  };
}

/**
 * Fires Google Ads conversion and GA4 lead event ONLY after verified successful 2xx API response.
 * Attaches GA4 User-Provided Data (UPD) when the user has granted consent.
 */
export function trackLeadConversion(formName: string, details?: Record<string, any>) {
  if (typeof window === "undefined") return;

  const consented = hasUserDataConsent();
  const userData = consented ? buildUserProvidedData(details) : undefined;

  if (consented && userData && typeof window.gtag === "function") {
    window.gtag("set", "user_data", userData);
  }

  // Fire via dataLayer for GTM (avoids duplicate generate_lead hits from both dataLayer + gtag)
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "generate_lead",
    event_category: "Leads",
    event_label: formName,
    form_name: formName,
    conversion_type: "lead_submission",
    ...(userData ? { user_data: userData } : {}),
    ...details,
  });

  // Only fire Google Ads conversion directly when an explicit conversion_id is supplied
  if (typeof window.gtag === "function" && details?.conversion_id) {
    window.gtag("event", "conversion", {
      send_to: details.conversion_id,
      event_category: "Leads",
      event_label: formName,
    });
  }

  console.log(`[Analytics] Verified lead conversion fired for "${formName}".`);
}
