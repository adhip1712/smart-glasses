$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$python = (Get-Command py -ErrorAction SilentlyContinue)
if ($python) {
  & py -m pip install -r (Join-Path $root 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw 'Could not install Windows Companion dependencies.' }
  & py (Join-Path $root 'companion.py')
} else {
  $python = Get-Command python -ErrorAction Stop
  & $python.Source -m pip install -r (Join-Path $root 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw 'Could not install Windows Companion dependencies.' }
  & $python.Source (Join-Path $root 'companion.py')
}
