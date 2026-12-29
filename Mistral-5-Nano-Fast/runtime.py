"""Local model lifecycle. The launcher owns its child and never kills another user's server."""
from __future__ import annotations
import os, sys, json, time, threading, secrets, subprocess, socket, http.client
from pathlib import Path
from contextlib import contextmanager

APP=Path(__file__).resolve().parent
ROOT=APP.parent
TARGET=ROOT/'Mistral-5-Nano-95B-Uncensored'/'NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf'
IMAGE=ROOT/'Mistral-5-Nano-95B-Uncensored'/'mmproj-NemoChonk-Nano-95B-A7B-Preview-BF16.gguf'
DRAFT=APP/'mtp-NemoChonk-Nano-95B-A7B-Preview-Q8_0.gguf'
NATIVE=APP/'native'/'gufo.exe'
ENCODER=NATIVE.parent/'vision'/'nano_vision.dll'
VISION=ROOT/'Glimmer-Qwen4-벤치마크'/'engine'/'llama-server.exe'
ALIAS='mistral-5-nano-local'
CTX=131072

class OwnedJob:
    """Ensure a closed console cannot leave an orphan inference process on Windows."""
    def __init__(self):
        self.handle=None
        if sys.platform!='win32':return
        import ctypes as c
        from ctypes import wintypes as w
        k=c.WinDLL('kernel32',use_last_error=True)
        k.CreateJobObjectW.argtypes=[c.c_void_p,c.c_wchar_p];k.CreateJobObjectW.restype=w.HANDLE
        k.SetInformationJobObject.argtypes=[w.HANDLE,c.c_int,c.c_void_p,w.DWORD];k.SetInformationJobObject.restype=w.BOOL
        k.AssignProcessToJobObject.argtypes=[w.HANDLE,w.HANDLE];k.AssignProcessToJobObject.restype=w.BOOL
        k.CloseHandle.argtypes=[w.HANDLE];k.CloseHandle.restype=w.BOOL
        class Basic(c.Structure):
            _fields_=[('time1',c.c_int64),('time2',c.c_int64),('flags',w.DWORD),('min',c.c_size_t),('max',c.c_size_t),
                ('count',w.DWORD),('affinity',c.c_size_t),('priority',w.DWORD),('sched',w.DWORD)]
        class Limits(c.Structure):
            _fields_=[('basic',Basic),('io',c.c_uint64*6),('memory',c.c_size_t*4)]
        self.api=k
        self.handle=k.CreateJobObjectW(None,None)
        limits=Limits();limits.basic.flags=0x2000
        if not self.handle or not k.SetInformationJobObject(self.handle,9,c.byref(limits),c.sizeof(limits)):
            self.close();raise c.WinError(c.get_last_error())
    def bind(self,proc):
        if self.handle is not None and not self.api.AssignProcessToJobObject(self.handle,int(proc._handle)):
            import ctypes as c
            raise c.WinError(c.get_last_error())
    def close(self):
        if self.handle is not None:
            self.api.CloseHandle(self.handle);self.handle=None

def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));return s.getsockname()[1]

def _media(data):
    # Chat uses messages. Responses accepts a string or a list of input items.
    # Never search strings or nested tool payloads for image references.
    for field in ('messages', 'input'):
        messages = data.get(field)
        if not isinstance(messages, list):
            continue
        for message in messages:
            if not isinstance(message, dict):
                continue
            parts = message.get('content')
            if not isinstance(parts, list):
                parts = [message]
            for part in parts:
                if isinstance(part, dict) and part.get('type') in (
                    'image', 'image_url', 'input_image', 'video', 'video_url', 'input_video'
                ):
                    yield part


def visual(data):
    return bool(data.get('image_data')) or next(_media(data), None) is not None


def native_images(data):
    if data.get('image_data'):
        return False
    found = False
    for item in _media(data):
        kind = item['type']
        if kind in ('image_url', 'input_image'):
            value = item.get('image_url')
            if isinstance(value, dict):
                value = value.get('url')
            if not isinstance(value, str) or not value.lower().startswith((
                'data:image/png;base64,', 'data:image/jpeg;base64,',
                'data:image/jpg;base64,', 'data:image/webp;base64,'
            )):
                return False
        elif kind == 'image':
            src = item.get('source')
            if (not isinstance(src, dict) or src.get('type') != 'base64'
                    or src.get('media_type') not in ('image/jpeg', 'image/png', 'image/webp')):
                return False
        else:
            return False
        found = True
    return found


class Engine:
    def __init__(self,slots=1,cache_mib=8192,base=False,context=CTX,plus=False):
        self.slots=slots;self.cache_mib=cache_mib
        self.context=context
        self.plus=bool(plus)
        self.native=(NATIVE.parent/'gufo-plus.exe') if plus else NATIVE
        self.force_base=base
        self.local_images=not base and ENCODER.is_file() and IMAGE.is_file()
        self.load_lock=threading.Lock();self.cv=threading.Condition()
        self.proc=None;self.port=0;self.token='';self.mode='';self.active=0
        self.running=True;self.ready=False;self.error='';self.job=OwnedJob()
        self.started=0;self.load_time=0;self.switches=0
        self.path=APP/'logs';self.path.mkdir(exist_ok=True)
        self.log=None;self.generation=0
    def status(self):
        with self.cv:
            alive=self.proc is not None and self.proc.poll() is None
            return dict(service='nano-workbench-1',mode=self.mode,ready=bool(alive and self.ready),active=self.active,
                context=self.context,context_length=self.context,generation=self.generation,model=ALIAS,effort='max',
                configuredSlots=self.slots,configuredCache=self.cache_mib,plus=self.plus,
                slots=self.slots if self.mode=='fast' else 1,cache=self.cache_mib,
                started=self.started,loadSeconds=round(self.load_time,1),error=self.error,
                switching=self.switches,vision=IMAGE.is_file() and VISION.is_file(),base=self.force_base,
                nativeVision=self.local_images)
    def wait_ready(self,generation,timeout=9.0):
        if type(generation)!=int or generation<0:
            raise ValueError('엔진 상태 번호를 확인하세요.')
        # No polling of the GPU, and never hold load_lock while a client waits.
        with self.cv:
            changed=self.cv.wait_for(lambda: self.ready or not self.running or bool(self.error)
                                     or self.generation!=generation,timeout=timeout)
            return dict(changed=bool(changed),running=self.running,generation=self.generation,
                        ready=self.ready,error=bool(self.error))
    def options(self,mode):
        def rel(p):return str(p.relative_to(ROOT))
        listen=['--host','127.0.0.1','--port',str(self.port)]
        env=dict(os.environ)
        if mode=='fast':
            if not DRAFT.is_file() or DRAFT.stat().st_size!=3530492736:
                raise ValueError('MTP 보조 파일이 없거나 크기가 다릅니다.')
            env['PATH']=str(NATIVE.parent)+';'+env['PATH']
            if self.plus:
                if not self.native.is_file():raise ValueError('추가 엔진을 찾을 수 없습니다. 기본 실행기를 사용하세요.')
                # Do not allow environment switches from development trials
                # to silently change the measured build configuration.
                env.pop('NANO_TEST_NOHEAD',None)
                env.pop('NANO_TEST_NOCOL',None)
            args=[str(self.native),'serve',*listen,'llm','--model',rel(TARGET),'--served-model-name',ALIAS,
                  '--context',str(self.context),'--sessions',str(self.slots),'--think','on','--reasoning-effort','max',
                  '--max-tokens','-1','--speculative','mtp','--mtp-model',rel(DRAFT),
                  '--max-output-bytes',str(self.context*1024),
                  '--cache-ram-bytes',str(self.cache_mib*1048576) if self.cache_mib else 'off']
            if self.local_images:args+=['--mmproj',rel(IMAGE)]
        elif mode=='vision':
            env['LLAMA_API_KEY']=self.token
            args=[str(VISION),'-m',rel(TARGET),'--mmproj',rel(IMAGE),'--offline',*listen,
                 '--cors-origins','localhost','--no-ui','--no-ui-mcp-proxy','--alias',ALIAS,
                 '--device','Vulkan0','-ngl','999','-fa','on','-np','1','-c',str(self.context),'-n','-1',
                 '-b','512','-ub','256','--jinja','--reasoning-effort','max','--cache-ram',str(self.cache_mib),
                 '--temp','1.0','--top-k','0','--top-p','1.0','--min-p','0.005']
            if self.cache_mib:args+=['--kv-unified','--cache-idle-slots']
        else:raise ValueError('알 수 없는 엔진입니다.')
        return args,env
    def close_worker(self):
        with self.cv:
            self.ready=False
            p=self.proc;self.proc=None
        if p and p.poll() is None:
            p.terminate()
            try:p.wait(timeout=25)
            except subprocess.TimeoutExpired:p.kill();p.wait(timeout=10)
        if self.log:self.log.close();self.log=None
    def shutdown(self):
        with self.cv:
            self.running=False;self.cv.notify_all()
        with self.load_lock:
            self.close_worker()
            self.job.close()
    def _get(self,route):
        conn=http.client.HTTPConnection('127.0.0.1',self.port,timeout=3)
        try:
            conn.request('GET',route,headers={'Authorization':'Bearer '+self.token})
            resp=conn.getresponse()
            if resp.status!=200:return {}
            return json.loads(resp.read())
        finally:conn.close()
    def _ensure(self,mode):
        if not self.running:raise RuntimeError('서버가 종료됐습니다.')
        if self.ready and self.mode==mode and self.proc and self.proc.poll() is None:return
        with self.cv:
            while self.active and self.running:
                self.cv.wait(timeout=.5)
            if not self.running:raise RuntimeError('서버가 종료됐습니다.')
            if self.mode and mode!=self.mode:self.switches+=1
            self.mode=mode;self.error='';self.ready=False;self.load_time=0
            self.started=time.time()
        self.close_worker()
        try:
            if not TARGET.is_file() or TARGET.stat().st_size!=52879227776:raise ValueError('본체 GGUF 파일을 확인하세요.')
            self.port=free_port();self.token=secrets.token_urlsafe(36)
            args,env=self.options(mode)
            self.log=(self.path/(mode+'.log')).open('wb')
            proc=subprocess.Popen(args,env=env,cwd=ROOT,stdout=self.log,stderr=self.log,stdin=subprocess.DEVNULL,
                     creationflags=subprocess.CREATE_NO_WINDOW)
            self.proc=proc;self.job.bind(proc)
            limit=time.monotonic()+420
            while self.running and time.monotonic()<limit:
                if proc.poll() is not None:raise RuntimeError('모델 로딩이 중단됐습니다. 다른 모델이 메모리를 사용 중인지 확인하세요.')
                try:
                    p=self._get('/props')
                    if p.get('model_alias')==ALIAS:
                        if not (ROOT/p['model_path']).samefile(TARGET):raise RuntimeError('다른 모델이 응답했습니다.')
                        break
                except (OSError,http.client.HTTPException,ValueError):pass
                # Keep the existing positive identity check. Near the usual startup
                # window notice a ready worker promptly, back off on very slow opens.
                elapsed=time.time()-self.started
                time.sleep(.12 if 12<=elapsed<=36 else .4)
            else:raise TimeoutError('모델을 불러오지 못했습니다.')
            with self.cv:
                self.ready=True;self.load_time=time.time()-self.started;self.generation+=1
                self.cv.notify_all()
            print(f'[{mode}] 준비 완료 · {self.load_time:.1f}초 · {self.status()['effort']} · {self.context:,}토큰',flush=True)
        except Exception as ex:
            self.close_worker()
            with self.cv:
                self.error=str(ex)[:250];self.cv.notify_all()
            raise
    def start(self):
        with self.load_lock:self._ensure('vision' if self.force_base else 'fast')
    @contextmanager
    def acquire(self,requested=None):
        with self.load_lock:
            mode='vision' if self.force_base else requested or self.mode or 'fast'
            self._ensure(mode)
            with self.cv:
                self.active+=1
        try:yield self.port, mode, self.token
        finally:
            with self.cv:
                self.active-=1
                self.cv.notify_all()
