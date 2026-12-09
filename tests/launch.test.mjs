import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
async function sandbox(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'donjon-launch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const config = path.join(dir, 'config');
  const cli = (args, input = '') => spawnSync(process.execPath, ['dist/cli.js', ...args],
    { cwd: root, encoding: 'utf8', env: { ...process.env, DONJON_CONFIG_DIR: config }, input, timeout: 30000 });
  return { dir, config, cli };
}

test('--help prints the command list and a bare command with no agents says how to make one', async t => {
  const { cli } = await sandbox(t);
  const help = cli(['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /DIS Betta Agent Harness/);
  assert.match(help.stdout, /init HOME NAME PROVIDER\/MODEL/);
  const bare = cli([], '/exit\n');
  assert.equal(bare.status, 0, bare.stderr);
  assert.match(bare.stdout, /No agents yet/);
});

test('a bare command opens a new chat with the last agent, and init makes a home pickable', async t => {
  const { dir, config, cli } = await sandbox(t);
  const ada = path.join(dir, 'ada'), bob = path.join(dir, 'bob');
  assert.equal(cli(['init', ada, 'Ada', 'faux/test']).status, 0);
  // One known agent opens directly.
  assert.match(cli([], '/exit\n').stdout, /◆ Ada/);
  assert.equal(cli(['init', bob, 'Bob', 'faux/test']).status, 0);
  const saved = JSON.parse(await fs.readFile(path.join(config, 'settings.json'), 'utf8'));
  assert.equal(saved.agentHomes.length, 2);
  // Ada's chat made her the last agent, so the bare command reopens her, not Bob.
  assert.match(cli([], '/exit\n').stdout, /◆ Ada/);
  assert.match(cli(['chat', bob], '/exit\n').stdout, /◆ Bob/);
  assert.match(cli([], '/exit\n').stdout, /◆ Bob/);
  assert.match(cli(['chat'], '/exit\n').stdout, /◆ Bob/);
});

test('when the last agent is gone, scripted input lists the choices instead of guessing', async t => {
  const { dir, cli } = await sandbox(t);
  const ada = path.join(dir, 'ada'), bob = path.join(dir, 'bob');
  cli(['init', ada, 'Ada', 'faux/test']); cli(['init', bob, 'Bob', 'faux/test']);
  cli(['chat', bob], '/exit\n');
  await fs.rm(bob, { recursive: true, force: true });
  const ada2 = path.join(dir, 'ada2'); cli(['init', ada2, 'Ada Two', 'faux/test']);
  const result = cli([], '/exit\n');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /no longer an agent/);
  assert.match(result.stdout, /Choose an agent to open/);
  assert.match(result.stdout, /# Ada · faux\/test/);
  assert.match(result.stdout, /# Ada Two · faux\/test/);
  assert.doesNotMatch(result.stdout, /◆ /);
});
