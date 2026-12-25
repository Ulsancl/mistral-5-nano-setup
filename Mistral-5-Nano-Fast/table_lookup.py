"""Read a single column with an exact user-chosen key. No inference or evaluation of cell contents."""
from __future__ import annotations
import csv,json
from table_ops import parser,key,which

def build_index(doc,lookup,value):
    reader=parser(doc)
    header=next(reader,None)
    if not header or len(header)!=len(doc.columns):raise ValueError('열 제목을 확인하세요.')
    found={};lines=0
    while True:
        first=reader.line_num+1
        record=next(reader,None)
        if record is None:break
        if not record:continue
        if len(record)!=len(header):raise ValueError(f'{first}행의 열 개수가 제목과 다릅니다. 구분 기호를 확인하세요.')
        lines+=1
        k=key(record[lookup])
        if not k:continue
        if k in found:
            found[k]=None
        else:
            found[k]=(first,reader.line_num,record[lookup],record[value])
    return (lookup,value),found,lines

def by_column(doc,params):
    if not doc.is_table or not doc.columns:raise ValueError('열 제목이 있는 CSV 또는 TSV를 선택하세요.')
    idx=which(params.get('where'),len(doc.columns),0)
    col=which(params.get('value'),len(doc.columns),0)
    if idx==col:raise ValueError('찾을 열과 가져올 열을 다르게 지정하세요.')
    q=params.get('query')
    if not isinstance(q,str) or not q.strip() or len(q)>4096:raise ValueError('찾을 값을 한 줄에 하나씩 4,096자 이내로 입력하세요.')
    keys=[s.strip() for s in q.splitlines()if s.strip()]
    if len(keys)>100:raise ValueError('한 번에 최대 100개 값을 조회할 수 있습니다.')
    if len(set(key(s) for s in keys))!=len(keys):raise ValueError('검색어가 중복되었습니다. 한 번씩만 적어 주세요.')
    with doc.lock:
        if doc.keyed is None or doc.keyed[0]!=(idx,col):
            try:doc.keyed=build_index(doc,idx,col)
            except csv.Error as ex:raise ValueError('표의 따옴표 또는 열 구분을 확인하세요.') from ex
        _,source,total=doc.keyed
        spans=[];entries=[];cells=[]
        for label in keys:
            k=key(label)
            if k not in source:raise ValueError('선택한 열에 일치하는 값이 없습니다. '+label[:92])
            hit=source[k]
            if hit is None:raise ValueError('같은 값이 여러 행에 있습니다. 셀 값 일치에서 전체 행을 확인하세요. '+label[:92])
            start,end,original,raw=hit
            label=str(start) if start==end else f'{start}–{end}'
            spans.append(label);cells.append(raw)
            entries.append([original,raw,label])
        # A valid JSON array preserves quotation marks, leading zeroes and all whitespace.
        obj={'검색 열':doc.columns[idx] or str(idx+1)+'열','결과 열':doc.columns[col] or str(col+1)+'열',
             '순서':['검색 값','결과 값','원문 줄'],'조회':entries}
        text=json.dumps(obj,ensure_ascii=False,separators=(',',':'))
        n=len(text.encode('utf8'))
        if n>2*1024*1024:raise ValueError('조회 결과가 너무 큽니다. 검색어 개수를 줄이세요.')
        return dict(mode='keyed',name=doc.name,rows=len(entries),total=total,ranges=', '.join(spans),
          hits=len(entries),omitted=0,text=text,bytes=n,full_bytes=doc.size,cells=cells)
