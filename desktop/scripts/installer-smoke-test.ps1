param(
  [Parameter(Mandatory = $true)]
  [string]$InstallerPath
)

$ErrorActionPreference = "Stop"
$installer = (Resolve-Path $InstallerPath).Path
$releaseDir = Split-Path $installer -Parent
$manifestPath = Join-Path $releaseDir "latest.yml"
$installDir = Join-Path $env:TEMP ("Minin-Installer-Smoke-" + [guid]::NewGuid().ToString("N"))
$appExe = Join-Path $installDir "Minin.exe"
$automationExe = Join-Path $installDir "resources\automation\VisionaryNexusAutomation.exe"
$appProcess = $null

function Invoke-Installer([string]$Path, [string]$Destination) {
  $arguments = @("/S", "/D=$Destination")
  $process = Start-Process -FilePath $Path -ArgumentList $arguments -PassThru
  try {
    Wait-Process -Id $process.Id -Timeout 240
  } catch {
    throw "Minin installer did not finish within 240 seconds (PID $($process.Id))."
  }
  $process.Refresh()
  if ($process.ExitCode -ne 0) {
    throw "Minin installer exited with code $($process.ExitCode)."
  }
}

try {
  if (!(Test-Path $manifestPath)) {
    throw "The generated latest.yml update manifest is missing."
  }

  $installerBytes = [System.IO.File]::ReadAllBytes($installer)
  $actualSha512 = [Convert]::ToBase64String(
    [System.Security.Cryptography.SHA512]::HashData($installerBytes)
  )
  $manifest = Get-Content $manifestPath -Raw
  if ($manifest -notmatch [regex]::Escape($actualSha512)) {
    throw "latest.yml SHA-512 does not match the generated installer."
  }
  $sizeMatches = [regex]::Matches($manifest, '(?m)^\s*size:\s*(\d+)\s*$')
  $manifestSizes = @($sizeMatches | ForEach-Object { [int64]$_.Groups[1].Value })
  if ($manifestSizes.Count -eq 0) {
    throw "latest.yml does not contain a parseable installer size."
  }
  if ($manifestSizes -notcontains [int64]$installerBytes.LongLength) {
    throw "latest.yml size mismatch. Manifest size(s): $($manifestSizes -join ', '); actual installer size: $($installerBytes.LongLength)."
  }

  Write-Host "Verified installer SHA-512 and manifest size."
  Invoke-Installer -Path $installer -Destination $installDir

  if (!(Test-Path $appExe)) {
    throw "Clean installation did not create Minin.exe."
  }
  if (!(Test-Path $automationExe)) {
    throw "Clean installation did not extract the bundled automation runtime."
  }
  if (!(Test-Path (Join-Path $installDir "resources\app.asar"))) {
    throw "Clean installation did not extract resources/app.asar."
  }
  Write-Host "Clean install and payload extraction passed."

  $appProcess = Start-Process -FilePath $appExe -PassThru
  Start-Sleep -Seconds 8
  $appProcess.Refresh()
  if ($appProcess.HasExited) {
    throw "Installed Minin exited during the launch smoke test (exit code $($appProcess.ExitCode))."
  }
  Write-Host "Installed Minin launched successfully."

  Invoke-Installer -Path $installer -Destination $installDir
  $appProcess.Refresh()
  if (!$appProcess.HasExited) {
    try { Wait-Process -Id $appProcess.Id -Timeout 10 } catch {}
    $appProcess.Refresh()
  }
  if (!$appProcess.HasExited) {
    throw "The installer did not close the running Minin process during upgrade."
  }

  if (!(Test-Path $appExe) -or !(Test-Path $automationExe)) {
    throw "In-place upgrade removed or failed to restore required Minin files."
  }
  Write-Host "In-place upgrade and automatic Minin shutdown passed."
  Write-Host "MININ_INSTALLER_SMOKE_TEST=PASS"
}
finally {
  if ($appProcess) {
    $appProcess.Refresh()
    if (!$appProcess.HasExited) {
      Stop-Process -Id $appProcess.Id -Force -ErrorAction SilentlyContinue
    }
  }
}
