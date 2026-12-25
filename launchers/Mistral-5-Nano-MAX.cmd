@echo off
setlocal
chcp 65001 >nul
if not exist "%~dp0Mistral-5-Nano-MAX-Fast.cmd" goto legacy
if not exist "%~dp0Mistral-5-Nano-Fast\native\gufo-plus.exe" goto normal
call "%~dp0Mistral-5-Nano-MAX-Fast.cmd" --plus %*
exit /b %errorlevel%
:normal
call "%~dp0Mistral-5-Nano-MAX-Fast.cmd" %*
exit /b %errorlevel%
:legacy
call "%~dp0Mistral-5-Nano-MAX-Vulkan.cmd"
exit /b %errorlevel%
