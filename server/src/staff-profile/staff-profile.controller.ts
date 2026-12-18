import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { StaffProfileService } from './staff-profile.service';
import { StaffGuard } from '../auth/staff.guard';
import { AdminGuard } from '../auth/admin.guard';

const uploadStorage = memoryStorage();

@UseGuards(StaffGuard)
@Controller('staff-profiles')
export class StaffProfileController {
  constructor(private readonly svc: StaffProfileService) {}

  // ─── List all profiles ─────────────────────────────────────────────────────
  @Get()
  async list(
    @Req() req: any,
    @Query('search') search?: string,
    @Query('bankStatus') bankStatus?: string,
  ) {
    const profiles = await this.svc.listProfiles(req.user, { search, bankStatus });
    return { success: true, data: profiles, total: profiles.length };
  }

  // ─── Create a new staff profile linked to a website user ──────────────────
  @Post()
  async create(@Req() req: any, @Body() body: {
    linked_user_id: string;
    target_bank?: string;
    loan_type?: string;
    internal_notes?: string;
  }) {
    if (!body.linked_user_id) throw new BadRequestException('linked_user_id is required');
    const profile = await this.svc.createProfile(req.user, body);
    return { success: true, data: profile };
  }

  // ─── Staff Leave & Resignation Requests (placed before :id) ───────────────
  @Get('hr-requests/my')
  async getMyHrRequests(@Req() req: any) {
    const data = await this.svc.getMyHrRequests(req.user);
    return { success: true, ...data };
  }

  @Post('hr-requests')
  async submitHrRequest(@Req() req: any, @Body() body: any) {
    const data = await this.svc.submitHrRequest(req.user, body);
    return { success: true, data };
  }

  @Patch('hr-requests/:id/cancel')
  async cancelMyHrRequest(@Param('id') id: string, @Req() req: any) {
    const data = await this.svc.cancelMyHrRequest(id, req.user);
    return { success: true, data };
  }

  @UseGuards(AdminGuard)
  @Get('hr-requests/all')
  async getAllHrRequests(
    @Query('status') status?: string,
    @Query('requestType') requestType?: string,
    @Query('search') search?: string,
  ) {
    const data = await this.svc.getAllHrRequests({ status, requestType, search });
    return { success: true, ...data };
  }

  @UseGuards(AdminGuard)
  @Patch('hr-requests/:id/review')
  async reviewHrRequest(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { decision: 'approved' | 'rejected'; adminNote?: string },
  ) {
    const data = await this.svc.reviewHrRequest(id, req.user, body);
    return { success: true, data };
  }

  // ─── Check if a profile exists for a linked user ──────────────────────────
  @Get('check/:userId')
  async checkExists(@Param('userId') userId: string) {
    const exists = await this.svc.getProfileByLinkedUserId(userId);
    return { success: true, exists: !!exists, data: exists || null };
  }

  // ─── Get a single profile (with documents) ────────────────────────────────
  @Get(':id')
  async getOne(@Param('id') id: string) {
    const profile = await this.svc.getProfile(id);
    return { success: true, data: profile };
  }

  // ─── Fetch & attach documents from the linked user's account ──────────────
  @Post(':id/fetch-documents')
  async fetchDocs(@Param('id') id: string, @Req() req: any) {
    const result = await this.svc.fetchUserDocuments(id, req.user);
    return { success: true, ...result };
  }

  // ─── Get documents attached to a profile ──────────────────────────────────
  @Get(':id/documents')
  async getDocs(@Param('id') id: string) {
    const docs = await this.svc.getProfileDocuments(id);
    return { success: true, data: docs };
  }

  // ─── Staff manually uploads a document and attaches it ────────────────────
  @Post(':id/documents')
  @UseInterceptors(FileInterceptor('file', {
    storage: uploadStorage,
    limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.match(/\/(jpg|jpeg|png|pdf)$/)) cb(null, true);
      else cb(new BadRequestException('Only PDF, JPG, PNG allowed'), false);
    },
  }))
  async uploadDoc(
    @Param('id') id: string,
    @Req() req: any,
    @UploadedFile() file: Express.Multer.File,
    @Body('doc_type') docType: string,
    @Body('description') description?: string,
  ) {
    if (!docType) throw new BadRequestException('doc_type is required');
    const doc = await this.svc.uploadStaffDocument(id, req.user, file, {
      doc_type: docType,
      description,
    });
    return { success: true, data: doc };
  }

  // ─── Update document status + back-sync to user profile ───────────────────
  @Patch(':id/documents/:docId/status')
  async updateStatus(
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Req() req: any,
    @Body() body: { status: string; rejection_reason?: string },
  ) {
    const result = await this.svc.updateDocumentStatus(id, docId, req.user, body);
    return { success: true, data: result };
  }

  // ─── Remove (detach) a document from a profile ────────────────────────────
  @Delete(':id/documents/:docId')
  async removeDoc(
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Req() req: any,
  ) {
    return this.svc.removeDocument(id, docId, req.user);
  }

  // ─── Share document bundle with bank ──────────────────────────────────────
  @Post(':id/share')
  async share(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: {
      doc_ids: string[];
      bank_name: string;
      bank_email: string;
      expires_in_days?: number;
      access_note?: string;
    },
  ) {
    const result = await this.svc.shareWithBank(id, req.user, body);
    return { success: true, data: result };
  }

  // ─── Share student profile with bank (Onboarding Step 4) ───────────────────
  @Post('share-profile/:studentId')
  async shareProfile(
    @Param('studentId') studentId: string,
    @Req() req: any,
    @Body() body: {
      recipientType: string;
      recipientName: string;
      recipientEmail: string;
      message?: string;
      sharedBy?: string;
      studentDetails?: any;
    },
  ) {
    const result = await this.svc.shareProfile(studentId, req.user, body);
    return { success: true, ...result };
  }

  // ─── Get share history for a profile ──────────────────────────────────────
  @Get(':id/shares')
  async getShares(@Param('id') id: string) {
    const shares = await this.svc.getShareHistory(id);
    return { success: true, data: shares };
  }

  // ─── Dashboard Activity Logging ───────────────────────────────────────────

  @Post('activities')
  async logActivity(@Req() req: any, @Body() body: {
    type: string;
    msg: string;
    icon: string;
    color: string;
  }) {
    await this.svc.logDashboardActivity(req.user, body);
    return { success: true };
  }

  /** Recent N activities for the sidebar widget. */
  @Get('dashboard/activities')
  async getActivities(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('staffId') staffId?: string,
  ) {
    const logs = await this.svc.getDashboardActivities(
      limit ? parseInt(limit, 10) : 15,
      staffId,
      req.user,
    );
    return { success: true, data: logs };
  }

  /** Full paginated + filtered Activity Log for the Activities section. */
  @Get('activities/all')
  async getAllActivities(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('type') type?: string,
    @Query('search') search?: string,
    @Query('staffId') staffId?: string,
  ) {
    const result = await this.svc.getAllDashboardActivities(
      {
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
        type,
        search,
        staffId,
      },
      req.user,
    );
    return { success: true, data: result.items, total: result.total };
  }

  /** Get list of staff members for filtering activities */
  @Get('activities/staff-list')
  async getStaffMembers() {
    const members = await this.svc.getStaffMembersList();
    return { success: true, data: members };
  }

  /** Toggle staff resignation status (marks staff as Resigned (Invalid) or Active) */
  @Patch(':id/resign')
  async toggleResignation(
    @Param('id') id: string,
    @Body('isResigned') isResigned?: boolean,
  ) {
    return await this.svc.toggleStaffResignation(id, isResigned ?? true);
  }

  // ─── Today's Dashboard API (F29) ──────────────────────────────────────────
  @Get('dashboard/today')
  async getTodayDashboard(@Req() req: any) {
    const data = await this.svc.getTodayDashboard(req.user);
    return { success: true, data };
  }

  // ─── Dashboard Summary APIs (F13) ─────────────────────────────────────────
  @Get('dashboard/summary')
  async getDashboardSummary(@Req() req: any) {
    const data = await this.svc.getDashboardSummary(req?.user);
    return { success: true, data };
  }

  // ─── Rejection Analytics API (F14) ────────────────────────────────────────
  @Get('dashboard/rejections')
  async getRejectionAnalytics(@Query('period') period?: string, @Req() req?: any) {
    const data = await this.svc.getRejectionAnalytics(period || 'all', req?.user);
    return { success: true, data };
  }

  // ─── SLA Tracker API (F15) ────────────────────────────────────────────────
  @Get('dashboard/sla')
  async getSlaTracker(@Req() req: any) {
    const data = await this.svc.getSlaTracker(req?.user);
    return { success: true, data };
  }

  // ─── Global Search API (F30) ──────────────────────────────────────────────
  @Get('dashboard/search')
  async globalSearch(@Query('q') q?: string) {
    const data = await this.svc.globalSearch(q || '');
    return { success: true, data };
  }

  // ─── AI Underwriting & Education Abroad Detection (F47, F48) ──────────────
  @Get('dashboard/predict/:id')
  async getAiPredictionScore(@Param('id') id: string) {
    const data = await this.svc.getAiPredictionScore(id);
    return { success: true, data };
  }

  // ─── Deadline Calendar API (F44) ──────────────────────────────────────────
  @Get('dashboard/calendar')
  async getDeadlineCalendar() {
    const data = await this.svc.getDeadlineCalendar();
    return { success: true, data };
  }
}
