# Dashboard e2e tests. One suite, three targets (-Lygis):
#   stendas   (default) real dashboard + fake printer + real slicer module, Chrome without a window
#   gyvas     the real printer's dashboard (-Printer), read-only; stops if the printer is busy
#   telefonas the real printer's dashboard in the phone's own Chrome (ADB + Chrome remote debugging)
#
#   powershell -File tests\e2e\run.ps1                      # stand, whole suite
#   powershell -File tests\e2e\run.ps1 -Tik face            # cases whose name contains "face"
#   powershell -File tests\e2e\run.ps1 -Lygis gyvas
#   powershell -File tests\e2e\run.ps1 -Lygis telefonas
#   powershell -File tests\e2e\run.ps1 -Repo C:\PIO-build\exp2-wt   # stand: dashboard of another checkout
#   powershell -File tests\e2e\run.ps1 -Lib <folder>|net    # stand: slicer module from a folder / the internet
#   -Headed shows the browser, -NoOpen does not open the report.
#
# telefonas: ADB is switched on through ADBToggle (-AdbToggle, bash script) and switched off again
# afterwards - unless the phone was already connected before the run, then it is left as it was.
param(
    [ValidateSet('stendas', 'gyvas', 'telefonas')][string]$Lygis = 'stendas',
    [string]$Tik = '',
    [string]$Printer = '192.168.1.138',
    [string]$Repo = '',
    [string]$Lib = '',
    [int]$Cdp = 9333,
    [string]$AdbToggle = "$env:USERPROFILE\Documents\TinyOwl\Android\ADBToggle\tools\api.sh",
    [switch]$Headed,
    [switch]$NoOpen
)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
python -c "import pytest, playwright, PIL" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Missing Python packages. Install once:' -ForegroundColor Yellow
    Write-Host '  python -m pip install pytest playwright pillow'
    exit 2
}
$a = @("$here", '-p', 'no:cacheprovider', '-W', 'ignore', '-q', '--lygis', $Lygis, '--printer', $Printer, '--cdp', "$Cdp")
if ($Tik) { $a += @('-k', $Tik) }
if ($Repo) { $a += @('--repo', $Repo) }
if ($Lib) { $a += @('--lib', $Lib) }
if ($Headed) { $a += '--headed' }

$serial = $null
$turnOff = $false
$adb = 'adb'
if ($Lygis -eq 'telefonas') {
    $local = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
    if (Test-Path $local) { $adb = $local }
    $bash = 'C:\Program Files\Git\bin\bash.exe'
    # Start the adb server outside this script's output pipe: started from a
    # plain `& adb devices`, the server inherits the pipe and the caller waits
    # for it forever (suspected cause of the first phone run hanging here).
    $srv = Start-Process -FilePath $adb -ArgumentList 'start-server' -WindowStyle Hidden -PassThru
    $srv.WaitForExit(20000) | Out-Null
    $before = (& $adb devices) | Where-Object { $_ -match "`tdevice$" }
    if (-not $before) {
        if (-not (Test-Path $AdbToggle)) { Write-Host "No phone on ADB and no ADBToggle script at $AdbToggle" -ForegroundColor Red; exit 2 }
        Write-Host 'Switching phone ADB on (ADBToggle)...'
        $out = (& $bash $AdbToggle telefonas on 'TinyMakerWiFi e2e' 2>&1) | Out-String
        Write-Host $out.Trim()
        $turnOff = $true
        # The wireless-debugging port is in ADBToggle's info ("phone ip=... adb_port=...").
        $info = (& $bash $AdbToggle info 'TinyMakerWiFi e2e' 2>&1) | Out-String
        $m = [regex]::Match($info, 'phone ip=(\S+).*?adb_port=(\d+)')
        if ($m.Success) { & $adb connect "$($m.Groups[1].Value):$($m.Groups[2].Value)" | Out-Null }
        Start-Sleep -Seconds 2
    }
    $dev = (& $adb devices) | Where-Object { $_ -match "`tdevice$" } | Select-Object -First 1
    if (-not $dev) {
        Write-Host 'Phone not reachable over ADB.' -ForegroundColor Red
        if ($turnOff) { & $bash $AdbToggle telefonas off 'TinyMakerWiFi e2e' | Out-Null }
        exit 2
    }
    $serial = ($dev -split "`t")[0]
    # Chrome must be running for its debugging socket to exist; open the printer page in it.
    & $adb -s $serial shell am start -a android.intent.action.VIEW -d "http://$Printer/" com.android.chrome | Out-Null
    Start-Sleep -Seconds 3
    & $adb -s $serial forward "tcp:$Cdp" localabstract:chrome_devtools_remote | Out-Null
}
try {
    python -m pytest @a
    $code = $LASTEXITCODE
}
finally {
    if ($serial) {
        & $adb -s $serial forward --remove "tcp:$Cdp" 2>$null | Out-Null
        if ($turnOff) {
            Write-Host 'Switching phone ADB off again...'
            & $bash $AdbToggle telefonas off 'TinyMakerWiFi e2e' | Out-Null
        }
    }
}
$name = if ($Lygis -eq 'stendas') { 'index.html' } else { "$Lygis.html" }
$report = Join-Path $here "ataskaita\$name"
if ((Test-Path $report) -and -not $NoOpen) { explorer $report }
exit $code
