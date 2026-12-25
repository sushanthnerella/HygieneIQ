# Installs Python and the camera libraries into this folder the first time, and starts with Windows.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$py = '.venv\Scripts\python.exe'

function Find-Python {
  foreach ($c in @(@('py', '-3.12'), @('py', '-3.13'), @('py', '-3.11'), @('py', '-3.10'), @('python'))) {
    try {
      $rest = @($c | Select-Object -Skip 1)
      $exe = & $c[0] @rest -c 'import sys; print(sys.executable) if (3,10) <= sys.version_info[:2] <= (3,13) else sys.exit(1)' 2>$null
      if ($LASTEXITCODE -eq 0 -and $exe) { return $exe }
    } catch { }
  }
  $known = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
  if (Test-Path $known) { return $known }
  return $null
}

try {
  if (-not (Test-Path '.venv\ready')) {
    $base = Find-Python
    if (-not $base) {
      Write-Host 'Installing Python. This happens once.'
      winget install --exact --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
      $base = Find-Python
    }
    if (-not $base) { throw 'Python could not be installed. Install Python 3.12 from https://www.python.org/downloads/ and start again.' }
    Write-Host 'Preparing the camera link. This takes about 5 minutes the first time.'
    & $base -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Could not prepare the program folder. Move it to Documents and try again.' }
    & $py -m pip install --quiet --disable-pip-version-check -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'The download did not finish. Check the internet and start again.' }
    New-Item '.venv\ready' -ItemType File | Out-Null
  }
  $shortcut = Join-Path ([Environment]::GetFolderPath('Startup')) 'HygieneIQ camera link.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($shortcut)
  $link.TargetPath = Join-Path $PSScriptRoot 'START-WINDOWS.bat'
  $link.WorkingDirectory = $PSScriptRoot
  $link.WindowStyle = 7
  $link.Save()
} catch {
  Write-Host ''
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
