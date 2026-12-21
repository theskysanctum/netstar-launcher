# Signs the launcher and its installer with Authenticode when the signing
# secrets are set. Without secrets the step leaves the files unsigned and says
# so, so a fork or a secret-less branch still builds.
#
# Environment:
#   WINDOWS_CERTIFICATE_BASE64    base64 of the .pfx code-signing certificate
#   WINDOWS_CERTIFICATE_PASSWORD  password of the .pfx
#   WINDOWS_TIMESTAMP_URL         optional RFC 3161/authenticode timestamp URL
param(
  [Parameter(Mandatory = $true)][string[]]$Files
)

$ErrorActionPreference = 'Stop'

$base64 = $env:WINDOWS_CERTIFICATE_BASE64
$password = $env:WINDOWS_CERTIFICATE_PASSWORD
$timestamp = if ([string]::IsNullOrWhiteSpace($env:WINDOWS_TIMESTAMP_URL)) {
  'http://timestamp.digicert.com'
} else {
  $env:WINDOWS_TIMESTAMP_URL
}

if ([string]::IsNullOrWhiteSpace($base64)) {
  Write-Host 'Windows signing secrets are not set; leaving the build unsigned.'
  exit 0
}
if ([string]::IsNullOrWhiteSpace($password)) {
  throw 'WINDOWS_CERTIFICATE_PASSWORD is required when WINDOWS_CERTIFICATE_BASE64 is set.'
}

$signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
if (-not $signtool) {
  $kitsRoot = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $found = Get-ChildItem -LiteralPath $kitsRoot -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\' } |
    Sort-Object FullName -Descending |
    Select-Object -First 1
  if ($found) { $signtool = $found.FullName }
}
if (-not $signtool) {
  throw 'signtool.exe was not found. Install the Windows SDK signing tools.'
}

$tempRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
$cert = Join-Path $tempRoot ('netstar-sign-' + [guid]::NewGuid().ToString() + '.pfx')
try {
  [IO.File]::WriteAllBytes($cert, [Convert]::FromBase64String($base64))
  foreach ($file in $Files) {
    if (-not (Test-Path -LiteralPath $file)) {
      throw "File to sign was not found: $file"
    }
    & $signtool sign /fd SHA256 /td SHA256 /tr $timestamp /f $cert /p $password $file
    if ($LASTEXITCODE -ne 0) {
      throw "signtool failed for $file (exit $LASTEXITCODE)."
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid') {
      throw "Signature check failed for ${file}: $($signature.Status) $($signature.StatusMessage)"
    }
    Write-Host "Signed $file ($($signature.SignerCertificate.Subject))"
  }
} finally {
  Remove-Item -LiteralPath $cert -Force -ErrorAction SilentlyContinue
}
