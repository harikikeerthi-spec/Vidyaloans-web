import { Module } from '@nestjs/common';
import { ReferenceController } from './reference.controller';
import { ReferenceService } from './reference.service';
import { EmiPdfService } from './emi-pdf.service';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { SiteSettingsModule } from '../site-settings/site-settings.module';

@Module({
    imports: [AuthModule, UsersModule, SiteSettingsModule],
    controllers: [ReferenceController],
    providers: [ReferenceService, EmiPdfService],
    exports: [ReferenceService],
})
export class ReferenceModule { }
