@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Dang tao data\data.js tu cac file Excel trong thu muc excel\ ...
python tools\build_data.py
if errorlevel 1 (echo. & echo LOI: kiem tra lai Python va thu muc excel\ & pause & exit /b 1)
echo. & echo Xong! Mo index.html de hoc.
pause
