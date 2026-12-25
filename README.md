# 미스트랄 5 나노 (95B A7B Uncensored) · 제어센터 · 로컬 작업실 · M5 Code v2 하네스 (`mistral-5-nano-setup`)

**NemoChonk Nano 95B A7B Uncensored (`APEX-I-Quality`)** 본체 가중치와 `MTP Q8_0` 투기적 디코딩 보조 모델, `mmproj BF16` 비전 프로젝터, 커스텀 ROCm/HIP 엔진(**`gufo-turbo.exe` [Halo3] / `gufo-plus.exe` / `gufo.exe`**), **미스트랄 제어센터(`MistralCenter.exe`)**, 로컬 웹 작업실(`web.py` + `Mistral-5-Nano-MAX*.cmd`), 그리고 **M5 Code v2 코딩 터미널 하네스(`center/code`)** 전체를 다른 Windows 기기에 단독으로 복원·사용할 수 있도록 구성한 저장소입니다.

![미스트랄 제어센터](center-src/Layout-0.png)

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
