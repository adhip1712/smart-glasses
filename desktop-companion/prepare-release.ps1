$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
& .\build.ps1
if ($LASTEXITCODE -ne 0) { throw "Build failed." }
Write-Host "Release assets are in .\release. Upload the .exe and .exe.sha256 files to a GitHub release tagged companion-v3.8.0."
