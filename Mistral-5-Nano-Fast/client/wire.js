'use strict';
// Only a fresh, local, unmodified first file may be sent by reference.
 // A following text excerpt remains inline, in its original position.
// The random IDs and digests never appear in exports, model input or chat history.
const FileWire=(()=>{
  const tickets=new WeakMap();
  function note(part,file){
    if(part.mode==='full'&&part.bytes>=32768&&file.digest){
      tickets.set(part,{id:file.id,digest:file.digest,name:file.name,snapshot:part.text});
    }
    return part;
  }
  function plan(history,system,open,inline){
    const messages=[],refs=[],saved=[];
    if(system)messages.push({role:'system',content:system});
    for(const m of history){
      const eligible=m.role==='user'&&m.attach?.length>0&&
        (m.attach.length===1||m.attach.slice(1).every(f=>['cells','lines','literal','rank','sections','stats','keyed'].includes(f.mode)));
      const attachment=eligible?m.attach[0]:null;
      const t=attachment?tickets.get(attachment):null;
      if(t&&attachment.mode==='full'&&t.snapshot===attachment.text&&t.name===attachment.name&&open.has(t.id)){
        refs.push({index:messages.length,id:t.id,digest:t.digest});
        saved.push({index:messages.length,raw:m});
        messages.push(m.attach.length===1?{role:'user',content:m.text}:inline({...m,attach:m.attach.slice(1)}));
      }else messages.push(inline(m));
    }
    return {messages,refs,expand(){
      const copy=messages.slice();
      for(const {index,raw} of saved)copy[index]=inline(raw);
      return copy;
    }};
  }
  async function request(endpoint,body,plan,options,transport=fetch){
    const post=(path,payload)=>transport(path,{...options,body:JSON.stringify(payload)});
    if(!plan.refs.length)return post(endpoint,body);
    const path=endpoint==='/v1/chat/completions'?'/lab/chat-refs':
               endpoint==='/v1/chat/completions/input_tokens'?'/lab/count-refs':null;
    if(!path)return post(endpoint,{...body,messages:plan.expand()});
    const response=await post(path,{...body,local_files:plan.refs});
    // Only this marker, returned before a request enters the inference engine,
    // permits one inline retry. Never replay an engine or transport failure.
    if(response.status!==410||response.headers.get('X-Nano-Inline')!=='required')return response;
    options.signal?.throwIfAborted();
    return post(endpoint,{...body,messages:plan.expand()});
  }
  return {note,plan,request};
})();
if(typeof module==='object'&&module.exports)module.exports=FileWire;
