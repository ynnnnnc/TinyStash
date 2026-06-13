# 小仓 Android 本地打包 + 安装（大陆环境可用）
# 用法：在 PowerShell 中执行  .\scripts\install-android.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$androidDir = Join-Path $root "android"
$apkOut = Join-Path $root "tingstash-debug.apk"
$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"

# 不要用 D:\gradle —— 容易损坏 transforms 缓存；用系统默认即可
Remove-Item Env:GRADLE_USER_HOME -ErrorAction SilentlyContinue
$env:NODE_ENV = "development"

Write-Host ">> 停止 Gradle 守护进程..."
Push-Location $androidDir
try {
  & .\gradlew.bat --stop 2>&1 | Out-Null
  Write-Host ">> 编译 Debug APK（含内嵌 JS，首次约 2~5 分钟）..."
  & .\gradlew.bat :app:createBundleDebugJsAndAssets assembleDebug --no-daemon
  if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "编译失败。若提示 metadata.bin 损坏，请执行：" -ForegroundColor Yellow
    Write-Host "  Remove-Item -Recurse -Force `"`$env:USERPROFILE\.gradle\caches\8.14.3\transforms`"" -ForegroundColor Yellow
    Write-Host "然后重新运行本脚本。" -ForegroundColor Yellow
    exit 1
  }
} finally {
  Pop-Location
}

$built = Join-Path $androidDir "app\build\outputs\apk\debug\app-debug.apk"
Copy-Item $built $apkOut -Force
$sizeMb = [math]::Round((Get-Item $apkOut).Length / 1MB, 1)
Write-Host ">> 已生成 $apkOut （${sizeMb} MB）"

if (-not (Test-Path $adb)) {
  Write-Host "未找到 adb，请手动把 APK 传到手机安装。" -ForegroundColor Yellow
  exit 0
}

Write-Host ">> 安装到手机..."
& $adb install -r $apkOut
if ($LASTEXITCODE -eq 0) {
  Write-Host "安装成功。" -ForegroundColor Green
} else {
  Write-Host "adb 安装失败。请在手机「开发者选项」打开 USB 安装，或手动点击 APK 安装。" -ForegroundColor Yellow
}
