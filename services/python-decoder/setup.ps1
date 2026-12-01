$ErrorActionPreference = 'Stop'
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Python = if ($env:PYTHON) { $env:PYTHON } else { 'python' }
& $Python -m venv (Join-Path $Dir '.venv')
& (Join-Path $Dir '.venv\Scripts\python.exe') -m pip install --upgrade pip
& (Join-Path $Dir '.venv\Scripts\python.exe') -m pip install -r (Join-Path $Dir 'requirements.txt')
Write-Output "Python decoder ready: $Dir"
