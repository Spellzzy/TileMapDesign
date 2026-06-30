# 地图设计器

## 怎么用

1. **双击 `start.bat`** 启动
2. 浏览器会自动打开 http://localhost:5273
3. 用完直接关掉黑色命令行窗口即可停止

## 文件说明

- `start.bat`     双击启动
- `serve.ps1`     本地静态服务器（PowerShell 脚本，不要删）
- `dist\`         前端构建产物（不要删）
- `使用手册.md`    功能说明

## 常见问题

**Q: 双击 start.bat 闪退？**
A: 右键 → "以管理员身份运行"。如果还不行，在 PowerShell 里运行一次：
   `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
   然后再试。

**Q: 端口 5273 被占用？**
A: 右键 `start.bat` → 编辑，把最后一行改成：
   `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8080`
   把 8080 换成任何空闲端口即可。

**Q: 数据存哪里？换电脑还在吗？**
A: 数据存在当前浏览器的 localStorage 里，换浏览器 / 换电脑 / 清缓存都会丢。重要工程请定期点顶栏"导出 JSON"备份。
