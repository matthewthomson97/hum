# Films the cover on its way to the whole screen, on GitHub's Windows machine: see film-whole.mjs.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Name, [string]$Dist = "")
$ErrorActionPreference = "Stop"
New-Item pictures, photos -ItemType Directory -Force | Out-Null
$p = Start-Process $Installer -ArgumentList "/P", "/UPDATE" -PassThru
if (-not $p.WaitForExit(120000)) { $p.Kill(); throw "The installer didn't finish" }
$exe = Join-Path (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Hum").InstallLocation.Trim('"') "hum.exe"
if (-not (Test-Path photos/0.jpg)) { ffmpeg -y -loglevel error -f lavfi -i "mandelbrot=size=1600x1600:start_scale=1.5" -frames:v 1 -q:v 2 photos/0.jpg }
$env:FAKE_COVERS = "$PWD/photos"
$core = Start-Process node -ArgumentList "tools/fake-core.mjs" -PassThru -NoNewWindow
$data = Join-Path $env:LOCALAPPDATA "com.matt.hum"
New-Item $data -ItemType Directory -Force | Out-Null
'{"settings":{"host":"127.0.0.1:9330"}}' | Set-Content (Join-Path $data "state.json") -Encoding ascii
$policy = "HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
New-Item $policy -Force | Out-Null
Set-ItemProperty $policy -Name "hum.exe" -Value "--remote-debugging-port=9222"
$app = Start-Process $exe -PassThru
try {
  node tools/film-whole.mjs pictures $Name $Dist
  python tools/film-whole.py "pictures/$Name.mkv" $Name
} finally {
  Stop-Process $app, $core -Force -ErrorAction SilentlyContinue
  Start-Sleep 2
}
