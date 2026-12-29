import { CEREBRAS_CONFIG, GEMINI_CONFIG, GROQ_CONFIG, XAI_CONFIG } from './config.js';
import { USD_TO_NGN_RATE } from '../subscriptionEngine.js';
import { UsageAuditRecord } from './types.js';

interface ModelPricePerMillion {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING: Record<string, ModelPricePerMillion> = {
  [GROQ_CONFIG.primaryModel]: { inputUsd: 0.15, outputUsd: 0.6 },
  'openai/gpt-oss-120b': { inputUsd: 0.15, outputUsd: 0.6 },
  [GROQ_CONFIG.secondaryModel]: { inputUsd: 0.075, outputUsd: 0.3 },
  'openai/gpt-oss-20b': { inputUsd: 0.075, outputUsd: 0.3 },
  [GROQ_CONFIG.visionModel]: { inputUsd: 0.11, outputUsd: 0.34 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { inputUsd: 0.11, outputUsd: 0.34 },
  'meta-llama/llama-4-maverick-17b-128e-instruct': { inputUsd: 0.2, outputUsd: 0.6 },
  // Cerebras Developer pricing (per 1M tokens)
  [CEREBRAS_CONFIG.primaryModel]: { inputUsd: 0.35, outputUsd: 0.75 },
  'gpt-oss-120b': { inputUsd: 0.35, outputUsd: 0.75 },
  [CEREBRAS_CONFIG.overflowModel]: { inputUsd: 0.99, outputUsd: 1.49 },
  'qwen-3.8-27b': { inputUsd: 0.99, outputUsd: 1.49 },
  'inkling-2-small': { inputUsd: 0.19, outputUsd: 1.5 },
  [GEMINI_CONFIG.primaryModel]: { inputUsd: 0.3, outputUsd: 2.5 },
  [GEMINI_CONFIG.fallbackModel]: { inputUsd: 0.1, outputUsd: 0.4 },
  [GEMINI_CONFIG.transcribeModel]: { inputUsd: 0.15, outputUsd: 0.5 },
  [XAI_CONFIG.model]: { inputUsd: 3.0, outputUsd: 15.0 },
  'grok-4.7': { inputUsd: 3.0, outputUsd: 15.0 },
};

const AUDIO_FLAT_ESTIMATE_USD = 0.0008; // ~15-25s whisper-large-v3-turbo transcription estimate

export function calculateEstimatedCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  if (model.includes('whisper')) {
    return AUDIO_FLAT_ESTIMATE_USD;
  }
  const rates = MODEL_PRICING[model];
  if (!rates) {
    // Conservative fallback estimate if an unrecognized model alias is configured
    const inCost = (Math.max(0, inputTokens) / 1_000_000) * 0.25;
    const outCost = (Math.max(0, outputTokens) / 1_000_000) * 0.6;
    return Number((inCost + outCost).toFixed(8));
  }
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * rates.inputUsd;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * rates.outputUsd;
  return Number((inputCost + outputCost).toFixed(8));
}

export function calculateEstimatedCostNgn(costUsd: number): number {
  return Number((Math.max(0, costUsd) * USD_TO_NGN_RATE).toFixed(4));
}

type UsageRecordListener = (record: UsageAuditRecord) => void | Promise<void>;

export interface UsageBucketSummary {
  requests: number;
  tokens: number;
  estimatedCostUsd: number;
  estimatedCostNgn: number;
}

export class UsageTracker {
  private records: UsageAuditRecord[] = [];
  private readonly maxRecords = 500;
  private listeners: UsageRecordListener[] = [];

  subscribe(listener: UsageRecordListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  record(entry: Omit<UsageAuditRecord, 'estimatedCostUsd' | 'estimatedCostNgn' | 'timestamp'>): UsageAuditRecord {
    const estimatedCostUsd = calculateEstimatedCostUsd(entry.model, entry.inputTokens, entry.outputTokens);
    const estimatedCostNgn = calculateEstimatedCostNgn(estimatedCostUsd);
    const fullRecord: UsageAuditRecord = {
      ...entry,
      estimatedCostUsd,
      estimatedCostNgn,
      timestamp: new Date().toISOString(),
    };

    this.records.push(fullRecord);
    if (this.records.length > this.maxRecords) {
      this.records.shift();
    }

    // Structured server audit log (contains credentialId only, never API secrets)
    console.info('[AI Usage]', JSON.stringify(fullRecord));

    for (const listener of this.listeners) {
      try {
        void Promise.resolve(listener(fullRecord)).catch((err) => {
          console.warn('[AI Usage Ledger] Listener error:', err instanceof Error ? err.message : String(err));
        });
      } catch (err) {
        console.warn('[AI Usage Ledger] Sync listener error:', err instanceof Error ? err.message : String(err));
      }
    }

    return fullRecord;
  }

  getRecentRecords(limit = 50): UsageAuditRecord[] {
    return this.records.slice(-Math.max(1, limit)).reverse();
  }

  getSummary(): {
    totalRequests: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEstimatedCostUsd: number;
    totalEstimatedCostNgn: number;
    byPlan: Record<'free' | 'pro' | 'plus', UsageBucketSummary>;
    byProvider: Record<string, UsageBucketSummary>;
  } {
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalEstimatedCostUsd = 0;

    const byPlan: Record<'free' | 'pro' | 'plus', UsageBucketSummary> = {
      free: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
      pro: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
      plus: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
    };
    const byProvider: Record<string, UsageBucketSummary> = {};

    for (const r of this.records) {
      totalInputTokens += r.inputTokens;
      totalOutputTokens += r.outputTokens;
      totalEstimatedCostUsd += r.estimatedCostUsd;

      const planKey: 'free' | 'pro' | 'plus' =
        r.studentPlan === 'pro' || r.studentPlan === 'plus' ? r.studentPlan : 'free';
      const tokens = r.totalTokens || r.inputTokens + r.outputTokens;
      byPlan[planKey].requests += 1;
      byPlan[planKey].tokens += tokens;
      byPlan[planKey].estimatedCostUsd += r.estimatedCostUsd;

      const providerKey = r.provider || 'unknown';
      if (!byProvider[providerKey]) {
        byProvider[providerKey] = { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 };
      }
      byProvider[providerKey].requests += 1;
      byProvider[providerKey].tokens += tokens;
      byProvider[providerKey].estimatedCostUsd += r.estimatedCostUsd;
    }

    for (const bucket of Object.values(byPlan)) {
      bucket.estimatedCostUsd = Number(bucket.estimatedCostUsd.toFixed(6));
      bucket.estimatedCostNgn = calculateEstimatedCostNgn(bucket.estimatedCostUsd);
    }
    for (const bucket of Object.values(byProvider)) {
      bucket.estimatedCostUsd = Number(bucket.estimatedCostUsd.toFixed(6));
      bucket.estimatedCostNgn = calculateEstimatedCostNgn(bucket.estimatedCostUsd);
    }

    return {
      totalRequests: this.records.length,
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
      totalEstimatedCostNgn: calculateEstimatedCostNgn(totalEstimatedCostUsd),
      byPlan,
      byProvider,
    };
  }
}
