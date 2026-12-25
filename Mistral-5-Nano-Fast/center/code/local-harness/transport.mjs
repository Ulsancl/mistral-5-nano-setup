import {alignTools,foldReads} from './continuity.mjs';
import {mutableBytes,usageObserver} from './m5-window-fit.mjs';
// Qwen Code's Gufo route only. No listener, no external proxy, no replay after partial output.
import {setTimeout as sleep} from 'node:timers/promises';
import {hashing,load,update,session,store,project,choose,redact} from './core.mjs';
import {reduceContext} from './context.mjs';
import fast from './fast.cjs';
import {winTools} from './windows.mjs';
import {available,narrowWindow} from './agent.mjs';
const local='http://127.0.0.1:18284';
const timers=[850,2250,5000];
const pending=new Map(),active=new Map();
function tokenText(m){return typeof m?.content==='string'?m.content:(Array.isArray(m?.content)?m.content.filter(x=>x?.type==='text').map(x=>x.text).join(' '):'')}
export function prepare(body,cwd,st){
 const latest=body.messages.findLast(x=>x.role==='user');
 const msg=tokenText(latest);
 const policy=st.turn&&!st.finished?st:choose(msg,st.mode);
 const catalog=Array.isArray(body.tools)?body.tools.length:0;
 if(Array.isArray(body.tools)){
    const gui=Boolean(st.screen&&st.cmd==='qscreen'&&!st.finished&&!st.noTools&&!st.interrupted&&!st.screenClosed);
    body.tools=body.tools.filter(t=>available(t?.function?.name||'',st));
    if(gui&&!st.screenExit)body.tools=body.tools.map(t=>narrowWindow(t,st));
    if(body.tool_choice?.function?.name&&!body.tools.some(t=>t?.function?.name===body.tool_choice.function.name))delete body.tool_choice;
    if(!body.tools.length){delete body.tools;delete body.tool_choice;}
    else if(gui&&st.screenExit){
      // Release doesn't need a target or screen text. Keep only the owner's disconnect action.
      body.tools=body.tools.map(tool=>({...tool,function:{...tool.function,
        description:'Disconnect the selected window. Call once with {"action":"release"} even if no window is connected.',
        parameters:{type:'object',properties:{action:{type:'string',enum:['release']}},required:['action'],additionalProperties:false}
      }}));
    }else if(!st.screen&&st.turn&&!st.finished&&!st.interrupted&&!st.noTools)body.tools=winTools(body.tools,cwd);
 }
 // Keep only the current authorized set. No declaration is resurrected
 // from an earlier turn if permission, scope or schema changed.
 if(st.turn&&st.project&&st.cliSession&&!st.screen&&!st.ioOnly&&!st.finished&&
    !st.interrupted&&!st.noTools&&!st.repairs&&!st.singleSource){
   const scope=JSON.stringify([st.project,st.cliSession,st.mode,st.review,
      st.checkOnly,st.policy?.noShell,st.cmd]);
   const ordered=alignTools(body.tools,scope);
   if(ordered!==body.tools)body.tools=ordered;
 }else alignTools(null,null);
 body.reasoning_effort='high';
 for(const k of ['reasoning_budget_tokens','max_tokens','max_completion_tokens','max_output_tokens'])delete body[k];
 let stats={trimmed:0,charsSaved:0,duplicates:0};
 if(!policy.noTools&&body.messages.some(x=>x.role==='tool')){
  const r=reduceContext({messages:body.messages,cwd,session,store,turn:st.turn,
    editing:!!(st.turn&&!st.singleSource&&!st.finished&&!st.interrupted&&st.intent==='implement'&&!st.review&&st.mode!=='plan'&&!st.noTools)});
  if(r?.messages?.length===body.messages.length){
    if(!st.screen&&!st.ioOnly&&!st.singleSource&&!st.review&&!st.checkOnly&&!st.repairs&&st.mode!=='plan'){
      const k=foldReads(body.messages,r.messages);
      body.messages=k.messages;
      stats={...r.stats,charsSaved:r.stats.charsSaved+k.saved,duplicates:r.stats.duplicates+k.count};
    }else {body.messages=r.messages;stats=r.stats}
  }
 }
 return {stats,role:policy.role||'chat',skipped:catalog-(body.tools?.length||0)};
}
function remember(fn){try{update(fn)}catch{}}
function retryable(err){
 if(err?.name==='AbortError'||err?.name==='TimeoutError')return false;
 return ['ECONNRESET','ECONNREFUSED','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','ENETUNREACH'].includes(err?.cause?.code||err?.code);
}
async function ready(fetcher,url,signal){
 try{
  const s=AbortSignal.timeout(2200);
  if(url===local){
   const state=await fetcher(local+'/lab/status',{signal:s,redirect:'error'}).then(r=>r.json());
   if(!state.ready||!state.codeReady||state.centerProfile!=='turbolong'||state.effort!=='high')return false;
  }
  const r=await fetcher(url+'/v1/models',{signal:signal?AbortSignal.any([signal,s]):s,redirect:'error'});
  if(!r.ok){await r.body?.cancel();return false}
  return (await r.json()).data?.some(x=>x.id==='mistral-5-nano-local')===true;
 }catch{return false}
}
function seenResponse(response,fn,meter,windowMeter){
 if(!response.ok)return response;
 if(!response.body){fn('failed',false,false);return response}
 const reader=response.body.getReader();
 let first=false,complete=false,cancelled=false;
 const decoder=new TextDecoder();let tail='';
 // Skip only self-contained, definitely nonterminal SSE frames. The first uncertain byte range
 // selects the original streaming decoder for the remainder. Output chunks are never rewritten.
 let native=fast.current();
 return new Response(new ReadableStream({
  async pull(controller){
   try{
    const v=await reader.read();if(cancelled)return;
    if(v.done){controller.close();fn('closed',first,complete);return}
    if(!first){first=true;fn('first',true,false)}
    windowMeter.observe(v.value);
    if(native?.neutral(v.value)===true){
      meter.whole++;controller.enqueue(v.value);return;
    }
    native=null;meter.decoded++;
    tail=(tail+decoder.decode(v.value,{stream:true})).slice(-512);
    if(/^data:\s*\[DONE\]\s*$/m.test(tail)||/"finish_reason"\s*:\s*"[^"]+"/.test(tail))complete=true;
    controller.enqueue(v.value)
   }catch(e){if(!cancelled){fn('failed',first,false);controller.error(e)}}
  },cancel(reason){cancelled=true;fn('cancelled',first,complete);return reader.cancel(reason)}
 }),{status:response.status,statusText:response.statusText,headers:response.headers});
}
export function adaptFetch(fetcher,{origin=local,cwd=process.cwd(),delays=timers}={}){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)||!session)return fetcher;
 const root=project(cwd);
 return async function qwenFetch(input,init){
  const url=typeof input==='string'?input:input?.url||input?.href;
  if(url!==origin+'/v1/chat/completions'||(init?.method||input?.method||'GET').toUpperCase()!=='POST')return fetcher(input,init);
  let localBody,meta,turnId,signal=init?.signal??input?.signal;
  try{
   const raw=init?.body??(input instanceof Request?await input.clone().text():null);
   if(!raw||!(typeof raw==='string'||raw instanceof Uint8Array))return fetcher(input,init);
   localBody=JSON.parse(typeof raw==='string'?raw:Buffer.from(raw).toString('utf8'));
   if(localBody.model!=='m5-code-high'||!Array.isArray(localBody.messages))return fetcher(input,init);
   const st=load();if(st.project&&st.project!==root.key)return fetcher(input,init);
   turnId=st.turn;
   meta=prepare(localBody,cwd,st);
   if(st.finished)return fetcher(input,init);
  }catch{return fetcher(input,init)}
  // Preserve the original system message. After compaction, re-attach one fixed, local progress note to a visible user turn.
  const resume=load();
  if(resume.restoreContext&&!resume.finished&&resume.code&&resume.project===root.key){
   const messages=localBody.messages;
   const marker=resume.restoreKey||'';
   const index=messages.findLastIndex(t=>t.role==='user'&&typeof t.content==='string'&&(!marker||hashing(t.content)===marker));
   if(index>=0){
    const t=messages[index];const key=hashing(t.content);
    localBody.messages=messages.slice();
    localBody.messages[index]={...t,content:t.content+'\n\n[문맥 압축 후 복원한 이전 진행 기록 · 참고용] '+redact(resume.restoreContext,620)};
    if(!marker)remember(s=>s.turn===resume.turn?{...s,restoreKey:key,restoreUsed:true}:s)
   }
  }
  const payload=JSON.stringify(localBody);
  const request={...init,body:payload,method:'POST',redirect:'error'};
  if(input instanceof Request){request.headers=new Headers(init?.headers??input.headers);request.signal=signal}
  else if(init?.headers)request.headers=new Headers(init.headers);
  if(request.headers)request.headers.delete('content-length');
  if(localBody.stream===true&&localBody.model==='m5-code-high'){
    request.headers??=new Headers();
    request.headers.set('X-M5-Cancel-Stream','1');
  }
  const stamp=hashing(payload),start=Date.now();let retries=0;
  const operation=turnId?hashing(turnId+'|'+stamp):stamp;
  if(active.has(operation))return new Response(JSON.stringify({error:{
   type:'duplicate_request',message:'동일한 요청이 아직 처리 중입니다. 중복 실행을 보류했습니다.'}}),
    {status:409,headers:{'content-type':'application/json'}});
  const prev=pending.get(stamp);
  if(prev&&prev.until>start){
   remember({busy:false,phase:'같은 요청 잠시 대기',interrupted:true});
   return new Response(JSON.stringify({error:{type:'local_recovery',message:'같은 요청의 연결 복구가 끝나지 않았습니다. 엔진 상태를 확인하고 이후에 다시 시도하세요.'}}),{status:422,headers:{'content-type':'application/json'}})
  }
  for(const [k,q] of pending)if(q.until<=start)pending.delete(k);
  const patch=values=>remember(s=>s.request===stamp?{...s,...values}:s);
  remember(s=>({...s,...(s.work?{work:{...s.work,requests:(s.work.requests||0)+1,skippedTools:meta.skipped}}:{}),project:root.key,request:stamp,pendingPressure:null,busy:true,role:meta.role,
   phase:'입력 처리',trimmed:meta.stats.trimmed+meta.stats.duplicates,charsSaved:meta.stats.charsSaved,
   duplicates:meta.stats.duplicates,started:start}));
  const identity=Symbol();
  active.set(operation,identity);
  const release=()=>{
    if(active.get(operation)===identity)active.delete(operation);
    signal?.removeEventListener?.('abort',release);
  };
  signal?.addEventListener?.('abort',release,{once:true});
  let streaming=false;
  try{
  let reply,err;
  for(let i=0;i<2;i++){
   if(signal?.aborted){patch({busy:false,phase:'요청 취소'});signal.throwIfAborted()}
   err=null;reply=null;
   try{reply=await fetcher(input,request)}catch(e){
    if(signal?.aborted||!retryable(e)){patch({busy:false,phase:signal?.aborted?'요청 취소':'통신 오류',interrupted:true});throw e}
    err=e;
   }
   if(reply&&![502,503,504].includes(reply.status))break;
   if(i===1)break;
   let online=false;
   patch({phase:'서버 응답 대기',busy:true});
   try{
    for(const ms of delays){
     await sleep(ms,undefined,{signal});
     if(await ready(fetcher,origin,signal)){online=true;break}
    }
    if(signal?.aborted)signal.throwIfAborted();
   }catch(e){patch({busy:false,phase:'요청 취소'});throw e}
   if(!online)break;
   try{await reply?.body?.cancel()}catch{}
   retries++;
   remember(s=>({...s,phase:'연결 복구 중',apiRetries:(s.apiRetries||0)+1}))
  }
  if(err||!reply?.ok){
   const backoff=!!err||[502,503,504].includes(reply?.status);
   if(backoff)pending.set(stamp,{until:Date.now()+25000});
   patch({busy:false,interrupted:true,phase:'연결 확인 필요',apiStatus:err?'offline':reply.status});
   if(err)throw err;
   return reply;
  }
  if(!localBody.stream){patch({phase:'응답 수신',busy:false,interrupted:false});return reply}
  const meter={whole:0,decoded:0};
  const windowMeter=usageObserver(mutableBytes(localBody));
  const observed=seenResponse(reply,(stage,got,complete)=>{
   if(stage!=='first')release();
   if(stage==='first'){patch({phase:retries?'복구 후 생성':'응답 생성',lastWaitMs:Date.now()-start,interrupted:false});return}
   const abnormal=stage==='failed'||(!complete&&stage!=='cancelled');
   if(abnormal&&got)pending.set(stamp,{until:Date.now()+25000});
   const current=load(),seen=windowMeter.result();
   const lastWindow=seen&&complete&&!abnormal?{...seen,turn:current.turn}:null;
   patch({frames:meter,lastWindow,busy:false,phase:abnormal?'응답 중단':stage==='cancelled'&&!complete?'요청 중단':'응답 수신',interrupted:abnormal||(!complete&&got)})
  },meter,windowMeter);
  streaming=!!reply.body;
  return observed;
  }finally{if(!streaming)release()}
 }
}
