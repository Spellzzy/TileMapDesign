# 把目标文件转成 UTF-8 with BOM（解决 PowerShell 5.1 在 GBK 系统读 UTF-8 .ps1 中文乱码）
param([string]$Path)
$bytes = [System.IO.File]::ReadAllBytes($Path)
# 如果已经有 BOM 就跳过
if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
  Write-Host "$Path : already has UTF-8 BOM, skip"
  exit 0
}
$text = [System.Text.Encoding]::UTF8.GetString($bytes)
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllText($Path, $text, $utf8Bom)
Write-Host "$Path : BOM added"
