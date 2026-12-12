import { Module } from '@nestjs/common';
import { CallerController } from './caller.controller';
import { CallerService } from './caller.service';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { SupabaseModule } from '../supabase/supabase.module';

@Module({
  imports: [AuthModule, UsersModule, SupabaseModule],
  controllers: [CallerController],
  providers: [CallerService],
  exports: [CallerService],
})
export class CallerModule {}
