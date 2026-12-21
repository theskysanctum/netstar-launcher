package update

// helperScript is the PowerShell helper that waits for the launcher to exit,
// runs the setup silently and starts the new copy. If the setup fails, it
// starts the copy that was running before, so the PC is never left with no
// launcher. It is hidden by install-hidden.vbs (see electron/update.js for
// the Windows packaging notes).
const helperScript = `param([int]$LauncherPid, [string]$Setup, [string]$Launch, [string]$Folder, [string]$Previous, [string]$PreviousFolder)

# Every step goes into a small log beside the setup, so an update that does not finish can be read
# afterwards instead of guessed at.
$Log = Join-Path (Split-Path -Parent $Setup) 'update.log'
function Say([string]$Line) {
  try { Add-Content -LiteralPath $Log -Value ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss'), $Line) } catch {}
}

# Both copies are started the same way, so one function does it for either of them.
function StartCopy([string]$File, [string]$Work) {
  if (-not $File -or -not (Test-Path -LiteralPath $File)) {
    Say ("there is no copy to start at '{0}'" -f $File)
    return $false
  }
  Say ("starting '{0}'" -f $File)
  try {
    Start-Process -FilePath $File -WorkingDirectory $Work -ErrorAction Stop
  } catch {
    Say ("it did not start: {0}" -f $_.Exception.Message)
    return $false
  }
  return $true
}

# How many launcher processes are up.
function Running {
  return (Get-CimInstance Win32_Process -Filter "Name='netstar-launcher.exe'" -ErrorAction SilentlyContinue | Measure-Object).Count
}

# The launcher has to be gone before its files are replaced. This waits for the copy this was started
# from to end, and gives up after a minute rather than waiting on a process that never closes.
Say ("helper started, waiting for launcher {0}" -f $LauncherPid)
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
  if (-not (Get-Process -Id $LauncherPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 200
}
if (Get-Process -Id $LauncherPid -ErrorAction SilentlyContinue) {
  Say 'the launcher is still open after a minute, so the setup has to close it'
} else {
  Say 'the launcher is gone'
}

# /SILENT keeps the wizard off the screen. /CLOSEAPPLICATIONS lets the setup close a launcher that is
# still open, and /NORESTART keeps Windows itself out of it. The permission prompt is Windows asking
# for the install that this copy cannot make for the whole PC on its own, and answering it with No
# comes back here as an error, not as a setup that ran.
# /SUPPRESSMSGBOXES keeps a message the setup would put up from waiting for an answer nobody can see:
# a setup that cannot go on then ends with an error code instead of hanging, and the copy that was
# running starts again below.
Say 'running the setup'
$installed = $false
try {
  $result = Start-Process -FilePath $Setup -ArgumentList '/SILENT', '/SUPPRESSMSGBOXES', '/CLOSEAPPLICATIONS', '/NORESTART' -Verb RunAs -PassThru -Wait -ErrorAction Stop
  if ($null -ne $result) {
    Say ("the setup ended with code {0}" -f $result.ExitCode)
    $installed = ($result.ExitCode -eq 0)
  } else {
    Say 'the setup gave no answer'
  }
} catch {
  Say ("the setup did not start: {0}" -f $_.Exception.Message)
}

Start-Sleep -Milliseconds 500

# NetStar Launcher must never be left closed. The new copy is started when the install went through, and it
# has to stay up; otherwise the copy that was here starts again, so the update can be tried again
# from its About pane.
$started = $false
if ($installed) { $started = StartCopy $Launch $Folder }
if ($started) {
  Start-Sleep -Seconds 5
  $up = Running
  Say ("launcher processes after the start: {0}" -f $up)
  $started = $up -gt 0
}
if (-not $started) { [void](StartCopy $Previous $PreviousFolder) }
Say 'the helper is done'
`
