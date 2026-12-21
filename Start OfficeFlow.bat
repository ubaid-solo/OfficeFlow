@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py run.py
  goto :end
)
where python >nul 2>nul
if %errorlevel%==0 (
  python run.py
  goto :end
)
start "" "%~dp0index.html"
:end
