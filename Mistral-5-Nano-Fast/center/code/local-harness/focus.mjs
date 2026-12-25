// Project facts and explicit user constraints. Never execute a project to discover its layout.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
const target=String.raw`(?:테스트|테스트\s*파일|테스트\s*코드|문서\s*파일|빌드\s*산출물|출력물|생성물|README|(?:레거시|샘플|예제|PC|모바일|데스크톱|데스크탑|웹|백엔드|프론트엔드|서버|클라이언트|앱|안드로이드|iOS|UI|desktop|mobile|frontend|backend|server|client|android)(?:\s*쪽)?|generated\s+files?|tests?|test\s+files?|[a-zA-Z0-9_.가-힣/-]+\.(?:py|ts|js|jsx|tsx|mjs|cjs|json|css|html|md|java|go|rs|vue|cpp)|(?:src|dist|build|docs|tests?|vendor|generated|legacy|archive|docker|config|public|assets|fixtures|examples|data|out|exports|bin|scripts|lib|packages)/?)`;
const noWrite=/(?:수정|편집|변경|패치|삭제|건드리|건들|바꾸|손대|고치)(?:하|시키)?지\s*(?:마|말)|(?:손대지|손\s*대지)\s*(?:마|말)|(?:수정|편집|변경|삭제)(?:은|는)?\s*(?:금지|하지\s*(?:마|말))|(?:그대로\s*(?:두|놔두|유지)|그대로\s*둬)/;
const named=new RegExp('(?:^|[\\s,;:])(?:기존\\s*|원래\\s*)?[\u0060"\\x27]?('+target+')[\u0060"\\x27]?(?:은|는|을|를|만|쪽은|쪽을|도)?\\s*(?:(?:파일|폴더|디렉터리|파일들)(?:도|은|는|을|를)?)?\\s*(?:절대\\s*|직접\\s*|따로\\s*|일절\\s*)?(?:'+noWrite.source+')','igu');
const namedEn=new RegExp("\\b(?:do not|don't|never)\\s+(?:edit|touch|change|modify|delete|rewrite)\\s+(?:the\\s+)?(?:existing\\s+)?[\u0060\"']?("+target+")(?=[\\s.,:;\u0060\"']|$)",'igu');
const wants=/(?:손봐|되도록|(?:동작하|가져오|불러오|실행되|돌아가|작동하|유지되|표시되|처리되|적용되|저장되|지워지|잘리[지]?|생기지\s*않|깨지지\s*않|멈추지\s*않|중복되지\s*않|되)게\s*해(?:줘|주|봐|주세요)|고쳐|고치고|고치되|수정해|수정하|해결해|추가해|붙여|반영해|개선해|적용해|구현해|만들어|바꿔|바꾸고|정리해|맞춰|넣어|되게|나오게|보이게|동작하게|살려|없애|없도록|처리해|진행해|완성해|하도록\s*해|되도록\s*해|(?:작업|수정|개선|개발|변경|패치|구현)(?:하고|해서)\s*(?:실행|검증|확인|테스트)|(?:파일|모듈|코드|폴더|소스)(?:에서|에|로|을|를|도|만)?\s*(?:이어서\s*)?작업(?:해|하고|해서|하자)|(?:추가|수정|교체|설정|정렬|변경|반영|연동|처리|저장|표시)할\s*수\s*있게\s*해(?:\s*줘|주세요|봐)|(?:패치|수정|추가|구현|개선|복구|적용|개발|리팩터링|리팩토링|교체|변경|수리|통합|업데이트|검증까지)\s*(?:해\s*(?:줘|주|봐)|부탁)|고쳐\s*주|fix\b|implement\b|please\s+(?:add|update|create|make|change|patch)\b)/iu;
const readIntent=/(?:(?:수정|편집|작업|변경)(?:은|는|을|를)?\s*(?:그만|중단|멈춰|멈추)|읽기\s*전용|검토만|설명만|분석만|원인만|의견만|계획만|방법만|제안만|확인만|알려만|진단만|조사만|리뷰만|원인.{0,15}만\s*알려|(?:수정|편집|변경|패치)(?:은|는|을|를)?\s*(?:없이|금지|하지\s*(?:마|말))|(?:바꾸|건들|손대|만들)지\s*(?:마|말)|(?:구현|적용|작업|개발)(?:은|는|을|를)?\s*(?:하지\s*(?:마|말)|금지)|(?:말로|답변으로|채팅으로)만\s*(?:알려|제시|설명|보여)|\b(?:don't|do not)\s+(?:touch|alter|write|modify|change)\b|일단\s*(?:중지|멈춰)|\b(?:read.only|review.only|no edits?|just explain|only explain|plan only)\b)/i;
const objPath=/^[\w.가-힣/-]+\.[\w]{1,8}$/u;
const isTest=f=>/(?:^|\/)(?:__tests__|tests?|specs?)(?:\/|$)|(?:^|\/)(?:test_[^/]+|(?:tests?|specs?|conftest|[^/]+[._-](?:tests?|specs?))\.[a-z0-9]+)$/.test(f);
function tag(s){
 const n=s.trim().toLowerCase();
 if(/^(?:테스트|tests?\b)/i.test(n)&&!objPath.test(n))return '@test';
 if(/^(?:문서\s*파일|docs\/?)$/.test(n))return '@docs';
 if(/^(?:빌드\s*산출물|출력물|생성물|generated files?)$/.test(n))return '@generated';
 const part=n.replace(/\s*쪽$/,'');
 const alias={'레거시':'legacy','샘플':'@sample','예제':'@example','pc':'desktop','데스크톱':'desktop','데스크탑':'desktop','모바일':'mobile','웹':'web','백엔드':'backend','프론트엔드':'frontend','서버':'server','클라이언트':'client','앱':'app','안드로이드':'android','readme':'readme.md'};
 if(Object.hasOwn(alias,part))return alias[part];
 if(part!==n)return part;
 return n.replace(/^\.\//,'').replace(/\/$/,'');
}
function matches(n,f){
 if(n==='@manual')return /(?:^|\/)(?:docs?|manuals?|guides?|documentation|문서)\/|(?:^|\/)(?:readme|license|changelog|guide|manual)(?:$|[._-])|\.(?:mdx?|rst|adoc|rtf|txt|pdf|docx?|hwp[x]?|odt)$/iu.test(f);
 if(n==='@cases')return isTest(f)||/(?:^|[\/._-])(?:test(?:s|data)?|test[_-]?data|fixtures?|__fixtures__|specs?|snapshots?|__snapshots__|samples?|examples?|cases?|goldens?|mock[s]?|inputs?|datasets?|data|seeds?|테스트|예제|샘플|픽스처)(?=[._\/-]|$)|\.(?:csv|ndjson|jsonl|parquet|tsv|xlsx?|db|sqlite3?|snap)$/iu.test(f);
 if(n==='@sample')return /(?:^|\/)samples?(?:\/|$)/.test(f);
 if(n==='@example')return /(?:^|\/)examples?(?:\/|$)/.test(f);
 if(n==='@test')return isTest(f)||/test\.java$/.test(f);
 if(n==='@docs')return /(?:^|\/)docs\/|\.md$/.test(f);
 if(n==='@generated')return /(?:^|\/)(dist|build|generated|exports|out)\//.test(f);
 if(n==='desktop'&&f.split('/').includes('pc'))return true;
 return n.includes('/')?(f===n||f.startsWith(n+'/')):f.split('/').includes(n);
}
// Recognise action verbs in polite Korean instructions. Quoted examples
// do not make a review an implementation task. File exclusions are still
// collected by scopeOf, then checked on every tool request.
function requestsWork(text){
 if(wants.test(text))return true;
 const prose=text.replace(/(?:"[^"\n]*"|'[^'\n]*'|“[^”\n]*”|‘[^’\n]*’|\x60[^\x60\n]*\x60)/gu,' ');
 if(/(?:검토|리뷰|번역|설명|인용|분석|요약|검사|확인|평가)(?:만|을?\s*해서)?\s*(?:하(?:세요|십시오)|해\s*주세요)\s*[.。!]?\s*$/u.test(prose))return false;
 return /(?:추가|수정|변경|구현|개선|반영|교체|작성|패치|저장|생성|통합|개발|적용|리팩터링|리팩토링)\s*하(?:세요|십시오)(?:[.。!]|\s*$)/u.test(prose);
}

export function scopeOf(text){
 const forbidden=new Set();
 const take=(whole,t)=>{forbidden.add(tag(t));return ' '};
 const original=text.replaceAll('\\','/');
 let command=original;
 // Separate clearly enumerated reference restrictions from a positive
 // source edit. Keep the rest (including independent no-edit orders) intact.
 const refs=/(?:^|[\s,;:])(?:기존\s*|원래\s*)?(문서(?:\s*파일)?|테스트\s*(?:데이터|자료|픽스처|케이스|입력|샘플))(?:와|과|하고|\s*및\s*|\s*,\s*)\s*(문서(?:\s*파일)?|테스트\s*(?:데이터|자료|픽스처|케이스|입력|샘플))(?:은|는|을|를|도)?\s*(?:절대\s*|모두\s*|둘\s*다\s*)?(?:수정하|변경하|삭제하|고치|건드리|손대|바꾸)지\s*(?:마세요|말아\s*줘|말고|마)(?=[\s,.!?。]|$)/gu;
 const edits=original.replace(/"[^"\n]*"|'[^'\n]*'|“[^”\n]*”|‘[^’\n]*’|\x60[^\x60\n]*\x60/gu,' ');
 const explicit=/(?:코드|소스|로직|모듈|화면|프로그램|함수|쿼리|설정|오류|버그|\bSQL\b|\.[cm]?[jt]sx?\b|\.py\b)[^?.!\n]{0,50}(?:고쳐|고치고|수정(?:해|하고|하되)|변경(?:해|하고)|패치해|정상화해|구현해|개선해|복구해|바꿔)/iu;
 const permitted=explicit.test(edits)&&!/(?:번역|인용|요약|가정|설명만|방법만|읽기\s*전용|검토만|분석만|하지\s*마는|[?？])/u.test(edits);
 if(permitted&&original.length<12000){
   command=original.replace(refs,(part,a,b)=>{
    if(a.startsWith('문서')===b.startsWith('문서'))return part;
    forbidden.add('@manual');forbidden.add('@cases');
    return ' ';
   });
 }
 const natural=command.replace(/(?:설명|검토|분석|계획|말|제안|진단|확인)만\s*(?:하|해주|해\s*주|내놓|세우)지\s*(?:말고|말아|마)/g,' ');
 // Joint exclusions are constraints on two named paths, not a ban on all edits.
 const pair=new RegExp('(?:^|[\\s,;:])(?:기존\\s*)?('+target+')(?:과|와|하고|\\s*및\\s*|[ \\t]*,\\s*)\\s*('+target+')(?:은|는|을|를|만|도)?\\s*(?:각각\\s*|전부\\s*|둘\\s*다\\s*|모두\\s*|절대\\s*)?(?:'+noWrite.source+')','igu');
 let rest=natural.replace(pair,(_,a,b)=>{forbidden.add(tag(a));forbidden.add(tag(b));return ' '}).replace(named,take).replace(namedEn,take);
 // Freeze behavior words without treating them as a project-wide no-edit order.
 rest=rest.replace(/(?:기존\s*)?(?:원본\s*(?:배열|리스트|객체|인스턴스|컬렉션)|입력\s*(?:배열|리스트|객체|순서|인자|파라미터|형식)|정렬\s*순서|기능|동작|호환성|인터페이스|시그니처|디자인|모양|외형|출력\s*형식|레이아웃|스타일|공개\s*API|기존\s*링크|버전|파일명|스키마|구조)(?:은|는|을|를|만)?\s*(?:절대\s*)?(?:수정하|변경하|건드리|고치|바꾸|손대)지\s*(?:말고|마|말)/ig,' ');
 // A named target plus 'leave other files alone' limits that target only.
 if(/[\w.가-힣/-]+\.\w+[\x60"']?(?:\s*파일)?만\s*(?:수정|편집|변경|고쳐|고치|패치|바꿔)/i.test(rest))
   rest=rest.replace(/(?:다른|나머지|그\s*외)(?:\s*파일들?)?(?:은|는|을|를)?\s*(?:절대\s*)?(?:건드리|손대|수정하|변경하|고치)지\s*(?:마|말)/g,' ');
 const creationBan=/(?:(?:신규|새로운|새|추가|다른|별도(?:의)?)\s*)?(?:파일|파일들|폴더|디렉터리)(?:은|는|을|를|도)?\s*(?:(?:따로|더|새로|추가로|별도로|절대)\s*)*(?:(?:만들|추가하|생성하|작성하)지\s*(?:마|말)|(?:생성|추가)(?:은|는)?\s*(?:금지|하지\s*(?:마|말)))|(?:don't|do not|never)\s+(?:create|add|write)\s+(?:(?:any|a|new)\s+)*files?\b/ig;
 const exceptNew=rest.replace(creationBan,' ');
 const noCreate=exceptNew!==rest||/(?:새\s*파일\s*없이|(?:no|without)\s+new\s+files?\b)/i.test(rest);
 rest=exceptNew;
 const keepOld=/(?:기존|원본)\s*(?:파일|소스|코드)(?:들)?(?:은|는|을|를)?\s*(?:절대\s*)?(?:(?:건드리|수정하|바꾸|변경하|덮어쓰|손대)지\s*(?:말고|마|말)|그대로\s*(?:두|놔두|유지))/;
 const createOnly=keepOld.test(natural)&&/(?:새(?:로운)?|신규|별도|복사본|사본|새로)\s*(?:파일|스크립트|모듈|문서|폴더|복사본|사본|버전|예제|샘플)|(?:새로|따로)\s*(?:작성|생성|만들)/.test(natural);
 if(createOnly)rest=rest.replace(keepOld,' ');
 // A behavior constraint on *input data* may accompany an explicit source edit.
 // Keep it in the user text and guard writes to data. All other bans still apply.
 const beforePreserve=rest;
 if(/(?:코드|소스|모듈|클라이언트|백엔드|프론트엔드|서버|애플리케이션|프로그램|컴포넌트|스크립트|[a-z0-9_.-]+\.(?:[cm]?[jt]sx?|py|go|java|rs))(?:(?:의|쪽|안|에서|을|를|이|내|에|만|파일|폴더|내부|버그|오류|함수|로직|수정)|\s){0,16}(?:수정하|수정해|고쳐|고치|개선해|변경해|패치해|구현해)/i.test(rest))
   rest=rest.replace(/(?:원래|원본|기존|입력|사용자(?:의)?)\s*(?:대화(?:\s*기록)?|메시지|게시물|텍스트|레코드|데이터|문자열|본문|원문)(?:은|는|을|를|도)\s*(?:절대\s*)?(?:수정하|변경하|건드리|고치|바꾸|손대)지\s*(?:말고|마|말)/g,' ');
 const preserveInput=rest!==beforePreserve;
 const narrow=command!==original&&explicit.test(rest);
 const scoped=rest!==original&&(narrow||requestsWork(rest)||createOnly);
 const positive=scoped?rest:natural;
 const asking=/(?:하는|할|는|한)\s*(?:방법|절차|방식|법)(?:이|은|을|도)?\s*(?:뭐|무엇|어떻|알려|설명)|(?:하|바꾸|고치)려면.{0,30}(?:어떻|어디|뭐|무엇)|(?:할|칠|볼|줄|될|돌릴|바꿀)\s*수\s*있(?:어|나|을까|나요|어요|습니까|을까요|는지\s*(?:만\s*)?(?:알려|확인)(?:해\s*줘)?)\s*[?？.!]?\s*$/i.test(positive);
 const act=!asking&&!/(?:방법|원인|이유|의견|대안|차이|사용법|어떻게).{0,18}(?:알려|말해|설명|궁금)|(?:번역|요약|설명|평가)해\s*(?:줘|줄래)\s*[.?!]?\s*$/i.test(positive)&&(narrow||requestsWork(positive))&&!readIntent.test(positive)&&!/(?:어떻게|무엇|왜).{0,24}(?:설명|알려|궁금)|(?:하면\s*돼|어때|가능해|있을까|할까|해도\s*돼)\s*[?？]?\s*$/.test(positive);
 const only=[];
 // Explicit postfix restriction, e.g. '코드 수정은 lib/name.js만.'
 const suffix=new RegExp('(?:^|[\\s:;,])(?:수정|편집|패치|변경|고칠\\s*파일|수정\\s*(?:대상|파일))(?:은|는|을|를)?\\s*[:=]?\\s*[\u0060"\\x27]?('+target+')[\u0060"\\x27]?(?:\\s*파일)?(?:만(?:\\s*해(?:줘|주세요))?|(?:로|으로)\\s*한정)(?=\\s*(?:$|[.!?。]|하고\\s))','igu');
 for(const match of positive.matchAll(suffix))only.push(tag(match[1]));
 for(const a of positive.matchAll(new RegExp('(?:^|[\\s,;:])[\u0060"\\x27]?('+target+')[\u0060"\\x27]?(?:\\s*(?:폴더|파일|안에서|내에서))?만\\s*(?:수정|편집|변경|고쳐|고치|패치|바꿔|손봐)','igu'))){
    if(!/[,，]|(?:하고|와|과|및|이랑|랑)\s*$/u.test(positive.slice(Math.max(0,a.index-9),a.index)))only.push(tag(a[1]))
 }
 return {positive,createOnly,noCreate,preserveInput,forbidden:[...forbidden].slice(0,16),only:[...new Set(only)].slice(0,16),act,readOnly:asking||readIntent.test(positive),noShell:narrow||/(?:명령(?:어)?|셸|쉘|터미널|shell|commands?)\s*(?:을|를|도|은|는)?\s*(?:실행|사용)?(?:하)?지\s*(?:마|말)|(?:no shell|do not run commands|without running commands)/i.test(text)};
}
export function reviewNeeded(st,check){
 if(st.noTools||st.followup||st.repairs||['blocked','error'].includes(check.status))return false;
 if(st.hard)return true;
 if(st.files.length<2)return false;
 const count=st.files.filter(f=>!isTest(f.replaceAll('\\','/').toLowerCase())).length;
 // A single source file plus a tested companion spec is one logical change.
 // Still review cross-module edits and changes for which no behavior was exercised.
 return count!==1 || (st.evidence!=='observed'&&!(check.ran&&check.status==='pass')) || !!check.failed;
}
export function protectedPath(policy,filename,cwd){
 if(!filename||typeof filename!=='string')return false;
 const f=path.relative(cwd,path.resolve(cwd,filename)).replaceAll('\\','/').toLowerCase();
 const {forbidden=[],only=[]}=policy||{};
 if(policy?.preserveInput&&(!/\.(?:[cm]?[jt]sx?|pyi?|go|rs|java|kt|cpp|cc|cs|c|h|hpp|vue|html?|css|scss|svelte|rb|php|swift|dart)$/i.test(f)||/(?:^|\/)(?:data|uploads|history|sessions|conversations|archive|exports|messages|backups|user-data)\//.test(f)))return true;
 if(forbidden.includes('@cases')){
   if(!f||f.startsWith('../')||path.isAbsolute(f)||f.includes(':')||/[. ](?:\/|$)/u.test(f))return true;
   if(!/\.(?:[cm]?[jt]sx?|pyi?|go|rs|java|kt|cpp|cc|cs|c|h|hpp|vue|html?|css|scss|svelte|rb|php|swift|dart|sql|toml|ini|ya?ml|json)$/iu.test(f))return true;
   if(/\.json$/i.test(f)&&!/(?:^|\/)(?:package|(?:ts|js)?config|settings|layout|manifest|schema|composer|appsettings)(?:\.[a-z0-9-]+)?\.json$/i.test(f))return true;
   try{
    const fn=path.resolve(cwd,filename);
    const stat=fs.lstatSync(fn);
    if(!stat.isFile()||stat.nlink!==1||fs.realpathSync.native(fn).toLowerCase()!==path.resolve(fs.realpathSync.native(cwd),f).toLowerCase())return true;
   }catch{return true}
 }
 return forbidden.some(k=>matches(k,f))||(only.length>0&&!only.some(k=>matches(k,f)));
}
export function checkPath(policy,i,cwd,created=[]){
 const paths=[i.args.file_path,i.args.filename,i.args.path,i.args.old_path,i.args.new_path];
 if(i.name==='apply_patch')for(const match of String(i.args.patch||i.args.input||'').matchAll(/^\*\*\* (?:Update File|Delete File|Add File|Move to): (.+)$/gm))paths.push(match[1].trim());
 if(policy?.noCreate||policy?.forbidden?.includes('@cases')){
   const targets=paths.filter(f=>typeof f==='string'&&f.trim());
   if(!targets.length||targets.some(raw=>{try{return !fs.lstatSync(path.resolve(cwd,raw)).isFile()}catch{return true}}))return true;
 }
 if(policy?.createOnly){
   const targets=paths.filter(f=>typeof f==='string'&&f.trim());
   if(!targets.length)return true;
   if(targets.some(raw=>{
     const rel=path.relative(cwd,path.resolve(cwd,raw)).replaceAll('\\','/').toLowerCase();
     if(!rel||rel.startsWith('..')||path.isAbsolute(rel))return true;
     if(created.some(x=>x.toLowerCase()===rel))return false;
     try{fs.lstatSync(path.resolve(cwd,raw));return true}catch(e){return e.code!=='ENOENT'}
   }))return true;
 }
 return paths.some(f=>protectedPath(policy,f,cwd));
}
const names=['src','app','lib','packages','backend','frontend','web','api','test','tests','__tests__','spec','e2e','scripts','dist','build','legacy','archive','old','README.md','AGENTS.md','QWEN.md','package.json','pyproject.toml','pytest.ini','Makefile','go.mod','pom.xml','Cargo.toml','gradlew','tsconfig.json','CMakeLists.txt','requirements.txt','pnpm-lock.yaml','package-lock.json','yarn.lock','uv.lock'];
export function projectInfo(cwd){
 const present=names.filter(f=>{try{const e=fs.lstatSync(path.join(cwd,f));return e.isFile()||e.isDirectory()}catch{return false}});
 let scripts=[];
 if(present.includes('package.json'))try{
   const f=path.join(cwd,'package.json'),st=fs.lstatSync(f);
   if(st.isFile()&&st.nlink===1&&st.size<200000){
     const obj=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
     scripts=Object.keys(obj.scripts||{}).filter(k=>/^(?:test|check|lint|typecheck|build)(?::(?:unit|ci|run|check|integration))?$/.test(k));
   }
 }catch{}
 let indicate=present.length?'프로젝트 루트에서 확인한 항목: '+present.slice(0,22).join(', ')+(scripts.length?'. package.json 스크립트명: '+scripts.join(', '):'')+'.':'';
 let git=false;
 for(let dir=cwd;;){
   try{const s=fs.lstatSync(path.join(dir,'.git'));if(s.isFile()||s.isDirectory())git=true}catch{}
   const parent=path.dirname(dir);if(git||dir===parent)break;dir=parent;
 }
 if(!git)indicate+=' 상위 경로에 .git이 없어 변경 확인은 실제 파일과 테스트 결과를 기준으로 하세요.';
 return {indicate,hasTest:scripts.some(s=>/^test/.test(s))||present.some(s=>['test','tests','__tests__','spec','e2e','pytest.ini'].includes(s))};
}

export function shellCheck(i,event,failed){
 if(!['run_shell_command','shell'].includes(i.name))return '';
 const cmd=String(i.args.command||'');
 const chunks=[];let quote='',offset=0;
 for(let i=0;i<cmd.length;i++){
   const ch=cmd[i];
   if(ch.charCodeAt(0)===96||(ch==='\\'&&quote==='"'&&cmd[i+1]==='"')){i++;continue}
   if(quote){if(ch===quote)quote='';continue}
   if(ch==="'"||ch==='"'){quote=ch;continue}
   if(ch===';'||ch==='\n'||(ch==='&'&&cmd[i+1]==='&')){
     chunks.push(cmd.slice(offset,i));if(ch==='&')i++;offset=i+1;
   }
 }
 chunks.push(cmd.slice(offset));
 const parts=chunks.filter(x=>x.trim()).map(x=>{
   const a=x.trim().match(/^(?:&\s*)?(?:"([^"]+)"|'([^']+)'|(\S+))(.*)$/);
   if(!a)return '';
   return (a[1]||a[2]||a[3]).split(/[\\/]/).pop().replace(/\.(exe|cmd)$/i,'')+a[4];
 });
 const test=parts.some(p=>/^(?:(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:test|check|typecheck|build|lint)\b|(?:npx\s+)?(?:vitest|jest|mocha|playwright\s+test|tsc|pytest|mvn\s+test|gradlew?\s+test)\b|(?:node|deno|bun)\s+.*(?:--test\b|(?:test|check|smoke|spec)[^\\/\s]*\.[cm]?[jt]s\b|(?:-e|--eval)\b.*(?:assert|throw|console\.log))|(?:py|python3?)\s+.*(?:(?:-m\s+)?(?:pytest|unittest)\b|(?:test|check|smoke)[^\\/\s]*\.py\b|-c\b.*(?:assert|print\())|(?:cargo|go|dotnet)\s+(?:test|check|build)\b|qflow\s+verify\b|qcheck\b|make\s+(?:test|check)\b)/i.test(p));
 if(!test||i.args.is_background||i.args.run_in_background)return '';
 if(parts.length===1&&/^(?:node\b.*\s(?:-e|--eval)\b|(?:py|python3?)\b.*\s-c\b)/i.test(parts[0])&&!/\b(?:import|require|runpy|readFile|open|from|fetch|vm|spawn|execFile)\b/i.test(parts[0]))return '';
 const staticOnly=parts.every(p=>/^(?:qcheck\b|qflow\s+verify\b|(?:npx\s+)?tsc\b|(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:typecheck|lint|build)\b|(?:cargo|go|dotnet)\s+(?:build|check)\b)/i.test(p));
 const res=event.tool_response;
 const exit=res?.exitCode??res?.exit_code??res?.returncode;
 const body=res?.llmContent??res;
 const text=typeof body==='string'?body:JSON.stringify(body||{});
 const skipped=/^Ran (\d+) tests?\b[^\n]*\r?\n\s*OK \(skipped=\1\)/im.test(text);
 const empty=skipped||(/(?:ℹ|#) tests 0\b|no tests (?:ran|found|collected)|collected 0 items|^Ran 0 tests?\b|^Tests:\s+0 total\b|\b0 passed\b|\[no test files\]\s*$|(?:ℹ|#) (?:skipped|todo) [1-9]|\b[1-9]\d* (?:skipped|pending|deselected|xfailed|todo)\b/im.test(text)&&!/(?:ℹ|#) pass [1-9]|^Ran [1-9]\d* tests?\b|\b[1-9]\d* passed\b|^ok\s+\S+\s+(?:[\d.]+s|\(cached\))/im.test(text));
 const bad=failed||((typeof exit==='number'||typeof exit==='string')&&/^-?\d+$/.test(String(exit).trim())&&Number(exit)!==0)||/exit (?:code|status)\s*[:=]?\s*-?[1-9]|(?:\b[1-9]\d* failed\b|^FAIL\s|^FAILED(?:\s|\(|$)|^not ok |(?:#|ℹ) fail [1-9]|^Tests run:.*(?:Failures|Errors):\s*[1-9]|Error: Command failed|command not found|is not recognized as)/im.test(text);
 // An empty suite is not a passing test, but it cannot invalidate a successful independent check.
 if(empty&&!bad&&!parts.some(s=>/^(?:node|python3?|py)\s+.*(?:-c|-e|--eval)\b.*(?:import|require|from|runpy|open|fetch)\b/.test(s)))return 'empty';
 return bad?'failed':staticOnly?'build':'observed';
}
export function guide(st,pr){
 const a=[];
 if(st.intent==='implement'){
   if(pr.indicate)a.push(pr.indicate);
   a.push('최신 사용자 요청의 동작과 변경 금지 범위부터 구분하세요. 비슷한 이름이 여럿이면 실행 진입점·호출부·기존 사례를 따라 실제 대상만 좁혀 읽고 작업하세요. 기존 동작을 유지하세요.');
   if(st.policy?.preserveInput)a.push('원본 데이터와 사용자 기록은 읽거나 바꾸지 말고 소스 코드만 수정하세요. 검증할 때는 별도 예시 데이터를 사용하세요. 실제 전송·게시·저장 같은 외부 작업은 하지 마세요.');
   if(st.policy?.noCreate)a.push('기존 파일 안에서만 해결하고 새 파일 생성은 피하세요. 추가 파일 없이 가능한 확인 방법을 사용하세요.');
   if(st.policy?.createOnly)a.push('기존 파일을 보존하고 새 파일만 생성하세요. 셸로 덮어쓰지 마세요.');
   if(st.policy?.forbidden?.length||st.policy?.only?.length){
     const common={'@test':'테스트 파일과 폴더','@sample':'샘플','@example':'예제','@generated':'빌드 산출물','@docs':'문서'};
     const names=xs=>xs.filter(s=>typeof s==='string'&&/^[A-Za-z0-9_.@가-힣/-]{1,125}$/.test(s)).map(k=>Object.hasOwn(common,k)?common[k]:k).join(', ');
     const excluded=names(st.policy.forbidden||[]),included=names(st.policy.only||[]);
     if(included)a.push('수정은 지정된 대상에 한정하세요. 허용 범위는 '+included+'입니다.');
     if(excluded)a.push('수정하지 않을 대상은 '+excluded+'입니다. 셸로 변경 범위를 우회하지 마세요.');
     if(st.policy.forbidden?.includes('@test')&&!st.noTests&&!st.policy.noShell)a.push('기존 검사는 유지하고 수정한 동작과 경계값은 새 파일 없이 한 번에 확인하세요. 사용자에게 금지된 명령은 실행하지 마세요.');
   }
   if(st.noTests||st.policy.noShell)a.push('사용자가 금지한 실행은 하지 말고 검증 범위를 밝히세요.');
   else a.push('동작을 바꿨으면 마지막 편집 뒤 해당 사례와 경계값을 기존 테스트나 최소 재현으로 확인하세요. 테스트 명령은 내용을 확인한 뒤 허용 범위 내에서만 실행하세요. 재현 입력과 관찰 결과를 짧게 보고하세요.');
 }
 if(st.intent==='review')a.push('원인과 근거를 먼저 제시하고 사용자가 요청한 범위에서만 점검하세요.');
 return a.join('\n');
}

export function protectShell(policy,command,cwd){
 if(!policy||!command)return false;
 if(policy.forbidden?.includes('@cases'))return true;
 const cmd=String(command);
 const writes=/(?:^|[\s;&|])(?:set-content|add-content|out-file|rm|mv|cp|del|erase|remove-item|move-item|copy-item|rename-item|tee|sed\s+-i|git\s+(?:clean|reset|restore|checkout))\b|(?:>>?|\.writeFile(?:Sync)?\s*\(|\.write_(?:bytes|text)\s*\(|open\(.+?['"](?:w|a))\s*/i;
 if(!writes.test(cmd))return false;
 if(policy.createOnly||policy.noCreate||policy.preserveInput){
   // Don't interpret comparison operators or arrows inside inline assertions as file redirection.
   const bare=cmd.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g,'');
   if(writes.test(bare)||/(?:\.write(?:File(?:Sync)?|_text|_bytes)?\s*\(|\.save\s*\(|open\([^)]*,\s*['"][wa]|set-content|out-file)/i.test(cmd))return true;
 }
 if(policy.only?.length&&/(?:^|[\s;&|])(?:set-content|add-content|out-file|rm|mv|cp|del|erase|remove-item|move-item|copy-item|rename-item|tee|sed\s+-i)\b/i.test(cmd)){
   const paths=cmd.match(/[a-zA-Z0-9_가-힣.\\/-]+\.[a-z0-9]{1,9}\b/gi)||[];
   if(paths.some(p=>protectedPath(policy,p,cwd)))return true;
 }
 return (policy.forbidden||[]).some(f=>f==='@test'?/(?:^|[\\/\s'"])(?:tests?|__tests__|specs?)[\\/]|(?:^|[\\/\s'"])test_|[._-](?:spec|test)\./i.test(cmd):
  f==='@sample'?/\bsamples?[\\/]/i.test(cmd):
  f==='@example'?/\bexamples?[\\/]/i.test(cmd):
  f==='@docs'?/docs[\\/]|\.md\b/i.test(cmd):
  f==='@generated'?/\b(?:dist|generated|build)[\\/]/i.test(cmd):cmd.toLowerCase().replaceAll('\\','/').includes(f));
}
// Keep stable check identities within the request. A different suite or an empty
// run cannot discharge failed checks. One-off eval probes change while debugging.
function suiteKey(st,i){
 const text=String(i.args.command||'').trim()
 if(/^(?:&\s*)?(?:["']?(?:[^"'\n]*[\\/])?)(?:(?:py|python3?)(?:\.exe)?["']?(?:\s+-[BISuO]+)*\s+-c|(?:node|bun|deno)(?:\.exe)?["']?\s+(?:-e|--eval))(?=\s|=)/i.test(text))return ''
 return createHash('sha256').update(JSON.stringify([st.turn,i.args.cwd??i.args.directory??i.args.working_directory??'',text])).digest('hex')
}
export function trackAfter(st,fields,i,e,failed,evidence=shellCheck(i,e,failed)){
 const update={};
 if(fields.length){
   update.evidence='pending';
   update.lastEdit=st.toolCalls||0;
   update.proofNotice=false;
   update.behaviorSeen=false;
 }else if(evidence&&!e.is_interrupt&&!st.userStopped&&!st.interrupted){
   const key=suiteKey(st,i),open=new Set(st.openChecks||[]);
   if(key&&evidence==='failed')open.add(key);
   if(key&&(evidence==='observed'||evidence==='build'))open.delete(key);
   if(open.size>32)update.moreChecks=true;
   update.openChecks=[...open].slice(-32);
   if(st.files?.length||st.untrackedChange){
     const seen=st.behaviorSeen||st.evidence==='observed'||evidence==='observed';
     update.behaviorSeen=!!seen;
     if(evidence==='failed'||open.size||st.moreChecks)update.evidence='failed';
     else if(evidence==='observed'||(key&&st.openChecks?.includes(key)&&seen))update.evidence='observed';
     else if(evidence==='build'&&key&&st.openChecks?.includes(key))update.evidence='build';
     else if(!['failed','observed'].includes(st.evidence))update.evidence=evidence;
     update.rechecks=(st.rechecks||0)+1;
   }
 }
 if(!failed&&(['edit','write_file','multi_edit','apply_patch','notebook_edit','replace'].includes(i.name)||(['shell','run_shell_command'].includes(i.name)&&/(?:writeFile|write_text|set-content|add-content|out-file|tee |(?:cp|mv|sed|patch|touch|mkdir) |>[^>])/i.test(String(i.args.command||'')))))update.untrackedChange=true;
 if(e.is_interrupt||/permission denied|user denied|user rejected|user cancel|승인 거부|접근이 거부/i.test(String(e.error||'')))update.userStopped=true;
 return update
}
export function finishAdvice(st,e,check){
 if(st.intent!=='implement'||st.review||st.mode==='plan'||st.noTools||st.repairs||st.followup||(st.cmd&&st.cmd!=='m5-debug')||st.userStopped||st.interrupted||st.stalled>=3||e.stop_hook_active||e.is_interrupt)return '';
 const ans=String(e.last_assistant_message||'');
 if(!ans||/(?:권한|승인|확인 필요|차단|접근할 수 없|실행할 수 없|불가능|선택해|어느 쪽|어떤 파일|모호|사용자 확인|정보가 부족|이미 적용|수정할 필요|변경할 필요|재현되지 않|문제가 없|unable to|permission|blocked|requires confirmation|not reproducible)/i.test(ans))return '';
 if(!st.files?.length){
   if(st.untrackedChange){
     if(st.noTests||st.policy?.noShell||st.evidence==='observed'||!/(?:완료|수정했|반영했|구현했|추가했|처리했|바꿨|고쳤|변경했|수정하였|적용했|i fixed|implemented)/i.test(ans))return '';
     return '편집이 감지됐지만 변경 파일과 실행 결과를 연결할 수 없습니다. 새 수정부터 반복하지 말고 실제 변경 범위와 결과를 확인하세요. 확인하지 못한 항목은 미검증으로 명시하세요.';
   }
   if(!/(?:하겠습니다|할게요|진행합니다|완료했|수정했|고쳤|적용했|반영했|구현했|변경했|진행할까요|원하시면|i will|i'll|implemented|i fixed)/i.test(ans))return '';
   return '구현 요청인데 이 턴에 실제 변경 기록이 없습니다. 설명만 하고 멈추지 말고 먼저 프로젝트에서 실제 대상과 현재 상태를 확인하세요. 허용된 변경을 완료하고 검증하세요. 이미 해결된 경우 또는 권한·요구사항이 불명확하면 변경하지 말고 그 근거를 알리세요.';
 }
 if(st.noTests||st.policy?.noShell||!check||check.failed||check.status==='blocked'||check.status==='error')return '';
 if(st.openChecks?.length||st.moreChecks){
   if(/미확인|미해결|미검증|(?:실패|재검사).{0,20}(?:남|못|불가)|unresolved|not verified/i.test(ans))return '';
   return '앞서 실패한 검사 중 같은 조건의 재확인이 기록되지 않은 항목이 있습니다. 다른 검사의 성공만으로 전체 통과를 단정하지 마세요. 이미 동등한 조건을 확인했다면 그 근거를 제시하세요. 필요한 경우에만 허용된 범위에서 다시 확인하고, 미해결 항목은 구분해 보고하세요.';
 }
 if(check.ran)return '';
 if(st.evidence==='failed'){
   if(/실패|검증하지 못|미검증|환경 문제|통과하지|failed|not verified/i.test(ans.replace(/(?:0\s*개?\s*(?:실패|failed)|(?:실패|failed)[:\s]*0\b)/gi,'')))return '';
   return '마지막 동작 확인에서 실패 신호가 남았습니다. 실제 출력을 근거로 성공 여부를 다시 판단하세요. 허용되고 안전하면 원인을 해결하여 재검사하고, 환경 문제면 막힌 사실을 보고하세요. 테스트를 무력화하지 마세요.';
 }
 if(st.evidence==='observed')return '';
 if(st.evidence==='empty'&&/0개|테스트가 없|테스트 없음|no tests/i.test(ans)&&/검증하지 못|확인하지 못|미검증|재현 불가|실행 불가/.test(ans))return '';
 if(!st.hasTest&&!st.files.some(x=>/\.(?:[cm]?[jt]sx?|py|pyi|go|rs|java|kt|cs|cpp|html|vue|svelte)$/i.test(x)))return '';
 if(/실행하지 않|실행 못|검증하지 못|미검증|실행 불가|검사 보류|not run|not tested/i.test(ans)&&/환경|위험|누락|미설치|없어|필요|금지|제한|unsafe|missing|unavailable/i.test(ans))return '';
 return '최종 편집 뒤 동작 확인 근거를 찾지 못했습니다. 이미 실행했다면 해당 결과를 구체적으로 제시하세요. 원래 요청 범위에서 대표 입력과 경계값을 안전하게 검증하세요. 기존 검사나 최소 재현으로 충분합니다. 권한을 넘거나 파일을 불필요하게 바꾸지 마세요. 실행이 어렵다면 사유와 미확인 범위를 명확히 보고하세요. 관찰하지 않은 성공을 단정하지 마세요.';
}


