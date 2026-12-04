$ErrorActionPreference = "Stop"

$endpoint = "http://127.0.0.1:9222/json/version"
try {
    $null = Invoke-RestMethod -Uri $endpoint -TimeoutSec 2
    Write-Host "A Chromium browser is already available for automation at 127.0.0.1:9222."
    exit 0
} catch {
    # Start a dedicated browser profile below.
}

$candidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
    throw "Microsoft Edge or Google Chrome was not found. Install one or start an existing Chromium browser with remote debugging enabled."
}

$profile = Join-Path $env:LOCALAPPDATA "VisionaryNexus\ChromeAutomationProfile"
New-Item -ItemType Directory -Force -Path $profile | Out-Null
$arguments = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 --user-data-dir="' + $profile + '" --no-first-run --new-window https://www.google.com'
$browserProcess = Start-Process -FilePath $browser -ArgumentList $arguments -PassThru
Start-Sleep -Seconds 2
try {
    $null = Invoke-RestMethod -Uri $endpoint -TimeoutSec 3
} catch {
    throw "The browser process started (PID $($browserProcess.Id)) but CDP did not become available at 127.0.0.1:9222."
}
Write-Host "Started a dedicated browser profile for Visionary Nexus (PID $($browserProcess.Id))."
Write-Host "Sign in to sites in this browser profile once; its session is kept separately from your normal browser profile."
Write-Host "The companion attaches only to this local browser session at 127.0.0.1:9222."
