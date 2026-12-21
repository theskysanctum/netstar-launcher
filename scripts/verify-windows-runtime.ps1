# Starts the Windows launcher in windowed mode, waits for the page to load,
# checks the log for bridge or page errors, stops it through the single-instance
# `--quit` handshake and checks that the pad feed file is gone. The launcher
# log, quit log and any WebView2 output stay in ci-output\windows-LABEL.
#
# Usage: scripts/verify-windows-runtime.ps1 [LABEL] [BINARY]
param(
  [string]$Label = 'windows',
  [string]$Binary = 'bin\netstar-launcher.exe'
)

$ErrorActionPreference = 'Stop'
$out = if ($env:NETSTAR_TEST_OUT) { $env:NETSTAR_TEST_OUT } else { Join-Path $PWD "ci-output\windows-$Label" }
New-Item -ItemType Directory -Force -Path $out | Out-Null
$binary = (Resolve-Path -LiteralPath $Binary).Path
$stdout = Join-Path $out 'app.stdout.log'
$stderr = Join-Path $out 'app.stderr.log'
$appLog = Join-Path $out 'app.log'
$quitLog = Join-Path $out 'quit.log'
foreach ($file in @($stdout, $stderr, $appLog, $quitLog)) {
  Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
}

# The launcher keeps its output file open while it runs, so read it with
# shared access instead of Get-Content.
function Read-Shared([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return '' }
  try {
    $stream = [IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
    try {
      $reader = New-Object IO.StreamReader($stream)
      return $reader.ReadToEnd()
    } finally {
      $stream.Dispose()
    }
  } catch {
    return ''
  }
}

function Save-Log {
  $text = (Read-Shared $stdout) + (Read-Shared $stderr)
  Set-Content -LiteralPath $appLog -Value $text -Encoding UTF8
  return $text
}

$started = Start-Process -FilePath $binary -ArgumentList '--windowed' -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
$appPid = $started.Id
Write-Host "launcher started as pid $appPid"

$shown = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  $text = Read-Shared $stdout
  $text += Read-Shared $stderr
  if ($text -match 'netstar page: page shown') {
    $shown = $true
    break
  }
  if (-not (Get-Process -Id $appPid -ErrorAction SilentlyContinue)) { break }
}
# Let the first background reads and bridge calls settle so a failure is seen.
Start-Sleep -Seconds 3
$text = Save-Log

$status = 0
if (-not (Get-Process -Id $appPid -ErrorAction SilentlyContinue)) {
  Write-Host 'FAIL: the launcher stopped before the check finished'
  $status = 1
}
if (-not $shown) {
  Write-Host 'FAIL: the launcher page did not load'
  $status = 1
}
if ($text -match 'netstar page: bridge call failed') {
  Write-Host 'FAIL: a page bridge call failed'
  $status = 1
}
if ($text -match 'netstar page: (error|rejection):') {
  Write-Host 'FAIL: the page reported an error'
  $status = 1
}

if (Get-Process -Id $appPid -ErrorAction SilentlyContinue) {
  & $binary --quit *> $quitLog
  for ($i = 0; $i -lt 60; $i++) {
    if (-not (Get-Process -Id $appPid -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 500
  }
  if (Get-Process -Id $appPid -ErrorAction SilentlyContinue) {
    Write-Host 'FAIL: --quit did not stop the launcher'
    Stop-Process -Id $appPid -Force -ErrorAction SilentlyContinue
    $status = 1
  }
}

$feed = Join-Path $env:APPDATA 'netstar-shell\pad-feed.json'
if (Test-Path -LiteralPath $feed) {
  Write-Host "FAIL: the pad feed file is still there after quitting: $feed"
  $status = 1
}

if ($status -eq 0) {
  Write-Host 'Windows runtime check passed.'
} else {
  Write-Host '--- launcher log ---'
  Write-Host $text
}
exit $status
