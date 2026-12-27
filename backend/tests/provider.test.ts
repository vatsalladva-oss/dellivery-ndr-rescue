import { expect, it, vi } from 'vitest';
import { createConfiguredLlmProvider, OpenAiCompatibleLlmProvider } from '../src/agent/llmProvider';
import { loadConfig } from '../src/config/env';

it('supports disabled and configurable providers without accessing the environment', () => {
  expect(createConfiguredLlmProvider(loadConfig({}))).toBeUndefined();
  const options = { LLM_MODEL: 'test', LLM_API_KEY: 'dummy' };
  expect(createConfiguredLlmProvider({ ...options, LLM_PROVIDER: 'disabled' })).toBeUndefined();
  expect(createConfiguredLlmProvider(loadConfig({ ...options, LLM_PROVIDER: 'openai-compatible',
    LLM_BASE_URL: 'https://example.invalid/v1' }))?.model).toBe('test');
});

it('validates model decisions and counts usage without network access', async () => {
  const decision = { language: 'ta', intent: 'unclear', confidence: 0.4, reply: '?' };
  const fetchImpl = vi.fn(async () => Response.json({
    choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 5 }
  }));
  const provider = new OpenAiCompatibleLlmProvider({ apiKey: 'dummy', model: 'test',
    baseUrl: 'https://example.invalid', fetchImpl, maxRetries: 0 });
  const input = { systemPrompt: 'test', userMessage: 'test' };
  expect((await provider.generateDecision(input)).usage.inputTokens).toBe(5);
  decision.intent = 'invalid';
  await expect(provider.generateDecision(input)).rejects.toThrow('invalid structured output');
});

it('never retries a non-retryable provider error or exposes the response body', async () => {
  const fetchImpl = vi.fn(async () => new Response('private error body',{status:400}));
  const provider = new OpenAiCompatibleLlmProvider({ apiKey:'dummy',model:'test',
    baseUrl:'https://example.invalid',fetchImpl,maxRetries:2 });
  await expect(provider.generateDecision({systemPrompt:'test',userMessage:'test'}))
    .rejects.toThrow(/^LLM provider returned HTTP 400$/);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('computes both token charges per million and converts once to INR',async()=>{
  const decision={language:'en',intent:'unclear',confidence:0.1,reply:'Please clarify'}
  const provider=new OpenAiCompatibleLlmProvider({
    apiKey:'synthetic',model:'test',baseUrl:'https://example.invalid',
    inputCostPer1MUsd:2,outputCostPer1MUsd:5,usdToInrRate:80,
    fetchImpl:async()=>Response.json({choices:[{message:{content:JSON.stringify(decision)}}],
      usage:{prompt_tokens:1000,completion_tokens:200}})
  })
  const {usage}=await provider.generateDecision({systemPrompt:'test',userMessage:'test'})
  expect(usage.costUsd).toBeCloseTo(0.003,8)
  expect(usage.costInr).toBeCloseTo(0.24,8)
})
