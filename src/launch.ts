import fs from 'node:fs/promises';
import { readManifest } from './home.js';
import { readApp, saveApp, listAgents } from './settings.js';
import { makeTheme, pick } from './tui.js';

/** Lists a newly created home so the launcher's picker can offer it before its first chat. */
export async function rememberAgent(home: string) {
  const app = await readApp(), real = await fs.realpath(home);
  if (!app.agentHomes.includes(real)) { app.agentHomes.push(real); await saveApp(app); }
}

const tilde =(p: string) => { const h = process.env.HOME || process.env.USERPROFILE; return h && p.startsWith(h) ? '~' + p.slice(h.length) : p; };

/**
 * Chooses the agent a bare `betta-agents` (or `betta-agents chat`) opens: the agent the last chat ended on,
 * or, when that is gone, the only known agent or a picker. Returns undefined when there is nothing to open,
 * after saying why.
 */
export async function launchHome(): Promise<string | undefined> {
  const app = await readApp();
  if (app.lastHome) {
    try { await readManifest(app.lastHome); return await fs.realpath(app.lastHome); }
    catch { console.error(`Last agent home ${tilde(app.lastHome)} is no longer an agent; choose another.`); }
  }
  const agents = await listAgents(undefined, app);
  if (!agents.length) {
    console.log('No agents yet. Create one, then open it:\n\n  betta-agents init HOME NAME PROVIDER/MODEL\n  betta-agents chat HOME\n\nbetta-agents --help lists every command.');
    return undefined;
  }
  if (agents.length === 1) return agents[0].home;
  if (!(process.stdin.isTTY && process.stdout.isTTY)) {
    // Scripted input belongs to the chat, so a pipe never answers a picker.
    console.log('Choose an agent to open:\n');
    for (const a of agents) console.log(`  betta-agents chat ${a.home}    # ${a.manifest.name} · ${a.manifest.model}`);
    return undefined;
  }
  const theme = makeTheme(app.theme, !process.env.NO_COLOR);
  const picked = await pick<string>({ title: 'Open an agent', theme, hint: '↑↓ move · type to filter · Enter opens · Esc quits',
    items: agents.map(a => ({ label: a.manifest.name, value: a.home, detail: `${a.manifest.model} · ${tilde(a.home)}` })) });
  return picked?.value;
}
