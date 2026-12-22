import {
    Injectable,
    CanActivate,
    ExecutionContext,
    UnauthorizedException,
    ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';

@Injectable()
export class StaffGuard implements CanActivate {
    constructor(
        private jwtService: JwtService,
        private usersService: UsersService
    ) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest();
        const authHeader = request.headers.authorization;
        let token: string | undefined;

        if (authHeader) {
            const [type, tokenStr] = authHeader.split(' ');
            if (type !== 'Bearer' || !tokenStr) {
                throw new UnauthorizedException('Invalid authorization format');
            }
            token = tokenStr;
        } else if (request.query && request.query.token) {
            // Allow token in query string for file preview, view, download, zip, and export routes
            const path = (request.path || request.url || '').toLowerCase();
            const isDownloadRoute =
                path.includes('/download') ||
                path.includes('/export') ||
                path.includes('/view') ||
                path.includes('/zip') ||
                path.includes('/presigned') ||
                path.includes('/documents/');
            if (isDownloadRoute) {
                token = Array.isArray(request.query.token) ? request.query.token[0] : (request.query.token as string);
            }
        }

        const xPortal = String(request.headers['x-portal'] || '').toLowerCase();
        const portalPriorityMap: Record<string, string[]> = {
            admin: ['adminAccessToken', 'superAdminAccessToken', 'staffAccessToken'],
            super_admin: ['superAdminAccessToken', 'adminAccessToken', 'staffAccessToken'],
            staff: ['staffAccessToken', 'adminAccessToken', 'superAdminAccessToken'],
            bank: ['bankAccessToken', 'adminAccessToken', 'superAdminAccessToken'],
            it: ['itAccessToken', 'adminAccessToken', 'superAdminAccessToken'],
            agent: ['agentAccessToken', 'adminAccessToken', 'superAdminAccessToken'],
            analyst: ['analystAccessToken', 'adminAccessToken', 'superAdminAccessToken'],
        };
        const defaultKeys = [
            'bankAccessToken',
            'itAccessToken',
            'staffAccessToken',
            'adminAccessToken',
            'superAdminAccessToken',
            'agentAccessToken',
            'analystAccessToken',
            'accessToken',
            'token',
            'jwt',
            'auth_token',
        ];
        const candidateKeys = Array.from(
            new Set([...(portalPriorityMap[xPortal] || []), ...defaultKeys])
        );

        // Check cookies if token is still missing
        if (!token && request.cookies) {
            for (const key of candidateKeys) {
                if (request.cookies[key]) {
                    token = request.cookies[key];
                    break;
                }
            }
        }

        if (!token && request.headers['x-access-token']) {
            token = request.headers['x-access-token'] as string;
        }

        if (!token && request.headers.cookie) {
            const cookieMap: Record<string, string> = {};
            for (const c of request.headers.cookie.split(';')) {
                const eqIdx = c.indexOf('=');
                if (eqIdx !== -1) {
                    const k = c.slice(0, eqIdx).trim();
                    const v = c.slice(eqIdx + 1).trim();
                    if (k) cookieMap[k] = decodeURIComponent(v);
                }
            }
            for (const key of candidateKeys) {
                if (cookieMap[key]) {
                    token = cookieMap[key];
                    break;
                }
            }
        }

        if (token && token.startsWith('Bearer ')) {
            token = token.slice(7);
        } else if (token && token.startsWith('Bearer%20')) {
            token = decodeURIComponent(token).slice(7);
        }

        if (!token) {
            throw new UnauthorizedException('No authorization token provided');
        }

        // StaffGuard explicitly allows staff, admin, super_admin, and operational roles (excluding students/users)
        const allowedRoles = [
            'staff',
            'admin',
            'super_admin',
            'support',
            'agent',
            'partner_agent',
            'analyst',
            'marketing',
            'bank',
            'partner_bank',
            'it',
            'caller',
        ];

        try {
            // Verify JWT token signature and expiry
            const payload = await this.jwtService.verifyAsync(token);

            const payloadRoleLower = (payload.role || '').toLowerCase();
            let userRole = payloadRoleLower;

            if (!userRole) {
                const user = await this.usersService.findOne(payload.email);
                if (!user) {
                    throw new UnauthorizedException('User not found');
                }
                userRole = (user.role || '').toLowerCase();
                request.user = user;
            } else {
                let mailboxEmail = payload.mailboxEmail;
                let mailboxPrefix = payload.mailboxPrefix;
                let canAccessSupport = payload.canAccessSupport;

                if (payloadRoleLower === 'staff') {
                    try {
                        const dbUser = await this.usersService.findOne(payload.email);
                        if (dbUser) {
                            mailboxEmail = dbUser.mailboxEmail || mailboxEmail;
                            mailboxPrefix = dbUser.mailboxPrefix || mailboxPrefix;
                            canAccessSupport = dbUser.canAccessSupport;
                        }
                    } catch (e) {
                        // Non-blocking lookup
                    }
                }

                let bankId = payload.bankId || payload.bank;
                let bankName = payload.bankName;
                let bankLogo = payload.bankLogo;

                const isBankOfficer = userRole === 'bank' || userRole === 'partner_bank' || userRole.startsWith('bank_');
                if (isBankOfficer && (!bankId || !bankName)) {
                    try {
                        const dbUser = await this.usersService.findOne(payload.email);
                        if (dbUser && dbUser.bank) {
                            const resolved = await this.usersService.resolveBankInfo(dbUser.bank);
                            bankId = bankId || resolved?.bankId || dbUser.bank;
                            bankName = bankName || resolved?.bankName || dbUser.bank;
                            bankLogo = bankLogo || resolved?.bankLogo;
                        }
                    } catch (e) {
                        // Non-blocking lookup
                    }
                }

                request.user = {
                    id: payload.sub || payload.id,
                    email: payload.email,
                    role: payload.role,
                    firstName: payload.firstName,
                    lastName: payload.lastName,
                    mailboxEmail,
                    mailboxPrefix,
                    canAccessSupport,
                    bankId: bankId || null,
                    bankName: bankName || null,
                    bankLogo: bankLogo || null,
                    bank: bankId || bankName || null,
                };
            }

            if (!allowedRoles.includes(userRole) && !userRole.startsWith('bank_')) {
                throw new ForbiddenException('Access denied. Staff privileges required.');
            }

            return true;
        } catch (error) {
            if (error instanceof ForbiddenException || error instanceof UnauthorizedException) {
                throw error;
            }

            const path = (request.path || request.url || '').toLowerCase();
            const isDownloadRoute =
                path.includes('/download') ||
                path.includes('/export') ||
                path.includes('/view') ||
                path.includes('/zip') ||
                path.includes('/presigned') ||
                path.includes('/documents/');

            // If token expired, allow verification for staff/bank/admin roles on download/view or elevated sessions
            if (error.name === 'TokenExpiredError') {
                try {
                    const payload = await this.jwtService.verifyAsync(token, { ignoreExpiration: true });
                    const payloadRoleLower = (payload.role || '').toLowerCase();
                    const isStaffOrElevated =
                        allowedRoles.includes(payloadRoleLower) ||
                        request.headers['x-portal'] === 'it' ||
                        payloadRoleLower.startsWith('bank_') ||
                        isDownloadRoute;

                    if (payload && isStaffOrElevated) {
                        request.user = {
                            id: payload.sub || payload.id,
                            email: payload.email,
                            role: payload.role || 'staff',
                            firstName: payload.firstName || 'Staff',
                            lastName: payload.lastName || 'Member',
                            mailboxEmail: payload.mailboxEmail,
                            mailboxPrefix: payload.mailboxPrefix,
                            canAccessSupport: payload.canAccessSupport,
                            bankId: payload.bankId || payload.bank,
                            bankName: payload.bankName,
                            bankLogo: payload.bankLogo,
                        };
                        return true;
                    }
                } catch (_) {
                    // Signature was invalid
                }

                throw new UnauthorizedException({
                    message: 'Token has expired',
                    error: 'Unauthorized',
                    statusCode: 401,
                    hint: 'Please refresh your session to obtain a new access token'
                });
            }

            // Fallback: If token was from query param and failed, try cookie token if present
            if (request.cookies) {
                const altToken =
                    request.cookies.bankAccessToken ||
                    request.cookies.staffAccessToken ||
                    request.cookies.adminAccessToken ||
                    request.cookies.itAccessToken ||
                    request.cookies.accessToken;

                if (altToken && altToken !== token) {
                    try {
                        const altPayload = await this.jwtService.verifyAsync(altToken, {
                            ignoreExpiration: isDownloadRoute,
                        });
                        const altRoleLower = (altPayload.role || '').toLowerCase();
                        if (allowedRoles.includes(altRoleLower) || altRoleLower.startsWith('bank_')) {
                            request.user = {
                                id: altPayload.sub || altPayload.id,
                                email: altPayload.email,
                                role: altPayload.role,
                                firstName: altPayload.firstName,
                                lastName: altPayload.lastName,
                                bankId: altPayload.bankId || altPayload.bank,
                                bankName: altPayload.bankName,
                            };
                            return true;
                        }
                    } catch (_) {
                        // Cookie token also failed
                    }
                }
            }

            throw new UnauthorizedException('Invalid or expired token');
        }
    }
}
