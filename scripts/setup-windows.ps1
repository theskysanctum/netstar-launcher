# Installs everything NetStar Launcher needs on Windows, builds the APK, starts a normal Android
# emulator window and opens the launcher in it. No administrator rights are needed unless the
# emulator hardware acceleration driver (AEHD) must be installed.
#
# Run from anywhere in the repository:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ToolsRoot = Join-Path $env:LOCALAPPDATA 'NetStarLauncher'
$JdkDir = Join-Path $ToolsRoot 'jdk17'
$SdkDir = Join-Path $ToolsRoot 'android-sdk'
$Downloads = Join-Path $ToolsRoot 'downloads'
$AvdName = 'netstar_test'
$SystemImage = 'system-images;android-34;default;x86_64'
$BuildTools = '34.0.0'

function Write-Step([string]$Message) {
    Write-Host ''
    Write-Host "== $Message" -ForegroundColor Cyan
}

function Invoke-Native([string]$FilePath, [string[]]$Arguments) {
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$(Split-Path -Leaf $FilePath) failed with exit code $LASTEXITCODE"
    }
}

New-Item -ItemType Directory -Force -Path $ToolsRoot, $Downloads | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Test-Zip([string]$Path) {
    if (-not (Test-Path $Path)) { return $false }
    if ((Get-Item $Path).Length -lt 1000000) { return $false }
    try {
        $archive = [System.IO.Compression.ZipFile]::OpenRead($Path)
        $count = $archive.Entries.Count
        $archive.Dispose()
        return ($count -gt 0)
    } catch {
        return $false
    }
}

function Get-ZipFile([string]$Url, [string]$Dest, [string]$Label) {
    if (Test-Zip $Dest) { return }
    if (Test-Path $Dest) {
        Write-Host "The saved $Label file is not a valid zip. Removing it and downloading again."
        Remove-Item -Force $Dest
    }
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    $part = "$Dest.part"
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        if (Test-Path $part) { Remove-Item -Force $part }
        Write-Host "Downloading $Label (attempt $attempt of 3)"
        try {
            if (Test-Path $curl) {
                & $curl -f -L --retry 2 --retry-delay 2 --connect-timeout 30 --speed-limit 10000 --speed-time 30 -o $part $Url
                if ($LASTEXITCODE -ne 0) { throw "curl failed with exit code $LASTEXITCODE" }
            } else {
                Invoke-WebRequest -Uri $Url -OutFile $part -UseBasicParsing
            }
            if (Test-Zip $part) {
                Move-Item -Force -Path $part -Destination $Dest
                return
            }
            Write-Host "The downloaded $Label file is not a valid zip."
        } catch {
            Write-Host "Download failed: $($_.Exception.Message)"
        }
    }
    throw "Could not download $Label. Check the internet connection and run the script again."
}

Write-Step 'Java 17'
$javac = Join-Path $JdkDir 'bin\javac.exe'
if (-not (Test-Path $javac)) {
    $jdkZip = Join-Path $Downloads 'jdk17.zip'
    Get-ZipFile 'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jdk/hotspot/normal/eclipse' $jdkZip 'Eclipse Temurin JDK 17 (about 190 MB)'
    $temp = Join-Path $Downloads 'jdk-unpack'
    if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
    [System.IO.Compression.ZipFile]::ExtractToDirectory($jdkZip, $temp)
    $inner = Get-ChildItem -Path $temp -Directory | Select-Object -First 1
    if (-not $inner) { throw 'The JDK download has an unexpected layout.' }
    if (Test-Path $JdkDir) { Remove-Item -Recurse -Force $JdkDir }
    Move-Item -Path $inner.FullName -Destination $JdkDir
    Remove-Item -Recurse -Force $temp
    if (-not (Test-Path $javac)) { throw 'JDK 17 was unpacked but javac.exe is missing.' }
}
$env:JAVA_HOME = $JdkDir
$env:PATH = "$JdkDir\bin;$env:PATH"

Write-Step 'Android SDK tools'
$sdkManager = Join-Path $SdkDir 'cmdline-tools\latest\bin\sdkmanager.bat'
if (-not (Test-Path $sdkManager)) {
    $cmdZip = Join-Path $Downloads 'commandlinetools-win.zip'
    Get-ZipFile 'https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip' $cmdZip 'Android command-line tools (about 140 MB)'
    $temp = Join-Path $Downloads 'cmdline-unpack'
    if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
    [System.IO.Compression.ZipFile]::ExtractToDirectory($cmdZip, $temp)
    $latest = Join-Path $SdkDir 'cmdline-tools\latest'
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $latest) | Out-Null
    if (Test-Path $latest) { Remove-Item -Recurse -Force $latest }
    Move-Item -Path (Join-Path $temp 'cmdline-tools') -Destination $latest
    Remove-Item -Recurse -Force $temp
}
$env:ANDROID_HOME = $SdkDir
$env:ANDROID_SDK_ROOT = $SdkDir
$adb = Join-Path $SdkDir 'platform-tools\adb.exe'
$emulator = Join-Path $SdkDir 'emulator\emulator.exe'
$androidJar = Join-Path $SdkDir 'platforms\android-34\android.jar'
$buildToolsDir = Join-Path $SdkDir "build-tools\$BuildTools"
$imageDir = Join-Path $SdkDir 'system-images\android-34\default\x86_64'

function Install-SdkPackage([string]$Package, [string]$CheckPath, [string]$SizeHint) {
    if (Test-Path $CheckPath) { return }
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        if ($attempt -eq 1) {
            Write-Host "Installing $Package ($SizeHint)..."
        } else {
            Write-Host "Installing $Package again (attempt 2 of 2)..."
        }
        & $sdkManager "--sdk_root=$SdkDir" $Package
        if ($LASTEXITCODE -eq 0 -and (Test-Path $CheckPath)) { return }
        Write-Host "$Package did not finish. It will be tried again." -ForegroundColor Yellow
    }
    throw "Could not install the SDK package $Package."
}

if (-not (Test-Path $androidJar) -or -not (Test-Path (Join-Path $buildToolsDir 'aapt2.exe')) -or -not (Test-Path $adb) -or -not (Test-Path $emulator) -or -not (Test-Path $imageDir)) {
    Write-Step 'Installing Android SDK packages'
    $answers = (1..40 | ForEach-Object { 'y' }) -join "`n"
    $answers | & $sdkManager "--sdk_root=$SdkDir" --licenses | Out-Null
    Install-SdkPackage 'platform-tools' $adb 'about 10 MB'
    Install-SdkPackage 'platforms;android-34' $androidJar 'about 60 MB'
    Install-SdkPackage "build-tools;$BuildTools" (Join-Path $buildToolsDir 'aapt2.exe') 'about 55 MB'
    Install-SdkPackage 'emulator' $emulator 'about 400 MB'
    Install-SdkPackage $SystemImage $imageDir 'about 1.2 GB'
}

Write-Step 'Building NetStar Launcher'
$out = Join-Path $RepoRoot 'android\build'
$gen = Join-Path $out 'gen'
$classes = Join-Path $out 'classes'
$dex = Join-Path $out 'dex'
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force -Path $gen, $classes, $dex | Out-Null

$aapt2 = Join-Path $buildToolsDir 'aapt2.exe'
$resZip = Join-Path $out 'res.zip'
Invoke-Native $aapt2 @('compile', '--dir', (Join-Path $RepoRoot 'android\res'), '-o', $resZip)
$baseApk = Join-Path $out 'base.apk'
Invoke-Native $aapt2 @('link', '-o', $baseApk, '-I', $androidJar, '--manifest', (Join-Path $RepoRoot 'android\AndroidManifest.xml'), '--java', $gen, '-A', (Join-Path $RepoRoot 'android\assets'), '--min-sdk-version', '26', '--target-sdk-version', '34', $resZip)

$javaFiles = @()
$javaFiles += Get-ChildItem -Path (Join-Path $RepoRoot 'android\src') -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
$javaFiles += Get-ChildItem -Path $gen -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
$compileArgs = @('-nowarn', '-Xlint:-options', '-source', '11', '-target', '11', '-classpath', $androidJar, '-d', $classes) + $javaFiles
Invoke-Native $javac $compileArgs

$java = Join-Path $JdkDir 'bin\java.exe'
$classFiles = @(Get-ChildItem -Path $classes -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
$d8Args = @('-cp', (Join-Path $buildToolsDir 'lib\d8.jar'), 'com.android.tools.r8.D8', '--lib', $androidJar, '--min-api', '26', '--output', $dex) + $classFiles
Invoke-Native $java $d8Args

$unsigned = Join-Path $out 'unsigned.apk'
Copy-Item $baseApk $unsigned
Push-Location $dex
try {
    Invoke-Native (Join-Path $JdkDir 'bin\jar.exe') @('uf', '..\unsigned.apk', '.')
} finally {
    Pop-Location
}
$aligned = Join-Path $out 'aligned.apk'
Invoke-Native (Join-Path $buildToolsDir 'zipalign.exe') @('-f', '-p', '4', $unsigned, $aligned)

$keystore = $env:NETSTAR_LAUNCHER_KEYSTORE
$storePass = $env:NETSTAR_LAUNCHER_KEYSTORE_PASSWORD
$keyAlias = $env:NETSTAR_LAUNCHER_KEY_ALIAS
$keyPass = $env:NETSTAR_LAUNCHER_KEY_PASSWORD
if ([string]::IsNullOrWhiteSpace($keystore) -or [string]::IsNullOrWhiteSpace($storePass) -or [string]::IsNullOrWhiteSpace($keyAlias) -or [string]::IsNullOrWhiteSpace($keyPass)) {
    throw 'Missing release signing values: NETSTAR_LAUNCHER_KEYSTORE, NETSTAR_LAUNCHER_KEYSTORE_PASSWORD, NETSTAR_LAUNCHER_KEY_ALIAS, NETSTAR_LAUNCHER_KEY_PASSWORD'
}
if (-not (Test-Path $keystore)) {
    throw "Release keystore not found: $keystore"
}
$apk = Join-Path $RepoRoot 'android\NetStarLauncher.apk'
$apksignerJar = Join-Path $buildToolsDir 'lib\apksigner.jar'
Invoke-Native $java @('-jar', $apksignerJar, 'sign', '--ks', $keystore, '--ks-pass', "pass:$storePass", '--key-pass', "pass:$keyPass", '--ks-key-alias', $keyAlias, '--out', $apk, $aligned)
Invoke-Native $java @('-jar', $apksignerJar, 'verify', $apk)
Write-Host "APK: $apk"

Write-Step 'Checking emulator acceleration'
& $emulator -accel-check | Out-Host
$accelOk = ($LASTEXITCODE -eq 0)
if (-not $accelOk) {
    Write-Host 'No usable hypervisor found. Installing Google AEHD...'
    try {
        Invoke-Native $sdkManager @("--sdk_root=$SdkDir", 'extras;google;Android_Emulator_Hypervisor_Driver')
    } catch {
        Write-Host 'Could not download the AEHD driver package.' -ForegroundColor Yellow
    }
    $aehd = Join-Path $SdkDir 'extras\google\Android_Emulator_Hypervisor_Driver\silent_install.bat'
    if (Test-Path $aehd) {
        $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        if ($isAdmin) {
            Push-Location (Split-Path -Parent $aehd)
            try {
                Invoke-Native 'cmd.exe' @('/c', $aehd)
            } finally {
                Pop-Location
            }
        } else {
            Write-Host 'Windows will ask for administrator permission to install the emulator driver.'
            Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "`"$aehd`"" -WorkingDirectory (Split-Path -Parent $aehd) -Verb RunAs -Wait | Out-Null
        }
    }
    & $emulator -accel-check | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host 'The Android emulator still has no hardware acceleration.' -ForegroundColor Yellow
        Write-Host 'Turn on Windows Hypervisor Platform in Windows Features, restart the PC, then run this script again.'
        Write-Host 'If Intel VT-x or AMD-V is off in the BIOS, turn it on first.'
        exit 1
    }
}

Write-Step 'Preparing the Android virtual device'
$avdManager = Join-Path $SdkDir 'cmdline-tools\latest\bin\avdmanager.bat'
$avdList = (& $avdManager list avd 2>&1 | Out-String)
if ($avdList -notmatch ("Name:\s*" + [Regex]::Escape($AvdName))) {
    'no' | & $avdManager create avd -n $AvdName -k $SystemImage -d pixel_5 --force | Out-Null
    if ($LASTEXITCODE -ne 0) {
        'no' | & $avdManager create avd -n $AvdName -k $SystemImage --force | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw 'Could not create the Android virtual device.'
        }
    }
}

Write-Step 'Starting the Android emulator'
& $adb start-server | Out-Null
$devices = (& $adb devices 2>&1 | Out-String)
if ($devices -notmatch 'emulator-\d+\s+device') {
    Start-Process -FilePath $emulator -ArgumentList @('-avd', $AvdName, '-no-boot-anim', '-no-snapshot', '-gpu', 'auto', '-memory', '2048', '-cores', '2')
}

$booted = $false
for ($i = 0; $i -lt 180; $i++) {
    $state = (& $adb -e shell getprop sys.boot_completed 2>$null | Out-String).Trim()
    if ($state -eq '1') {
        $booted = $true
        break
    }
    Start-Sleep -Seconds 2
}
if (-not $booted) {
    throw 'The emulator did not finish booting in 6 minutes.'
}
Start-Sleep -Seconds 2

Write-Step 'Installing NetStar Launcher'
Invoke-Native $adb @('-e', 'install', '-r', $apk)
& $adb -e shell wm dismiss-keyguard | Out-Null
# Make NetStar Launcher the emulator's home app, so Home opens it instead of the stock launcher.
& $adb -e shell cmd role add-role-holder android.app.role.HOME com.netstar.launcher | Out-Null
if ($LASTEXITCODE -ne 0) {
    & $adb -e shell cmd package set-home-activity com.netstar.launcher/.MainActivity | Out-Null
}
Invoke-Native $adb @('-e', 'shell', 'am', 'start', '-n', 'com.netstar.launcher/.MainActivity')
Start-Sleep -Seconds 2
& $adb -e shell input keyevent KEYCODE_HOME | Out-Null

Write-Host ''
Write-Host 'NetStar Launcher is open in the emulator window.' -ForegroundColor Green
Write-Host 'Run this script again any time to rebuild and reopen it.'
