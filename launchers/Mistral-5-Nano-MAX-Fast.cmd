@echo off
setlocal
chcp 65001 >nul
set "NANO=%~dp0Mistral-5-Nano-Fast"
if not exist "%NANO%\py\python.exe" goto missing
if not exist "%NANO%\web.py" goto missing
"%NANO%\py\python.exe" -I -B -S -u -X utf8 "%NANO%\web.py" --open %*
if errorlevel 1 goto failed
exit /b 0
:missing
echo 실행 파일이 없습니다. Mistral-5-Nano-Fast 폴더를 확인하세요.
:failed
pause
exit /b 1
