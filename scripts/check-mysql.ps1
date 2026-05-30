# 检查本机 MySQL 是否可用
$host = $env:MYSQL_HOST
if (-not $host) { $host = "127.0.0.1" }
$port = $env:MYSQL_PORT
if (-not $port) { $port = "3306" }

Write-Host "正在检测 MySQL $host`:$port ..."
try {
  $tcp = Test-NetConnection -ComputerName $host -Port $port -WarningAction SilentlyContinue
  if (-not $tcp.TcpTestSucceeded) {
    Write-Host "失败：端口 $port 未监听，MySQL 未启动或未安装。" -ForegroundColor Red
    Write-Host ""
    Write-Host "可选方案：" -ForegroundColor Yellow
    Write-Host "  A) 安装 Docker Desktop 后，在本仓库根目录执行: docker compose up -d"
    Write-Host "  B) 安装 XAMPP，在控制面板启动 MySQL，并修改 .env 中 MYSQL_USER=root MYSQL_PASSWORD="
    Write-Host "  C) 安装 MySQL 8: https://dev.mysql.com/downloads/installer/"
    exit 1
  }
  Write-Host "端口已开放，可执行: npm run db:init  然后  npm run dev" -ForegroundColor Green
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
