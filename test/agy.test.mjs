import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { connect, finished, repo } from './helpers.mjs';

async function setup(t, env={}) {
  const root = await mkdtemp(path.join(tmpdir(),'seekwing-agy-'));
  const workspace = path.join(root,'workspace'), state=path.join(root,'state'), trace=path.join(root,'trace');
  await mkdir(workspace);
  const extraEnv = {SEEKWING_AGY_COMMAND:path.join(repo,'test/fake-agy.mjs'), SEEKWING_AGY_TRACE:trace,
    SEEKWING_AGY_AUTH:'cached', SEEKWING_AGY_MODEL:'', SEEKWING_TEST_AGY:'', ...env};
  const conn = await connect(state,{extraEnv});
  t.after(async()=>{await conn.close();await rm(root,{recursive:true,force:true});});
  return {...conn,workspace,state,extraEnv,records:async()=> (await readFile(trace,'utf8')).trim().split('\n').map(JSON.parse)};
}

test('Antigravity discovery, isolated settings, cached login and thought-level mapping',async t=>{
  const c=await setup(t,{SEEKWING_SESSION_MODE:'desktop',DEEPSEEK_API_KEY:'fixture-deepseek',XAI_API_KEY:'fixture-grok',GEMINI_API_KEY:'fixture-gemini'});
  const d=await c.call('doctor',{backend:'agy'});
  assert.equal(d.sessionMode,'background');
  assert.equal(d.authentication.verified,false);
  assert.deepEqual((await c.records()).map(r=>r.method),['initialize']);
  const catalog=await c.call('inspect_models',{backend:'agy',workspace:c.workspace});
  assert.deepEqual(catalog.configOptions.map(o=>o.id),['model','reasoning_effort','mode']);
  assert.equal(catalog.configOptions[2].currentValue,'default');
  const records=await c.records();
  for(const r of records.filter(r=>r.method==='initialize')){
    assert.equal(r.hasOtherKeys,false);assert.equal(r.hasGemini,false);
    assert.equal(r.flags[0],'acp');
    for(const flag of ['--sandbox','--include-default-customizations=false','--disable-telemetry'])assert(r.flags.includes(flag));
    assert(!r.flags.includes('--dangerously-skip-permissions'));
    assert(r.flags.at(-1).startsWith(c.state + path.sep));
    assert.equal(r.policy.allowNonWorkspaceAccess,false);
    for(const action of ['command','write_file','mcp','unsandboxed'])assert(r.policy.permissions.deny.includes(action+'(*)'));
  }
  assert(!records.some(r=>['authenticate','session/prompt'].includes(r.method)));
  assert.equal((await c.call('doctor',{backend:'agy',sessionMode:'desktop'},{allowError:true})).isError,true);
});

test('Antigravity persists exact choices and isolation across backend changes, filters and retries',async t=>{
  const c=await setup(t,{SEEKWING_BACKEND:'agy',SEEKWING_SESSION_MODE:'desktop',SEEKWING_AGY_MODEL:'carbon-test'});
  const input={workspace:c.workspace,instruction:'CHECK',reasoningEffort:'low',idempotencyKey:'single-submission'};
  const first=await c.call('start_task',input);
  assert.equal(first.title,'Antigravity task');
  assert.equal(first.configuredDefaultRoute.provider,'agy-cli');
  const done=await finished(c,first.runId);
  assert.equal(done.status,'completed');assert.equal(done.output,'carbon-test low 1');
  assert.equal(done.reasoningEffort,'low');
  assert.equal((await c.call('start_task',{...input,backend:'agy'})).runId,first.runId);
  for(const backend of ['deepseek','grok'])assert.equal((await c.call('start_task',{...input,backend},{allowError:true})).isError,true);
  await c.close();
  const n=await connect(c.state,{extraEnv:{...c.extraEnv,SEEKWING_BACKEND:'deepseek',SEEKWING_AGY_MODEL:'neon-test'}});
  try{
    const follow=await n.call('reply_task',{runId:first.runId,instruction:'AGAIN'});
    const second=await finished(n,follow.runId);
    assert.equal(second.backend,'agy');assert.equal(second.output,'carbon-test low 2');
    assert.equal(second.sessionId,done.sessionId);assert.equal(second.rootRunId,first.runId);
    assert.equal((await n.call('list_tasks',{scope:'all',backend:'agy'})).tasks.length,2);
    const records=await c.records();
    assert.equal(records.filter(r=>r.method==='session/resume').length,1);
    assert.equal(records.filter(r=>r.method==='session/prompt').length,2);
    assert(records.some(r=>r.configId==='thought_level'));
    assert(!records.some(r=>r.configId==='reasoning_effort'));
  }finally{await n.close()}
});

test('Antigravity explicit key auth uses the environment and never serializes the key to ACP',async t=>{
  const c=await setup(t,{SEEKWING_TEST_AGY:'key-required',SEEKWING_AGY_AUTH:'gemini-api-key',GEMINI_API_KEY:'fixture-gemini-secret-value'});
  await c.call('inspect_models',{backend:'agy',workspace:c.workspace});
  const lines=await c.records();
  assert.equal(lines[0].hasGemini,true);
  const auth=lines.find(r=>r.method==='authenticate');
  assert.deepEqual(auth.fields,['methodId']);assert.equal(auth.methodId,'gemini-api-key');
});

for(const [scenario,error] of [
  ['logged-out',/agy acp --login/],['wrong',/official Antigravity/],['old',/resume and close/],
  ['ignored-mode',/review mode/],['drift',/review mode/],['ignored-model',/did not accept/],
  ['policy-change',/settings changed/],
])test('Antigravity refuses to prompt on '+scenario,async t=>{
  const c=await setup(t,{SEEKWING_TEST_AGY:scenario});
  const r=await c.call('start_task',{backend:'agy',workspace:c.workspace,instruction:'MUST_NOT_RUN',modelValue:'carbon-test',reasoningEffort:'low'});
  const done=await finished(c,r.runId);
  assert.equal(done.status,'failed');assert.match(done.error,error);
  assert(!(await c.records()).some(r=>r.method==='session/prompt'));
});

test('Antigravity refuses an unexpected resumed session without replay',async t=>{
  const c=await setup(t,{SEEKWING_TEST_AGY:'bad-resume'});
  const r=await c.call('start_task',{backend:'agy',workspace:c.workspace,instruction:'ONE'});
  assert.equal((await finished(c,r.runId)).status,'completed');
  const f=await c.call('reply_task',{runId:r.runId,instruction:'NO'});
  assert.match((await finished(c,f.runId)).error,/unexpected session/);
  assert.equal((await c.records()).filter(r=>r.method==='session/prompt').length,1);
});

test('Antigravity rejects project command hooks before launching',async t=>{
  const c=await setup(t);
  await mkdir(path.join(c.workspace,'.agents'));
  await writeFile(path.join(c.workspace,'.agents/hooks.json'),'{"hooks":{}}');
  const d=await c.call('inspect_models',{backend:'agy',workspace:c.workspace},{allowError:true});
  assert.equal(d.isError,true);assert.match(d.content[0].text,/workspace hooks/);
  await assert.rejects(c.records(),{code:'ENOENT'});
});

test('Antigravity permissions are once-only, sandboxed and partitioned by access mode',async t=>{
  const c=await setup(t);
  for(const permissionMode of ['read-only','workspace-write']){
    const start=await c.call('start_task',{backend:'agy',workspace:c.workspace,permissionMode,instruction:'ASK'});
    const pending=await c.call('wait_task',{runId:start.runId,seconds:4});
    assert.equal(pending.status,'needs_attention');
    const respond=optionId=>c.call('respond_to_permission',{runId:start.runId,permissionId:pending.pendingPermissions[0].id,optionId},{allowError:true});
    assert.equal((await respond('always')).isError,true);
    if(permissionMode==='read-only')assert.equal((await respond('once')).isError,true);
    const decision=permissionMode==='workspace-write'?'once':'reject';
    await respond(decision);assert.equal((await finished(c,start.runId)).output,decision);
  }
  const [read,write]=(await c.records()).filter(r=>r.method==='initialize');
  assert.notEqual(read.flags.at(-1),write.flags.at(-1));
  assert.deepEqual(write.policy.permissions.ask,['write_file(*)','command(*)']);
  assert(write.policy.permissions.deny.includes('unsandboxed(*)'));
});

test('Antigravity cancellation stops the native turn and releases the worker',async t=>{
  const c=await setup(t);
  const r=await c.call('start_task',{backend:'agy',workspace:c.workspace,instruction:'SLOW'});
  assert.equal((await c.call('wait_task',{runId:r.runId,seconds:1})).status,'running');
  assert.equal((await c.call('cancel_task',{runId:r.runId})).status,'cancelled');
  const records=await c.records();
  for(const method of ['session/cancel','session/close'])assert(records.some(r=>r.method===method));
});

test('a missing agy executable leaves DeepSeek usable and never reroutes an agy task',async t=>{
  const c=await setup(t,{SEEKWING_AGY_COMMAND:'/missing/agy'});
  const bad=await c.call('doctor',{backend:'agy'},{allowError:true});
  assert.equal(bad.isError,true);assert.match(bad.content[0].text,/SEEKWING_AGY_COMMAND/);
  assert.equal((await c.call('doctor',{backend:'deepseek'})).backend,'deepseek');
});
