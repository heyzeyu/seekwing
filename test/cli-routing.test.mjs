import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { connect, repo } from './helpers.mjs';

const run = promisify(execFile);
const launcher = join(repo, 'dist', 'seekwing.mjs');
async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(), 'seekwing-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, state: join(dir, 'state') };
}

test('local version and help require no backend configuration or task state', async t => {
  const { dir, state } = await sandbox(t);
  const env = { ...process.env, SEEKWING_STATE_DIR: state, SEEKWING_BACKEND: 'invalid' };
  const pkg = JSON.parse(await readFile(join(repo, '.codex-plugin/plugin.json'), 'utf8'));
  const version = await run(process.execPath, [launcher, '--version'], { env });
  assert.equal(version.stdout.trim(), 'seekwing ' + pkg.version);
  const help = await run(process.execPath, [launcher, '--help'], { env });
  assert.match(help.stdout, /doctor.*--backend/);
  assert.deepEqual(await readdir(dir), []);
});

test('CLI and MCP doctor agree on a mock ACP handshake and leave no tasks', async t => {
  const { dir, state } = await sandbox(t);
  const opts = {
    SEEKWING_BACKEND: 'deepseek',
    SEEKWING_DSH_HOME: join(dir, 'harness'),
    SEEKWING_DSH_COMMAND: process.execPath,
    SEEKWING_DSH_ARGS: JSON.stringify([join(repo, 'test', 'fake-acp.mjs')]),
    SEEKWING_STATE_DIR: state,
  };
  const cli = await run(process.execPath,
    [launcher, 'doctor', '--backend', 'deepseek', '--session-mode', 'background'],
    { cwd: dir, env: { ...process.env, ...opts }, timeout: 15000 });
  const session = await connect(state, { extraEnv: opts });
  try {
    const mcp = await session.call('doctor', { backend: 'deepseek', sessionMode: 'background' });
    assert.equal(mcp.protocol.agentInfo.version, 'fixture');
    const local = JSON.parse(cli.stdout);
    for (const key of ['version', 'backend', 'sessionMode', 'protocol'])
      assert.deepEqual(local[key], mcp[key]);
    assert.deepEqual((await session.call('list_tasks', { scope: 'all' })).tasks, []);
  } finally {
    await session.close();
  }
});
