// Imported only by Start-QwenCode.ps1, scoped to this launcher and its Windows CLI child.
import path from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readdirSync} from 'node:fs';
const env=process.env,script=path.resolve(process.argv[1]||'').toLowerCase();
const install=path.join(process.env.LOCALAPPDATA,'AtomicChat-Qwen4','agent','qwen-code');
const target=path.join(install,'app').toLowerCase();
const active=!!env.Q4H_SESSION && /^[a-z0-9_-]{8,80}$/i.test(env.Q4H_SESSION);
if(active&&script===path.join(target,'cli-entry.js')){
 env.Q4H_PRIOR_NODE=env.NODE_OPTIONS||'';
 env.NODE_OPTIONS=[env.Q4H_PRIOR_NODE,'--import='+import.meta.url].filter(Boolean).join(' ');
}else if(active&&script===path.join(target,'cli.js')){
 // Only local planning and post-edit checks may take longer than the CLI's
 // 60s message timeout. Do not change permission or tool execution handling.
 const prefix=pathToFileURL(path.join(install,'app','chunks')+path.sep).href;
 const needle='async request(request,responseType,timeoutMs=6e4,signal){const correlationId=';
 registerHooks({load(url,context,next){
  const r=next(url,context);
  if(!url.startsWith(prefix)||!url.endsWith('/chunk-C64ROE7T.js')||r.format!=='module')return r;
  const text=typeof r.source==='string'?r.source:Buffer.from(r.source).toString('utf8');
  if(text.split(needle).length!==2)return r;
  const change='if(request?.type==="hook-execution-request" && responseType==="hook-execution-response" && ["UserPromptSubmit","UserPromptExpansion","Stop"].includes(request.eventName) && timeoutMs===60000) timeoutMs=375000;';
  return {...r,source:text.replace(needle,needle.replace('{const','{'+change+'const'))};
 }});
 if(env.QWEN_CODE_NO_RELAUNCH){
  if(env.Q4H_PRIOR_NODE)env.NODE_OPTIONS=env.Q4H_PRIOR_NODE;else delete env.NODE_OPTIONS;
  delete env.Q4H_PRIOR_NODE;
 }
 try{
  const {adaptFetch}=await import('./transport.mjs');
  const endpoint=env.QWEN_HOME!==path.join(install,'state')&&env.Q4H_FIXTURE==='offline'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(env.Q4H_FIXTURE_ORIGIN||'')?env.Q4H_FIXTURE_ORIGIN:'http://127.0.0.1:18284';
  // Qwen Code 0.29.9 passes a bundled undici transport explicitly to the SDK.
  // Decorate its function only in this one CLI process, without modifying the vendor package.
  const chunks=path.join(install,'app','chunks');
  const names=readdirSync(chunks).filter(n=>/^undici-[\w-]+\.js$/.test(n));
  if(names.length!==1)throw Error('unexpected provider');
  const client=(await import(pathToFileURL(path.join(chunks,names[0])).href)).default;
  if(typeof client?.fetch!=='function')throw Error('transport unavailable');
  client.fetch=adaptFetch(client.fetch.bind(client),{origin:endpoint});
 }catch(e){process.stderr.write('M5 Code 로컬 최적화 모듈을 읽지 못해 기존 연결을 사용합니다.\n')}
}