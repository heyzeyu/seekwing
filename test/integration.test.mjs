import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, finished } from './helpers.mjs';

async function setup(t, extraEnv = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'seekwing-test-'));
  const state = path.join(dir, 'state');
  const workspace = path.join(dir, 'workspace');
  await mkdir(workspace);
  const connection = await connect(state, { extraEnv });
  t.after(async () => { await connection.close(); await rm(dir, { recursive: true, force: true }); });
  return { ...connection, dir, state, workspace };
}

test('MCP discovery, actual completion, redaction, persisted context and idempotent retry', async (t) => {
  const c = await setup(t);
  assert.equal((await c.client.listTools()).tools.length, 10);
  assert.equal((await c.call('doctor')).protocol.agentInfo.version, 'fixture');
  const input = { workspace: c.workspace, instruction: 'HELLO', idempotencyKey: 'first' };
  const first = await c.call('start_task', input);
  const duplicate = await c.call('start_task', input);
  assert.equal(first.runId, duplicate.runId);
  const done = await finished(c, first.runId);
  assert.equal(done.status, 'completed');
  assert.match(done.output, /TURN_1 read-only \[REDACTED\]/);
  assert.equal(done.toolCalls[0].status, 'completed');
  assert.equal(done.reviewRequired, true);
  const raw = await readFile(path.join(c.state, 'runs', first.runId + '.json'), 'utf8');
  assert.ok(!raw.includes('PRIVATE_THOUGHT'));
  assert.ok(!raw.includes('fake-sensitive-value'));
  const mismatch = await c.call('start_task', { ...input, instruction: 'DIFFERENT' }, { allowError: true });
  assert.equal(mismatch.isError, true);
  const follow = await c.call('reply_task', { runId: first.runId, instruction: 'FOLLOW_UP' });
  const second = await finished(c, follow.runId);
  assert.equal(second.sessionId, done.sessionId);
  assert.equal(second.permissionMode, 'read-only');
  assert.match(second.output, /TURN_2/);
  await c.close();
  const next = await connect(c.state);
  try {
    assert.equal((await next.call('get_task', { runId: first.runId })).status, 'completed');
    assert.equal((await next.call('list_tasks')).tasks.length, 2);
  } finally { await next.close(); }
});

test('DeepSeek does not inherit Grok provider keys', async t => {
  const c = await setup(t, {DEEPSEEK_API_KEY:'fixture-provider-deepseek',XAI_API_KEY:'fixture-provider-grok',GROK_CODE_XAI_API_KEY:'fixture-provider-legacy'});
  const start = await c.call('start_task',{workspace:c.workspace,instruction:'CHECK_PROVIDER_ENV'});
  const done = await finished(c,start.runId);
  assert.deepEqual(JSON.parse(done.output),{deepseek:true,grok:false,legacyGrok:false});
});

test('DeepSeek refuses silently ignored model or effort without admitting the prompt', async t => {
  const c = await setup(t);
  for (const selection of [{modelValue:'["deepseek-official","unavailable"]'}, {reasoningEffort:'high'}]) {
    const r = await c.call('start_task',{workspace:c.workspace,instruction:'MUST_NOT_RUN',...selection});
    const done = await finished(c,r.runId);
    assert.equal(done.status,'failed');
    assert.match(done.error,/did not accept/);
    const saved = JSON.parse(await readFile(path.join(c.state,'harness',done.sessionId+'.json'),'utf8'));
    assert.equal(saved.turns,0);
  }
});

test('unrelated ACP output is ignored and a permission for a different session is cancelled',async t=>{
  const c = await setup(t);
  const run = await c.call('start_task',{workspace:c.workspace,instruction:'OTHER_SESSION',permissionMode:'workspace-write'});
  const done = await finished(c,run.runId);
  assert.equal(done.status,'completed');
  assert.equal(done.output,'cancelled');
  assert.deepEqual(done.permissionDecisions,[]);
});

test('permission forwarding, read-only escalation refusal, and explicit workspace-write approval', async (t) => {
  const c = await setup(t);
  const first = await c.call('start_task', { workspace: c.workspace, instruction: 'PERMISSION' });
  const pending = await c.call('wait_task', { runId: first.runId, seconds: 10 });
  assert.equal(pending.status, 'needs_attention');
  assert.equal(pending.pendingPermissions[0].toolCall.rawInput.mode, 'read-only');
  const noEscalation = await c.call('respond_to_permission', { runId: first.runId, permissionId: pending.pendingPermissions[0].id, optionId: 'yes' }, { allowError: true });
  assert.equal(noEscalation.isError, true);
  assert.match((await finished(c, first.runId)).output, /"optionId":"no"/);
  const writable = await c.call('start_task', { workspace: c.workspace, instruction: 'PERMISSION', permissionMode: 'workspace-write' });
  const allowed = await finished(c, writable.runId, { permissions: 'allow' });
  assert.match(allowed.output, /"optionId":"yes"/);
  assert.equal(allowed.permissionDecisions.length, 1);
});

test('doctor surfaces native startup warnings while redacting credentials', async (t) => {
  const c = await setup(t, { SEEKWING_FIXTURE_WARNING: '1' });
  const diagnostic = await c.call('doctor');
  assert.equal(diagnostic.warnings.length, 1);
  assert.match(diagnostic.warnings[0], /fixture startup warning \[REDACTED\]/);
  assert.ok(!JSON.stringify(diagnostic).includes('fake-sensitive-value'));
});

test('quoted multiline credentials are redacted from protocol responses and stored evidence', async t => {
  const secret = 'fixture-"quoted"\\credential\n123456789';
  const c = await setup(t, { TEST_API_KEY: secret, SEEKWING_FIXTURE_WARNING: '1' });
  const diagnostic = await c.call('doctor');
  assert.match(diagnostic.warnings[0], /\[REDACTED\]/);
  const run = await c.call('start_task', { workspace: c.workspace, instruction: 'HELLO' });
  const result = await finished(c, run.runId);
  assert.equal(result.status, 'completed');
  assert.ok(!result.output.includes(secret), 'A JSON-escaped environment credential must not be exposed by MCP');
  assert.match(result.output, /\[REDACTED\]/);
  const raw = await readFile(path.join(c.state, 'runs', run.runId + '.json'), 'utf8');
  assert.ok(!raw.includes(JSON.stringify(secret).slice(1, -1)), 'The task record must not retain the escaped credential');
});

test('concurrent diagnostics cannot remove another handshake configuration', async t => {
  const c = await setup(t, { SEEKWING_FIXTURE_DOCTOR_RACE: '1' });
  const results = await Promise.all([c.call('doctor'), c.call('doctor')]);
  for (const result of results) assert.equal(result.protocol.agentInfo.version, 'fixture');
  assert.equal((await c.call('list_tasks')).tasks.length, 0);
});

test('an unsupported ACP version fails before any prompt or session is created', async t => {
  const c = await setup(t, { SEEKWING_FIXTURE_PROTOCOL: '2' });
  const doctor = await c.call('doctor', {}, { allowError: true });
  assert.equal(doctor.isError, true);
  assert.match(doctor.content[0].text, /Unsupported Harness ACP protocol/);
  const task = await c.call('start_task', { workspace: c.workspace, instruction: 'must not run' });
  const result = await finished(c, task.runId);
  assert.equal(result.status, 'failed');
  assert.equal(result.sessionId, undefined);
  assert.equal(result.toolCallCount, 0);
});

test('a confirmed completed result is preserved when cancellation arrives at the finish boundary', async t => {
  const c = await setup(t);
  const task = await c.call('start_task', { workspace: c.workspace, instruction: 'SLOW COMPLETE_ON_CANCEL' });
  for (let n = 0; n < 30; n++) {
    if ((await c.call('get_task', { runId: task.runId })).toolCallCount) break;
    await delay(20);
  }
  const result = await c.call('cancel_task', { runId: task.runId });
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(result.status, 'completed');
  assert.equal(result.cancellation, 'user');
});

test('doctor survives removal of the server working directory during a plugin upgrade', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'seekwing-upgrade-'));
  const originalCwd = path.join(dir, 'old-plugin-version');
  await mkdir(originalCwd);
  const c = await connect(path.join(dir, 'state'), { serverCwd: originalCwd });
  t.after(async () => { await c.close(); await rm(dir, { recursive: true, force: true }); });
  assert.equal((await c.call('doctor')).protocol.protocolVersion, 1);
  await rm(originalCwd, { recursive: true });
  assert.equal((await c.call('doctor')).protocol.protocolVersion, 1);
  assert.equal((await c.call('list_tasks')).tasks.length, 0);
});

test('cancel, cross-process control, and serialization of session follow-ups', async (t) => {
  const c = await setup(t);
  const first = await c.call('start_task', { workspace: c.workspace, instruction: 'SLOW' });
  const running = await c.call('wait_task', { runId: first.runId, seconds: 1 });
  assert.equal(running.status, 'running');
  const other = await connect(c.state);
  try {
    assert.equal((await other.call('cancel_task', { runId: first.runId })).status, 'cancelled');
  } finally { await other.close(); }
  const a = await c.call('reply_task', { runId: first.runId, instruction: 'SLOW' });
  const busy = await c.call('reply_task', { runId: first.runId, instruction: 'OTHER' }, { allowError: true });
  assert.equal(busy.isError, true);
  assert.equal((await c.call('cancel_task', { runId: a.runId })).status, 'cancelled');
});

test('a second MCP process can reject a pending permission without replaying it', async t => {
  const owner = await setup(t);
  const task = await owner.call('start_task', { workspace: owner.workspace, instruction: 'PERMISSION' });
  const pending = await owner.call('wait_task', { runId: task.runId, seconds: 10 });
  assert.equal(pending.status, 'needs_attention');
  const observer = await connect(owner.state);
  try {
    const permission = pending.pendingPermissions[0];
    await observer.call('respond_to_permission', { runId: task.runId, permissionId: permission.id, optionId: 'no' });
    const result = await finished(owner, task.runId);
    assert.equal(result.status, 'completed');
    assert.match(result.output, /"optionId":"no"/);
    assert.equal(result.pendingPermissions.length, 0);
    assert.equal(result.permissionDecisions.length, 1);
    const duplicate = await observer.call('respond_to_permission', { runId: task.runId, permissionId: permission.id, optionId: 'no' }, { allowError: true });
    assert.equal(duplicate.isError, true);
  } finally { await observer.close(); }
});

test('an idempotent retry works when the worker concurrency limit is full', async (t) => {
  const c = await setup(t, { SEEKWING_MAX_CONCURRENT: '1' });
  const input = { workspace: c.workspace, instruction: 'SLOW', idempotencyKey: 'capacity' };
  const first = await c.call('start_task', input);
  assert.equal((await c.call('start_task', input)).runId, first.runId);
  assert.equal((await c.call('start_task', { workspace: c.workspace, instruction: 'OTHER' }, { allowError: true })).isError, true);
  await c.call('cancel_task', { runId: first.runId });
});

test('uncooperative worker is terminated and deadline is reported as a failure', async (t) => {
  const c = await setup(t);
  const first = await c.call('start_task', { workspace: c.workspace, instruction: 'HANG', timeoutSeconds: 10 });
  const done = await finished(c, first.runId, { attempts: 16 });
  assert.equal(done.status, 'failed');
  assert.equal(done.cancellation, 'timeout');
  assert.match(done.error, /deadline exceeded/);
});

test('partial output is paginated, capped, and never confused with completed work', async (t) => {
  const c = await setup(t);
  const first = await c.call('start_task', { workspace: c.workspace, instruction: 'LONG MAX_TOKENS' });
  const done = await finished(c, first.runId);
  assert.equal(done.status, 'incomplete');
  assert.equal(done.outputTruncated, true);
  assert.equal(done.outputLength, 100_000);
  assert.equal(done.nextOutputOffset, 12_000);
  const tail = await c.call('get_task', { runId: first.runId, outputOffset: 99_990, outputLimit: 20 });
  assert.equal(tail.output.length, 10);
  assert.equal(tail.nextOutputOffset, null);
  const bad = await c.call('start_task', { workspace: c.workspace, instruction: 'ERROR' });
  const failed = await finished(c, bad.runId);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /fixture failure \[REDACTED\]/);
});

test('allowed workspace roots resolve symlinks before validating scope', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'seekwing-scope-'));
  const allowed = path.join(dir, 'allowed');
  const outside = path.join(dir, 'outside');
  await mkdir(allowed); await mkdir(outside);
  await symlink(outside, path.join(allowed, 'escape'), 'dir');
  const c = await connect(path.join(dir, 'state'), { extraEnv: { SEEKWING_ALLOWED_ROOTS: allowed } });
  t.after(async () => { await c.close(); await rm(dir, { recursive: true, force: true }); });
  const response = await c.call('start_task', { workspace: path.join(allowed, 'escape'), instruction: 'HELLO' }, { allowError: true });
  assert.equal(response.isError, true);
  assert.equal((await c.call('list_tasks')).tasks.length, 0);
});

test('a killed server leaves interrupted evidence and never automatically replays the prompt', async (t) => {
  const c = await setup(t);
  const first = await c.call('start_task', { workspace: c.workspace, instruction: 'SLOW', idempotencyKey: 'crash' });
  await c.call('wait_task', { runId: first.runId, seconds: 1 });
  process.kill(c.transport.pid, 'SIGKILL');
  await delay(250);
  const next = await connect(c.state);
  try {
    const recovered = await next.call('get_task', { runId: first.runId });
    assert.equal(recovered.status, 'interrupted');
    const duplicate = await next.call('start_task', { workspace: c.workspace, instruction: 'SLOW', idempotencyKey: 'crash' });
    assert.equal(duplicate.runId, first.runId);
    assert.equal(duplicate.status, 'interrupted');
    assert.equal((await next.call('list_tasks')).tasks.length, 1);
  } finally { await next.close(); }
});
