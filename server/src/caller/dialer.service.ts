import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  Optional,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { S3Service } from '../document/s3.service';
import { OpenRouterService } from '../ai/services/openrouter.service';

export interface DialerCallLog {
  id: string;
  externalCallId?: string;
  externalRef?: string;
  event?: string;
  phoneNumber: string;
  leadId?: string;
  leadName?: string;
  callerId?: string;
  callerEmail?: string;
  callerName?: string;
  status: string;
  durationSeconds?: number;
  recordingUrl?: string;
  s3Bucket?: string;
  s3Key?: string;
  s3MetadataKey?: string;
  filename?: string;
  campaignId?: string;
  contactId?: string;
  attemptId?: string;
  s3Verified?: boolean;
  transcript?: string;
  summary?: string;
  sentiment?: string;
  actionItems?: string[];
  transcriptionStatus?: 'pending' | 'processing' | 'completed' | 'failed';
  transcriptionError?: string;
  transcribedAt?: string;
  notes?: string;
  optedOut?: boolean;
  mode: 'live' | 'mock';
  startedAt: string;
  endedAt?: string;
  raw?: Record<string, any>;
}

interface DialerStore {
  calls: DialerCallLog[];
}

export interface InitiateCallInput {
  phoneNumber: string;
  leadId?: string;
  leadName?: string;
  externalRef?: string;
  callerId?: string;
  callerEmail?: string;
  callerName?: string;
  callerPhone?: string;
  agentPhone?: string;
  webAccessToken?: string;
  pairingCode?: string;
  dashboardType?: string;
}

export interface CreatePairingInput {
  name?: string;
  phone?: string;
  email?: string;
  dashboardType?: string;
  agentRole?: string;
}

@Injectable()
export class DialerService {
  private readonly logger = new Logger(DialerService.name);

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly s3Service?: S3Service,
    @Optional() private readonly openRouterService?: OpenRouterService,
  ) {}

  private get baseUrl(): string {
    const url =
      this.config.get<string>('DIALER_API_URL') ||
      this.config.get<string>('DIALER_API_BASE_URL') ||
      '';
    return url.trim().replace(/\/+$/, '');
  }

  private get apiKey(): string {
    return (this.config.get<string>('DIALER_API_KEY') || '').trim();
  }

  private get apiKeyHeader(): string {
    return (this.config.get<string>('DIALER_API_KEY_HEADER') || 'X-API-Key').trim();
  }

  private get callPath(): string {
    const p = (this.config.get<string>('DIALER_CALL_PATH') || '/api/call').trim();
    return p.startsWith('/') ? p : `/${p}`;
  }

  private get logsPath(): string {
    const p = (this.config.get<string>('DIALER_LOGS_PATH') || '/api/calls').trim();
    return p.startsWith('/') ? p : `/${p}`;
  }

  private get webhookSecret(): string {
    return (this.config.get<string>('DIALER_WEBHOOK_SECRET') || '').trim();
  }

  private get isMockMode(): boolean {
    const flag = (this.config.get<string>('DIALER_MOCK_MODE') || '').trim().toLowerCase();
    if (flag === 'true') return true;
    return !this.baseUrl;
  }

  private getStorePath(): string {
    const dir = path.join(process.cwd(), 'scratch');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'dialer_calls.json');
  }

  private readStore(): DialerStore {
    const file = this.getStorePath();
    if (!fs.existsSync(file)) {
      return { calls: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        calls: Array.isArray(parsed?.calls) ? parsed.calls : [],
      };
    } catch {
      return { calls: [] };
    }
  }

  private writeStore(store: DialerStore): void {
    const file = this.getStorePath();
    const trimmed = { calls: store.calls.slice(0, 500) };
    fs.writeFileSync(file, JSON.stringify(trimmed, null, 2), 'utf8');
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      const headerName = this.apiKeyHeader;
      if (
        headerName.toLowerCase() === 'authorization' &&
        !this.apiKey.toLowerCase().startsWith('bearer ')
      ) {
        headers[headerName] = `Bearer ${this.apiKey}`;
      } else {
        headers[headerName] = this.apiKey;
      }
    }
    return headers;
  }

  private normalizePhone(raw: string): string {
    return String(raw || '').replace(/[^\d+]/g, '').trim();
  }

  private resolveAgentEmail(email?: string, phone?: string): string {
    const trimmed = (email || '').trim();
    if (trimmed) return trimmed;
    const digits = (phone || '').replace(/\D/g, '') || randomUUID().slice(0, 8);
    return `${digits}@agents.vidyaloans.in`;
  }

  private resolveAgentRole(role?: string, dashboardType?: string): 'admin' | 'manager' | 'agent' {
    const r = (role || dashboardType || '').toLowerCase();
    if (r.includes('admin')) return 'admin';
    if (r.includes('manager') || r.includes('staff')) return 'manager';
    return 'agent';
  }

  getConfigStatus() {
    return {
      configured: Boolean(this.baseUrl),
      mockMode: this.isMockMode,
      dialerApiUrl: this.baseUrl || null,
      baseUrl: this.baseUrl ? this.baseUrl.replace(/^(https?:\/\/[^/]+).*$/, '$1') : null,
      callPath: this.callPath,
      logsPath: this.logsPath,
      webhookConfigured: Boolean(this.webhookSecret),
    };
  }

  async createPairing(input: CreatePairingInput) {
    const dashboard = (input.dashboardType || 'Dashboard').trim();
    const partnerSite = `vidyaloans.in — ${dashboard}`;
    const agentName = (input.name || 'VidyaLoans User').trim();
    const rawDigits = (input.phone || '').replace(/\D/g, '');
    const normalizedTenDigits =
      rawDigits.length === 12 && rawDigits.startsWith('91')
        ? rawDigits.slice(2)
        : rawDigits;
    const agentPhone = normalizedTenDigits;
    const agentEmail = this.resolveAgentEmail(input.email, agentPhone);
    const agentRole = this.resolveAgentRole(input.agentRole, dashboard);

    if (this.isMockMode) {
      const code = String(randomInt(100000, 999999));
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      return {
        code,
        expiresAt,
        webAccessToken: `mock_web_${randomUUID()}`,
        partnerSite,
        dashboardType: dashboard,
        agentPhone: agentPhone || undefined,
        dialerApiUrl: null,
        mockMode: true,
      };
    }

    if (!this.isMockMode && agentPhone.length !== 10) {
      throw new BadRequestException(
        'Please enter a valid 10-digit mobile number to pair with the Universal Dialer.',
      );
    }

    const targetUrl = `${this.baseUrl}/pairing/create`;
    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          agentName,
          agentPhone: agentPhone || undefined,
          agentEmail,
          agentRole,
          partnerSite,
          dashboardType: dashboard,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { rawText: text };
      }

      if (!res.ok) {
        const errMsg = data?.message || data?.error || `Dialer pairing API returned HTTP ${res.status}`;
        this.logger.warn(`Dialer pairing error (${res.status}): ${errMsg}`);
        throw new BadRequestException(`Dialer pairing failed: ${errMsg}`);
      }

      return {
        code: data.code || data.pairingCode,
        expiresAt: data.expiresAt || new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        webAccessToken: data.webAccessToken || data.token,
        partnerSite: data.partnerSite || partnerSite,
        dashboardType: dashboard,
        agentPhone: agentPhone || undefined,
        dialerApiUrl: this.baseUrl,
        mockMode: false,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`Failed to reach dialer pairing API at ${targetUrl}: ${err?.message || err}`);
      throw new BadRequestException(
        `Could not connect to dialer backend (${err?.message || 'network error'}).`,
      );
    }
  }

  async initiateCall(input: InitiateCallInput) {
    const phoneNumber = this.normalizePhone(input.phoneNumber);
    if (!phoneNumber || phoneNumber.length < 7) {
      throw new BadRequestException('A valid phone number is required to place a call.');
    }

    const now = new Date().toISOString();
    const localId = randomUUID();

    if (this.isMockMode) {
      const mockEntry: DialerCallLog = {
        id: localId,
        externalCallId: `mock-${localId.slice(0, 8)}`,
        externalRef: input.externalRef || input.leadId,
        phoneNumber,
        leadId: input.leadId,
        leadName: input.leadName,
        callerId: input.callerId,
        callerEmail: input.callerEmail,
        callerName: input.callerName,
        status: 'queued_mock',
        mode: 'mock',
        startedAt: now,
        notes: 'Simulated dialer trigger (DIALER_API_URL not configured yet)',
      };
      const store = this.readStore();
      store.calls.unshift(mockEntry);
      this.writeStore(store);

      return {
        success: true,
        mode: 'mock' as const,
        call: mockEntry,
        message: `Mock dialer triggered for ${phoneNumber}. Add DIALER_API_URL & DIALER_API_KEY in server/.env to connect your live APK backend.`,
      };
    }

    const targetUrl = `${this.baseUrl}${this.callPath}`;
    const resolvedAgentPhone = this.normalizePhone(input.agentPhone || input.callerPhone || '');
    const payload = {
      phoneNumber,
      phone: phoneNumber,
      to: phoneNumber,
      leadId: input.leadId,
      externalRef: input.externalRef || input.leadId,
      leadName: input.leadName,
      callerId: input.callerId,
      callerEmail: input.callerEmail,
      callerName: input.callerName,
      callerPhone: resolvedAgentPhone || input.callerPhone,
      agentPhone: resolvedAgentPhone || undefined,
      webAccessToken: input.webAccessToken || undefined,
      pairingCode: input.pairingCode || undefined,
      dashboardType: input.dashboardType || undefined,
    };

    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });

      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { rawText: text };
      }

      if (!res.ok) {
        const errMsg = data?.message || data?.error || `Dialer API returned HTTP ${res.status}`;
        this.logger.warn(`Dialer API error (${res.status}): ${errMsg}`);
        throw new BadRequestException(`Dialer backend error: ${errMsg}`);
      }

      const entry: DialerCallLog = {
        id: localId,
        externalCallId: String(data?.callId || data?.id || data?.data?.id || ''),
        externalRef: input.externalRef || input.leadId,
        phoneNumber,
        leadId: input.leadId,
        leadName: input.leadName,
        callerId: input.callerId,
        callerEmail: input.callerEmail,
        callerName: input.callerName,
        status: String(data?.status || 'initiated'),
        mode: 'live',
        startedAt: now,
        raw: data,
      };

      const store = this.readStore();
      store.calls.unshift(entry);
      this.writeStore(store);

      return {
        success: true,
        mode: 'live' as const,
        call: entry,
        message: data?.message || `Call request sent to mobile APK for ${phoneNumber}.`,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`Failed to reach dialer API at ${targetUrl}: ${err?.message || err}`);
      throw new BadRequestException(
        `Could not connect to dialer backend (${err?.message || 'network error'}).`,
      );
    }
  }

  async getCallLogs(filters?: {
    phoneNumber?: string;
    leadId?: string;
    callerEmail?: string;
    limit?: number;
  }) {
    const store = this.readStore();
    let remoteCalls: DialerCallLog[] = [];
    let remoteError: string | null = null;

    if (!this.isMockMode) {
      try {
        const params = new URLSearchParams();
        if (filters?.phoneNumber) params.set('phoneNumber', this.normalizePhone(filters.phoneNumber));
        if (filters?.leadId) params.set('leadId', filters.leadId);
        if (filters?.callerEmail) params.set('callerEmail', filters.callerEmail);
        if (filters?.limit) params.set('limit', String(filters.limit));

        const qs = params.toString();
        const url = `${this.baseUrl}${this.logsPath}${qs ? `?${qs}` : ''}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: this.buildHeaders(),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json: any = await res.json();
          const list = Array.isArray(json)
            ? json
            : Array.isArray(json?.calls)
              ? json.calls
              : Array.isArray(json?.data)
                ? json.data
                : [];
          remoteCalls = list.map((item: any) => ({
            id: String(item?.id || item?._id || randomUUID()),
            externalCallId: String(item?.callId || item?.id || item?._id || ''),
            externalRef: item?.externalRef ? String(item.externalRef) : undefined,
            phoneNumber: String(item?.phoneNumber || item?.phone || item?.to || ''),
            leadId: item?.leadId ? String(item.leadId) : undefined,
            leadName: item?.leadName ? String(item.leadName) : undefined,
            callerId: item?.callerId ? String(item.callerId) : undefined,
            callerEmail: item?.callerEmail ? String(item.callerEmail) : undefined,
            callerName: item?.callerName ? String(item.callerName) : undefined,
            status: String(item?.status || 'completed'),
            durationSeconds:
              typeof item?.durationSeconds === 'number'
                ? item.durationSeconds
                : typeof item?.duration === 'number'
                  ? item.duration
                  : undefined,
            recordingUrl: item?.recordingUrl || item?.recording || undefined,
            notes: item?.notes || undefined,
            mode: 'live' as const,
            startedAt: String(item?.startedAt || item?.createdAt || new Date().toISOString()),
            endedAt: item?.endedAt ? String(item.endedAt) : undefined,
            raw: item,
          }));
        } else {
          remoteError = `Dialer logs API returned HTTP ${res.status}`;
        }
      } catch (err: any) {
        remoteError = err?.message || 'Failed to fetch remote dialer logs';
      }
    }

    const merged = remoteCalls.length > 0 ? remoteCalls : store.calls;
    const phoneFilter = filters?.phoneNumber ? this.normalizePhone(filters.phoneNumber) : '';
    const filtered = merged.filter((c) => {
      if (phoneFilter && !this.normalizePhone(c.phoneNumber).includes(phoneFilter)) return false;
      if (filters?.leadId && c.leadId !== filters.leadId && c.externalRef !== filters.leadId) return false;
      if (
        filters?.callerEmail &&
        (c.callerEmail || '').toLowerCase() !== filters.callerEmail.toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    const limit = Math.min(Math.max(Number(filters?.limit) || 50, 1), 200);
    return {
      configured: Boolean(this.baseUrl),
      mockMode: this.isMockMode,
      remoteError,
      calls: filtered.slice(0, limit),
    };
  }

  async getCallRecordings(filters?: {
    phoneNumber?: string;
    leadId?: string;
    callerEmail?: string;
    limit?: number;
  }) {
    const logsResult = await this.getCallLogs(filters);
    const phoneDigits = (filters?.phoneNumber || '').replace(/\D/g, '').slice(-10);
    const leadIdFilter = (filters?.leadId || '').trim();
    const audioExtRegex = /\.(mp3|wav|m4a|aac|ogg|webm|amr|3gp)(\?|$)/i;

    let s3Objects: Array<{ key: string; size?: number; lastModified?: string }> = [];
    if (this.s3Service) {
      const prefixes = ['recordings/', 'call-recordings/', 'calls/'];
      const lists = await Promise.all(prefixes.map((p) => this.s3Service!.listObjects(p, 200)));
      const mergedMap = new Map<string, { key: string; size?: number; lastModified?: string }>();
      lists.flat().forEach((o) => mergedMap.set(o.key, o));
      if (mergedMap.size === 0) {
        const rootAudio = await this.s3Service.listObjects('', 200);
        rootAudio
          .filter((o) => audioExtRegex.test(o.key))
          .forEach((o) => mergedMap.set(o.key, o));
      }
      s3Objects = Array.from(mergedMap.values()).filter((o) => audioExtRegex.test(o.key));
    }

    const extractS3Key = (url?: string): string | null => {
      if (!url) return null;
      if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, '');
      const match = url.match(/amazonaws\.com\/([^?]+)/i);
      return match ? decodeURIComponent(match[1]) : null;
    };

    const localStore = this.readStore();
    const localByS3Key = new Map<string, DialerCallLog>();
    for (const c of localStore.calls) {
      if (c.s3Key) localByS3Key.set(c.s3Key, c);
      if (c.filename) localByS3Key.set(c.filename, c);
    }

    const usedS3Keys = new Set<string>();
    const enrichedCalls = await Promise.all(
      logsResult.calls.map(async (call) => {
        let recordingUrl = call.recordingUrl;
        let s3Key = call.s3Key || extractS3Key(recordingUrl);

        if (!s3Key && s3Objects.length > 0) {
          const callDigits = (call.phoneNumber || '').replace(/\D/g, '').slice(-10);
          const matched = s3Objects.find((o) => {
            const k = o.key.toLowerCase();
            if (call.externalCallId && k.includes(call.externalCallId.toLowerCase())) return true;
            if (call.attemptId && k.includes(call.attemptId.toLowerCase())) return true;
            if (call.filename && k.endsWith(call.filename.toLowerCase())) return true;
            if (callDigits && k.includes(callDigits)) return true;
            if (call.leadId && k.includes(call.leadId.toLowerCase())) return true;
            return false;
          });
          if (matched) {
            s3Key = matched.key;
          }
        }

        if (s3Key && this.s3Service) {
          usedS3Keys.add(s3Key);
          try {
            recordingUrl = await this.s3Service.getPresignedUrl(s3Key, 3600);
          } catch {
            // keep original recordingUrl
          }
        }

        const storedMeta = (s3Key && localByS3Key.get(s3Key)) || (call.filename && localByS3Key.get(call.filename));

        return {
          ...call,
          s3Key: s3Key || undefined,
          recordingUrl: recordingUrl || undefined,
          transcript: call.transcript || storedMeta?.transcript,
          summary: call.summary || storedMeta?.summary,
          sentiment: call.sentiment || storedMeta?.sentiment,
          actionItems: call.actionItems || storedMeta?.actionItems,
          transcriptionStatus: call.transcriptionStatus || storedMeta?.transcriptionStatus,
          transcriptionError: call.transcriptionError || storedMeta?.transcriptionError,
          transcribedAt: call.transcribedAt || storedMeta?.transcribedAt,
        };
      }),
    );

    // Include standalone S3 recordings matching this user's phone/leadId
    const matchingS3 = s3Objects.filter((o) => {
      if (usedS3Keys.has(o.key)) return false;
      const stored = localByS3Key.get(o.key);
      const k = o.key.toLowerCase();
      if (phoneDigits) {
        const storedDigits = (stored?.phoneNumber || '').replace(/\D/g, '').slice(-10);
        if (k.includes(phoneDigits) || storedDigits === phoneDigits) return true;
      }
      if (leadIdFilter) {
        if (k.includes(leadIdFilter.toLowerCase()) || stored?.leadId === leadIdFilter) return true;
      }
      return !phoneDigits && !leadIdFilter;
    });

    const s3OnlyEntries = await Promise.all(
      matchingS3.map(async (o) => {
        let url: string | undefined;
        if (this.s3Service) {
          try {
            url = await this.s3Service.getPresignedUrl(o.key, 3600);
          } catch {
            url = undefined;
          }
        }
        const stored = localByS3Key.get(o.key);
        return {
          id: stored?.id || `s3-${o.key}`,
          externalCallId: stored?.externalCallId,
          phoneNumber: stored?.phoneNumber || filters?.phoneNumber || '—',
          leadId: stored?.leadId || filters?.leadId,
          leadName: stored?.leadName,
          callerName: stored?.callerName,
          callerEmail: stored?.callerEmail,
          status: stored?.status || 'recorded',
          durationSeconds: stored?.durationSeconds,
          mode: 'live' as const,
          startedAt: stored?.startedAt || o.lastModified || new Date().toISOString(),
          endedAt: stored?.endedAt,
          s3Key: o.key,
          s3MetadataKey: stored?.s3MetadataKey,
          filename: stored?.filename,
          fileSizeBytes: o.size,
          recordingUrl: url,
          transcript: stored?.transcript,
          summary: stored?.summary,
          sentiment: stored?.sentiment,
          actionItems: stored?.actionItems,
          transcriptionStatus: stored?.transcriptionStatus,
          transcriptionError: stored?.transcriptionError,
          transcribedAt: stored?.transcribedAt,
          notes: stored?.notes,
        };
      }),
    );

    const combined = [...enrichedCalls, ...s3OnlyEntries].sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );

    const limit = Math.min(Math.max(Number(filters?.limit) || 50, 1), 200);
    return {
      ...logsResult,
      s3Configured: Boolean(process.env.AWS_S3_BUCKET_NAME),
      recordingsCount: combined.filter((c) => Boolean(c.recordingUrl)).length,
      calls: combined.slice(0, limit),
    };
  }

  private verifyWebhookSignature(
    rawBody: string,
    signature?: string,
    timestamp?: string,
    fallbackSecret?: string,
  ): boolean {
    if (!this.webhookSecret) return true;
    if (fallbackSecret && fallbackSecret === this.webhookSecret) return true;
    if (!signature) return false;

    const cleanSig = signature.replace(/^sha256=/i, '').trim();
    const candidates = timestamp
      ? [`${timestamp}.${rawBody}`, rawBody]
      : [rawBody];

    for (const payloadStr of candidates) {
      const expectedHex = createHmac('sha256', this.webhookSecret)
        .update(payloadStr)
        .digest('hex');
      try {
        const a = Buffer.from(cleanSig, 'hex');
        const b = Buffer.from(expectedHex, 'hex');
        if (a.length === b.length && timingSafeEqual(a, b)) {
          return true;
        }
      } catch {
        // non-hex signature; ignore
      }
    }
    return false;
  }

  handleWebhook(
    payload: Record<string, any>,
    options?: {
      rawBody?: string;
      signature?: string;
      timestamp?: string;
      secret?: string;
    },
  ) {
    const rawBody = options?.rawBody || JSON.stringify(payload || {});
    if (
      !this.verifyWebhookSignature(
        rawBody,
        options?.signature,
        options?.timestamp,
        options?.secret,
      )
    ) {
      throw new UnauthorizedException('Invalid dialer webhook signature');
    }

    const event = String(payload?.event || payload?.type || '');
    const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
    const rec = data?.record && typeof data.record === 'object' ? data.record : {};
    const externalId = String(
      data?.callId || data?.attemptId || data?.id || payload?.callId || payload?.attemptId || '',
    );
    const externalRef =
      data?.externalRef ||
      payload?.externalRef ||
      data?.leadId ||
      payload?.leadId ||
      data?.contactId ||
      payload?.contactId;
    const phoneNumber = this.normalizePhone(
      String(
        data?.phoneNumber ||
          data?.phone ||
          data?.to ||
          rec?.recipient ||
          payload?.phoneNumber ||
          '',
      ),
    );
    const now = new Date().toISOString();

    const s3RecordingKey = data?.s3RecordingKey
      ? String(data.s3RecordingKey).replace(/^\/+/, '')
      : undefined;
    const s3MetadataKey = data?.s3MetadataKey
      ? String(data.s3MetadataKey).replace(/^\/+/, '')
      : undefined;
    const s3Bucket = data?.s3Bucket ? String(data.s3Bucket) : undefined;
    const filename = data?.filename
      ? String(data.filename)
      : rec?.filename
        ? String(rec.filename)
        : undefined;

    const parseDurationSeconds = (val: any): number | undefined => {
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'string' && val.trim()) {
        const s = val.trim();
        if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(s)) {
          const parts = s.split(':').map((n) => parseInt(n, 10));
          if (parts.length === 2) return parts[0] * 60 + parts[1];
          if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
        const num = parseFloat(s.replace(/[^\d.]/g, ''));
        if (Number.isFinite(num)) return Math.round(num);
      }
      return undefined;
    };

    const parsedDuration =
      parseDurationSeconds(data?.durationSeconds) ??
      parseDurationSeconds(data?.duration) ??
      parseDurationSeconds(rec?.duration);

    const isRecordingReady =
      event === 'call.recording_ready' || Boolean(s3RecordingKey);

    const mappedStatus =
      event === 'call.completed' || isRecordingReady
        ? String(data?.outcome || data?.status || 'completed')
        : event === 'call.interrupted'
          ? 'interrupted'
          : event === 'campaign.stopped'
            ? 'campaign_stopped'
            : event === 'contact.opted_out'
              ? 'opted_out'
              : String(data?.status || payload?.status || 'updated');

    const store = this.readStore();
    const existingIdx = store.calls.findIndex(
      (c) =>
        (externalId && (c.externalCallId === externalId || c.id === externalId || c.attemptId === externalId)) ||
        (s3RecordingKey && c.s3Key === s3RecordingKey) ||
        (filename && c.filename === filename),
    );

    const leadName = data?.leadName
      ? String(data.leadName)
      : rec?.name
        ? String(rec.name)
        : undefined;
    const callerName = data?.callerName
      ? String(data.callerName)
      : rec?.dialer
        ? String(rec.dialer)
        : undefined;

    let targetCallId = '';
    if (existingIdx >= 0) {
      const existing = store.calls[existingIdx];
      targetCallId = existing.id;
      store.calls[existingIdx] = {
        ...existing,
        event: event || existing.event,
        externalRef: externalRef ? String(externalRef) : existing.externalRef,
        phoneNumber: phoneNumber || existing.phoneNumber,
        leadName: leadName || existing.leadName,
        callerName: callerName || existing.callerName,
        status: mappedStatus,
        optedOut: event === 'contact.opted_out' ? true : existing.optedOut,
        durationSeconds: parsedDuration ?? existing.durationSeconds,
        recordingUrl: data?.recordingUrl || data?.recording || existing.recordingUrl,
        s3Bucket: s3Bucket || existing.s3Bucket,
        s3Key: s3RecordingKey || existing.s3Key,
        s3MetadataKey: s3MetadataKey || existing.s3MetadataKey,
        filename: filename || existing.filename,
        campaignId: data?.campaignId ? String(data.campaignId) : existing.campaignId,
        contactId: data?.contactId ? String(data.contactId) : existing.contactId,
        attemptId: data?.attemptId ? String(data.attemptId) : existing.attemptId,
        s3Verified: typeof data?.s3Verified === 'boolean' ? data.s3Verified : existing.s3Verified,
        transcriptionStatus:
          isRecordingReady && s3RecordingKey && !existing.transcript
            ? 'pending'
            : existing.transcriptionStatus,
        endedAt: data?.endedAt ? String(data.endedAt) : existing.endedAt || now,
        notes: data?.notes || existing.notes,
        raw: payload,
      };
    } else {
      targetCallId = randomUUID();
      store.calls.unshift({
        id: targetCallId,
        externalCallId: externalId || undefined,
        externalRef: externalRef ? String(externalRef) : undefined,
        event: event || (isRecordingReady ? 'call.recording_ready' : undefined),
        phoneNumber,
        leadId: externalRef ? String(externalRef) : undefined,
        leadName,
        callerId: data?.callerId ? String(data.callerId) : undefined,
        callerEmail: data?.callerEmail ? String(data.callerEmail) : undefined,
        callerName,
        status: mappedStatus,
        optedOut: event === 'contact.opted_out' ? true : undefined,
        durationSeconds: parsedDuration,
        recordingUrl: data?.recordingUrl || data?.recording || undefined,
        s3Bucket,
        s3Key: s3RecordingKey,
        s3MetadataKey,
        filename,
        campaignId: data?.campaignId ? String(data.campaignId) : undefined,
        contactId: data?.contactId ? String(data.contactId) : undefined,
        attemptId: data?.attemptId ? String(data.attemptId) : undefined,
        s3Verified: typeof data?.s3Verified === 'boolean' ? data.s3Verified : undefined,
        transcriptionStatus: isRecordingReady && s3RecordingKey ? 'pending' : undefined,
        mode: 'live',
        startedAt: String(data?.startedAt || now),
        endedAt: data?.endedAt ? String(data.endedAt) : now,
        raw: payload,
      });
    }

    this.writeStore(store);

    if (isRecordingReady && s3RecordingKey) {
      void this.processRecordingTranscription(targetCallId, s3RecordingKey, filename, {
        leadName,
        phoneNumber,
        callerName,
      });
    }

    return {
      received: true,
      event: event || (isRecordingReady ? 'call.recording_ready' : 'unknown'),
      callId: targetCallId,
      transcriptionQueued: Boolean(isRecordingReady && s3RecordingKey),
    };
  }

  private async processRecordingTranscription(
    callId: string,
    s3Key: string,
    filename?: string,
    context?: { leadName?: string; phoneNumber?: string; callerName?: string },
  ) {
    if (!this.s3Service || !this.openRouterService) {
      this.logger.warn('Skipping recording transcription: S3Service or OpenRouterService unavailable.');
      return;
    }

    const markStatus = (patch: Partial<DialerCallLog>) => {
      const store = this.readStore();
      const idx = store.calls.findIndex((c) => c.id === callId || (s3Key && c.s3Key === s3Key));
      if (idx >= 0) {
        store.calls[idx] = { ...store.calls[idx], ...patch };
      } else {
        store.calls.unshift({
          id: callId || randomUUID(),
          phoneNumber: context?.phoneNumber || '—',
          leadName: context?.leadName,
          callerName: context?.callerName,
          status: 'recorded',
          s3Key,
          filename: filename || path.basename(s3Key),
          mode: 'live',
          startedAt: new Date().toISOString(),
          ...patch,
        });
      }
      this.writeStore(store);
    };

    try {
      markStatus({ transcriptionStatus: 'processing', transcriptionError: undefined });
      const { buffer } = await this.s3Service.getFileBuffer(s3Key);
      const result = await this.openRouterService.transcribeAndSummarizeAudio(
        buffer,
        filename || path.basename(s3Key),
        context,
      );
      markStatus({
        transcript: result.transcript,
        summary: result.summary,
        sentiment: result.sentiment,
        actionItems: result.actionItems,
        transcriptionStatus: 'completed',
        transcriptionError: undefined,
        transcribedAt: new Date().toISOString(),
      });
      this.logger.log(`Transcribed & summarized recording ${s3Key} (call ${callId})`);
    } catch (err: any) {
      const msg = err?.message || 'Transcription failed';
      this.logger.warn(`Recording transcription failed for ${s3Key}: ${msg}`);
      markStatus({
        transcriptionStatus: 'failed',
        transcriptionError: msg,
      });
    }
  }

  async transcribeRecording(input: {
    callId?: string;
    s3Key?: string;
    filename?: string;
    phoneNumber?: string;
    leadName?: string;
    callerName?: string;
  }) {
    if (!input.s3Key) {
      throw new BadRequestException('s3Key is required to transcribe a recording.');
    }
    if (!this.s3Service || !this.openRouterService) {
      throw new BadRequestException('S3 or AI transcription service is not configured.');
    }
    const callId = input.callId || `s3-${input.s3Key}`;
    await this.processRecordingTranscription(callId, input.s3Key, input.filename, {
      leadName: input.leadName,
      phoneNumber: input.phoneNumber,
      callerName: input.callerName,
    });
    const store = this.readStore();
    const updated = store.calls.find((c) => c.id === callId || c.s3Key === input.s3Key);
    return {
      success: updated?.transcriptionStatus === 'completed',
      call: updated,
    };
  }
}
