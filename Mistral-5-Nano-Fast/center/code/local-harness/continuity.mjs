// Prefix-friendly transforms. No content is kept outside the current payload.
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x,'utf16le').digest('hex');
const types=new Set(['list_directory','glob','grep_search','read_file','search_file_content']);
const raw=/빠짐없이|재확인|다시.{0,9}(?:읽|검사|봐|보여|확인)|원문|전문|그대로|다시\s*(읽|검색|확인|보여)|전체\s*(내용|출력|코드|파일)|생략하지|다\s*보여|verbatim|entire|full (?:text|file|output)|re-?read|read again|untruncated/i;
const failed=/\[일부 발췌\]|부분 생략|결과 일부|일부 생략|truncated|omitted|권한 거부|실패|\[error\]|(?:^|\n)\s*(?:Error|Failed|Warning|Traceback|permission denied|warning|no such file|ENOTDIR|EACCES|ENOENT)\b|\x00|data:image\/|<tool_error>|<system-reminder>|(?:^\[.*생략\])/im;
const txt=c=>typeof c==='string'?c:Array.isArray(c)&&c.length===1&&c[0]?.type==='text'&&typeof c[0].text==='string'?c[0].text:null;
function fingerprint(call){
 const f=call?.function;
 if(!f||!types.has(f.name)||call.type&&call.type!=='function')return null;
 let args=f.arguments;
 if(typeof args==='string'){
  if(args.length>8192)return null;
  try{args=JSON.parse(args)}catch{return null}
 }
 if(!args||typeof args!=='object'||Array.isArray(args)||['offset','limit','pages','page','line','start_line','end_line'].some(k=>args[k]!=null))return null;
 if((f.name==='read_file'&&!args.file_path)||((f.name==='glob'||f.name.includes('search'))&&!args.pattern))return null;
 return hash(JSON.stringify([f.name,Object.keys(args).sort().map(k=>[k,args[k]])]));
}
// Only collapse an exact duplicate of a complete result still present in the
// transmitted prefix. Never skip a tool invocation or a new/changed result.
export function foldReads(original,wire){
 const ids=new Set(),bad=new Set(),available=new Map(),pending=new Map();
 let output=null,saved=0,count=0,turn=0,strict=true;
 for(const m of original){
  if(m?.role!=='assistant'||!Array.isArray(m.tool_calls))continue;
  for(const t of m.tool_calls)if(t?.id){if(ids.has(t.id))bad.add(t.id);ids.add(t.id)}
 }
 for(let j=0;j<wire.length;j++){
  const m=wire[j];if(!m)continue;
  if(m.role==='system'||m.role==='developer'){available.clear();pending.clear();continue}
  if(m.role==='user'){
   const t=txt(m.content);strict=!t||raw.test(t)||t.length>16384;
   if(strict||pending.size||/(?:검증|검사|비교|최신|바뀌|reload|re-check|verify|compare)/i.test(t))available.clear();
   pending.clear();turn++;continue;
  }
  if(m.role==='assistant'){
   if(pending.size)available.clear();
   pending.clear();
   if(!Array.isArray(m.tool_calls)||!m.tool_calls.length)continue;
   if(strict||!m.tool_calls.every(t=>types.has(t.function?.name))||raw.test(txt(m.content)||'')){available.clear();continue}
   for(const c of m.tool_calls){
    if(!c.id||bad.has(c.id))continue;
    const key=fingerprint(c);
    if(key)pending.set(c.id,{name:c.function.name,key});
   }
   continue;
  }
  if(m.role!=='tool')continue;
  const info=pending.get(m.tool_call_id);pending.delete(m.tool_call_id);
  if(!info){available.clear();continue}
  const {key,name}=info;
  const t=txt(m.content);
  if(m.error||m.error_type||m.is_error||m.isError||m.status&&m.status!=='success'||m.name&&m.name!==name||
     !t||t.length<900||t.length>1048576||t!==txt(original[j]?.content)||failed.test(t)||/^\s*(?:[{\[]|Showing lines )/i.test(t)){
     available.delete(key);continue;
  }
  const prev=available.get(key);
  if(prev&&turn-prev.turn<=3&&j-prev.index<64&&txt(wire[prev.index]?.content)===t){
   const brief='[동일 결과] '+name+' 호출의 인수와 내용이 '+(j-prev.index)+'개 메시지 전의 전체 결과와 같습니다. 원문이 필요하면 범위를 지정하세요.';
   if(!output)output=wire.slice();
   output[j]={...m,content:typeof m.content==='string'?brief:[{...m.content[0],text:brief}]};
   count++;saved+=t.length-brief.length;
  }else available.set(key,{index:j,turn});
 }
 return {messages:output||wire,saved,count};
}
// MCP discovery order can vary while a terminal stays open. Re-order only
// declarations already granted on this request. Store fingerprints, never
// tool bodies, credentials, arguments, or approval decisions.
let ordering=null;
export function alignTools(tools,owner){
 if(!owner||!Array.isArray(tools)||tools.length<2||tools.length>256){ordering=null;return tools}
 const signatures=[],seen=new Set();let size=0;
 for(const t of tools){
  const name=t?.function?.name;
  if(!name||typeof name!=='string'||seen.has(name)){ordering=null;return tools}
  seen.add(name);
  const payload=JSON.stringify(t);
  if((size+=payload.length)>512*1024){ordering=null;return tools}
  signatures.push(hash(payload));
 }
 const current=new Map(signatures.map((s,i)=>[s,i]));
 if(ordering&&ordering.owner===owner&&ordering.signatures.length===signatures.length&&
    ordering.signatures.every(s=>current.has(s))){
  if(signatures.every((s,i)=>s===ordering.signatures[i]))return tools;
  return ordering.signatures.map(s=>tools[current.get(s)]);
 }
 ordering={owner,signatures};return tools;
}
