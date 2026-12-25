// The local server can inspect only confirmed files within the active Qwen session.
import {hashing} from './core.mjs';
const types={
 m5_check:/\.(?:pyi?|[mc]?[jt]s|tsx|java|jsonl?|ndjson|toml)$/i,
 m5_map:/\.(?:pyi?|[mc]?[jt]s|[jt]sx)$/i,
 m5_impact:/\.(?:pyi?|[mc]?[jt]s|[jt]sx)$/i,
 m5_html:/\.html?$/i
};
export function localName(name){
 const t=String(name||'').replace(/^mcp__m5checks__/,'');
 return Object.hasOwn(types,t)?t:''
}
export function routes(st,cmd,q){
 if(st.screen||st.noTools||st.mode==='plan'||st.structureDisabled||st.checkOnly)return [];
 if(cmd==='m5-check')return st.checkDisabled?[]:['m5_check'];
 if(cmd==='m5-trace')return ['m5_map'];
 if(cmd==='m5-impact')return ['m5_impact','m5_map'];
 if(cmd==='m5-page')return ['m5_html'];
 if(cmd&&cmd!=='m5-debug')return [];
 const list=[];
 const html=/(?:\.html?\b|마크업|\bhtml\b)/i.test(q);
 const source=/\.(?:pyi?|[mc]?[jt]s|tsx|java|jsonl?|ndjson|toml)\b|\b(?:python|javascript|typescript|java|JSON|TOML)\b|자바스크립트|파이썬/i.test(q);
 if(st.checkAsked&&!st.checkDisabled&&(!html||source))list.push('m5_check');
 if(/(?:영향\s*(?:범위|받|분석|관계)|의존\s*파일|역의존|연쇄\s*영향|impact analysis|affected (?:files|modules|tests)|reverse depend)/i.test(q))list.push('m5_impact');
 if(/(?:(?:모듈|코드|함수|파일|심볼|클래스|메서드|호출)\s*(?:정의|목록|참조|구조|관계|경로|의존성)|호출\s*(?:스택|경로|관계|그래프|자|하는\s*함수)|심볼|함수별|call (?:graph|chain)|outline (?:the )?(?:code|module)|symbol (?:map|list|reference))/i.test(q))list.push('m5_map');
 if(html&&/(?:접근성|라벨|레이블|중복|앵커|대체\s*텍스트|정적|점검|검사|확인|검토|aria|accessibility|broken|labels?|anchors?)/i.test(q))list.push('m5_html');
 return list;
}
export function permitted(name,st){
 return !!(!st.screen&&!st.noTools&&!st.checkOnly&&!st.structureDisabled&&(localName(name)!=='m5_check'||!st.checkDisabled)&&!st.interrupted&&!st.finished&&!st.repairs&&st.mode!=='plan'&&st.routes?.includes(localName(name)));
}
function valid(file,kind){
 return typeof file==='string'&&file.length>0&&file.length<=240&&types[kind]?.test(file)&&!/[<>:*?"|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(file)&&!file.split(/[\\/]/).some(x=>!x||x==='.'||x==='..'||/[ .]$/.test(x))
}
export function checkedFiles(st,name='m5_check'){
 const kind=localName(name);
 return (st.read||[]).filter(r=>valid(r?.file,kind)&&!r.large&&/^[a-f0-9]{64}$/.test(r.hash||''));
}
export function parameters(raw,name='m5_check'){
 const kind=localName(name);
 if(!kind||!raw||Array.isArray(raw)||typeof raw!=='object')return null;
 const keys=kind==='m5_map'?['files','symbol']:kind==='m5_impact'?['files','target']:['files'];
 if(Object.keys(raw).some(k=>!keys.includes(k)))return null;
 const data={files:[]};
 if('files'in raw){
  if(!Array.isArray(raw.files)||!raw.files.length||raw.files.length>20||!raw.files.every(f=>valid(f,kind)))return null;
  data.files=[...new Set(raw.files.map(f=>f.replaceAll('\\','/')))];
 }
 if(kind==='m5_map'&&'symbol'in raw){
   if(typeof raw.symbol!=='string'||!/^[$_\p{L}][\p{L}\p{N}$_.]{0,83}$/u.test(raw.symbol))return null;
   data.symbol=raw.symbol
 }
 if(kind==='m5_impact'){
   if(!valid(raw.target,kind))return null;
   data.target=raw.target.replaceAll('\\','/');
   if(data.files.length&&!data.files.includes(data.target))return null;
 }
 return data;
}
export const batchKey=(turn,params,name)=>hashing(JSON.stringify([turn,localName(name),params]));
export function checkInput(raw){return parameters(raw)?.files??null}
export function scopeInput(st,name,params){
 const pool=checkedFiles(st,name);
 if(!pool.length)return false;
 const valid=f=>pool.some(r=>r.file===f);
 return params.files.every(valid)&&(!params.target||valid(params.target));
}

