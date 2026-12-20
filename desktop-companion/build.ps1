$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$Version = "3.9.1"
$Dist = Join-Path $PSScriptRoot "dist"
$Work = Join-Path $PSScriptRoot "build\pyinstaller"
$Spec = Join-Path $PSScriptRoot "build"

Write-Host "Installing build and runtime dependencies..."
python -m pip install --upgrade -r .\requirements-build.txt
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }

Write-Host "Running companion tests..."
python -m unittest test_task_engine test_browser_engine test_agent_artifacts test_capability_runtime
if ($LASTEXITCODE -ne 0) { throw "Companion tests failed; installer was not built." }

Write-Host "Compiling Python modules..."
python -m py_compile .\companion.py .\updater.py .\browser_engine.py .\browser_launcher.py .\task_engine.py .\agent_artifacts.py .\ui_automation.py .\spotify_automation.py .\verification.py .\capability_runtime.py
if ($LASTEXITCODE -ne 0) { throw "Python compilation failed." }

if (Test-Path $Dist) { Remove-Item $Dist -Recurse -Force }
New-Item -ItemType Directory -Path $Dist -Force | Out-Null

Write-Host "Packaging the companion and Playwright runtime..."
$PyArgs = @(
  "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir", "--noconsole",
  "--name", "VisionaryNexusCompanion",
  "--distpath", $Dist, "--workpath", $Work, "--specpath", $Spec,
  "--collect-all", "playwright", "--collect-all", "pywinauto",
  "--collect-all", "pycaw", "--collect-all", "comtypes",
  "--hidden-import", "psutil", "--hidden-import", "pythoncom",
  "--hidden-import", "pywintypes", "--hidden-import", "win32timezone",
  ".\companion.py"
)
python @PyArgs
if ($LASTEXITCODE -ne 0) { throw "PyInstaller packaging failed." }

$CompilerCandidates = @(
  (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe"),
  (Join-Path ([Environment]::GetEnvironmentVariable("ProgramFiles(x86)")) "Inno Setup 6\ISCC.exe"),
  (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
)
$Compiler = $CompilerCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $Compiler) { $Compiler = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source }
if (-not $Compiler) { throw "Inno Setup 6 was not found. Install it, then rerun build.ps1." }

Write-Host "Building the Windows installer..."
& $Compiler "/DAppVersion=$Version" ".\installer.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup compilation failed." }

$Installer = Join-Path $PSScriptRoot "release\VisionaryNexusCompanion-Setup.exe"
if (-not (Test-Path $Installer)) { throw "Installer output was not created." }
$Hash = (Get-FileHash $Installer -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -Path ($Installer + ".sha256") -Value "$Hash  VisionaryNexusCompanion-Setup.exe" -Encoding ascii
Write-Host ""
Write-Host "Installer ready: $Installer"
Write-Host "SHA-256: $Hash"
Write-Host "To publish updates later, attach both installer and .sha256 files to a GitHub release tagged companion-v$Version."
