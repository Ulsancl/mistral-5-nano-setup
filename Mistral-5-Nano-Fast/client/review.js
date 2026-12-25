'use strict';
const ReplyChecks=(()=>{
 const fence=(line)=>line.match(/^[ \t]{0,3}(\x60{3,}|~{3,})[ \t]*([^\n]*)$/);
 const mixed=/[가-힣ァ-ヺぁ-ゖー\p{Script=Han}]+/gu;
 function inspect(text,query='',stopped=false){
   const issues=[],py=[],json=[],flags=[];
   const lines=text.split(/\r\n?|\n/);
   let code=null,language='',from=0,kind='';let count=0;
   const asPython=/^(?:py|python|python3)$/i;
   let offset=0;
   for(let i=0;i<lines.length;i++){
     const row=lines[i],hit=fence(row),start=offset;
     offset+=row.length;
     if(i+1<lines.length)offset+=text.startsWith('\r\n',offset)?2:1;
     if(hit){
       if(code==null){code=hit[1];language=hit[2].trim().split(/\s+/)[0];from=i+1;continue}
       if(code[0]===hit[1][0]&&hit[1].length>=code.length&&hit[2].trim()===''){
         count++;
         const dest=asPython.test(language)?py:/^json$/i.test(language)?json:null;
         if(dest&&dest.length<10)dest.push({at:from+1,text:lines.slice(from,i).join('\n')});
         code=null;continue;
       }
     }
     if(code!=null)continue;
     if(flags.length<8){
       for(const m of row.matchAll(mixed)){
         const value=m[0],a=value.search(/[가-힣]/u),b=value.search(/[ァ-ヺぁ-ゖー]|\p{Script=Han}{2}/u);
         if(a<0||b<0)continue;
         const first=Math.max(0,Math.max(a,b)-16);
         flags.push({at:i+1,word:value.length<=60?value:value.slice(first,first+42),start:start+m.index,end:start+m.index+value.length});if(flags.length>=8)break;
       }
     }
   }
   if(stopped)issues.push('출력 한도에 닿아 응답이 잘렸습니다.');
   if(code!=null)issues.push(from+'번째 줄에 열린 코드 블록의 끝을 찾지 못했습니다.');
   if(flags.length)issues.push('한글에 가나 또는 한자가 붙어 있습니다. 의도한 표기인지 확인하세요. '+flags.map(x=>x.at+'행 '+x.word).join(' / '));
   const y=text.trim();
   if(count===0&&!code&&/^(?:async\s+)?def\s+\w+|^from\s+[a-zA-Z_]+\s+import\s+|^import\s+[a-zA-Z_]/.test(y))py.push({at:1,text});
   if(!count&&!code&&/\bjson\b/i.test(query)&&y)json.push({at:1,text});
   for(const part of json){
     try{JSON.parse(part.text);kind='JSON 구문 확인'}
     catch{issues.push(part.at+'행에서 시작하는 내용을 JSON으로 읽을 수 없습니다.')}
   }
   let chars=0;for(const _ of text)chars++;
   return {lines:lines.length,chars,flags,issues,py,json:json.length,blocks:count,kind};
 }
 function repairDraft(text,a){
   if(!a.flags.length||text.length>63000||text.includes('{{')||text.includes('}}')||/^\s*[\[{]/.test(text))return null;
   let body='',pos=0;
   const lines=[];
   for(const [i,x]of a.flags.entries()){
     if(x.end-x.start>60||x.start<pos||text.slice(x.start,x.end)!==x.word)return null;
     const name='표현'+(i+1);
     lines.push(name+' = '+x.word);
     body+=text.slice(pos,x.start)+'{{'+name+'}}';pos=x.end;
   }
   body+=text.slice(pos);
   return {body,text:'다음은 한국어 답변에서 다른 문자가 섞인 어절입니다. 각 어절 전체를 문맥에 맞는 자연스러운 한국어로 고쳐 주세요. 원래 의미와 말투는 유지하고, 해당 어절만 칸에 넣으세요. 한국어로 고쳐 쓰기 어려운 고유명사는 원래 어절을 유지하세요.\n'+lines.join('\n')};
 }
 return {inspect,repairDraft};
})();
if(typeof module!=='undefined')module.exports=ReplyChecks;
