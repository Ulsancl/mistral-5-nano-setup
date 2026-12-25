// M5 automatic summarization guard. Only applies when the server's prompt
// is dominated by immutable context. Never touch permission or file-read checks.
const capacity=1048576;
export function mutableBytes(body) {
  if(body.model!=='m5-code-high'||!Array.isArray(body.messages))return null;
  if(!body.messages.some(m=>m.role==='user'))return null;
  const history=body.messages.filter(m=>m.role!=='system'&&m.role!=='developer');
  return Buffer.byteLength(JSON.stringify(history),'utf8');
}
export function usageObserver(bytes) {
  let carry='',info=null;
  return {
    observe(piece) {
      if (bytes===null)return;
      try {
        // Parse only a server-supplied usage event. No answer content,
        // original prompt or stream data is saved in the session record.
        carry+=Buffer.from(piece.buffer,piece.byteOffset,piece.byteLength).toString('latin1');
        let e;
        while((e=carry.indexOf('\n'))>=0){
          const line=carry.slice(0,e);carry=carry.slice(e+1);
          if(!line.startsWith('data:')||!line.includes('"usage"')||!line.includes('"prompt_tokens"'))continue;
          const u=JSON.parse(line.slice(5)).usage;
          const p=u?.prompt_tokens,n=u?.completion_tokens;
          if(Number.isSafeInteger(p)&&Number.isSafeInteger(n)&&p>0&&n>=0&&p+n<=capacity)
            info={input:p,generated:n,mutable:bytes,at:Date.now()};
        }
        if(carry.length>131072)carry='';
      }catch{carry=''}
    },
    result() {return info}
  };
}
export function deferAuto(e,s){
  if(e.hook_event_name!=='PreCompact'||e.trigger!=='auto'||e.agent_id||!s.code||
     !s.turn||s.finished||s.busy||s.interrupted||s.fault)return false;
  const data=s?.lastWindow;
  if(!data||data.turn!==s.turn||Date.now()-data.at>300000||Date.now()<data.at)return false;
  const {input,generated,mutable}=data;
  if(![input,generated,mutable].every(Number.isSafeInteger)||input<=0||generated<0||mutable<=0)return false;
  // If an ordinary request or a truly large conversation reached the
  // configured threshold, leave Qwen's native compaction decision intact.
  // Using UTF-8 bytes as an upper bound avoids treating a large user or
  // tool message as immutable. Keep the native 20,000 summary + 13,000 compaction reserve.
  if(input<capacity*.80||input+generated>=capacity-33000)return false;
  // Protect a fresh large pending tool payload as well as the known
  // committed history. Let Qwen handle media/unknown/large inputs.
  if(s.pendingPressure && s.pendingPressure.request===s.request && (s.pendingPressure.media||
      input+generated+Math.ceil(s.pendingPressure.bytes/3)+1024>=capacity-23000))return false;
  if(mutable+generated*4>=capacity*.45)return false;
  return true;
}
export function onCompaction(e,s) {
  if(!deferAuto(e,s))return null;
  return {decision:'block',reason:'고정 문서가 대부분이며 대화와 다음 도구 호출의 여유가 있습니다. 자동 요약을 다음 검사 시점까지 미룹니다.'};
}
