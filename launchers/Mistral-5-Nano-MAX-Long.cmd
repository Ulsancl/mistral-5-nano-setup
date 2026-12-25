@echo off
setlocal
chcp 65001 >nul
call "%~dp0Mistral-5-Nano-MAX-Fast.cmd" --plus --context 1048576 --auto-long-cache %*
exit /b %errorlevel%
