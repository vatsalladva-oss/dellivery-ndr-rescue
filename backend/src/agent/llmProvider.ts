import { z } from 'zod';
import type { Availability } from './availability';
import { geminiBase, gemini35, guardedGemini, isFreeModel } from './freeGemini';
import { decisionFormat, validateResponse, type ValidationSample } from './structuredDecision';
import { observeGemini, type TransportSample } from './geminiTransport';
import { llmAgentDecisionSchema, type LlmAgentDecision } from './types';

export interface LlmGenerateInput {
  current?: () => boolean;
  systemPrompt: string;
  userMessage: string; // MUST already be PII-redacted
}

export interface LlmUsage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  costInr: number;
  latencyMs: number;
}

export interface LlmGenerateOutput {
  decision: LlmAgentDecision;
  usage: LlmUsage;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateDecision(input: LlmGenerateInput): Promise<LlmGenerateOutput>;
}

const openAiChatResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export interface OpenAiCompatibleProviderOptions {
  availability?: Availability;
  structured?: boolean;
  validation?: (sample:ValidationSample)=>void;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  inputCostPer1MUsd?: number;
  outputCostPer1MUsd?: number;
  usdToInrRate?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class OpenAiCompatibleLlmProvider implements LlmProvider {
  public readonly name = 'openai-compatible';
  public readonly model: string;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly inputCostPer1MUsd: number;
  private readonly outputCostPer1MUsd: number;
  private readonly usdToInrRate: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: OpenAiCompatibleProviderOptions) {
    if (!options.apiKey.trim()) {
      throw new Error('LLM API key is required for OpenAiCompatibleLlmProvider');
    }
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxRetries = options.structured || options.availability ? 0 : options.maxRetries ?? 2;
    this.inputCostPer1MUsd = options.inputCostPer1MUsd ?? 0.15;
    this.outputCostPer1MUsd = options.outputCostPer1MUsd ?? 0.6;
    this.usdToInrRate = options.usdToInrRate ?? 85;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  public async generateDecision(input: LlmGenerateInput): Promise<LlmGenerateOutput> {
    const start = Date.now();
    const url = `${this.baseUrl}/chat/completions`;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      let retryable = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const dispatch = () => this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: this.model,
            temperature: 0.1,
            response_format: this.options.structured ? decisionFormat : { type: 'json_object' },
            messages: [
              { role: 'system', content: input.systemPrompt + (this.options.structured ?
                '\nClassify only. Return extracted as {} with no entity values. Never authorize actions. Use a brief non-sensitive reply without links.' : '') },
              { role: 'user', content: input.userMessage },
            ],
          }),
          signal: controller.signal,
        });

        const response = this.options.availability
          ? await this.options.availability.send(dispatch,controller.signal,start+this.timeoutMs,input.current??(()=>true))
          : await dispatch();
        const rawText = await response.text();
        if (controller.signal.aborted || Date.now()-start>=this.timeoutMs) throw Error('Deadline exceeded');
        if (!response.ok) {
          retryable = response.status === 429 || response.status >= 500;
          const err = new Error(`LLM provider returned HTTP ${response.status}`);
          lastError = err;
          if (!retryable || attempt >= this.maxRetries) {
            throw err;
          }
          await this.sleep(300 * Math.pow(2, attempt));
          continue;
        }

        const envelope = this.options.structured ? validateResponse(rawText,this.options.validation)
          : openAiChatResponseSchema.parse(JSON.parse(rawText));
        const decision = 'decision' in envelope ? envelope.decision
          : llmAgentDecisionSchema.parse(JSON.parse(envelope.choices[0]!.message.content));

        const inputTokens = envelope.usage?.prompt_tokens ?? 0;
        const outputTokens = envelope.usage?.completion_tokens ?? 0;
        const costUsd =
          (inputTokens / 1_000_000) * this.inputCostPer1MUsd +
          (outputTokens / 1_000_000) * this.outputCostPer1MUsd;
        const costInr = costUsd * this.usdToInrRate;

        return {
          decision,
          usage: {
            provider: this.name,
            model: this.model,
            inputTokens,
            outputTokens,
            costUsd,
            costInr,
            latencyMs: Date.now() - start,
          },
        };
      } catch (err) {
        const normalized = err === lastError && lastError ? lastError : new Error('LLM request failed or invalid structured output');
        lastError = normalized;
        if (!retryable || attempt >= this.maxRetries) {
          throw normalized;
        }
        await this.sleep(300 * Math.pow(2, attempt));
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new Error('LLM request failed');
  }
}

/**
 * Test-only mock LLM provider. Never instantiated automatically in production.
 */
export class MockLlmProvider implements LlmProvider {
  public readonly name = 'mock';
  public readonly model = 'mock-deterministic-v1';
  public readonly calls: LlmGenerateInput[] = [];
  private readonly handler: (input: LlmGenerateInput) => LlmAgentDecision;

  constructor(handler: (input: LlmGenerateInput) => LlmAgentDecision) {
    this.handler = handler;
  }

  public async generateDecision(input: LlmGenerateInput): Promise<LlmGenerateOutput> {
    this.calls.push(input);
    const decision = llmAgentDecisionSchema.parse(this.handler(input));
    return {
      decision,
      usage: {
        provider: this.name,
        model: this.model,
        inputTokens: 120,
        outputTokens: 45,
        costUsd: 0.000045,
        costInr: 0.003825,
        latencyMs: 5,
      },
    };
  }
}

/**
 * Creates a real LLM provider only when explicitly configured.
 * Never silently substitutes MockLlmProvider.
 */
export function createConfiguredLlmProvider(config: {
  GEMINI_FREE_ONLY?: string;
  GEMINI_BILLING_DISABLED?: string;
  LLM_PROVIDER?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_TIMEOUT_MS?: number;
  LLM_MAX_RETRIES?: number;
  LLM_INPUT_COST_PER_1M_USD?: number;
  LLM_OUTPUT_COST_PER_1M_USD?: number;
  USD_TO_INR_RATE?: number;
}, diagnostics?: (sample:TransportSample)=>void, validation?: (sample:ValidationSample)=>void, availability?: Availability): LlmProvider | undefined {
  if (config.LLM_PROVIDER === 'disabled' || !config.LLM_API_KEY?.trim() || !config.LLM_MODEL?.trim()) {
    return undefined;
  }
  if (config.LLM_PROVIDER && !['openai', 'openai-compatible'].includes(config.LLM_PROVIDER)) {
    throw new Error('Unsupported LLM provider');
  }
  if (config.LLM_PROVIDER === 'openai-compatible' && !config.LLM_BASE_URL) {
    throw new Error('Set LLM_BASE_URL for an OpenAI-compatible endpoint');
  }
  const free = config.GEMINI_FREE_ONLY !== 'NO';
  if (free && config.GEMINI_BILLING_DISABLED==='YES' && (
      !isFreeModel(config.LLM_MODEL) || config.LLM_PROVIDER!=='openai-compatible' ||
      ![geminiBase,geminiBase+'/'].includes(config.LLM_BASE_URL??''))) {
    throw Error('Unsupported free Gemini configuration');
  }
  return new OpenAiCompatibleLlmProvider({
    apiKey: config.LLM_API_KEY,
    baseUrl: config.LLM_BASE_URL ?? 'https://api.openai.com/v1',
    model: config.LLM_MODEL,
    structured: free && config.LLM_MODEL===gemini35,
    availability: free && config.LLM_MODEL===gemini35 ? availability : undefined,
    validation,
    timeoutMs: config.LLM_TIMEOUT_MS,
    fetchImpl: free ? (config.GEMINI_BILLING_DISABLED === 'YES' && config.LLM_PROVIDER === 'openai-compatible'
      ? guardedGemini(diagnostics ? observeGemini(fetch,diagnostics) : fetch)
      : async () => { throw Error('Free Gemini unavailable'); }) : undefined,
    maxRetries: free ? 0 : config.LLM_MAX_RETRIES,
    inputCostPer1MUsd: free ? 0 : config.LLM_INPUT_COST_PER_1M_USD,
    outputCostPer1MUsd: free ? 0 : config.LLM_OUTPUT_COST_PER_1M_USD,
    usdToInrRate: config.USD_TO_INR_RATE,
  });
}
