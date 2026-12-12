export interface RegistrationStatusFields {
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  isRegistered: boolean;
  registrationSource: string;
  registrationStatus: 'registered' | 'pending_mobile_otp' | 'not_registered';
}

const NON_REGISTERED_SOURCES = new Set([
  'bulk_import',
  'marketing_upload',
  'marketing_lead',
  'inquiry',
  'callback',
  'fasttrack',
  'manual_entry',
  'caller_lead',
]);

/**
 * Dynamically computes a user/student's registration status.
 * - Marked `registered` as soon as the user verifies Email OTP (from user dashboard,
 *   registration page, admin, staff, or agent portal) OR completes mobile OTP verification.
 * - Users/leads from bulk uploads, marketing lists, inquiries, or callbacks without OTP
 *   verification are marked `not_registered`.
 */
export function resolveRegistrationStatus(user: any): RegistrationStatusFields {
  if (!user) {
    return {
      emailVerified: false,
      emailVerifiedAt: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      isRegistered: false,
      registrationSource: 'unknown',
      registrationStatus: 'not_registered',
    };
  }

  const emailVerified = Boolean(user.emailVerified);
  const phoneVerified = Boolean(user.phoneVerified);
  const source = String(user.registrationSource || '').trim().toLowerCase();
  const isNonRegisteredSource = source ? NON_REGISTERED_SOURCES.has(source) : false;

  const hasAuthenticatedViaLogin = Boolean(user.last_login_at || user.refreshToken);
  const explicitlyRegistered = user.isRegistered === true;
  const verifiedViaOtp = emailVerified || (emailVerified && phoneVerified);
  const isRegistered =
    verifiedViaOtp ||
    (!isNonRegisteredSource && (explicitlyRegistered || hasAuthenticatedViaLogin));

  const registrationStatus: 'registered' | 'pending_mobile_otp' | 'not_registered' =
    isRegistered ? 'registered' : 'not_registered';

  return {
    emailVerified: emailVerified || (!isNonRegisteredSource && hasAuthenticatedViaLogin),
    emailVerifiedAt: user.emailVerifiedAt ? String(user.emailVerifiedAt) : null,
    phoneVerified,
    phoneVerifiedAt: user.phoneVerifiedAt ? String(user.phoneVerifiedAt) : null,
    isRegistered,
    registrationSource: source || (hasAuthenticatedViaLogin ? 'otp_login' : 'unknown'),
    registrationStatus,
  };
}

/**
 * Builds a case-insensitive lookup map of email -> registration status from User rows.
 */
export function buildEmailRegistrationMap(users: any[]): Map<string, RegistrationStatusFields> {
  const map = new Map<string, RegistrationStatusFields>();
  for (const user of users || []) {
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) continue;
    map.set(email, resolveRegistrationStatus(user));
  }
  return map;
}
