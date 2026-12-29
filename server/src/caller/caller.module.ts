import { Module } from '@nestjs/common';
import {
  CallerController,
  DialerWebhookController,
  UniversalDialerController,
} from './caller.controller';
import { CallerService } from './caller.service';
import { DialerService } from './dialer.service';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { DocumentModule } from '../document/document.module';

@Module({
  imports: [AuthModule, UsersModule, SupabaseModule, DocumentModule],
  controllers: [CallerController, DialerWebhookController, UniversalDialerController],
  providers: [CallerService, DialerService],
  exports: [CallerService, DialerService],
})
export class CallerModule {}
