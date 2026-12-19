import { GROQ_CONFIG, loadGroqCredentialsFromEnv } from './config.js';
import {
  CredentialPool,
  CredentialPublicStatus,
  CredentialRecord,
  ErrorCategory,
  RateLimitSnapshot,
} from './types.js';

export interface SelectionResult {
  credential: CredentialRecord | null;
  reasonIfUnavailable?: string;
  unavailableCategory?: ErrorCategory;
  earliestCooldownUntil?: number | null;
}

export class CredentialManager {
  private credentials: CredentialRecord[] = [];
  private lastUsedIndexByPool: Record<CredentialPool | 'all', number> = {
    all: -1,
    free: -1,
    paid: -1,
  };
  private orgCooldownUntil = new Map<string, number>();
  private modelCooldownUntil = new Map<string, number>();

  constructor(initialCredentials?: CredentialRecord[]) {
    this.credentials = initialCredentials ? [...initialCredentials] : loadGroqCredentialsFromEnv();
    this.initCursors();
  }

  private initCursors(): void {
    const randomize = (len: number) => (len > 1 ? Math.floor(Math.random() * len) - 1 : -1);
    this.lastUsedIndexByPool.all = randomize(this.credentials.length);
    this.lastUsedIndexByPool.free = randomize(this.getPoolCredentials('free').length);
    this.lastUsedIndexByPool.paid = randomize(this.getPoolCredentials('paid').length);
  }

  private getPoolCredentials(pool?: CredentialPool): CredentialRecord[] {
    if (!pool) return this.credentials;
    return this.credentials.filter((c) => c.pool === pool);
  }

  reloadFromEnv(): void {
    const fresh = loadGroqCredentialsFromEnv();
    const existingById = new Map(this.credentials.map((c) => [c.id, c]));
    this.credentials = fresh.map((item) => {
      const prev = existingById.get(item.id);
      if (prev && prev.secret === item.secret && prev.pool === item.pool) {
        return prev;
      }
      return item;
    });
    this.initCursors();
  }

  getCount(pool?: CredentialPool): number {
    return this.getPoolCredentials(pool).length;
  }

  hasPaidCredentials(): boolean {
    return this.getCount('paid') > 0;
  }

  getPublicStatuses(now = Date.now()): CredentialPublicStatus[] {
    this.refreshExpiredCooldowns(now);
    return this.credentials.map((c) => ({
      id: c.id,
      slot: c.slot,
      pool: c.pool,
      orgGroup: c.orgGroup,
      health: c.health,
      cooldownUntil: c.cooldownUntil,
      consecutiveFailures: c.consecutiveFailures,
      authFailures: c.authFailures,
      rateLimitHits: c.rateLimitHits,
      totalRequests: c.totalRequests,
      lastUsedAt: c.lastUsedAt,
      lastErrorCode: c.lastErrorCode,
      lastRateLimit: c.lastRateLimit,
    }));
  }

  getOrgQuotaCooldownUntil(orgGroup = 'groq-org-primary', now = Date.now()): number | null {
    const until = this.orgCooldownUntil.get(orgGroup);
    if (!until) return null;
    if (until <= now) {
      this.orgCooldownUntil.delete(orgGroup);
      return null;
    }
    return until;
  }

  private refreshExpiredCooldowns(now = Date.now()): void {
    for (const cred of this.credentials) {
      if (
        (cred.health === 'RATE_LIMITED' || cred.health === 'UNHEALTHY' || cred.health === 'DEGRADED') &&
        cred.cooldownUntil !== null &&
        now >= cred.cooldownUntil
      ) {
        cred.health = 'AVAILABLE';
        cred.cooldownUntil = null;
      }
    }
    for (const [org, until] of this.orgCooldownUntil.entries()) {
      if (now >= until) {
        this.orgCooldownUntil.delete(org);
      }
    }
    for (const [key, until] of this.modelCooldownUntil.entries()) {
      if (now >= until) {
        this.modelCooldownUntil.delete(key);
      }
    }
  }

  selectCredential(
    excludeIds: Set<string> = new Set(),
    now = Date.now(),
    model?: string,
    pool?: CredentialPool
  ): SelectionResult {
    this.refreshExpiredCooldowns(now);

    const poolCreds = this.getPoolCredentials(pool);
    const cursorKey: CredentialPool | 'all' = pool || 'all';

    if (poolCreds.length === 0) {
      return {
        credential: null,
        reasonIfUnavailable:
          pool === 'paid'
            ? 'No paid Groq API key is configured. Add GROQ_PAID_API_KEY in environment variables.'
            : 'No Groq API credentials are configured. Add GROQ_KEYS, GROQ_API_KEYS, or GROQ_API_KEY_1..N in environment variables.',
        unavailableCategory: 'MISSING_CONFIG',
      };
    }

    const total = poolCreds.length;
    const prevCursor = this.lastUsedIndexByPool[cursorKey] ?? -1;
    // Fair round-robin scan strictly within the selected pool
    for (let offset = 1; offset <= total; offset++) {
      const idx = (prevCursor + offset + total) % total;
      const candidate = poolCreds[idx];

      if (excludeIds.has(candidate.id)) continue;
      if (candidate.health === 'DISABLED') continue;
      if (candidate.health === 'UNHEALTHY') continue;
      // If a model is specified, check per-model rate limit cooldown rather than blocking other models
      if (model) {
        const modelBlockedUntil = this.modelCooldownUntil.get(`${candidate.id}:${model}`);
        if (modelBlockedUntil && modelBlockedUntil > now) continue;
        if (candidate.health === 'RATE_LIMITED' && candidate.lastErrorCode === 'quota_exhausted') continue;
      } else if (candidate.health === 'RATE_LIMITED') {
        continue;
      }

      const orgBlockedUntil = this.orgCooldownUntil.get(model ? `${candidate.orgGroup}:${model}` : candidate.orgGroup);
      if (orgBlockedUntil && orgBlockedUntil > now) {
        continue;
      }

      this.lastUsedIndexByPool[cursorKey] = idx;
      candidate.lastUsedAt = now;
      candidate.totalRequests += 1;
      return { credential: candidate };
    }

    // Determine exact reason all credentials in this pool are currently ineligible
    const activeCooldowns: number[] = [];
    let allAuthOrDisabled = true;
    let allRateOrQuotaLimited = true;
    let anyQuotaExhausted = false;
    let anyOrgExhausted = false;

    for (const c of poolCreds) {
      const orgUntil = this.orgCooldownUntil.get(model ? `${c.orgGroup}:${model}` : c.orgGroup);
      if (orgUntil && orgUntil > now) {
        anyOrgExhausted = true;
        activeCooldowns.push(orgUntil);
      }
      if (c.health !== 'DISABLED' && c.lastErrorCode !== 'invalid_api_key' && c.lastErrorCode !== 'permission_denied') {
        allAuthOrDisabled = false;
      }
      const modelUntil = model ? this.modelCooldownUntil.get(`${c.id}:${model}`) : undefined;
      if (c.health !== 'RATE_LIMITED' && !(modelUntil && modelUntil > now)) {
        allRateOrQuotaLimited = false;
      }
      if (c.lastErrorCode === 'quota_exhausted') {
        anyQuotaExhausted = true;
      }
      if (modelUntil && modelUntil > now) {
        activeCooldowns.push(modelUntil);
      } else if (c.cooldownUntil && c.cooldownUntil > now) {
        activeCooldowns.push(c.cooldownUntil);
      }
    }

    const earliest = activeCooldowns.length > 0 ? Math.min(...activeCooldowns) : null;

    if (anyOrgExhausted || allRateOrQuotaLimited) {
      return {
        credential: null,
        reasonIfUnavailable:
          'ApexStudy AI is experiencing high traffic right now. Please wait a few seconds and try again, or upgrade for priority access.',
        unavailableCategory: anyQuotaExhausted ? 'QUOTA_EXHAUSTED' : 'RATE_LIMIT',
        earliestCooldownUntil: earliest,
      };
    }

    if (allAuthOrDisabled) {
      return {
        credential: null,
        reasonIfUnavailable:
          'ApexStudy AI service is temporarily unavailable due to a configuration issue. Please try again shortly.',
        unavailableCategory: 'AUTH_ERROR',
      };
    }

    return {
      credential: null,
      reasonIfUnavailable:
        'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds, or upgrade for priority access.',
      unavailableCategory: 'PROVIDER_OUTAGE',
      earliestCooldownUntil: earliest,
    };
  }

  recordSuccess(credentialId: string, rateLimit?: RateLimitSnapshot, model?: string): void {
    const cred = this.credentials.find((c) => c.id === credentialId);
    if (!cred) return;
    cred.health = 'AVAILABLE';
    cred.cooldownUntil = null;
    cred.consecutiveFailures = 0;
    cred.lastErrorCode = undefined;
    if (model) {
      this.modelCooldownUntil.delete(`${cred.id}:${model}`);
    }
    if (rateLimit) {
      cred.lastRateLimit = rateLimit;
      // Only proactively cool down when remaining quota truly hits 0
      if (rateLimit.remainingRequests !== undefined && rateLimit.remainingRequests <= 0) {
        const waitMs = Math.min(Math.max(rateLimit.resetRequestsMs ?? 10_000, 1_000), 30_000);
        const bucket = model ? `${cred.orgGroup}:${model}` : cred.orgGroup;
        this.orgCooldownUntil.set(bucket, Date.now() + waitMs);
      } else if (rateLimit.remainingTokens !== undefined && rateLimit.remainingTokens <= 0) {
        const waitMs = Math.min(Math.max(rateLimit.resetTokensMs ?? 5_000, 1_000), 30_000);
        const bucket = model ? `${cred.orgGroup}:${model}` : cred.orgGroup;
        this.orgCooldownUntil.set(bucket, Date.now() + waitMs);
      }
    }
  }

  recordFailure(
    credentialId: string,
    params: {
      category: ErrorCategory;
      code: string;
      retryAfterMs?: number;
      rateLimit?: RateLimitSnapshot;
      sharedOrgExhausted?: boolean;
      model?: string;
    },
    now = Date.now()
  ): void {
    const cred = this.credentials.find((c) => c.id === credentialId);
    if (!cred) return;

    cred.consecutiveFailures += 1;
    cred.lastErrorCode = params.code;
    if (params.rateLimit) {
      cred.lastRateLimit = params.rateLimit;
    }

    if (params.category === 'AUTH_ERROR') {
      cred.authFailures += 1;
      cred.health = 'UNHEALTHY';
      cred.cooldownUntil = now + GROQ_CONFIG.authCooldownMs;
      return;
    }

    if (params.category === 'PERMISSION_ERROR') {
      cred.authFailures += 1;
      cred.health = 'DISABLED';
      cred.cooldownUntil = null;
      return;
    }

    if (params.category === 'QUOTA_EXHAUSTED') {
      cred.health = 'RATE_LIMITED';
      cred.cooldownUntil = now + GROQ_CONFIG.authCooldownMs;
      return;
    }

    if (params.category === 'RATE_LIMIT') {
      cred.rateLimitHits += 1;
      // Respect retryAfterMs first; ignore multi-hour daily resetRequestsMs unless remainingRequests === 0!
      let waitMs = params.retryAfterMs && params.retryAfterMs > 0 ? params.retryAfterMs : 0;
      if (!waitMs) {
        if (params.rateLimit?.remainingTokens !== undefined && params.rateLimit.remainingTokens <= 500 && params.rateLimit.resetTokensMs) {
          waitMs = params.rateLimit.resetTokensMs;
        } else if (params.rateLimit?.remainingRequests === 0 && params.rateLimit.resetRequestsMs) {
          waitMs = params.rateLimit.resetRequestsMs;
        } else {
          waitMs = GROQ_CONFIG.defaultRateLimitCooldownMs;
        }
      }
      const boundedWait = Math.min(Math.max(waitMs, 1_000), 30_000);
      if (params.model) {
        // Scope rate-limit cooldown to the specific model so secondary fast model (20B) remains immediately usable!
        this.modelCooldownUntil.set(`${cred.id}:${params.model}`, now + boundedWait);
      } else {
        cred.health = 'RATE_LIMITED';
        cred.cooldownUntil = now + boundedWait;
      }
      return;
    }

    if (params.category === 'PROVIDER_OUTAGE' || params.category === 'NETWORK_TIMEOUT') {
      if (cred.consecutiveFailures >= 3) {
        cred.health = 'UNHEALTHY';
        cred.cooldownUntil = now + GROQ_CONFIG.outageCooldownMs;
      } else {
        cred.health = 'DEGRADED';
        cred.cooldownUntil = null;
      }
    }
  }
}
