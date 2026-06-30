@echo off
chcp 65001 >nul
setlocal
title 地图设计器 - 打包发布

cd /d "%~dp0\.."

echo.
echo ============================================================
echo   地图设计器  -  打包发布
echo ============================================================
echo.

echo [1/4] 检查 Node...
where node >nul 2>&1
if errorlevel 1 (
  echo  [错误] 没找到 node，请先安装 Node.js ^>= 18
  pause
  exit /b 1
)

echo [2/4] 检查依赖 (node_modules)...
if not exist "node_modules" (
  echo  未发现 node_modules，开始 npm install ...
  call npm install
  if errorlevel 1 (
    echo  [错误] npm install 失败
    pause
    exit /b 1
  )
)

echo [3/4] 构建生产版本 (npm run build)...
call npm run build
if errorlevel 1 (
  echo  [错误] 构建失败
  pause
  exit /b 1
)

echo [4/4] 复制到 dist-publish\...
if exist "dist-publish" rmdir /s /q "dist-publish"
mkdir "dist-publish"
xcopy /e /i /y "dist" "dist-publish\dist" >nul
copy /y "tools\start.bat" "dist-publish\start.bat" >nul
copy /y "tools\serve.ps1" "dist-publish\serve.ps1" >nul
copy /y "tools\publish-README.txt" "dist-publish\README.txt" >nul
copy /y "USER_GUIDE.md" "dist-publish\使用手册.md" >nul

rem 确保 ps1 是 UTF-8 with BOM（PowerShell 5.1 在中文 Windows 默认按 GBK 读，没 BOM 会乱码）
powershell -NoProfile -ExecutionPolicy Bypass -File "tools\add-bom.ps1" -Path "dist-publish\serve.ps1"

echo.
echo ============================================================
echo   打包完成！
echo ============================================================
echo.
echo 产物在：%cd%\dist-publish\
echo.
echo 直接把整个 dist-publish 文件夹打包压缩，
echo 发给策划，他们解压后双击 start.bat 即可使用。
echo.
pause
endlocal
