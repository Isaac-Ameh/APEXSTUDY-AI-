import { GROQ_CONFIG, loadGroqCredentialsFromEnv } from './config.js';
import {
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
  private lastUsedIndex = -1;
  private orgCooldownUntil = new Map<string, number>();

  constructor(initialCredentials?: CredentialRecord[]) {
    this.credentials = initialCredentials ? [...initialCredentials] : loadGroqCredentialsFromEnv();
    // Randomize initial cursor so cold-started Vercel serverless containers distribute
    // load evenly across all configured keys instead of hotspotting key #1.
    this.lastUsedIndex =
      this.credentials.length > 1 ? Math.floor(Math.random() * this.credentials.length) - 1 : -1;
  }

  reloadFromEnv(): void {
    const fresh = loadGroqCredentialsFromEnv();
    const existingById = new Map(this.credentials.map((c) => [c.id, c]));
    this.credentials = fresh.map((item) => {
      const prev = existingById.get(item.id);
      if (prev && prev.secret === item.secret) {
        return prev;
      }
      return item;
    });
    this.lastUsedIndex =
      this.credentials.length > 1 ? Math.floor(Math.random() * this.credentials.length) - 1 : -1;
  }

  getCount(): number {
    return this.credentials.length;
  }

  getPublicStatuses(now = Date.now()): CredentialPublicStatus[] {
    this.refreshExpiredCooldowns(now);
    return this.credentials.map((c) => ({
      id: c.id,
      slot: c.slot,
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
  }

  selectCredential(excludeIds: Set<string> = new Set(), now = Date.now()): SelectionResult {
    this.refreshExpiredCooldowns(now);

    if (this.credentials.length === 0) {
      return {
        credential: null,
        reasonIfUnavailable:
          'No Groq API credentials are configured. Add GROQ_API_KEYS or GROQ_API_KEY_1..N in environment variables.',
        unavailableCategory: 'MISSING_CONFIG',
      };
    }

    const total = this.credentials.length;
    // Fair round-robin scan starting after lastUsedIndex
    for (let offset = 1; offset <= total; offset++) {
      const idx = (this.lastUsedIndex + offset + total) % total;
      const candidate = this.credentials[idx];

      if (excludeIds.has(candidate.id)) continue;
      if (candidate.health === 'DISABLED') continue;
      if (candidate.health === 'UNHEALTHY' || candidate.health === 'RATE_LIMITED') continue;

      const orgBlockedUntil = this.orgCooldownUntil.get(candidate.orgGroup);
      if (orgBlockedUntil && orgBlockedUntil > now) {
        continue;
      }

      this.lastUsedIndex = idx;
      candidate.lastUsedAt = now;
      candidate.totalRequests += 1;
      return { credential: candidate };
    }

    // Determine exact reason all credentials are currently ineligible
    const activeCooldowns: number[] = [];
    let allAuthOrDisabled = true;
    let allRateOrQuotaLimited = true;
    let anyQuotaExhausted = false;
    let anyOrgExhausted = false;

    for (const c of this.credentials) {
      const orgUntil = this.orgCooldownUntil.get(c.orgGroup);
      if (orgUntil && orgUntil > now) {
        anyOrgExhausted = true;
        activeCooldowns.push(orgUntil);
      }
      if (c.health !== 'DISABLED' && c.lastErrorCode !== 'invalid_api_key' && c.lastErrorCode !== 'permission_denied') {
        allAuthOrDisabled = false;
      }
      if (c.health !== 'RATE_LIMITED') {
        allRateOrQuotaLimited = false;
      }
      if (c.lastErrorCode === 'quota_exhausted') {
        anyQuotaExhausted = true;
      }
      if (c.cooldownUntil && c.cooldownUntil > now) {
        activeCooldowns.push(c.cooldownUntil);
      }
    }

    const earliest = activeCooldowns.length > 0 ? Math.min(...activeCooldowns) : null;

    if (anyOrgExhausted || allRateOrQuotaLimited) {
      return {
        credential: null,
        reasonIfUnavailable: anyQuotaExhausted
          ? 'Groq account quota is temporarily exhausted.'
          : 'Shared Groq organization rate limit is temporarily exhausted.',
        unavailableCategory: anyQuotaExhausted ? 'QUOTA_EXHAUSTED' : 'RATE_LIMIT',
        earliestCooldownUntil: earliest,
      };
    }

    if (allAuthOrDisabled) {
      return {
        credential: null,
        reasonIfUnavailable:
          'All configured Groq API credentials failed authentication or access checks. Please verify your GROQ_API_KEYS / GROQ_API_KEY_* secrets.',
        unavailableCategory: 'AUTH_ERROR',
      };
    }

    return {
      credential: null,
      reasonIfUnavailable: 'All Groq credentials are temporarily in cooldown after recent failures.',
      unavailableCategory: 'PROVIDER_OUTAGE',
      earliestCooldownUntil: earliest,
    };
  }

  recordSuccess(credentialId: string, rateLimit?: RateLimitSnapshot): void {
    const cred = this.credentials.find((c) => c.id === credentialId);
    if (!cred) return;
    cred.health = 'AVAILABLE';
    cred.cooldownUntil = null;
    cred.consecutiveFailures = 0;
    cred.lastErrorCode = undefined;
    if (rateLimit) {
      cred.lastRateLimit = rateLimit;
      // Proactively detect near-exhausted org bucket if remaining requests or tokens hit 0
      if (
        (rateLimit.remainingRequests !== undefined && rateLimit.remainingRequests <= 0) ||
        (rateLimit.remainingTokens !== undefined && rateLimit.remainingTokens <= 0)
      ) {
        const waitMs = Math.max(
          rateLimit.resetRequestsMs ?? 0,
          rateLimit.resetTokensMs ?? 0,
          1_000
        );
        this.orgCooldownUntil.set(cred.orgGroup, Date.now() + Math.min(waitMs, 60_000));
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
      const headerWaitMs = Math.max(
        params.retryAfterMs ?? 0,
        params.rateLimit?.resetRequestsMs ?? 0,
        params.rateLimit?.resetTokensMs ?? 0
      );
      const waitMs = headerWaitMs > 0 ? headerWaitMs : GROQ_CONFIG.defaultRateLimitCooldownMs;
      const boundedWait = Math.min(Math.max(waitMs, 250), 120_000);
      cred.health = 'RATE_LIMITED';
      cred.cooldownUntil = now + boundedWait;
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
