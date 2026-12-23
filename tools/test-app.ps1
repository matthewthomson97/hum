# Installs the last published Hum (if there is one), updates it with the installer just built the
# way the app does, then runs it against the pretend Roon Server and looks inside its window.
# Runs on the build machine only.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = "Stop"
New-Item $Out -ItemType Directory -Force | Out-Null

$old = Join-Path $env:RUNNER_TEMP "old-setup.exe"
$had = $false
try {
  $latest = Invoke-RestMethod "https://github.com/$env:GITHUB_REPOSITORY/releases/latest/download/latest.json"
  Invoke-WebRequest $latest.platforms."windows-x86_64".url -OutFile $old
  $had = $true
} catch { Write-Host "No published version to update from." }
if ($had) {
  Start-Process $old -ArgumentList "/S" -Wait
  Write-Host "Installed $($latest.version)"
}

# The same switches the app's own updater uses, without opening Hum afterwards.
$p = Start-Process $Installer -ArgumentList "/P", "/UPDATE" -PassThru
if (-not $p.WaitForExit(120000)) { $p.Kill(); throw "The installer didn't finish" }
$dir = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Hum").InstallLocation.Trim('"')
$exe = Join-Path $dir "hum.exe"
if (-not (Test-Path $exe)) { throw "hum.exe isn't in $dir" }
Write-Host "ok    installed in $dir"

$core = Start-Process node -ArgumentList "tools/fake-core.mjs" -PassThru -NoNewWindow
$data = Join-Path $env:LOCALAPPDATA "com.matt.hum"
New-Item $data -ItemType Directory -Force | Out-Null
'{"settings":{"host":"127.0.0.1:9330","quality":true}}' | Set-Content (Join-Path $data "state.json") -Encoding ascii
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"
# Build machines run everything as administrator, where WebView2 only listens to policies.
$policy = "HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
New-Item $policy -Force | Out-Null
Set-ItemProperty $policy -Name "hum.exe" -Value "--remote-debugging-port=9222"
$app = Start-Process $exe -PassThru -RedirectStandardError "$Out\hum-errors.txt"
try {
  node tools/look-inside.mjs $Out
  if ($LASTEXITCODE) { throw "The window isn't right" }
  if ($app.HasExited) { throw "Hum stopped by itself" }
} catch {
  # What it looked like from outside, for whoever has to work out why.
  $app.Refresh()
  Write-Host "Running: $(-not $app.HasExited)  Exit code: $($app.ExitCode)  Window: '$($app.MainWindowTitle)' $($app.MainWindowHandle)  Responding: $($app.Responding)"
  Get-Content "$Out\hum-errors.txt" -ErrorAction SilentlyContinue | Write-Host
  Get-ChildItem $data | ForEach-Object { Write-Host "$($_.FullName) $($_.Length)" }
  Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -notlike "*--type=*" } | ForEach-Object { Write-Host $_.CommandLine }
  Get-WinEvent -FilterHashtable @{ LogName = "Application"; Level = 2; StartTime = (Get-Date).AddMinutes(-5) } -ErrorAction SilentlyContinue | Select-Object -First 3 | ForEach-Object { Write-Host $_.Message }
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $pic = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  try { [System.Drawing.Graphics]::FromImage($pic).CopyFromScreen(0, 0, 0, 0, $pic.Size); $pic.Save("$Out\desktop.png") } catch { Write-Host "No desktop picture: $_" }
  throw
} finally {
  Stop-Process $app -Force -ErrorAction SilentlyContinue
  Stop-Process $core -Force -ErrorAction SilentlyContinue
}
