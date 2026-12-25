"""Opt-in, bounded static Python parsing in a short-lived process. Never import or evaluate a submission."""
import ast,json,os,subprocess,sys,threading
from pathlib import Path
_LIMIT=65536
_LOCK=threading.BoundedSemaphore(2)
def parse(source):
    try:
        module=ast.parse(source,filename='answer',mode='exec')
        n=0
        for item in ast.walk(module):
            n+=1
            if n>20000:raise ValueError
        functions=[]
        names={}
        for x in module.body:
            if not isinstance(x,(ast.FunctionDef,ast.AsyncFunctionDef)):continue
            if len(functions)>=80:raise ValueError
            a=x.args
            args=[z.arg for z in a.posonlyargs+a.args]
            kw=[z.arg for z in a.kwonlyargs]
            fp=lambda t:ast.dump(t,include_attributes=False) if t is not None else None
            signature=[isinstance(x,ast.AsyncFunctionDef),len(a.posonlyargs),args,kw,
                  a.vararg.arg if a.vararg else None,a.kwarg.arg if a.kwarg else None,
                  list(map(fp,a.defaults)),list(map(fp,a.kw_defaults))]
            names[x.name]=names.get(x.name,0)+1
            functions.append((x.name,x.lineno,signature))
        return functions,{k for k,v in names.items() if v>1}
    except SyntaxError as exc:
        return {'ok':False,'line':exc.lineno or 1,'offset':exc.offset or 1,'message':str(exc.msg)[:150]}
    except (RecursionError,ValueError,OverflowError,MemoryError):
        return {'ok':False,'message':'구조가 복잡합니다. 함수 단위로 나눠서 확인하세요.'}
def summarize(data):
    target=parse(data['code'])
    if isinstance(target,dict):return target
    found,dup=target
    result={'ok':True,'listed':[{'name':s,'line':i,'async':q[0],'argc':len(q[2])+len(q[3])}for s,i,q in found],'duplicates':sorted(dup)}
    if data.get('source'):
        baseline=parse(data['source'])
        if isinstance(baseline,dict):result['sourceError']=baseline
        else:
            old,dupe=baseline
            if dupe or dup:result['ambiguous']=True
            else:
                a={t:v for t,i,v in old};b={t:v for t,i,v in found}
                result.update(same=sorted(k for k in a if k in b and a[k]==b[k]),
                 changed=sorted(k for k in a if k in b and a[k]!=b[k]),missing=sorted(a.keys()-b.keys()),added=sorted(b.keys()-a.keys()))
    return result
def examine(obj):
    code=obj.get('code')
    orig=obj.get('source','')
    for value in (code,orig):
        if not isinstance(value,str) or len(value)>_LIMIT or '\x00'in value:
            raise ValueError('코드 한 개는 65,536자 이내의 텍스트여야 합니다.')
    if not code.strip():raise ValueError('검사할 함수나 코드 블록이 없습니다.')
    # No user-supplied path, import, shell, bytecode execution, or option. The
    # only child is this file's parser running in isolated no-site mode.
    if not _LOCK.acquire(blocking=False):raise ValueError('이미 검사 중인 코드가 있습니다. 잠시 후 다시 확인하세요.')
    try:
        p=subprocess.run([sys.executable,'-I','-B','-S','-X','utf8',str(Path(__file__).resolve()),'parse'],
             input=json.dumps({'code':code,'source':orig},ensure_ascii=False).encode(),
             stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,cwd=Path(__file__).resolve().parent,
             timeout=3,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if p.returncode or len(p.stdout)>260000:raise ValueError('검사를 끝내지 못했습니다. 더 짧은 코드로 시도하세요.')
        return json.loads(p.stdout)
    except (OSError,subprocess.TimeoutExpired)as exc:
        raise ValueError('파이썬 구문 확인 시간을 초과했거나 검사기를 열 수 없습니다.')from exc
    finally:_LOCK.release()
if __name__=='__main__' and sys.argv[1:]==['parse']:
    request=json.loads(sys.stdin.buffer.read(900000))
    sys.stdout.buffer.write(json.dumps(summarize(request),ensure_ascii=False).encode('utf8'))
