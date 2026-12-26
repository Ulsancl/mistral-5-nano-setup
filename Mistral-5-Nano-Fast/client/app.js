'use strict';
const $=id=>document.getElementById(id);
const node=(tag,cls='',value='')=>{
  const x=document.createElement(tag);
  if(cls)x.className=cls;
  if(value!=='')x.textContent=value;
  return x;
};
function icon(id){
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const a=document.createElementNS(el.namespaceURI,'use');
  a.setAttribute('href','#'+id);el.setAttribute('aria-hidden','true');el.append(a);return el;
}
function button(label,glyph,fn,short=false){
  const b=node('button',short?'icon':'');b.title=label;b.setAttribute('aria-label',label);
  if(glyph)b.append(icon(glyph));if(!short)b.append(document.createTextNode(label));
  b.addEventListener('click',fn);return b;
}
const fmt=x=>Number(x).toLocaleString('ko-KR');
const sec=ms=>ms<1000?Math.round(ms)+'ms':(ms/1000).toFixed(1)+'초';
const bytes=x=>x>1048576?(x/1048576).toFixed(1)+' MiB':x>1024?(x/1024).toFixed(1)+' KiB':x+' B';
const mobile=()=>matchMedia('(max-width:740px)').matches;
const local={'X-Nano-Local':'1','Content-Type':'application/json'};
async function api(path,obj,signal){
  const r=await fetch('/lab/'+path,obj?{method:'POST',headers:local,body:JSON.stringify(obj),redirect:'error',signal}:{cache:'no-store',redirect:'error'});
  const data=await r.json();
  if(!r.ok)throw new Error(data.error?.message||'서버 요청에 실패했습니다.');
  return data;
}
let toastID;
function toast(msg){
  $('toast').textContent=msg;$('toast').hidden=false;
  clearTimeout(toastID);toastID=setTimeout(()=>$('toast').hidden=true,2700);
}
async function copyText(s){try{await navigator.clipboard.writeText(s);toast('복사했습니다.')}catch{toast('복사할 내용을 직접 선택해 주세요.')}}
function inline(root,s){
  const re=/\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60/g;
  let at=0;
  for(const m of s.matchAll(re)){
    root.append(document.createTextNode(s.slice(at,m.index)),node(m[1]?'strong':'code','',m[1]||m[2]));at=m.index+m[0].length;
  }
  if(at<s.length)root.append(document.createTextNode(s.slice(at)));
}
function renderText(root,s){
  // No model-controlled HTML, scripts, network images or links.
  root.replaceChildren();
  // Code-free, unformatted logs and prose need only a single text node.
  if(!s.includes('|')&&!s.includes('#')&&!s.includes('\x60')&&!s.includes('**')){
    root.textContent=s;
    return;
  }
  const lines=s.split('\n');
  let plainStart=0;
  const flush=(end)=>{
    if(end<=plainStart)return;
    inline(root,lines.slice(plainStart,end).join('\n')+(end<lines.length?'\n':''));
  };
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(/^\s*\x60{3}/.test(line)){
      flush(i);
      const title=line.replace(/^\s*\x60{3}/,'').trim(),snippet=[];
      while(++i<lines.length&&!/^\s*\x60{3}\s*$/.test(lines[i]))snippet.push(lines[i]);
      const code=node('div','code'),cap=node('div','cap',title||'코드'),body=snippet.join('\n');
      cap.append(button('복사','copy',()=>copyText(body)));
      code.append(cap,node('pre','',body));root.append(code);plainStart=i+1;continue;
    }
    if(/^\s*\|/.test(line)&&lines[i+1]?.includes('---')&&/^\s*\|[\s|:-]*$/.test(lines[i+1])){
      flush(i);
      const wrap=node('div','wide'),table=node('table');
      for(let j=0;i<lines.length&&/^\s*\|/.test(lines[i]);j++,i++){
        if(j===1)continue;
        const tr=node('tr');
        for(const text of lines[i].trim().replace(/^\||\|$/g,'').split('|')){
          const td=node(j?'td':'th');inline(td,text.trim());tr.append(td);
        }table.append(tr);
      }
      plainStart=i;i--;wrap.append(table);root.append(wrap);continue;
    }
    const head=line.match(/^#{1,4}\s+(.+)/);
    if(head){flush(i);root.append(node('h3','',head[1]));plainStart=i+1;continue}
  }
  flush(lines.length);
}
let chats=[],current=null,profile={system:'',temperature:'',maxlen:'',route:'fast'},server={},closed=false;
function newChat(){
  const c={id:crypto.randomUUID(),name:'새 대화',messages:[],pending:[],draft:'',effort:'max',err:'',busy:false,job:null};
  chats.unshift(c);select(c);return c;
}
let searchPin=null,scrollRevision=0;
function select(c,follow=true){
  searchPin=null;
  if(current)current.draft=$('question').value;
  current=c;$('question').value=c.draft;$('effort').value=c.effort;
  if(mobile())document.body.classList.remove('fold');
  draw(follow);resize();if(follow)$('question').focus();
}
function removeChat(c){
  if(c.busy)return toast('응답을 먼저 중지하세요.');
  if((c.messages.length||c.pending.length||c.draft)&&!confirm('이 대화 내용을 지울까요?'))return;
  c.warming?.ctl.abort();
  chats=chats.filter(x=>x!==c);
  if(!chats.length)newChat();else if(current===c)select(chats[0]);else sidebar();
}
function sidebar(){
  const list=$('chats');list.replaceChildren();
  for(const c of chats){
    const a=node('div','thread'+(current===c?' active':'')+(c.busy?' busy':''));
    const item=button(c.name,'bubble',()=>select(c));item.className='item';
    item.lastChild.replaceWith(node('span','',c.name));
    a.append(item,button('대화 삭제','close',()=>removeChat(c),true));list.append(a);
  }
}
function resetError(msg=''){current.err=msg;$('warn').textContent=msg;$('warn').hidden=!msg}
function resize(){
  const q=$('question');q.style.height='auto';q.style.height=Math.min(q.scrollHeight,300)+'px';
  current.draft=q.value;
  $('extract').hidden=!q.value.includes('\n')&&q.value.length<512;
}
function bottom(){const s=$('scroll');s.scrollTop=s.scrollHeight}
function sticky(){if(searchPin)return false;const s=$('scroll');return s.scrollHeight-s.scrollTop-s.clientHeight<135}
let activeTemplateText=null,templateRevision=0;
function templateValue(){
  return activeTemplateText??$('formBody').value;
}
function showFields(){
  try{
    const a=LocalForms.prepare(templateValue(),$('strictForm').checked);
    const untouched=activeTemplateText!=null&&/\r/.test(activeTemplateText);
    $('formInfo').textContent=fmt(a.fields.length)+'개 항목 · '+fmt(a.parts.length)+'곳\n'+a.fields.join('  /  ')+
      (untouched?'\n불러온 줄바꿈을 유지합니다. 직접 편집하면 줄바꿈이 LF로 바뀝니다.':'');
    $('useForm').disabled=false;
    return a;
  }catch(e){$('formInfo').textContent=e.message;$('useForm').disabled=true;return null}
}
function setTemplateText(value){
  ++templateRevision;activeTemplateText=value;$('formBody').value=value;showFields();
}
function openTemplate(){
  if(current.busy)return toast('현재 응답이 끝나면 새 양식을 적용할 수 있습니다.');
  if(closed)return;
  const a=current.form;
  $('strictForm').checked=!!a?.native;
  $('forgetForm').disabled=!a;
  $('formNote').textContent=LocalForms.note;
  setTemplateText(a?.body??'');
  $('formDlg').showModal();$('formBody').focus();
}
$('formChoice').onclick=openTemplate;
$('formBody').oninput=()=>{++templateRevision;activeTemplateText=null;showFields()};
$('sampleForm').onclick=()=>{
  if(templateValue()&&!confirm('입력한 양식을 예시로 바꿀까요? 적용 전까지 기존 선택은 유지됩니다.'))return;
  setTemplateText('〈한울공방 · 공지〉\n\n{{제목}}\n{{안내문}}\n\n문의  {{담당}}  /  내선 213');
};
$('loadForm').onclick=()=>{$('templateFile').value='';$('templateFile').click()};
$('templateFile').onchange=async()=>{
  const file=$('templateFile').files[0];if(!file)return;
  const rev=++templateRevision;
  try{
    if(file.size>262144)throw new Error();
    const body=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
    if(body.includes('\0'))throw new Error();
    if($('formDlg').open&&templateRevision===rev)setTemplateText(body);
  }catch{
    if($('formDlg').open&&templateRevision===rev)$('formInfo').textContent='256 KiB 이하의 UTF-8 텍스트 파일을 선택하세요.';
  }
};
function setForm(a){
  current.warming?.ctl.abort();current.warmed=null;current.form=a;showPending();$('formDlg').close();$('question').focus();
}
$('useForm').onclick=()=>{const a=showFields();if(a)setForm(a)};
$('forgetForm').onclick=()=>setForm(null);
$('formDlg').onclose=()=>{++templateRevision;activeTemplateText=null;$('formBody').value='';$('templateFile').value='';$('formInfo').textContent=''};
function renderFormResult(box,form,reply){
  if(reply.stats&&reply.stats.stop!=='stop')return;
  const wrap=node('section','assembled');
  try{
    const out=LocalForms.fill(form,reply.text);
    const label=out.empty?'완성본 · 빈 값 '+fmt(out.empty)+'개 확인':'양식 완성본';
    const head=node('div','title'),buttons=node('div','formTools');
    const copy=button('완성본 복사',null,()=>copyText(out.text));
    const download=button('TXT 저장',null,()=>{
      const file=node('a');file.download='Nano-양식-'+Date.now()+'.txt';
      file.href=URL.createObjectURL(new Blob([out.text],{type:'text/plain;charset=utf-8'}));
      file.click();setTimeout(()=>URL.revokeObjectURL(file.href),3000);
    });
    buttons.append(copy,download);head.append(node('b','',label),buttons);
    wrap.append(head,node('pre','',out.text),node('small','','위의 모델 응답을 칸에 넣었습니다. 채운 값과 내용은 확인하세요.'));
  }catch(err){
    wrap.append(node('strong','','양식을 조립하지 못했습니다.'),node('small','',err.message));
  }
  box.append(wrap);
}

function showPending(){
  const dest=$('pending');dest.replaceChildren();
  if(current.form){
    const edit=button('양식 · '+fmt(current.form.fields.length)+'칸',null,openTemplate);
    edit.title='답변 양식 편집';dest.append(edit,button('양식 제외','close',()=>setForm(null)));
  }
  current.pending.forEach((p,i)=>{
    const b=button(p.name+(p.mode==='photo'?'':(' · '+fmt(p.rows)+'행'+(p.mode==='stats'?' 집계':p.mode==='keyed'?' 조회':''))),'close',()=>{
      current.warming?.ctl.abort();current.warmed=null;
      current.pending.splice(i,1);showPending();
    });b.title='첨부 제외 · '+p.name;dest.append(b);
  });
  warmStatus();
}
function warmStatus(){
  const c=current,w=c.warming;
  const valid=profile.route==='fast'&&!server.base&&server.cache&&!c.form?.native&&c.pending.length&&!c.busy&&!closed
    &&c.pending.every(p=>p.mode!=='photo'||server.nativeVision)
    &&c.pending.some(p=>p.mode==='photo'||p.text.length>1500);
  $('preparations').hidden=c.busy||(!valid&&!w);
  if(!valid&&!w)return;
  $('warmStatus').textContent=w?(w.label+' · '+sec(performance.now()-w.t0)):(c.warmed||'질문을 작성하는 동안 자료를 미리 읽을 수 있습니다.');
  $('warm').textContent=w?'미리 읽기 중지':'미리 읽기';
}
async function warm(){
  const c=current;
  if(c.warming){c.warming.ctl.abort();return}
  if(c.busy||!c.pending.length||closed)return;
  const plan=FileWire.plan(LocalForms.history([...c.messages,{role:'user',text:'',attach:c.pending}]),profile.system,files,toWire);
  const messages=plan.messages;
  const ctl=new AbortController(),job={ctl,t0:performance.now(),label:'자료 입력 처리 중'};
  job.completed=new Promise(resolve=>{job.resolve=resolve});
  c.warming=job;c.warmed=null;warmStatus();resetError();
  $('question').focus();
  try{
    const req={model:'mistral-5-nano-local',messages,temperature:0,max_tokens:1,stream:true,stream_options:{include_usage:true},
      return_progress:true,reasoning_effort:c.effort,cache_prompt:true,cache_capture:true,cache_persist:false};
    const r=await FileWire.request('/v1/chat/completions',req,plan,{method:'POST',headers:{...local,'X-Nano-Mode':'fast'},
      signal:ctl.signal,redirect:'error'});
    if(!r.ok){const info=await r.json().catch(()=>({}));throw new Error(info.error?.message||'미리 읽기를 시작하지 못했습니다.')}
    let buf='',tokens=0,finished=false;const dec=new TextDecoder(),reader=r.body.getReader();
    while(true){
      const {value,done}=await reader.read();
      buf+=dec.decode(value,{stream:!done});
      const lines=buf.split(/\r?\n/);buf=lines.pop();
      for(const line of lines){
        if(!line.startsWith('data:'))continue;
        const raw=line.slice(5).trim();
        if(raw==='[DONE]'){finished=true;continue}
        if(!raw)continue;
        const res=JSON.parse(raw);
        if(res.error)throw new Error(res.error.message||'미리 읽기 오류');
        if(res.usage)tokens=res.usage.prompt_tokens;
        const p=res.prompt_progress;
        if(p?.total)job.label='입력 '+fmt(p.processed)+' / '+fmt(p.total)+' 토큰';
      }
      if(done)break;
    }
    if(!finished)throw new Error('미리 읽기가 중단됐습니다.');
    c.warmed='입력 '+fmt(tokens)+'토큰 처리 완료 · '+sec(performance.now()-job.t0);
  }catch(e){
    if(e.name!=='AbortError'){c.err=e.message;if(c===current)resetError(e.message)}
  }finally{c.warming=null;job.resolve();if(current===c)warmStatus()}
}
$('warm').onclick=warm;
function infoText(m){
  if(!m.stats)return '';
  const p=m.stats,parts=[];
  if(p.tps)parts.push(p.tps.toFixed(1)+' 토큰/초');
  if(p.total)parts.push('전체 '+sec(p.total));
  if(p.first)parts.push('첫 출력 '+sec(p.first));
  if(p.prefill)parts.push('입력 처리 '+sec(p.prefill));
  if(p.out)parts.push('출력 '+fmt(p.out));
  if(p.cached)parts.push('입력 재사용 '+fmt(p.cached));
  if(p.draft)parts.push('초안 채택 '+Math.round(100*p.accepted/p.draft)+'%');
  if(p.stop==='length')parts.push('한도 도달');
  return parts.join('  ·  ');
}
// Reuse the already rendered content while rebuilding only per-chat actions.
// Conversation forks share immutable messages. Never store a live stream here.
const rendered=new Map();
let keptChars=0;
function rememberBubble(m,el){
  const size=m.text.length+(m.form?.body?.length||0)+(m.attach||[]).reduce((n,p)=>n+(p.mode==='photo'?p.url.length:p.text.length),0);
  if(size>4000000)return;
  while(rendered.size&&(keptChars+size>4000000||rendered.size>=160)){
    const oldest=rendered.keys().next().value;keptChars-=rendered.get(oldest).size;rendered.delete(oldest);
  }
  rendered.set(m,{el,size});keptChars+=size;
}
function trimBubbles(){
  const keep=new Set(chats.flatMap(c=>c.messages));
  for(const [m,x] of rendered)if(!keep.has(m)){keptChars-=x.size;rendered.delete(m)}
}
function drawMessage(m,i){
  const c=current,user=m.role==='user',box=node('article','msg '+(user?'user':'answer'));
  box.append(node('div','who',user?'사용자':'Mistral 5 Nano'));
  const cached=m.partial?null:rendered.get(m);
  const b=cached?.el||node('div','bubble');
  if(cached){
    rendered.delete(m);rendered.set(m,cached);
  }else if(user){
    b.textContent=m.text;
    if(m.form){
      const d=node('details');
      d.append(node('summary','','답변 양식 · '+fmt(m.form.fields.length)+'칸'+(m.form.native?' · JSON 구조 고정':'')),
               node('pre','',LocalForms.note+'\n\n'+m.form.body));b.append(d);
    }
    // Keep one filename label per attachment, in order, independent of the form summary.
    for(const f of m.attach||[]){
      if(f.mode==='photo'){
        const img=node('img'),label=node('small','xr-file',f.name);
        img.src=f.url;img.alt=f.name;label.setAttribute('aria-hidden','true');b.append(img,label);
      }else{
        const details=node('details'),summary=node('summary','xr-file',f.name+' · '+fmt(f.rows)+'행'+(f.mode==='full'?' · 전체':f.mode==='stats'?' · 열 집계':f.mode==='keyed'?' · 열 조회':' · 발췌'));
        details.append(summary);details.addEventListener('toggle',()=>{
          if(details.open&&details.children.length===1)details.append(node('pre','',f.text));
        });b.append(details);
      }
    }
  }else if(m.partial){
    b.classList.add('typing');b.append(document.createTextNode(m.text));m.sink=b.lastChild;m.rendered=m.text.length;
  }else renderText(b,m.text);
  if(!cached&&!m.partial)rememberBubble(m,b);
  box.append(b);
  if(!user&&!m.partial&&c.messages[i-1]?.form)renderFormResult(box,c.messages[i-1].form,m);
  if(!m.partial){
    const actions=node('div','actions');
    if(!user)actions.append(node('span','numbers',infoText(m)));
    actions.append(button('복사','copy',()=>copyText(m.text)));
    if(user)actions.append(button('여기서 분기',null,()=>{
      const fork=newChat();
      fork.messages=c.messages.slice(0,i);fork.pending=[...(m.attach||[])];fork.draft=m.text;fork.form=m.form||null;
      fork.name=c.name+' · 분기';fork.effort=c.effort;
      $('effort').value=fork.effort;$('question').value=m.text;resize();draw();
    }));
    if(!user&&i>0&&c.messages[i-1].role==='user'){
      const prev=c.messages[i-1];
      actions.append(button('답변 점검',null,()=>openChecks(prev,m)));
      if(prev.text.includes('\n')||prev.attach?.length||/교정|원문|고쳐|띄어\s*쓰기|그대로|일치|대조|수정|바꿔/.test(prev.text))
        actions.append(compareButton(prev,m,c.messages[i-2]));
    }
    if(!user&&i===c.messages.length-1&&i>0)actions.append(button('다시 생성',null,()=>{
      if(!c.busy&&c.messages[i-1].role==='user'){c.messages.pop();generate(c)}
    }));
    box.append(actions);
  }
  $('transcript').append(box);
}
function draw(follow=true){
  const revision=++scrollRevision;
  const keepFocus=!!searchPin&&document.activeElement?.classList.contains('nf-target');
  NanoFinder.clearMark();
  if(follow)searchPin=null;
  trimBubbles();sidebar();$('transcript').replaceChildren();
  $('intro').hidden=!!current.messages.length;current.messages.forEach(drawMessage);
  $('send').classList.toggle('busy',current.busy);
  $('send').title=current.busy?'생성 중지':'전송';$('send').setAttribute('aria-label',$('send').title);
  $('active').hidden=!current.busy;
  resetError(current.err);showPending();tick();
  if(searchPin){
    if(current.messages[searchPin.index]!==searchPin.message)searchPin=null;
    else if(keepFocus)focusSearchHit(searchPin);
  }
  if(follow){
    const c=current;
    bottom();
    // Wait out deferred layout of older messages without overriding a
    // deliberate scroll back during generation.
    const initial=$('scroll').scrollTop;
    requestAnimationFrame(()=>{
      if(revision!==scrollRevision||c!==current||$('scroll').scrollTop<initial-8)return;
      bottom();
      requestAnimationFrame(()=>{if(revision===scrollRevision&&current===c&&sticky())bottom()});
    });
  }
}
// Coalesce token bursts to a frame. Bound the active text node so a long
// streaming reply does not reallocate its entire contents for each token.
function reveal(c,m){
  if(current!==c||!m.partial||!m.sink||m.frame)return;
  const flush=()=>{
    m.frame=0;
    if(current!==c||!m.partial||!m.sink)return;
    const end=m.text.length;
    if(m.rendered>=end)return;
    const follow=sticky();
    if(m.sink.length>3072){
      const tail=document.createTextNode('');m.sink.after(tail);m.sink=tail;
    }
    m.sink.appendData(m.text.slice(m.rendered,end));
    m.rendered=end;if(follow)bottom();
  };
  if(!m.rendered)flush();else m.frame=requestAnimationFrame(flush);
}
function tick(){
  if(!current)return;
  warmStatus();
  const j=current.job;
  $('loop').hidden=!j?.repeating||j?.answering;
  $('meter').textContent=j?.speed||'';
  if(j){
    $('phase').textContent=server.ready?j.stage:'실행 엔진 준비 중';
    $('elapsed').textContent=sec(performance.now()-j.t0);
  }
  const stats=[...current.messages].reverse().find(m=>m.stats)?.stats;
  $('hint').textContent=stats?.prompt?fmt(stats.prompt+(stats.out||0))+' / '+fmt(server.context||131072)+' 토큰 · 내부 추론 포함':(server.context?fmt(server.context)+' 토큰 문맥 · 기본 MAX':'로컬 연결 확인 중');
}
function toWire(m){
  if(m.role==='assistant')return {role:'assistant',content:m.text};
  const docs=(m.attach||[]).filter(x=>x.mode!=='photo');
  const photos=(m.attach||[]).filter(x=>x.mode==='photo');
  const raw=docs.map(x=>'[첨부 자료 · '+x.name+(x.mode==='full'?'':x.mode==='stats'?' · 열 집계':x.mode==='keyed'?' · 열 조회':' · 발췌 '+x.ranges+'행')+']\n'+x.text+'\n[첨부 끝]\n\n').join('')+m.text;
  if(!photos.length)return {role:'user',content:raw};
  return {role:'user',content:[...photos.map(p=>({type:'image_url',image_url:{url:p.url}})),{type:'text',text:raw}]};
}
// Only a warning, no hidden system prompt, truncation or change to sampling.
// Use a bounded suffix and exact periodicity, never a word list or a classifier.
function repetitionWatch(j,fragment){
  if(!fragment||j.repeating||j.answering)return;
  // Keep short incoming fragments separate. Only flatten the rolling window
  // when it is actually inspected, with the exact same scan boundaries.
  j.pendingSuffix=(j.pendingSuffix||'')+fragment;
  j.scanN=(j.scanN||0)+fragment.length;
  if(j.scanN<2048||(j.suffix?.length||0)+j.pendingSuffix.length<8192)return;
  j.suffix=((j.suffix||'')+j.pendingSuffix).slice(-32768);j.pendingSuffix='';
  j.scanN=0;
  const pi=j.prefixTable??=new Uint16Array(32768);
  for(const n of [8192,16384,32768]){
    if(n>j.suffix.length)break;
    const s=j.suffix.slice(-n);
    for(let i=1;i<n;i++){
      let matched=pi[i-1];
      while(matched&&s[matched]!==s[i])matched=pi[matched-1];
      if(s[matched]===s[i])matched++;
      pi[i]=matched;
    }
    if(n-pi[n-1]<=n/4){j.repeating=true;j.suffix='';break}
  }
}
async function generate(c,once=null){
  if(c.busy)return;
  const preparation=c.warming,route=profile.route;
  const plan=FileWire.plan(LocalForms.history(c.messages),profile.system,files,toWire);
  const messages=plan.messages;
  const body={model:'mistral-5-nano-local',messages,stream:true,return_progress:true,stream_options:{include_usage:true},reasoning_effort:c.effort,...LocalForms.wire(c.messages.at(-1)?.form)};
  if(profile.temperature!=='')body.temperature=Number(profile.temperature);
  if(once!==null)body.temperature=once;
  if(profile.maxlen!=='')body.max_tokens=Number(profile.maxlen);
  const ctl=new AbortController(),m={role:'assistant',text:'',partial:true};
  const j={t0:performance.now(),ctl,stage:'입력 처리 중'};c.job=j;c.busy=true;c.err='';
  c.messages.push(m);if(c===current)draw();else sidebar();
  let finish=null,first=null,usage={},tm={},ended=false,buffer='',seen=false;
  const handle=line=>{
    if(!line.startsWith('data:'))return;
    const raw=line.slice(5).trim();if(!raw)return;
    if(raw==='[DONE]'){ended=true;return}
    const chunk=JSON.parse(raw);
    if(chunk.error)throw new Error(chunk.error.message||'생성 오류');
    if(chunk.prompt_progress&&!seen){
      const p=chunk.prompt_progress;
      if(p.total>0)j.stage='입력 '+fmt(p.processed)+' / '+fmt(p.total)+' 토큰'+(p.cache?' · '+fmt(p.cache)+' 재사용':'');
    }
    if(chunk.usage)usage=chunk.usage;if(chunk.timings)tm=chunk.timings;
    for(const choice of chunk.choices||[]){
      const d=choice.delta||{};
      if(d.reasoning_content||d.reasoning){
        j.stage='추론 중';seen=true;
        const frag=d.reasoning_content||d.reasoning;
        if(typeof frag==='string')repetitionWatch(j,frag);
      }
      if(choice.finish_reason)finish=choice.finish_reason;
      if(d.content){
        if(d.content.trim()){j.answering=true;j.suffix=''}
        if(first===null&&d.content.trim())first=performance.now()-j.t0;
        m.text+=d.content;j.stage='답변 작성 중';seen=true;
        reveal(c,m);
      }
    }
  };
  try{
    if(preparation){
      j.stage='자료를 다 읽은 뒤 답변합니다';
      ctl.signal.addEventListener('abort',()=>preparation.ctl.abort(),{once:true});
      await preparation.completed;
      ctl.signal.throwIfAborted();
      j.stage='입력 처리 중';
    }
    const r=await FileWire.request('/v1/chat/completions',body,plan,{method:'POST',headers:{...local,'X-Nano-Mode':route},signal:ctl.signal,redirect:'error'});
    if(!r.ok){const obj=await r.json().catch(()=>({}));throw new Error(obj.error?.message||obj.error||('서버 오류 '+r.status))}
    const reader=r.body.getReader(),dec=new TextDecoder();
    while(true){
      const {value,done}=await reader.read();
      buffer+=dec.decode(value,{stream:!done});
      const lines=buffer.split(/\r?\n/);buffer=lines.pop();
      for(const line of lines)handle(line);
      if(done){if(buffer)handle(buffer);break}
    }
    if(!ended&&!finish)throw new Error('연결이 끊어졌습니다.');
    const total=performance.now()-j.t0;
    m.stats={total,first,out:usage.completion_tokens,prompt:usage.prompt_tokens,prefill:tm.prompt_ms||usage.gufo?.prefill_ms,
      tps:tm.predicted_per_second||usage.completion_tokens_per_second,cached:tm.cache_n||usage.prompt_tokens_details?.cached_tokens||0,
      draft:tm.draft_n||usage.draft_tokens,accepted:tm.draft_n_accepted||usage.draft_tokens_accepted||0,stop:finish};
    if(!m.text.trim())throw new Error(finish==='length'?'답변 전에 토큰 한도에 도달했습니다. 설정에서 출력 상한을 비우거나 대화를 줄이세요.':'최종 답변을 받지 못했습니다.');
    if(finish==='length')c.err='토큰 한도에 도달했습니다. 마지막 응답은 일부만 표시됐습니다.';
  }catch(err){
    if(j.resample&&!m.text.trim()){
      c.messages.pop();c.err='';
      return;
    }
    c.err=err.name==='AbortError'?'생성을 중지했습니다.':(err.message||'응답을 받을 수 없습니다.');
    if(!m.text.trim()){
      c.messages.pop();const last=c.messages.at(-1);
      if(last?.role==='user'&&!c.draft){
        c.messages.pop();c.draft=last.text;c.form=last.form||null;c.pending=[...(last.attach||[]),...c.pending];
        if(current===c){$('question').value=c.draft;resize()}
      }
    }
  } finally {
    if(m.frame)cancelAnimationFrame(m.frame);
    j.suffix='';j.pendingSuffix='';j.prefixTable=null;
    m.partial=false;delete m.sink;delete m.rendered;delete m.frame;c.busy=false;c.job=null;
    if(j.resample&&!m.text.trim()&&c.messages.at(-1)?.role==='user'){
      generate(c,1);
      return;
    }
    if(current===c){const stay=sticky();const y=$('scroll').scrollTop;draw(stay);if(!stay)$('scroll').scrollTop=y}else sidebar();
    poll();
  }
}
function send(){
  if(closed)return resetError('서버가 종료되었습니다.');
  const c=current;
  if(c.busy){c.job.ctl.abort();return}
  const text=$('question').value;
  if(!text.trim()){resetError('질문을 입력하세요.');$('question').focus();return}
  c.warmed=null;
  if(!c.messages.length)c.name=text.trim().replace(/\s+/g,' ').slice(0,40);
  c.messages.push({role:'user',text,attach:c.pending,form:c.form});c.form=null;c.pending=[];c.draft='';$('question').value='';resize();
  generate(c);
}
let polling=false,watching=false;
async function readyNotice(){
  if(watching||server.ready||server.error||closed||document.hidden||!Number.isInteger(server.generation))return;
  watching=true;
  let update=false;
  const start=performance.now(),ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),12500);
  try{
    const info=await api('ready',{generation:server.generation},ctl.signal);
    update=info.running===true&&(info.generation!==server.generation||info.error===true||
        (!info.ready&&performance.now()-start>=5000));
  }catch{}finally{clearTimeout(timeout);watching=false}
  // The regular timer also recovers from an interrupted notification.
  if(update&&!closed&&!document.hidden)poll();
}
async function poll(){
  if(polling||closed)return;
  polling=true;
  try{
    server=await api('status');
    const selected=current,job=selected?.job;
    if(job&&server.ready&&server.active===1&&server.slots===1&&performance.now()-job.t0>700){
      try{
        const m=await api('meter',{});
        if(selected.job===job&&m.tokens&&m.tps)
          job.speed=fmt(m.tokens)+'토큰 · '+Number(m.tps).toFixed(1)+' 토큰/초';
      }catch{}
    }
    $('maxlen').max=server.context||131072;
    $('ctxLabel').textContent=fmt(server.context||131072);
    const mode=server.mode==='vision'?'Vulkan':server.plus?'HIP + MTP Plus':'HIP + MTP';
    const ok=server.ready;
    $('status').dataset.state=ok?'ready':server.error?'error':'loading';
    $('statusText').textContent=ok?mode:server.error?'설정 확인':'모델 준비 중';
    const status=ok?'준비 완료 · '+server.loadSeconds+'초':server.error||'모델을 불러오고 있습니다.';
    $('status').title=status+' · 설정 열기';
    $('runtime').textContent=mode+' · '+status+'\n'+fmt(server.context)+' 토큰 · 동시 요청 '+server.slots+'개'+
      (server.cache?' · 캐시 '+fmt(server.cache/1024)+' GiB':'')+(server.base?'\n현재 서버는 Vulkan 고정으로 실행 중입니다.':'');
    $('route').disabled=server.base;if(server.base)$('route').value='vision';
    $('visionInfo').textContent=server.nativeVision?'자동 모드는 JPG, PNG, 정지 WebP를 처음 보낼 때 이미지 인코더를 불러옵니다. 기존 Vulkan으로 전환하면 캐시가 비워집니다.':'이미지를 보낼 때 기존 Vulkan 엔진을 사용합니다. 엔진을 바꾸면 캐시가 비워집니다.';
  }catch{
    server={};$('status').dataset.state='error';$('statusText').textContent='연결 끊김';
    $('runtime').textContent='로컬 서버를 실행한 뒤 다시 시도하세요.';
  }finally{polling=false;tick();readyNotice()}
}
const comparisonWarnings=new WeakMap();
let compareState=null,comparisonTimer;
function firstDifference(root,text,at){
  root.replaceChildren();
  if(at==null){root.textContent=text.slice(0,300)+(text.length>300?'…':'');return}
  // Show context around the first change without copying the entire document into the DOM.
  let lo=Math.max(0,at-72);
  if(lo&&/[\uDC00-\uDFFF]/.test(text[lo]))lo--;
  const n=text.codePointAt(at)>65535?2:1;
  const mark=at>=text.length?'∅':text.slice(at,at+n);
  const hi=Math.min(text.length,at+n+105);
  root.append(document.createTextNode((lo?'…':'')+text.slice(lo,at)),node('mark','',mark),
              document.createTextNode(text.slice(at+n,hi)+(hi<text.length?'…':'')));
}
function refreshCompare(){
  if(!compareState)return;
  const state=compareState,a=state.source,b=state.reply;
  const meta=SourceCompare.compare(a,b,$('skipSpace').checked);
  let info;
  if(!a.trim())info='대조할 원문을 입력하세요.';
  else if(meta.exact)info='공백을 포함해 원문과 같습니다.';
  else if(meta.equal)info='공백과 줄바꿈을 제외하면 모든 문자가 같습니다.';
  else info=(meta.skip?'공백 제외 · ':'')+fmt(meta.first.index)+'번째 문자에서 처음 달라집니다. 원문 '+fmt(meta.before)+'자, 답변 '+fmt(meta.after)+'자';
  $('diffResult').textContent=info;
  $('diffResult').dataset.state=meta.equal?'ok':'difference';
  firstDifference($('diffA'),a,meta.first?.source);firstDifference($('diffB'),b,meta.first?.reply);
  state.fixed=meta.skip&&!meta.equal&&meta.before===meta.after?SourceCompare.whitespace(a,b):null;
  $('fixedBox').hidden=state.fixed===null;
  $('copyFixed').hidden=state.fixed===null;
  if(state.fixed!==null){
    const idx=SourceCompare.compare(state.fixed,b,true).first;
    firstDifference($('fixedSample'),state.fixed,idx?.source);
  }else $('fixedSample').replaceChildren();
}
function chooseSource(){
  if(!compareState)return;
  clearTimeout(comparisonTimer);
  compareState.source=compareState.choices[Number($('compareSource').value)]?.text||'';
  $('compareText').value=compareState.source;
  refreshCompare();
}
function showCompare(msg,reply,prior){
  const choices=SourceCompare.candidates(msg,prior);
  choices.push({label:'직접 입력',text:''});
  compareState={choices,reply:reply.text,source:'',fixed:null};
  $('compareSource').replaceChildren(...choices.map((x,i)=>{
     const opt=node('option','',x.label);opt.value=String(i);return opt;
  }));
  $('skipSpace').checked=true;chooseSource();$('compareDlg').showModal();
}
$('compareSource').onchange=chooseSource;
$('skipSpace').onchange=refreshCompare;
$('compareText').oninput=()=>{
  if(!compareState)return;
  compareState.source=$('compareText').value;
  compareState.fixed=null;$('copyFixed').hidden=true;$('fixedBox').hidden=true;
  clearTimeout(comparisonTimer);
  comparisonTimer=setTimeout(refreshCompare,100);
};
$('copyReply').onclick=()=>{if(compareState)copyText(compareState.reply)};
$('copyFixed').onclick=()=>{if(compareState?.fixed!=null)copyText(compareState.fixed)};
$('compareDlg').onclose=()=>{
  clearTimeout(comparisonTimer);compareState=null;
  $('compareText').value='';
  for(const k of ['compareSource','diffA','diffB','fixedSample','diffResult'])$(k).replaceChildren();
};
function compareButton(user,reply,prior){
  if(!comparisonWarnings.has(reply))comparisonWarnings.set(reply,SourceCompare.warn(user,reply.text));
  const caution=comparisonWarnings.get(reply);
  const b=button(caution?'공백 외 변경 · 원문 대조':'원문 대조',null,()=>showCompare(user,reply,prior));
  if(caution)b.classList.add('compareCaution');
  return b;
}

let inspectState=null,inspectRev=0;
function openChecks(user,reply){
  const a=ReplyChecks.inspect(reply.text,user.text,reply.stats?.stop==='length');
  const files=(user.attach||[]).filter(x=>x.mode==='full'&&x.name.toLowerCase().endsWith('.py')&&x.text.length<=65536);
  const repair=reply.stats?.stop==='length'?null:ReplyChecks.repairDraft(reply.text,a);
  inspectState={user,reply,a,repair,source:files.length===1?files[0]:null};
  $('repairBox').hidden=!repair;
  const summary=[fmt(a.chars)+'자',fmt(a.lines)+'줄'];
  if(a.blocks)summary.push('코드 블록 '+a.blocks+'개');
  if(a.json)summary.push('JSON 검사 '+a.json+'건');
  $('checkOverview').textContent=summary.join(' · ');
  $('checkIssues').replaceChildren();
  for(const issue of a.issues.length?a.issues:['확인한 범위에서 눈에 띄는 형식 문제는 없습니다.']){
    $('checkIssues').append(node('li','',issue));
  }
  $('pythonBox').hidden=!a.py.length;
  $('sourceChoice').hidden=!inspectState.source;
  $('sourceLabel').textContent=inspectState.source?inspectState.source.name+'와 함수 선언 비교':'';
  $('checkApi').checked=false;
  $('exampleCode').replaceChildren();
  a.py.forEach((z,i)=>$('exampleCode').append(new Option((i+1)+'번 · 답변 '+fmt(z.at)+'행부터',String(i))));
  $('composeCheck').hidden=!a.issues.length||current.busy||current.messages.at(-1)!==reply||!!$('question').value;
  refreshSnippet();$('reviewDlg').showModal();
}
function refreshSnippet(){
  ++inspectRev;
  const z=inspectState?.a.py[Number($('exampleCode').value)];
  $('checkPythonResult').textContent='';$('checkSyntax').disabled=false;
  $('pythonPreview').textContent=z?z.text.slice(0,1600)+(z.text.length>1600?'\n… 일부만 표시':''):'';
}
$('exampleCode').onchange=$('checkApi').onchange=refreshSnippet;
$('checkSyntax').onclick=async()=>{
  const rev=++inspectRev;
  const state=inspectState,z=state?.a.py[Number($('exampleCode').value)];
  if(!z)return;
  $('checkSyntax').disabled=true;$('checkPythonResult').textContent='구문 확인 중';
  try{
    const source=state.source&&$('checkApi').checked?state.source.text:'';
    const report=await api('check-python',{code:z.text,source});
    if(rev!==inspectRev)return;
    const lines=[];
    if(!report.ok){
      if(report.line)lines.push('코드 '+report.line+'행, 답변 '+(z.at+report.line-1)+'행을 확인하세요.');
      lines.push(report.message);
    }else{
      lines.push('구문 트리를 읽었습니다. 최상위 함수 '+report.listed.length+'개');
      if(report.listed.length)lines.push(report.listed.map(d=>(d.async?'async ':'')+d.name+' ('+d.line+'행)').join(' · '));
      if(report.duplicates.length)lines.push('중복된 함수 이름  '+report.duplicates.join(', '));
      if(report.sourceError)lines.push('원문을 읽지 못했습니다. '+report.sourceError.message);
      if(report.ambiguous)lines.push('중복된 함수 이름 때문에 선언 비교를 생략합니다.');
      for(const [key,desc] of [['same','같은 선언'],['changed','바뀐 선언'],['missing','답변에 없는 함수'],['added','새 함수']]){
        if(report[key]?.length)lines.push(desc+'  '+report[key].join(', '));
      }
    }
    $('checkPythonResult').textContent=lines.join('\n');
  }catch(e){if(rev===inspectRev)$('checkPythonResult').textContent=e.message}
  finally{if(rev===inspectRev)$('checkSyntax').disabled=false}
};
$('repairTerms').onclick=()=>{
  if(!inspectState?.repair||closed)return;
  const {text,body}=inspectState.repair;
  let form;
  try{form=LocalForms.prepare(body)}catch(e){$('checkOverview').textContent=e.message;return}
  const topic=current.name,effort=current.effort;
  $('reviewDlg').close();const c=newChat();
  c.effort=effort;c.name='어절 교정 · '+topic.slice(0,31);c.draft=text;c.form=form;
  $('effort').value=c.effort;$('question').value=text;draw();resize();$('question').focus();
};
$('composeCheck').onclick=()=>{
  if(!inspectState||current.busy||current.messages.at(-1)!==inspectState.reply||$('question').value)return;
  const a=inspectState.a;
  $('question').value='직전 답변에서 다음 부분을 확인해 줘. 원래 요청의 의미와 말투를 유지하고 필요한 부분만 수정해 줘.\n'+a.issues.map(x=>'• '+x).join('\n');
  $('reviewDlg').close();resize();$('question').focus();
};
$('reviewDlg').onclose=()=>{inspectState=null;inspectRev++;$('pythonPreview').textContent='';$('checkPythonResult').textContent='';$('checkIssues').replaceChildren()};

function showOptions(){
  $('route').value=server.base?'vision':profile.route;
  $('system').value=profile.system;$('temp').value=profile.temperature;
  $('maxlen').value=profile.maxlen;$('options').showModal();poll();
}
$('apply').onclick=()=>{
  if(!$('maxlen').reportValidity())return;
  profile={system:$('system').value,temperature:$('temp').value,maxlen:$('maxlen').value,route:$('route').value};
  $('options').close();toast('다음 요청부터 적용합니다.');
};
$('resetOptions').onclick=()=>{
  $('route').value=server.base?'vision':'fast';$('system').value='';$('temp').value='';$('maxlen').value='';
};
$('status').onclick=$('preferences').onclick=showOptions;
for(const b of document.querySelectorAll('button[data-close]'))b.onclick=()=>b.closest('dialog').close();
function focusSearchHit(hit){
  const article=$('transcript').children[hit.index];
  if(!article)return;
  article.setAttribute('aria-label','검색 결과 · '+NanoIndex.filters[hit.role]+' · '+fmt(hit.index+1));
  const label=hit.file&&article.querySelectorAll('.bubble .xr-file')[hit.message.attach.indexOf(hit.file)];
  NanoFinder.focusHit(article,hit,$('scroll'),label);
}
NanoFinder.mount($('findChat'),()=>chats,hit=>{
  if(!hit.message){select(hit.chat);return}
  select(hit.chat,false);
  searchPin=hit;
  focusSearchHit(hit);
});
$('question').addEventListener('focus',()=>{
  if(searchPin){searchPin=null;NanoFinder.clearMark()}
});
$('new').onclick=newChat;
$('toggle').onclick=()=>document.body.classList.toggle('fold');
document.querySelector('main').addEventListener('click',e=>{
  if(mobile()&&!e.target.closest('#toggle'))document.body.classList.remove('fold');
});
$('send').onclick=send;
$('recover').onclick=()=>{
  const j=current?.job;
  if(!j?.repeating||j.answering||j.ctl.signal.aborted)return;
  j.resample=true;j.ctl.abort();
};
function outputBudget(context,input,manual,desired){
  const limit=manual===''?null:Number(manual);
  if(!Number.isSafeInteger(context)||context<=0||!Number.isSafeInteger(input)||input<0||
    (limit!==null&&(!Number.isSafeInteger(limit)||limit<1)))throw new RangeError('입력 길이 또는 최대 출력 설정을 확인하세요.');
  const free=Math.max(0,context-input),room=limit===null?free:Math.min(free,limit);
  const goal=Number(desired);
  const valid=Number.isSafeInteger(goal)&&goal>0&&goal<=1048576;
  return {context,input,limit,free,room,overflow:Math.max(0,input-context),valid,
    missing:valid?Math.max(0,goal-room):null,space:valid?Math.max(0,input+goal-context):null,
    limited:valid&&limit!==null&&limit<goal,goal:valid?goal:null};
}
function showBudget(ctx,input,cap){
  function present(){
    const m=outputBudget(ctx,input,cap,$('roomTarget').value);
    $('roomUsage').textContent='전체 '+fmt(ctx)+'토큰 중 입력 '+fmt(input)+'토큰'+(m.overflow?' · '+fmt(m.overflow)+'토큰 초과':'');
    $('roomInput').style.width=Math.min(100,100*input/ctx)+'%';
    $('roomOut').style.width=(100*m.room/ctx)+'%';
    $('roomAmount').textContent=fmt(m.room)+'토큰 사용 가능';
    $('roomLimit').textContent=m.limit===null?'별도 상한 없음':'설정 상한 '+fmt(m.limit);
    $('roomAdjust').hidden=m.limit===null;
    $('roomNote').classList.toggle('tight',!m.valid||m.missing>0);
    $('roomNote').textContent=!m.valid?'1부터 1,048,576까지 정수를 입력하세요.':m.missing?
     '목표보다 '+fmt(m.missing)+'토큰 부족합니다.':'목표를 담을 공간이 있습니다.';
    const info=[];
    if(m.limited)info.push('최대 출력 설정에 '+fmt(m.limit)+'토큰 상한이 있습니다. 비워 두면 남은 문맥까지 쓸 수 있습니다.');
    if(m.space){
      if(m.goal>ctx)info.push('목표가 이 실행기의 문맥보다 큽니다.');
      else info.push('같은 문맥에서 목표를 담으려면 입력을 '+fmt(m.space)+'토큰 이상 줄여야 합니다.');
      if(ctx<1048576&&m.goal+input<=1048576)info.push('긴 문맥이 필요하면 다음 실행 시 Long을 선택할 수 있습니다.');
      if(m.goal+input>1048576)info.push('입력과 목표의 합이 Long의 문맥 한도도 넘습니다.');
    }
    if(m.valid&&m.limit!==null&&m.limit>m.free)info.push('현재 상한이 남은 공간보다 큽니다. 한도를 비우거나 줄이세요.');
    info.push('내부 추론과 최종 답변이 이 공간을 나눠 씁니다.');
    $('roomDetail').textContent=info.join(' ');
  }
  $('roomTarget').oninput=present;
  const set=n=>{$('roomTarget').value=String(n);present()};
  $('room32').onclick=()=>set(32768);
  $('room64').onclick=()=>set(65536);
  $('roomAdjust').onclick=()=>{$('roomDlg').close();showOptions()};
  present();$('roomDlg').showModal();$('roomDone').focus();
}
$('count').onclick=async()=>{
  const c=current;
  if(c.busy)return toast('응답이 끝나면 토큰 수를 확인할 수 있습니다.');
  if(closed)return;
  const checkProfile=profile,at=c.messages.length,effort=c.effort;
  const draft={role:'user',text:$('question').value,attach:c.pending.slice(),form:c.form};
  if(!draft.text.trim()&&!draft.attach.length)return toast('질문이나 자료를 먼저 넣어주세요.');
  const plan=FileWire.plan(LocalForms.history([...c.messages,draft]),profile.system,files,toWire);
  const messages=plan.messages;
  $('count').disabled=true;$('count').textContent='계산 중';
  try{
    const response=await FileWire.request('/v1/chat/completions/input_tokens',
      {model:'mistral-5-nano-local',messages,reasoning_effort:c.effort,...LocalForms.wire(c.form)},plan,
      {method:'POST',headers:{...local,'X-Nano-Mode':profile.route},redirect:'error'});
    const r=await response.json();
    if(!response.ok||!Number.isSafeInteger(r.input_tokens))throw new Error(r.error?.message||'현재 엔진에서 토큰 확인을 지원하지 않습니다.');
    if(c===current&&!c.busy){
      if(profile!==checkProfile||draft.form!==c.form||effort!==c.effort||at!==c.messages.length||draft.text!==$('question').value||
          draft.attach.length!==c.pending.length||draft.attach.some((x,i)=>x!==c.pending[i])){
        toast('입력이나 설정이 바뀌었습니다. 토큰 수를 다시 확인해 주세요.');return;
      }
      if(document.querySelector('dialog[open]'))return;
      resetError();showBudget(server.context,r.input_tokens,checkProfile.maxlen);
    }
  }catch(e){if(c===current)resetError(e.message)}
  finally{$('count').disabled=false;$('count').textContent='토큰 확인'}
};
$('question').oninput=resize;
$('effort').onchange=()=>current.effort=$('effort').value;
$('question').onkeydown=e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==='Enter'&&!e.shiftKey&&!e.altKey&&!current.busy){e.preventDefault();if(!e.repeat)send()}
  if(e.key==='Escape'&&current.busy)send();
};
document.addEventListener('keydown',e=>{
  if(e.isComposing||document.querySelector('dialog[open]'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();newChat()}
  if(e.key==='Escape'&&mobile())document.body.classList.remove('fold');
});
const files=new Map();
// Server validation runs once on upload. The original browser string is
// immutable and shared with any full attachment while this file is open.
// Excerpts still come from the server and never carry the full source.
const originalText=new WeakMap();
function fullDocument(f){
  return {mode:'full',name:f.name,rows:f.lines,total:f.lines,hits:f.lines,omitted:0,
    ranges:'전체',bytes:f.size,full_bytes:f.size,text:originalText.get(f)};
}
let selectedFile=null,selectedPart=null,nextMode='full',version=0;
function forget(id,keepalive=false){
  files.delete(id);
  fetch('/lab/forget',{method:'POST',headers:local,body:JSON.stringify({id}),redirect:'error',keepalive}).catch(()=>{});
}
function refreshFiles(){
  $('fileRail').hidden=!files.size;
  const list=$('fileList');list.replaceChildren();
  for(const f of files.values()){
    const wrap=node('div','thread');
    const item=button(f.name,'file',()=>openFile(f,f.lastMode));item.className='item';
    item.lastChild.replaceWith(node('span','',f.name));
    wrap.append(item,button('자료 닫기','close',()=>{forget(f.id);refreshFiles();toast('목록에서 닫았습니다. 이전 대화의 첨부는 유지됩니다.')},true));
    list.append(wrap);
  }
}
const ways={
  full:['','전체 원문을 보냅니다. 문맥 한도를 넘으면 줄 범위를 지정해 주세요.',''],
  cells:['찾을 셀 값','첫 행은 제목으로 포함합니다. 여러 값은 줄을 바꿔 입력하세요. 대소문자와 양 끝 공백은 무시합니다.','SK-1732\nSK-7312'],
  keyed:['찾을 열의 값','한 줄에 하나씩 적으세요. 검색한 값이 여러 행에 있으면 한 행으로 임의 선택하지 않습니다. 미리 보기에서 모델을 거치지 않고 원본 값을 복사할 수 있습니다.','SK-00045\nSK-00081'],
  stats:['포함할 값','이 PC에서 합계, 평균, 최솟값과 최댓값을 계산하고 집계표만 보냅니다. 숫자 열의 빈칸은 제외합니다. 필터 값은 한 줄에 하나씩 적으세요.','예시 상품 번호 또는 지역 이름'],
  literal:['찾을 문구','일치하는 모든 줄과 앞뒤 한 줄을 보냅니다. 대소문자를 구분하지 않습니다.','function calculate'],
  lines:['줄 번호','첫 줄은 1입니다. 여러 범위는 쉼표로 구분하세요.','7, 10-18, 50'],
  sections:['구역 검색어','제목과 본문에서 낱말이나 식별 기호를 찾습니다. 여러 검색어는 한 줄에 한 묶음씩 입력하세요. 일부만 발췌하므로 빠진 내용이 있는지 확인하세요.','ZX-1049 정기 점검\n남부 창고 일정'],
  rank:['관련 낱말','낱말이 겹치는 상위 12줄과 주변 한 줄씩을 보냅니다. 빠진 자료가 있을 수 있습니다.','환불 조건 배송비']
};
function invalidate(){
  version++;selectedPart=null;
  $('cellResult').hidden=true;$('exactValues').textContent='';
  $('previewBox').hidden=true;$('preview').textContent='';$('fileErr').textContent='';$('attach').disabled=true;
  $('previewButton').disabled=false;
}
function statsOptions(){
  if($('statsValue').children.length)return;
  const cols=selectedFile.columns||[];
  for(const id of ['statsValue','statsGroup','statsWhere']){
    const elem=$(id);
    const blank=node('option','',id==='statsValue'?'숫자 열 선택':id==='statsGroup'?'전체 합계':'사용 안 함');
    blank.value='-1';elem.append(blank);
    const group=document.createDocumentFragment();
    cols.forEach((value,i)=>{
      const opt=node('option','',(i+1)+'열 · '+(value||'제목 없음'));
      opt.value=String(i);group.append(opt);
    });elem.append(group);
  }
}
function setupKeyFields(){
  for(const id of ['keyColumn','returnColumn']){
    const select=$(id);
    if(select.children.length)continue;
    const items=document.createDocumentFragment();
    items.append(new Option('열 선택','-1'));
    selectedFile.columns.forEach((value,i)=>items.append(new Option((i+1)+'열 · '+(value||'제목 없음'),String(i))));
    select.append(items);
  }
}
$('keyColumn').onchange=$('returnColumn').onchange=invalidate;
$('copyValues').onclick=()=>{if(selectedPart?.mode==='keyed')copyText(JSON.stringify(selectedPart.cells))};
function statsReset(){
  invalidate();
  $('lookupBox').hidden=$('statsWhere').value==='-1';
}
for(const k of ['statsValue','statsGroup','statsWhere'])$(k).onchange=statsReset;
function changeMode(){
  invalidate();
  const mode=$('how').value,[label,hint,example]=ways[mode];
  $('includeOriginal').checked=false;
  $('includeOriginalRow').hidden=mode==='full'||mode==='stats'||!originalText.has(selectedFile)||
    current.pending.some(p=>p.mode==='full'&&p.name===selectedFile.name&&p.text===originalText.get(selectedFile));
  $('lookupName').textContent=label;
  $('docHint').textContent=mode==='full'&&selectedFile?.table&&selectedFile.lines>12000?
    '전체 표를 읽습니다. 특정 항목의 값을 정확히 찾을 때는 셀 값 일치에서 키를 한 줄에 하나씩 적어 주세요.':hint;
  $('query').placeholder=example;
  $('lookupBox').hidden=mode==='full';$('previewButton').hidden=mode==='full';
  $('statsFields').hidden=mode!=='stats';$('keyFields').hidden=mode!=='keyed';
  $('previewButton').textContent=mode==='stats'?'계산 미리 보기':'미리 보기';
  if(mode==='stats'){statsOptions();statsReset();$('statsValue').focus()}
  else if(mode==='keyed'){setupKeyFields();$('keyColumn').focus()}
  else if(mode==='full')preview();else $('query').focus();
}
function openFile(f,mode){
  selectedFile=f;$('fileInfo').textContent=f.name+' · '+fmt(f.lines)+'행 · '+bytes(f.size);
  $('how').querySelector('[value=cells]').disabled=!f.table;
  $('how').querySelector('[value=stats]').disabled=!f.table||!f.columns?.length;
  $('how').querySelector('[value=keyed]').disabled=!f.table||!(f.columns?.length>=2);
  $('keyColumn').replaceChildren();$('returnColumn').replaceChildren();
  for(const col of ['statsValue','statsGroup','statsWhere'])$(col).replaceChildren();
  $('how').value=mode==='cells'&&!f.table?'literal':mode;
  $('query').value='';$('fileDlg').showModal();changeMode();
}
async function preview(){
  invalidate();const v=version;
  $('previewButton').disabled=true;
  try{
    const args={id:selectedFile.id,mode:$('how').value,query:$('query').value,near:1,limit:12};
    if(args.mode==='keyed'){
      args.where=Number($('keyColumn').value);args.value=Number($('returnColumn').value);
      if(args.value<0||args.where<0)throw new Error('찾을 열과 가져올 열을 모두 선택해 주세요.');
    }
    if(args.mode==='stats'){
      args.value=Number($('statsValue').value);args.group=Number($('statsGroup').value);args.where=Number($('statsWhere').value);
      if(args.value<0)throw new Error('계산할 숫자 열을 골라 주세요.');
      if(args.where<0)args.query='';
    }
    const r=args.mode==='full'&&originalText.has(selectedFile)?fullDocument(selectedFile):
      await api('select',args);
    if(v!==version)return;
    selectedPart=r.mode==='full'?FileWire.note(r,selectedFile):r;
    $('counter').textContent=fmt(r.rows)+' / '+fmt(r.total)+'행 · '+(r.mode==='stats'?fmt(r.hits)+'개 그룹 · ':'')+bytes(r.bytes)+
      (r.omitted?' · 검색 결과 중 '+fmt(r.omitted)+'곳 제외':'')+(r.text.length>3200?' · 미리 보기 일부':'');
    if(r.mode==='keyed'){
      const v=JSON.stringify(r.cells);
      $('exactValues').textContent=v.length<=3200?v:v.slice(0,3200)+'\n… 화면은 일부만 표시합니다. 복사에는 전체가 포함됩니다.';
      $('cellResult').hidden=false;
    }
    $('preview').textContent=r.text.slice(0,3200)+(r.text.length>3200?'\n…':'');
    $('previewBox').hidden=false;$('attach').disabled=false;
  }catch(e){if(v===version)$('fileErr').textContent=e.message}
  finally{if(v===version)$('previewButton').disabled=false}
}
$('how').onchange=changeMode;
$('query').oninput=invalidate;
$('query').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();preview()}
};
$('previewButton').onclick=preview;
$('attach').onclick=()=>{
  if(!selectedPart)return;
  selectedFile.lastMode=selectedPart.mode;
  files.set(selectedFile.id,selectedFile);refreshFiles();
  current.warming?.ctl.abort();current.warmed=null;
  if(!$('includeOriginalRow').hidden&&$('includeOriginal').checked&&originalText.has(selectedFile)&&
       !current.pending.some(p=>p.mode==='full'&&p.name===selectedFile.name&&p.text===originalText.get(selectedFile))){
    current.pending.push(FileWire.note(fullDocument(selectedFile),selectedFile));
  }
  current.pending.push(selectedPart);
  $('fileDlg').close();showPending();
  if(mobile())document.body.classList.remove('fold');
  $('question').focus();
};
$('fileDlg').onclose=()=>{
  if(selectedFile&&!files.has(selectedFile.id))forget(selectedFile.id);
  selectedFile=null;invalidate();
  for(const id of ['statsValue','statsGroup','statsWhere'])$(id).replaceChildren();
};
addEventListener('pagehide',e=>{
  if(e.persisted)return;
  for(const id of files.keys())forget(id,true);
  if(selectedFile)forget(selectedFile.id,true);
});
function choose(mode){
  nextMode=mode;$('textFile').value='';$('textFile').accept=mode==='cells'?'.csv,.tsv':'';
  $('textFile').click();
}
$('doc').onclick=$('readall').onclick=()=>choose('full');
$('findrows').onclick=()=>choose('cells');
$('findcode').onclick=()=>choose('literal');
function decodeFile(data){
  const a=new Uint8Array(data);
  const code=a[0]===255&&a[1]===254?'utf-16le':a[0]===254&&a[1]===255?'utf-16be':'utf-8';
  try{return new TextDecoder(code,{fatal:true}).decode(data)}
  catch{
    try{return new TextDecoder('euc-kr',{fatal:true}).decode(data)}
    catch{throw new Error('인코딩을 확인하세요. 텍스트를 UTF-8로 저장하면 읽을 수 있습니다.')}
  }
}
$('textFile').onchange=async()=>{
  const f=$('textFile').files[0];if(!f)return;
  try{
    if(f.size>24*1048576)throw new Error('자료는 24 MiB까지 열 수 있습니다.');
    const text=decodeFile(await f.arrayBuffer());
    if(text.includes('\0'))throw new Error('텍스트, 소스 코드, CSV 또는 TSV를 열어 주세요.');
    const fd=await api('add',{name:f.name,text});
    originalText.set(fd,text);
    openFile(fd,nextMode);
  }catch(e){resetError(e.message)}
};
let draftSource=null;
$('extract').onclick=async()=>{
  const c=current,text=$('question').value;
  const header=text.split('\n',1)[0],type=header.includes('\t')?'tsv':header.includes(',')?'csv':'txt';
  try{
    const fd=await api('add',{name:'입력 자료.'+type,text});
    if(c!==current||text!==$('question').value){forget(fd.id);return}
    originalText.set(fd,text);
    draftSource={id:fd.id,c,text};
    openFile(fd,fd.table?'cells':'literal');
  }catch(e){resetError(e.message)}
};
$('fileDlg').addEventListener('close',()=>{
  if(!draftSource)return;
  const {id,c,text}=draftSource;
  if(files.has(id)&&c===current&&text===$('question').value){
    $('question').value='';resize();toast('자료를 첨부했습니다. 질문을 적어 주세요.');
  }
  draftSource=null;
});
const validImage=u=>typeof u==='string'&&u.length<=17*1048576&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(u);
function imageFile(f){
  const dest=current;
  if(f.size>12*1048576||!['image/jpeg','image/png','image/webp'].includes(f.type))return resetError('12 MiB 이내의 JPG, PNG, WebP 이미지를 선택하세요.');
  const reader=new FileReader();
  reader.onerror=()=>resetError('이미지를 읽지 못했습니다.');
  reader.onload=()=>{
    if(!validImage(reader.result))return resetError('이미지 형식을 확인하세요.');
    dest.warmed=null;dest.pending.push({name:f.name||'이미지',mode:'photo',url:reader.result});
    if(dest===current)showPending();
    if(server.mode!=='vision'){
      if(server.nativeVision&&profile.route==='fast')toast('첫 이미지 요청에서 이미지 인코더를 불러옵니다.');
      else toast('이미지를 전송하면 기존 Vulkan으로 전환하고 캐시를 비웁니다.');
    }
  };
  reader.readAsDataURL(f);
}
$('img').onclick=()=>{$('imgFile').value='';$('imgFile').click()};
$('imgFile').onchange=()=>{if($('imgFile').files[0])imageFile($('imgFile').files[0])};
$('question').addEventListener('paste',e=>{
  for(const f of e.clipboardData.files)if(f.type.startsWith('image/')){e.preventDefault();imageFile(f)}
});
$('export').onclick=()=>{
  if(current.busy)return toast('현재 답변이 끝나면 저장할 수 있습니다.');
  const v={format:'nano-local-v1',name:current.name,effort:current.effort,draft:current.draft,
    messages:current.messages.map(({role,text,attach,form})=>({role,text,attach,form:LocalForms.exportValue(form)})),
    pending:current.pending,form:LocalForms.exportValue(current.form)};
  const link=node('a');link.download='Nano-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(v)],{type:'application/json'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
function restoreFiles(a){
  if(!a)return [];
  if(!Array.isArray(a))throw new Error();
  return a.map(f=>{
    if(typeof f.name!=='string')throw new Error();
    const name=f.name.slice(0,180);
    if(f.mode==='photo'&&validImage(f.url))return {name,mode:'photo',url:f.url};
    if(!Object.hasOwn(ways,f.mode)||typeof f.text!=='string'||typeof f.ranges!=='string'||!Number.isSafeInteger(f.rows))throw new Error();
    return {name,text:f.text,mode:f.mode,ranges:f.ranges.slice(0,1400),rows:f.rows};
  });
}
$('restore').onclick=()=>{$('chatFile').value='';$('chatFile').click()};
$('chatFile').onchange=async()=>{
  const f=$('chatFile').files[0];if(!f)return;
  if(f.size>100*1048576)return resetError('대화 파일이 100 MiB를 초과합니다.');
  try{
    const v=JSON.parse(await f.text());
    if(v.format!=='nano-local-v1'||typeof v.name!=='string'||!Array.isArray(v.messages)||typeof v.draft!=='string')throw new Error();
    const messages=v.messages.map(m=>{
      if(!['user','assistant'].includes(m.role)||typeof m.text!=='string')throw new Error();
      return {role:m.role,text:m.text,attach:restoreFiles(m.attach),form:m.role==='user'?LocalForms.restore(m.form):null};
    });
    const pending=restoreFiles(v.pending),form=LocalForms.restore(v.form);
    const c=newChat();
    Object.assign(c,{name:v.name.slice(0,80)||'불러온 대화',messages,pending,form,draft:v.draft,effort:['max','high','low'].includes(v.effort)?v.effort:'max'});
    $('question').value=c.draft;$('effort').value=c.effort;resize();draw();
  }catch{resetError('Nano에서 내보낸 JSON 대화 파일을 확인하세요.')}
};
$('powerBtn').onclick=async()=>{
  if(!confirm('서버와 모델을 종료할까요? 대화는 창이 열린 동안 내보낼 수 있습니다.'))return;
  try{
    await api('stop',{});closed=true;
    $('statusText').textContent='서버 종료';$('status').dataset.state='error';$('send').disabled=true;
    $('runtime').textContent='서버가 종료되었습니다. 다시 실행하고 창을 새로 고치세요.';
    toast('모델과 서버를 종료했습니다.');
  }catch(e){resetError(e.message)}
};
newChat();poll();
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!closed)poll()});
setInterval(()=>{if(!document.hidden&&!closed&&!watching)poll()},3000);
setInterval(()=>{if((current?.busy||current?.warming)&&!document.hidden)tick()},210);
