"""Private localhost launcher for the Windows control center. No console or external services required."""
from __future__ import annotations
import hashlib, os, secrets, sys, threading, time, urllib.parse
from pathlib import Path

HOME = Path(__file__).resolve().parent
APP = HOME.parent
sys.path.insert(0, str(APP))
import web
from runtime import Engine

PORT = 18284
PROFILES = ('turbolong', 'turbo', 'plus', 'long', 'batch')
HUB = 'mistral-nano-center-v1'
TURBO_SHA = 'ffe2889fa54575f45b5fe2671983dbba508ee45a08e77930fd2c94265f20ba19'
INSTANCE = secrets.token_hex(16)


class ManagedEngine(Engine):
    def __init__(self, profile):
        self.profile = profile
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
        for k in list(env):
            if k.upper().startswith(('NANO_TEST_', 'NANO_EXP_', 'NANO_DF', 'NANO_FG_', 'NANO_LOAD_')):
                env.pop(k)
        return args,env

    def status(self):
        s=super().status()
        s.update(center=HUB, centerProfile=self.profile, centerPid=os.getpid(), centerInstance=INSTANCE)
        if self.ready and not s['ready'] and not s['error'] and self.running:
            s['error']='모델이 종료됐습니다. 서버를 닫고 다시 시작하세요.'
        return s


class Handler(web.Handler):
    def do_GET(self):
        # Keep the original chat client on disk and the legacy launchers unchanged.
        if urllib.parse.urlsplit(self.path).path == '/app.js':
            if not self.authorize():return
            name,mime=web.ASSETS['/app.js']
            js=(APP/'client'/name).read_bytes()
            prefix=b"server.plus?'HIP + MTP Plus'"
            label=b"['turbo','turbolong'].includes(server.centerProfile)?'Turbo + MTP':"+prefix
            return self.send(200,js.replace(prefix,label),mime)
        return super().do_GET()

    def do_POST(self):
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
