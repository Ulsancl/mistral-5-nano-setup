@echo off
setlocal
chcp 65001 >nul
call "%~dp0Mistral-5-Nano-MAX-Fast.cmd" --plus %*
exit /b %errorlevel%
