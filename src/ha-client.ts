import type { HomeAssistantState } from './types.js';

export class HomeAssistantClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token;
  }

  private buildHeaders() {
    return {
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json'
    };
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: init?.signal ?? controller.signal,
        headers: {
          ...this.buildHeaders(),
          ...(init?.headers ?? {})
        }
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Home Assistant API error ${response.status}: ${text}`);
      }

      if (response.status === 204) {
        return undefined as T;
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Home Assistant API request timed out: ${this.baseUrl}${path}`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async getStates(): Promise<HomeAssistantState[]> {
    return this.request<HomeAssistantState[]>('/api/states');
  }

  async getState(entityId: string): Promise<HomeAssistantState> {
    return this.request<HomeAssistantState>(`/api/states/${encodeURIComponent(entityId)}`);
  }

  async callService(domain: string, service: string, data: Record<string, unknown>): Promise<unknown> {
    return this.request<unknown>(`/api/services/${domain}/${service}`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }
}
