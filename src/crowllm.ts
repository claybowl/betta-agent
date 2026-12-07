// CrowLLM is a hosted OpenAI-compatible gateway: one key and one base URL in front of every major
// vendor, billed per token. Its catalogue changes weekly, so the provider ships a small baseline for
// the picker and refreshes the rest from the gateway's own keyless endpoints. Prices come from the
// gateway's ratio table — input $/1M = ratio × 2, output = input × completion_ratio, and cached input
// = input × cache_ratio. Context, output cap, reasoning and modalities come from the published facts.
import { createProvider } from '@earendil-works/pi-ai';
import type { Model } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';

export const CROWLLM_BASE_URL = 'https://crowllm.com/v1';
const pricingUrl = 'https://crowllm.com/api/pricing';
// CrowLLM quotes every model as a multiple of $2 per million input tokens.
const unit = 2;
// The gateway publishes facts for most but not all models. Conservative fallbacks only affect the
// picker's hint and the compaction budget; they must never overstate what a request can carry.
const defaultContext = 131072, defaultOutput = 32768;

// A stable shelf of widely used models so the provider is discoverable before its first refresh.
// Figures are CrowLLM's published prices and facts, read 2026-12-07.
const baseline: Model<'openai-completions'>[] = [
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 64000,
    cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 } },
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: true, input: ['text', 'image'], contextWindow: 1000000, maxTokens: 128000,
    cost: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 0 } },
  { id: 'gpt-5.5', name: 'GPT-5.5', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: true, input: ['text', 'image'], contextWindow: 1050000, maxTokens: 128000,
    cost: { input: 2.99, output: 15, cacheRead: 0.299, cacheWrite: 0 } },
  { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: true, input: ['text', 'image'], contextWindow: 1048576, maxTokens: 393216,
    cost: { input: 0.14, output: 0.55, cacheRead: 0.014, cacheWrite: 0 } },
  { id: 'kimi-k3', name: 'Kimi K3', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: true, input: ['text', 'image'], contextWindow: 1048576, maxTokens: 1048576,
    cost: { input: 2.49, output: 12.99, cacheRead: 0.223, cacheWrite: 0 } },
  // The free shelf needs no card and no plan. Its context and output cap are unpublished, so the
  // conservative fallbacks apply rather than a guess dressed up as a fact.
  { id: 'minimax-m3.1-flash:free', name: 'MiniMax M3.1 Flash (free)', provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
    reasoning: false, input: ['text'], contextWindow: defaultContext, maxTokens: defaultOutput,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
];

interface Facts { context?: number; output?: number; reasoning?: boolean; input_modalities?: string[] }
interface Row { model_name?: string; model_ratio?: number; completion_ratio?: number; cache_ratio?: number }
const record = (value: unknown): Record<string, any> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
const finite = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Builds the catalogue from the gateway's model list and its published price/fact table. */
export function crowllmCatalog(list: unknown, pricing?: unknown): Model<'openai-completions'>[] {
  const prices = new Map<string, Row>(), facts = new Map<string, Facts>();
  const priced = record(pricing), rows = priced?.data, official = record(priced?.official_pricing);
  if (Array.isArray(rows)) for (const row of rows) { const entry = record(row); if (entry && typeof entry.model_name === 'string') prices.set(entry.model_name, entry); }
  for (const [id, value] of Object.entries(official ?? {})) { const known = record(record(value)?.facts); if (known) facts.set(id, known); }
  // A "-thinking" variant is the same model with a reasoning mode; it inherits the base row.
  const lineage = (id: string) => id.replace(/-thinking$/, '');
  const models: Model<'openai-completions'>[] = [];
  const seen = new Set<string>();
  const entries = record(list)?.data;
  if (!Array.isArray(entries)) return models;
  for (const value of entries) {
    const entry = record(value), id = typeof entry?.id === 'string' ? entry.id : '';
    if (!id || seen.has(id)) continue;
    const endpoints = Array.isArray(entry?.supported_endpoint_types) ? entry!.supported_endpoint_types : [];
    if (endpoints.length && !endpoints.some((type: unknown) => typeof type === 'string' && type.startsWith('openai'))) continue;
    seen.add(id);
    const row = prices.get(id) ?? prices.get(lineage(id)), known: Facts = facts.get(id) ?? facts.get(lineage(id)) ?? {};
    const input = finite(row?.model_ratio) ?? 0, completion = finite(row?.completion_ratio) ?? 1, cache = finite(row?.cache_ratio) ?? 0;
    const modalities = (Array.isArray(known.input_modalities) ? known.input_modalities : ['text']).filter((m): m is 'text' | 'image' => m === 'text' || m === 'image');
    models.push({ id, name: id, provider: 'crowllm', baseUrl: CROWLLM_BASE_URL, api: 'openai-completions',
      reasoning: known.reasoning ?? /-thinking$/.test(id),
      input: modalities.includes('text') ? modalities : ['text', ...modalities],
      contextWindow: finite(known.context) ?? defaultContext, maxTokens: finite(known.output) ?? defaultOutput,
      cost: { input: +(input * unit).toFixed(4), output: +(input * completion * unit).toFixed(4), cacheRead: +(input * cache * unit).toFixed(4), cacheWrite: 0 } });
  }
  return models;
}

export function crowllmProvider() {
  const provider = 'crowllm';
  return createProvider({ id: provider, name: 'CrowLLM', baseUrl: CROWLLM_BASE_URL,
    auth: { apiKey: {
      name: 'CrowLLM API key',
      login: async interaction => {
        interaction.signal.throwIfAborted();
        const key = await interaction.prompt({ type: 'secret', message: 'Enter CrowLLM API key' });
        interaction.signal.throwIfAborted();
        return { type: 'api_key', key };
      },
      resolve: async ({ ctx, credential, signal }) => {
        signal.throwIfAborted();
        if (credential?.key) return { auth: { apiKey: credential.key }, source: 'stored credential' };
        const key = await ctx.env('CROWLLM_API_KEY');
        signal.throwIfAborted();
        return key ? { auth: { apiKey: key }, source: 'CROWLLM_API_KEY' } : undefined;
      },
    } },
    models: baseline,
    fetchModels: async context => {
      const signal = AbortSignal.any([context.signal, AbortSignal.timeout(10000)]);
      const list = await fetch(CROWLLM_BASE_URL + '/models', { headers: { accept: 'application/json' }, signal });
      if (!list.ok) throw new Error('CrowLLM model list answered HTTP ' + list.status);
      // The price table shares the gateway's host and needs no key. If it is unreachable the
      // catalogue still updates; costs then read zero rather than inventing a number.
      let pricing: unknown;
      try { const answer = await fetch(pricingUrl, { headers: { accept: 'application/json' }, signal }); if (answer.ok) pricing = await answer.json(); }
      catch { /* Keep the list; prices refresh next time. */ }
      return crowllmCatalog(await list.json(), pricing);
    },
    api: openAICompletionsApi(),
  });
}
