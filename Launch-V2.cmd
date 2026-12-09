@echo off
cd /d "%~dp0"
start "Context Overlay V2" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
