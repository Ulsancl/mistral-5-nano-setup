"""In-memory document selection. No shell, disk reads, networking or stored answers."""
from __future__ import annotations
from dataclasses import dataclass
from collections import Counter
import csv,io,unicodedata,re,math,time,threading,secrets,hashlib,json
from table_ops import headings,summarize
from sections import SectionIndex,LineIndex
from table_lookup import by_column
import heapq

MAX_BYTES=24*1024*1024
MAX_LINES=150000
WORD=re.compile(r'[a-z0-9가-힣]+(?:[-_.:/][a-z0-9가-힣]+)*',re.I)
def norm(s):
    return unicodedata.normalize('NFKC',s).casefold()

def tokens(s):
    ans=set()
    for t in WORD.findall(norm(s)):
        ans.add(t)
        if len(t)>2 and t[0].isascii():
            ans.update(x for x in re.split('[-_.:/]',t) if len(x)>1)
        if len(t)>=3 and '가'<=t[0]<='힣':
            ans.update(t[i:i+2] for i in range(len(t)-1))
    return ans

@dataclass(frozen=True)
class Fragment:
    text:str
    rows:int
    total:int
    ranges:str
    mode:str
    full_bytes:int
    bytes:int
    hits:int
    omitted:int=0

    def public(self):
        return {k:v for k,v in vars(self).items() if k!='text'}

def runs(lines):
    if not lines:return []
    groups=[];lo=hi=lines[0]
    for row in lines[1:]:
        if row==hi+1:hi=row
        else:groups.append((lo,hi));lo=hi=row
    groups.append((lo,hi))
    return groups

class Document:
    def __init__(self,name,text):
        if not isinstance(name,str):raise ValueError('파일 이름을 확인하세요.')
        self.name=name.rsplit('/',1)[-1].rsplit('\\',1)[-1]
        self.name=re.sub(r'[\x00-\x1f\x7f]',' ',self.name).strip()[:180] or '자료'
        if not isinstance(text,str) or '\x00' in text:raise ValueError('텍스트 형식의 자료를 선택하세요.')
        self.text=text
        raw=text.encode('utf8')
        self.size=len(raw)
        self.digest=hashlib.sha256(raw).hexdigest()
        if not text.strip():raise ValueError('자료가 비어 있습니다.')
        if self.size>MAX_BYTES:raise ValueError('한 파일은 최대 24 MiB까지 열 수 있습니다.')
        # csv.reader counts CR, LF or CRLF, not every Unicode separator.
        self.lines=[x.rstrip('\r\n') for x in io.StringIO(text,newline='')]
        if len(self.lines)>MAX_LINES:raise ValueError('한 파일은 15만 줄까지 열 수 있습니다.')
        self.is_table=self.name.lower().endswith(('.csv','.tsv'))
        self.lock=threading.Lock()
        self.columns=headings(self)
        self.stats={}
        self.wire_prefix=None
        self.words=None
        self.sections=None
        self.keyed=None
        self.lookup=None
        self.cells=None
        self.born=time.monotonic()
        self.selected={}

    def complete(self):
        return Fragment(self.text,len(self.lines),len(self.lines),'전체','full',self.size,self.size,len(self.lines))

    def table_index(self):
        # Preserve CSV quoting. Row boundaries can span physical lines.
        if self.cells is not None:return
        if not self.is_table:raise ValueError('셀 일치 검색은 CSV·TSV 파일에서 사용할 수 있습니다.')
        delim='\t' if self.name.lower().endswith('.tsv') else ','
        data=csv.reader(io.StringIO(self.text,newline=''),delimiter=delim,strict=True)
        idx={};prev=0;header=None;seen=0
        try:
            for record in data:
                span=(prev+1,data.line_num);prev=data.line_num
                if header is None:
                    header=span;continue
                for word in {norm(t.strip()) for t in record if 0<len(t.strip())<=512}:
                    idx.setdefault(word,[]).append(span)
                    seen+=1
                    if seen>550000:raise ValueError('표가 너무 큽니다. 줄 범위나 구문 검색을 이용하세요.')
        except csv.Error as ex:raise ValueError('표 형식을 해석할 수 없습니다. 구문 검색을 이용하세요.') from ex
        self.cells=(header,idx)

    def word_index(self):
        if self.words is not None:return
        words={};n=0
        for i,s in enumerate(self.lines,1):
            for t in tokens(s):
                if len(t)>128:continue
                words.setdefault(t,[]).append(i)
                n+=1
                if n>850000:raise ValueError('색인이 큽니다. 구문 검색이나 줄 범위를 이용하세요.')
        self.words=words

    def select(self,mode='full',query='',near=1,limit=12):
        if mode=='full':return self.complete()
        if not isinstance(query,str) or not query.strip() or len(query)>1500:raise ValueError('검색할 값이나 줄 범위를 입력하세요.')
        near=max(0,min(int(near),15));limit=max(1,min(int(limit),100))
        key=(mode,query,near,limit);N=len(self.lines)
        with self.lock:
            if key in self.selected:return self.selected[key]
            hit=[];omit=0;chosen=set()
            if mode=='cells':
                self.table_index()
                header,index=self.cells
                ks=list(dict.fromkeys(norm(t.strip()) for t in query.splitlines() if t.strip()))
                if not ks:raise ValueError('조회할 셀 값을 입력하세요.')
                for k in ks:
                    spans=index.get(k,[])
                    if not spans:raise ValueError(f'표에서 정확히 일치하는 셀을 찾지 못했습니다. {k[:80]}')
                    hit.extend(spans)
                for a,b in set(hit):chosen.update(range(a,b+1))
                if header:chosen.update(range(header[0],header[1]+1))
                hit=set(hit)
            elif mode=='lines':
                for spec in query.split(','):
                    m=re.fullmatch(r'\s*(\d+)(?:\s*[-:~]\s*(\d+))?\s*',spec)
                    if not m:raise ValueError('줄 번호는 7, 10-18과 같이 입력하세요.')
                    a=int(m[1]);b=int(m[2] or m[1])
                    if not 1<=a<=b<=N:raise ValueError(f'1~{N} 안에서 줄 번호를 선택하세요.')
                    chosen.update(range(a,b+1))
                hit=chosen
            elif mode=='sections':
                if self.sections is None:self.sections=SectionIndex(self.lines)
                chosen,nhit,omit=self.sections.select(query,limit)
                hit=range(nhit)
                if self.is_table and hit:chosen.add(1)
            elif mode in ('literal','rank'):
                q=norm(query.strip())
                if N>=2048 and self.lookup is None:self.lookup=LineIndex(self.lines)
                if mode=='literal':
                    hit=list(self.lookup.find(q)) if self.lookup else [i for i,s in enumerate(self.lines,1) if q in norm(s)]
                else:
                    keys=sorted(tokens(q))[:80]
                    if self.lookup:
                        words=self.lookup.indexed(keys,self.lines,tokens)
                    else:
                        self.word_index();words=self.words
                    sums=Counter()
                    for word in keys:
                        lines=words.get(word,[])
                        score=math.log((N+1)/(len(lines)+1))+.2
                        for i in lines:sums[i]+=score
                    ranked=heapq.nsmallest(limit,sums,key=lambda k:(-sums[k],k))
                    hit=range(len(sums))
                    omit=max(0,len(hit)-limit)
                for i in ranked if mode=='rank' else hit:
                    chosen.update(range(max(1,i-near),min(N,i+near)+1))
                    if len(chosen)>6000:raise ValueError('일치 항목이 너무 많습니다. 검색어를 좁히거나 전체 자료를 선택하세요.')
                if self.is_table and hit:chosen.add(1)
            else:raise ValueError('지원하지 않는 선택 방식입니다.')
            if not chosen:raise ValueError('선택한 자료에 일치하는 줄이 없습니다. 검색어를 바꾸거나 전체 자료를 선택하세요.')
            group=runs(sorted(chosen))
            spans=', '.join(f'{a}–{b}' if a!=b else str(a) for a,b in group)
            if len(spans)>1400:raise ValueError('가져올 구간이 너무 많습니다. 검색어를 더 구체적으로 입력하세요.')
            if mode=='cells':
                raw='\n'.join(self.lines[i-1] for i in sorted(chosen))
            else:
                raw='\n\n'.join(f'[{a}–{b}행]\n'+'\n'.join(self.lines[a-1:b]) for a,b in group)
            nbytes=len(raw.encode('utf8'))
            if nbytes>2*1024*1024:raise ValueError('선택한 발췌가 너무 큽니다. 더 좁은 범위를 선택하세요.')
            result=Fragment(raw,len(chosen),N,spans,mode,self.size,nbytes,len(hit),omit)
            if len(self.selected)>=16:self.selected.pop(next(iter(self.selected)))
            self.selected[key]=result
            return result

def _json(value):
    return json.dumps(value,ensure_ascii=False,separators=(',',':')).encode('utf8')
def _prefix(d):
    with d.lock:
        if d.wire_prefix is not None:return d.wire_prefix
        # Encoded with exactly the same encoder as an ordinary inline message.
        # The prefix includes the opening JSON quote and ends in escaped newlines.
        p=_json('[첨부 자료 · '+d.name+']\n'+d.text+'\n[첨부 끝]\n\n')[:-1]
        if len(p)<=4*1024*1024:d.wire_prefix=p
        return p
def encode_files(body,refs,limit):
    # Emit structural punctuation here. Every key and data value is still
    # encoded by json.dumps. No placeholder substitution in user content.
    pieces=[];length=0
    def write(item):
        nonlocal length
        length+=len(item)
        if length>limit:raise ValueError('첨부를 포함한 요청을 100 MiB 이내로 보내세요.')
        pieces.append(item)
    write(b'{')
    for i,(k,v) in enumerate(body.items()):
        if i:write(b',')
        write(_json(k));write(b':')
        if k!='messages':
            write(_json(v));continue
        write(b'[')
        for ix,m in enumerate(v):
            if ix:write(b',')
            if ix not in refs:
                write(_json(m));continue
            if m.get('role')!='user' or not isinstance(m.get('content'),str):
                raise ValueError('항목을 첨부할 메시지가 변경되었습니다.')
            write(b'{')
            for j,(prop,val) in enumerate(m.items()):
                if j:write(b',')
                write(_json(prop));write(b':')
                if prop=='content':
                    write(_prefix(refs[ix]))
                    write(_json(val)[1:])
                else:write(_json(val))
            write(b'}')
        write(b']')
    write(b'}')
    return b''.join(pieces)

class Shelf:
    def __init__(self):
        self.pool={};self.lock=threading.Lock()
    def add(self,name,text):
        d=Document(name,text)
        key=secrets.token_urlsafe(24)
        with self.lock:
            for k,v in list(self.pool.items()):
                if time.monotonic()-v.born>4*3600:self.pool.pop(k,None)
            if len(self.pool)>=16 or sum(x.size for x in self.pool.values())+d.size>48*1024*1024:
                raise ValueError('열린 파일이 너무 많습니다. 사용하지 않는 자료를 먼저 닫으세요.')
            self.pool[key]=d
        return {'id':key,'name':d.name,'lines':len(d.lines),'size':d.size,'table':d.is_table,'columns':d.columns,'digest':d.digest}
    def query(self,r):
        with self.lock:d=self.pool.get(r.get('id'))
        if not d:raise ValueError('자료를 찾을 수 없습니다. 파일을 다시 열어주세요.')
        d.born=time.monotonic()
        if r.get('mode')=='stats':return summarize(d,r)
        if r.get('mode')=='keyed':return by_column(d,r)
        block=d.select(r.get('mode','full'),r.get('query',''),r.get('near',1),r.get('limit',12))
        return dict(block.public(),name=d.name,text=block.text)
    def expand(self,body,limit):
        messages=body.get('messages')
        refs=body.pop('local_files',None)
        if not isinstance(messages,list) or not isinstance(refs,list) or not refs or len(refs)>len(messages):
            raise ValueError('첨부 요청을 확인하세요.')
        ready={};total=0
        with self.lock:
            for r in refs:
                if not isinstance(r,dict):raise ValueError('첨부 기록이 올바르지 않습니다.')
                idx=r.get('index');fileid=r.get('id');stamp=r.get('digest')
                if type(idx)!=int or idx in ready or idx<0 or idx>=len(messages):
                    raise ValueError('첨부 위치가 올바르지 않습니다.')
                m=messages[idx]
                if not isinstance(m,dict) or m.get('role')!='user' or not isinstance(m.get('content'),str):
                    raise ValueError('사용자의 텍스트 메시지만 파일을 참조할 수 있습니다.')
                if not isinstance(fileid,str) or not isinstance(stamp,str):
                    raise ValueError('첨부 식별자를 확인하세요.')
                d=self.pool.get(fileid)
                if d is None or d.digest!=stamp or time.monotonic()-d.born>4*3600:
                    return False
                total+=d.size
                if total>limit:raise ValueError('첨부를 포함해 100 MiB 이내로 보내세요.')
                ready[idx]=d
            for d in ready.values():d.born=time.monotonic()
        return ready
    def remove(self,key):
        with self.lock:self.pool.pop(key,None)
