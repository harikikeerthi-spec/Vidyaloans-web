  import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SNSClient, PublishCommand, SetSMSAttributesCommand } from '@aws-sdk/client-sns';

export interface SnsPublishResult {
  messageId: string;
  status: 'sent' | 'mocked' | 'failed';
  error?: string;
}

@Injectable()
export class AwsSnsService {
  private readonly logger = new Logger(AwsSnsService.name);
  private snsClient: SNSClient | null = null;
  private readonly senderId: string;
  private readonly defaultTopicArn: string;
  private readonly entityId: string;
  private readonly templateId: string;
  private readonly allowMockFallback: boolean;
  private smsDefaultsConfigured = false;

  constructor(private readonly configService: ConfigService) {
    const region =
      this.configService.get<string>('AWS_SNS_REGION') ||
      this.configService.get<string>('AWS_REGION') ||
      'ap-south-1';

    const accessKeyId =
      this.configService.get<string>('AWS_SNS_ACCESS_KEY_ID') ||
      this.configService.get<string>('AWS_ACCESS_KEY_ID');

    const secretAccessKey =
      this.configService.get<string>('AWS_SNS_SECRET_ACCESS_KEY') ||
      this.configService.get<string>('AWS_SECRET_ACCESS_KEY');

    this.senderId = this.configService.get<string>('AWS_SNS_SENDER_ID') || 'VIDYALN';
    this.defaultTopicArn = this.configService.get<string>('AWS_SNS_TOPIC_ARN') || '';
    this.entityId = this.configService.get<string>('AWS_SNS_ENTITY_ID') || '';
    this.templateId = this.configService.get<string>('AWS_SNS_TEMPLATE_ID') || '';
    const isStagingSandbox =
      this.configService.get<string>('AWS_SNS_MOCK_MODE') === 'true' ||
      (process.env.APP_ENV === 'staging' && process.env.STAGING_SANDBOX_INTEGRATIONS === 'true');

    this.allowMockFallback =
      isStagingSandbox ||
      (this.configService.get<string>('AWS_SNS_MOCK_FALLBACK') === 'true' &&
        process.env.NODE_ENV !== 'production');

    if (isStagingSandbox) {
      this.logger.warn('AWS SNS sandbox/mock mode active — real SMS sending is disabled.');
    } else if (accessKeyId && secretAccessKey && !accessKeyId.startsWith('your_')) {
      try {
        this.snsClient = new SNSClient({
          region,
          credentials: {
            accessKeyId,
            secretAccessKey,
          },
        });
        this.logger.log(`AWS SNS Client initialized in region ${region} with SenderId ${this.senderId}`);
      } catch (err: any) {
        this.logger.warn(`Failed to initialize AWS SNS client: ${err?.message}. Mock mode active.`);
      }
    } else {
      this.logger.warn('AWS SNS credentials not set in .env — mock mode active.');
    }
  }

  /**
   * Format phone number to E.164 international format (+91...)
   */
  formatE164(phone: string): string {
    let clean = phone.trim().replace(/\D/g, '');
    if (clean.length === 10) {
      clean = `91${clean}`;
    }
    return `+${clean}`;
  }

  /**
   * Ensure account-level SNS SMS default is set to Transactional (best-effort, non-fatal).
   */
  private async ensureTransactionalDefault(): Promise<void> {
    if (!this.snsClient || this.smsDefaultsConfigured) return;
    this.smsDefaultsConfigured = true;
    try {
      await this.snsClient.send(
        new SetSMSAttributesCommand({
          attributes: {
            DefaultSMSType: 'Transactional',
            ...(this.senderId ? { DefaultSenderID: this.senderId } : {}),
          },
        }),
      );
    } catch (err: any) {
      // Non-fatal if IAM policy only allows sns:Publish
      this.logger.debug(`[AWS SNS] SetSMSAttributes skipped: ${err?.message}`);
    }
  }

  /**
   * Send a direct transactional SMS to an Indian or international mobile number
   */
  async sendSMS(phoneNumber: string, message: string): Promise<SnsPublishResult> {
    const formattedPhone = this.formatE164(phoneNumber);

    if (this.snsClient) {
      await this.ensureTransactionalDefault();
      try {
        const messageAttributes: Record<string, { DataType: string; StringValue: string }> = {
          'AWS.SNS.SMS.SMSType': {
            DataType: 'String',
            StringValue: 'Transactional',
          },
        };

        if (this.senderId) {
          messageAttributes['AWS.SNS.SMS.SenderID'] = {
            DataType: 'String',
            StringValue: this.senderId,
          };
        }

        if (this.entityId) {
          messageAttributes['AWS.MM.SMS.EntityId'] = {
            DataType: 'String',
            StringValue: this.entityId,
          };
        }
        if (this.templateId) {
          messageAttributes['AWS.MM.SMS.TemplateId'] = {
            DataType: 'String',
            StringValue: this.templateId,
          };
        }

        const command = new PublishCommand({
          PhoneNumber: formattedPhone,
          Message: message,
          MessageAttributes: messageAttributes,
        });

        const response = await this.snsClient.send(command);
        const messageId = response.MessageId || `sns_sms_${Date.now()}`;
        this.logger.log(`[AWS SNS SMS] Sent to ${formattedPhone}. MessageId: ${messageId}`);

        return {
          messageId,
          status: 'sent',
        };
      } catch (err: any) {
        this.logger.error(`[AWS SNS SMS Error] Failed to send SMS to ${formattedPhone}: ${err?.message}`);
        if (this.allowMockFallback) {
          this.logger.warn(
            `[MOCK AWS SNS SMS FALLBACK] Dev mode active — falling back to mock SMS for ${formattedPhone} (message redacted)`,
          );
          return {
            messageId: `mock_sns_${Date.now()}`,
            status: 'mocked',
            error: err?.message,
          };
        }
        throw err;
      }
    }

    // Mock
    this.logger.log(`[MOCK AWS SNS SMS] Mock SMS prepared for ${formattedPhone} (message redacted)`);
    return {
      messageId: `mock_sns_${Date.now()}`,
      status: 'mocked',
    };
  }

  /**
   * Publish an alert/event to an Amazon SNS Topic
   */
  async publishToTopic(message: string, subject?: string, topicArn?: string): Promise<SnsPublishResult> {
    const targetTopic = topicArn || this.defaultTopicArn;
    if (!targetTopic) {
      this.logger.warn('No SNS Topic ARN specified.');
      return { messageId: 'none', status: 'mocked' };
    }

    if (this.snsClient) {
      try {
        const command = new PublishCommand({
          TopicArn: targetTopic,
          Message: typeof message === 'object' ? JSON.stringify(message) : message,
          ...(subject ? { Subject: subject } : {}),
        });

        const response = await this.snsClient.send(command);
        const messageId = response.MessageId || `sns_topic_${Date.now()}`;
        this.logger.log(`[AWS SNS Topic] Published to ${targetTopic}. MessageId: ${messageId}`);
        return { messageId, status: 'sent' };
      } catch (err: any) {
        this.logger.error(`[AWS SNS Topic Error]: ${err?.message}`);
        throw err;
      }
    }

    this.logger.log(`[MOCK AWS SNS TOPIC] Published to ${targetTopic}: ${subject || 'Notification'}`);
    return { messageId: `mock_sns_topic_${Date.now()}`, status: 'mocked' };
  }
}
