import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export interface PythonAgentChatRequest {
  userId: string;
  sessionId?: string;
  message: string;
  profile?: Record<string, any>;
}

export interface PythonAgentChatResponse {
  reply: string;
  toolsUsed: string[];
  sources: string[];
  memoryLength: number;
}

@Injectable()
export class PythonAgentService {
  private readonly baseUrl = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
  private readonly internalKey = process.env.AI_SERVICE_INTERNAL_KEY || 'dev-internal-secret';

  async checkHealth(): Promise<any> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        throw new Error(`Status ${res.status}`);
      }
      return await res.json();
    } catch (err: any) {
      throw new ServiceUnavailableException(
        `Python AI service unreachable at ${this.baseUrl}: ${err?.message || err}`,
      );
    }
  }

  async chat(payload: PythonAgentChatRequest): Promise<PythonAgentChatResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/agent/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Key': this.internalKey,
        },
        body: JSON.stringify({
          userId: payload.userId,
          sessionId: payload.sessionId || 'default',
          message: payload.message,
          profile: payload.profile,
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Python AI service error (${res.status}): ${text}`);
      }

      return (await res.json()) as PythonAgentChatResponse;
    } catch (err: any) {
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ServiceUnavailableException(
        `Failed to reach Python AI agent: ${err?.message || err}`,
      );
    }
  }
}
