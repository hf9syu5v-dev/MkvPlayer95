# MKV player launcher (phase 1). ASCII only on purpose.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File run.ps1 [file.mkv]
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$dir = $PSScriptRoot
if (-not $dir) { $dir = Split-Path -Parent $MyInvocation.MyCommand.Path }
Set-Location -LiteralPath $dir

function Stop-WithError([string]$msg) {
    Write-Host ''
    Write-Host $msg -ForegroundColor Red
    Read-Host 'Press Enter to close'
    exit 1
}

# 1. Python
$python = $null
foreach ($name in @('py', 'python')) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { $python = $cmd.Source; break }
}
if (-not $python) { Stop-WithError 'Python was not found (neither "py" nor "python" is on PATH).' }

# 2. Python packages
Write-Host 'Checking Python packages (PySide6, python-mpv)...'
& $python -m pip install --disable-pip-version-check --quiet -r (Join-Path $dir 'requirements.txt')
if ($LASTEXITCODE -ne 0) { Stop-WithError 'pip install failed. See the message above.' }

# 3. libmpv (64-bit dll next to main.py)
$dll = Join-Path $dir 'libmpv-2.dll'
$dllAlt = Join-Path $dir 'mpv-2.dll'
if (-not (Test-Path -LiteralPath $dll) -and -not (Test-Path -LiteralPath $dllAlt)) {
    Write-Host 'libmpv-2.dll not found. Downloading it (about 30 MB, one time only)...'
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('mkvplayer_' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path $tmp | Out-Null
        $ProgressPreference = 'SilentlyContinue'
        $assetUrl = $null
        $assetName = $null
        try {
            # Read the release page (no API, so no rate limit).
            $page = Invoke-WebRequest -Uri 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest' -UseBasicParsing
            $final = $null
            if ($page.BaseResponse.ResponseUri) { $final = $page.BaseResponse.ResponseUri.AbsoluteUri }
            elseif ($page.BaseResponse.RequestMessage) { $final = $page.BaseResponse.RequestMessage.RequestUri.AbsoluteUri }
            $tag = ($final -split '/')[-1]
            $html = (Invoke-WebRequest -Uri ('https://github.com/shinchiro/mpv-winbuild-cmake/releases/expanded_assets/' + $tag) -UseBasicParsing).Content
            $m = [regex]::Match($html, 'href="(/shinchiro/mpv-winbuild-cmake/releases/download/[^"]+/(mpv-dev-x86_64-\d[^"/]*\.7z))"')
            if ($m.Success) {
                $assetUrl = 'https://github.com' + $m.Groups[1].Value
                $assetName = $m.Groups[2].Value
            }
        } catch {}
        if (-not $assetUrl) {
            $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest' -Headers @{ 'User-Agent' = 'mkvplayer' }
            $asset = $rel.assets | Where-Object { $_.name -match '^mpv-dev-x86_64-\d' } | Select-Object -First 1
            if ($asset) { $assetUrl = $asset.browser_download_url; $assetName = $asset.name }
        }
        if (-not $assetUrl) { throw 'Could not find the mpv-dev-x86_64 file in the latest release.' }
        $archive = Join-Path $tmp $assetName
        Invoke-WebRequest -Uri $assetUrl -OutFile $archive -UseBasicParsing
        $extracted = Join-Path $tmp 'libmpv-2.dll'
        try { & tar -xf $archive -C $tmp 'libmpv-2.dll' } catch {}
        if (-not (Test-Path -LiteralPath $extracted)) {
            $candidates = @()
            $found = Get-Command 7z -ErrorAction SilentlyContinue
            if ($found) { $candidates += $found.Source }
            $candidates += (Join-Path $env:ProgramFiles '7-Zip\7z.exe')
            foreach ($seven in $candidates) {
                if ($seven -and (Test-Path -LiteralPath $seven)) {
                    & $seven e -y ('-o' + $tmp) $archive 'libmpv-2.dll' | Out-Null
                    break
                }
            }
        }
        if (-not (Test-Path -LiteralPath $extracted)) { throw 'Could not unpack the archive (Windows tar failed and 7-Zip was not found).' }
        Copy-Item -LiteralPath $extracted -Destination $dll -Force
    }
    catch {
        Stop-WithError ('Could not get libmpv-2.dll automatically: ' + $_.Exception.Message + "`nManual way: download mpv-dev-x86_64-*.7z from https://github.com/shinchiro/mpv-winbuild-cmake/releases and put libmpv-2.dll into: " + $dir)
    }
    finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# 4. Start the player
Write-Host 'Starting MKV player...'
$main = Join-Path $dir 'main.py'
if ($args.Count -gt 0) { & $python $main $args[0] } else { & $python $main }
if ($LASTEXITCODE -ne 0) { Stop-WithError ('The player exited with code ' + $LASTEXITCODE + '. See the message above.') }
