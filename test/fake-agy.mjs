#!/usr/bin/env node
// ACP fixture built from the CLI's wire shapes. No network or actual model.
import { createInterface } from 'node:readline';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const flags = process.argv.slice(2);
const home = flags[flags.indexOf('--gemini-dir')+1];
const settings = path.join(home,'antigravity-cli','settings.json');
const fixture = process.env.SEEKWING_TEST_AGY;
const send = payload => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...payload})+'\n');
const answer = (id,result) => send({id,result});
const fail = (id,message,code=-32602) => send({id,error:{code,message}});
let sessionId, state, prompt;
let authenticated = false;
const file = () => path.join(home,sessionId + '.json');
const options = () => [
  ['model', state.model, ['neon-test','carbon-test']],
  ['thought_level',state.thought_level,['low','high']],
  ['mode',state.mode,['default','auto','plan']],
].map(([id,currentValue,values])=>({id,category:id,type:'select',name:id,currentValue,options:values.map(value=>({name:value,value}))}));
const update = update => send({method:'session/update',params:{sessionId,update}});
function finish(text,stopReason='end_turn') {
  if(!prompt)return;
  if(text) update({sessionUpdate:'agent_message_chunk',content:{type:'text',text}});
  answer(prompt.id,{stopReason});prompt=undefined;
}
process.stdin.on('end',()=>process.exit(0));
createInterface({input:process.stdin}).on('line',async line=>{
  const {id,method,params={},result}=JSON.parse(line);
  try {
    if (id==='approval' && !method) return finish(result.outcome.optionId ?? result.outcome.outcome);
    const trace = {method, configId:params.configId, methodId:params.methodId};
    if (method==='initialize') Object.assign(trace,{flags,policy:JSON.parse(await readFile(settings,'utf8')),
      hasOtherKeys:!!(process.env.DEEPSEEK_API_KEY || process.env.XAI_API_KEY),hasGemini:!!process.env.GEMINI_API_KEY});
    if (method==='authenticate') trace.fields=Object.keys(params);
    await appendFile(process.env.SEEKWING_AGY_TRACE, JSON.stringify(trace)+'\n');
    switch(method) {
      case 'initialize':
        return answer(id,{protocolVersion:1,agentInfo:{name:fixture==='wrong'?'Unexpected Agent':'Antigravity ACP Server',version:'fixture'},
          agentCapabilities:{sessionCapabilities:fixture==='old'?{}:{resume:{},close:{}}},
          authMethods:['oauth-personal','gemini-api-key','agent-platform'].map(id=>({id,name:id}))});
      case 'authenticate': authenticated=true;return answer(id,{});
      case 'session/new':
      case 'session/resume': {
        if(fixture==='logged-out'||(fixture==='key-required'&&!authenticated))return fail(id,'Authentication required',-32000);
        sessionId=params.sessionId || randomUUID();
        state=method==='session/new'?{mode:'auto',model:'neon-test',thought_level:'high',turns:0}:JSON.parse(await readFile(file(),'utf8'));
        await writeFile(file(),JSON.stringify(state));
        return answer(id,{sessionId:fixture==='bad-resume'&&params.sessionId?'wrong':sessionId,configOptions:options()});
      }
      case 'session/set_config_option': {
        const {configId:key,value}=params;
        if(!options().find(o=>o.id===key)?.options.some(opt=>opt.value===value))return fail(id,'Invalid native option');
        if(!(fixture==='ignored-mode'&&key==='mode'||fixture==='ignored-model'&&key==='model'))state[key]=value;
        if(fixture==='drift'&&key==='thought_level')state.mode='auto';
        if(fixture==='policy-change')await writeFile(settings,'{}');
        await writeFile(file(),JSON.stringify(state));
        update({sessionUpdate:'config_option_update',configOptions:options()});
        return answer(id,{configOptions:options()});
      }
      case 'session/prompt': {
        prompt={id};state.turns++;await writeFile(file(),JSON.stringify(state));
        if(state.mode!=='default')return fail(id,'Unsafe mode');
        const text=params.prompt[0].text;
        update({sessionUpdate:'tool_call',toolCallId:'test-edit',title:'Test file',kind:'edit',status:'in_progress'});
        if(text.includes('ASK'))return send({id:'approval',method:'session/request_permission',params:{
          sessionId,toolCall:{toolCallId:'test-edit',kind:'edit'},options:[
            {optionId:'once',name:'Once',kind:'allow_once'},{optionId:'reject',name:'Reject',kind:'reject_once'},
            {optionId:'always',name:'Always',kind:'allow_always'}]}});
        if(text.includes('SLOW'))return;
        update({sessionUpdate:'tool_call_update',toolCallId:'test-edit',status:'completed'});
        return finish([state.model,state.thought_level,state.turns].join(' '));
      }
      case 'session/cancel': return finish('','cancelled');
      case 'session/close': return answer(id,{});
      default: return fail(id,'Unexpected method');
    }
  }catch(error){fail(id,String(error))}
});
