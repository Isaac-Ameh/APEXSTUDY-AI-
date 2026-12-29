import { GROQ_CONFIG, validateAiEnvironmentAtStartup } from './config.js';
import { AIOrchestrator } from './orchestrator.js';

const orchestrator = new AIOrchestrator();

export function getAiOrchestrator(): AIOrchestrator {
  return orchestrator;
}

export function getAiProvider(): AIOrchestrator {
  return orchestrator;
}

export function getConfiguredModel(): string {
  return GROQ_CONFIG.primaryModel;
}

export function getConfiguredModels(): { primary: string; secondary: string } {
  return {
    primary: GROQ_CONFIG.primaryModel,
    secondary: GROQ_CONFIG.secondaryModel,
  };
}

export {
  validateAiEnvironmentAtStartup,
  CEREBRAS_CONFIG,
  isCerebrasConfigured,
  GEMINI_CONFIG,
  isGeminiConfigured,
} from './config.js';
export { CredentialManager } from './credentialManager.js';
export { ProviderHealthManager } from './healthManager.js';
export { GroqProvider, parseDurationToMs, parseGroqRateLimitHeaders, computeJitterBackoffMs } from './groqProvider.js';
export { CerebrasProvider } from './cerebrasProvider.js';
export { GeminiProvider } from './geminiProvider.js';
export { GrokProvider } from './grokProvider.js';
export { selectGroqModel, mapEndpointToComplexity, getExplicitDowngradeModel } from './modelRouter.js';
export { UsageTracker, calculateEstimatedCostUsd } from './usageTracker.js';
export type * from './types.js';
