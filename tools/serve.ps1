# 地图设计器 - 零依赖静态服务器
# 使用 .NET HttpListener，无需安装任何东西（Windows 自带）
#
# 默认端口 5273，可通过参数覆盖：powershell -File serve.ps1 -Port 8080

param(
  [int]$Port = 5273,
  [string]$Root = "$PSScriptRoot\dist",
  [switch]$NoOpen
)

# 让所有终止性错误进入 catch；同时让控制台用 UTF-8 避免中文乱码
$ErrorActionPreference = 'Stop'
try {
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
} catch { }

function Wait-Exit($code) {
  Write-Host ""
  Write-Host "按回车键退出..." -ForegroundColor DarkGray
  try { [void](Read-Host) } catch { Start-Sleep -Seconds 5 }
  exit $code
}

try {
  if (-not (Test-Path $Root)) {
    Write-Host "[ERROR] 找不到 dist 目录：$Root" -ForegroundColor Red
    Write-Host "请确认 dist\ 目录与本脚本在同一文件夹下" -ForegroundColor Yellow
    Wait-Exit 1
  }

  # MIME 类型
  $mimeTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.htm'  = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.mjs'  = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.gif'  = 'image/gif'
    '.webp' = 'image/webp'
    '.ico'  = 'image/x-icon'
    '.woff' = 'font/woff'
    '.woff2' = 'font/woff2'
    '.ttf'  = 'font/ttf'
    '.map'  = 'application/json; charset=utf-8'
    '.txt'  = 'text/plain; charset=utf-8'
  }

  function Get-MimeType($path) {
    $ext = [System.IO.Path]::GetExtension($path).ToLower()
    if ($mimeTypes.ContainsKey($ext)) { return $mimeTypes[$ext] }
    return 'application/octet-stream'
  }

  # 创建 HttpListener
  $listener = $null
  try {
    $listener = New-Object System.Net.HttpListener
    $prefix = "http://localhost:$Port/"
    $listener.Prefixes.Add($prefix)
    $listener.Start()
  } catch {
    Write-Host ""
    Write-Host "[ERROR] 无法监听端口 $Port" -ForegroundColor Red
    Write-Host "原因：$($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "可能原因：" -ForegroundColor Yellow
    Write-Host "  1. 端口被占用 - 编辑 start.bat，把 serve.ps1 加参数 -Port 8080" -ForegroundColor Yellow
    Write-Host "  2. 权限不足 - 试着以管理员身份运行 start.bat" -ForegroundColor Yellow
    Wait-Exit 2
  }

  Write-Host ""
  Write-Host "  ============================================================" -ForegroundColor Cyan
  Write-Host "      地图设计器  -  本地服务已启动" -ForegroundColor Cyan
  Write-Host "  ============================================================" -ForegroundColor Cyan
  Write-Host ""
  Write-Host "  访问地址：" -NoNewline
  Write-Host "$prefix" -ForegroundColor Green
  Write-Host "  根目录：  $Root" -ForegroundColor DarkGray
  Write-Host ""
  Write-Host "  >>> 关闭本窗口即可停止服务 <<<" -ForegroundColor Yellow
  Write-Host ""

  # 自动打开浏览器（用 cmd /c start 比 Start-Process 兼容性好）
  if (-not $NoOpen) {
    try {
      Start-Process $prefix -ErrorAction SilentlyContinue | Out-Null
    } catch {
      try { & cmd /c start "" $prefix } catch { }
    }
  }

  # 主循环
  try {
    while ($listener.IsListening) {
      $context = $listener.GetContext()
      $request = $context.Request
      $response = $context.Response

      try {
        # URL 解码 + 去掉查询串
        $urlPath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
        if ($urlPath -eq '/' -or $urlPath -eq '') { $urlPath = '/index.html' }

        # 防目录穿越
        $safePath = $urlPath -replace '\.\./', '' -replace '\.\.', ''
        $filePath = Join-Path $Root ($safePath.TrimStart('/'))

        if ((Test-Path $filePath) -and -not (Get-Item $filePath).PSIsContainer) {
          $bytes = [System.IO.File]::ReadAllBytes($filePath)
          $response.ContentType = Get-MimeType $filePath
          $response.ContentLength64 = $bytes.Length
          $response.StatusCode = 200
          $response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
          # SPA 兜底：未知路径返回 index.html
          $fallback = Join-Path $Root 'index.html'
          if (Test-Path $fallback) {
            $bytes = [System.IO.File]::ReadAllBytes($fallback)
            $response.ContentType = 'text/html; charset=utf-8'
            $response.ContentLength64 = $bytes.Length
            $response.StatusCode = 200
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
          } else {
            $response.StatusCode = 404
            $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $urlPath")
            $response.OutputStream.Write($msg, 0, $msg.Length)
          }
        }
      } catch {
        try {
          $response.StatusCode = 500
          $msg = [System.Text.Encoding]::UTF8.GetBytes("500 Internal Error: $($_.Exception.Message)")
          $response.OutputStream.Write($msg, 0, $msg.Length)
        } catch { }
        Write-Host "[REQ ERR] $($_.Exception.Message)" -ForegroundColor Red
      } finally {
        try { $response.OutputStream.Close() } catch { }
      }
    }
  } finally {
    if ($listener) {
      try { $listener.Stop() } catch { }
      try { $listener.Close() } catch { }
    }
  }
}
catch {
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor Red
  Write-Host " [FATAL] 服务异常终止" -ForegroundColor Red
  Write-Host "============================================================" -ForegroundColor Red
  Write-Host ""
  Write-Host "异常信息：" -ForegroundColor Yellow
  Write-Host "$($_.Exception.Message)" -ForegroundColor White
  Write-Host ""
  if ($_.InvocationInfo) {
    Write-Host "位置：" -ForegroundColor Yellow
    Write-Host "$($_.InvocationInfo.PositionMessage)" -ForegroundColor DarkGray
    Write-Host ""
  }
  Write-Host "完整堆栈：" -ForegroundColor Yellow
  Write-Host "$($_.ScriptStackTrace)" -ForegroundColor DarkGray
  Wait-Exit 99
}
