import { Controller, Get, Post, Body, UseGuards, Param, Put, Patch, Delete, Query, Req, BadRequestException, NotFoundException, Inject, forwardRef } from '@nestjs/common';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { AdminGuard } from '../auth/admin.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { StaffGuard } from '../auth/staff.guard';
import { OwnershipOrStaffGuard } from '../auth/ownership.guard';
import { EmailService } from '../auth/email.service';
import { AuditLogService } from '../auth/audit-log.service';
import { resolveRegistrationStatus } from '../common/registration-status.helper';
import * as fs from 'fs';
import * as path from 'path';

function getAgentProfilePath() {
    const dir = path.join(process.cwd(), 'scratch');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'agent_profiles.json');
}

function readAllAgentProfiles(): Record<string, any> {
    const file = getAgentProfilePath();
    if (!fs.existsSync(file)) return {};
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch {
        return {};
    }
}

function writeAgentProfile(agentId: string, payload: any) {
    const file = getAgentProfilePath();
    let data: Record<string, any> = {};
    if (fs.existsSync(file)) {
        try {
            data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
        } catch {}
    }
    data[agentId] = { ...(data[agentId] || {}), ...payload };
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    return data[agentId];
}

@Controller('users')
export class UsersController {
    constructor(
        private readonly usersService: UsersService,
        private readonly emailService: EmailService,
        private readonly auditLogService: AuditLogService,
        @Inject(forwardRef(() => AuthService))
        private readonly authService: AuthService,
    ) { }

    @Post('profile')
    @UseGuards(OwnershipOrStaffGuard)
    async getProfile(@Body() body: { email: string }) {
        if (!body || !body.email) {
            return {
                success: false,
                message: 'Email is required',
            };
        }
        const user = await this.usersService.findOne(body.email);

        if (!user) {
            return {
                success: false,
                message: 'User not found',
            };
        }

        // Format date of birth to DD-MM-YYYY if it exists
        let formattedDOB = '';
        if (user.dateOfBirth) {
            const date = new Date(user.dateOfBirth);
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            formattedDOB = `${day}-${month}-${year}`;
        }

        const safeJsonParse = (str: string) => {
            if (!str) return null;
            try {
                return typeof str === 'string' ? JSON.parse(str) : str;
            } catch (e) {
                return str;
            }
        };

        return {
            success: true,
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName || '',
                lastName: user.lastName || '',
                phoneNumber: user.phoneNumber || '',
                dateOfBirth: formattedDOB,
                mobile: user.mobile,
                role: user.role,
                registeredAtIndia: user.registeredAtIndia || '',
                panNumber: user.panNumber || '',
                aadhaarNumber: user.aadhaarNumber || '',
                fatherName: user.fatherName || '',
                permanentAddress: user.permanentAddress || '',
                gender: user.gender || '',
                documentVerified: user.documentVerified || false,
                status: user.status || 'pending',
                rejectionReason: user.rejectionReason || '',
                goal: user.goal || '',
                studyDestination: user.studyDestination || '',
                courseName: user.courseName || '',
                targetUniversity: user.targetUniversity || '',
                intakeSeason: user.intakeSeason || '',
                bachelorsDegree: user.bachelorsDegree || '',
                gpa: user.gpa || null,
                workExp: user.workExp || null,
                entranceTest: user.entranceTest || '',
                entranceScore: user.entranceScore || '',
                englishTest: user.englishTest || '',
                englishScore: user.englishScore || '',
                budget: user.budget || '',
                pincode: user.pincode || '',
                loanAmount: user.loanAmount || '',
                admitStatus: user.admitStatus || '',
                passport: safeJsonParse(user.passport),
                nationality: safeJsonParse(user.nationality),
                mailingAddress: safeJsonParse(user.mailingAddress),
                emergencyContact: safeJsonParse(user.emergencyContact),
                academic: safeJsonParse(user.academic),
                workExperience: safeJsonParse(user.workExperience),
                tests: safeJsonParse(user.tests),
                family: safeJsonParse(user.family),
                coApplicant: safeJsonParse(user.coApplicant),
                createdAt: user.createdAt || user.created_at || '',
            },
        };
    }

    @Get('admin/stats')
    @UseGuards(StaffGuard)
    async getUserStats() {
        return this.usersService.getUserStats();
    }

    @Get('admin/global-search')
    @UseGuards(StaffGuard)
    async adminGlobalSearch(@Query('q') q?: string) {
        const data = await this.usersService.adminGlobalSearch(q || '');
        return { success: true, data };
    }

    @Get('admin/audit-logs')
    @UseGuards(AdminGuard)
    async getSystemAuditLogs(
        @Query('entityType') entityType?: string,
        @Query('initiatedBy') initiatedBy?: string,
        @Query('limit') limit?: string,
        @Query('offset') offset?: string,
    ) {
        const logs = await this.auditLogService.getAllLogs(
            entityType,
            initiatedBy,
            limit ? parseInt(limit, 10) : 100,
            offset ? parseInt(offset, 10) : 0,
        );
        return { success: true, data: logs };
    }

    // Staff & Admin: list all users (limited fields)
    @Get('admin/list')
    @UseGuards(StaffGuard)
    async listUsers(
        @Req() req: any,
        @Query('limit') limit?: string,
        @Query('offset') offset?: string,
        @Query('search') search?: string,
        @Query('role') role?: string,
    ) {
        console.log('[UsersController.listUsers] Request received', { limit, offset, search, role });
        console.log('[UsersController.listUsers] Request Referer:', req.headers.referer || req.headers.referrer);
        try {
            const l = limit ? parseInt(limit, 10) : 30;
            const o = offset ? parseInt(offset, 10) : 0;

            const excludeRoles = req.user?.role === 'staff' ? ['admin', 'super_admin'] : [];

            console.log('[UsersController.listUsers] Calling usersService.findAll()...');
            const result = await this.usersService.findAll(l, o, search, role, excludeRoles);
            const users = result.data;
            const agentProfiles = readAllAgentProfiles();
            console.log(`[UsersController.listUsers] Found ${users?.length || 0} users (Total: ${result.total})`);

            if (!users) return { success: true, data: [], total: 0 };

            return {
                success: true,
                data: users.map(u => {
                    const ap = (u?.id && agentProfiles[u.id]) || {};
                    const reg = resolveRegistrationStatus(u);
                    return {
                        id: u?.id || '',
                        email: u?.email || '',
                        firstName: u?.firstName || '',
                        lastName: u?.lastName || '',
                        phoneNumber: u?.phoneNumber || '',
                        mobile: u?.mobile || '',
                        role: u?.role || 'user',
                        bank: u?.bank || '',
                        createdAt: u?.createdAt || u?.created_at || new Date().toISOString(),
                        registeredAtIndia: u?.registeredAtIndia || '',
                        emailVerified: reg.emailVerified,
                        emailVerifiedAt: reg.emailVerifiedAt,
                        phoneVerified: reg.phoneVerified,
                        phoneVerifiedAt: reg.phoneVerifiedAt,
                        isRegistered: reg.isRegistered,
                        registrationSource: reg.registrationSource,
                        registrationStatus: reg.registrationStatus,
                        last_login_at: u?.last_login_at || null,
                        last_login_location: u?.last_login_location || '',
                        last_login_device: u?.last_login_device || '',
                        last_login_ip: u?.last_login_ip || '',
                        staffId: u?.staffId || '',
                        officeId: u?.officeId || '',
                        officeLocation: u?.officeLocation || '',
                        status: u?.status || ap.status || 'active',
                        panNumber: u?.panNumber || ap.panNumber || '',
                        partnership: ap.partnership || '',
                        percentage: ap.percentage || '',
                        businessName: ap.businessName || '',
                        profilePhoto: ap.profilePhoto || '',
                        isDraft: (u?.status === 'draft' || ap.status === 'draft')
                    };
                }),
                total: result.total,
                limit: l,
                offset: o
            };
        } catch (error) {
            console.error('[UsersController.listUsers] Fatal Error:', error);
            return {
                success: false,
                message: error.message || 'Failed to list users',
                data: [],
                total: 0
            };
        }
    }

    @UseGuards(AdminGuard)
    @Post('make-admin')
    async makeAdmin(@Body() body: { email: string; role: string }) {
        if (!body || !body.email || !body.role) {
            return {
                success: false,
                message: 'Email and role are required',
            };
        }
        const allowedRoles = ['admin', 'user', 'staff', 'super_admin', 'agent', 'bank', 'student'];
        if (!allowedRoles.includes(body.role)) {
            return {
                success: false,
                message: `Invalid role. Allowed roles: ${allowedRoles.join(', ')}`,
            };
        }

        const user = await this.usersService.findOne(body.email);
        if (!user) {
            return {
                success: false,
                message: 'User not found',
            };
        }

        const updated = await this.usersService.updateUserRole(body.email, body.role as any);
        return {
            success: true,
            message: `User ${body.email} role updated to '${body.role}'`,
            user: {
                id: updated.id,
                email: updated.email,
                firstName: updated.firstName,
                lastName: updated.lastName,
                role: updated.role,
            },
        };
    }

    @UseGuards(AdminGuard)
    @Post('admin/send-email')
    async sendAdminEmail(
        @Body() body: {
            to: string;
            subject: string;
            content: string;
            role?: string;
            isBulk?: boolean
        }
    ) {
        if (!body || !body.subject || !body.content) {
            return { success: false, message: 'Subject and content are required' };
        }

        try {
            if (body.isBulk && body.role) {
                const users = await this.usersService.findAll(undefined, undefined, undefined, body.role);
                const filteredUsers = users.data.filter(u => u.role === body.role);

                for (const u of filteredUsers) {
                    await this.emailService.sendMail(
                        u.email,
                        body.subject,
                        `<div style="font-family: sans-serif; padding: 20px;">${body.content}</div>`,
                        body.content
                    );
                }

                return {
                    success: true,
                    message: `Email sent to ${filteredUsers.length} users with role '${body.role}'`
                };
            } else if (body.to) {
                await this.emailService.sendMail(
                    body.to,
                    body.subject,
                    `<div style="font-family: sans-serif; padding: 20px;">${body.content}</div>`,
                    body.content
                );
                return { success: true, message: `Email sent to ${body.to}` };
            } else {
                return { success: false, message: 'Recipient email or role is required' };
            }
        } catch (error) {
            console.error('Error sending admin email:', error);
            return { success: false, message: 'Failed to send email' };
        }
    }

    // ─── IT Personnel Management Endpoints ─────────────────────────────────
    @UseGuards(AdminGuard)
    @Get('admin/it-users')
    async getItUsers() {
        const users = await this.usersService.findItUsers();
        return { success: true, data: users };
    }

    @UseGuards(AdminGuard)
    @Post('admin/create-it')
    async createItUser(
        @Body() body: {
            email: string;
            password: string;
            firstName: string;
            lastName?: string;
            mobile?: string;
        }
    ) {
        if (!body.email || !body.password || !body.firstName) {
            throw new BadRequestException('Email, password, and first name are required');
        }
        if (body.password.trim().length < 6) {
            throw new BadRequestException('Password must be at least 6 characters');
        }
        const newUser = await this.usersService.createItUser(body);
        try {
            await this.emailService.sendItWelcomeEmail(
                newUser.email,
                `${newUser.firstName || ''} ${newUser.lastName || ''}`.trim() || 'IT Team Member',
                newUser.id
            );
        } catch (emailErr: any) {
            console.warn('[createItUser] IT welcome email non-blocking failed:', emailErr?.message);
        }
        return { success: true, message: 'IT user created successfully', user: newUser };
    }

    @UseGuards(AdminGuard)
    @Get('admin/it-users/:id/password')
    async getItUserPassword(@Param('id') id: string) {
        const user = await this.usersService.findById(id);
        if (!user || (user.role !== 'it' && user.role !== 'it_admin')) {
            throw new NotFoundException('IT User not found');
        }
        return {
            success: true,
            password: (user as any).plainPassword || null,
        };
    }

    @UseGuards(AdminGuard)
    @Delete('admin/it-users/:id')
    async deleteItUser(@Param('id') id: string) {
        return this.usersService.deleteItUser(id);
    }

    @UseGuards(AdminGuard)
    @Patch('admin/it-users/:id/password')
    async resetItPassword(
        @Param('id') id: string,
        @Body() body: { password: string }
    ) {
        if (!body.password || body.password.trim().length < 6) {
            throw new BadRequestException('Password must be at least 6 characters');
        }
        return this.usersService.updateItPassword(id, body.password);
    }

    @UseGuards(AdminGuard)
    @Post('admin/create')
    async adminCreateUser(
        @Body() body: {
            email: string;
            firstName: string;
            lastName: string;
            mobile: string;
            role: string;
            officeId?: string;
            officeLocation?: string;
            office?: string;
            // Staff mailbox isolation fields
            mailboxEmail?: string;
            mailboxPrefix?: string;
            canAccessSupport?: boolean;
            // Agent-specific fields
            partnership?: string;
            percentage?: string | number;
            panNumber?: string;
            pan?: string;
            profilePhoto?: string;
            profileImage?: string;
            businessName?: string;
            officeAddress?: string;
            gstin?: string;
            documents?: any[];
            isDraft?: boolean;
            status?: string;
            bank?: string;
            bankName?: string;
            branch?: string;
            emailVerificationToken?: string;
        }
    ) {
        console.log('=== ADMIN CREATE USER START ===');
        console.log('Request body:', body);

        const cleanEmail = (body.email || '').trim().toLowerCase();
        const roleLower = (body.role || '').toLowerCase().trim();

        if (!cleanEmail || !roleLower) {
            console.log('Validation failed: missing email or role');
            return { success: false, message: 'Email and role are required' };
        }

        if (roleLower === 'bank' && (!body.bank || !String(body.bank).trim())) {
            console.log('Validation failed: missing assigned lending bank partner for bank role');
            return {
                success: false,
                message: 'Assigned Lending Bank Partner is required. Please select a bank partner.'
            };
        }

        const existing = await this.usersService.findOne(cleanEmail);
        if (existing) {
            return { success: false, message: 'User with this email already exists' };
        }

        if (roleLower === 'user' || roleLower === 'student') {
            this.authService.verifyStudentEmailToken(body.emailVerificationToken, cleanEmail);
        }

        try {
            const isAgent = roleLower === 'agent' || roleLower === 'partner_agent';
            const isBank = roleLower === 'bank' || roleLower === 'partner_bank' || roleLower.startsWith('bank_');
            const isStaff = roleLower === 'staff' || roleLower === 'operations_staff';
            const isDraft = !!body.isDraft;
            const effectiveStatus = isDraft ? 'draft' : 'active';

            const isStudentRole = roleLower === 'user' || roleLower === 'student';
            const newUser = await this.usersService.create({
                email: cleanEmail,
                firstName: body.firstName,
                lastName: body.lastName,
                mobile: body.mobile,
                role: roleLower,
                officeId: body.officeId,
                officeLocation: body.officeLocation || body.office,
                bank: body.bank,
                mailboxEmail: body.mailboxEmail,
                mailboxPrefix: body.mailboxPrefix,
                canAccessSupport: body.canAccessSupport,
                password: Math.random().toString(36).slice(-12), // Generate a dummy password
                ...(isStudentRole
                    ? {
                          emailVerified: Boolean(body.emailVerificationToken),
                          phoneVerified: false,
                          isRegistered: Boolean(body.emailVerificationToken),
                          registrationSource: 'admin_portal',
                      }
                    : {}),
            });

            console.log('New user created:', {
                fullUser: JSON.stringify(newUser),
                hasId: !!newUser?.id,
                id: newUser?.id,
                keys: Object.keys(newUser || {})
            });

            if (isAgent) {
                // Persist full Agent Partner profile
                writeAgentProfile(newUser.id, {
                    id: newUser.id,
                    firstName: body.firstName,
                    lastName: body.lastName,
                    email: cleanEmail,
                    phoneNumber: body.mobile,
                    role: roleLower,
                    businessName: body.businessName || `${body.firstName || 'Agent'} Agency`,
                    partnership: body.partnership || 'Individual Consultant',
                    percentage: body.percentage || '1.5',
                    panNumber: body.panNumber || body.pan || '',
                    profilePhoto: body.profilePhoto || body.profileImage || '',
                    officeAddress: body.officeAddress || body.officeLocation || '',
                    gstin: body.gstin || '',
                    documents: body.documents || [],
                    status: effectiveStatus,
                    kycStatus: isDraft ? 'incomplete' : 'verified',
                    createdAt: new Date().toISOString(),
                });

                // Update status in User table if supported
                try {
                    await this.usersService.updateUserStatus(newUser.id, effectiveStatus);
                } catch (statusErr) {
                    console.warn('[adminCreateUser] Non-blocking status update failed:', statusErr);
                }

                // If final submission (not draft), dispatch the congratulations welcome email with portal link
                if (!isDraft) {
                    try {
                        console.log(`[adminCreateUser] Dispatching Agent welcome email to: ${cleanEmail}`);
                        await this.emailService.sendAgentWelcomeEmail(
                            cleanEmail,
                            `${body.firstName || ''} ${body.lastName || ''}`.trim() || 'Partner',
                            newUser.id,
                            body.partnership || 'Channel Partner',
                            body.percentage || '1.5'
                        );
                    } catch (emailErr: any) {
                        console.warn('[adminCreateUser] Agent welcome email non-blocking failed:', emailErr?.message);
                    }
                }
            } else if (isBank) {
                // Bank person registration: dispatch welcome email with dedicated Bank Login URL & Staff Login URL
                try {
                    console.log(`[adminCreateUser] Dispatching Bank Officer welcome email to: ${cleanEmail}`);
                    const officerName = `${body.firstName || ''} ${body.lastName || ''}`.trim() || 'Bank Officer';
                    await this.emailService.sendBankUserWelcomeEmail(
                        cleanEmail,
                        officerName,
                        newUser.id,
                        body.bank || body.bankName || 'Lending Partner Bank',
                        body.officeLocation || body.office || 'Central Lending Desk'
                    );
                } catch (emailErr: any) {
                    console.warn('[adminCreateUser] Bank welcome email non-blocking failed:', emailErr?.message);
                }
            } else if (isStaff) {
                // Staff member registration: dispatch official congrats & verified welcome email with staff login link
                try {
                    console.log(`[adminCreateUser] Dispatching Staff welcome email to: ${cleanEmail}`);
                    const staffName = `${body.firstName || ''} ${body.lastName || ''}`.trim() || 'Staff Member';
                    const staffId = (newUser as any)?.staffId || newUser.id;
                    await this.emailService.sendStaffWelcomeEmail(
                        cleanEmail,
                        staffName,
                        staffId,
                        body.officeLocation || body.office || body.branch || 'Main Operations Center',
                        body.mailboxEmail || undefined
                    );
                } catch (emailErr: any) {
                    console.warn('[adminCreateUser] Staff welcome email non-blocking failed:', emailErr?.message);
                }
            } else if (roleLower === 'user' || roleLower === 'student') {
                // Student registration from Admin or Staff portal: send polished student welcome email
                try {
                    console.log(`[adminCreateUser] Dispatching Student welcome email to: ${cleanEmail}`);
                    await this.emailService.sendDashboardWelcomeEmail(
                        cleanEmail,
                        body.firstName,
                        body.lastName,
                    );
                } catch (emailErr: any) {
                    console.warn('[adminCreateUser] Student welcome email non-blocking failed:', emailErr?.message);
                }
            } else {
                // Send standard welcome email for other non-agents
                try {
                    console.log(`[adminCreateUser] Dispatching standard welcome email to: ${cleanEmail}`);
                    await this.emailService.sendMail(
                        cleanEmail,
                        `Welcome to VidyaLoan - Your ${body.role} Account`,
                        `<div style="font-family: sans-serif; padding: 20px;">
                            <h2>Welcome, ${body.firstName}!</h2>
                            <p>Your account as an <strong>${body.role}</strong> has been created by the administrator.</p>
                            <p>You can now log in using your email: <strong>${cleanEmail}</strong></p>
                        </div>`,
                        `Welcome to VidyaLoan! Your ${body.role} account has been created.`
                    );
                } catch (emailErr: any) {
                    console.warn('Email sending failed (non-blocking):', emailErr?.message);
                }
            }

            const responseUser = {
                id: newUser?.id,
                email: newUser?.email,
                firstName: newUser?.firstName,
                lastName: newUser?.lastName,
                role: newUser?.role,
                status: effectiveStatus,
                isDraft
            };

            console.log('Sending response:', { success: true, user: responseUser });

            const finalResponse = {
                success: true,
                message: isDraft 
                    ? 'Agent profile saved as draft successfully' 
                    : (isAgent 
                        ? 'Agent profile created and welcome email sent with login link' 
                        : (body.role === 'bank' || body.role === 'partner_bank'
                            ? 'Bank Officer profile created and welcome email sent with login link'
                            : (body.role === 'staff'
                                ? 'Staff profile created and welcome email sent with login link'
                                : 'User created successfully'))),
                user: responseUser,
                isDraft
            };

            console.log('=== ADMIN CREATE USER END ===');
            console.log('Final Response:', JSON.stringify(finalResponse, null, 2));
            return finalResponse;
        } catch (error) {
            console.error('=== ERROR IN ADMIN CREATE USER ===');
            const errorMsg = error?.message || 'Failed to create user';
            const errorResponse = { success: false, message: errorMsg, error: errorMsg };
            console.error('Error Response:', JSON.stringify(errorResponse, null, 2));
            return errorResponse;
        }
    }

    @UseGuards(StaffGuard)
    @Post('admin/update-details')
    async adminUpdateUser(@Req() req: any, @Body() body: any) {
        try {
            if (!body || (!body.email && !body.userId)) {
                return { success: false, message: 'Email or userId is required' };
            }

            let targetUser: any = null;
            if (body.userId) {
                targetUser = await this.usersService.findById(body.userId);
            }
            if (!targetUser && body.email) {
                targetUser = await this.usersService.findOne(body.email);
            }

            const updated = await this.usersService.updateUserDetails(
                body.email,
                body.firstName,
                body.lastName,
                body.phoneNumber,
                body.dateOfBirth,
                body.intakeSeason,
                body.profileImage,
                body.pincode,
                body.targetUniversity,
                body.studyDestination,
                body.fatherName,
                body.motherName,
                body.family,
                body.coApplicant,
                body.academic,
                body.userId,
                body.passport,
                body.officeId,
                body.officeLocation || body.office,
                body.bank,
                body.mailboxEmail,
                body.mailboxPrefix,
                body.canAccessSupport,
                body.staffId,
                body.isOnLeave,
                body.isResigned,
                body.role,
                body.department,
                body.designation,
                true // allowEmailUpdate is true for administrators
            );

            if (this.auditLogService && req.user) {
                await this.auditLogService.logAction(
                    'USER_DETAILS_UPDATED_BY_ADMIN',
                    'User',
                    targetUser?.id || body.userId || updated?.id,
                    req.user,
                    {
                        targetUserId: targetUser?.id || body.userId,
                        targetEmail: targetUser?.email || body.email,
                        updated: {
                            firstName: body.firstName,
                            lastName: body.lastName,
                            phoneNumber: body.phoneNumber,
                            email: body.email,
                            role: body.role,
                        },
                    },
                    req
                );
            }

            return { success: true, message: 'User updated successfully', user: updated };
        } catch (error: any) {
            console.error('[adminUpdateUser] Error updating user details:', error);
            return { success: false, message: error?.message || 'Failed to update user details' };
        }
    }

    /**
     * Staff updating student details with audit logging
     * POST /users/staff/update-student
     */
    @UseGuards(StaffGuard)
    @Post('staff/update-student')
    async staffUpdateStudent(@Req() req: any, @Body() body: any) {
        try {
            if (!body || (!body.email && !body.userId)) {
                return { success: false, message: 'Email or userId is required' };
            }

            let targetStudent: any = null;
            if (body.userId) {
                targetStudent = await this.usersService.findById(body.userId);
            }
            if (!targetStudent && body.email) {
                targetStudent = await this.usersService.findOne(body.email);
            }

            if (!targetStudent) {
                return { success: false, message: 'Student user not found' };
            }

            const previousDetails = {
                firstName: targetStudent.firstName,
                lastName: targetStudent.lastName,
                phoneNumber: targetStudent.phoneNumber,
                dateOfBirth: targetStudent.dateOfBirth,
                targetUniversity: targetStudent.targetUniversity,
                studyDestination: targetStudent.studyDestination,
                fatherName: targetStudent.fatherName,
                motherName: targetStudent.motherName,
            };

            const updated = await this.usersService.updateUserDetails(
                targetStudent.email,
                body.firstName,
                body.lastName,
                body.phoneNumber,
                body.dateOfBirth,
                body.intakeSeason,
                body.profileImage,
                body.pincode,
                body.targetUniversity,
                body.studyDestination,
                body.fatherName,
                body.motherName,
                body.family,
                body.coApplicant,
                body.academic,
                targetStudent.id,
                body.passport,
                body.officeId,
                body.officeLocation || body.office,
                body.bank,
                body.mailboxEmail,
                body.mailboxPrefix,
                body.canAccessSupport,
                body.staffId,
                body.isOnLeave,
                body.isResigned,
                body.role,
                body.department,
                body.designation,
                false // allowEmailUpdate is false: staff cannot directly change email without verification
            );

            if (this.auditLogService && req.user) {
                await this.auditLogService.logAction(
                    'STUDENT_UPDATED_BY_STAFF',
                    'User',
                    targetStudent.id,
                    req.user,
                    {
                        targetUserId: targetStudent.id,
                        targetEmail: targetStudent.email,
                        previous: previousDetails,
                        updated: {
                            firstName: body.firstName,
                            lastName: body.lastName,
                            phoneNumber: body.phoneNumber,
                            dateOfBirth: body.dateOfBirth,
                            targetUniversity: body.targetUniversity,
                            studyDestination: body.studyDestination,
                            fatherName: body.fatherName,
                            motherName: body.motherName,
                        },
                    },
                    req
                );
            }

            return { success: true, message: 'Student details updated successfully by staff', user: updated };
        } catch (error: any) {
            console.error('[staffUpdateStudent] Error updating student details:', error);
            return { success: false, message: error?.message || 'Failed to update student details' };
        }
    }

    @UseGuards(StaffGuard)
    @Post('admin/update-status')
    async adminUpdateUserStatus(
        @Body() body: {
            userId: string;
            status: string;
            rejectionReason?: string
        }
    ) {
        if (!body || !body.userId || !body.status) {
            return { success: false, message: 'User ID and status are required' };
        }

        console.log(`[UsersController.adminUpdateUserStatus] Status change request for user ${body.userId} to ${body.status}`);

        const updated = await this.usersService.updateUserStatus(
            body.userId,
            body.status,
            body.rejectionReason
        );

        return {
            success: true,
            message: 'User status updated successfully',
            user: {
                id: updated.id,
                email: updated.email,
                status: updated.status,
                rejectionReason: updated.rejectionReason
            }
        };
    }

    @UseGuards(StaffGuard)
    @Get('admin/:id')
    async getUserById(@Param('id') id: string) {
        if (!id) {
            return {
                success: false,
                message: 'User ID is required',
            };
        }
        try {
            const user = await this.usersService.findById(id);

            if (!user) {
                return {
                    success: false,
                    message: 'User not found',
                };
            }

            // Format date of birth to DD-MM-YYYY if it exists
            let formattedDOB = '';
            if (user.dateOfBirth) {
                const date = new Date(user.dateOfBirth);
                const day = String(date.getDate()).padStart(2, '0');
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const year = date.getFullYear();
                formattedDOB = `${day}-${month}-${year}`;
            }

            const safeJsonParse = (str: string) => {
                if (!str) return null;
                try {
                    return typeof str === 'string' ? JSON.parse(str) : str;
                } catch (e) {
                    return str;
                }
            };

            const reg = resolveRegistrationStatus(user);

            return {
                success: true,
                data: {
                    id: user.id,
                    email: user.email,
                    firstName: user.firstName || '',
                    lastName: user.lastName || '',
                    phoneNumber: user.phoneNumber || '',
                    dateOfBirth: formattedDOB,
                    mobile: user.mobile,
                    role: user.role,
                    bank: user.bank || '',
                    registeredAtIndia: user.registeredAtIndia || '',
                    emailVerified: reg.emailVerified,
                    emailVerifiedAt: reg.emailVerifiedAt,
                    phoneVerified: reg.phoneVerified,
                    phoneVerifiedAt: reg.phoneVerifiedAt,
                    isRegistered: reg.isRegistered,
                    registrationSource: reg.registrationSource,
                    registrationStatus: reg.registrationStatus,
                    panNumber: user.panNumber || '',
                    aadhaarNumber: user.aadhaarNumber || '',
                    fatherName: user.fatherName || '',
                    motherName: user.motherName || '',
                    coApplicantName: user.coApplicantName || '',
                    coApplicantPhone: user.coApplicantPhone || '',
                    coApplicantEmail: user.coApplicantEmail || '',
                    coApplicantRelation: user.coApplicantRelation || '',
                    coApplicantIncome: user.coApplicantIncome || user.coApplicant?.income || user.coApplicant?.monthlyIncome || '',
                    permanentAddress: user.permanentAddress || '',
                    gender: user.gender || '',
                    documentVerified: user.documentVerified || false,
                    status: user.status || 'pending',
                    rejectionReason: user.rejectionReason || '',
                    goal: user.goal || '',
                    studyDestination: user.studyDestination || '',
                    courseName: user.courseName || '',
                    targetUniversity: user.targetUniversity || '',
                    intakeSeason: user.intakeSeason || '',
                    bachelorsDegree: user.bachelorsDegree || '',
                    gpa: user.gpa || null,
                    workExp: user.workExp || null,
                    entranceTest: user.entranceTest || '',
                    entranceScore: user.entranceScore || '',
                    englishTest: user.englishTest || '',
                    englishScore: user.englishScore || '',
                    budget: user.budget || '',
                    pincode: user.pincode || '',
                    loanAmount: user.loanAmount || '',
                    admitStatus: user.admitStatus || '',
                    passport: safeJsonParse(user.passport),
                    nationality: safeJsonParse(user.nationality),
                    mailingAddress: safeJsonParse(user.mailingAddress),
                    emergencyContact: safeJsonParse(user.emergencyContact),
                    academic: safeJsonParse(user.academic),
                    workExperience: safeJsonParse(user.workExperience),
                    tests: safeJsonParse(user.tests),
                    family: safeJsonParse(user.family),
                    coApplicant: safeJsonParse(user.coApplicant),
                    parents: user.parents || [],
                    staffId: user.staffId || '',
                    mailboxEmail: user.mailboxEmail || '',
                    mailboxPrefix: user.mailboxPrefix || '',
                    canAccessSupport: user.canAccessSupport ?? false,
                    officeId: user.officeId || '',
                    officeLocation: user.officeLocation || (user.office ? `${user.office.name}, ${user.office.city}` : ''),
                    office: user.office || null,
                    isOnLeave: user.staffProfile?.isOnLeave ?? user.isOnLeave ?? false,
                    isResigned: (user.staffProfile && user.staffProfile.isAvailable === false && !user.staffProfile.isOnLeave) || user.status === 'resigned' || user.isResigned || false,
                    department: user.department || user.staffProfile?.specialization || 'Loan Verification & Operations',
                    designation: user.designation || user.staffProfile?.staffRole || 'Senior Education Loan Advisor',
                    staffProfile: user.staffProfile || null,
                    last_login_at: user.last_login_at || null,
                    last_login_ip: user.last_login_ip || '',
                    last_login_device: user.last_login_device || '',
                    last_login_location: user.last_login_location || '',
                    createdAt: user.createdAt || user.created_at || '',
                    updatedAt: user.updatedAt || user.updated_at || '',
                },
            };
        } catch (error) {
            console.error('Error fetching user details by ID:', error);
            return {
                success: false,
                message: 'Failed to fetch user details',
                error: error?.message,
            };
        }
    }

    @UseGuards(StaffGuard)
    @Get('admin/:id/activity')
    async getUserActivity(@Param('id') id: string) {
        if (!id) {
            return {
                success: false,
                message: 'User ID is required',
            };
        }
        return this.usersService.getUserActivity(id);
    }

    @UseGuards(AdminGuard)
    @Delete('admin/:id')
    async deleteUser(@Param('id') id: string) {
        if (!id) {
            return { success: false, message: 'User ID is required' };
        }
        try {
            await this.usersService.deleteUser(id);
            return { success: true, message: 'User deleted successfully' };
        } catch (error) {
            console.error('Error deleting user by admin:', error);
            return { success: false, message: 'Failed to delete user', error: error?.message };
        }
    }

    @UseGuards(StaffGuard)
    @Post('admin/parents')
    async upsertParents(@Body() body: { userId: string; relation: string; name?: string; aadharNumber?: string; panNumber?: string }) {
        if (!body.userId || !body.relation) {
            return { success: false, message: 'userId and relation are required' };
        }
        try {
            const result = await this.usersService.upsertParentRecord(body.userId, body.relation, {
                name: body.name,
                aadharNumber: body.aadharNumber,
                panNumber: body.panNumber,
            });
            return { success: true, data: result };
        } catch (error) {
            console.error('Error upserting parent record:', error);
            return { success: false, message: 'Failed to upsert parent record', error: error?.message };
        }
    }
}

