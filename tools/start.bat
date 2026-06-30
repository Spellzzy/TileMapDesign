@echo off
chcp 65001 >nul
title 地图设计器
cd /d "%~dp0"

echo.
echo  正在启动地图设计器...
echo  (如果浏览器没自动打开，请手动访问 http://localhost:5273)
echo.

if not exist "dist\index.html" (
  echo  [错误] 找不到 dist\index.html
  echo  请确保 start.bat 与 dist 文件夹在同一目录下
  echo.
  pause
  exit /b 1
)

if not exist "serve.ps1" (
  echo  [错误] 找不到 serve.ps1
  echo  请确保 start.bat 与 serve.ps1 在同一目录下
  echo.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
set EXITCODE=%ERRORLEVEL%

if not %EXITCODE%==0 (
  echo.
  echo  ============================================================
  echo  [错误] PowerShell 脚本退出，退出码 %EXITCODE%
  echo  ============================================================
  echo.
  echo  常见原因：
  echo    1. PowerShell 被禁用 - 在 PowerShell 中运行：
  echo       Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
  echo    2. 端口 5273 被占用 - 编辑此文件，改用 -Port 8080
  echo    3. .NET 4 未安装 - 装一个 Windows Update
  echo.
)

echo.
echo  服务已停止
pause
