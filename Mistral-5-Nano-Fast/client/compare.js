'use strict';
// Text comparisons run entirely on this page. They do not modify chat messages,
// transform the model's response or submit source material anywhere.
const SourceCompare=(()=>{
  const space=/\s/u, step=(s,i)=>s.codePointAt(i)>65535?2:1;
  function compare(a,b,skip=true){
    let i=0,j=0,n=0,m=0,d=0,where=null;
    while(i<a.length||j<b.length){
      if(skip){
        while(i<a.length&&space.test(a[i]))i++;
        while(j<b.length&&space.test(b[j]))j++;
      }
      if(i===a.length&&j===b.length)break;
      const p=a.codePointAt(i),q=b.codePointAt(j);
      if(p!==q){
        if(!where)where={source:i,reply:j,index:Math.max(n,m)+1};
        d++;
      }
      if(i<a.length){i+=step(a,i);n++}
      if(j<b.length){j+=step(b,j);m++}
    }
    return {exact:a===b,equal:d===0,before:n,after:m,positions:d,first:where,skip};
  }
  function whitespace(original,reply){
    const source=original.replace(/\s+/gu,'');
    let p=0,ok=true;
    const result=reply.replace(/\S+/gu,part=>{
      const begin=p;
      for(const ch of part){
        if(p>=source.length){ok=false;break}
        p+=step(source,p);
      }
      return source.slice(begin,p);
    });
    return ok&&p===source.length&&source.length>0?result:null;
  }
  function candidates(msg,prior){
    const choices=[];
    const add=(label,text)=>{if(text?.trim()&&!choices.some(x=>x.text===text))choices.push({label,text})};
    for(const f of msg.attach||[])if(f.mode!=='photo')add(f.name,f.text);
    const raw=msg.text||'';
    const first=raw.indexOf('\n');
    if(first>=0)add('첫 줄의 지시문을 뺀 부분',raw.slice(first+1).replace(/^\r?\n/,''));
    if(prior?.role==='assistant')add('이전 답변',prior.text);
    add('질문 전체',raw);
    return choices;
  }
  function warn(msg,reply){
    if(!msg||!reply||msg.role!=='user')return false;
    // Only a visual hint for explicitly requested spacing-only edits.
    const line=msg.text.split('\n',1)[0];
    if(!/(?:띄어\s*쓰기|공백|간격)\s*만/.test(line))return false;
    const source=candidates(msg)[0]?.text;
    if(!source||source===msg.text)return false;
    return !compare(source,reply,true).equal;
  }
  return {compare,whitespace,candidates,warn};
})();
if(typeof module==='object'&&module.exports)module.exports=SourceCompare;
