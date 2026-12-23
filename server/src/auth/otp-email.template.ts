export interface RenderOtpEmailTemplateOptions {
  userName?: string;
  otpCode: string;
  email?: string;
  portal?: string;
  brandName?: string;
  expiryMinutes?: number | string;
  websiteUrl?: string;
  customMessage?: string;
  directLoginUrl?: string;
}

export const OTP_EMAIL_SUBJECT = 'OTP Verification - VidyaLoans';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders the plain-text fallback for the VidyaLoans OTP email.
 * Opens with the exact OTP sentence so Gmail and other clients can detect the code.
 */
export function renderOtpEmailText(
  options: RenderOtpEmailTemplateOptions,
): string {
  const cleanOtp = String(options.otpCode || '').trim();
  const expiryMinutes = options.expiryMinutes ?? 10;
  const brandName = options.brandName || 'VidyaLoans';

  return [
    `${cleanOtp} is the One-Time Password (OTP) for ${brandName} email verification. The OTP is valid for ${expiryMinutes} minutes.`,
    '',
    'Never share your OTP or passwords with anyone, even if the person claims to be a VidyaLoans representative.',
    '',
    'This is a system-generated email. Please do not reply. | vidyaloans.in',
  ].join('\n');
}

/**
 * Renders a light-mode-only, table-based HTML email template with inline CSS
 * using VidyaLoans primary (#6605c7) and secondary (#4f46e5 / #8b5cf6 / #1e1b4b)
 * brand colors for full Gmail and Outlook compatibility.
 */
export function renderOtpEmailTemplate(
  options: RenderOtpEmailTemplateOptions,
): string {
  const {
    userName,
    otpCode,
    brandName = 'VidyaLoans',
    expiryMinutes = 10,
    customMessage,
  } = options;

  const cleanOtp = escapeHtml(String(otpCode || '').trim());
  const safeBrand = escapeHtml(brandName);
  const safeExpiry = escapeHtml(String(expiryMinutes));
  const safeUser =
    userName && userName.trim() ? escapeHtml(userName.trim()) : '';

  const openingLine = `${cleanOtp} is the One-Time Password (OTP) for ${safeBrand} email verification. The OTP is valid for ${safeExpiry} minutes.`;

  const extraContextHtml = customMessage
    ? `<tr>
        <td style="padding: 0 32px 16px 32px; font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 22px; color: #475569;">
          ${customMessage}
        </td>
      </tr>`
    : '';

  const greetingHtml = safeUser
    ? `<tr>
        <td style="padding: 28px 32px 8px 32px; font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 22px; color: #0f172a; font-weight: 600;">
          Dear ${safeUser},
        </td>
      </tr>`
    : `<tr><td style="height: 24px; line-height: 24px; font-size: 1px;">&nbsp;</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light">
  <title>${OTP_EMAIL_SUBJECT}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: Arial, Helvetica, sans-serif; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; margin: 0; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; width: 100%; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <!-- Branded Gradient Header -->
          <tr>
            <td align="left" bgcolor="#6605c7" style="background-color: #6605c7; background: linear-gradient(135deg, #1e1b4b 0%, #4c1d95 50%, #6605c7 100%); padding: 24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="font-family: Arial, Helvetica, sans-serif;">
                    <span style="display: inline-block; font-size: 22px; font-weight: 800; letter-spacing: 0.4px; color: #ffffff;">${safeBrand}</span>
                    <span style="display: block; font-size: 12px; font-weight: 400; color: #e9d5ff; margin-top: 4px; letter-spacing: 0.3px;">Education Loan &amp; Verification Services</span>
                  </td>
                  <td align="right" valign="middle" style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; font-weight: 700; color: #ffffff; letter-spacing: 0.8px; text-transform: uppercase;">
                    OTP Verification
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${greetingHtml}

          <!-- Plain-text Opening Line for Gmail OTP Auto-Detection -->
          <tr>
            <td style="padding: 8px 32px 20px 32px; font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 24px; color: #1e293b;">
              ${openingLine}
            </td>
          </tr>

          ${extraContextHtml}

          <!-- Highlighted OTP Box -->
          <tr>
            <td align="center" style="padding: 4px 32px 24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 10px;">
                <tr>
                  <td align="center" style="padding: 20px 16px;">
                    <div style="font-family: Arial, Helvetica, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #4f46e5; margin-bottom: 8px;">
                      One-Time Password
                    </div>
                    <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #6605c7; line-height: 40px;">
                      ${cleanOtp}
                    </div>
                    <div style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #64748b; margin-top: 8px;">
                      Valid for ${safeExpiry} minutes
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Security Disclaimer -->
          <tr>
            <td style="padding: 0 32px 28px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #faf5ff; border-left: 4px solid #6605c7; border-radius: 4px;">
                <tr>
                  <td style="padding: 12px 16px; font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 20px; color: #334155;">
                    <strong style="color: #4c1d95;">Security Notice:</strong> Never share your OTP or passwords with anyone, even if the person claims to be a ${safeBrand} representative.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 32px; font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 18px; color: #64748b;">
              This is a system-generated email. Please do not reply. | <a href="https://vidyaloans.in" style="color: #6605c7; text-decoration: none; font-weight: 600;">vidyaloans.in</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
