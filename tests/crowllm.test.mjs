import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModels } from '@earendil-works/pi-ai';
import { CROWLLM_BASE_URL, crowllmCatalog, crowllmProvider } from '../dist/crowllm.js';
import { appModels } from '../dist/credentials.js';
import { keyEnvVar, streamModels, checkModel } from '../dist/model-list.js';

test('CrowLLM is registered, priced, discoverable without a key, and uses its own credentials', async () => {
  const models = appModels(), provider = models.getProvider('crowllm');
  assert.ok(provider); assert.equal(provider.name, 'CrowLLM'); assert.equal(provider.baseUrl, 'https://crowllm.com/v1');
  assert.equal(keyEnvVar('crowllm'), 'CROWLLM_API_KEY');
  const model = models.getModel('crowllm', 'claude-haiku-4-5');
  assert.equal(model.baseUrl, CROWLLM_BASE_URL); assert.equal(model.api, 'openai-completions');
  assert.deepEqual([model.cost.input, model.cost.output, model.cost.cacheRead, model.cost.cacheWrite], [1, 5, 0.1, 0]);
  assert.deepEqual([model.contextWindow, model.maxTokens], [200000, 64000]);
  assert.deepEqual(model.input, ['text', 'image']);
  const free = models.getModel('crowllm', 'minimax-m3.1-flash:free');
  assert.deepEqual([free.cost.input, free.cost.output], [0, 0]);
  const fake = createModels({ authContext: { env: async name => name === 'CROWLLM_API_KEY' ? 'test-key' : undefined, fileExists: async () => false } });
  fake.setProvider(crowllmProvider());
  assert.equal((await fake.getAuth('crowllm')).auth.apiKey, 'test-key');
  const check = await checkModel('crowllm/claude-haiku-4-5', fake);
  assert.equal(check.exists, true); assert.equal(check.authed, true);
  const choices = await streamModels(() => {}, { models: fake, env: {}, fetch: async () => { throw new Error('offline'); } });
  const choice = choices.find(c => c.ref === 'crowllm/claude-haiku-4-5');
  assert.equal(choice.runnable, true); assert.equal(choice.configured, true); assert.equal(choice.free, false);
  assert.deepEqual([choice.costIn, choice.costOut], [1, 5]);
  assert.equal(choices.find(c => c.ref === 'crowllm/minimax-m3.1-flash:free').free, true);
  const saved = await provider.auth.apiKey.login({ signal: new AbortController().signal, prompt: async prompt => {
    assert.equal(prompt.type, 'secret'); return 'stored-test-key';
  }, notify: () => {} });
  assert.deepEqual(saved, { type: 'api_key', key: 'stored-test-key' });
});

test('CrowLLM catalogue reads ids, ratios and published facts, and inherits a thinking variant', () => {
  const list = { data: [
    { id: 'claude-haiku-4-5', supported_endpoint_types: ['openai', 'openai-response'] },
    { id: 'claude-haiku-4-5-thinking', supported_endpoint_types: ['openai'] },
    { id: 'minimax-m3.1-flash:free', supported_endpoint_types: ['openai'] },
    { id: 'audio-only', supported_endpoint_types: ['anthropic'] },
    { id: 'claude-haiku-4-5', supported_endpoint_types: ['openai'] },
  ] };
  const pricing = {
    data: [
      { model_name: 'claude-haiku-4-5', model_ratio: 0.5, completion_ratio: 5, cache_ratio: 0.1 },
      { model_name: 'minimax-m3.1-flash:free', model_ratio: 0, completion_ratio: 1 },
    ],
    official_pricing: { 'claude-haiku-4-5': { facts: { context: 200000, output: 64000, reasoning: true, input_modalities: ['text', 'image', 'pdf'] } } },
  };
  const models = crowllmCatalog(list, pricing), byId = new Map(models.map(m => [m.id, m]));
  assert.deepEqual([...byId.keys()], ['claude-haiku-4-5', 'claude-haiku-4-5-thinking', 'minimax-m3.1-flash:free']);
  const haiku = byId.get('claude-haiku-4-5');
  assert.deepEqual([haiku.cost.input, haiku.cost.output, haiku.cost.cacheRead, haiku.cost.cacheWrite], [1, 5, 0.1, 0]);
  assert.deepEqual([haiku.contextWindow, haiku.maxTokens], [200000, 64000]);
  assert.deepEqual(haiku.input, ['text', 'image']); assert.equal(haiku.reasoning, true);
  const thinking = byId.get('claude-haiku-4-5-thinking');
  assert.equal(thinking.reasoning, true); assert.equal(thinking.cost.input, 1); assert.equal(thinking.contextWindow, 200000);
  const free = byId.get('minimax-m3.1-flash:free');
  assert.deepEqual([free.cost.input, free.cost.output], [0, 0]);
  assert.equal(free.reasoning, false); assert.equal(free.contextWindow, 131072); assert.equal(free.maxTokens, 32768);
});

test('CrowLLM catalogue without a price table still lists models and never invents a price', () => {
  const models = crowllmCatalog({ data: [{ id: 'claude-haiku-4-5', supported_endpoint_types: ['openai'] }] });
  assert.equal(models.length, 1);
  assert.deepEqual([models[0].cost.input, models[0].cost.output, models[0].cost.cacheRead], [0, 0, 0]);
  assert.equal(models[0].contextWindow, 131072);
});
