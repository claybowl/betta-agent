// Sandbase is a hosted OpenAI-compatible inference gateway (https://api.sandbase.ai/v1, key in
// SANDBASE_API_KEY). The model list is read live from the gateway's own /models endpoint, so
// whatever Sandbase offers shows up without a code change. It publishes no prices, so costs read zero.
import { createProvider } from '@earendil-works/pi-ai';
import type { Model } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';

export const SANDBASE_BASE_URL = 'https://api.sandbase.ai/v1';
const defaultContext = 131072, defaultOutput = 32768;
const notChat = /embed|tts|whisper|dall-e|image|audio|moderation|realtime|transcri|rerank|sora|veo|imagen|guard/i;
const record = (value: unknown): Record<string, any> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
const finite = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

export function sandbaseCatalog(list: unknown): Model<'openai-completions'>[] {
  const entries = record(list)?.data, models: Model<'openai-completions'>[] = [], seen = new Set<string>();
  if (!Array.isArray(entries)) return models;
  for (const value of entries) {
    const entry = record(value), id = typeof entry?.id === 'string' ? entry.id : '';
    if (!id || seen.has(id) || notChat.test(id)) continue;
    seen.add(id);
    models.push({ id, name: id, provider: 'sandbase', baseUrl: SANDBASE_BASE_URL, api: 'openai-completions',
      reasoning: /think|reason|r1|deepseek|nemotron/i.test(id), input: ['text'],
      contextWindow: finite(entry!.context_length) ?? finite(entry!.context_window) ?? defaultContext,
      maxTokens: finite(entry!.max_output_tokens) ?? defaultOutput,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
  }
  return models;
}

export function sandbaseProvider() {
  const provider = 'sandbase';
  return createProvider({ id: provider, name: 'Sandbase', baseUrl: SANDBASE_BASE_URL,
    auth: { apiKey: {
      name: 'Sandbase API key',
      login: async interaction => {
        interaction.signal.throwIfAborted();
        const key = await interaction.prompt({ type: 'secret', message: 'Enter Sandbase API key' });
        interaction.signal.throwIfAborted();
        return { type: 'api_key', key };
      },
      resolve: async ({ ctx, credential, signal }) => {
        signal.throwIfAborted();
        if (credential?.key) return { auth: { apiKey: credential.key }, source: 'stored credential' };
        const key = await ctx.env('SANDBASE_API_KEY');
        signal.throwIfAborted();
        return key ? { auth: { apiKey: key }, source: 'SANDBASE_API_KEY' } : undefined;
      },
    } },
    models: [],
    fetchModels: async context => {
      const signal = AbortSignal.any([context.signal, AbortSignal.timeout(10000)]);
      const key = process.env.SANDBASE_API_KEY;
      const list = await fetch(SANDBASE_BASE_URL + '/models', { headers: { accept: 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) }, signal });
      if (!list.ok) throw new Error('Sandbase model list answered HTTP ' + list.status);
      return sandbaseCatalog(await list.json());
    },
    api: openAICompletionsApi(),
  });
}
