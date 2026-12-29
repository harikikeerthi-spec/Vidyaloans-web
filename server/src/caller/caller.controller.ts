import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Headers,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CallerService } from './caller.service';
import { DialerService } from './dialer.service';
import { StaffGuard } from '../auth/staff.guard';
import { UsersService } from '../users/users.service';

@Controller('caller')
@UseGuards(StaffGuard)
export class CallerController {
  constructor(
    private readonly callerService: CallerService,
    private readonly dialerService: DialerService,
    private readonly usersService: UsersService,
  ) {}

  @Get('leads')
  async getLeads(
    @Query('status') status?: string,
    @Query('batchId') batchId?: string,
    @Query('search') search?: string,
  ) {
    return this.callerService.getLeads({ status, batchId, search });
  }

  @Post('import')
  async importBulk(@Body() body: Record<string, any>, @Req() req: any) {
    return this.callerService.importBulk(
      {
        batchName: body?.batchName,
        assignedTo: body?.assignedTo,
        rows: Array.isArray(body?.rows) ? body.rows : [],
      },
      req?.user,
    );
  }

  @Post('leads')
  async createLead(@Body() body: Record<string, any>, @Req() req: any) {
    return this.callerService.createSingleLead(body || {}, req?.user);
  }

  @Patch('leads/:id')
  async logCallOutcome(
    @Param('id') id: string,
    @Body() body: Record<string, any>,
    @Req() req: any,
  ) {
    return this.callerService.logCallOutcome(id, body || {}, req?.user);
  }

  @Post('leads/:id/convert')
  async convertToLead(@Param('id') id: string, @Req() req: any) {
    return this.callerService.convertToLead(id, req?.user);
  }

  @Delete('leads/:id')
  async deleteLead(@Param('id') id: string) {
    return this.callerService.deleteLead(id);
  }

  @Delete('batches/:batchId')
  async deleteBatch(@Param('batchId') batchId: string) {
    return this.callerService.deleteBatch(batchId);
  }

  @Get('dialer/status')
  getDialerStatus() {
    return this.dialerService.getConfigStatus();
  }

  @Post('dialer/pair')
  async pairDialer(
    @Body() body: Record<string, any>,
    @Headers('x-portal') portalHeader?: string,
    @Req() req?: any,
  ) {
    const user = req?.user || {};
    let resolvedPhone = body?.phone || user.mobile || user.phoneNumber;
    if (!resolvedPhone && user.email) {
      try {
        const dbUser = await this.usersService.findOne(user.email);
        resolvedPhone = dbUser?.mobile || dbUser?.phoneNumber || resolvedPhone;
      } catch {
        // non-blocking lookup
      }
    }
    const name =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'VidyaLoans User';
    const dashboardType = body?.dashboardType || portalHeader || user.role || 'Dashboard';
    return this.dialerService.createPairing({
      name,
      phone: resolvedPhone,
      email: user.email,
      dashboardType: String(dashboardType),
      agentRole: user.role,
    });
  }

  @Post('dialer/call')
  async initiateDialerCall(@Body() body: Record<string, any>, @Req() req: any) {
    const user = req?.user || {};
    const callerName =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'Staff';
    return this.dialerService.initiateCall({
      phoneNumber: String(body?.phoneNumber || body?.phone || ''),
      leadId: body?.leadId ? String(body.leadId) : undefined,
      leadName: body?.leadName ? String(body.leadName) : undefined,
      callerId: user.id ? String(user.id) : undefined,
      callerEmail: user.email ? String(user.email) : undefined,
      callerName,
      callerPhone: body?.agentPhone || body?.callerPhone || user.mobile || user.phoneNumber || undefined,
      agentPhone: body?.agentPhone ? String(body.agentPhone) : undefined,
      webAccessToken: body?.webAccessToken ? String(body.webAccessToken) : undefined,
      pairingCode: body?.pairingCode ? String(body.pairingCode) : undefined,
      dashboardType: body?.dashboardType ? String(body.dashboardType) : undefined,
    });
  }

  @Get('dialer/logs')
  async getDialerLogs(
    @Query('phoneNumber') phoneNumber?: string,
    @Query('leadId') leadId?: string,
    @Query('callerEmail') callerEmail?: string,
    @Query('limit') limit?: string,
  ) {
    return this.dialerService.getCallLogs({
      phoneNumber,
      leadId,
      callerEmail,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('dialer/recordings')
  async getDialerRecordings(
    @Query('phoneNumber') phoneNumber?: string,
    @Query('leadId') leadId?: string,
    @Query('callerEmail') callerEmail?: string,
    @Query('limit') limit?: string,
  ) {
    return this.dialerService.getCallRecordings({
      phoneNumber,
      leadId,
      callerEmail,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('dialer/recordings/transcribe')
  async transcribeDialerRecording(
    @Body()
    body: {
      callId?: string;
      s3Key?: string;
      filename?: string;
      phoneNumber?: string;
      leadName?: string;
      callerName?: string;
    },
  ) {
    return this.dialerService.transcribeRecording(body || {});
  }
}

@Controller('caller/dialer')
export class DialerWebhookController {
  constructor(private readonly dialerService: DialerService) {}

  @Post('webhook')
  handleWebhook(
    @Body() body: Record<string, any>,
    @Headers('x-dialer-signature') signature?: string,
    @Headers('x-dialer-timestamp') timestamp?: string,
    @Headers('x-dialer-secret') headerSecret?: string,
    @Query('secret') querySecret?: string,
    @Req() req?: any,
  ) {
    const rawBody = req?.rawBody ? String(req.rawBody) : JSON.stringify(body || {});
    return this.dialerService.handleWebhook(body || {}, {
      rawBody,
      signature,
      timestamp,
      secret: headerSecret || querySecret,
    });
  }
}

@Controller('dialer')
export class UniversalDialerController {
  constructor(
    private readonly dialerService: DialerService,
    private readonly usersService: UsersService,
  ) {}

  @Get('status')
  @UseGuards(StaffGuard)
  getStatus() {
    return this.dialerService.getConfigStatus();
  }

  @Post('pair')
  @UseGuards(StaffGuard)
  async pair(
    @Body() body: Record<string, any>,
    @Headers('x-portal') portalHeader?: string,
    @Req() req?: any,
  ) {
    const user = req?.user || {};
    let resolvedPhone = body?.phone || user.mobile || user.phoneNumber;
    if (!resolvedPhone && user.email) {
      try {
        const dbUser = await this.usersService.findOne(user.email);
        resolvedPhone = dbUser?.mobile || dbUser?.phoneNumber || resolvedPhone;
      } catch {
        // non-blocking lookup
      }
    }
    const name =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'VidyaLoans User';
    const dashboardType = body?.dashboardType || portalHeader || user.role || 'Dashboard';
    return this.dialerService.createPairing({
      name,
      phone: resolvedPhone,
      email: user.email,
      dashboardType: String(dashboardType),
      agentRole: user.role,
    });
  }

  @Post('call')
  @UseGuards(StaffGuard)
  async call(@Body() body: Record<string, any>, @Req() req: any) {
    const user = req?.user || {};
    const callerName =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'Staff';
    return this.dialerService.initiateCall({
      phoneNumber: String(body?.phoneNumber || body?.phone || ''),
      leadId: body?.leadId ? String(body.leadId) : undefined,
      leadName: body?.leadName ? String(body.leadName) : undefined,
      externalRef: body?.externalRef ? String(body.externalRef) : undefined,
      callerId: user.id ? String(user.id) : undefined,
      callerEmail: user.email ? String(user.email) : undefined,
      callerName,
      callerPhone: body?.agentPhone || body?.callerPhone || user.mobile || user.phoneNumber || undefined,
      agentPhone: body?.agentPhone ? String(body.agentPhone) : undefined,
      webAccessToken: body?.webAccessToken ? String(body.webAccessToken) : undefined,
      pairingCode: body?.pairingCode ? String(body.pairingCode) : undefined,
      dashboardType: body?.dashboardType ? String(body.dashboardType) : undefined,
    });
  }

  @Get('logs')
  @UseGuards(StaffGuard)
  async logs(
    @Query('phoneNumber') phoneNumber?: string,
    @Query('leadId') leadId?: string,
    @Query('callerEmail') callerEmail?: string,
    @Query('limit') limit?: string,
  ) {
    return this.dialerService.getCallLogs({
      phoneNumber,
      leadId,
      callerEmail,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('recordings')
  @UseGuards(StaffGuard)
  async recordings(
    @Query('phoneNumber') phoneNumber?: string,
    @Query('leadId') leadId?: string,
    @Query('callerEmail') callerEmail?: string,
    @Query('limit') limit?: string,
  ) {
    return this.dialerService.getCallRecordings({
      phoneNumber,
      leadId,
      callerEmail,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('recordings/transcribe')
  @UseGuards(StaffGuard)
  async transcribeRecording(
    @Body()
    body: {
      callId?: string;
      s3Key?: string;
      filename?: string;
      phoneNumber?: string;
      leadName?: string;
      callerName?: string;
    },
  ) {
    return this.dialerService.transcribeRecording(body || {});
  }

  @Post('webhook')
  handleWebhook(
    @Body() body: Record<string, any>,
    @Headers('x-dialer-signature') signature?: string,
    @Headers('x-dialer-timestamp') timestamp?: string,
    @Headers('x-dialer-secret') headerSecret?: string,
    @Query('secret') querySecret?: string,
    @Req() req?: any,
  ) {
    const rawBody = req?.rawBody ? String(req.rawBody) : JSON.stringify(body || {});
    return this.dialerService.handleWebhook(body || {}, {
      rawBody,
      signature,
      timestamp,
      secret: headerSecret || querySecret,
    });
  }
}
