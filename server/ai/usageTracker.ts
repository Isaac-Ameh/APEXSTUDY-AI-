import { GROQ_CONFIG, XAI_CONFIG } from './config';
import { UsageAuditRecord } from './types';

interface ModelPricePerMillion {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING: Record<string, ModelPricePerMillion> = {
  [GROQ_CONFIG.primaryModel]: { inputUsd: 0.33, outputUsd: 0.71 },
  'openai/gpt-oss-120b': { inputUsd: 0.33, outputUsd: 0.71 },
  [GROQ_CONFIG.secondaryModel]: { inputUsd: 0.17, outputUsd: 0.36 },
  'openai/gpt-oss-20b': { inputUsd: 0.17, outputUsd: 0.36 },
  [GROQ_CONFIG.visionModel]: { inputUsd: 0.11, outputUsd: 0.34 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { inputUsd: 0.11, outputUsd: 0.34 },
  [XAI_CONFIG.model]: { inputUsd: 3.0, outputUsd: 15.0 },
  'grok-4.7': { inputUsd: 3.0, outputUsd: 15.0 },
};

export function calculateEstimatedCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const rates = MODEL_PRICING[model];
  if (!rates) return 0;
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * rates.inputUsd;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * rates.outputUsd;
  return Number((inputCost + outputCost).toFixed(8));
}

export class UsageTracker {
  private records: UsageAuditRecord[] = [];
  private readonly maxRecords = 500;

  record(entry: Omit<UsageAuditRecord, 'estimatedCostUsd' | 'timestamp'>): UsageAuditRecord {
    const estimatedCostUsd = calculateEstimatedCostUsd(entry.model, entry.inputTokens, entry.outputTokens);
    const fullRecord: UsageAuditRecord = {
      ...entry,
      estimatedCostUsd,
      timestamp: new Date().toISOString(),
    };

    this.records.push(fullRecord);
    if (this.records.length > this.maxRecords) {
      this.records.shift();
    }

    // Structured server audit log (contains credentialId only, never API secrets)
    console.info('[AI Usage]', JSON.stringify(fullRecord));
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
  } {
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalEstimatedCostUsd = 0;
    for (const r of this.records) {
      totalInputTokens += r.inputTokens;
      totalOutputTokens += r.outputTokens;
      totalEstimatedCostUsd += r.estimatedCostUsd;
    }
    return {
      totalRequests: this.records.length,
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
    };
  }
}
