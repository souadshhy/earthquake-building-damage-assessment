@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Follow the setup in README.md first. & pause & exit /b 1)
.venv\Scripts\python.exe scripts\prepare_inspection.py || goto fail
for /f "delims=" %%D in ('.venv\Scripts\python.exe -c "import pathlib; print(pathlib.Path.cwd().resolve())"') do pushd "%%D\frontend"
if not exist node_modules call npm.cmd ci
call npm.cmd run build
if errorlevel 1 goto fail
popd
echo Open http://127.0.0.1:8091 when startup completes.
.venv\Scripts\python.exe -m uvicorn backend.local:app --host 127.0.0.1 --port 8091
:fail
pause
