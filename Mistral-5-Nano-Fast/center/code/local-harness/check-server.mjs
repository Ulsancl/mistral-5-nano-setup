// Local stdio MCP, no network listener. Only already observed, unchanged inputs of this turn can be checked.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {project,load,update,session,store,home,fileFacts,hashing} from './core.mjs';
import {parameters,batchKey,checkedFiles,permitted as available,scopeInput} from './analysis-route.mjs';
const descriptor={name:'m5_check',title:'M5 · 소스와 설정 구문 검사',description:'Static syntax check only. First read the requested files with read_file in this turn. Send one list of their exact project-relative paths. Does not run project code, tests or commands from the user. Reports checked files and diagnostic locations.',inputSchema:{type:'object',properties:{files:{type:'array',items:{type:'string'},minItems:1,maxItems:20,description:'Exact project-relative files already read, e.g. ["src/app.js","settings.json"]. Omit to check all supported files observed this turn.'}},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
const fileList={...descriptor.inputSchema.properties.files,description:'Optional list of previously read project-relative paths. Omit to analyze all supported, visible inputs.'};
function analysis(name,title,description,more={},required=[]){
 return {name,title,description,inputSchema:{type:'object',properties:{files:fileList,...more},required,additionalProperties:false},annotations:descriptor.annotations}
}
const catalog=[descriptor,
 analysis('m5_map','M5 · 함수와 모듈','Parse JS/TS/JSX/TSX or Python files read this turn. Return definitions, call sites and local imports with line numbers. Not runtime execution.',{symbol:{type:'string',description:'Optional simple function or method name to focus on.'}}),
 analysis('m5_impact','M5 · 변경 영향','Find direct and transitive local importers of target and related tests among JS/TS or Python files already read in this turn. Does not scan other files.',{target:{type:'string',description:'Required exact observed project-relative source path.'}},['target']),
 analysis('m5_html','M5 · 정적 HTML','Check the HTML files read this turn for duplicate ids, broken labels and internal references, missing alt text and unnamed controls. No scripts or network. Returns issue line numbers.')];
function response(message,isError=false){return {content:[{type:'text',text:message}],isError}}
const fail=msg=>response(msg,true);
const supported=new Set(['2025-11-25','2025-06-18','2025-03-26','2024-11-05']);
const recent=new Map();
function inputs(st,p,names,kind){
 const pool=checkedFiles(st,kind);
 const selected=names.length?names:pool.map(r=>r.file);
 if(!selected.length||selected.length>20)return null;
 const rows=[];
 for(const raw of selected){
  const prior=pool.find(x=>x.file===raw);
  if(!prior)return null;
  const fresh=fileFacts(p.root,prior.file);
  if(!fresh||fresh.large||fresh.hash!==prior.hash||fresh.hash==='missing')return null;
  rows.push([prior.file,prior.hash]);
 }
 return rows;
}
async function check(params){
 if(!session||store.toLowerCase()!==path.join(home,'state').toLowerCase()||!catalog.some(t=>t.name===params?.name))return fail('확인된 M5 세션이 필요합니다.');
 const kind=params.name, query=parameters(params.arguments??{},kind);
 if(!query)return fail('이번 요청에서 읽은 파일을 프로젝트 상대 경로 배열로 지정하세요.');
 const files=query.files;
 const p=project(process.cwd());let allowed=false;
 if(p.root.startsWith('\\\\')||p.root===path.parse(p.root).root)return fail('로컬 작업 폴더에서만 사용할 수 있습니다.');
 const st=update(s=>{
  const key=batchKey(s.turn,query,kind);const tok=s.checkPermits?.[key];
  if(!s.turn||s.project!==p.key||s.noTools||s.mode==='plan'||!available(kind,s)||!scopeInput(s,kind,query)||!tok||!Number.isFinite(tok.until)||tok.until<Date.now())return s;
  allowed=true;
  const permits={...s.checkPermits};delete permits[key];return {...s,checkPermits:permits};
 });
 if(!allowed)return fail('이번 요청의 확인된 검사 호출만 허용됩니다. 다른 경로로 재실행하지 마세요.');
 const list=inputs(st,p,files,kind);
 if(!list)return fail('파일이 바뀌었거나 현재 읽기 기록과 다릅니다. 필요한 파일만 read_file로 먼저 확인하세요.');
 const key=hashing(JSON.stringify([p.key,session,st.turn,list,kind,query]));
 const again=recent.get(key);
 let report=again;
 if(!report&&kind!=='m5_check'){
  const {analyze}=await import('./structure.mjs');
  const rows=[];
  for(const [name,digest]of list){
    const f=fileFacts(p.root,name,true);
    if(!f||f.hash!==digest||typeof f.text!=='string')return fail('분석 직전에 파일이 변경되었습니다. 최신 버전을 읽으세요.');
    rows.push({name,text:f.text,hash:f.hash});
  }
  try{report=await analyze(rows,kind,query)}
  catch{return fail('분석이 완료되지 않았습니다. 입력 형식이나 범위를 확인하세요.')}
 }else if(!report){
  const {verify}=await import('./verify.mjs');
  const result=await verify({cwd:p.root,store,files:list.map(a=>a[0]),allowTests:false});
  if(result.ran||!['static','fail'].includes(result.status))return fail(result.summary||'확인 불가. 검사하지 않은 항목을 성공으로 처리하지 마세요.');
  if(result.files.length!==list.length)return fail('지원되는 입력만 지정하세요. 일부 검사 결과를 전체 성공으로 처리하지 마세요.');
  report={status:result.status,summary:result.summary,files:result.files,executedTests:false};
 }
 const a=load();
 if(a.turn!==st.turn||a.project!==p.key||!available(kind,a)||JSON.stringify(inputs(a,p,files,kind))!==JSON.stringify(list))return fail('검사 중 입력 또는 작업이 변경되었습니다. 이전 결과를 사용하지 마세요.');
 if(!again){recent.clear();recent.set(key,report)}
 return response(JSON.stringify({...report,cacheHit:!!again}));
}
function send(id,body){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...body})+'\n')}
async function main(){
 const reader=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of reader){
  let q;
  if(Buffer.byteLength(line)>65536){send(null,{error:{code:-32600,message:'Message too large'}});continue}
  try{q=JSON.parse(line)}catch{send(null,{error:{code:-32700,message:'Parse error'}});continue}
  if(!q||typeof q!=='object'||Array.isArray(q)||q.jsonrpc!=='2.0'){send(null,{error:{code:-32600,message:'Invalid request'}});continue}
  if(!Object.hasOwn(q,'id'))continue;
  const {id,method,params}=q;
  try{
   if(method==='initialize')send(id,{result:{protocolVersion:supported.has(params?.protocolVersion)?params.protocolVersion:'2025-06-18',capabilities:{tools:{listChanged:false}},serverInfo:{name:'m5checks',version:'1.0.0'}}});
   else if(method==='ping')send(id,{result:{}});
   else if(method==='tools/list')send(id,{result:{tools:catalog}});
   else if(method==='tools/call')send(id,{result:await check(params)});
   else send(id,{error:{code:-32601,message:'Method not found'}});
  }catch{send(id,{error:{code:-32603,message:'Local check unavailable'}})}
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.exitCode=1});

