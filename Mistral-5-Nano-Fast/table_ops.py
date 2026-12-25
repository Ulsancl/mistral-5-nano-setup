"""Opt-in local CSV/TSV aggregates. No formulas, user expressions, file paths or model calls."""
from __future__ import annotations
import csv,io,re,unicodedata,decimal
from decimal import Decimal
VALUE=re.compile(r'[+-]?(?:(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?|\.[0-9]+)\Z')
def parser(doc):
    return csv.reader(io.StringIO(doc.text,newline=''),strict=True,
                  delimiter='\t' if doc.name.lower().endswith('.tsv') else ',')
def headings(doc):
    if not doc.is_table:return []
    try:row=next(parser(doc))
    except (StopIteration,csv.Error):return []
    # Preview labels only. Column identity is its numeric offset.
    if not 1<=len(row)<=2048:return []
    return [s.strip()[:128] for s in row]
def number(text,line):
    s=text.strip()
    if not s:return None
    if len(s)>96 or not VALUE.fullmatch(s) or sum(c.isdigit() for c in s)>64:
        raise ValueError(f'{line}행의 값이 일반 숫자가 아닙니다. 통화 기호나 단위, 수식을 포함하지 않는 열을 선택하세요.')
    return Decimal(s.replace(',',''))
def show(d):
    if d is None:return ''
    if not d:return '0'
    s=format(d,'f')
    return s.rstrip('0').rstrip('.') if '.' in s else s
def key(x):return unicodedata.normalize('NFKC',x.strip()).casefold()
def which(idx,n,minimum):
    if type(idx)!=int or idx<minimum or idx>=n:raise ValueError('선택한 열을 다시 확인하세요.')
    return idx
class Stats:
    __slots__=('rows','count','total','low','high','low_line','high_line')
    def __init__(self):
        self.rows=0;self.count=0;self.total=Decimal(0)
        self.low=self.high=None;self.low_line=self.high_line=''
    def add(self,x,line):
        self.rows+=1
        if x is None:return
        self.count+=1;self.total+=x
        if self.low is None or x<self.low:self.low=x;self.low_line=line
        if self.high is None or x>self.high:self.high=x;self.high_line=line
    def display(self):
        if not self.count:return [self.rows,0,self.rows,'','','','','','']
        avg=(self.total/self.count).quantize(Decimal('0.000001'),rounding=decimal.ROUND_HALF_UP)
        return [self.rows,self.count,self.rows-self.count,show(self.total),show(avg),show(self.low),show(self.high),self.low_line,self.high_line]
def summarize(doc,q):
    if not doc.is_table:raise ValueError('CSV 또는 TSV 파일에서만 계산할 수 있습니다.')
    count=len(doc.columns)
    if not count:raise ValueError('열 제목이 있는 표를 열어 주세요. 계산할 수 있는 열은 최대 2,048개입니다.')
    value=which(q.get('value'),count,0)
    group=which(q.get('group',-1),count,-1)
    where=which(q.get('where',-1),count,-1)
    phrase=q.get('query','')
    if not isinstance(phrase,str) or len(phrase)>1500:raise ValueError('조회할 값을 1,500자 안에서 지정하세요.')
    wanted={key(s):s.strip() for s in phrase.splitlines() if s.strip()}
    if where>=0 and not wanted:raise ValueError('필터 열에 일치할 값을 한 줄에 하나씩 적어 주세요.')
    if where==-1 and wanted:raise ValueError('값을 제한하려면 먼저 필터 열을 선택하세요.')
    cachekey=(value,group,where,phrase)
    with doc.lock:
        if cachekey in doc.stats:return doc.stats[cachekey].copy()
        try:
            r=parser(doc);header=next(r)
            if len(header)!=count:raise ValueError('열 제목이 잘못되었습니다.')
            for j in (value,group,where):
                if j>=0 and len(header[j])>512:raise ValueError('선택한 제목이 너무 깁니다.')
            grouped={};seen=set();allrows=0;blank=0;selected=0
            with decimal.localcontext() as ctx:
                # At most 64 digits per value with any decimal position,
                # up to 150,000 rows. Sums stay exact across the whole range.
                ctx.prec=192
                prev=r.line_num
                for row in r:
                    line=prev+1;prev=r.line_num
                    if not row:blank+=1;continue
                    if len(row)!=count:raise ValueError(f'{line}행의 열 개수가 제목과 다릅니다. 원본 파일을 확인하세요.')
                    allrows+=1
                    if where>=0:
                        v=key(row[where])
                        if v not in wanted:continue
                        seen.add(v)
                    selected+=1
                    bucket=row[group].strip() if group>=0 else '전체'
                    if len(bucket)>512:raise ValueError(f'{line}행의 그룹 이름이 너무 깁니다.')
                    if bucket not in grouped:
                        if len(grouped)>=2000:raise ValueError('그룹이 2,000개를 넘었습니다. 필터 값을 지정하거나 그룹 열을 바꾸세요.')
                        grouped[bucket]=Stats()
                    grouped[bucket].add(number(row[value],line),line)
                missed=[label for k,label in wanted.items() if k not in seen]
                if missed:raise ValueError('필터에 일치하는 행이 없습니다. '+', '.join(missed)[:140])
                if not selected:raise ValueError('계산할 데이터 행이 없습니다.')
                out=io.StringIO(newline='')
                w=csv.writer(out,lineterminator='\r\n')
                column=lambda i:f'{i+1}열 '+(header[i].strip() or '(제목 없음)')
                w.writerow(['로컬 계산',column(value),'그룹',column(group) if group>=0 else '없음'])
                if where>=0:w.writerow(['필터 열',column(where),'일치 값',*wanted.values()])
                w.writerow(['자료 행',allrows,'선택 행',selected,'건너뛴 빈 줄',blank])
                w.writerow(['기준','수치는 빈칸 제외, 평균은 소수 여섯째 자리까지 반올림. 극값의 행은 첫 원문 시작 줄. 같은 이름은 앞뒤 공백만 제외하고 구분.'])
                w.writerow(['그룹','선택행수','숫자수','빈칸수','합계','평균','최솟값','최댓값','최소원문행','최대원문행'])
                for label,result in grouped.items():w.writerow([label,*result.display()])
                text=out.getvalue().removesuffix('\r\n')
                size=len(text.encode('utf8'))
                if size>2097152:raise ValueError('계산 결과가 너무 큽니다. 그룹 수를 줄여 주세요.')
                reply=dict(mode='stats',name=doc.name,text=text,rows=selected,total=allrows,ranges='집계',bytes=size,
                           full_bytes=doc.size,hits=len(grouped),omitted=0,value_col=column(value))
        except csv.Error as e:
            raise ValueError('표를 해석할 수 없습니다. 따옴표와 구분 기호를 확인하세요.') from e
        if len(doc.stats)>=8:doc.stats.pop(next(iter(doc.stats)))
        doc.stats[cachekey]=reply
        return reply.copy()
