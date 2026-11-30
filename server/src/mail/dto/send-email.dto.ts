import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class MailAttachmentDto {
  @IsString()
  @IsNotEmpty()
  filename: string;

  @IsString()
  @IsNotEmpty()
  content: string; // base64 encoded string

  @IsOptional()
  @IsString()
  contentType?: string;
}

export class SendEmailDto {
  @IsNotEmpty()
  to: string | string[];

  @IsOptional()
  cc?: string | string[];

  @IsOptional()
  bcc?: string | string[];

  @IsString()
  @IsNotEmpty()
  subject: string;

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  html?: string;

  @IsOptional()
  @IsString()
  replyTo?: string;

  @IsOptional()
  @IsArray()
  attachments?: MailAttachmentDto[];

  @IsOptional()
  @IsString()
  priority?: 'high' | 'normal' | 'low';

  @IsOptional()
  @IsBoolean()
  requestReadReceipt?: boolean;

  @IsOptional()
  scheduledAt?: string | Date;

  @IsOptional()
  @IsString()
  draftId?: string;
}
