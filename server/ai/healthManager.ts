import { GROQ_CONFIG } from './config.js';
import { CredentialManager } from './credentialManager.js';
import { ErrorCategory, HealthState, ProviderHealthSnapshot } from './types.js';

interface MutableProviderStats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  authFailures: number;
  rateLimitResponses: number;
  outageFailures: number;
  totalLatencyMs: number;
  consecutiveOutages: number;
  circuitOpenUntil: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
}

export class ProviderHealthManager {
  private stats = new Map<string, MutableProviderStats>();

  private getOrCreate(provider: string): MutableProviderStats {
    let entry = this.stats.get(provider);
    if (!entry) {
      entry = {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        authFailures: 0,
        rateLimitResponses: 0,
        outageFailures: 0,
        totalLatencyMs: 0,
        consecutiveOutages: 0,
        circuitOpenUntil: null,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCostUsd: 0,
      };
      this.stats.set(provider, entry);
    }
    return entry;
  }

  isCircuitOpen(provider: string, now = Date.now()): boolean {
    const s = this.getOrCreate(provider);
    if (s.circuitOpenUntil === null) return false;
    if (now >= s.circuitOpenUntil) {
      // Half-open: cooldown expired, allow recheck
      s.circuitOpenUntil = null;
      s.consecutiveOutages = 0;
      return false;
    }
    return true;
  }

  recordSuccess(
    provider: string,
    params: { latencyMs: number; inputTokens?: number; outputTokens?: number; costUsd?: number }
  ): void {
    const s = this.getOrCreate(provider);
    s.totalRequests += 1;
    s.successfulRequests += 1;
    s.consecutiveOutages = 0;
    s.circuitOpenUntil = null;
    s.totalLatencyMs += Math.max(0, params.latencyMs);
    s.totalInputTokens += params.inputTokens ?? 0;
    s.totalOutputTokens += params.outputTokens ?? 0;
    s.totalCostUsd += params.costUsd ?? 0;
  }

  recordFailure(provider: string, params: { category: ErrorCategory; latencyMs: number }, now = Date.now()): void {
    const s = this.getOrCreate(provider);
    s.totalRequests += 1;
    s.failedRequests += 1;
    s.totalLatencyMs += Math.max(0, params.latencyMs);

    if (params.category === 'AUTH_ERROR' || params.category === 'PERMISSION_ERROR') {
      s.authFailures += 1;
    } else if (params.category === 'RATE_LIMIT' || params.category === 'QUOTA_EXHAUSTED') {
      s.rateLimitResponses += 1;
    } else if (params.category === 'PROVIDER_OUTAGE' || params.category === 'NETWORK_TIMEOUT') {
      s.outageFailures += 1;
      s.consecutiveOutages += 1;
      if (s.consecutiveOutages >= 4) {
        s.circuitOpenUntil = now + GROQ_CONFIG.outageCooldownMs;
      }
    }
  }

  getSnapshot(provider: string, credentialManager?: CredentialManager, now = Date.now()): ProviderHealthSnapshot {
    const s = this.getOrCreate(provider);
    const creds = credentialManager ? credentialManager.getPublicStatuses(now) : [];
    const orgCooldown = credentialManager ? credentialManager.getOrgQuotaCooldownUntil('groq-org-primary', now) : null;

    let health: HealthState = 'AVAILABLE';
    if (credentialManager && creds.length === 0) {
      health = 'DISABLED';
    } else if (this.isCircuitOpen(provider, now)) {
      health = 'UNHEALTHY';
    } else if (orgCooldown && orgCooldown > now) {
      health = 'RATE_LIMITED';
    } else if (creds.length > 0 && creds.every((c) => c.health === 'UNHEALTHY' || c.health === 'DISABLED')) {
      health = 'UNHEALTHY';
    } else if (creds.length > 0 && creds.every((c) => c.health === 'RATE_LIMITED')) {
      health = 'RATE_LIMITED';
    } else if (s.consecutiveOutages > 0 || creds.some((c) => c.health !== 'AVAILABLE')) {
      health = 'DEGRADED';
    }

    return {
      provider,
      health,
      totalRequests: s.totalRequests,
      successfulRequests: s.successfulRequests,
      failedRequests: s.failedRequests,
      authFailures: s.authFailures,
      rateLimitResponses: s.rateLimitResponses,
      outageFailures: s.outageFailures,
      averageLatencyMs: s.totalRequests > 0 ? Math.round(s.totalLatencyMs / s.totalRequests) : 0,
      totalInputTokens: s.totalInputTokens,
      totalOutputTokens: s.totalOutputTokens,
      totalCostUsd: Number(s.totalCostUsd.toFixed(6)),
      circuitOpenUntil: s.circuitOpenUntil,
      orgQuotaCooldownUntil: orgCooldown,
      credentials: creds,
    };
  }
}
