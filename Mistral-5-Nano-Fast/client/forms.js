'use strict';
// Ordinary chats are unaffected. The exact optional instructions and fixed text are visible to the user.
// No code execution, automatic retry, response rewriting or lookup in a different conversation.
const LocalForms=(()=>{
  const note='아래 양식에서 중괄호 두 겹으로 표시한 칸만 채워 주세요. 칸 이름을 키로 하고 채울 내용을 문자열 값으로 하는 JSON 객체 하나만 답하세요. 같은 이름은 한 번만 답하고 나머지 고정 문구는 답에 넣지 마세요.';
  const err=s=>{throw new Error(s)};
  const key=/^[\p{L}\p{N}\p{M}_ .-]{1,60}$/u;
  const good=s=>typeof s==='string'&&!/[\uD800-\uDFFF]/u.test(s);
  function prepare(body,native=false){
    if(!good(body)||body.length>65536||typeof native!=='boolean')err('양식은 올바른 문자로 65,536자 이내로 적어 주세요.');
    const fields=[],parts=[];
    let pos=0;
    for(const match of body.matchAll(/\{\{([^{}]*)\}\}/g)){
      const before=body.slice(pos,match.index);
      if(/\{\{|\}\}/.test(before)||before.endsWith('{')||body[match.index+match[0].length]==='}')err('중괄호 두 개로 칸 이름을 감싸 주세요.');
      const name=match[1];
      if(!key.test(name)||name.trim()!==name)err('칸 이름은 1~60자로 정하세요. 문자·숫자·중간 공백·밑줄·마침표·하이픈을 쓸 수 있습니다.');
      if(!fields.includes(name))fields.push(name);
      if(fields.length>32||parts.length>=1024)err('칸 이름은 32개, 중복을 포함한 위치는 1,024곳까지 넣을 수 있습니다.');
      parts.push({before,name});
      pos=match.index+match[0].length;
    }
    const end=body.slice(pos);
    if(/\{\{|\}\}/.test(end)||!parts.length)err('양식에 {{제목}}처럼 채울 칸을 표시하세요.');
    return {body,native,fields,parts,end};
  }
  function restore(value){
    if(value==null)return null;
    return prepare(value.body,value.native);
  }
  function wire(a){
    if(!a||!a.native)return {};
    const properties=Object.create(null);
    for(const n of a.fields)properties[n]={type:'string'};
    return {response_format:{type:'json_schema',json_schema:{name:'fill_form',strict:true,schema:{
      type:'object',properties,required:[...a.fields],additionalProperties:false
    }}}};
  }
  function history(messages){
    if(!messages.some(m=>m.form))return messages;
    return messages.map(m=>m.role==='user'&&m.form?{...m,text:m.text+'\n\n'+note+'\n\n'+m.form.body}:m);
  }
  function parse(raw){
    if(typeof raw!=='string'||raw.length>524288)err('양식용 JSON 응답의 길이를 확인해 주세요.');
    // Read exactly one flat object. Reject duplicate keys even when their spellings
    // differ by a JSON escape, and refuse non-string values or trailing data.
    let j=0;const values=new Map();
    const skip=()=>{while(j<raw.length&&' \t\r\n'.includes(raw[j]))j++};
    const invalid=()=>err('지정한 칸에 맞는 JSON 문자열 응답을 확인하세요.');
    function str(){
      skip();if(raw[j]!=='"')invalid();
      const a=j++;
      while(j<raw.length){
        const c=raw[j++];
        if(c==='\\'){j++;continue}
        if(c!=='"')continue;
        let s;
        try{s=JSON.parse(raw.slice(a,j))}catch{invalid()}
        if(!good(s))invalid();
        return s;
      }
      invalid();
    }
    skip();if(raw[j++]!=='{')invalid();
    do{
      const name=str();skip();
      if(values.size>=32||values.has(name))err('칸 이름이 중복되거나 너무 많습니다.');
      if(raw[j++]!==':')invalid();
      values.set(name,str());skip();
      if(raw[j]==='}'){j++;break}
      if(raw[j++]!==',')invalid();
    }while(true);
    skip();if(j!==raw.length)invalid();
    return values;
  }
  function fill(form,raw){
    const v=parse(raw);
    if(form.fields.length!==v.size||form.fields.some(n=>!v.has(n)))err('응답의 칸 이름이나 개수가 양식과 다릅니다.');
    let size=form.end.length,empty=0;
    for(const p of form.parts){
      size+=p.before.length+v.get(p.name).length;
      if(size>2097152)err('완성본이 너무 큽니다. 양식을 나눠 주세요.');
    }
    for(const s of v.values())if(!s.trim())empty++;
    return {text:form.parts.map(p=>p.before+v.get(p.name)).join('')+form.end,empty};
  }
  function exportValue(a){return a?{body:a.body,native:a.native}:undefined}
  return {note,prepare,wire,history,fill,restore,exportValue};
})();
