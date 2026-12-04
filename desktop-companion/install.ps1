$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Installing Visionary Nexus Companion dependencies..."
python -m pip install -r .\requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Python dependency installation failed." }

Write-Host "Checking companion modules..."
python -m py_compile .\companion.py .\ui_automation.py .\task_engine.py .\spotify_automation.py .\browser_engine.py .\browser_launcher.py .\verification.py
if ($LASTEXITCODE -ne 0) { throw "Python compilation check failed." }

# First installation defaults to automatic startup. Preserve an existing ON/OFF choice.
$settingsPath = Join-Path $env:LOCALAPPDATA "VisionaryNexus\settings.json"
$startupEnabled = $true
if (Test-Path $settingsPath) {
    try {
        $saved = Get-Content $settingsPath -Raw | ConvertFrom-Json
        if ($null -ne $saved.launch_at_startup) { $startupEnabled = [bool]$saved.launch_at_startup }
    } catch { }
}
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$python = (Get-Command python -ErrorAction Stop).Source
$pythonw = Join-Path (Split-Path $python) "pythonw.exe"
if (-not (Test-Path $pythonw)) { $pythonw = $python }
if ($startupEnabled) {
    Set-ItemProperty -Path $runKey -Name "VisionaryNexusCompanion" -Value ('"' + $pythonw + '" "' + (Join-Path $PSScriptRoot "companion.py") + '"')
} else {
    Remove-ItemProperty -Path $runKey -Name "VisionaryNexusCompanion" -ErrorAction SilentlyContinue
}
# Remove the older Startup-folder shortcut so it cannot launch a duplicate process.
$legacyStartup = Join-Path ([Environment]::GetFolderPath("Startup")) "Visionary Nexus Companion.lnk"
Remove-Item $legacyStartup -Force -ErrorAction SilentlyContinue

# Keep a separate Start Menu shortcut so users can always launch manually when startup is OFF.
$programs = [Environment]::GetFolderPath("Programs")
$appFolder = Join-Path $programs "Visionary Nexus"
New-Item -ItemType Directory -Path $appFolder -Force | Out-Null
$manualShortcutPath = Join-Path $appFolder "Windows Companion.lnk"
$ws = New-Object -ComObject WScript.Shell
$manualShortcut = $ws.CreateShortcut($manualShortcutPath)
$manualShortcut.TargetPath = $pythonw
$manualShortcut.Arguments = '"' + (Join-Path $PSScriptRoot "companion.py") + '"'
$manualShortcut.WorkingDirectory = $PSScriptRoot
$manualShortcut.Description = "Manually launch Visionary Nexus Windows Companion"
$manualShortcut.Save()

Write-Host "Installation complete. Startup preference: $startupEnabled"
Write-Host "Google Chrome is launched automatically for browser control; Microsoft Edge is the fallback."
Write-Host "No separate browser-launch command or terminal is required."
