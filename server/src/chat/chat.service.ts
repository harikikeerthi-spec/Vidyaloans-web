import { Injectable, Logger, HttpException, HttpStatus, OnModuleInit, Optional } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { randomUUID } from 'crypto';

@Injectable()
export class ChatService implements OnModuleInit {
  readonly logger = new Logger(ChatService.name);
  private isEnsuringTables = false;
  private tablesEnsured = false;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly eventEmitter: EventEmitter2,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async onModuleInit() {
    await this.ensureChatTables();
  }

  async ensureChatTables() {
    if (this.tablesEnsured || this.isEnsuringTables || !this.prisma) return;
    this.isEnsuringTables = true;
    try {
      await this.prisma.$executeRawUnsafe(`
        CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

        CREATE TABLE IF NOT EXISTS "Conversation" (
          "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          "customerPhone" TEXT,
          "customerEmail" TEXT,
          "customerName" TEXT,
          "status" TEXT NOT NULL DEFAULT 'active',
          "metadata" JSONB DEFAULT '{}'::JSONB,
          "applicationId" TEXT,
          "isMultiParty" BOOLEAN DEFAULT false,
          "conversationTopic" VARCHAR DEFAULT 'general',
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_conversation_phone ON "Conversation"("customerPhone");
        CREATE INDEX IF NOT EXISTS idx_conversation_email ON "Conversation"("customerEmail");
        CREATE INDEX IF NOT EXISTS idx_conversation_status ON "Conversation"("status");
        CREATE INDEX IF NOT EXISTS idx_conversation_updated_at ON "Conversation"("updatedAt" DESC);

        CREATE TABLE IF NOT EXISTS "Message" (
          "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          "conversationId" UUID NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
          "senderType" TEXT NOT NULL,
          "senderId" TEXT NOT NULL,
          "senderName" TEXT,
          "receiverType" TEXT,
          "content" TEXT NOT NULL DEFAULT '',
          "messageType" TEXT NOT NULL DEFAULT 'text',
          "status" TEXT NOT NULL DEFAULT 'sent',
          "attachmentUrl" TEXT,
          "attachmentType" TEXT,
          "recipientEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
          "readBy" JSONB DEFAULT '{}'::JSONB,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_message_conversation ON "Message"("conversationId");
        CREATE INDEX IF NOT EXISTS idx_message_created_at ON "Message"("createdAt" ASC);
        CREATE INDEX IF NOT EXISTS idx_message_sender ON "Message"("senderId");

        CREATE TABLE IF NOT EXISTS "Conversation_Participant" (
          "id" UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          "conversationId" UUID NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
          "userId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
          "email" VARCHAR NOT NULL,
          "role" VARCHAR NOT NULL,
          "fullName" VARCHAR,
          "joinedAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          "canShare" BOOLEAN DEFAULT true,
          "isActive" BOOLEAN DEFAULT true,
          UNIQUE("conversationId", "email", "role")
        );

        CREATE INDEX IF NOT EXISTS idx_conv_participant_conversation ON "Conversation_Participant"("conversationId");
        CREATE INDEX IF NOT EXISTS idx_conv_participant_email ON "Conversation_Participant"("email");
        CREATE INDEX IF NOT EXISTS idx_conv_participant_role ON "Conversation_Participant"("role");

        CREATE TABLE IF NOT EXISTS "Document_Share" (
          "id" UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          "conversationId" UUID NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
          "applicationId" TEXT,
          "documentId" UUID NOT NULL,
          "documentName" VARCHAR NOT NULL,
          "documentType" VARCHAR NOT NULL,
          "uploadedBy" VARCHAR NOT NULL,
          "uploaderRole" VARCHAR NOT NULL,
          "sharedWith" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          "sharedWithRoles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          "status" VARCHAR DEFAULT 'active',
          "reviewNotes" TEXT,
          "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_document_share_conversation ON "Document_Share"("conversationId");
        CREATE INDEX IF NOT EXISTS idx_document_share_application ON "Document_Share"("applicationId");

        CREATE TABLE IF NOT EXISTS "Message_Recipient" (
          "id" UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          "messageId" UUID NOT NULL REFERENCES "Message"("id") ON DELETE CASCADE,
          "recipientEmail" VARCHAR NOT NULL,
          "recipientRole" VARCHAR NOT NULL,
          "readAt" TIMESTAMPTZ,
          "status" VARCHAR DEFAULT 'delivered',
          "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_message_recipient_message ON "Message_Recipient"("messageId");
        CREATE INDEX IF NOT EXISTS idx_message_recipient_email ON "Message_Recipient"("recipientEmail");

        CREATE TABLE IF NOT EXISTS "Email_Log" (
          "id" UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          "recipientEmail" VARCHAR NOT NULL,
          "subject" VARCHAR NOT NULL,
          "messageId" UUID REFERENCES "Message"("id") ON DELETE SET NULL,
          "documentShareId" UUID REFERENCES "Document_Share"("id") ON DELETE SET NULL,
          "status" VARCHAR DEFAULT 'sent',
          "failureReason" TEXT,
          "sentAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_email_log_recipient ON "Email_Log"("recipientEmail");

        NOTIFY pgrst, 'reload schema';
      `);
      this.tablesEnsured = true;
      this.logger.log('[ChatService] Chat tables verified/created and PostgREST schema cache reload notified.');
    } catch (err: any) {
      this.logger.warn(`[ChatService] Notice while ensuring chat tables: ${err?.message}`);
    } finally {
      this.isEnsuringTables = false;
    }
  }

  get db() {
    return this.supabase.getClient();
  }

  normalizePhone(phoneStr: string): string {
    if (!phoneStr) return '';
    // Synthetic bank/staff/agent/user identifiers start with BNK_, STF_, AGT_ or USR_ — pass through unchanged
    if (phoneStr.startsWith('BNK_') || phoneStr.startsWith('STF_') || phoneStr.startsWith('AGT_') || phoneStr.startsWith('USR_')) return phoneStr;
    const cleaned = phoneStr.replace('whatsapp:', '').trim().replace(/\D/g, '');
    if (cleaned.length > 10 && cleaned.startsWith('91')) {
      return cleaned.substring(2);
    }
    if (cleaned.length > 10) {
      return cleaned.slice(-10);
    }
    return cleaned;
  }

  /**
   * Resolves a student and their assigned staff based on a phone number (e.g. from WhatsApp).
   * Looks up User by mobile/phoneNumber, finds their latest active LoanApplication,
   * and retrieves the assigned staff member's information.
   */
  async resolveStudentAssignment(phoneStr: string) {
    if (!phoneStr) {
      return {
        found: false,
        user: null,
        application: null,
        assignedStaffId: null,
        assignedStaffName: null,
        assignedStaffEmail: null,
        studentName: null,
        studentEmail: null,
      };
    }

    const cleanDigits = phoneStr.replace('whatsapp:', '').trim().replace(/\D/g, '');
    const tenDigit = cleanDigits.length > 10 ? cleanDigits.slice(-10) : cleanDigits;
    const twelveDigit = `91${tenDigit}`;
    const plusTwelve = `+91${tenDigit}`;

    this.logger.log(`[ChatService] Resolving student assignment for phone: ${phoneStr} (10-digit: ${tenDigit})`);

    let studentUser: any = null;
    let application: any = null;

    try {
      // 1. Try finding student in User table by matching 10-digit, 91, or +91 format
      const { data: users, error: userError } = await this.db
        .from('User')
        .select('id, email, firstName, lastName, phoneNumber, mobile, role')
        .or(`mobile.eq.${tenDigit},mobile.eq.${twelveDigit},mobile.eq.${plusTwelve},phoneNumber.eq.${tenDigit},phoneNumber.eq.${twelveDigit},phoneNumber.eq.${plusTwelve}`)
        .limit(1);

      if (userError) {
        this.logger.warn(`[ChatService] User lookup error for phone ${phoneStr}: ${userError.message}`);
      } else if (users && users.length > 0) {
        studentUser = users[0];
        this.logger.log(`[ChatService] Matched student user: ${studentUser.id} (${studentUser.firstName} ${studentUser.lastName})`);
      }

      // 2. Query LoanApplication by userId if found
      if (studentUser?.id) {
        const { data: apps, error: appError } = await this.db
          .from('LoanApplication')
          .select('id, applicationNumber, assignedStaffId, loanType, bank, firstName, lastName, email, phone, status, stage')
          .eq('userId', studentUser.id)
          .order('updatedAt', { ascending: false })
          .limit(1);

        if (!appError && apps && apps.length > 0) {
          application = apps[0];
        }
      }

      // 3. Fallback: Query LoanApplication directly by phone if not found via userId
      if (!application && tenDigit) {
        const { data: appsByPhone, error: appPhoneError } = await this.db
          .from('LoanApplication')
          .select('id, applicationNumber, assignedStaffId, loanType, bank, firstName, lastName, email, phone, status, stage')
          .or(`phone.eq.${tenDigit},phone.eq.${twelveDigit},phone.eq.${plusTwelve}`)
          .order('updatedAt', { ascending: false })
          .limit(1);

        if (!appPhoneError && appsByPhone && appsByPhone.length > 0) {
          application = appsByPhone[0];
          this.logger.log(`[ChatService] Matched LoanApplication ${application.id} directly by phone: ${tenDigit}`);
        }
      }

      let assignedStaffId = application?.assignedStaffId || null;
      if (assignedStaffId && ['unassigned', 'null', 'undefined', ''].includes(String(assignedStaffId).trim().toLowerCase())) {
        assignedStaffId = null;
      }

      let assignedStaffName: string | null = null;
      let assignedStaffEmail: string | null = null;

      // 4. Resolve assigned staff name and email
      if (assignedStaffId) {
        const { data: staffData } = await this.db
          .from('User')
          .select('id, firstName, lastName, email')
          .eq('id', assignedStaffId)
          .maybeSingle();

        if (staffData) {
          assignedStaffName = `${staffData.firstName || ''} ${staffData.lastName || ''}`.trim() || 'Assigned Staff';
          assignedStaffEmail = staffData.email || null;
          this.logger.log(`[ChatService] Application ${application?.applicationNumber || application?.id} is assigned to staff ${assignedStaffId} (${assignedStaffName})`);
        }
      }

      // 5. Construct resolved student name
      const studentName = application?.firstName
        ? `${application.firstName || ''} ${application.lastName || ''}`.trim()
        : (studentUser ? `${studentUser.firstName || ''} ${studentUser.lastName || ''}`.trim() : null);

      const studentEmail = application?.email || studentUser?.email || null;

      return {
        found: !!(studentUser || application),
        user: studentUser,
        application,
        assignedStaffId,
        assignedStaffName,
        assignedStaffEmail,
        studentName,
        studentEmail,
      };
    } catch (err: any) {
      this.logger.error(`[ChatService] Error in resolveStudentAssignment: ${err?.message}`);
      return {
        found: false,
        user: studentUser,
        application,
        assignedStaffId: null,
        assignedStaffName: null,
        assignedStaffEmail: null,
        studentName: null,
        studentEmail: null,
      };
    }
  }

  async getOrCreateConversation(customerPhone: string, customerEmail?: string, conversationType: string = 'staff', customerName?: string, bankName?: string, additionalMetadata?: any) {
    if (!customerPhone) {
        if (customerEmail) {
            customerPhone = `USR_${customerEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;
        } else {
            customerPhone = `USR_GUEST_${randomUUID().slice(0, 8)}`;
        }
    }
    // Clean phone number (strip 'whatsapp:' and normalize to 10 digits)
    const phone = this.normalizePhone(customerPhone);

    const mergedMetadata = {
      type: conversationType,
      bank: bankName || null,
      ...(additionalMetadata || {})
    };

    let conv: any = null;

    try {
      let query = this.db
        .from('Conversation')
        .select('*')
        .eq('customerPhone', phone);

      if (additionalMetadata && additionalMetadata.applicationId) {
        query = query.contains('metadata', { applicationId: additionalMetadata.applicationId });
      }

      const { data: convData, error } = await query.order('updatedAt', { ascending: false }).limit(1);
      if (error) {
        if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
          this.ensureChatTables().catch(() => {});
        } else {
          this.logger.warn('Failed to query conversation:', error);
        }
      } else if (convData && convData.length > 0) {
        conv = convData[0];
      }
    } catch (queryErr) {
      this.logger.warn('Failed to query conversation:', queryErr);
    }

    if (!conv) {
      // Create new
      const generatedId = randomUUID();
      try {
        const { data: newConv, error: createError } = await this.db
          .from('Conversation')
          .insert({ 
              id: generatedId,
              customerPhone: phone, 
              status: 'active',
              customerEmail: customerEmail || null,
              customerName: customerName || null,
              metadata: mergedMetadata
          })
          .select()
          .single();
          
        if (createError) {
          if (createError.code === 'PGRST205' || String(createError.message || '').includes('schema cache')) {
            this.ensureChatTables().catch(() => {});
          } else {
            this.logger.warn('Failed to create conversation in DB, using fallback conversation:', createError);
          }
          conv = {
            id: generatedId,
            customerPhone: phone,
            customerEmail: customerEmail || null,
            customerName: customerName || null,
            status: 'active',
            metadata: mergedMetadata,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
        } else {
          conv = newConv;
        }
      } catch (insertErr) {
        this.logger.warn('Exception creating conversation, returning fallback:', insertErr);
        conv = {
          id: generatedId,
          customerPhone: phone,
          customerEmail: customerEmail || null,
          customerName: customerName || null,
          status: 'active',
          metadata: mergedMetadata,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      }
    } else {
      // Reactivate or update existing conversation metadata
      const updateData: any = {
        status: 'active',
        updatedAt: new Date().toISOString(),
        metadata: {
          ...(conv.metadata || {}),
          ...mergedMetadata
        }
      };
      if (customerEmail) updateData.customerEmail = customerEmail;
      if (customerName) updateData.customerName = customerName;

      try {
        const { data: updatedConv, error: updateError } = await this.db
          .from('Conversation')
          .update(updateData)
          .eq('id', conv.id)
          .select()
          .single();

        if (!updateError && updatedConv) {
          conv = updatedConv;
        }
      } catch (updateErr) {
        this.logger.warn('Failed to update conversation timestamp:', updateErr);
      }
    }

    return conv;
  }

  async saveMessage(data: {
    conversationId: string;
    senderType: string;
    senderId: string;
    receiverType?: string;
    content: string;
    messageType?: string;
    status?: string;
    attachmentUrl?: string;
    attachmentType?: string;
    senderName?: string;
  }) {
    const insertPayload: any = {
      conversationId: data.conversationId,
      senderType: data.senderType,
      senderId: data.senderId,
      receiverType: data.receiverType || null,
      content: data.content || '',
      messageType: data.messageType || 'text',
      status: data.status || 'sent',
      attachmentUrl: data.attachmentUrl || null,
      attachmentType: data.attachmentType || null,
      senderName: data.senderName || null,
    };

    Object.keys(insertPayload).forEach((k) => {
      if (insertPayload[k] === undefined) delete insertPayload[k];
    });

    const { data: message, error } = await this.db
      .from('Message')
      .insert(insertPayload)
      .select()
      .single();

    if (error) {
      if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
        this.ensureChatTables().catch(() => {});
      }
      this.logger.error('Failed to save message', error);
      try {
        const fs = require('fs');
        const path = require('path');
        fs.appendFileSync(
          path.join(process.cwd(), 'chat_error.log'),
          `${new Date().toISOString()} - Payload: ${JSON.stringify(insertPayload)} - Error: ${JSON.stringify(error)}\n`
        );
      } catch (err) {
        this.logger.error('Failed to write chat_error.log', err);
      }
      throw new HttpException('Database error saving message', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    
    // Update conversation timestamp
    await this.db
      .from('Conversation')
      .update({ updatedAt: new Date().toISOString() })
      .eq('id', data.conversationId);

    try {
      const conv = await this.getConversationById(data.conversationId);
      if (conv?.metadata?.type === 'bank' && ['staff', 'admin', 'super_admin', 'support', 'system'].includes(data.senderType)) {
        this.eventEmitter.emit('bank.chat.received', {
          conversationId: data.conversationId,
          senderName: data.senderName || 'Support',
          content: data.content,
          metadata: conv.metadata
        });
      }
      
      if (['customer', 'bank', 'partner_bank'].includes(data.senderType)) {
        this.eventEmitter.emit('staff.chat.received', {
          conversationId: data.conversationId,
          senderName: data.senderName || (data.senderType === 'customer' ? 'Student' : 'Bank Partner'),
          content: data.content,
          senderType: data.senderType,
          metadata: conv?.metadata || {}
        });
      }
    } catch (e) {
      this.logger.error('Failed to emit bank chat notification event', e);
    }

    return message;
  }

  async getConversations(status: string = 'active', user?: any) {
    try {
      let query = this.db
      .from('Conversation')
      .select(`
          id, customerPhone, customerEmail, customerName, metadata, status, updatedAt, createdAt,
          Message (id, content, senderType, senderId, createdAt, status)
      `)
      .eq('status', status)
      .order('updatedAt', { ascending: false });

      // Role-based filtering
      if (user && (user.role === 'bank' || user.role === 'partner_bank')) {
          // Bank partners should only see conversations explicitly marked for banks
          query = query.contains('metadata', { type: 'bank' });
          
          let bankName = user.bankName || user.bank || user.firstName || null;
          if (bankName) {
              const lower = String(bankName).toLowerCase().trim();
              const BANK_NAME_MAP: Record<string, string> = {
                  auxilo: "Auxilo Finserve",
                  avanse: "Avanse Financial",
                  credila: "HDFC Credila",
                  idfc: "IDFC FIRST Bank",
                  poonawalla: "Poonawalla Fincorp",
              };
              for (const [k, v] of Object.entries(BANK_NAME_MAP)) {
                  if (lower.includes(k)) {
                      bankName = v;
                      break;
                  }
              }
              this.logger.debug(`Filtering conversations for bank: ${bankName}`);
              query = query.contains('metadata', { bank: bankName });
          }
      } else if (user && (user.role === 'agent' || user.role === 'partner_agent')) {
          // Agents see conversations marked for agents (students) and agent_to_staff (RM/staff discussions)
          query = query.or('metadata->>type.eq.agent,metadata->>type.eq.agent_to_staff');
      } else if (user && (user.role === 'staff' || user.role === 'support')) {
          if (user.assignedStaffId) {
              query = query.contains('metadata', { assignedStaffId: user.assignedStaffId });
          } else if (user.assignedOnly && (user.id || user.uid)) {
              const staffId = user.id || user.uid;
              query = query.contains('metadata', { assignedStaffId: staffId });
          }
      } else if (user) {
          // Regular student / user role: strictly enforce caller ownership
          const email = (user.email || '').trim().toLowerCase();
          const phone = (user.phoneNumber || user.mobile || '').trim();
          if (email && phone) {
              query = query.or(`customerEmail.ilike.${email},customerPhone.eq.${phone}`);
          } else if (email) {
              query = query.ilike('customerEmail', email);
          } else if (phone) {
              query = query.eq('customerPhone', phone);
          }
      }

      let { data, error } = await query;
      
      if (error || !data) {
          const isMissingTable = error?.code === 'PGRST205' || String(error?.message || '').includes('schema cache');
          if (isMissingTable) {
              this.logger.warn(`[ChatService] Chat tables not ready in PostgREST schema cache (${error?.message}). Initiating verification and returning empty list.`);
              this.ensureChatTables().catch(() => {});
              return [];
          }

          this.logger.warn(`Query with Message relation failed (${error?.message}), executing fallback query...`);
          let fallbackQuery = this.db
            .from('Conversation')
            .select('*')
            .eq('status', status)
            .order('updatedAt', { ascending: false });

          if (user && (user.role === 'bank' || user.role === 'partner_bank')) {
              fallbackQuery = fallbackQuery.contains('metadata', { type: 'bank' });
              let bankName = user.bankName || user.bank || user.firstName || null;
              if (bankName) {
                  const lower = String(bankName).toLowerCase().trim();
                  const BANK_NAME_MAP: Record<string, string> = {
                      auxilo: "Auxilo Finserve",
                      avanse: "Avanse Financial",
                      credila: "HDFC Credila",
                      idfc: "IDFC FIRST Bank",
                      poonawalla: "Poonawalla Fincorp",
                  };
                  for (const [k, v] of Object.entries(BANK_NAME_MAP)) {
                      if (lower.includes(k)) {
                          bankName = v;
                          break;
                      }
                  }
                  fallbackQuery = fallbackQuery.contains('metadata', { bank: bankName });
              }
          } else if (user && (user.role === 'agent' || user.role === 'partner_agent')) {
              fallbackQuery = fallbackQuery.or('metadata->>type.eq.agent,metadata->>type.eq.agent_to_staff');
          } else if (user && (user.role === 'staff' || user.role === 'support')) {
              if (user.assignedStaffId) {
                  fallbackQuery = fallbackQuery.contains('metadata', { assignedStaffId: user.assignedStaffId });
              } else if (user.assignedOnly && (user.id || user.uid)) {
                  const staffId = user.id || user.uid;
                  fallbackQuery = fallbackQuery.contains('metadata', { assignedStaffId: staffId });
              }
          } else if (user) {
              const email = (user.email || '').trim().toLowerCase();
              const phone = (user.phoneNumber || user.mobile || '').trim();
              if (email && phone) {
                  fallbackQuery = fallbackQuery.or(`customerEmail.ilike.${email},customerPhone.eq.${phone}`);
              } else if (email) {
                  fallbackQuery = fallbackQuery.ilike('customerEmail', email);
              } else if (phone) {
                  fallbackQuery = fallbackQuery.eq('customerPhone', phone);
              }
          }
          const { data: fallbackData, error: fallbackError } = await fallbackQuery;
          if (fallbackError) {
              const isFallbackMissing = fallbackError?.code === 'PGRST205' || String(fallbackError?.message || '').includes('schema cache');
              if (isFallbackMissing) {
                  this.logger.warn(`[ChatService] Fallback query: chat tables not in schema cache. Returning empty list.`);
                  this.ensureChatTables().catch(() => {});
                  return [];
              }
              this.logger.error('Fallback query failed:', fallbackError);
              return [];
          }
          data = fallbackData || [];
      }
      
      // Batch-enrich bank/staff conversations with studentName, applicationNumber, assignedStaffName, and bankerName
      const appIds = Array.from(
          new Set(
              data
                  .map((c: any) => c?.metadata?.applicationId || c?.applicationId)
                  .filter(Boolean)
          )
      ) as string[];

      const appMap: Record<string, any> = {};
      const staffUserMap: Record<string, string> = {};
      const bankUserMap: Record<string, string> = {};

      if (appIds.length > 0) {
          const { data: apps } = await this.db
              .from('LoanApplication')
              .select('id, applicationNumber, firstName, lastName, assignedStaffId, bank')
              .in('id', appIds);
          if (Array.isArray(apps)) {
              apps.forEach((a: any) => {
                  appMap[a.id] = a;
              });
          }

          const staffIds = Array.from(
              new Set(
                  (apps || []).map((a: any) => a.assignedStaffId).filter(Boolean)
              )
          ) as string[];

          if (staffIds.length > 0) {
              const { data: staffRows } = await this.db
                  .from('User')
                  .select('id, firstName, lastName, email')
                  .in('id', staffIds);
              if (Array.isArray(staffRows)) {
                  staffRows.forEach((s: any) => {
                      const full = `${s.firstName || ''} ${s.lastName || ''}`.trim();
                      if (full) staffUserMap[s.id] = full;
                  });
              }
          }
      }

      const hasBankConvs = data.some(
          (c: any) => c?.metadata?.type === 'bank' || String(c?.customerPhone || '').startsWith('BNK_')
      );
      if (hasBankConvs) {
          const { data: bankUsers } = await this.db
              .from('User')
              .select('firstName, lastName, bank, bankName')
              .in('role', ['bank', 'partner_bank'])
              .limit(100);
          if (Array.isArray(bankUsers)) {
              bankUsers.forEach((bu: any) => {
                  const full = `${bu.firstName || ''} ${bu.lastName || ''}`.trim();
                  const key = String(bu.bankName || bu.bank || '').toLowerCase().trim();
                  if (full && key && !bankUserMap[key]) {
                      bankUserMap[key] = full;
                  }
              });
          }
      }

      // Sort messages and format
      let formatted = data.map((conv: any) => {
          const sortedMessages = conv.Message && conv.Message.length > 0
              ? conv.Message.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
              : [];
          
          let unreadCount = 0;
          if (user) {
              const isBank = user.role === 'bank' || user.role === 'partner_bank';
              unreadCount = sortedMessages.filter((m: any) => {
                  if (m.status === 'read') return false;
                  if (isBank) {
                      return m.senderType !== 'bank' && m.senderType !== 'partner_bank';
                  } else {
                      return m.senderType !== 'staff' && m.senderType !== 'admin' && m.senderType !== 'super_admin' && m.senderType !== 'agent';
                  }
              }).length;
          }

          const rawMeta = { ...(conv.metadata || {}) };
          const linkedApp = appMap[rawMeta.applicationId || conv.applicationId];
          if (linkedApp) {
              if (!rawMeta.applicationNumber && linkedApp.applicationNumber) {
                  rawMeta.applicationNumber = linkedApp.applicationNumber;
              }
              if (!rawMeta.studentName) {
                  const stName = `${linkedApp.firstName || ''} ${linkedApp.lastName || ''}`.trim();
                  if (stName) rawMeta.studentName = stName;
              }
              if (!rawMeta.assignedStaffName && linkedApp.assignedStaffId && staffUserMap[linkedApp.assignedStaffId]) {
                  rawMeta.assignedStaffName = staffUserMap[linkedApp.assignedStaffId];
              }
              if (!rawMeta.bank && linkedApp.bank) {
                  rawMeta.bank = linkedApp.bank;
              }
          }

          if (!rawMeta.assignedStaffName) {
              const staffMsg = sortedMessages.find((m: any) =>
                  ['staff', 'admin', 'super_admin', 'support'].includes(String(m.senderType || '').toLowerCase()) && m.senderName
              );
              if (staffMsg?.senderName) rawMeta.assignedStaffName = staffMsg.senderName;
          }
          if (!rawMeta.bankerName) {
              const bankMsg = sortedMessages.find((m: any) =>
                  ['bank', 'partner_bank'].includes(String(m.senderType || '').toLowerCase()) && m.senderName
              );
              if (bankMsg?.senderName) {
                  rawMeta.bankerName = bankMsg.senderName;
              } else if (rawMeta.bank) {
                  const bankKey = String(rawMeta.bank).toLowerCase().trim();
                  const matchedBanker = Object.entries(bankUserMap).find(([k]) =>
                      k.includes(bankKey) || bankKey.includes(k)
                  );
                  if (matchedBanker) rawMeta.bankerName = matchedBanker[1];
              }
          }

          let cleanCustomerName = conv.customerName;
          if (!cleanCustomerName || cleanCustomerName.startsWith('BNK_') || cleanCustomerName.startsWith('STF_')) {
              if (rawMeta.studentName || rawMeta.applicantName) {
                  cleanCustomerName = rawMeta.studentName || rawMeta.applicantName;
              } else if (rawMeta.bank) {
                  cleanCustomerName = rawMeta.applicationNumber
                      ? `${rawMeta.bank} • App #${rawMeta.applicationNumber}`
                      : rawMeta.bank;
              } else if (conv.customerPhone && conv.customerPhone.startsWith('BNK_')) {
                  const parts = conv.customerPhone.split('_APP_');
                  const bankName = parts[0].replace(/^BNK_/, '').replace(/_SUP$/, '').replace(/_/g, ' ');
                  const appId = parts[1] || '';
                  cleanCustomerName = appId ? `${bankName} • App #${appId.slice(0, 8)}` : bankName;
              }
          }

          return {
              id: conv.id,
              customerPhone: conv.customerPhone,
              customerEmail: conv.customerEmail,
              customerName: cleanCustomerName || conv.customerName,
              metadata: rawMeta,
              status: conv.status,
              updatedAt: conv.updatedAt,
              createdAt: conv.createdAt,
              lastMessage: sortedMessages[0] || null,
              unreadCount
          };
      });

      if (user && user.role === 'support') {
          formatted = formatted.filter((conv: any) => 
              conv.metadata?.type === 'support_to_staff' || 
              conv.metadata?.type === 'support_to_bank'
          );
      }

      return formatted;
    } catch (e: any) {
      this.logger.error('Error fetching conversations:', e);
      return [];
    }
  }

  async getMessages(conversationId: string) {
    try {
      const { data, error } = await this.db
        .from('Message')
        .select('*')
        .eq('conversationId', conversationId)
        .order('createdAt', { ascending: true });

      if (error) {
        if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
          this.logger.warn(`[ChatService] Message table not in schema cache (${error?.message}). Returning empty messages.`);
          this.ensureChatTables().catch(() => {});
          return [];
        }
        this.logger.error('Failed to query messages:', error);
        return [];
      }

      return data || [];
    } catch (e: any) {
      this.logger.error('Error fetching messages:', e);
      return [];
    }
  }

  async getMessageById(messageId: string) {
    try {
      const { data, error } = await this.db
        .from('Message')
        .select('*')
        .eq('id', messageId)
        .maybeSingle();

      if (error) {
        if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
          this.logger.warn(`[ChatService] Message table not in schema cache (${error?.message}). Returning null.`);
          this.ensureChatTables().catch(() => {});
          return null;
        }
        throw new HttpException('Db Error', HttpStatus.INTERNAL_SERVER_ERROR);
      }
      return data;
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      this.logger.warn(`[ChatService] getMessageById error: ${e?.message}`);
      return null;
    }
  }

  async getMessagesByPhone(phone: string) {
    const cleanPhone = this.normalizePhone(phone);
    
    try {
      // Find most recently updated active conversation first
      const { data: convData, error } = await this.db
        .from('Conversation')
        .select('id')
        .eq('customerPhone', cleanPhone)
        .eq('status', 'active')
        .order('updatedAt', { ascending: false })
        .limit(1);

      if (error) {
        if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
          this.ensureChatTables().catch(() => {});
          return [];
        }
      }

      const conv = convData?.[0] || null;
      if (!conv) return [];

      return this.getMessages(conv.id);
    } catch (e: any) {
      return [];
    }
  }

  async getConversationById(id: string) {
    try {
      const { data, error } = await this.db
        .from('Conversation')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        if (error.code === 'PGRST205' || String(error.message || '').includes('schema cache')) {
          this.logger.warn(`[ChatService] Conversation table not in schema cache (${error?.message}). Returning null.`);
          this.ensureChatTables().catch(() => {});
          return null;
        }
        throw new HttpException('Db Error', HttpStatus.INTERNAL_SERVER_ERROR);
      }
      return data;
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      this.logger.warn(`[ChatService] getConversationById error: ${e?.message}`);
      return null;
    }
  }

  async markMessagesAsRead(conversationId: string, readerType: 'customer' | 'staff_or_bank', readerRole?: string) {
    let convType = 'staff';
    try {
      const { data: conv } = await this.db
        .from('Conversation')
        .select('metadata')
        .eq('id', conversationId)
        .maybeSingle();
      if (conv?.metadata?.type) {
        convType = conv.metadata.type;
      }
    } catch (e) {
      this.logger.error('Failed to fetch conversation metadata for markMessagesAsRead', e);
    }

    let query = this.db
      .from('Message')
      .update({ status: 'read' })
      .eq('conversationId', conversationId)
      .neq('status', 'read');

    const role = readerRole || (readerType === 'customer' ? 'customer' : 'staff');

    if (convType === 'support_to_staff' || convType === 'support_to_bank') {
      if (role === 'support') {
        query = query.neq('senderType', 'support');
      } else {
        query = query.eq('senderType', 'support');
      }
    } else if (convType === 'bank') {
      const isBankRole = ['bank', 'partner_bank'].includes(role);
      if (isBankRole) {
        query = query.neq('senderType', 'bank').neq('senderType', 'partner_bank');
      } else {
        query = query.in('senderType', ['bank', 'partner_bank']);
      }
    } else {
      if (readerType === 'customer' || role === 'customer') {
        query = query.neq('senderType', 'customer');
      } else {
        query = query.eq('senderType', 'customer');
      }
    }

    const { data, error } = await query.select();

    if (error) {
      this.logger.error('Failed to mark messages as read', error);
      throw new HttpException('Database error', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return data;
  }

  async editMessage(messageId: string, newContent: string) {
    const { data, error } = await this.db
      .from('Message')
      .update({ content: newContent })
      .eq('id', messageId)
      .select()
      .single();

    if (error) {
      this.logger.error('Failed to edit message', error);
      throw new HttpException('Database error editing message', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return data;
  }

  async deleteMessage(messageId: string) {
    const { error } = await this.db
      .from('Message')
      .delete()
      .eq('id', messageId);

    if (error) {
      this.logger.error('Failed to delete message', error);
      throw new HttpException('Database error deleting message', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return true;
  }

  async updateCustomerName(id: string, name: string) {
    const { data, error } = await this.db
      .from('Conversation')
      .update({ customerName: name, updatedAt: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      this.logger.error(`Failed to update customer name for conversation ${id}`, error);
      throw new HttpException(error.message || 'Failed to update customer name', HttpStatus.BAD_REQUEST);
    }
    return data;
  }

  @OnEvent('bank.submission.created')
  async handleBankSubmissionCreated(payload: {
    submissionId: string;
    applicationId: string;
    bankId: string;
    bankName: string;
  }) {
    try {
      let bankName = payload.bankName;
      const BANK_NAME_MAP: Record<string, string> = {
        auxilo: "Auxilo Finserve",
        avanse: "Avanse Financial",
        credila: "HDFC Credila",
        idfc: "IDFC FIRST Bank",
        poonawalla: "Poonawalla Fincorp",
      };
      const lower = String(bankName || '').toLowerCase().trim();
      for (const [key, val] of Object.entries(BANK_NAME_MAP)) {
        if (lower.includes(key)) {
          bankName = val;
          break;
        }
      }

      const safeBank = bankName.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      const syntheticPhone = payload.applicationId
        ? `BNK_${safeBank}_APP_${payload.applicationId}`
        : `BNK_${safeBank}`;

      let studentName = '';
      let appNumber = '';

      if (payload.applicationId) {
        const { data: application } = await this.db
          .from('LoanApplication')
          .select('firstName, lastName, applicationNumber')
          .eq('id', payload.applicationId)
          .single();
        if (application) {
          studentName = `${application.firstName || ''} ${application.lastName || ''}`.trim();
          appNumber = application.applicationNumber || '';
        }
      }

      const shortAppId = appNumber || (payload.applicationId ? payload.applicationId.slice(0, 8) : '');
      const displayName = payload.applicationId
        ? `${bankName} - App #${shortAppId}`
        : `${bankName} (Bank)`;

      const conversation = await this.getOrCreateConversation(
        syntheticPhone,
        `bank+${safeBank.toLowerCase()}@internal`,
        'bank',
        displayName,
        bankName,
        {
          type: 'bank',
          bank: bankName,
          applicationId: payload.applicationId || null,
          applicationNumber: appNumber || null,
          studentName: studentName || null,
        }
      );
      this.logger.log(`[ChatService] Auto-created bank chat conversation ${conversation.id} for bank: ${bankName}, app: ${payload.applicationId}`);

      this.eventEmitter.emit('chat.conversation.created', {
        conversation,
        type: 'bank',
        bankName,
      });
    } catch (err) {
      this.logger.error('[ChatService] Failed to auto-create bank conversation on submission:', err);
    }
  }
}

