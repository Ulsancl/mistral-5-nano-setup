@echo off
setlocal
chcp 65001 >nul
set "APP=%~dp0Glimmer-Qwen4-벤치마크\engine\llama-server.exe"
set "GGUF=%~dp0Mistral-5-Nano-95B-Uncensored\NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf"
set "VISION=%~dp0Mistral-5-Nano-95B-Uncensored\mmproj-NemoChonk-Nano-95B-A7B-Preview-BF16.gguf"
if not exist "%APP%" goto missing
if not exist "%GGUF%" goto missing
if not exist "%VISION%" goto missing
echo Mistral 5 Nano ^| MAX + n-gram ^| 131,072 토큰 문맥
echo 모델 로딩이 끝나면 브라우저에서 http://127.0.0.1:18284 를 여세요.
echo 종료하려면 이 창에서 Ctrl+C를 누르세요.
"%APP%" -m "%GGUF%" --mmproj "%VISION%" --offline --host 127.0.0.1 --port 18284 --cors-origins localhost --no-ui-mcp-proxy --alias mistral-5-nano-local --device Vulkan0 -ngl 999 -fa on -np 1 -c 131072 -n -1 -b 512 -ub 256 --jinja --reasoning-effort max --cache-ram 0 --spec-type ngram-simple --spec-ngram-simple-size-n 8 --spec-ngram-simple-size-m 8 --ui
if errorlevel 1 goto failed
exit /b 0
:missing
echo 실행 엔진이나 모델 파일을 찾지 못했습니다.
:failed
pause
exit /b 1
