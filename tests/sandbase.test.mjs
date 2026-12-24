import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModels } from '@earendil-works/pi-ai';
import { appModels } from '../dist/credentials.js';
import { keyEnvVar, liveEndpoint } from '../dist/model-list.js';

test('Sandbase is registered, uses its own key and can be listed live', async () => {
  const provider = appModels().getProvider('sandbase');
  assert.ok(provider); assert.equal(provider.name, 'Sandbase'); assert.equal(provider.baseUrl, 'https://api.sandbase.ai/v1');
  assert.equal(keyEnvVar('sandbase'), 'SANDBASE_API_KEY');
  assert.deepEqual(liveEndpoint('sandbase', 'openai-completions', provider.baseUrl, 'k'),
    { url: 'https://api.sandbase.ai/v1/models', headers: { authorization: 'Bearer k' } });
  const fake = createModels({ authContext: { env: async name => name === 'SANDBASE_API_KEY' ? 'test-key' : undefined, fileExists: async () => false } });
  fake.setProvider(provider);
  assert.equal((await fake.getAuth('sandbase')).auth.apiKey, 'test-key');
  const saved = await provider.auth.apiKey.login({ signal: new AbortController().signal, prompt: async prompt => {
    assert.equal(prompt.type, 'secret'); return 'stored-test-key';
  }, notify: () => {} });
  assert.deepEqual(saved, { type: 'api_key', key: 'stored-test-key' });
});

test('Sandbase catalogue lists chat models once, with published limits or safe fallbacks', async () => {
  const { sandbaseCatalog } = await import('../dist/sandbase.js');
  const models = sandbaseCatalog({ data: [
    { id: 'deepseek-chat', context_length: 64000, max_output_tokens: 8000 },
    { id: 'plain-model', context_window: 1000 },
    { id: 'text-embedding-3' },
    { id: 'plain-model' },
    { id: '' },
  ] });
  assert.deepEqual(models.map(m => m.id), ['deepseek-chat', 'plain-model']);
  assert.deepEqual([models[0].contextWindow, models[0].maxTokens, models[0].reasoning], [64000, 8000, true]);
  assert.deepEqual([models[1].contextWindow, models[1].maxTokens, models[1].reasoning], [1000, 32768, false]);
  assert.deepEqual(models[1].cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  assert.deepEqual(sandbaseCatalog(null), []);
});
