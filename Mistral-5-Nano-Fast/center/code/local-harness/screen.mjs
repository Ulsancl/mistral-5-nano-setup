// Only explicit /qscreen requests reach this classifier. It never grants OS control.
// The window owner chooses read vs interaction in M5Window on first connection.
export function screenScope(request,mode,codeReview){
 const q=String(request||'').normalize('NFC').slice(0,16000);
 const exit=/^(?:창|화면|대상)?\s*(?:연결\s*해제|접속\s*해제|disconnect|release)/i.test(q);
 const stop=/(?:읽기\s*전용|읽기만|(?:^|\s)보기만|조회만|열람만|읽어만|보여주기만|화면만\s*읽|조작\s*(?:없이|금지)|아무\s*것도\s*(?:조작|실행|누르|클릭|건드리|바꾸|변경|수정)|\b(?:just read|read[ -]only|only read|no interaction|do not interact|no actions)\b)/i.test(q);
 const avoidInput=/(?:입력|타이핑)(?:은|는|을|를)?\s*(?:금지|하지\s*(?:마|말))|\b(?:do not|don't|never)\s+(?:enter|type|fill)\b/i.test(q);
 const avoidClick=/(?:버튼(?:은|을)?\s*)?(?:누르지|클릭하지|누르지는)\s*(?:마|말)|클릭\s*금지|\b(?:do not|don't|never)\s+click\b/i.test(q);
 const viewAction=/(?:미리보기|미리\s*보여|결과\s*(?:보기|버튼)|버튼.{0,8}눌러|펼쳐|접어\s*줘|스크롤|\b(?:preview|expand|collapse|scroll)\b)/i.test(q);
 const preserve=/(?:입력\s*값|모든\s*값|입력란|필드|값들|내용|항목들|설정값)(?:은|는|을|를|도)?\s*(?:그대로|유지|(?:변경하|바꾸|수정하|고치)지\s*(?:마|말))|(?:수정|변경)(?:은|는)?\s*(?:없이|하지\s*(?:마|말)).{0,12}미리\s*보기|\b(?:no edits|unchanged|do not change any values)\b/i.test(q);
 const scoped=/(?:나머지|다른|그\s*외)(?:\s*(?:것|건|값|항목|입력|지점|필드|설정|내용|부분|칸))?(?:은|는|을|를)?\s*(?:고치|만지|건드리|바꾸|수정하|변경하)지\s*(?:마|말)/i.test(q);
 // A restriction on one named part should not turn an explicit change to another part into a review.
 const excluded=[...q.matchAll(/(?:^|[,\s])([A-Za-z0-9가-힣_-]{1,24}?)(?:은|는|을|를)\s*(?:절대\s*)?(?:건드리|손대|만지|고치|바꾸|수정하|변경하)지\s*(?:말|마)/gu)].map(z=>z[1]);
 const named=excluded.length>0&&excluded.every(z=>!/^(?:전체|내용|화면|문서|파일|창|데이터|전부|입력값|설정|설정값|수정|지금|변경|상태|모든것|이것|그것|아무것)$/.test(z))&&/(?:바꿔|바꾸고|설정해|적용해|켜고|끄고|수정해|변경해|변경하고|추가해|입력해)/.test(q);
 const read=mode==='plan'||stop||(codeReview&&!scoped&&!named&&!(viewAction&&preserve));
 const denied=new Set();
 if(avoidInput)for(const a of ['set','fill'])denied.add(a);
 if(avoidClick)denied.add('press');
 if(preserve)for(const a of ['fill','set','toggle','select'])denied.add(a);
 return {exit,read,denied:[...denied]};
}
