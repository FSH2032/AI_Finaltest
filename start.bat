@echo off
setlocal
chcp 65001 >nul

call "%~dp0setup.bat"
if errorlevel 1 exit /b 1

set "APP=%~dp0roamday\roamday-weihai"
cd /d "%APP%" || exit /b 1

echo.
echo 正在启动开发服务：http://localhost:4321
echo 按 Ctrl+C 可停止服务。
echo.
call pnpm.cmd dev
