# Installs an older release of Hum, has it update itself, and checks what's running afterwards.
# Runs on a build machine only.
param([Parameter(Mandatory)][ValidatePattern("^\d+\.\d+\.\d+$")][string]$From)
$ErrorActionPreference = "Stop"
$base = "https://github.com/$env:GITHUB_REPOSITORY/releases"
$want = (Invoke-RestMethod "$base/latest/download/latest.json").version
if ($want -eq $From) { throw "$From is the newest version already" }
$old = Join-Path $env:RUNNER_TEMP "old-setup.exe"
Invoke-WebRequest "$base/download/v$From/Hum_${From}_x64-setup.exe" -OutFile $old
Start-Process $old -ArgumentList "/S" -Wait
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Hum"
Write-Host "Installed $((Get-ItemProperty $key).DisplayVersion), newest is $want"
$exe = Join-Path (Get-ItemProperty $key).InstallLocation.Trim('"') "hum.exe"

$core = Start-Process node -ArgumentList "tools/fake-core.mjs" -PassThru -NoNewWindow
$data = Join-Path $env:LOCALAPPDATA "com.matt.hum"
New-Item $data -ItemType Directory -Force | Out-Null
'{"settings":{"host":"127.0.0.1:9330"}}' | Set-Content (Join-Path $data "state.json") -Encoding ascii
# Build machines run everything as administrator, where WebView2 only listens to policies.
$policy = "HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
New-Item $policy -Force | Out-Null
Set-ItemProperty $policy -Name "hum.exe" -Value "--remote-debugging-port=9222"
$app = Start-Process $exe -PassThru
try {
  node tools/press-update.mjs $want
  if ($LASTEXITCODE) { throw "The update button didn't work" }
  for ($i = 0; $i -lt 90; $i++) {
    Start-Sleep 1
    $now = (Get-ItemProperty $key -ErrorAction SilentlyContinue).DisplayVersion
    $new = Get-Process hum -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $app.Id }
    if ($now -eq $want -and $new) { break }
  }
  Write-Host "Installed: $now  Running again: $([bool]$new)"
  if ($now -ne $want) { throw "Still $now" }
  if (-not $new) { throw "Hum didn't open again" }
  # Give a window that opens and falls over the time to do so.
  Start-Sleep 8
  if (-not (Get-Process -Id $new[0].Id -ErrorAction SilentlyContinue)) { throw "Hum closed again" }
  Write-Host "ok    $From updated itself to $want and opened again"
} finally {
  Get-Process hum -ErrorAction SilentlyContinue | Stop-Process -Force
  Stop-Process $core -Force -ErrorAction SilentlyContinue
}
