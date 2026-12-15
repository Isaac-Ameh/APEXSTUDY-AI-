import { GROQ_CONFIG, validateAiEnvironmentAtStartup } from './config';
import { AIOrchestrator } from './orchestrator';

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

export { validateAiEnvironmentAtStartup, GEMINI_CONFIG, isGeminiConfigured } from './config';
export { CredentialManager } from './credentialManager';
export { ProviderHealthManager } from './healthManager';
export { GroqProvider, parseDurationToMs, parseGroqRateLimitHeaders, computeJitterBackoffMs } from './groqProvider';
export { GeminiProvider } from './geminiProvider';
export { GrokProvider } from './grokProvider';
export { selectGroqModel, mapEndpointToComplexity, getExplicitDowngradeModel } from './modelRouter';
export { UsageTracker, calculateEstimatedCostUsd } from './usageTracker';
export type * from './types';
