// Build a bounded local graph from text supplied by this session's verified reads.
// Imports are matched to the observed file list only. No module resolver, config loader or project execution.
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const app=path.dirname(fileURLToPath(import.meta.url));
const py=path.join(process.env.LOCALAPPDATA||'','AtomicChat-Qwen4','coding-tools','python','python.exe');
const ts=path.join(app,'symbols.cjs');
const cache=new Map();let cacheSize=0;
const norm=s=>process.platform==='win32'?s.toLowerCase():s;
const pyFile=f=>/\.pyi?$/i.test(f);
const safeWord=s=>typeof s==='string'&&/^[\w.\p{L}$]{1,90}$/u.test(s)&&!/(?:password|secret|token_|key_[a-z0-9]{11,})/i.test(s);
const pagePath=f=>/\.html?$/i.test(f);
function runWorker(kind,rows){
 return new Promise((resolve,reject)=>{
  const program=kind==='ts'?process.execPath:py;
  const args=kind==='ts'?['--max-old-space-size=384',ts]:['-I','-B','-S','-X','utf8',path.join(app,'structure.py')];
  const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR};
  const p=spawn(program,args,{cwd:app,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,env,timeout:12000});
  const parts=[];let bytes=0;
  p.stdout.on('data',b=>{bytes+=b.length;if(bytes<=3000000)parts.push(b)});
  p.once('error',reject);
  p.stdin.on('error',()=>{});
  p.once('close',rc=>{
    if(rc!==0||bytes>3000000){reject(Error('parse failed'));return}
    try{
      const result=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(!Array.isArray(result)||result.length!==rows.length)throw Error('parser result count');
      resolve(result)
    }catch{reject(Error('parse failed'))}
  });
  p.stdin.end(JSON.stringify(rows.map(r=>({name:r.name,text:r.text}))));
 });
}
function remember(key,facts){
 const n=JSON.stringify(facts).length;
 if(n>524288)return;
 while(cache.size&&(cache.size>=48||cacheSize+n>2000000)){
  const oldest=cache.keys().next().value;
  cacheSize-=cache.get(oldest).n;cache.delete(oldest)
 }
 cache.set(key,{n,facts});cacheSize+=n;
}
async function load(rows){
 const misses={ts:[],py:[]};let hits=0;
 for(const r of rows){
   const key=createHash('sha256').update(r.name+'\0'+r.hash).digest('hex');
   r.key=key;
   if(cache.has(key)){r.facts=cache.get(key).facts;hits++}
   else misses[pyFile(r.name)||pagePath(r.name)?'py':'ts'].push(r)
 }
 await Promise.all(Object.entries(misses).map(async ([kind,list])=>{
   if(!list.length)return;
   const docs=await runWorker(kind,list);
   for(let i=0;i<list.length;i++){list[i].facts=docs[i];remember(list[i].key,docs[i])}
 }));
 return hits;
}
function pathsFor(file,dep){
 if(!dep||dep.length>144||/[\\:\x00-\x1f]/.test(dep))return [];
 const dir=path.posix.dirname(file);
 if(pyFile(file)){
  const dots=dep.match(/^\.+/)?.[0].length||0;
  const id=dep.slice(dots).replaceAll('.','/');
  const root=dots?path.posix.join(dir,'../'.repeat(dots-1),id):id;
  const keys=[root,...(!dots?['src/'+id,path.posix.join(dir,id)]:[])];
  return keys.flatMap(f=>[f+'.py',f+'.pyi',f+'/__init__.py']);
 }
 if(!/^\.{1,2}\//.test(dep))return [];
 const key=path.posix.join(dir,dep);
 const base=key.replace(/\.([cm]?)jsx?$/i,'.$1ts');
 const exts=['.js','.ts','.jsx','.tsx','.cjs','.mjs','.mts','.cts','.json'];
 return [key,base,base+'x',...exts.map(s=>key+s),...exts.map(s=>key+'/index'+s)];
}
function graph(rows){
 const present=new Map(rows.map(r=>[norm(r.name),r.name]));
 const edges=[],seen=new Set();
 for(const f of rows)for(const [dep,line]of f.facts.deps||[]){
  if(typeof dep!=='string')continue;
  const to=pathsFor(f.name,dep).map(k=>present.get(norm(k))).find(Boolean);
  const edge=f.name+'\0'+to;
  if(to&&to!==f.name&&!seen.has(edge)){
   edges.push([f.name,line,to]);seen.add(edge)
  }
 }
 return edges;
}
function output(rows,kind,query,hits){
 const docs=rows.map(r=>r.name);
 const bad=rows.filter(r=>r.facts.partial||r.facts.parseErrors).map(r=>r.name);
 const meta={scope:'현재 요청에서 확인한 파일만 분석. 정적 관찰이며 동적 호출과 누락된 파일은 확인할 수 없음.',files:docs,incomplete:bad,cacheHits:hits};
 if(kind==='m5_html'){
  const issues=rows.flatMap(r=>r.facts.issues.map(([code,line])=>[r.name,line,code]));
  return {...meta,scope:'정적 마크업 점검. 실제 렌더링·링크 접속·접근성 인증은 수행하지 않음.',elements:rows.reduce((n,r)=>n+r.facts.elements,0),count:issues.length,issues:issues.slice(0,42),truncated:issues.length>42||!!bad.length};
 }
 const deps=graph(rows);
 if(kind==='m5_impact'){
  const root=query.target;
  if(!present(rows,root))throw Error('target missing');
  const depth=new Map([[root,0]]),queue=[root];
  for(const n of queue)for(const [from,,to]of deps){
   if(to!==n||depth.has(from))continue;
   depth.set(from,depth.get(n)+1);queue.push(from);
  }
  const reached=deps.filter(([a,,b])=>depth.has(a)&&depth.has(b));
  return {...meta,base:root,direct:queue.filter(f=>depth.get(f)===1),indirect:queue.filter(f=>depth.get(f)>1),reviewTests:queue.filter(f=>/(?:^|\/)(?:tests?|__tests__|specs?)(?:\/|$)|(?:^|\/)test_|[._-](?:spec|test)\./i.test(f)),imports:reached.slice(0,44),truncated:reached.length>44};
 }
 const focus=query.symbol||'',match=s=>safeWord(s)&&(!focus||s===focus||s.split('.').at(-1)===focus);
 const defs=rows.flatMap(r=>r.facts.defs.filter(d=>match(d[0])).map(([label,n,k])=>[r.name,n,label,k]));
 const calls=rows.flatMap(r=>r.facts.calls.filter(c=>match(c[0])&&safeWord(c[2])).map(([callee,n,owner])=>[r.name,n,owner,callee]));
 return {...meta,format:'imports=[파일,행,대상], definitions=[파일,행,이름,종류], calls=[파일,행,호출자,호출명]. 호출명은 구문상 이름.',imports:deps.slice(0,34),definitions:defs.slice(0,42),calls:calls.slice(0,44),truncated:defs.length>42||calls.length>44||deps.length>34};
}
function present(rows,raw){return rows.some(r=>r.name===raw)}
export async function analyze(rows,kind,args){
 if(!['m5_map','m5_impact','m5_html'].includes(kind)||!rows.length||rows.length>20)throw Error('unsupported');
 const docs=rows.map(f=>({...f}));
 if(docs.reduce((n,r)=>n+Buffer.byteLength(r.text),0)>6*1024*1024)throw Error('too large');
 const hits=await load(docs);
 return output(docs,kind,args,hits);
}
