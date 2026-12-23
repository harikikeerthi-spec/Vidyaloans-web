import { Injectable, UnauthorizedException, BadRequestException, Logger, Optional } from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { UsersService } from '../users/users.service';
import { PrismaService } from '../prisma/prisma.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { EmailService } from './email.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PhoneNumberUtil } from 'google-libphonenumber';
import { SiteSettingsService } from '../site-settings/site-settings.service';
import { AuditLogService } from './audit-log.service';
import { AwsSnsService } from '../chat/aws-sns.service';

const phoneUtil = PhoneNumberUtil.getInstance();

interface OtpEntry {
  otp: string;
  expiresAt: number;
  attempts: number;
  lockedUntil?: number;
}

interface EmailChangeEntry {
  userId: string;
  currentEmail: string;
  newEmail: string;
  currentEmailOtp: string;
  newEmailOtp: string;
  expiresAt: number;
  attempts: number;
  lockedUntil?: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private phoneOtps = new Map<string, OtpEntry>();
  private emailChangeRequests = new Map<string, EmailChangeEntry>();
  private sendRateLimits = new Map<string, { lastSentAt: number; count: number; windowStart: number }>();
  private phoneSendRateLimits = new Map<string, { lastSentAt: number; count: number; windowStart: number }>();

  private hashOtp(otp: string): string {
    const salt = randomBytes(16).toString('hex');
    const hash = createHash('sha256').update(`${salt}:${otp}`).digest('hex');
    return `${salt}:${hash}`;
  }

  private verifyOtpHash(inputOtp: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    const actualHex = createHash('sha256').update(`${salt}:${inputOtp}`).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = Buffer.from(actualHex, 'hex');
    if (expectedBuf.length !== actualBuf.length) return false;
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  private getStagingFixedOtp(): string | null {
    if (process.env.APP_ENV !== 'staging' || process.env.ENABLE_STAGING_FIXED_OTP !== 'true') {
      return null;
    }
    const code = (process.env.STAGING_FIXED_OTP || '').trim();
    return /^\d{6}$/.test(code) ? code : null;
  }

  private isStagingRateLimitRelaxed(): boolean {
    return process.env.APP_ENV === 'staging' && process.env.STAGING_RELAX_RATE_LIMITS === 'true';
  }

  private async checkSendRateLimit(email: string, purpose = 'auth'): Promise<{ allowed: boolean; message?: string }> {
    if (this.isStagingRateLimitRelaxed()) {
      return { allowed: true };
    }
    const cleanEmail = email.toLowerCase().trim();
    const now = Date.now();

    const latestRecord = await this.prisma.emailOtp.findFirst({
      where: { email: cleanEmail, purpose, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (latestRecord?.lockedUntil && now < latestRecord.lockedUntil.getTime()) {
      const remainingMins = Math.ceil((latestRecord.lockedUntil.getTime() - now) / 60000);
      return {
        allowed: false,
        message: `Account is temporarily locked due to too many failed OTP attempts. Please try again in ${remainingMins} minute(s).`
      };
    }

    const rateKey = `${purpose}:${cleanEmail}`;
    const rate = this.sendRateLimits.get(rateKey);
    if (rate) {
      if (now - rate.lastSentAt < 30000) {
        const waitSecs = Math.ceil((30000 - (now - rate.lastSentAt)) / 1000);
        return {
          allowed: false,
          message: `Please wait ${waitSecs} second(s) before requesting another OTP.`
        };
      }
      if (now - rate.windowStart < 600000) {
        if (rate.count >= 5) {
          return {
            allowed: false,
            message: 'Too many OTP requests. Please wait 10 minutes before requesting again.'
          };
        }
        rate.count += 1;
        rate.lastSentAt = now;
      } else {
        this.sendRateLimits.set(rateKey, { windowStart: now, count: 1, lastSentAt: now });
      }
    } else {
      this.sendRateLimits.set(rateKey, { windowStart: now, count: 1, lastSentAt: now });
    }

    return { allowed: true };
  }

  private async createAndStoreEmailOtp(email: string, purpose = 'auth', expiryMinutes = 10): Promise<string> {
    const cleanEmail = email.toLowerCase().trim();
    const fixedOtp = this.getStagingFixedOtp();
    const otp = fixedOtp || randomInt(100000, 1000000).toString();
    if (fixedOtp) {
      this.logger.warn(`[STAGING FIXED OTP] Issuing fixed staging OTP for ${cleanEmail} (${purpose})`);
    }
    const otpHash = this.hashOtp(otp);
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

    await this.prisma.emailOtp.deleteMany({
      where: { email: cleanEmail, purpose, verifiedAt: null },
    });

    await this.prisma.emailOtp.create({
      data: {
        email: cleanEmail,
        otpHash,
        purpose,
        attempts: 0,
        expiresAt,
      },
    });

    return otp;
  }

  private async verifyAndConsumeOtp(email: string, inputOtp: string, purpose = 'auth'): Promise<void> {
    const cleanEmail = email.toLowerCase().trim();
    const fixedOtp = this.getStagingFixedOtp();
    const stored = await this.prisma.emailOtp.findFirst({
      where: { email: cleanEmail, purpose, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (fixedOtp && inputOtp.trim() === fixedOtp) {
      if (stored) {
        await this.prisma.emailOtp.update({
          where: { id: stored.id },
          data: { verifiedAt: new Date() },
        });
      }
      return;
    }

    if (!stored) {
      throw new BadRequestException('No active OTP found. Please request a new OTP.');
    }

    const now = Date.now();
    if (stored.lockedUntil && now < stored.lockedUntil.getTime()) {
      const remainingMins = Math.ceil((stored.lockedUntil.getTime() - now) / 60000);
      throw new UnauthorizedException(
        `Account is locked due to too many failed attempts. Please try again in ${remainingMins} minute(s).`
      );
    }

    if (now > stored.expiresAt.getTime()) {
      await this.prisma.emailOtp.delete({ where: { id: stored.id } });
      throw new BadRequestException('OTP has expired. Please request a new OTP.');
    }

    if (!this.verifyOtpHash(inputOtp.trim(), stored.otpHash)) {
      const nextAttempts = (stored.attempts || 0) + 1;
      if (nextAttempts >= 5) {
        await this.prisma.emailOtp.update({
          where: { id: stored.id },
          data: {
            attempts: nextAttempts,
            lockedUntil: new Date(now + 15 * 60 * 1000),
          },
        });
        throw new UnauthorizedException(
          'Too many incorrect OTP attempts (5/5). Account verification locked for 15 minutes.'
        );
      }
      await this.prisma.emailOtp.update({
        where: { id: stored.id },
        data: { attempts: nextAttempts },
      });
      const remaining = 5 - nextAttempts;
      throw new BadRequestException(
        `Invalid OTP. Please enter the correct code. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`
      );
    }

    await this.prisma.emailOtp.update({
      where: { id: stored.id },
      data: { verifiedAt: new Date() },
    });
  }

  private validatePhoneNumberStructurally(phoneNumber: string): { isValid: boolean; message?: string } {
    if (!phoneNumber || phoneNumber.trim() === '') {
      return { isValid: false, message: 'Please enter your phone number' };
    }
    const allowedCharsRegex = /^[0-9+\s\-()]+$/;
    if (!allowedCharsRegex.test(phoneNumber)) {
      return { isValid: false, message: 'Please enter a valid phone number (only digits, spaces, +, -, and parentheses are allowed)' };
    }
    try {
      const parsed = phoneUtil.parseAndKeepRawInput(phoneNumber, 'IN');
      const isValid = phoneUtil.isValidNumber(parsed);
      if (!isValid) {
        return { isValid: false, message: 'The phone number is structurally invalid for the parsed region/country code.' };
      }
      return { isValid: true };
    } catch (error: any) {
      return { isValid: false, message: `Invalid phone number format: ${error.message || 'Parsing failed'}` };
    }
  }
  private signupData = new Map<string, {
    firstName?: string;
    lastName?: string;
    phoneNumber?: string;
    dateOfBirth?: string;
  }>();

  private isTempEmailDomain(domain: string): boolean {
    const tempEmailDomains = [
      'mailinator.com',
      '10minutemail.com',
      'tempmail.com',
      'temp-mail.org',
      'guerrillamail.com',
      'sharklasers.com',
      'yopmail.com',
      'dispostable.com',
      'getairmail.com',
      'throwawaymail.com',
      'tempmailaddress.com',
      'maildrop.cc',
      'mintemail.com',
      'generator.email',
      'fakeinbox.com',
      'burnermail.io',
      'trashmail.com',
      'receivesms.cc',
      'tempmail.dev',
      'emailfake.com',
      'disposable.com',
      'afterdo.com',
      'binkmail.com',
      'safetymail.info',
      'guerrillamailblock.com',
      'guerrillamail.net',
      'guerrillamail.org',
      'guerrillamail.biz',
      'grr.la',
      'pokemail.net',
      'acoxs.com'
    ];

    const domainLower = domain.toLowerCase();
    return tempEmailDomains.some(d => domainLower === d || domainLower.endsWith('.' + d)) ||
      domainLower.includes('tempmail') ||
      domainLower.includes('temp-mail') ||
      domainLower.includes('disposable') ||
      domainLower.includes('throwaway') ||
      domainLower.includes('10minutemail') ||
      domainLower.includes('fakeinbox') ||
      domainLower.includes('yopmail');
  }

  constructor(
    private prisma: PrismaService,
    private usersService: UsersService,
    private emailService: EmailService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private eventEmitter: EventEmitter2,
    private firebaseAuthService: FirebaseAuthService,
    private siteSettingsService: SiteSettingsService,
    private auditLogService: AuditLogService,
    @Optional() private awsSnsService?: AwsSnsService,
  ) { }

  public async checkDisposableEmail(email: string) {
    return this.siteSettingsService.checkDisposableEmail(email);
  }

  /**
   * Generate both access and refresh tokens for a user
   */
  public async generateTokens(user: any, originalLoginAt?: number) {
    const isBank = user.role === 'bank' || user.role === 'partner_bank';
    const bankInfo = isBank
      ? await this.usersService.resolveBankInfo(user.bank)
      : { bankId: null, bankName: null, bankLogo: null };

    const loginAt = originalLoginAt || Date.now();

    const payload: Record<string, any> = {
      email: user.email,
      sub: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      phoneNumber: user.phoneNumber,
      role: user.role,
      loginAt,
    };

    // Embed bank identity in JWT so the socket gateway and controllers can auto-resolve
    if (isBank && bankInfo.bankId) {
      payload.bankId = bankInfo.bankId;
      payload.bankName = bankInfo.bankName;
      payload.bankLogo = bankInfo.bankLogo;
      payload.bank = bankInfo.bankId;
    }

    if (user.role === 'staff' || user.role === 'staff_admin') {
      payload.mailboxEmail = user.mailboxEmail || null;
      payload.mailboxPrefix = user.mailboxPrefix || null;
      payload.canAccessSupport = user.canAccessSupport !== false;
      payload.staffId = user.staffId || null;
    }

    const isStaff =
      user.role === 'staff' ||
      user.role === 'staff_admin' ||
      user.role === 'it' ||
      user.role === 'it_admin' ||
      user.role === 'admin' ||
      user.role === 'super_admin';
    const standardAccessExpStr = this.configService.get<string>('JWT_ACCESS_TOKEN_EXPIRATION') || '24h';
    const standardRefreshExpStr = this.configService.get<string>('JWT_REFRESH_TOKEN_EXPIRATION') || '7d';

    let accessExpiresIn: string | number = standardAccessExpStr;
    let refreshExpiresIn: string | number = standardRefreshExpStr;

    if (originalLoginAt) {
      const maxAgeMs = 7 * 24 * 60 * 60 * 1000; // 7 days session lifetime
      const elapsedMs = Date.now() - originalLoginAt;
      const remainingMs = maxAgeMs - elapsedMs;

      if (remainingMs <= 0) {
        throw new UnauthorizedException('Session has expired. Please login again.');
      }

      const remainingSec = Math.floor(remainingMs / 1000);

      // Parse standard access expiration to seconds: 24h for operational/staff/IT/admin, 1h for students
      let standardAccessSec = isStaff ? 86400 : 3600;
      if (standardAccessExpStr.endsWith('m')) {
        standardAccessSec = parseInt(standardAccessExpStr) * 60;
      } else if (standardAccessExpStr.endsWith('h')) {
        standardAccessSec = parseInt(standardAccessExpStr) * 3600;
      } else if (standardAccessExpStr.endsWith('s')) {
        standardAccessSec = parseInt(standardAccessExpStr);
      }

      accessExpiresIn = Math.min(standardAccessSec, remainingSec);
      refreshExpiresIn = remainingSec;
    }

    // Generate access token (short-lived)
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: accessExpiresIn as any,
    });

    // Generate refresh token (long-lived)
    const refreshToken = this.jwtService.sign(payload, {
      expiresIn: refreshExpiresIn as any,
    });

    // Store refresh token in database for revocation tracking
    try {
      await this.usersService.updateRefreshToken(user.email, refreshToken);
    } catch (err: any) {
      console.warn('[AuthService.generateTokens] Failed to store refresh token:', err?.message);
    }

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
    };
  }

  async sendOtp(
    email: string,
    isSignup: boolean = false,
    signupInfo?: {
      firstName?: string;
      lastName?: string;
      phoneNumber?: string;
      dateOfBirth?: string;
    }
  ) {
    // Validate required fields for signup (only if provided)
    if (isSignup && signupInfo) {
      // Validate firstName if provided
      if (signupInfo.firstName !== undefined) {
        if (signupInfo.firstName.trim() === '') {
          return { success: false, message: 'Please enter your first name' };
        }

        if (signupInfo.firstName.length > 30) {
          return { success: false, message: 'First name must not exceed 30 characters' };
        }
      }

      // Validate lastName if provided
      if (signupInfo.lastName !== undefined) {
        if (signupInfo.lastName.trim() === '') {
          return { success: false, message: 'Please enter your last name' };
        }

        if (signupInfo.lastName.length > 30) {
          return { success: false, message: 'Last name must not exceed 30 characters' };
        }
      }

      // Validate phoneNumber if provided
      if (signupInfo.phoneNumber !== undefined) {
        const phoneValidation = this.validatePhoneNumberStructurally(signupInfo.phoneNumber);
        if (!phoneValidation.isValid) {
          return { success: false, message: phoneValidation.message };
        }
      }

      // Validate dateOfBirth if provided
      if (signupInfo.dateOfBirth !== undefined) {
        if (signupInfo.dateOfBirth.trim() === '') {
          return { success: false, message: 'Please enter your date of birth' };
        }

        // Validate date of birth format (DD-MM-YYYY)
        const dobPattern = /^(0[1-9]|[12][0-9]|3[01])-(0[1-9]|1[0-2])-\d{4}$/;
        if (!dobPattern.test(signupInfo.dateOfBirth)) {
          return { success: false, message: 'Date of birth must be in DD-MM-YYYY format (e.g., 15-01-1990)' };
        }

        // Parse and validate the date
        const dobParts = signupInfo.dateOfBirth.split('-');
        const day = parseInt(dobParts[0], 10);
        const month = parseInt(dobParts[1], 10);
        const year = parseInt(dobParts[2], 10);

        const dobDate = new Date(year, month - 1, day);

        // Check if it's a valid date
        if (dobDate.getFullYear() !== year || dobDate.getMonth() !== month - 1 || dobDate.getDate() !== day) {
          return { success: false, message: 'Please enter a valid date of birth' };
        }

        // Check if date is not in the future
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (dobDate > today) {
          return { success: false, message: 'Date of birth cannot be in the future' };
        }

        // Check if person is at least 18 years old
        const age = Math.floor((today.getTime() - dobDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
        if (age < 18) {
          return { success: false, message: 'You must be at least 18 years old to register' };
        }

        // Check if date is reasonable (not more than 120 years ago)
        if (age > 120) {
          return { success: false, message: 'Please enter a valid date of birth' };
        }
      }
    }

    // Validate email format (for both signup and login)
    if (!email || email.trim() === '') {
      return { success: false, message: 'Please enter your email address' };
    }

    // Check for @ symbol first
    if (!email.includes('@')) {
      return { success: false, message: 'Email must contain @ symbol' };
    }

    // Split email into username and domain
    const emailParts = email.split('@');
    if (emailParts.length !== 2 || !emailParts[1].includes('.')) {
      return { success: false, message: 'Email must have a valid domain (e.g., .com, .org)' };
    }

    const username = emailParts[0];
    const domain = emailParts[1];

    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(email);
    if (disposableCheck.blocked) {
      return {
        success: false,
        message: disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email (e.g. Gmail, Yahoo, Outlook).'
      };
    }

    // Validate username: minimum 8 characters
    if (username.length < 8) {
      return { success: false, message: 'Email username (before @) must be at least 8 characters long' };
    }

    // Validate username: must include at least one alphabetical character (a-z)
    if (!/[a-z]/.test(username)) {
      return { success: false, message: 'Email username must include at least one alphabetical character (a-z)' };
    }

    // Validate username: no capital letters allowed
    if (/[A-Z]/.test(username)) {
      return { success: false, message: 'Email username must not contain capital letters' };
    }

    // Email validation: must contain lowercase letters, @, and a valid domain
    const emailRegex = /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
    if (!emailRegex.test(email.toLowerCase())) {
      return { success: false, message: 'Please enter a valid email address (e.g., username@example.com)' };
    }

    // Check if user exists
    const existingUser = await this.usersService.findOne(email);

    if (isSignup && existingUser) {
      // User trying to signup but already exists
      return { success: false, message: 'User already exists. Please login instead.', redirect: 'login' };
    }

    if (!isSignup && !existingUser) {
      // User trying to login but doesn't exist
      return { success: false, message: 'User not found. Please signup first.', redirect: 'signup' };
    }

    const cleanEmail = email.toLowerCase().trim();
    const rateCheck = await this.checkSendRateLimit(cleanEmail, 'auth');
    if (!rateCheck.allowed) {
      return { success: false, message: rateCheck.message };
    }

    const otp = await this.createAndStoreEmailOtp(cleanEmail, 'auth', 10);
    this.logger.log(`[AuthService] New OTP generated for ${cleanEmail}`);

    if (process.env.NODE_ENV !== 'production') {
      console.log(`\x1b[33m\x1b[1m\n======================================================`);
      console.log(`🔑 [DEV MODE] OTP for ${cleanEmail}: >>> ${otp} <<<`);
      console.log(`======================================================\x1b[0m\n`);
    }

    // Store signup data for registration - ONLY update if fields are provided
    // This prevents overwriting existing data with 'undefined' during resend
    if (isSignup && signupInfo) {
      const existingData = this.signupData.get(email) || {};

      this.signupData.set(email, {
        firstName: signupInfo.firstName ?? existingData.firstName,
        lastName: signupInfo.lastName ?? existingData.lastName,
        phoneNumber: signupInfo.phoneNumber ?? existingData.phoneNumber,
        dateOfBirth: signupInfo.dateOfBirth ?? existingData.dateOfBirth,
      });
      console.log(`[AuthService] Signup data updated/preserved for ${email}`);
    }

    try {
      const recipientName = signupInfo?.firstName || existingUser?.firstName || existingUser?.name;
      await this.emailService.sendOtp(email, otp, undefined, {
        name: recipientName,
        expiryMinutes: 10,
        purpose: isSignup ? 'registration' : 'login',
      });
    } catch (emailError) {
      console.warn(`[AuthService] SMTP failed to send email but OTP is generated: ${otp}`, emailError);
    }
    return {
      success: true,
      message: 'OTP sent successfully',
      ...(process.env.NODE_ENV === 'development' ? { otp } : {})
    };
  }

  async checkUserExists(email: string) {
    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(email);
    if (disposableCheck.blocked) {
      return {
        exists: false,
        message: disposableCheck.reason || 'Temporary or disposable email addresses are not allowed.'
      };
    }
    const user = await this.usersService.findOne(email);
    if (user) {
      return { exists: true, message: 'User found' };
    } else {
      return { exists: false, message: 'User not found. Please sign up first.' };
    }
  }

  // ==================== UNIFIED OTP FLOW ====================

  /**
   * Send OTP to email - works for both new and existing users
   * Step 1 of unified flow
   */
  async sendOtpUnified(email: string, portal?: string) {
    // Validate email format
    if (!email || email.trim() === '') {
      return { success: false, message: 'Please enter your email address' };
    }

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail.includes('@')) {
      return { success: false, message: 'Email must contain @ symbol' };
    }

    const emailParts = cleanEmail.split('@');
    if (emailParts.length !== 2 || !emailParts[1].includes('.')) {
      return { success: false, message: 'Email must have a valid domain (e.g., .com, .org)' };
    }

    const username = emailParts[0];
    const domain = emailParts[1];

    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(cleanEmail);
    if (disposableCheck.blocked) {
      return {
        success: false,
        message: disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email (e.g. Gmail, Yahoo, Outlook).'
      };
    }

    // Check if user exists first
    let existingUser: any = null;
    try {
      existingUser = await this.usersService.findOne(cleanEmail);
    } catch (err) {
      console.warn(`[AuthService] Error checking user existence:`, err);
    }

    // ── Pre-OTP Portal Access Authorization Check ────────────────────────
    const targetPortal = (portal || '').toLowerCase().trim();
    if (targetPortal && targetPortal !== 'user' && targetPortal !== 'student') {
      if (!existingUser) {
        if (targetPortal === 'admin') {
          return {
            success: false,
            message: 'Access Denied: No administrator account found with this email address.',
            userExists: false
          };
        }
        if (targetPortal === 'staff') {
          return {
            success: false,
            message: 'Access Denied: No staff account found with this email. Staff portal is restricted to authorized personnel.',
            userExists: false
          };
        }
        if (targetPortal === 'bank') {
          return {
            success: false,
            message: 'Access Denied: No bank officer account found with this email address.',
            userExists: false
          };
        }
        if (targetPortal === 'agent') {
          return {
            success: false,
            message: 'Access Denied: No agent partner account found with this email address.',
            userExists: false
          };
        }
        if (targetPortal === 'analyst') {
          return {
            success: false,
            message: 'Access Denied: No analyst account found with this email address.',
            userExists: false
          };
        }
        if (targetPortal === 'marketing') {
          return {
            success: false,
            message: 'Access Denied: No marketing account found with this email address.',
            userExists: false
          };
        }
        if (targetPortal === 'caller') {
          return {
            success: false,
            message: 'Access Denied: No caller account found with this email address.',
            userExists: false
          };
        }
      } else {
        const userRole = (existingUser.role || '').toLowerCase();
        if (targetPortal === 'admin') {
          if (userRole !== 'admin' && userRole !== 'super_admin') {
            return {
              success: false,
              message: 'Access Denied: This account does not have administrator privileges.',
              userExists: true
            };
          }
        } else if (targetPortal === 'staff') {
          if (existingUser.isResigned || existingUser.status === 'resigned') {
            return {
              success: false,
              message: 'Access Denied: This staff account has been marked as resigned or inactive.',
              userExists: true
            };
          }
          if (!['staff', 'staff_admin', 'it'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: Staff portal is strictly for authorized staff members.',
              userExists: true
            };
          }
        } else if (targetPortal === 'bank') {
          if (userRole === 'admin' || userRole === 'super_admin') {
            return {
              success: false,
              message: 'Access Denied: Administrator accounts must log in via the Admin Login Page.',
              userExists: true
            };
          }
          if (!['bank', 'partner_bank'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: This account does not have bank officer privileges.',
              userExists: true
            };
          }
          if (!existingUser.bank || !existingUser.bank.trim()) {
            return {
              success: false,
              message: 'Access Denied: Your account has not been assigned to a bank partner. Please contact your administrator.',
              userExists: true
            };
          }
        } else if (targetPortal === 'agent') {
          if (!['agent', 'partner_agent', 'admin', 'super_admin'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: You do not have agent partner privileges to access this portal.',
              userExists: true
            };
          }
        } else if (targetPortal === 'analyst') {
          if (!['analyst', 'admin', 'super_admin', 'staff'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: You do not have data analyst privileges to access this portal.',
              userExists: true
            };
          }
        } else if (targetPortal === 'marketing') {
          if (!['marketing', 'admin', 'super_admin', 'staff'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: You do not have marketing privileges to access this portal.',
              userExists: true
            };
          }
        } else if (targetPortal === 'caller') {
          if (!['caller', 'staff', 'staff_admin', 'admin', 'super_admin'].includes(userRole)) {
            return {
              success: false,
              message: 'Access Denied: You do not have caller portal privileges.',
              userExists: true
            };
          }
        }
      }
    }

    if (!existingUser) {
      if (username.length < 8) {
        return { success: false, message: 'Email username (before @) must be at least 8 characters long' };
      }

      if (!/[a-z]/.test(username)) {
        return { success: false, message: 'Email username must include at least one alphabetical character (a-z)' };
      }

      if (/[A-Z]/.test(username)) {
        return { success: false, message: 'Email username must not contain capital letters' };
      }

      const emailRegex = /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
      if (!emailRegex.test(email.toLowerCase())) {
        return { success: false, message: 'Please enter a valid email address (e.g., username@example.com)' };
      }
    }

    try {

      const cleanEmail = email.toLowerCase().trim();
      const rateCheck = await this.checkSendRateLimit(cleanEmail, 'auth');
      if (!rateCheck.allowed) {
        return { success: false, message: rateCheck.message };
      }

      // Generate OTP cryptographically and store hashed in DB with 10-minute expiry
      const otp = await this.createAndStoreEmailOtp(cleanEmail, 'auth', 10);
      this.logger.log(`[AuthService] OTP generated for ${cleanEmail}`);

      // ── LOCAL DEVELOPMENT: Output OTP directly to Terminal ─────────────────────
      if (process.env.NODE_ENV !== 'production') {
        console.log(`\x1b[33m\x1b[1m\n======================================================`);
        console.log(`🔑 [DEV MODE] OTP for ${cleanEmail}: >>> ${otp} <<<`);
        console.log(`======================================================\x1b[0m\n`);
      }

      // Send OTP via email with target portal context
      try {
        const recipientName = existingUser?.firstName || existingUser?.name || this.signupData.get(cleanEmail)?.firstName;
        await this.emailService.sendOtp(cleanEmail, otp, targetPortal, {
          name: recipientName,
          expiryMinutes: 10,
          purpose: existingUser ? 'login' : 'registration',
        });
      } catch (emailError) {
        this.logger.warn(`[AuthService] SMTP failed to send email to ${cleanEmail}`, emailError);
      }

      let bankInfo: any = null;
      if (targetPortal === 'bank' || existingUser?.role === 'bank' || existingUser?.role === 'partner_bank') {
        bankInfo = await this.usersService.resolveBankInfo(existingUser?.bank);
        if (targetPortal === 'bank' && (!bankInfo || !bankInfo.bankId)) {
          return {
            success: false,
            message: `Access Denied: Could not resolve assigned bank partner "${existingUser?.bank}". Please contact administrator.`,
            userExists: true
          };
        }
      }

      return {
        success: true,
        message: 'OTP sent successfully',
        userExists: !!existingUser, // Return whether user exists or not
        bankId: bankInfo?.bankId || null,
        bankName: bankInfo?.bankName || null,
        bankLogo: bankInfo?.bankLogo || null,
      };
    } catch (error) {
      console.error('[AuthService] Database or Email error in sendOtpUnified:', error);
      return {
        success: false,
        message: 'Internal error: Could not connect to the database or email service. Please check your Railway environment variables and ensure the database is migrated.',
        error: error.message
      };
    }
  }

  /**
   * Verify OTP and handle both new and existing users
   * Step 2 of unified flow
   * 
   * For existing users with complete details: return token + userExists=true, hasUserDetails=true
   * For existing users without details: return token + userExists=true, hasUserDetails=false
   * For new users: create user + return token + userExists=false, hasUserDetails=false
   */
  async verifyOtpUnified(email: string, otp: string) {
    // Verify OTP against hashed DB record with attempt lockout and expiry
    await this.verifyAndConsumeOtp(email, otp, 'auth');

    // Verify email is not blocked/disposable
    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(email);
    if (disposableCheck.blocked) {
      throw new BadRequestException(
        disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email.'
      );
    }

    try {
      // Find or create user
      let user = await this.usersService.findOne(email);
      const isNewUser = !user;

      if (!user) {
        // Create new user with email verified via OTP — mark registered immediately
        user = await this.usersService.create({
          email,
          emailVerified: true,
          phoneVerified: false,
          isRegistered: true,
          registrationSource: 'otp_registration',
        });
        console.log(`[AuthService] New user created: ${email}`);

        // NOTE: Welcome email is sent AFTER the user fills /user-details (updateUserDetails),
        // so it contains their real first name. No email sent here.

        // Emit candidate registered event for staff notifications
        this.eventEmitter.emit('candidate.registered', {
          userId: user.id,
          email: user.email,
          firstName: user.firstName || 'New Candidate',
          lastName: user.lastName || '',
          phoneNumber: user.phoneNumber,
          dateOfBirth: user.dateOfBirth,
          createdAt: new Date().toISOString()
        });
      } else if (!user.emailVerified || !user.isRegistered) {
        const updatedUser = await this.usersService.markVerificationStatus(user.id, {
          emailVerified: true,
          registrationSource: 'otp_registration',
        });
        if (updatedUser) user = updatedUser;
      }

      // Check if user has complete details
      const hasUserDetails = !!(user.firstName && user.lastName && user.phoneNumber && user.dateOfBirth);

      // Generate JWT tokens (access + refresh)
      const tokens = await this.generateTokens(user);

      // Notify other modules (like Chat) about user activity
      this.eventEmitter.emit('user.login', {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        isNewUser
      });

      // Format date of birth if it exists
      let formattedDob: string | null = null;
      if (user.dateOfBirth) {
        try {
          const date = new Date(user.dateOfBirth);
          if (!isNaN(date.getTime())) {
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            formattedDob = `${day}-${month}-${year}`;
          }
        } catch (e) {
          console.error('[AuthService.verifyOtpUnified] DOB parsing failed:', e);
        }
      }

      const isBank = user.role === 'bank' || user.role === 'partner_bank';
      const bankInfo = isBank
        ? await this.usersService.resolveBankInfo(user.bank)
        : { bankId: null, bankName: null, bankLogo: null };

      if (this.auditLogService) {
        await this.auditLogService.logAction(
          isNewUser ? 'SIGNUP' : 'LOGIN',
          'User',
          user.id,
          user,
          { role: user.role, email: user.email },
        );
      }

      return {
        success: true,
        message: isNewUser ? 'Signup successful. Please complete your profile.' : 'Login successful.',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        userId: user.id,
        id: user.id,
        email: user.email,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        userExists: !isNewUser,
        hasUserDetails,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber || '',
        dateOfBirth: formattedDob || '',
        role: user.role,
        mailboxEmail: user.mailboxEmail || null,
        mailboxPrefix: user.mailboxPrefix || null,
        canAccessSupport: user.canAccessSupport !== false,
        staffId: user.staffId || null,
        bank: bankInfo.bankId,
        bankId: bankInfo.bankId,
        bankName: bankInfo.bankName,
        bankLogo: bankInfo.bankLogo,
      };
    } catch (error) {
      console.error('[AuthService] Error in verifyOtpUnified:', error);
      return {
        success: false,
        message: 'An error occurred during verification. Please try again.'
      };
    }
  }

  /**
   * Handle Firebase Authentication
   * Verifies Firebase token, syncs user with DB, and returns internal JWT
   */
  async authenticateFirebaseUser(idToken: string) {
    try {
      let decodedToken;
      if (!this.firebaseAuthService.isEnabled()) {
        console.warn('[AuthService] Firebase is disabled. Decoding ID Token without signature verification.');
        try {
          const parts = idToken.split('.');
          if (parts.length === 3) {
            const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf-8'));
            decodedToken = {
              email: payload.email,
              phone_number: payload.phone_number,
              name: payload.name || payload.email?.split('@')[0] || 'User',
              picture: payload.picture || null,
            };
          } else {
            decodedToken = {
              email: 'student@example.com',
              name: 'Demo Student',
              picture: null,
            };
          }
        } catch {
          decodedToken = {
            email: 'student@example.com',
            name: 'Demo Student',
            picture: null,
          };
        }
      } else {
        decodedToken = await this.firebaseAuthService.verifyToken(idToken);
      }

      const { email, phone_number, name, picture } = decodedToken;

      if (!email && !phone_number) {
        throw new UnauthorizedException('Firebase token does not contain an email or phone number');
      }

      let user: any = null;
      if (email) {
        const disposableCheck = await this.siteSettingsService.checkDisposableEmail(email);
        if (disposableCheck.blocked) {
          throw new UnauthorizedException(
            disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email.'
          );
        }
        user = await this.usersService.findOne(email);
      } else if (phone_number) {
        user = await this.usersService.findByMobile(phone_number);
      }

      const isNewUser = !user;

      if (!user) {
        if (email) {
          // Extract names from Firebase 'name' field if possible
          const nameParts = name ? name.split(' ') : [];
          const firstName = nameParts[0] || 'User';
          const lastName = nameParts.slice(1).join(' ') || '';

          user = await this.usersService.create({
            email,
            firstName,
            lastName,
            emailVerified: true,
            phoneVerified: false,
            isRegistered: true,
            registrationSource: 'google_signin',
          });
          console.log(`[AuthService] New Firebase user created: ${email}`);
        } else if (phone_number) {
          const digits = String(phone_number).replace(/\D/g, '');
          const localMobile = digits.length > 10 && digits.startsWith('91') ? digits.slice(2) : digits;
          const syntheticEmail = `phone_${digits || Date.now()}@phone.vidyaloans.in`;
          user = await this.usersService.create({
            email: syntheticEmail,
            firstName: 'User',
            lastName: '',
            phoneNumber: phone_number,
            mobile: localMobile || digits,
            phoneVerified: true,
            isRegistered: true,
            registrationSource: 'firebase_phone',
          });
          console.log(`[AuthService] New Firebase phone user created: ${phone_number}`);
        }

        // NOTE: Welcome email fires from updateUserDetails (after /user-details form),
        // so it contains their real name. Skip it here for Firebase users too.
      } else if (email && (!user.emailVerified || !user.isRegistered)) {
        const verified = await this.usersService.markVerificationStatus(user.id, {
          emailVerified: true,
          registrationSource: 'google_signin',
        });
        if (verified) user = verified;
      }

      const hasUserDetails = !!(user.firstName && user.lastName && user.phoneNumber && user.dateOfBirth);
      const tokens = await this.generateTokens(user);

      this.eventEmitter.emit('user.login', {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        isNewUser
      });

      // Format date of birth if it exists
      let formattedDob: string | null = null;
      if (user.dateOfBirth) {
        try {
          const date = new Date(user.dateOfBirth);
          if (!isNaN(date.getTime())) {
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            formattedDob = `${day}-${month}-${year}`;
          }
        } catch (e) {
          console.error('[AuthService.authenticateFirebaseUser] DOB parsing failed:', e);
        }
      }

      return {
        success: true,
        message: isNewUser ? 'Signup successful.' : 'Login successful.',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        userId: user.id,
        id: user.id,
        email: user.email,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        userExists: !isNewUser,
        hasUserDetails,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber || '',
        dateOfBirth: formattedDob || '',
        role: user.role,
        mailboxEmail: user.mailboxEmail || null,
        mailboxPrefix: user.mailboxPrefix || null,
        canAccessSupport: user.canAccessSupport !== false,
        staffId: user.staffId || null,
        picture: picture // Return Firebase profile picture if available
      };
    } catch (error) {
      console.error('[AuthService] Firebase authentication error:', error);
      throw new UnauthorizedException(error.message || 'Firebase authentication failed');
    }
  }

  async refreshTokens(refreshToken: string) {
    try {
      // Verify the refresh token
      const payload = await this.jwtService.verifyAsync(refreshToken);

      // Get user from database
      const user = await this.usersService.findOne(payload.email);

      if (!user) {
        throw new UnauthorizedException('User not found');
      }

      // Verify that the refresh token matches the one stored in database (revocation check)
      if (!user.refreshToken || user.refreshToken !== refreshToken) {
        throw new UnauthorizedException('Refresh token has been revoked or session invalidated. Please login again.');
      }

      // Extract original login timestamp, with backward compatibility fallback to iat * 1000
      const originalLoginAt = payload.loginAt || (payload.iat ? payload.iat * 1000 : undefined);

      // Generate new tokens
      const tokens = await this.generateTokens(user, originalLoginAt);

      return {
        success: true,
        message: 'Tokens refreshed successfully',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      if (error.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Refresh token has expired. Please login again.');
      }

      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  /**
   * Logout user by invalidating refresh token
   */
  async logout(email: string) {
    if (email) {
      try {
        await this.usersService.updateRefreshToken(email, null);
      } catch (err: any) {
        console.warn('[AuthService.logout] Failed to clear refresh token:', err?.message);
      }
    }
    return {
      success: true,
      message: 'Logged out successfully',
    };
  }

  async getUserDashboard(email: string) {
    console.log(`[AuthService.getUserDashboard] Fetching dashboard for: ${email}`);
    try {
      const user = await this.usersService.findOne(email);

      if (!user) {
        console.warn(`[AuthService.getUserDashboard] User not found: ${email}`);
        throw new UnauthorizedException('User not found');
      }

      console.log(`[AuthService.getUserDashboard] User found: ${user.id}, DOB: ${user.dateOfBirth}`);

      // Format date of birth if it exists
      let formattedDob: string | null = null;
      if (user.dateOfBirth) {
        try {
          const date = new Date(user.dateOfBirth);
          if (!isNaN(date.getTime())) {
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            formattedDob = `${day}-${month}-${year}`;
            console.log(`[AuthService.getUserDashboard] Formatted DOB: ${formattedDob}`);
          } else {
            console.warn(`[AuthService.getUserDashboard] Invalid DOB in DB: ${user.dateOfBirth}`);
          }
        } catch (e) {
          console.error('[AuthService.getUserDashboard] DOB parsing failed:', e);
        }
      }

      let targetUniversity = user.targetUniversity || '';
      let studyDestination = user.studyDestination || '';

      if (!targetUniversity || !studyDestination) {
        try {
          const apps = await this.usersService.getUserApplications(user.id);
          if (apps && apps.length > 0) {
            const latest = apps[0];
            if (!targetUniversity) targetUniversity = latest.universityName || latest.targetUniversity || latest.university || '';
            if (!studyDestination) studyDestination = latest.country || latest.destinationCountry || '';
          }
        } catch (err) {
          console.error('[AuthService.getUserDashboard] Error resolving application fallback:', err);
        }
      }

      return {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName || '',
          lastName: user.lastName || '',
          phoneNumber: user.phoneNumber || '',
          dateOfBirth: formattedDob || '',
          role: user.role || 'user',
          mailboxEmail: user.mailboxEmail || null,
          mailboxPrefix: user.mailboxPrefix || null,
          canAccessSupport: user.canAccessSupport !== false,
          staffId: user.staffId || null,
          createdAt: user.createdAt,
          studyDestination,
          targetUniversity,
        }
      };
    } catch (error) {
      console.error('[AuthService.getUserDashboard] Error:', error);
      return {
        success: false,
        message: 'Failed to fetch user dashboard profile',
        error: error.message
      };
    }
  }

  async updateUserDetails(
    email: string,
    firstName: string,
    lastName: string,
    phoneNumber: string,
    dateOfBirth: string,
    intakeSeason?: string,
    profileImage?: string,
    pincode?: string
  ) {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, message: 'Email address is required' };
    }

    // Check if user exists with the provided email
    let existingUser = await this.usersService.findOne(cleanEmail);
    const isFirstProfileCompletion = !existingUser || !existingUser.firstName || !existingUser.phoneNumber || !existingUser.dateOfBirth;

    // Validate firstName
    if (!firstName || firstName.trim() === '') {
      return { success: false, message: 'Please enter your first name' };
    }
    if (firstName.length > 30) {
      return { success: false, message: 'First name must not exceed 30 characters' };
    }

    // Validate lastName
    if (!lastName || lastName.trim() === '') {
      return { success: false, message: 'Please enter your last name' };
    }
    if (lastName.length > 30) {
      return { success: false, message: 'Last name must not exceed 30 characters' };
    }

    // Validate phoneNumber
    const phoneValidation = this.validatePhoneNumberStructurally(phoneNumber);
    if (!phoneValidation.isValid) {
      return { success: false, message: phoneValidation.message };
    }

    // Validate dateOfBirth
    if (!dateOfBirth || dateOfBirth.trim() === '') {
      return { success: false, message: 'Please enter your date of birth' };
    }
    const dobPattern = /^(0[1-9]|[12][0-9]|3[01])-(0[1-9]|1[0-2])-\d{4}$/;
    if (!dobPattern.test(dateOfBirth.trim())) {
      return { success: false, message: 'Date of birth must be in DD-MM-YYYY format (e.g., 15-01-1990)' };
    }

    // Parse and validate the date
    const dobParts = dateOfBirth.trim().split('-');
    const day = parseInt(dobParts[0], 10);
    const month = parseInt(dobParts[1], 10);
    const year = parseInt(dobParts[2], 10);
    const dobDate = new Date(year, month - 1, day);

    if (dobDate.getFullYear() !== year || dobDate.getMonth() !== month - 1 || dobDate.getDate() !== day) {
      return { success: false, message: 'Please enter a valid date of birth' };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (dobDate > today) {
      return { success: false, message: 'Date of birth cannot be in the future' };
    }

    const age = Math.floor((today.getTime() - dobDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
    if (age < 18) {
      return { success: false, message: 'You must be at least 18 years old to register' };
    }
    if (age > 120) {
      return { success: false, message: 'Please enter a valid date of birth' };
    }

    // Update user details
    try {
      const user = await this.usersService.updateUserDetails(
        cleanEmail,
        firstName,
        lastName,
        phoneNumber,
        dateOfBirth,
        intakeSeason,
        profileImage,
        pincode
      );

      if (!user || (user as any).success === false) {
        return { success: false, message: (user as any)?.message || 'User not found' };
      }

      // Fire-and-forget: send personalised dashboard welcome email on first profile completion
      if (isFirstProfileCompletion) {
        void this.emailService.sendDashboardWelcomeEmail(cleanEmail, firstName, lastName);
        console.log(`[AuthService] Dashboard welcome email queued for ${cleanEmail} (${firstName} ${lastName})`);
      }

      return {
        success: true,
        message: 'Profile updated successfully',
        user: {
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          phoneNumber: user.phoneNumber,
          dateOfBirth: user.dateOfBirth,
          intakeSeason: user.intakeSeason || '',
        }
      };
    } catch (error) {
      console.error('Error updating user details:', error);
      return {
        success: false,
        message: 'Failed to update profile. Please try again or contact support.'
      };
    }
  }

  /**
   * Submit loan application directly from landing page with OTP verification
   */
  async submitLandingPageApplication(body: {
    email: string;
    otp: string;
    firstName: string;
    lastName: string;
    phoneNumber: string;
    dateOfBirth?: string;
    // Academic details
    universityName: string;
    courseName: string;
    country: string;
    courseDuration?: number | string;
    loanAmount: number | string;
    admissionStatus?: string;
    // Co-applicant details
    hasCoApplicant?: boolean;
    coApplicantName?: string;
    coApplicantRelation?: string;
    coApplicantPhone?: string;
    coApplicantEmail?: string;
    coApplicantIncome?: number | string;
  }) {
    const { email, otp, firstName, lastName, phoneNumber, dateOfBirth } = body;

    if (!email || !otp) {
      throw new BadRequestException('Email address and OTP code are required');
    }

    if (!firstName || !lastName || !phoneNumber) {
      throw new BadRequestException('First name, last name, and phone number are required');
    }

    const cleanEmail = email.toLowerCase().trim();

    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(cleanEmail);
    if (disposableCheck.blocked) {
      throw new BadRequestException(
        disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email (e.g. Gmail, Yahoo, Outlook).'
      );
    }

    // Verify OTP against hashed DB record with attempt lockout and expiry
    await this.verifyAndConsumeOtp(cleanEmail, otp, 'auth');

    // Parse loan amount
    const parsedAmount = typeof body.loanAmount === 'string' ? parseFloat(body.loanAmount) : body.loanAmount;
    const amountVal = isNaN(parsedAmount) || !parsedAmount ? 1000000 : parsedAmount;

    // Find or create user
    let user = await this.usersService.findOne(cleanEmail);
    const isNewUser = !user;

    if (!user) {
      user = await this.usersService.create({
        email: cleanEmail,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phoneNumber: phoneNumber.trim(),
        dateOfBirth: dateOfBirth ? dateOfBirth.trim() : undefined,
        emailVerified: true,
        phoneVerified: false,
        isRegistered: true,
        registrationSource: 'landing_page',
      });
      console.log(`[AuthService] Landing page: New user created: ${cleanEmail}`);
    } else {
      // Update existing user's details if provided
      await this.usersService.updateUserDetails(
        cleanEmail,
        firstName.trim(),
        lastName.trim(),
        phoneNumber.trim(),
        dateOfBirth ? dateOfBirth.trim() : undefined,
        undefined,
        undefined,
        undefined,
        body.universityName,
        body.country
      );
      user = await this.usersService.findOne(cleanEmail);
      if (user && (!user.emailVerified || !user.isRegistered)) {
        const verified = await this.usersService.markVerificationStatus(user.id, {
          emailVerified: true,
          registrationSource: 'landing_page',
        });
        if (verified) user = verified;
      }
    }

    // Emit candidate registered event for staff tracking
    this.eventEmitter.emit('candidate.registered', {
      userId: user.id,
      email: user.email,
      firstName: user.firstName || firstName,
      lastName: user.lastName || lastName,
      phoneNumber: user.phoneNumber || phoneNumber,
      dateOfBirth: user.dateOfBirth || dateOfBirth,
      createdAt: new Date().toISOString(),
    });

    // Create loan application in DB
    const selectedBank = 'Any Bank';
    const selectedCountry = body.country || 'Global';
    const selectedUniversity = body.universityName || 'Target University';
    const selectedCourse = body.courseName || 'Higher Education';

    const application = await this.usersService.createLoanApplication(user.id, {
      bank: selectedBank,
      loanType: 'Education Loan',
      amount: amountVal,
      courseName: selectedCourse,
      country: selectedCountry,
      universityName: selectedUniversity,
      targetUniversity: selectedUniversity,
      hasCoApplicant: !!body.hasCoApplicant,
      coApplicant: body.coApplicantRelation,
      coApplicantName: body.coApplicantName,
      coApplicantPhone: body.coApplicantPhone,
      coApplicantEmail: body.coApplicantEmail,
      income: String(body.coApplicantIncome || ''),
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: cleanEmail,
      phone: phoneNumber.trim(),
      dateOfBirth: dateOfBirth ? dateOfBirth.trim() : undefined,
      admissionStatus: body.admissionStatus || 'Applied',
    }, false);

    // Generate JWT tokens for user session
    const tokens = await this.generateTokens(user);

    this.eventEmitter.emit('user.login', {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phoneNumber: user.phoneNumber,
      isNewUser,
    });

    if (isNewUser) {
      void this.emailService.sendDashboardWelcomeEmail(cleanEmail, firstName.trim(), lastName.trim());
      console.log(`[AuthService.submitLandingPageApplication] Dashboard welcome email queued for ${cleanEmail} (${firstName.trim()} ${lastName.trim()})`);
    }

    return {
      success: true,
      message: 'Loan application submitted successfully!',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      userId: user.id,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        role: user.role,
      },
      applicationNumber: application?.applicationNumber || application?.id,
      applicationId: application?.id,
      application,
    };
  }

  /**
   * Step 1 of Email Change: Validate new email, generate two OTPs, and email both current and new addresses.
   */
  async requestEmailChange(currentUser: any, newEmail: string) {
    if (!currentUser?.id || !currentUser?.email) {
      throw new UnauthorizedException('Authentication required');
    }
    if (!newEmail || typeof newEmail !== 'string') {
      throw new BadRequestException('A valid new email address is required');
    }

    const cleanNewEmail = newEmail.trim().toLowerCase();
    const cleanCurrentEmail = currentUser.email.trim().toLowerCase();

    if (cleanNewEmail === cleanCurrentEmail) {
      throw new BadRequestException('New email address must be different from your current email address');
    }

    if (!cleanNewEmail.includes('@') || !cleanNewEmail.includes('.')) {
      throw new BadRequestException('Invalid email address format');
    }

    // Check disposable email
    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(cleanNewEmail);
    if (disposableCheck.blocked) {
      throw new BadRequestException(
        disposableCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email.'
      );
    }

    // Check if new email is already in use by another user
    const existingUser = await this.usersService.findOne(cleanNewEmail);
    if (existingUser && existingUser.id !== currentUser.id) {
      throw new BadRequestException('An account with this email address already exists');
    }

    // Rate limiting check
    const rateCheck = await this.checkSendRateLimit(cleanCurrentEmail, 'email_change');
    if (!rateCheck.allowed) {
      return { success: false, message: rateCheck.message };
    }

    // Generate two cryptographically random 6-digit OTPs
    const currentEmailOtp = randomInt(100000, 1000000).toString();
    const newEmailOtp = randomInt(100000, 1000000).toString();

    // Store in active email change requests (10 min expiry)
    this.emailChangeRequests.set(currentUser.id, {
      userId: currentUser.id,
      currentEmail: cleanCurrentEmail,
      newEmail: cleanNewEmail,
      currentEmailOtp,
      newEmailOtp,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    });

    if (process.env.NODE_ENV !== 'production') {
      console.log(`\x1b[33m\x1b[1m\n======================================================`);
      console.log(`🔑 [DEV MODE] Email Change OTPs for User ${currentUser.id}:`);
      console.log(`   Current email (${cleanCurrentEmail}): >>> ${currentEmailOtp} <<<`);
      console.log(`   New email (${cleanNewEmail}):         >>> ${newEmailOtp} <<<`);
      console.log(`======================================================\x1b[0m\n`);
    }

    // Send security confirmation code to current email
    try {
      await this.emailService.sendEmailChangeOtp(cleanCurrentEmail, currentEmailOtp, 'current', cleanNewEmail);
    } catch (err) {
      this.logger.warn(`Failed to send email change OTP to current address ${cleanCurrentEmail}:`, err);
    }

    // Send verification code to new email
    try {
      await this.emailService.sendEmailChangeOtp(cleanNewEmail, newEmailOtp, 'new', cleanCurrentEmail);
    } catch (err) {
      this.logger.warn(`Failed to send email change OTP to new address ${cleanNewEmail}:`, err);
    }

    return {
      success: true,
      message: 'Verification codes have been sent to both your current and new email addresses.',
    };
  }

  /**
   * Step 2 of Email Change: Verify dual OTPs (both old and new addresses) and switch email.
   */
  async confirmEmailChange(
    currentUser: any,
    newEmail: string,
    currentEmailOtp: string,
    newEmailOtp: string,
    request?: any
  ) {
    if (!currentUser?.id) {
      throw new UnauthorizedException('Authentication required');
    }

    const cleanNewEmail = (newEmail || '').trim().toLowerCase();
    const cleanCurrentOtp = (currentEmailOtp || '').trim();
    const cleanNewOtp = (newEmailOtp || '').trim();

    if (!cleanNewEmail || !cleanCurrentOtp || !cleanNewOtp) {
      throw new BadRequestException('Target new email and both verification codes (current and new) are required.');
    }

    const pending = this.emailChangeRequests.get(currentUser.id);
    if (!pending) {
      throw new BadRequestException('No active email change request found. Please request a new verification code.');
    }

    const now = Date.now();
    if (pending.lockedUntil && now < pending.lockedUntil) {
      const waitMins = Math.ceil((pending.lockedUntil - now) / 60000);
      throw new UnauthorizedException(`Account email verification is locked due to repeated incorrect attempts. Please try again in ${waitMins} minute(s).`);
    }

    if (now > pending.expiresAt) {
      this.emailChangeRequests.delete(currentUser.id);
      throw new BadRequestException('Verification codes have expired. Please request a new email change.');
    }

    if (pending.newEmail !== cleanNewEmail) {
      throw new BadRequestException('The email provided does not match the pending email change request.');
    }

    const isCurrentMatch = pending.currentEmailOtp === cleanCurrentOtp;
    const isNewMatch = pending.newEmailOtp === cleanNewOtp;

    if (!isCurrentMatch || !isNewMatch) {
      pending.attempts = (pending.attempts || 0) + 1;
      if (pending.attempts >= 5) {
        pending.lockedUntil = now + 15 * 60 * 1000;
        throw new UnauthorizedException('Too many incorrect OTP attempts (5/5). Email change locked for 15 minutes.');
      }
      const remaining = 5 - pending.attempts;
      throw new BadRequestException(
        `Invalid verification code(s). Please check both codes and try again. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`
      );
    }

    // Both OTPs matched! Consume request
    this.emailChangeRequests.delete(currentUser.id);

    // Update email in DB safely
    const updatedUser = await this.usersService.updateEmail(currentUser.id, cleanNewEmail);

    // Audit log
    if (this.auditLogService) {
      await this.auditLogService.logAction(
        'EMAIL_CHANGED_WITH_DUAL_OTP',
        'User',
        currentUser.id,
        currentUser,
        {
          previousEmail: pending.currentEmail,
          newEmail: cleanNewEmail,
        },
        request
      );
    }

    // Issue new JWT token with updated email
    const payload = {
      sub: currentUser.id,
      id: currentUser.id,
      email: cleanNewEmail,
      role: updatedUser?.role || currentUser.role,
      firstName: updatedUser?.firstName || currentUser.firstName,
      lastName: updatedUser?.lastName || currentUser.lastName,
    };
    const newToken = await this.jwtService.signAsync(payload);

    return {
      success: true,
      message: 'Email address updated successfully.',
      newEmail: cleanNewEmail,
      token: newToken,
      user: {
        id: currentUser.id,
        email: cleanNewEmail,
        firstName: updatedUser?.firstName || currentUser.firstName,
        lastName: updatedUser?.lastName || currentUser.lastName,
        role: updatedUser?.role || currentUser.role,
      }
    };
  }

  // ─── IT Personnel Authentication ──────────────────────────────────────────
  async itLogin(email: string, rawPassword: string) {
    if (!email || !rawPassword) {
      throw new BadRequestException('Email and password are required');
    }
    const cleanEmail = email.trim().toLowerCase();
    const user = await this.usersService.findOne(cleanEmail);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const allowedRoles = ['it', 'it_admin', 'admin', 'super_admin'];
    if (!allowedRoles.includes((user.role || '').toLowerCase())) {
      throw new UnauthorizedException('Access denied. This account does not have IT dashboard access.');
    }
    const isPasswordValid = this.usersService.verifyPassword(rawPassword, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const tokens = await this.generateTokens(user);
    this.eventEmitter.emit('user.login', {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    });
    const { password, refreshToken, ...safeUser } = user as any;
    return {
      success: true,
      message: 'IT Login successful',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      user: safeUser,
    };
  }

  /**
   * Send a 6-digit OTP to verify a student's email before creating their account
   * from Admin, Staff, or Agent portals.
   */
  async sendStudentVerificationOtp(email: string) {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new BadRequestException('Please enter a valid student email address');
    }

    const disposableCheck = await this.siteSettingsService.checkDisposableEmail(cleanEmail);
    if (disposableCheck.blocked) {
      throw new BadRequestException(
        disposableCheck.reason || 'Temporary or disposable email addresses are not allowed.',
      );
    }

    const rateCheck = await this.checkSendRateLimit(cleanEmail, 'student_verify');
    if (!rateCheck.allowed) {
      throw new BadRequestException(rateCheck.message);
    }

    const otp = await this.createAndStoreEmailOtp(cleanEmail, 'student_verify', 10);

    await this.emailService.sendOtp(cleanEmail, otp, 'student', {
      purpose: 'student_creation',
      expiryMinutes: 10,
    });

    return {
      success: true,
      message: `Verification OTP sent to ${cleanEmail}`,
    };
  }

  /**
   * Verify the 6-digit OTP for student email verification and issue a short-lived
   * signed token required by student-creation endpoints.
   */
  async verifyStudentVerificationOtp(
    email: string,
    otp: string,
    options?: { createUser?: boolean; name?: string; phone?: string },
  ) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanOtp = (otp || '').trim();
    if (!cleanEmail || !cleanOtp) {
      throw new BadRequestException('Email and 6-digit OTP are required');
    }

    await this.verifyAndConsumeOtp(cleanEmail, cleanOtp, 'student_verify');

    let createdUserId: string | undefined;
    let userCreated = false;

    if (options?.createUser) {
      const existingUser = await this.usersService.findOne(cleanEmail);
      if (existingUser) {
        createdUserId = existingUser.id;
        if (!existingUser.emailVerified || !existingUser.isRegistered) {
          await this.usersService.markVerificationStatus(existingUser.id, {
            emailVerified: true,
            registrationSource: 'otp_registration',
          });
        }
      } else {
        const nameParts = (options.name || '').trim().split(/\s+/).filter(Boolean);
        const firstName = nameParts[0] || 'Student';
        const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
        const rawDigits = String(options.phone || '').replace(/\D/g, '');
        const cleanPhone =
          rawDigits.length === 12 && rawDigits.startsWith('91') ? rawDigits.slice(2) : rawDigits;

        const newUser = await this.usersService.create({
          email: cleanEmail,
          firstName,
          lastName,
          mobile: cleanPhone || undefined,
          phoneNumber: cleanPhone || undefined,
          role: 'student',
          emailVerified: true,
          phoneVerified: false,
          isRegistered: true,
          registrationSource: 'otp_registration',
        });
        createdUserId = newUser?.id;
        userCreated = true;

        try {
          await this.emailService.sendWelcomeEmail(cleanEmail, firstName, lastName);
        } catch (emailErr: any) {
          console.warn(
            `[AuthService.verifyStudentVerificationOtp] Welcome email failed for ${cleanEmail}:`,
            emailErr?.message || emailErr,
          );
        }
      }
    }

    const emailVerificationToken = this.jwtService.sign(
      { email: cleanEmail, purpose: 'student_creation' },
      { expiresIn: '15m' },
    );

    return {
      success: true,
      email: cleanEmail,
      emailVerificationToken,
      userCreated,
      userId: createdUserId,
      message: 'Student email verified successfully',
    };
  }

  /**
   * Validate a student email verification token before persisting a new student User.
   */
  verifyStudentEmailToken(token: string | undefined, expectedEmail: string): void {
    const cleanExpected = (expectedEmail || '').trim().toLowerCase();
    if (!token || typeof token !== 'string') {
      throw new BadRequestException('Student email OTP verification is required before creating the student account.');
    }
    try {
      const payload = this.jwtService.verify(token) as { email?: string; purpose?: string };
      if (payload?.purpose !== 'student_creation' || (payload?.email || '').toLowerCase() !== cleanExpected) {
        throw new BadRequestException('Email verification token does not match the student email.');
      }
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException('Student email verification has expired. Please verify the OTP again.');
    }
  }

  private normalizeAndValidatePhone(rawPhone: string): string {
    const validation = this.validatePhoneNumberStructurally(rawPhone);
    if (!validation.isValid) {
      throw new BadRequestException(validation.message || 'Please enter a valid mobile number with country code.');
    }
    if (this.awsSnsService) {
      return this.awsSnsService.formatE164(rawPhone);
    }
    const clean = rawPhone.trim().replace(/\D/g, '');
    return clean.length === 10 ? `+91${clean}` : `+${clean}`;
  }

  /**
   * Send a 6-digit mobile verification OTP via AWS SNS.
   */
  async sendPhoneOtp(userId: string, rawPhone: string) {
    if (!this.awsSnsService) {
      throw new BadRequestException('SMS service is not configured.');
    }

    const normalizedPhone = this.normalizeAndValidatePhone(rawPhone);
    const key = `${userId}:${normalizedPhone}`;
    const existing = this.phoneOtps.get(key);
    const now = Date.now();

    if (existing?.lockedUntil && now < existing.lockedUntil) {
      const remainingMins = Math.ceil((existing.lockedUntil - now) / 60000);
      return {
        success: false,
        message: `Too many failed OTP attempts. Please try again in ${remainingMins} minute(s).`,
      };
    }

    const rate = this.phoneSendRateLimits.get(key);
    if (rate) {
      if (now - rate.lastSentAt < 30000) {
        const waitSecs = Math.ceil((30000 - (now - rate.lastSentAt)) / 1000);
        return {
          success: false,
          message: `Please wait ${waitSecs} second(s) before requesting another OTP.`,
        };
      }
      if (now - rate.windowStart < 600000) {
        if (rate.count >= 5) {
          return {
            success: false,
            message: 'Too many OTP requests. Please wait 10 minutes before requesting again.',
          };
        }
        rate.count += 1;
        rate.lastSentAt = now;
      } else {
        this.phoneSendRateLimits.set(key, { windowStart: now, count: 1, lastSentAt: now });
      }
    } else {
      this.phoneSendRateLimits.set(key, { windowStart: now, count: 1, lastSentAt: now });
    }

    const otp = randomInt(100000, 1000000).toString();
    this.phoneOtps.set(key, {
      otp,
      expiresAt: now + 10 * 60 * 1000,
      attempts: 0,
    });

    const smsMessage = `Your VidyaLoans verification OTP is ${otp}. Valid for 10 minutes. Do not share this code with anyone.`;
    let result;
    try {
      result = await this.awsSnsService.sendSMS(normalizedPhone, smsMessage);
    } catch (err: any) {
      this.phoneOtps.delete(key);
      throw new BadRequestException(
        err?.message ? `Failed to send SMS OTP: ${err.message}` : 'Failed to send SMS OTP.',
      );
    }

    return {
      success: true,
      phoneNumber: normalizedPhone,
      status: result.status,
      message: result.status === 'mocked'
        ? 'OTP generated (SMS mock mode active in dev).'
        : 'OTP sent to your mobile number.',
    };
  }

  /**
   * Verify a 6-digit mobile OTP sent via AWS SNS and dynamically update
   * phoneVerified / isRegistered status on the user record.
   */
  async verifyPhoneOtp(userId: string, rawPhone: string, inputOtp: string) {
    const normalizedPhone = this.normalizeAndValidatePhone(rawPhone);
    const key = `${userId}:${normalizedPhone}`;
    const stored = this.phoneOtps.get(key);

    if (!stored) {
      throw new BadRequestException('No active OTP found. Please request a new OTP.');
    }

    const now = Date.now();
    if (stored.lockedUntil && now < stored.lockedUntil) {
      const remainingMins = Math.ceil((stored.lockedUntil - now) / 60000);
      throw new UnauthorizedException(
        `Too many failed OTP attempts. Please try again in ${remainingMins} minute(s).`
      );
    }

    if (now > stored.expiresAt) {
      this.phoneOtps.delete(key);
      throw new BadRequestException('OTP has expired. Please request a new OTP.');
    }

    if (stored.otp !== (inputOtp || '').trim()) {
      stored.attempts = (stored.attempts || 0) + 1;
      if (stored.attempts >= 5) {
        stored.lockedUntil = now + 15 * 60 * 1000;
        throw new UnauthorizedException('Too many failed attempts. Please try again in 15 minutes.');
      }
      throw new BadRequestException('Invalid OTP code. Please check the SMS and try again.');
    }

    this.phoneOtps.delete(key);

    const updatedUser = await this.usersService.markVerificationStatus(userId, {
      phoneVerified: true,
    });

    return {
      success: true,
      phoneNumber: normalizedPhone,
      phoneVerified: true,
      emailVerified: Boolean(updatedUser?.emailVerified),
      isRegistered: Boolean(updatedUser?.isRegistered ?? (updatedUser?.emailVerified && true)),
      message: 'Mobile number verified successfully.',
    };
  }
}

