# TingStash 本机视觉模型局域网监听器。
# 仅绑定当前具有默认网关的 WLAN IPv4，避免把未认证的 Ollama 服务暴露到
# VMware、Tailscale、Hyper-V 等虚拟网络接口或全部网卡。

$ErrorActionPreference = "Stop"
$pollSeconds = 15
$ollamaExe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"

function Get-CurrentWifiAddress {
  $config = Get-NetIPConfiguration |
    Where-Object {
      $_.NetAdapter.Status -eq "Up" -and
      $_.IPv4Address -and
      $_.IPv4DefaultGateway -and
      $_.InterfaceAlias -match "Wi-?Fi|WLAN|无线"
    } |
    Select-Object -First 1

  return $config.IPv4Address.IPAddress
}

function Test-OllamaEndpoint([string]$address) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    # 仅测试 TCP 可达性，避免本机代理或 VPN 影响局域网健康检查。
    $connect = $client.ConnectAsync($address, 11434)
    if (!$connect.Wait(3000)) {
      return $false
    }
    return $client.Connected
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Start-OllamaForAddress([string]$address) {
  # 网络切换时旧服务可能仍占用 11434；仅停止 Ollama 自身，不触碰其他软件。
  Get-Process -Name "ollama" -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 1

  $env:OLLAMA_HOST = "http://${address}:11434"
  Start-Process -FilePath $ollamaExe -ArgumentList "serve" -WindowStyle Hidden
  Write-Output "[$(Get-Date -Format s)] Ollama listening on ${address}:11434"
}

if (!(Test-Path -LiteralPath $ollamaExe)) {
  throw "Ollama executable was not found: $ollamaExe"
}

$boundAddress = $null
while ($true) {
  try {
    $currentAddress = Get-CurrentWifiAddress
    if (!$currentAddress) {
      Write-Output "[$(Get-Date -Format s)] No active WLAN address; waiting."
    } elseif ($currentAddress -ne $boundAddress -or !(Test-OllamaEndpoint $currentAddress)) {
      Start-OllamaForAddress $currentAddress
      $boundAddress = $currentAddress
    }
  } catch {
    Write-Output "[$(Get-Date -Format s)] $($_.Exception.Message)"
  }

  Start-Sleep -Seconds $pollSeconds
}
