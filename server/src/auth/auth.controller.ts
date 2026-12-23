import { Controller, Post, Body, Get, Param, Query, Delete, Req, Res, Inject, forwardRef, UseGuards, UnauthorizedException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { ReferralService } from '../referral/referral.service';
import { AssignmentService } from '../assignment/assignment.service';
import { CsrfService } from './csrf.service';
import { EmailService } from './email.service';
import { UserGuard } from './user.guard';
import { OptionalUserGuard } from './optional-user.guard';
import { StaffGuard } from './staff.guard';
import { AdminGuard } from './admin.guard';
import { OwnershipOrStaffGuard } from './ownership.guard';
import { setAuthCookies, clearAuthCookies } from './auth-cookie.helper';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private usersService: UsersService,
    private referralService: ReferralService,
    private csrfService: CsrfService,
    private emailService: EmailService,
    @Inject(forwardRef(() => AssignmentService)) private assignmentService: AssignmentService,
  ) { }

  /**
   * Endpoint to initialize/retrieve Double CSRF Token and set cookie
   * GET /api/auth/csrf-token
   */
  @Get('csrf-token')
  getCsrfToken(@Req() req: any, @Res({ passthrough: true }) res: any) {
    const token = this.csrfService.generateCsrfToken(req, res);
    return {
      success: true,
      csrfToken: token,
    };
  }

  /**
   * Check if a user exists in the system
   * GET /auth/check-user/:email
   * @param email - User's email address
   * @returns { exists: boolean, message: string }
   */
  @Get('check-user/:email')
  async checkUserExists(@Param('email') email: string) {
    return this.authService.checkUserExists(email);
  }

  // ==================== UNIFIED OTP FLOW ====================

  /**
   * Step 1: Send OTP to email (Works for both new and existing users)
   * POST /auth/send-otp
   * @body email: string (required)
   * @returns { success: boolean, message: string, userExists: boolean }
   */
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('send-otp')
  async sendOtp(@Body() body: { email: string; portal?: string; role?: string; requiredRole?: string }) {
    if (!body || !body.email) {
      return {
        success: false,
        message: 'Email address is required',
      };
    }
    const portal = body.portal || body.role || body.requiredRole;
    return this.authService.sendOtpUnified(body.email, portal);
  }

  /**
   * Verify bank partner officer status and resolve their assigned bank dynamically.
   * POST /auth/check-bank-officer
   * @body email: string
   */
  @Post('check-bank-officer')
  async checkBankOfficer(@Body() body: { email: string }) {
    if (!body || !body.email || !body.email.trim()) {
      return {
        success: false,
        message: 'Email address is required',
      };
    }

    const cleanEmail = body.email.trim().toLowerCase();
    const user = await this.usersService.findOne(cleanEmail);

    if (!user) {
      return {
        success: false,
        message: 'No bank officer account found with this email address. Please contact your administrator.',
      };
    }

    const userRole = (user.role || '').toLowerCase();
    if (userRole === 'admin' || userRole === 'super_admin') {
      return {
        success: false,
        message: 'Administrator accounts must log in via the Admin Login Page.',
      };
    }

    if (!['bank', 'partner_bank'].includes(userRole)) {
      return {
        success: false,
        message: 'Access Denied: This account does not have bank partner officer privileges.',
      };
    }

    if (!user.bank || !user.bank.trim()) {
      return {
        success: false,
        message: 'Access Denied: Your account has not been assigned to a bank partner. Please contact your administrator.',
      };
    }

    const bankInfo = await this.usersService.resolveBankInfo(user.bank);
    if (!bankInfo || !bankInfo.bankId) {
      return {
        success: false,
        message: `Access Denied: Could not resolve assigned bank partner "${user.bank}". Please contact your administrator.`,
      };
    }

    return {
      success: true,
      bankId: bankInfo.bankId,
      bankName: bankInfo.bankName,
      bankLogo: bankInfo.bankLogo,
      assignedBank: user.bank,
    };
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('request-otp')
  async requestOtp(@Body() body: { email: string; portal?: string }) {
    if (!body || !body.email) {
      return {
        success: false,
        message: 'Email address is required',
      };
    }
    const user = await this.usersService.findOne(body.email);
    if (!user || !['agent', 'partner_agent', 'admin', 'super_admin'].includes(user.role)) {
      return {
        success: false,
        message: 'Access Denied: No agent partner account found with this email address.',
      };
    }

    const result = await this.authService.sendOtpUnified(body.email, 'agent');
    if (!result.success) {
      return result;
    }

    let businessName = `${user.firstName || 'Partner'} Agency`;
    try {
      const fs = require('fs');
      const path = require('path');
      const profilePath = path.join(process.cwd(), 'scratch', 'agent_profiles.json');
      if (fs.existsSync(profilePath)) {
        const data = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
        if (data[user.id] && data[user.id].businessName) {
          businessName = data[user.id].businessName;
        }
      }
    } catch (e) { }

    return {
      ...result,
      businessName
    };
  }

  /**
   * Step 2: Verify OTP and determine user flow
   * POST /auth/verify-otp
   * @body email: string (required), otp: string (required, 6 digits)
   * @returns { 
   *   success: boolean, 
   *   access_token: string, 
   *   userExists: boolean,
   *   hasUserDetails: boolean,
   *   message: string
   * }
   * 
   * Flow:
   * - If userExists: true && hasUserDetails: true → Navigate to homepage
   * - If userExists: true && hasUserDetails: false → Navigate to user-details.html
   * - If userExists: false → Navigate to user-details.html (new user)
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('verify-otp')
  async verifyOtp(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
    @Body() body: { email: string; otp: string; referralCode?: string }
  ) {
    if (!body || !body.email || !body.otp) {
      return {
        success: false,
        message: 'Email and OTP are both required',
      };
    }
    const result = await this.authService.verifyOtpUnified(body.email, body.otp);

    // Read referral code from body OR request cookie
    let referralCode = body.referralCode;
    if (!referralCode && req.headers?.cookie) {
      const cookies = req.headers.cookie;
      const match = cookies.match(/(?:^|; )referral_code=([^;]*)/);
      if (match) {
        referralCode = decodeURIComponent(match[1]);
      }
    }

    // If signup is successful and a referral code is resolved, record it
    if (result.success && !result.userExists && referralCode) {
      try {
        await this.referralService.recordReferral(referralCode, body.email, result.userId);
      } catch (error) {
        console.error('Failed to record referral during signup:', error);
      }
    }

    // Set secure HttpOnly, SameSite session cookies on successful authentication
    if (result.success && result.access_token) {
      setAuthCookies(res, {
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        role: result.role || result.user?.role,
      });
    }

    return result;
  }

  /**
   * Submit loan application directly from landing page with OTP verification
   * POST /auth/landing-page-submit
   */
  @Post('landing-page-submit')
  async landingPageSubmit(
    @Res({ passthrough: true }) res: any,
    @Body() body: any
  ) {
    if (!body || !body.email || !body.otp) {
      return {
        success: false,
        message: 'Email and OTP verification code are required',
      };
    }
    const result = await this.authService.submitLandingPageApplication(body);
    if (result?.success && (result as any).access_token) {
      setAuthCookies(res, {
        accessToken: (result as any).access_token,
        refreshToken: (result as any).refresh_token,
        role: (result as any).role || (result as any).user?.role,
      });
    }
    return result;
  }


  /**
   * Firebase Authentication
   * POST /auth/firebase
   * @body idToken: string (required)
   * @returns Internal JWT tokens and user profile
   */
  @Post('firebase')
  async firebaseLogin(
    @Res({ passthrough: true }) res: any,
    @Body() body: { idToken: string }
  ) {
    if (!body || !body.idToken) {
      return {
        success: false,
        message: 'Firebase ID Token is required',
      };
    }
    const result = await this.authService.authenticateFirebaseUser(body.idToken);
    if (result?.success && (result as any).access_token) {
      setAuthCookies(res, {
        accessToken: (result as any).access_token,
        refreshToken: (result as any).refresh_token,
        role: (result as any).role || (result as any).user?.role,
      });
    }
    return result;
  }

  /**
   * Dedicated IT Portal Login with Email and Password
   * POST /auth/it/login
   */
  @Post('it/login')
  async itLogin(
    @Res({ passthrough: true }) res: any,
    @Body() body: { email: string; password: string }
  ) {
    const result = await this.authService.itLogin(body.email, body.password);
    if (result?.success && result.access_token) {
      setAuthCookies(res, {
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        role: result.user?.role || 'it',
      });
    }
    return result;
  }

  /**
   * Refresh access token using refresh token (from body or HttpOnly cookie)
   * POST /auth/refresh
   * @body refresh_token?: string
   * @returns { success: boolean, access_token: string, refresh_token: string, message: string }
   */
  @Post('refresh')
  async refreshToken(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
    @Body() body: { refresh_token?: string }
  ) {
    const token =
      body?.refresh_token ||
      req?.cookies?.refreshToken ||
      req?.cookies?.adminRefreshToken ||
      req?.cookies?.itRefreshToken ||
      req?.cookies?.bankRefreshToken ||
      req?.cookies?.staffRefreshToken ||
      req?.cookies?.agentRefreshToken;

    if (!token) {
      return {
        success: false,
        message: 'Refresh token is required',
      };
    }
    const result = await this.authService.refreshTokens(token);
    if (result?.success && result.access_token) {
      setAuthCookies(res, {
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
      });
    }
    return result;
  }

  /**
   * Logout user by invalidating refresh token and clearing HttpOnly cookies
   * POST /auth/logout
   * @body email?: string
   * @returns { success: boolean, message: string }
   */
  @Post('logout')
  async logout(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
    @Body() body: { email?: string }
  ) {
    clearAuthCookies(res);
    const email = body?.email || req?.user?.email;
    if (email) {
      await this.authService.logout(email);
    }
    return {
      success: true,
      message: 'Logged out successfully',
    };
  }

  // ==================== USER DASHBOARD ====================

  /**
   * Get user dashboard data and profile information
   * POST /auth/dashboard
   * @body email: string (required)
   * @returns { success: boolean, user: { id, email, firstName, lastName, phoneNumber, dateOfBirth, createdAt } }
   */
  @Post('dashboard')
  @UseGuards(OwnershipOrStaffGuard)
  async getUserDashboard(@Body() body: { email: string }) {
    if (!body || !body.email) {
      return {
        success: false,
        message: 'Email is required to fetch dashboard',
      };
    }
    try {
      return await this.authService.getUserDashboard(body.email);
    } catch (error) {
      console.error('[AuthController.getUserDashboard] Fatal Error:', error);
      return {
        success: false,
        message: 'Internal server error occurred while fetching dashboard',
        error: error.message
      };
    }
  }

  /**
   * Get complete dashboard data including applications and documents
   * POST /auth/dashboard-data
   * @body userId: string (required)
   * @returns { success: boolean, data: { applications: [], documents: [] } }
   */
  @Post('dashboard-data')
  @UseGuards(OwnershipOrStaffGuard)
  async getDashboardData(@Body() body: { userId: string }) {
    if (!body || !body.userId) {
      return {
        success: false,
        message: 'User ID is required',
      };
    }
    try {
      const data = await this.usersService.getUserDashboardData(body.userId);
      return {
        success: true,
        data,
      };
    } catch (error) {
      console.error('getDashboardData error:', error);
      return {
        success: false,
        message: `Failed to fetch dashboard data: ${error.message}`,
      };
    }
  }

  @Get('dashboard-data/:userId')
  @UseGuards(OwnershipOrStaffGuard)
  async getDashboardDataByParam(@Param('userId') userId: string) {
    if (!userId) {
      return {
        success: false,
        message: 'User ID is required',
      };
    }
    try {
      const data = await this.usersService.getUserDashboardData(userId);
      return {
        success: true,
        data,
      };
    } catch (error) {
      console.error('getDashboardData error:', error);
      return {
        success: false,
        message: `Failed to fetch dashboard data: ${error.message}`,
      };
    }
  }

  /**
   * Update user details (first name, last name, phone/mobile, DOB, passport, academic, etc.)
   * Security [C9]: Guarded with UserGuard. Strictly binds to request.user (ignores body.userId/email for students).
   * POST /auth/update-details
   */
  @UseGuards(UserGuard)
  @Post('update-details')
  async updateUserDetails(
    @Req() req: any,
    @Body() body: {
      email?: string;
      newEmail?: string;
      firstName?: string;
      lastName?: string;
      phoneNumber?: string;
      mobile?: string;
      dateOfBirth?: string;
      dob?: string;
      profileImage?: string;
      pincode?: string;
      targetUniversity?: string;
      studyDestination?: string;
      fatherName?: string;
      motherName?: string;
      family?: any;
      coApplicant?: any;
      coApplicantName?: string;
      coApplicantPhone?: string;
      coApplicantEmail?: string;
      coApplicantRelation?: string;
      academic?: any;
      userId?: string;
      passport?: any;
    }
  ) {
    const currentUser = req.user;
    if (!currentUser || !currentUser.id) {
      throw new UnauthorizedException('Authentication required');
    }

    // Security fix [C9]: Ensure update operates strictly on request.user.
    // For students and regular users, ignore userId, email, and newEmail from request body.
    const targetUserId = currentUser.id;
    const targetEmail = (currentUser.email || '').trim().toLowerCase();

    // Prevent bypassing the dual-OTP email change workflow
    if (body.newEmail && body.newEmail.trim().toLowerCase() !== targetEmail) {
      return {
        success: false,
        message: 'Email address cannot be changed directly via this endpoint. Please use the dual OTP email verification process (/auth/request-email-change).',
      };
    }

    // Merge separate coApplicant fields (sent from apply-loan page) into the coApplicant JSON blob
    let coApplicantPayload = body.coApplicant || {};
    if (typeof coApplicantPayload === 'string') {
      try { coApplicantPayload = JSON.parse(coApplicantPayload); } catch { coApplicantPayload = {}; }
    }
    if (body.coApplicantName) coApplicantPayload.name = coApplicantPayload.name || body.coApplicantName;
    if (body.coApplicantPhone) coApplicantPayload.mobile = coApplicantPayload.mobile || body.coApplicantPhone;
    if (body.coApplicantPhone) coApplicantPayload.phone = coApplicantPayload.phone || body.coApplicantPhone;
    if (body.coApplicantEmail) coApplicantPayload.email = coApplicantPayload.email || body.coApplicantEmail;
    if (body.coApplicantRelation) coApplicantPayload.relation = coApplicantPayload.relation || body.coApplicantRelation;

    const phone = body.phoneNumber || body.mobile;
    const dob = body.dateOfBirth || body.dob;

    // Check if this is the user's first profile completion BEFORE updating
    let existingUser: any = null;
    try {
      if (targetUserId) {
        existingUser = await this.usersService.findById(targetUserId);
      }
      if (!existingUser && targetEmail) {
        existingUser = await this.usersService.findOne(targetEmail);
      }
    } catch (e: any) {
      console.warn('[AuthController.updateUserDetails] Failed to lookup existing user before update:', e?.message || e);
    }

    const isFirstProfileCompletion = !existingUser ||
      !existingUser.firstName ||
      existingUser.firstName === 'User' ||
      existingUser.firstName === 'New Candidate' ||
      !existingUser.phoneNumber ||
      !existingUser.dateOfBirth;

    const result = await this.usersService.updateUserDetails(
      targetEmail,
      body.firstName,
      body.lastName,
      phone,
      dob,
      undefined,
      body.profileImage,
      body.pincode,
      body.targetUniversity,
      body.studyDestination,
      body.fatherName,
      body.motherName,
      body.family,
      Object.keys(coApplicantPayload).length > 0 ? coApplicantPayload : body.coApplicant,
      body.academic,
      targetUserId,
      body.passport
    );

    // If update succeeded and this was the user's first profile completion, send dashboard welcome email
    if (result && (result as any).success !== false && isFirstProfileCompletion) {
      const emailToSend = targetEmail || existingUser?.email || (result as any)?.email;
      const firstNameToSend = body.firstName || (result as any)?.firstName;
      const lastNameToSend = body.lastName || (result as any)?.lastName;
      const userRole = (result as any)?.role || existingUser?.role || 'user';

      if (emailToSend && firstNameToSend && (userRole === 'user' || userRole === 'student')) {
        void this.emailService.sendDashboardWelcomeEmail(emailToSend, firstNameToSend, lastNameToSend);
        console.log(`[AuthController] Dashboard welcome email queued for ${emailToSend} (${firstNameToSend} ${lastNameToSend || ''})`);
      }
    }

    if (result && typeof result === 'object') {
      delete (result as any).password;
      delete (result as any).refreshToken;
    }

    return result;
  }

  /**
   * Step 1 of Email Change: Send OTP to both current and new email addresses
   * POST /auth/request-email-change
   */
  @UseGuards(UserGuard)
  @Post('request-email-change')
  async requestEmailChange(
    @Req() req: any,
    @Body() body: { newEmail: string }
  ) {
    return this.authService.requestEmailChange(req.user, body?.newEmail);
  }

  /**
   * Step 2 of Email Change: Verify OTPs from both addresses and switch email
   * POST /auth/confirm-email-change
   */
  @UseGuards(UserGuard)
  @Post('confirm-email-change')
  async confirmEmailChange(
    @Req() req: any,
    @Body() body: {
      newEmail: string;
      currentEmailOtp?: string;
      oldOtp?: string;
      currentOtp?: string;
      newEmailOtp?: string;
      newOtp?: string;
    }
  ) {
    const currentOtp = body?.currentEmailOtp || body?.oldOtp || body?.currentOtp || '';
    const newOtp = body?.newEmailOtp || body?.newOtp || '';
    return this.authService.confirmEmailChange(req.user, body?.newEmail, currentOtp, newOtp, req);
  }

  // ==================== LOAN APPLICATIONS ====================

  /**
   * Create a new loan application
   * POST /auth/create-application
   * @body userId: string, amount: number, country: string, university: string, etc.
   * @returns { success: boolean, application?: LoanApplication }
   */
  @Post('create-application')
  @UseGuards(OptionalUserGuard)
  async createApplication(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
    @Body() body: {
      userId?: string;
      bank?: string;
      loanType?: string;
      amount: number;
      courseType?: string;
      country?: string;
      otherCountry?: string;
      university?: string;
      hasCoApplicant?: boolean;
      coApplicant?: string;
      coApplicantName?: string;
      coApplicantPhone?: string;
      coApplicantEmail?: string;
      coApplicantRelation?: string;
      coApplicantIncome?: string | number;
      income?: string | number;
      collateral?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
      dateOfBirth?: string;
      address?: string;
      notes?: string;
      pincode?: string;
      admissionStatus?: string;
      emailVerificationToken?: string;
    }
  ) {
    const cleanEmail = (body?.email || '').trim().toLowerCase();
    if (!body || (!body.userId && !cleanEmail)) {
      return {
        success: false,
        message: 'Email address or user ID is required to apply',
      };
    }

    const userRole = (req?.user?.role || '').toLowerCase();
    const isStaffOrAdmin =
      ['staff', 'admin', 'super_admin', 'support', 'it', 'agent', 'partner_agent'].includes(userRole) ||
      userRole.startsWith('bank_');

    // Safely parse amount to a number
    const amountVal = typeof body.amount === 'string' ? parseFloat(body.amount) : body.amount;

    if (isNaN(amountVal)) {
      return {
        success: false,
        message: 'Valid loan amount is required',
      };
    }

    const universityName = (body.university || (body as any).universityName || (body as any).targetUniversity || '').trim();
    if (!universityName) {
      return {
        success: false,
        message: 'University name is required',
      };
    }

    if (cleanEmail) {
      const emailCheck = await this.authService.checkDisposableEmail(cleanEmail);
      if (emailCheck.blocked) {
        return {
          success: false,
          message: emailCheck.reason || 'Temporary or disposable email addresses are not allowed. Please use your official personal email.',
        };
      }
    }

    if (body.coApplicantEmail) {
      const coAppCheck = await this.authService.checkDisposableEmail(body.coApplicantEmail);
      if (coAppCheck.blocked) {
        return {
          success: false,
          message: coAppCheck.reason || 'Co-applicant email is a temporary or blocked domain. Please provide an official personal email.',
        };
      }
    }

    // Resolve or auto-provision student user for lead capture
    let targetUser: any = null;
    if (body.userId && isStaffOrAdmin) {
      targetUser = await this.usersService.findById(body.userId);
    } else if (cleanEmail) {
      targetUser = await this.usersService.findOne(cleanEmail);
      if (!targetUser && req?.user?.id && req?.user?.email?.toLowerCase() === cleanEmail) {
        targetUser = await this.usersService.findById(req.user.id);
      }
    } else if (req?.user?.id) {
      targetUser = await this.usersService.findById(req.user.id);
    } else if (body.userId) {
      targetUser = await this.usersService.findById(body.userId);
    }

    if (req?.user && !isStaffOrAdmin && body.userId && body.userId !== req.user.id && req.user.email?.toLowerCase() === cleanEmail) {
      throw new ForbiddenException("Access denied: You cannot create applications for another student.");
    }

    if (!targetUser) {
      if (!cleanEmail) {
        return {
          success: false,
          message: 'Valid personal email is required to submit your loan application',
        };
      }

      if (isStaffOrAdmin) {
        this.authService.verifyStudentEmailToken(body.emailVerificationToken, cleanEmail);
      }

      // Auto-create student user account for new lead
      const otpVerifiedOnCreate = isStaffOrAdmin && Boolean(body.emailVerificationToken);
      targetUser = await this.usersService.create({
        email: cleanEmail,
        firstName: body.firstName?.trim() || undefined,
        lastName: body.lastName?.trim() || undefined,
        phoneNumber: body.phone?.trim() || undefined,
        mobile: body.phone?.trim() || undefined,
        dateOfBirth: body.dateOfBirth?.trim() || undefined,
        role: 'user',
        emailVerified: otpVerifiedOnCreate,
        phoneVerified: false,
        isRegistered: otpVerifiedOnCreate,
        registrationSource: isStaffOrAdmin ? 'staff_onboarding' : 'bulk_import',
      });
      console.log(`[AuthController.createApplication] Auto-created new user for lead: ${cleanEmail} (ID: ${targetUser.id})`);
    } else {
      // User already exists: mark verified if staff/admin supplied a valid OTP token
      if (isStaffOrAdmin && body.emailVerificationToken && (!targetUser.emailVerified || !targetUser.isRegistered)) {
        try {
          this.authService.verifyStudentEmailToken(body.emailVerificationToken, cleanEmail || targetUser.email);
          const verifiedUser = await this.usersService.markVerificationStatus(targetUser.id, {
            emailVerified: true,
            registrationSource: 'staff_onboarding',
          });
          if (verifiedUser) targetUser = verifiedUser;
        } catch {
          // Non-fatal for existing users
        }
      }

      // User already exists: update any missing basic profile fields
      const needsUpdate =
        (!targetUser.firstName && body.firstName?.trim()) ||
        (!targetUser.lastName && body.lastName?.trim()) ||
        (!targetUser.phoneNumber && body.phone?.trim()) ||
        (!targetUser.dateOfBirth && body.dateOfBirth?.trim());

      if (needsUpdate) {
        try {
          const updated = await this.usersService.updateUserDetails(
            cleanEmail || targetUser.email,
            targetUser.firstName || body.firstName?.trim(),
            targetUser.lastName || body.lastName?.trim(),
            targetUser.phoneNumber || body.phone?.trim(),
            targetUser.dateOfBirth || body.dateOfBirth?.trim(),
            undefined,
            undefined,
            body.pincode || targetUser.pincode,
            universityName || targetUser.targetUniversity,
            body.country || targetUser.studyDestination,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            targetUser.id
          );
          if (updated) {
            targetUser = updated;
          }
        } catch (updateErr) {
          console.warn('[AuthController.createApplication] Non-fatal user detail update notice:', updateErr);
        }
      }
    }

    const effectiveUserId = targetUser.id;

    try {
      const selectedBank = body.bank || 'Any Bank';
      const selectedCountry = body.country === 'Other' ? (body.otherCountry || 'Other') : (body.country || 'Global');
      const selectedLoanType = body.loanType || body.courseType || 'Postgraduate Abroad';

      const application = await this.usersService.createLoanApplication(effectiveUserId, {
        bank: selectedBank,
        loanType: selectedLoanType,
        amount: amountVal,
        courseType: body.courseType,
        country: selectedCountry,
        university: universityName,
        universityName: universityName,
        targetUniversity: universityName,
        hasCoApplicant: body.hasCoApplicant,
        coApplicant: body.coApplicant || body.coApplicantRelation,
        coApplicantName: body.coApplicantName,
        coApplicantPhone: body.coApplicantPhone,
        coApplicantEmail: body.coApplicantEmail,
        income: String(body.coApplicantIncome || body.income || ''),
        collateral: body.collateral,
        firstName: body.firstName,
        lastName: body.lastName,
        email: cleanEmail || targetUser.email,
        phone: body.phone,
        dateOfBirth: body.dateOfBirth,
        address: body.address,
        notes: body.notes,
        pincode: body.pincode,
        admissionStatus: body.admissionStatus,
        applicationNumber: undefined,
        status: 'submitted',
      }, isStaffOrAdmin);

      // Generate tokens only for already-authenticated sessions (logged-in user matching email, or staff/admin)
      let tokens: any = null;
      const isAuthenticatedSession = Boolean(
        isStaffOrAdmin ||
        (req?.user?.id && (!cleanEmail || req?.user?.email?.toLowerCase() === cleanEmail))
      );

      if (isAuthenticatedSession) {
        try {
          tokens = await this.authService.generateTokens(targetUser);
          if (tokens?.access_token) {
            setAuthCookies(res, {
              accessToken: tokens.access_token,
              refreshToken: tokens.refresh_token,
              role: targetUser.role,
            });
          }
        } catch (tokenErr) {
          console.warn('[AuthController.createApplication] Token generation error:', tokenErr);
        }
      } else {
        // Guest user: dispatch OTP so they can verify and login safely
        try {
          await this.authService.sendOtpUnified(cleanEmail || targetUser.email);
        } catch (otpErr) {
          console.warn('[AuthController.createApplication] Failed to automatically dispatch OTP to guest:', otpErr);
        }
      }

      return {
        success: true,
        application,
        user: {
          id: targetUser.id,
          email: targetUser.email,
          firstName: targetUser.firstName,
          lastName: targetUser.lastName,
          role: targetUser.role,
        },
        access_token: tokens?.access_token || null,
        refresh_token: tokens?.refresh_token || null,
        requiresOtp: !isAuthenticatedSession,
      };
    } catch (error) {
      console.error('Create application error:', error);
      throw error;
    }
  }

  /**
   * Get all entries from the separate ApplyLoan table (leads)
   * GET /auth/apply-loan-applications
   */
  @Get('apply-loan-applications')
  @UseGuards(StaffGuard)
  async getApplyLoanApplications() {
    try {
      const { data, error } = await this.usersService.getApplyLoanApplications();
      if (error) throw error;
      return {
        success: true,
        applications: data,
      };
    } catch (error) {
      console.error('Fetch apply loan applications error:', error);
      return {
        success: false,
        message: 'Could not fetch apply loan applications',
        error: error.message,
      };
    }
  }

  @Post('assign-all-unassigned')
  @UseGuards(StaffGuard)
  async assignAllUnassigned() {
    await this.usersService.backfillAndAutoAssignApplications();
    return { success: true, message: 'Triggered auto-assignment for unassigned applications.' };
  }

  @Post('reassign/:loanId')
  @UseGuards(StaffGuard)
  async reassignLoanFallback(
    @Param('loanId') loanId: string,
    @Body() body: { toStaffId: string; reason?: string },
    @Req() req: any,
  ) {
    const assignedBy = req.user?.id || req.user?.uid || 'admin';
    return await this.assignmentService.reassignLoan(
      loanId,
      body?.toStaffId,
      body?.reason || 'manual_fallback',
      assignedBy,
    );
  }

  /**
   * Get user's loan applications
   * POST /auth/applications
   * @body userId: string (required)
   * @returns { success: boolean, applications: [] }
   */
  @Post('applications')
  @UseGuards(OwnershipOrStaffGuard)
  async getApplications(@Body() body: { userId: string }) {
    if (!body || !body.userId) {
      return {
        success: false,
        message: 'User ID is required',
      };
    }
    try {
      const applications = await this.usersService.getUserApplications(body.userId);
      return {
        success: true,
        applications,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to fetch applications',
      };
    }
  }

  /**
   * Update loan application status
   * POST /auth/update-application/:id
   * @body status: string (required) - pending, processing, approved, rejected
   * @returns { success: boolean, application?: LoanApplication }
   */
  @Post('update-application/:id')
  @UseGuards(StaffGuard)
  async updateApplication(
    @Param('id') id: string,
    @Body() body: { status: string }
  ) {
    if (!body || !body.status) {
      return {
        success: false,
        message: 'Status is required',
      };
    }
    try {
      const application = await this.usersService.updateLoanApplicationStatus(id, body.status);
      return {
        success: true,
        application,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to update application',
      };
    }
  }

  /**
   * Delete a loan application
   * DELETE /auth/application/:id
   * @returns { success: boolean, message: string }
   */
  @Delete('application/:id')
  @UseGuards(AdminGuard)
  async deleteApplication(@Param('id') id: string) {
    try {
      await this.usersService.deleteLoanApplication(id);
      return {
        success: true,
        message: 'Application deleted successfully',
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to delete application',
      };
    }
  }

  // ==================== DOCUMENTS ====================

  /**
   * Upload or update document status
   * POST /auth/upload-document
   * @body userId: string, docType: string, uploaded: boolean, filePath?: string
   * @returns { success: boolean, document?: UserDocument }
   */
  @Post('upload-document')
  @UseGuards(OwnershipOrStaffGuard)
  async uploadDocument(@Body() body: {
    userId: string;
    docType: string;
    uploaded: boolean;
    filePath?: string;
  }) {
    if (!body || !body.userId || !body.docType) {
      return {
        success: false,
        message: 'User ID and Document Type are required',
      };
    }
    try {
      const document = await this.usersService.upsertUserDocument(body.userId, body.docType, {
        uploaded: body.uploaded,
        filePath: body.filePath,
        status: body.uploaded ? 'uploaded' : 'pending',
      });
      return {
        success: true,
        document,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to upload document',
      };
    }
  }

  /**
   * Get user's documents
   * POST /auth/documents
   * @body userId: string (required)
   * @returns { success: boolean, documents: [] }
   */
  @Post('documents')
  @UseGuards(OwnershipOrStaffGuard)
  async getDocuments(@Body() body: { userId: string }) {
    if (!body || !body.userId) {
      return {
        success: false,
        message: 'User ID is required',
      };
    }
    try {
      const documents = await this.usersService.getUserDocuments(body.userId);
      return {
        success: true,
        documents,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to fetch documents',
      };
    }
  }

  /**
   * Delete a document
   * DELETE /auth/document/:userId/:docType
   * @returns { success: boolean, message: string }
   */
  @Delete('document/:userId/:docType')
  @UseGuards(OwnershipOrStaffGuard)
  async deleteDocument(
    @Param('userId') userId: string,
    @Param('docType') docType: string
  ) {
    try {
      await this.usersService.deleteUserDocument(userId, docType);
      return {
        success: true,
        message: 'Document deleted successfully',
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to delete document',
      };
    }
  }

  /**
   * Delete logged-in user account (In-app self-service account deletion)
   * DELETE /auth/delete-account
   */
  @Delete('delete-account')
  @UseGuards(UserGuard)
  async deleteAccount(@Req() req: any, @Res({ passthrough: true }) res: any) {
    const user = req.user;
    if (!user || (!user.id && !user.sub)) {
      throw new UnauthorizedException('Authentication required to delete account');
    }

    const userId = user.id || user.sub;

    try {
      await this.usersService.deleteUser(userId);

      // Clear cookies if present
      if (res && res.clearCookie) {
        clearAuthCookies(res);
      }

      return {
        success: true,
        message: 'Account and associated personal data deleted successfully',
      };
    } catch (error: any) {
      return {
        success: false,
        message: error?.message || 'Failed to delete account',
        error: error?.message,
      };
    }
  }

  /**
   * Send OTP to verify a student's email before creating their account (Admin / Staff / Agent / Public Registration)
   * POST /auth/student-email/send-otp
   */
  @Post('student-email/send-otp')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async sendStudentVerificationOtp(@Body() body: { email: string }) {
    return this.authService.sendStudentVerificationOtp(body?.email);
  }

  /**
   * Verify student email OTP and return a short-lived emailVerificationToken
   * POST /auth/student-email/verify-otp
   */
  @Post('student-email/verify-otp')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async verifyStudentVerificationOtp(
    @Body() body: { email: string; otp: string; createUser?: boolean; name?: string; phone?: string },
  ) {
    return this.authService.verifyStudentVerificationOtp(body?.email, body?.otp, {
      createUser: body?.createUser,
      name: body?.name,
      phone: body?.phone,
    });
  }

  /* Mobile OTP endpoints temporarily disabled due to AWS SNS number issue
  /**
   * Send mobile verification OTP via AWS SNS
   * POST /auth/send-phone-otp
   *\/
  @UseGuards(UserGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('send-phone-otp')
  async sendPhoneOtp(@Req() req: any, @Body() body: { phoneNumber?: string }) {
    const userId = req.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }
    if (!body?.phoneNumber) {
      throw new BadRequestException('Phone number is required');
    }
    return this.authService.sendPhoneOtp(userId, body.phoneNumber);
  }

  /**
   * Verify mobile OTP sent via AWS SNS
   * POST /auth/verify-phone-otp
   *\/
  @UseGuards(UserGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('verify-phone-otp')
  async verifyPhoneOtp(@Req() req: any, @Body() body: { phoneNumber?: string; otp?: string }) {
    const userId = req.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }
    if (!body?.phoneNumber || !body?.otp) {
      throw new BadRequestException('Phone number and OTP are required');
    }
    return this.authService.verifyPhoneOtp(userId, body.phoneNumber, body.otp);
  }
  */

  /**
   * Public Account Deletion Request (Play Store Data Safety & DPDP Act compliance)
   * POST /auth/request-account-deletion
   */
  @Post('request-account-deletion')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async requestAccountDeletion(
    @Body() body: { email: string; phone?: string; reason?: string; details?: string }
  ) {
    if (!body || !body.email || typeof body.email !== 'string' || !body.email.includes('@')) {
      throw new BadRequestException('A valid registered email address is required');
    }

    const cleanEmail = body.email.trim().toLowerCase();

    try {
      const user = await this.usersService.findOne(cleanEmail);
      if (user && user.id) {
        await this.usersService.deleteUser(user.id);
      }
    } catch (e) {
      // Keep response consistent whether email exists or not to prevent user enumeration
    }

    return {
      success: true,
      message:
        'Account deletion request received. If an account is registered with this email, your credentials, personal profile, and non-statutory data will be deleted within 30 days pursuant to the DPDP Act 2023.',
    };
  }
}


