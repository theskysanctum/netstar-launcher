# NetStar Shell's now-playing helper.
# Reads Windows' own media session — the one the volume flyout shows — and prints one JSON line each
# time what is playing changes: the title, the artist, the album, the app, the state, and the picture
# the player offers as a data URL, which is album art for music and the poster frame for a video.
# Prints {"idle":true} when nothing is playing. Runs until it is killed.

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

# WinRT answers with an asynchronous operation that PowerShell cannot wait on itself, so each one is
# turned into a .NET task and waited for there.
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait(8000)) { throw 'the media session did not answer' }
  $task.Result
}

function Emit($text) {
  [Console]::Out.WriteLine($text)
  [Console]::Out.Flush()
}

# The picture the player offers: album art, or the frame it shows for a film. Null when it has none,
# which is normal for a page playing sound in a browser.
function Picture($properties) {
  if (-not $properties.Thumbnail) { return $null }
  $stream = Await ($properties.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  if (-not $stream) { return $null }
  $type = [string]$stream.ContentType
  $source = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
  $memory = New-Object System.IO.MemoryStream
  $source.CopyTo($memory)
  $bytes = $memory.ToArray()
  $memory.Dispose()
  $source.Dispose()
  $stream.Dispose()
  if ($bytes.Length -eq 0) { return $null }
  if (-not $type) { $type = 'image/jpeg' }
  return [ordered]@{ type = $type; data = [Convert]::ToBase64String($bytes) }
}

$manager = $null
$last = ''
$art = $null
# The track the picture was last asked for, and how many looks it has had. A player often has no
# picture to give, so a track is asked about three times and then left alone.
$artFor = ''
$artTries = 0

while ($true) {
  $session = $null
  try {
    if (-not $manager) {
      $manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    }
    # A session that is playing wins over one that is only open, so a paused video does not hide the
    # song playing beside it.
    $sessions = @($manager.GetSessions())
    foreach ($candidate in $sessions) {
      $state = [string]$candidate.GetPlaybackInfo().PlaybackStatus
      if ($state -eq 'Playing') { $session = $candidate; break }
    }
    if (-not $session -and $sessions.Count -gt 0) { $session = $sessions[0] }
  } catch {
    # A helper that cannot read the session says why once, so a phone that shows nothing can be told
    # apart from a shell that never looked.
    [Console]::Error.WriteLine("media session: $($_.Exception.Message)")
    $manager = $null
    $session = $null
  }

  if ($session) {
    try {
      $properties = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $status = [string]$session.GetPlaybackInfo().PlaybackStatus
      $app = [string]$session.SourceAppUserModelId
      $title = [string]$properties.Title
      $artist = [string]$properties.Artist
      $album = [string]$properties.AlbumTitle
      $key = "$app|$title|$artist|$album|$status"
      # The picture is fetched when the track changes, and asked for again on the next look while the
      # player has not offered one yet — three looks, and a player with no picture is left alone.
      if ($key -ne $artFor) {
        $artFor = $key
        $artTries = 0
        $art = $null
      }
      if (-not $art -and $artTries -lt 3) {
        $artTries += 1
        try { $art = Picture $properties } catch { $art = $null }
      }
      if ($key -ne $last) {
        $last = $key
        $line = [ordered]@{
          idle = $false
          title = $title
          artist = $artist
          album = $album
          app = $app
          status = $status
          artType = $(if ($art) { $art.type } else { '' })
          art = $(if ($art) { $art.data } else { '' })
        }
        Emit ($line | ConvertTo-Json -Compress -Depth 4)
      }
    } catch {
      # A player that closed between the look and the read is not an error to report, but a read that
      # keeps failing should say why.
      [Console]::Error.WriteLine("media properties: $($_.Exception.Message)")
      $session = $null
    }
  } else {
    if ($last -ne 'idle') {
      $last = 'idle'
      $art = $null
      $artFor = ''
      Emit '{"idle":true}'
    }
  }

  Start-Sleep -Milliseconds 900
}
