@echo off
setlocal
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
echo Python was not found. Opening the standalone version instead.
echo The app will still work, and your data will be saved in this browser.
start "" "%~dp0index.html"
:end
endlocal
