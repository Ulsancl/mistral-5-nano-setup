"""Local lexical retrieval of bounded original sections. No generation, network or external files."""
from __future__ import annotations
import bisect,collections,math,re,unicodedata
from array import array

HEAD=re.compile(r'^[ \t]*(?:#{1,6}\s+|\[[^\]\r\n]{1,100}\]\s*(?:$|[:|·-]\s*)|제\s*[0-9]{1,5}\s*[편장절조]\b)')
WORD=re.compile(r'[0-9a-z가-힣]+(?:[._:/-][0-9a-z가-힣]+)*')
CODES=re.compile(r'[a-z0-9]+(?:[._:/-][a-z0-9]+)+|[a-z]+[0-9]{2,}[a-z0-9]*|[0-9]{5,}')
ENDINGS=('에서는','에게서','으로는','으로도','이라면','이라고','까지의','부터의','에서','에게','으로','까지','부터',
         '에는','에도','하고','만큼','인데','인가요','입니다','이나','이나요','이며','은','는','이','가','에','를','을','로','와','과','의','도')
def norm(s):return unicodedata.normalize('NFKC',s).casefold()
def token_options(s):
    if not s or len(s)>128:return ()
    key=None
    for m in CODES.finditer(s):
        k=m.group()
        if len(k)>=4 and re.search('[0-9]',k) and (m.start()==0 or not s[m.start()-1].isascii()):
            key=k;break
    if key:return (key,)
    if len(s)>=3 and s[-1]>='\uac00':
        for tail in ENDINGS:
            if s.endswith(tail) and len(s)-len(tail)>=2:return s,s[:-len(tail)]
    return (s,) if len(s)>1 else ()
def edge(c):
    return (c.isascii() and c.isalnum()) or c in '_-'
class LineIndex:
    """Normalized, line-bounded substrings plus a small cache for exact old rank semantics."""
    def __init__(self,lines):
        normalized=[];starts=array('I');n=0
        for line in lines:
            s=norm(line);starts.append(n);normalized.append(s);n+=len(s)+1
            if n>32*1024*1024:raise ValueError('정규화된 글이 큽니다. 줄 번호를 지정해 주세요.')
        self.joined='\n'.join(normalized)
        self.offs=starts
        self.hot=collections.OrderedDict();self.cost=0
    def find(self,term):
        if not term or '\n' in term or '\r' in term:return
        a=self.offs;text=self.joined
        pos=0
        while pos<len(text):
            j=text.find(term,pos)
            if j<0:return
            i=bisect.bisect_right(a,j)
            yield i
            if i==len(a):return
            pos=a[i]
    def indexed(self,words,lines,tokenize):
        # Token matches are a subset of normalized literal matches. Verify each
        # sparse hit with the original tokenizer, or scan all common terms jointly.
        found={};dense=set()
        for term in words:
            if term in self.hot:
                found[term]=self.hot[term];self.hot.move_to_end(term)
            else:
                found[term]=array('I')
                if len(term)>128:continue
                candidates=[]
                for no in self.find(term):
                    candidates.append(no)
                    if len(candidates)>min(3000,len(lines)//6):
                        dense.add(term);break
                if term not in dense:
                    for no in candidates:
                        if term in tokenize(lines[no-1]):found[term].append(no)
        if dense:
            for no,line in enumerate(lines,1):
                if not line:continue
                for term in dense.intersection(tokenize(line)):found[term].append(no)
        for w in words:
            if w in self.hot:continue
            self.hot[w]=found[w];self.cost+=len(found[w])
            while self.cost>850000 or len(self.hot)>384:
                _,old=self.hot.popitem(last=False);self.cost-=len(old)
        return found

class SectionIndex:
    MAX_CHARS=32*1024*1024
    def __init__(self,lines):
        blocks=[];children=collections.defaultdict(list)
        text=[];offsets=array('I');size=0;header=None
        lo=0;chars=0;head=None
        def add(hi):
            nonlocal lo,chars,size
            if not lo:return
            if len(blocks)>=110000:raise ValueError('구간이 너무 많습니다. 파일을 나누거나 줄 번호를 사용하세요.')
            block=norm('\n'.join(lines[lo-1:hi]))
            offsets.append(size);text.append(block)
            if head is not None and head!=lo:
                children[head].append(len(blocks))
            blocks.append((lo,hi,head))
            size+=len(block)+1
            if size>self.MAX_CHARS:raise ValueError('정규화된 자료가 큽니다. 검색 범위를 줄이세요.')
            lo=0;chars=0
        for no,v in enumerate(lines,1):
            if not v.strip():
                add(no-1)
                continue
            heading=bool(HEAD.match(v[:512]))
            if heading:
                add(no-1);header=no
            elif lo and (no-lo>=30 or chars+len(v)>5600):
                add(no-1)
            if not lo:
                lo=no;head=header if header and no-header<80 else None
            chars+=len(v)+1
        add(len(lines))
        if not blocks:raise ValueError('검색할 본문이 없습니다.')
        offsets.append(size);self.start=offsets
        self.bundle='\n'.join(text)+'\n';self.blocks=blocks
        self.children=dict(children)
        self.hot=collections.OrderedDict()
    def lookup(self,s):
        if s in self.hot:
            self.hot.move_to_end(s)
            return self.hot[s]
        hay=self.bundle;offs=self.start
        hits=array('I');start=0
        left=edge(s[0]);right=edge(s[-1])
        while True:
            j=hay.find(s,start)
            if j<0:break
            end=j+len(s)
            if (left and j and edge(hay[j-1])) or (right and end<len(hay) and edge(hay[end])):
                start=j+1;continue
            b=bisect.bisect_right(offs,j)-1
            if end<offs[b+1]:hits.append(b)
            start=offs[b+1]
        if len(hits)<32000:
            self.hot[s]=hits
            if len(self.hot)>64:self.hot.popitem(last=False)
        return hits
    def select(self,query,limit):
        prompts=list(dict.fromkeys(norm(x.strip())for x in query.splitlines()if x.strip()))
        if not 1<=len(prompts)<=min(limit,12):raise ValueError('검색어 묶음을 한 줄에 하나씩 12줄 이내로 넣어 주세요.')
        maximum=min(12,max(1,limit))
        selected=set();all_hits=set();parts=[];terms=set()
        groups=len(self.blocks)
        for num,text in enumerate(prompts,1):
            scores=collections.defaultdict(float)
            anchor=set();anchor_terms=set()
            options=list(dict.fromkeys(v for x in WORD.findall(text) if (v:=token_options(x))))
            if len(options)>24:raise ValueError(f'{num}번째 검색식에서 낱말을 24개 이내로 줄여 주세요.')
            terms.update(term for group in options for term in group)
            if len(terms)>72:raise ValueError('낱말이 많습니다. 검색식을 여러 번으로 나눠 확인해 주세요.')
            # A literal phrase and words in the document have separate evidence.
            scans=[(text,)] if len(options)!=1 or options[0][0]!=text else []
            for idx,variants in enumerate(scans+options):
                code=bool(CODES.fullmatch(variants[0]) and any(c.isdigit() for c in variants[0]) and len(variants[0])>=4)
                if code:anchor_terms.add(variants[0])
                touched=set()
                for alt,term in enumerate(variants):
                    hits=self.lookup(term)
                    if not hits:continue
                    weight=(math.log((groups+1)/(1+len(hits)))+.18)*(1 if alt==0 else .76)
                    if idx<len(scans):weight*=3.25
                    if code:weight*=3.0
                    for i in hits:
                        if i in touched:continue
                        touched.add(i)
                        a,b,title=self.blocks[i]
                        scores[i]+=weight
                        if code:anchor.add(i)
                        # A match in a title can apply to a nearby following body.
                        if title==a and a in self.children:
                            line=self.bundle[self.start[i]:self.start[i+1]].partition('\n')[0]
                            if term in line:
                                for child in self.children[a][:8]:
                                    if child not in touched:
                                        scores[child]+=weight*.81;touched.add(child)
                                        if code:anchor.add(child)
            if anchor_terms:
                if not all(self.lookup(s) for s in anchor_terms):
                    raise ValueError(f'{num}번째 검색식의 식별 기호를 본문에서 찾지 못했습니다. 철자를 확인하세요.')
                scores={i:scores[i] for i in anchor}
            if not scores:raise ValueError(f'{num}번째 검색식에서 일치하는 구역이 없습니다. 검색어를 바꾸거나 전체 자료를 확인하세요.')
            all_hits.update(scores)
            order=sorted(scores,key=lambda i:(-scores[i],i))
            best=scores[order[0]]
            picks=[i for i in order[:min(maximum,5)] if scores[i]>=.53*best]
            parts.append(picks)
        for k in range(5):
            for group in parts:
                if k<len(group)and len(selected)<maximum:selected.add(group[k])
        lines=set()
        for i in sorted(selected):
            a,b,head=self.blocks[i]
            if head:lines.add(head)
            lines.update(range(a,b+1))
        return lines,len(all_hits),len(all_hits-selected)
