"""Private localhost launcher for the Windows control center. No console or external services required."""
from __future__ import annotations
import hashlib, os, secrets, sys, threading, time, urllib.parse
from pathlib import Path

HOME = Path(__file__).resolve().parent
APP = HOME.parent
# The control center launches this file under -I -S, without its script directory.
sys.path.insert(0, str(APP))
sys.path.insert(0, str(HOME))
import web
from m5_admission import GenerationQueue, ClientGone
from runtime import Engine

PORT = 18284
PROFILES = ('turbolong', 'turbo', 'plus', 'long', 'batch')
HUB = 'mistral-nano-center-v1'
TURBO_SHA = 'ffe2889fa54575f45b5fe2671983dbba508ee45a08e77930fd2c94265f20ba19'
INSTANCE = secrets.token_hex(16)


class ManagedEngine(Engine):
    def __init__(self, profile):
        self.profile = profile
        self.generation_queue = GenerationQueue()
        context = 1048576 if profile in ('long','turbolong') else 131072
        slots = 8 if profile == 'batch' else 1
        cache = web.long_cache_mib() if profile in ('long','turbolong') else 8192
        super().__init__(slots, cache, False, context, profile != 'batch')
        if profile in ('turbo','turbolong'):
            self.native = APP/'native'/'gufo-turbo.exe'

    def options(self, mode):
        if mode == 'fast' and self.profile in ('turbo','turbolong'):
            if not self.native.is_file():
                raise ValueError('Turbo 실행 파일이 없습니다. 서버를 종료하고 Plus를 선택하세요.')
            with self.native.open('rb') as f:
                ok = hashlib.file_digest(f,'sha256').hexdigest() == TURBO_SHA
            if not ok:
                raise ValueError('Turbo 파일이 검증한 버전과 다릅니다. 서버를 종료하고 Plus를 선택하세요.')
        args,env = super().options(mode)
        args[args.index('--reasoning-effort')+1]='high'
        for k in list(env):
            if k.upper().startswith(('NANO_TEST_', 'NANO_EXP_', 'NANO_DF', 'NANO_FG_', 'NANO_LOAD_')):
                env.pop(k)
        return args,env

    def status(self):
        s=super().status()
        if self.profile=='turbolong' and getattr(self,'role','normal')=='normal':
            meter=self.generation_queue.sample()
            s['admission']=meter
            s['active']=max(s.get('active',0),int(meter['serving']))+meter['waiting']
        if self.profile in ('turbo','turbolong') and self.mode=='fast' and self.ready:
            s.update(engineTag='Halo3',turboSha=TURBO_SHA)
        s.update(effort="high",codeReady=True,center=HUB, centerProfile=self.profile, centerPid=os.getpid(), centerInstance=INSTANCE)
        if self.ready and not s['ready'] and not s['error'] and self.running:
            s['error']='모델이 종료됐습니다. 서버를 닫고 다시 시작하세요.'
        return s


class Handler(web.Handler):
    def body(self):
        obj=super().body()
        if isinstance(obj,dict) and self.path.split('?')[0] in ('/v1/chat/completions','/chat/completions','/v1/chat/completions/input_tokens','/lab/chat-refs','/lab/count-refs'):
            if obj.get('model')=='m5-code-budget':
                # Explicit batch/evaluation alias. The uncapped high alias below is unchanged.
                if self.server.engine.profile!='turbolong':
                    raise ValueError('예산 프로필은 긴 문서 Turbo에서만 사용할 수 있습니다.')
                cap=obj.get('max_tokens')
                budget=obj.get('reasoning_budget_tokens')
                effort=obj.get('reasoning_effort','high')
                if (type(cap) is not int or type(budget) is not int or
                        not 0 <= budget < cap <= self.server.engine.context or
                        effort not in ('low','high','max') or any(k in obj for k in
                         ('max_completion_tokens','reasoning','thinking','enable_thinking','chat_template_kwargs'))):
                    raise ValueError('추론 예산은 0 이상이고 전체 출력 한도보다 작아야 합니다. 추론 강도는 low, high, max 중 하나를 사용하세요.')
                obj.update(model='mistral-5-nano-local',reasoning_effort=effort)
                self.terminal=True
            elif obj.get('model')=='m5-code-high':
                if self.server.engine.profile!='turbolong':
                    raise ValueError('터미널은 긴 문서 Turbo로 실행하세요.')
                obj.update(model='mistral-5-nano-local',reasoning_effort='high')
                for key in ('max_tokens','max_completion_tokens','reasoning_budget_tokens','reasoning','thinking','enable_thinking'):
                    obj.pop(key,None)
                obj.pop('chat_template_kwargs',None)
                self.terminal=True
            elif not any(k in obj or k in (obj.get('chat_template_kwargs') or {}) for k in ('reasoning_effort','reasoning','thinking','enable_thinking')):
                obj['reasoning_effort']='high'
        return obj

    def proxy(self,path,obj,mode,sources=None):
        if getattr(self,'terminal',False) and obj:
            print('M5 Code',self.server.engine.context,obj.get('reasoning_effort'),'tools',len(obj.get('tools') or []),'results',sum(1 for m in obj.get('messages',[]) if m.get('role')=='tool'),'limit',obj.get('max_tokens'),flush=True)
        engine=self.server.engine
        normal=engine.profile=='turbolong' and getattr(engine,'role','normal')=='normal'
        if not normal or path not in web.GENERATION_PATHS or not isinstance(obj,dict):
            return super().proxy(path,obj,mode,sources)
        terminal=bool(getattr(self,'terminal',False))
        webchat=self.headers.get('X-Nano-Local')=='1'
        primary=(terminal or webchat) and self.headers.get('X-M5-Work-Class')!='secondary'
        client=self.connection if self.watch_stream(path,obj) else None
        try:
            with engine.generation_queue.enter(primary,client) as delay:
                if delay>.01:
                    print('M5 admission', 'interactive' if primary else 'regular',
                          'queue_ms',round(delay*1000,2),flush=True)
                return super().proxy(path,obj,mode,sources)
        except ClientGone:
            self.close_connection=True
            return

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path=='/':
            if not self.authorize():return
            name,mime=web.ASSETS['/']
            page=(APP/'client'/name).read_text('utf8').replace('value="max" selected','value="max"').replace('value="high">HIGH','value="high" selected>HIGH').replace('기본 추론 강도는 MAX','기본 추론 강도는 HIGH')
            return self.send(200,page.encode(),mime)
        # Keep the original chat client on disk and the legacy launchers unchanged.
        if urllib.parse.urlsplit(self.path).path == '/app.js':
            if not self.authorize():return
            name,mime=web.ASSETS['/app.js']
            js=(APP/'client'/name).read_bytes()
            prefix=b"server.plus?'HIP + MTP Plus'"
            label=b"['turbo','turbolong'].includes(server.centerProfile)?'Turbo + MTP':"+prefix
            return self.send(200,js.replace(prefix,label).replace(b"effort:'max'", b"effort:'high'").replace('기본 MAX'.encode(),'기본 HIGH'.encode()),mime)
        return super().do_GET()

    def do_POST(self):
        self.terminal=False
        # A center instance may only stop the same server it checked.
        if self.path=='/lab/center-stop':
            if not self.authorize():return
            if self.headers.get('X-Nano-Local')!='1' or self.headers.get('X-Center-Instance')!=INSTANCE:
                return self.error(409,'서버가 변경됐습니다. 상태를 다시 확인하세요.')
            if self.server.engine.status()['active']:
                return self.error(409,'진행 중인 요청이 끝난 뒤 서버를 종료하세요.')
            self.close_connection=True
            self.send(200,{'ok':True})
            threading.Thread(target=self.server.shutdown,daemon=True).start()
            return
        return super().do_POST()


def run(profile,port=PORT):
    if profile not in PROFILES:raise ValueError('잘못된 실행 모드')
    with web.Server(('127.0.0.1',port),Handler) as httpd:
        engine=ManagedEngine(profile)
        httpd.engine=engine
        httpd.shelf=web.Shelf()
        def start():
            try:engine.start()
            except Exception as exc:
                print('시작 오류',str(exc)[:240],flush=True)
        load=threading.Thread(target=start,daemon=True)
        try:
            load.start()
            httpd.serve_forever(poll_interval=.15)
        finally:
            engine.shutdown()
            load.join(timeout=5)


if __name__=='__main__':
    if len(sys.argv)!=2 or sys.argv[1] not in PROFILES:raise SystemExit(2)
    (APP/'logs').mkdir(exist_ok=True)
    with (APP/'logs'/'center.log').open('w',encoding='utf8',buffering=1)as log:
        sys.stdout=sys.stderr=log
        try:
            print(time.strftime('%Y-%m-%d %H:%M:%S'),sys.argv[1],flush=True)
            run(sys.argv[1])
        except Exception as e:
            print('실행 실패',str(e)[:240],flush=True)
            raise SystemExit(1)
