@echo off
setlocal
chcp 65001 >nul

set "ROOT=%~dp0"
set "APP=%ROOT%roamday\roamday-weihai"

if not exist "%APP%\package.json" (
  echo [ERROR] 未找到应用工程目录：%APP%
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] 未检测到 Node.js，请先安装 Node.js ^>= 22.23.4
  exit /b 1
)

cd /d "%APP%" || exit /b 1

if not exist "node_modules" (
  echo [1/2] 正在安装依赖（pnpm.cmd install）...
  call pnpm.cmd install
  if errorlevel 1 (
    echo [ERROR] 依赖安装失败，请检查 Node.js / pnpm 与网络环境
    exit /b 1
  )
) else (
  echo [1/2] 依赖已存在，跳过安装
)

echo [2/2] 正在执行初始化自检（pnpm.cmd setup）...
call pnpm.cmd setup
if errorlevel 1 (
  echo [ERROR] 初始化自检未通过，请根据上方提示修复
  exit /b 1
)

echo.
echo 初始化完成。可执行 start.bat 启动开发服务，或按 README 手动执行 pnpm.cmd dev。
exit /b 0
