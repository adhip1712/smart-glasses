$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Generating the transparent Minin app symbol..."
python ..\desktop\scripts\generate-icon.py
if ($LASTEXITCODE -ne 0) { throw "Minin icon generation failed." }

$Dist = Join-Path $PSScriptRoot "dist-embedded-next"
$Work = Join-Path $PSScriptRoot "build\pyinstaller-embedded-next"
$Spec = Join-Path $PSScriptRoot "build\embedded-spec-next"

Write-Host "Running automation tests..."
python -m unittest test_task_engine test_browser_engine test_agent_artifacts test_companion_routes test_browser_launcher test_chrome_profile_routes test_capability_runtime
if ($LASTEXITCODE -ne 0) { throw "Automation tests failed; runtime was not packaged." }

Write-Host "Compiling automation modules..."
python -m py_compile .\companion.py .\updater.py .\browser_engine.py .\browser_launcher.py .\task_engine.py .\agent_artifacts.py .\ui_automation.py .\spotify_automation.py .\verification.py .\capability_runtime.py .\test_capability_runtime.py .\test_companion_routes.py .\test_browser_launcher.py .\test_chrome_profile_routes.py
if ($LASTEXITCODE -ne 0) { throw "Python compilation failed." }

if (Test-Path $Dist) { Remove-Item $Dist -Recurse -Force }
New-Item -ItemType Directory -Path $Dist -Force | Out-Null
$PyArgs = @(
  "-m", "PyInstaller", "--noconfirm", "--onedir", "--console",
  "--name", "VisionaryNexusAutomation",
  "--distpath", $Dist, "--workpath", $Work, "--specpath", $Spec,
  "--collect-all", "playwright", "--collect-all", "pywinauto", "--collect-submodules", "pywinauto",
  "--collect-all", "pycaw", "--collect-all", "comtypes", "--collect-submodules", "comtypes", "--collect-submodules", "win32com",
  "--hidden-import", "psutil", "--hidden-import", "pythoncom",
  "--hidden-import", "pywintypes", "--hidden-import", "win32timezone", "--hidden-import", "win32com.client", "--hidden-import", "pywinauto.uia_defines", "--collect-all", "win32com",
  ".\companion.py"
)
python @PyArgs
if ($LASTEXITCODE -ne 0) { throw "Automation runtime packaging failed." }
$Exe = Join-Path $Dist "VisionaryNexusAutomation\VisionaryNexusAutomation.exe"
if (-not (Test-Path $Exe)) { throw "Embedded automation executable was not created." }
Write-Host "Validating frozen PyWinAuto and Playwright imports..."
$SelfTest = & $Exe --self-test 2>&1
if ($LASTEXITCODE -ne 0) { throw "Packaged automation self-test failed: $SelfTest" }
Write-Host ($SelfTest -join "`n")
Write-Host "Embedded runtime ready: $Exe"
Write-Host "It will be bundled into the Minin desktop installer; no separate Companion installer is produced."\n
