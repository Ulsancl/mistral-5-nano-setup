"""Only one managed Halo2 engine may hold the GPU. A switch always starts a fresh worker."""
import os, sys, threading, time, msvcrt, json, ctypes
from pathlib import Path
from contextlib import contextmanager
HOME = Path(__file__).resolve().parent
sys.path.insert(0,str(HOME))
import host_code as base
from runtime import visual
LOGS=base.APP/'logs'
PORTS={'normal':18284,'tor':18285}

def tor_busy():
    if any((LOGS/'tor').glob('*.turn')):return True
    sessions=HOME/'code-tor'/'local-harness'/'state'/'sessions'
    for mark in sessions.glob('*.client'):
        try:
            pid=int(mark.read_text())
            k=ctypes.windll.kernel32
            handle=k.OpenProcess(0x100000,False,pid)
            if not handle:continue
            try:
                if k.WaitForSingleObject(handle,0)!=258:continue
            finally:k.CloseHandle(handle)
            rec=json.loads(mark.with_suffix('.json').read_text(encoding='utf-8'))
            if rec.get('turn') and not rec.get('finished') and not rec.get('interrupted') and (rec.get('busy') or rec.get('toolCalls')):return True
        except FileNotFoundError:continue
        except (ValueError,OSError):return True
    return False

class DualEngine(base.ManagedEngine):
    def __init__(self,role):
        self.role=role
        super().__init__('turbolong')
        if role=='tor':
            self.path=LOGS/'tor'
            self.path.mkdir(exist_ok=True)
            self.local_images=False

    def status(self):
        st=super().status()
        st.update(centerRole=self.role,clientBusy=self.role=='tor' and tor_busy(),
                  cacheScope='ram-'+self.role)
        return st

class Handler(base.Handler):
    def do_GET(self):
        if self.server.engine.role=='tor' and self.path not in ('/lab/status','/health','/ready','/v1/models','/slots'):
            return self.error(404,'Tor 전용 터미널만 지원합니다.')
        if self.server.engine.role=='tor' and self.path=='/slots':
            if not self.authorize():return
            engine=self.server.engine
            try:
                items=engine._get('/slots') if engine.status()['ready'] else []
                return self.send(200,[{**{k:row.get(k) for k in ('model','is_processing','n_ctx','n_prompt_tokens','n_prompt_tokens_cache','predicted_ms')},'next_token':[{'n_decoded':(row.get('next_token') or [{}])[0].get('n_decoded',0)}]} for row in items])
            except Exception:return self.send(200,[])
        return super().do_GET()

    def body(self):
        if self.server.engine.role!='tor':
            obj=super().body()
            if isinstance(obj,dict) and (obj.get('model')=='m5-tor-high' or
                    (getattr(self,'terminal',False) and not self.headers.get('Authorization') and not self.headers.get('User-Agent'))):
                raise ValueError('이전 Tor 창을 닫고 제어센터의 전용 터미널을 사용하세요.')
            return obj
        obj=base.web.Handler.body(self)
        if self.path=='/v1/chat/completions':
            if obj.get('model')!='m5-tor-high' or visual(obj):
                raise ValueError('Tor 전용 텍스트 요청만 지원합니다.')
            permitted={'read_file','list_directory','glob','grep_search','search_file_content','write_file','edit','multi_edit','replace','todo_write','ask_user_question'}
            permitted.update(prefix+'tor_'+kind for prefix in ('','mcp__m5tor__') for kind in ('search','read','check'))
            if 'tools' in obj:
                obj['tools']=[tool for tool in obj['tools'] if tool.get('function',{}).get('name') in permitted]
                if not obj['tools']:
                    obj.pop('tools',None);obj.pop('tool_choice',None)
            obj.update(model='mistral-5-nano-local',reasoning_effort='high',cache_persist=False)
            for k in ('max_tokens','max_completion_tokens','reasoning_budget_tokens','reasoning','thinking','enable_thinking','chat_template_kwargs'):
                obj.pop(k,None)
            self.terminal=True
        return obj

    def do_POST(self):
        server=self.server
        tor=server.engine.role=='tor'
        if self.path in ('/lab/center-stop','/lab/stop'):
            if not self.authorize():return
            if self.headers.get('X-Nano-Local')!='1':return self.error(403,'로컬 요청만 허용합니다.')
            if self.path=='/lab/center-stop':
                if self.headers.get('X-Center-Instance')!=base.INSTANCE:return self.error(409,'서버 변경')
            elif tor:return self.error(403,'제어센터에서 전환하세요.')
            with server.transition:
                st=server.engine.status()
                if server.draining or server.inflight or st['active'] or st['clientBusy'] or (not st['ready'] and not st['error']):
                    return self.error(409,'진행 중인 요청 또는 도구 작업이 있습니다.')
                server.draining=True
            self.close_connection=True
            try:self.send(200,{'ok':True})
            finally:threading.Thread(target=server.shutdown,daemon=True).start()
            return
        if tor and self.path not in ('/lab/ready','/v1/chat/completions'):
            return self.error(403,'Tor 전용 경로입니다.')
        with server.transition:
            if server.draining:return self.error(409,'모드 전환 중입니다.')
            server.inflight+=1
        try:return super().do_POST()
        finally:
            with server.transition:server.inflight-=1

@contextmanager
def gpu_lock():
    with (LOGS/'m5-engine.lock').open('a+b') as f:
        f.seek(0)
        msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
        try:yield
        finally:
            f.seek(0)
            msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)

def run(role):
    with gpu_lock(),base.web.Server(('127.0.0.1',PORTS[role]),Handler) as srv:
        # Keep the legacy launcher from binding the inactive port. No listener.
        import socket
        with socket.socket() as guard:
            guard.bind(('127.0.0.1', PORTS['tor' if role=='normal' else 'normal']))
            srv.transition=threading.Lock()
            srv.draining=False
            srv.inflight=0
            srv.engine=DualEngine(role)
            srv.shelf=base.web.Shelf()
            def start():
                try:srv.engine.start()
                except Exception as e:print('모델 로드 실패',str(e)[:250],flush=True)
            t=threading.Thread(target=start,daemon=True)
            t.start()
            try:srv.serve_forever(poll_interval=.15)
            finally:
                srv.engine.shutdown()
                t.join(timeout=5)

if __name__=='__main__':
    if len(sys.argv)!=2 or sys.argv[1] not in PORTS:raise SystemExit(2)
    role=sys.argv[1]
    folder=LOGS/'tor' if role=='tor' else LOGS
    folder.mkdir(parents=True,exist_ok=True)
    with (folder/'center.log').open('a',encoding='utf8',buffering=1) as out:
        sys.stdout=sys.stderr=out
        print(time.strftime('%Y-%m-%d %H:%M:%S'),role)
        try:run(role)
        except Exception as e:
            print('시작 실패',str(e)[:250],flush=True)
            raise SystemExit(1)
