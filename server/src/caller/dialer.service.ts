import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface DialerCallLog {
  id: string;
  externalCallId?: string;
  phoneNumber: string;
  leadId?: string;
  leadName?: string;
  callerId?: string;
  callerEmail?: string;
  callerName?: string;
  status: string;
  durationSeconds?: number;
  recordingUrl?: string;
  notes?: string;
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
  callerId?: string;
  callerEmail?: string;
  callerName?: string;
  callerPhone?: string;
}

@Injectable()
export class DialerService {
  private readonly logger = new Logger(DialerService.name);

  constructor(private readonly config: ConfigService) {}

  private get baseUrl(): string {
    return (this.config.get<string>('DIALER_API_BASE_URL') || '').trim().replace(/\/+$/, '');
  }

  private get apiKey(): string {
    return (this.config.get<string>('DIALER_API_KEY') || '').trim();
  }

  private get apiKeyHeader(): string {
    return (this.config.get<string>('DIALER_API_KEY_HEADER') || 'Authorization').trim();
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
      headers[headerName] =
        headerName.toLowerCase() === 'authorization' && !this.apiKey.toLowerCase().startsWith('bearer ')
          ? `Bearer ${this.apiKey}`
          : this.apiKey;
    }
    return headers;
  }

  private normalizePhone(raw: string): string {
    return String(raw || '').replace(/[^\d+]/g, '').trim();
  }

  getConfigStatus() {
    return {
      configured: Boolean(this.baseUrl),
      mockMode: this.isMockMode,
      baseUrl: this.baseUrl ? this.baseUrl.replace(/^(https?:\/\/[^/]+).*$/, '$1') : null,
      callPath: this.callPath,
      logsPath: this.logsPath,
      webhookConfigured: Boolean(this.webhookSecret),
    };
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
        phoneNumber,
        leadId: input.leadId,
        leadName: input.leadName,
        callerId: input.callerId,
        callerEmail: input.callerEmail,
        callerName: input.callerName,
        status: 'queued_mock',
        mode: 'mock',
        startedAt: now,
        notes: 'Simulated dialer trigger (DIALER_API_BASE_URL not configured yet)',
      };
      const store = this.readStore();
      store.calls.unshift(mockEntry);
      this.writeStore(store);

      return {
        success: true,
        mode: 'mock' as const,
        call: mockEntry,
        message: `Mock dialer triggered for ${phoneNumber}. Add DIALER_API_BASE_URL & DIALER_API_KEY in server/.env to connect your live APK backend.`,
      };
    }

    const targetUrl = `${this.baseUrl}${this.callPath}`;
    const payload = {
      phoneNumber,
      phone: phoneNumber,
      to: phoneNumber,
      leadId: input.leadId,
      leadName: input.leadName,
      callerId: input.callerId,
      callerEmail: input.callerEmail,
      callerName: input.callerName,
      callerPhone: input.callerPhone,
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
      if (filters?.leadId && c.leadId !== filters.leadId) return false;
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

  handleWebhook(payload: Record<string, any>, providedSecret?: string) {
    if (this.webhookSecret && providedSecret !== this.webhookSecret) {
      throw new UnauthorizedException('Invalid dialer webhook secret');
    }

    const externalId = String(payload?.callId || payload?.id || '');
    const phoneNumber = this.normalizePhone(
      String(payload?.phoneNumber || payload?.phone || payload?.to || ''),
    );
    const now = new Date().toISOString();

    const store = this.readStore();
    const existingIdx = externalId
      ? store.calls.findIndex((c) => c.externalCallId === externalId || c.id === externalId)
      : -1;

    if (existingIdx >= 0) {
      const existing = store.calls[existingIdx];
      store.calls[existingIdx] = {
        ...existing,
        status: String(payload?.status || existing.status),
        durationSeconds:
          typeof payload?.durationSeconds === 'number'
            ? payload.durationSeconds
            : typeof payload?.duration === 'number'
              ? payload.duration
              : existing.durationSeconds,
        recordingUrl: payload?.recordingUrl || payload?.recording || existing.recordingUrl,
        endedAt: payload?.endedAt ? String(payload.endedAt) : existing.endedAt || now,
        notes: payload?.notes || existing.notes,
        raw: payload,
      };
    } else {
      store.calls.unshift({
        id: randomUUID(),
        externalCallId: externalId || undefined,
        phoneNumber,
        leadId: payload?.leadId ? String(payload.leadId) : undefined,
        leadName: payload?.leadName ? String(payload.leadName) : undefined,
        callerId: payload?.callerId ? String(payload.callerId) : undefined,
        callerEmail: payload?.callerEmail ? String(payload.callerEmail) : undefined,
        callerName: payload?.callerName ? String(payload.callerName) : undefined,
        status: String(payload?.status || 'updated'),
        durationSeconds:
          typeof payload?.durationSeconds === 'number'
            ? payload.durationSeconds
            : typeof payload?.duration === 'number'
              ? payload.duration
              : undefined,
        recordingUrl: payload?.recordingUrl || payload?.recording || undefined,
        mode: 'live',
        startedAt: String(payload?.startedAt || now),
        endedAt: payload?.endedAt ? String(payload.endedAt) : undefined,
        raw: payload,
      });
    }

    this.writeStore(store);
    return { received: true };
  }
}
