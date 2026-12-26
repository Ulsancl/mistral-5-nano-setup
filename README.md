# 미스트랄 5 나노 (95B A7B Uncensored) · 제어센터 · 로컬 작업실 · M5 Code v2 하네스 (`mistral-5-nano-setup`)

**NemoChonk Nano 95B A7B Uncensored (`APEX-I-Quality`)** 본체 가중치와 `MTP Q8_0` 투기적 디코딩 보조 모델, `mmproj BF16` 비전 프로젝터, 커스텀 ROCm/HIP 엔진(**`gufo-turbo.exe` [Halo3] / `gufo-plus.exe` / `gufo.exe`**), **미스트랄 제어센터(`MistralCenter.exe`)**, 로컬 웹 작업실(`web.py` + `Mistral-5-Nano-MAX*.cmd`), 그리고 **M5 Code v2 코딩 터미널 하네스(`center/code`)** 전체를 다른 Windows 기기에 단독으로 복원·사용할 수 있도록 구성한 저장소입니다.

![미스트랄 제어센터](center-src/Layout-0.png)

## 열린 대화와 저장된 JSON 검색

로컬 작업실에서 **대화 검색** 또는 `Ctrl+Shift+F`로 현재 탭에 열린 대화 사이를 이동합니다. 저장한 대화는 [읽기 전용 뷰어](Mistral-5-Nano-Fast/client/Explore.html)를 `client` 폴더와 함께 내려받아 로컬에서 여세요. 여러 파일을 한 번에 검색할 수 있습니다. 모델과 서버는 필요하지 않습니다. 제목과 메시지, 질문에 붙인 파일명만 검색합니다. [사용 안내](Mistral-5-Nano-Fast/사용안내.md)에 단축키와 검색 범위를 정리했습니다.

## 설치 전에 전송량 확인하기

[Plan.html](Plan.html)을 **저장소의 `plan/` 폴더와 함께** 내려받고 브라우저에서 여세요. 서버나 별도 패키지 없이 작동합니다. v1.0.0 기준 새 설치는 릴리스 파일 35개, 약 **56.07 GiB**를 받습니다. Qwen4와 공유하는 도구는 각 설치 표식이 있으면 건너뜁니다.

- 내려받기 속도를 입력하세요. `100 Mbps`와 `12.5 MB/s`는 같은 속도입니다. 이미 설치한 구성에 **보유 가정**을 체크하면 남은 전송량과 시간이 바뀝니다. 실제 설치 설정은 바뀌지 않습니다.
- 항목을 펼치면 설치 대상, 분할 파일명, 크기와 SHA-256 기준값이 나옵니다. **표 저장**은 필터와 관계없이 전체 파일의 수신 예상 바이트를 한글 TSV로 저장합니다.
- 표시한 시간은 전송만 계산합니다. 압축 해제, 병합, 검증과 설치 후 저장 공간은 별도입니다.

### Windows PC에서 실제 파일 확인

저장소 폴더의 PowerShell에서 실행하세요. `-PlanOnly`와 `-PlanJson`은 해당 기기의 설치 대상과 캐시를 읽고 설치 전에 종료합니다. 내려받기, 파일 복사, 바로가기 생성과 시스템 등록을 실행하지 않습니다. 대용량 가중치의 해시를 읽는 데 시간이 걸릴 수 있습니다.

```powershell
# 콘솔에서 확인
.\Setup.cmd -PlanOnly

# 경로를 변경한 설치의 예
.\Setup.cmd -PlanOnly -ModelsRoot "D:\Models"

# 결과를 별도 파일에 저장
.\Setup.cmd -PlanJson | Set-Content -Encoding UTF8 .\plan-local.json
```

경로를 바꿨다면 `-ModelsRoot` 외에 공유 CLI의 `-LocalAppDataRoot`와 Codex IO의 `-CodexIoRoot`도 확인하세요. `-PlanJson`에도 같은 경로 옵션을 줄 수 있습니다. 위 마지막 명령은 기존 `plan-local.json`을 덮어씁니다. 보관할 결과가 있으면 새 이름을 쓰세요.

`Plan.html`의 **점검 결과 불러오기**에서 JSON을 선택하거나 창에 끌어다 놓으세요. 결과에는 릴리스 파일 이름, 상태, 전송량과 검사 시각이 들어갑니다. 사용자 폴더의 절대 경로는 기록하지 않습니다. 페이지는 입력한 결과를 전송하거나 저장하지 않습니다. **새 설치 기준으로**를 누르면 결과와 보유 가정이 해제됩니다.

- **최종본 일치**와 **캐시 일치**는 크기와 SHA-256을 대조한 결과입니다. 런타임의 **설치 표식**은 설치기가 확인하는 대표 파일의 존재만 뜻합니다.
- **이어받기 예상**은 시스템 `curl.exe`가 있고 일부만 받은 경우입니다. 이어받기 지원 여부와 실제 설치 시점의 내용에 따라 전송량이 달라집니다. 완성된 단일 파일의 `.downloading`은 설치기에서 다시 받습니다.
- **불일치**와 **읽기 오류**가 있으면 해당 항목을 펼쳐 대상 파일과 경로를 확인하세요. 전송량이 0이어도 병합이나 압축 해제는 필요할 수 있습니다.

### 점검 도구 개발 및 테스트

`release-manifest.json`을 바꿨다면 `node plan/build.cjs`로 오프라인 목록을 갱신하고 `plan/profile.js`의 이름과 대상 순서를 대조하세요. 아래 테스트는 릴리스 파일을 내려받지 않습니다.

```powershell
node plan/build.cjs --check
node --test tests/plan.test.cjs tests/chat-index.test.cjs
powershell -NoProfile -File .\tests\measure.ps1
```

## 포함 구성

- **미스트랄 제어센터 (`Mistral-5-Nano-Fast/center/MistralCenter.exe`)**
  - **1,048,576 토큰(104만 문맥) Turbo + MTP · HIGH** 프로필 서버 구동, 로컬 웹 채팅 열기(`127.0.0.1:18284`), 작업 폴더 지정 **M5 Code v2 코딩 터미널 시작(YOLO)**, Tor 격리 조사 터미널(`MistralCenterDual.exe` / `m5_tor.py`)
- **로컬 웹 작업실 및 전용 실행기 (`launchers/Mistral-5-Nano-MAX*.cmd`, `Mistral-5-Nano-Fast/`)**
  - `MAX` / `Plus` / `Fast` / `Long`(104만 토큰) / `Batch`(동시 8슬롯) / `Vulkan` 실행기
  - 대용량 CSV·TSV 표 조회·집계, 미리 읽기 프리필, 빈칸 양식 채우기, 원문 대조, 파이썬 구문 점검, 네이티브 이미지 비전 지원
  - 상세 설명서: [`Mistral-5-Nano-Fast/사용안내.md`](Mistral-5-Nano-Fast/사용안내.md)
- **M5 Code v2 코딩 터미널 하네스 (`Mistral-5-Nano-Fast/center/code/`)**
  - AVX2 네이티브 가속(`m5text.node`), 정적 구문·호출·영향도·HTML 점검 MCP(`m5checks`: `m5_check`, `m5_map`, `m5_impact`, `m5_html`), 창 직접 선택 UI 조작 MCP(`m5window` / `/qscreen`), `Computer IO` & `Chrome IO` 상시 연결
  - `/qtrace`, `/qimpact`, `/qcheck`, `/qpage`, `/qfix`, `/qmcp`, `/qwork`, `/qplan`, `/qreview`, `/qverify`, `/qtest`, `/qtps` 명령 및 스킬 6종
  - 상세 설명서: [`Mistral-5-Nano-Fast/center/code/사용법.txt`](Mistral-5-Nano-Fast/center/code/사용법.txt)
- **GitHub Release (`v1.0.0`) 자동 다운로드 항목**
  - `mistral-native-runtime.zip`: `gufo-turbo.exe`(Halo3), `gufo-plus.exe`, `gufo.exe`, `nano_vision.dll`, ROCm/HIP 런타임 DLL, 내장 포터블 Python(`py/`), Vulkan 백업 엔진
  - `mistral-shared-agent-tools.zip`: M5 Code v2 터미널 단독 구동에 필요한 `node.exe`, `Qwen Code 0.29.9` CLI 런타임, `coding-tools` (`qwen4-local-setup`을 먼저 설치한 경우 자동 건너뜀)
  - `codex-io-v1.0.0.zip`: `Chrome IO` & `Computer IO` 로컬 MCP 서버 패키지
  - `NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf` (49.25 GiB)
  - `mtp-NemoChonk-Nano-95B-A7B-Preview-Q8_0.gguf` (3.29 GiB)
  - `mmproj-NemoChonk-Nano-95B-A7B-Preview-BF16.gguf` (3.15 GiB)
  - *(모든 대용량 GGUF는 `1.9 GiB` 파트로 분할되어 이어받기 다운로드 후 SHA-256 검증과 함께 자동 병합됩니다.)*

## 다른 기기에서 설치 및 실행 방법

1. 저장소를 클론하거나 내려받습니다.
   ```powershell
   git clone https://github.com/Ulsancl/mistral-5-nano-setup.git
   cd mistral-5-nano-setup
   ```
2. **`Setup.cmd`를 더블클릭**하거나 PowerShell에서 실행합니다.
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\Install.ps1 -RegisterChromeIo
   ```
   - 기본 설치 경로: `%USERPROFILE%\Documents\ChatGPT\로컬 모델`
   - 새 기기의 Windows 사용자 계정 경로에 맞춰 M5 Code 하네스 `settings.json` 및 Chrome IO 설정을 자동 구성하고, 바탕화면에 **`미스트랄 제어센터`** 바로가기를 생성합니다.
