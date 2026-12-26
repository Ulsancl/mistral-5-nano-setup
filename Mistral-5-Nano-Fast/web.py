"""Local OpenAI-compatible streaming endpoint and optional document workbench."""
from __future__ import annotations
import argparse,threading,time,os,sys,json,http.server,http.client,urllib.parse,socket,select
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from runtime import Engine,APP,ROOT,ALIAS,CTX,visual,native_images
from evidence import Shelf,encode_files
from code_inspect import examine

MAX_BODY=100*1024*1024
ASSETS={'/':('index.html','text/html; charset=utf-8'),'/app.css':('app.css','text/css; charset=utf-8'),
        '/chat-index.js':('chat-index.js','text/javascript; charset=utf-8'),
        '/chat-finder.js':('chat-finder.js','text/javascript; charset=utf-8'),
        '/chat-finder.css':('chat-finder.css','text/css; charset=utf-8'),
        '/nano-chat.svg':('nano-chat.svg','image/svg+xml'),
        '/app.js':('app.js','text/javascript; charset=utf-8'),
        '/compare.js':('compare.js','text/javascript; charset=utf-8'),
        '/wire.js':('wire.js','text/javascript; charset=utf-8'),
        '/review.js':('review.js','text/javascript; charset=utf-8'),
        '/forms.js':('forms.js','text/javascript; charset=utf-8')}
COUNT='/v1/chat/completions/input_tokens'
GENERATE={'/v1/chat/completions','/v1/completions','/completion','/v1/messages','/chat/completions',COUNT,
          '/v1/responses','/v1/responses/input_tokens'}
OTHER={'/tokenize','/detokenize','/apply-template','/v1/messages/count_tokens'}
class Links:
    """One in-flight request per connection. Nothing is replayed after a failed generation."""
    def __init__(self):
        self.guard=threading.Lock();self.idle=[];self.closed=False
    def take(self,port,secret):
        clock=time.monotonic()
        with self.guard:
            while self.idle:
                when,key,conn=self.idle.pop()
                if key==(port,secret) and conn.sock is not None and clock-when<4:
                    try:
                        # A readable idle socket has either data left or a FIN.
                        # Do not return either to the next request.
                        r,_,err=select.select([conn.sock],[],[conn.sock],0)
                        if not r and not err:return conn
                    except (OSError,ValueError):pass
                conn.close()
        return http.client.HTTPConnection('127.0.0.1',port,timeout=21600)
    def release(self,port,secret,conn):
        if conn.sock is None:return conn.close()
        with self.guard:
            if self.closed or len(self.idle)>=8:conn.close()
            else:self.idle.append((time.monotonic(),(port,secret),conn))
    def close(self):
        with self.guard:
            self.closed=True
            for _,_,conn in self.idle:conn.close()
            self.idle.clear()

class StreamWatch:
    """Propagate the UI's disconnect while the model is silent during long prefill."""
    def __init__(self,client,worker):
        self.client=client;self.worker=worker
        self.done=threading.Event();self.cancelled=False
        self.thread=threading.Thread(target=self.monitor,daemon=True)
        self.thread.start()
    def monitor(self):
        # Do not read or interpret a subsequent pipelined request. The UI
        # sends a complete JSON body, and does not use TCP half-close.
        while not self.done.wait(.045):
            try:
                ready,_,bad=select.select([self.client],[],[self.client],0)
                if not ready and not bad:continue
                if not bad and self.client.recv(1,socket.MSG_PEEK):return
            except (BlockingIOError,InterruptedError):continue
            except (ValueError,OSError):pass
            if self.done.is_set():return
            self.cancelled=True
            try:self.worker.shutdown(socket.SHUT_RDWR)
            except (OSError,ValueError):pass
            return
    def finish(self):
        # Never put a socket back in the pool while it can be interrupted.
        self.done.set()
        self.thread.join()
        return not self.cancelled

class Server(http.server.ThreadingHTTPServer):
    daemon_threads=True
    request_queue_size=32
    allow_reuse_address=False
    def __init__(self,*args,**kwargs):
        self.links=Links()
        super().__init__(*args,**kwargs)
    def server_close(self):
        self.links.close();super().server_close()
    def handle_error(self,request,client_address):
        ex=sys.exc_info()[1]
        if not isinstance(ex,(ConnectionError,TimeoutError)):print('HTTP:',type(ex).__name__,flush=True)

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    server_version='NanoLocal'
    def log_message(self,*args):pass
    def setup(self):
        super().setup()
        self.connection.setsockopt(socket.IPPROTO_TCP,socket.TCP_NODELAY,1)
        self.connection.settimeout(60)
    def authorize(self):
        port=self.server.server_port
        allowed={f'127.0.0.1:{port}',f'localhost:{port}'}
        host=self.headers.get('Host','').lower()
        origin=self.headers.get('Origin')
        if host not in allowed or (origin is not None and origin!='http://'+host):
            self.error(403,'로컬 주소에서만 연결할 수 있습니다.');return False
        if self.headers.get('Sec-Fetch-Site','')=='cross-site':
            self.error(403,'다른 사이트에서 시작한 요청입니다.');return False
        return True
    def head(self,status,ctype,n=None,connection=True,inline_needed=False):
        self.send_response(status);self.send_header('Content-Type',ctype)
        if inline_needed:self.send_header('X-Nano-Inline','required')
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header('Referrer-Policy','no-referrer')
        if n is not None:self.send_header('Content-Length',str(n))
        else:self.send_header('Transfer-Encoding','chunked')
        if not connection:self.send_header('Connection','close');self.close_connection=True
        self.end_headers()
    def send(self,status,d,typ='application/json; charset=utf-8'):
        if not isinstance(d,bytes):d=json.dumps(d,ensure_ascii=False,separators=(',',':')).encode()
        self.head(status,typ,len(d))
        self.wfile.write(d)
    def error(self,status,text):
        self.close_connection=True
        self.send(status,{'error':{'message':str(text)[:500],'code':status}})
    def do_GET(self):
        if not self.authorize():return
        path=urllib.parse.urlsplit(self.path).path
        if path in ASSETS:
            f,typ=ASSETS[path]
            return self.send(200,(APP/'client'/f).read_bytes(),typ)
        if path=='/favicon.ico':return self.send(204,b'','image/x-icon')
        if path=='/lab/status':return self.send(200,self.server.engine.status())
        if path in ('/health','/ready'):
            info=self.server.engine.status()
            return self.send(200 if info['ready'] else 503,{'status':'ok' if info['ready'] else 'loading','mode':info['mode']})
        if path in ('/v1/models','/models'):
            return self.send(200,{'object':'list','data':[{'id':ALIAS,'object':'model','owned_by':'local','created':0,'context_length':self.server.engine.status().get('context',CTX)}]})
        if path in ('/props','/slots','/metrics'):return self.proxy(path,None,None)
        self.error(404,'경로를 찾을 수 없습니다.')
    def body(self):
        if self.headers.get_content_type()!='application/json':raise ValueError('JSON 요청이 필요합니다.')
        if self.headers.get('Transfer-Encoding'):
            raise ValueError('Content-Length가 있는 요청이 필요합니다.')
        size=int(self.headers.get('Content-Length',-1))
        if not 1<=size<=MAX_BODY:raise ValueError('요청을 100 MiB 이내로 보내세요.')
        obj=json.loads(self.rfile.read(size))
        if not isinstance(obj,dict):raise ValueError('JSON 객체가 필요합니다.')
        return obj
    def do_POST(self):
        if not self.authorize():return
        path=urllib.parse.urlsplit(self.path).path
        try:
            obj=self.body();sources=None
            if path.startswith('/lab/'):
                if self.headers.get('X-Nano-Local')!='1':return self.error(403,'로컬 화면에서 요청하세요.')
                d=self.server.shelf
                if path=='/lab/check-python':return self.send(200,examine(obj))
                if path=='/lab/ready':
                    return self.send(200,self.server.engine.wait_ready(obj.get('generation')))
                if path=='/lab/meter':
                    engine=self.server.engine
                    state=engine.status()
                    if not state['ready'] or state['active']!=1 or state['slots']!=1:
                        return self.send(200,{})
                    info={}
                    try:
                        slots=engine._get('/slots')
                        active=[q for q in slots if q.get('is_processing')]
                        if len(active)==1:
                            slot=active[0]
                            decoded=(slot.get('next_token') or [{}])[0].get('n_decoded') or 0
                            elapsed=slot.get('predicted_ms') or 0
                            if decoded>0 and elapsed>0 and engine.status()['generation']==state['generation']:
                                info=dict(tokens=int(decoded),tps=round(1000*decoded/elapsed,2))
                    except (ValueError,TypeError,KeyError,AttributeError,IndexError,OSError,http.client.HTTPException):pass
                    # Never expose prompts, tokens or arbitrary upstream fields in the meter.
                    return self.send(200,info)
                if path in ('/lab/chat-refs','/lab/count-refs'):
                    sources=d.expand(obj,MAX_BODY)
                    if not sources:
                        self.head(410,'application/json',0,inline_needed=True)
                        return
                    path='/v1/chat/completions' if path=='/lab/chat-refs' else COUNT
                if path=='/lab/add':return self.send(200,d.add(obj['name'],obj['text']))
                if path=='/lab/select':return self.send(200,d.query(obj))
                if path=='/lab/forget':
                    d.remove(obj['id'])
                    return self.send(200,{'ok':True})
                if path=='/lab/engine':
                    mode=obj.get('mode')
                    if mode not in ('fast','vision'):raise ValueError('지원하지 않는 엔진입니다.')
                    if self.server.engine.status()['active']:return self.error(409,'진행 중인 응답이 끝난 뒤 바꾸세요.')
                    with self.server.engine.acquire(mode):return self.send(200,self.server.engine.status())
                if path=='/lab/stop':
                    if self.server.engine.status()['active']:return self.error(409,'진행 중인 요청을 먼저 중지하세요.')
                    self.send(200,{'ok':True})
                    threading.Thread(target=self.server.shutdown,daemon=True).start()
                    return
            if path not in GENERATE and path not in OTHER:return self.error(404,'지원하지 않는 경로입니다.')
            if path in GENERATE:
                if 'messages' in obj and not isinstance(obj['messages'],list):raise ValueError('messages는 배열이어야 합니다.')
                obj.setdefault('model',ALIAS)
            if path in ('/chat/completions','/v1/chat/completions','/apply-template',COUNT):
                opts=obj.get('chat_template_kwargs') or {}
                if not isinstance(opts,dict):raise TypeError('chat_template_kwargs는 객체여야 합니다.')
                if 'reasoning_effort' in opts and obj.get('reasoning_effort',opts['reasoning_effort'])!=opts['reasoning_effort']:
                    raise ValueError('reasoning_effort 설정을 하나로 통일하세요.')
                if not any(k in obj or k in opts for k in ('reasoning','thinking','enable_thinking','reasoning_effort')):
                    obj['reasoning_effort']='max'
                if 'reasoning_effort' in opts:obj.setdefault('reasoning_effort',opts['reasoning_effort'])
            mode=None
            if visual(obj):
                mode='fast' if self.server.engine.local_images and native_images(obj) else 'vision'
            elif path in GENERATE:mode='fast'
            if self.headers.get('X-Nano-Mode')=='vision':mode='vision'
            return self.proxy(path,obj,mode,sources)
        except (BrokenPipeError,ConnectionResetError):self.close_connection=True
        except (ValueError,TypeError,KeyError,UnicodeError) as ex:self.error(400,str(ex))
        except (OSError,RuntimeError) as ex:self.error(503,str(ex))
    def proxy(self,path,obj,mode,sources=None):
        started=False
        try:
            with self.server.engine.acquire(mode) as (port,actual,secret):
                conn=self.server.links.take(port,secret)
                reusable=False
                watch=None
                try:
                    headers={'Content-Type':'application/json','Connection':'keep-alive'}
                    if actual=='vision':headers['Authorization']='Bearer '+secret
                    if path=='/chat/completions':path='/v1/chat/completions'
                    if obj is not None and path in GENERATE:
                        # Preserve messages, tool schemas, sampling and explicit user choices verbatim.
                        if actual=='fast':
                            if set(obj.get('chat_template_kwargs') or {})<={'reasoning_effort'}:
                                obj.pop('chat_template_kwargs',None)
                            obj.setdefault('cache_persist',False)
                            if obj.get('cache_prompt') is False:obj.setdefault('cache_capture',False)
                    if sources:
                        try:raw=encode_files(obj,sources,MAX_BODY)
                        except (TypeError,ValueError):return self.error(400,'첨부를 포함한 요청을 확인하세요. 전체 크기는 100 MiB 이내여야 합니다.')
                    else:raw=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode() if obj is not None else None
                    if raw is not None and len(raw)>MAX_BODY:
                        return self.error(413,'첨부를 포함한 전체 요청이 100 MiB를 초과합니다.')
                    conn.request('POST' if raw else 'GET',path,body=raw,headers=headers)
                    if path=='/v1/chat/completions' and obj and obj.get('stream') is True and conn.sock is not None:
                        # Never infer a cancellation from a generic HTTP half-close.
                        ui=(len(raw)>4096 and self.headers.get('X-Nano-Local')=='1' and
                            self.headers.get('X-Nano-Mode') in ('fast','vision'))
                        code=(actual=='fast' and getattr(self,'terminal',False) and
                              getattr(self.server.engine,'role','normal')=='normal' and
                              self.headers.get('X-M5-Cancel-Stream')=='1')
                        if ui or code:watch=StreamWatch(self.connection,conn.sock)
                    resp=conn.getresponse()
                    typ=resp.getheader('content-type','application/json')
                    if 'text/event-stream' not in typ:
                        buf=resp.read()
                        if path=='/props' and actual=='fast':
                            try:buf.decode('utf8')
                            except UnicodeDecodeError:buf=buf.decode('cp949').encode()
                        started=True
                        reusable=not resp.will_close and resp.isclosed()
                        return self.send(resp.status,buf,typ)
                    self.head(resp.status,typ)
                    started=True
                    # Forward individual network reads immediately, including the first token.
                    while chunk:=resp.read1(32768):
                        self.wfile.write(('%X\r\n'%len(chunk)).encode()+chunk+b'\r\n')
                    self.wfile.write(b'0\r\n\r\n')
                    reusable=not resp.will_close and resp.isclosed()
                finally:
                    if watch is not None and not watch.finish():reusable=False
                    if reusable:self.server.links.release(port,secret,conn)
                    else:conn.close()
        except (BrokenPipeError,ConnectionResetError):
            self.close_connection=True
        except (http.client.HTTPException,OSError,RuntimeError,ValueError) as exc:
            if started:self.close_connection=True
            else:self.error(503,str(exc))

CACHE_LEVELS=(0,2048,4096,6144,8192,12288,13312,14336)
def long_cache_mib(available=None):
    """Size the optional Long cache at process start. Never lower model context or alter sampling."""
    if available is None:
        import ctypes
        from ctypes import wintypes
        class Memory(ctypes.Structure):
            _fields_=[('length',wintypes.DWORD),('load',wintypes.DWORD)]+[
                (name,ctypes.c_ulonglong)for name in ('total','free','totalPage','freePage','totalAddr','freeAddr','extended')]
        try:
            mem=Memory()
            mem.length=ctypes.sizeof(mem)
            if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):return 8192
            available=mem.free//(1024*1024)
        except (AttributeError,OSError):return 8192
    # Leave a margin for the server, Windows, other applications and input text.
    # This is a cache ceiling; the engine also checks its own memory budget.
    return max((v for v in CACHE_LEVELS if v+4096<=available),default=0)
def match_running(port,slots,cache_mib,vision,context=CTX,plus=False):
    # A second double-click should preserve the first process and its live cache.
    # Probe only after a bind conflict and only on the requested loopback port.
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=1.5)
    try:
        c.request('GET','/lab/status',headers={'Connection':'close'})
        r=c.getresponse()
        if r.status!=200:return False
        info=json.loads(r.read(16384))
        return isinstance(info,dict) and info.get('service')=='nano-workbench-1' and info.get('model')==ALIAS and \
            info.get('configuredSlots')==slots and (info.get('configuredCache')==cache_mib if cache_mib is not None else info.get('configuredCache') in CACHE_LEVELS) and info.get('base')==vision and info.get('context')==context and bool(info.get('plus'))==plus
    except (OSError,http.client.HTTPException,ValueError):return False
    finally:c.close()

def serve(port=18284,slots=1,cache_mib=8192,vision=False,open_ui=False,context=CTX,plus=False):
    try:httpd=Server(('127.0.0.1',port),Handler)
    except OSError:
        if open_ui and match_running(port,slots,cache_mib,vision,context,plus):
            print('실행 중인 로컬 모델에 연결합니다.',flush=True)
            os.startfile(f'http://127.0.0.1:{port}/')
            return
        raise
    if cache_mib is None:
        cache_mib=long_cache_mib()
        print(f'Long 시작 시점의 가용 메모리에 맞춘 대화 캐시 상한은 {cache_mib:,} MiB입니다.',flush=True)
    engine=Engine(slots,cache_mib,vision,context,plus)
    httpd.engine=engine;httpd.shelf=Shelf()
    print(f'http://127.0.0.1:{httpd.server_port}  ·  Mistral 5 Nano Uncensored  ·  MAX',flush=True)
    print('브라우저에서 위 주소를 여세요. 이 창에서 Ctrl+C를 누르면 서버가 종료됩니다.',flush=True)
    def start():
        try:engine.start()
        except Exception as err:print('시작을 확인하세요.',str(err)[:320],flush=True)
    t=threading.Thread(target=start,daemon=True);t.start()
    if open_ui:
        try:os.startfile(f'http://127.0.0.1:{httpd.server_port}/')
        except OSError:pass
    try:httpd.serve_forever(poll_interval=.25)
    except KeyboardInterrupt:pass
    finally:httpd.server_close();engine.shutdown();t.join(timeout=4)

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--port',type=int,default=18284)
    args.add_argument('--slots',type=int,choices=[1,2,3,4,6,8],default=1)
    args.add_argument('--context',type=int,choices=[131072,262144,524288,1048576],default=CTX)
    args.add_argument('--cache-mib',type=int,choices=CACHE_LEVELS,help='RAM cache ceiling in MiB, default 8192. Overrides --auto-long-cache.')
    args.add_argument('--auto-long-cache',action='store_true',help='Select a RAM cache ceiling at startup for the Long profile')
    args.add_argument('--vision',action='store_true')
    args.add_argument('--plus',action='store_true',help='Use the supplementary HIP build for long sequences')
    args.add_argument('--open',action='store_true',help='Open the local UI once the HTTP listener is ready')
    args.add_argument('--no-open',action='store_true')
    par=args.parse_args()
    if par.cache_mib is None and not(par.auto_long_cache and par.context==1048576 and not par.vision):par.cache_mib=8192
    if par.context*par.slots>1048576:
        args.error('이 PC에서 전체 세션의 문맥 합이 1,048,576을 초과합니다. 세션 수를 줄여 주세요.')
    try:serve(par.port,par.slots,par.cache_mib,par.vision,par.open and not par.no_open,par.context,par.plus)
    except OSError as ex:
        print('시작 실패. 기존 서버가 같은 포트를 사용 중인지 확인하세요.',str(ex),file=sys.stderr)
        raise SystemExit(1)
