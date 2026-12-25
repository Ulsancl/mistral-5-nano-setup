const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

const home = path.join(__dirname, "state");
const logPath = path.resolve(__dirname, "../../logs/fast.log");

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return {}; }
}

function saveState(file, data) {
  const temp = file + "." + process.pid + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(data), "utf8");
    fs.renameSync(temp, file);
  } catch {
    try { fs.unlinkSync(temp); } catch {}
  }
}

// Decode only matching complete lines. Sessions have ASCII identifiers; keep the full reader for all other cases.
function* usageLines(buffer,end,id){
 const indexes=end>=32768&&/^[\w-]{1,100}$/.test(id||'')?fastRecords(buffer.subarray(0,end),Buffer.from(id)):null;
 if(indexes){
  for(let j=0;j<indexes.length;j+=2)yield buffer.toString('utf8',indexes[j],indexes[j+1]);
 }else{
  for(const line of buffer.toString('utf8',0,end).split('\n'))if(line.includes(id))yield line;
 }
}
function fastRecords(data,needle){
 try{return require('./local-harness/fast.cjs').matching(data,needle)}catch{return null}
}
function sessionUsage(input, state) {
  const context = input.context_window || {};
  const models = Object.values(input.metrics?.models || {});
  const fallback = {
    input: context.total_input_tokens || 0,
    output: context.total_output_tokens || 0,
    cached: models.reduce((sum, m) => sum + (m.tokens?.cached || 0), 0),
  };
  const dir = path.join(home, "usage");
  try {
    const names = fs.readdirSync(dir).filter(n => /^token-usage-\d{4}-\d\d\.jsonl$/.test(n)).sort();
    const usage = state.usage?.recent ? state.usage : { input: 0, output: 0, cached: 0, offsets: {}, recent: [] };
    for (const name of names) {
      const file = path.join(dir, name);
      const start = usage.offsets[name] || 0;
      const size = fs.statSync(file).size;
      if (size < start) {
        delete state.usage;
        return sessionUsage(input, state);
      }
      if (size === start) continue;
      const fd = fs.openSync(file, "r");
      let buffer;
      try {
        buffer = Buffer.alloc(size - start);
        buffer = buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, start));
      } finally { fs.closeSync(fd); }
      const end = buffer.lastIndexOf(10) + 1;
      for (const line of usageLines(buffer,end,input.session_id)) {
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        if (row.sessionId !== input.session_id) continue;
        usage.input += row.inputTokens || 0;
        usage.output += row.outputTokens || 0;
        usage.cached += row.cachedTokens || 0;
        if (row.source === "main" && row.outputTokens > 0) {
          usage.latest = { input: row.inputTokens, output: row.outputTokens, model: row.model, thinking: row.thoughtsTokens, time: Date.parse(row.timestamp) };
          usage.recent.push(usage.latest);
          if (usage.recent.length > 5) usage.recent.shift();
        }
      }
      usage.offsets[name] = start + end;
    }
    state.usage = usage;
    if (usage.input + usage.output > 0) return usage;
  } catch {}
  return fallback;
}

// Scan newest complete HTTP records first. Keep at most one partial record across reads.
// Health polls and unrelated log messages never enter the returned data.
function* chatEvents(fs,file,limit=Infinity) {
 let fd;
 const mark=Buffer.from('method=POST path=/v1/chat/completions ');
 try{
   fd=fs.openSync(file,'r');
   let offset=fs.fstatSync(fd).size,spill=Buffer.alloc(0);
   const floor=Math.max(0,offset-limit);
   while(offset>floor){
     const n=Math.min(262144,offset-floor);
     offset-=n;
     const part=Buffer.allocUnsafe(n);
     if(fs.readSync(fd,part,0,n,offset)!==n)return;
     const data=spill.length?Buffer.concat([part,spill]):part;
     const first=offset===0?0:data.indexOf(10)+1;
     if(!first&&offset!==0){
       // A record larger than one block cannot be an ordinary completion summary.
       spill=Buffer.alloc(0);continue;
     }
     const last=data.lastIndexOf(10);
     const indexes=last-first>=131072?fastRecords(data.subarray(first,last+1),mark):null;
     if(indexes){
       for(let j=indexes.length-2;j>=0;j-=2){
         const from=first+indexes[j],until=first+indexes[j+1];
         if(until-from>65536)continue;
         const l=data.toString('utf8',from,until);
         if(l.includes('event=completed ')||l.includes('event=received '))yield l;
       }
     }
     let index=last;
     while(!indexes&&index>first){
       const at=data.lastIndexOf(mark,index-1);
       if(at<first)break;
       const from=data.lastIndexOf(10,at)+1,until=data.indexOf(10,at);
       if(until>=at&&until-from<=65536){
          const l=data.toString('utf8',from,until);
          if(l.includes('event=completed ')||l.includes('event=received '))yield l;
       }
       index=from;
     }
     spill=first<=65536?Buffer.from(data.subarray(0,first)):Buffer.alloc(0);
   }
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}
function gufoLog(backfill,source=logPath) {
  const lines=[];
  try{
   for(const line of chatEvents(fs,source,backfill?2097152:49152)){
     lines.push(line);
     if(lines.length>=(backfill?1200:30))break;
   }
  }catch{}
  return lines;
}

// Fast path for the status line. Long-running sessions may have gaps or other clients in the log.
// Require a full time window AND one match per sample, otherwise use the full historical range.
function readRates(recent, previous, source=logPath) {
  if (!recent.length) return [];
  const tail=gufoLog(false,source);
  const oldest=Date.parse((tail.at(-1)||'').slice(0,19).replace(' ','T')+'+09:00');
  const times=recent.filter(r=>!previous.some(p=>p.time===r.time&&p.tokens>0&&p.ttft>=0&&p.elapsed>0)).map(r=>r.time);
  if(!times.length)return recentRates([],recent,previous);
  if(Number.isFinite(oldest) && oldest<=Math.min(...times)-15000) {
    const sample=recentRates(tail,recent,previous);
    if(sample.length===recent.length) return sample;
  }
  return recentRates(gufoLog(true,source),recent,previous);
}
function recentRates(lines, recent, previous) {
  const samples = [];
  const taken = new Set();
  for (const record of recent.slice().reverse()) {
    const saved = previous.find(item => item.time === record.time);
    if (saved && saved.tokens > 0 && saved.ttft >= 0 && saved.elapsed > 0) {
      samples.push(saved);
      taken.add(saved.request);
      continue;
    }
    let closest = 15000;
    let best;
    for (const line of lines) {
      if (!line.includes("event=completed") || !line.includes("status=200 ") ||
          !line.includes("outcome=completed ") || !line.includes(" prompt_tokens=" + record.input + " ") ||
          !line.includes(" generated_tokens=" + record.output + " ")) continue;
      const timestamp = Date.parse(line.slice(0, 19).replace(" ", "T") + "+09:00");
      const delta = Math.abs(timestamp - record.time);
      if (!(delta < closest)) continue;
      const fields = Object.fromEntries([...line.matchAll(/(\w+)=([^\s]+)/g)].map(m => [m[1], m[2]]));
      const request = timestamp + "-" + fields.request;
      if (taken.has(request) || !(Number(fields.decode_tps) > 0)) continue;
      // Gufo's draft counters also include tokens copied from the prompt.
      const proposed = Number(fields.draft_proposed) - Number(fields.lookup_proposed || 0);
      const accepted = Number(fields.draft_accepted) - Number(fields.lookup_accepted || 0);
      const hit = proposed > 0 && accepted >= 0 && accepted <= proposed ? 100 * accepted / proposed : null;
      best = { time: record.time, request, speed: Number(fields.decode_tps), hit,
        tokens: Number(fields.generated_tokens), ttft: Number(fields.ttft_ms),
        elapsed: Number(fields.duration_ms), cached: Number(fields.cached_tokens) };
      closest = delta;
    }
    if (best) {
      samples.push(best);
      taken.add(best.request);
    }
  }
  return samples;
}

function get(route){
 return new Promise(resolve=>{
   const request=http.get("http://127.0.0.1:18284/"+route,{agent:false},r=>{
     let buf="";
     r.on("data",b=>{buf+=b;if(buf.length>3000000)request.destroy()});
     r.on("end",()=>{try{resolve(r.statusCode===200?JSON.parse(buf):null)}catch{resolve(null)}});
     r.on("error",()=>resolve(null));
     r.on("aborted",()=>resolve(null));
   });
   request.setTimeout(450,()=>request.destroy());request.on("error",()=>resolve(null));
 });
}
const num=x=>Math.max(0,Number(x)||0);
const fmt=x=>Math.round(num(x)).toLocaleString('en-US');
function render(input,usage,rates,status,slot,env=process.env){
 const width=Number(env.M5_COLUMNS||env.COLUMNS)||78;
 const model=status?.model==="mistral-5-nano-local";
 const ctx=input.context_window||{};
 const limit=num(slot?.n_ctx)||num(ctx.context_window_size)||1048576;
 const last=rates.find(x=>x.time===usage.latest?.time);
 const n=num(slot?.next_token?.[0]?.n_decoded),ms=num(slot?.predicted_ms);
 const inputSize=num(slot?.n_prompt_tokens)||num(usage.latest?.input)||num(ctx.current_usage);
 const used=inputSize+(slot?n:num(usage.latest?.output));
 // /slots reports fresh prefill rows separately from restored rows.
 const processed=num(slot?.n_prompt_tokens_processed),preMs=num(slot?.prompt_ms);
 const prefill=slot&&!n&&preMs>0&&processed>0&&processed<=inputSize;
 const filled=Math.min(inputSize,processed+num(slot?.n_prompt_tokens_cache));
 const waiting=model&&status?.ready?num(status.admission?.waiting):0;
 const phase=slot?(n?"생성 중":prefill?"입력 "+Math.floor(100*filled/inputSize)+"%":"입력 처리"):!model?"연결 끊김":!status.ready?"준비 중":status.active?"처리 중":"대기";
 const rate=prefill?fmt(1000*processed/preMs):slot?(ms>0&&n>0?(n*1000/ms).toFixed(1):"..."):last?last.speed.toFixed(1):"--";
 const label=prefill?"입력 TPS ":slot?"서버 TPS ":last?"직전 TPS ":"TPS ";
 const pct=(used*100/limit).toFixed(1);
 const cache=slot?num(slot.n_prompt_tokens_cache):last?.cached;
 const ratio=cache!=null&&inputSize?(100*cache/inputSize).toFixed(1)+"%":"--";
 const mode=env.M5_APPROVAL==="yolo"?"시작 YOLO":"";
 const sid=env.Q4H_SESSION;
 const st=/^[\w-]{8,80}$/.test(sid||'')?readJson(path.join(__dirname,'local-harness','state','sessions',sid+'.json')):{};
 const test={pass:'검사 통과',static:'정적 검사',fail:'검사 실패',skipped:'검사 생략',blocked:'검사 보류',error:'검사 오류'}[st.tests];
 const auth=({plan:'검토 전용',default:'일반 승인',yolo:'YOLO'})[st.mode||env.Q4H_MODE]||mode;
 const stage=(st.phase||'').replace(/[^가-힣a-zA-Z0-9 ·]/g,'').slice(0,14);
 const info=[label+rate,st.screen?'M5 화면 · HIGH':(model&&['Halo2','Halo3'].includes(status?.engineTag)?'M5 HIGH · '+status.engineTag:'M5 HIGH · v2'),auth,slot?phase:stage||phase].filter(Boolean);
 const length=s=>Array.from(s).reduce((a,c)=>a+(c.charCodeAt(0)>255?2:1),0);
 function fit(row,extra){if(extra&&length([...row,extra].join(' · '))<width-4)row.push(extra)}
 if(waiting)fit(info,'서버 대기 '+fmt(waiting)+'건');
 if(slot&&stage&&stage!=='응답 생성'&&!(prefill&&stage==='입력 처리'))fit(info,stage);
 if(st.evidence==='failed'&&!st.ran)fit(info,'실행 실패 신호');
 if(st.evidence==='observed'&&!st.ran)fit(info,'검증 명령 실행');
 if(st.followup)fit(info,'마무리 점검');
 if(test&&test!==stage)fit(info,test);
 if(st.repairs)fit(info,'수정 '+st.repairs);
 if(st.apiRetries)fit(info,'복구 '+st.apiRetries);
 if(st.trimmed)fit(info,'축약 '+st.trimmed);
 if(st.work?.skill||st.work?.skillDirect)fit(info,'스킬 '+(st.work.skill+st.work.skillDirect));
 if(st.work?.mcp)fit(info,'MCP '+st.work.mcp);
 if(st.toolCalls)fit(info,'도구 '+st.toolCalls);
 const stats=[(slot&&width>=68?"서버 Ctx ":"Ctx ")+fmt(used)+" / "+fmt(limit)+" ("+pct+"%)","Cache "+ratio];
 if(width>=80)fit(stats,"남음 "+fmt(Math.max(0,limit-used)));
 if(width>=68&&last&&!slot)fit(info,"TTFT "+(last.ttft/1000).toFixed(2)+"s");
 if(width>=92&&rates.length===5)fit(info,"R5 "+(rates.reduce((s,r)=>s+r.tokens,0)/rates.reduce((s,r)=>s+r.tokens/r.speed,0)).toFixed(1));
 if(st.charsSaved)fit(stats,'절약 '+fmt(st.charsSaved)+'자');
 while(info.length>2&&length(info.join(' · '))>=width-2)info.pop();
 if(width<60)stats.length=1;
 if(width<46){info.length=2;stats[0]="Ctx "+fmt(used)+"/"+fmt(limit)+" "+pct+"%"}
 return info.join(" · ")+"\n"+stats.join(" · ");
}
async function main(){
 const input=JSON.parse(fs.readFileSync(0,"utf8").replace(/^\uFEFF/,""));
 const id=input.session_id;
 if(!/^[\w-]{1,100}$/.test(id||""))throw Error("session");
 const file=path.join(home,".meter-"+id+".json");
 const state=readJson(file),before=JSON.stringify(state);
 const usage=sessionUsage(input,state);
 const now=Date.now();
 const poll=await get("lab/status");
 let live=null;
 if(poll?.ready&&(poll.active===1||poll.admission?.serving===true)&&poll.mode==="fast"&&poll.model==="mistral-5-nano-local"&&poll.context===1048576){
   const slots=await get("slots");
   if(Array.isArray(slots)) live=slots.find(s=>s.is_processing&&s.model===poll.model);
 }
 if(usage.latest&&(state.latest!==usage.latest.time||(!state.rates?.length&&now-(state.check||0)>15000))){
    state.rates=readRates(usage.recent||[],state.rates||[]);
    state.latest=usage.latest.time;state.check=now;
 }
 if(before!==JSON.stringify(state))saveState(file,state);
 console.log(render(input,usage,state.rates||[],poll,live));
}
if(require.main===module)main().catch(()=>console.log("M5 HIGH · TPS --\nCtx -- / 1,048,576"));
module.exports={render,sessionUsage,recentRates,gufoLog, readRates};