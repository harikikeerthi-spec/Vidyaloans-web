import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CallerService } from './caller.service';
import { StaffGuard } from '../auth/staff.guard';

@Controller('caller')
@UseGuards(StaffGuard)
export class CallerController {
  constructor(private readonly callerService: CallerService) {}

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
}
