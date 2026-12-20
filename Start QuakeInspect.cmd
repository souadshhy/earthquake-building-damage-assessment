@echo off
cd /d "%~dp0"
if exist engine\python.exe (
 engine\python.exe -B -u start.py
) else (
 .venv\Scripts\python.exe -B -u start.py
)
if errorlevel 1 pause
