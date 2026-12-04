# Dashboard e2e tests (stand: real dashboard + fake printer + real slicer module).
#   powershell -File tests\e2e\run.ps1                      # whole suite
#   powershell -File tests\e2e\run.ps1 -Tik face            # cases whose name contains "face"
#   powershell -File tests\e2e\run.ps1 -Repo C:\PIO-build\exp2-wt   # dashboard of another checkout
#   powershell -File tests\e2e\run.ps1 -Lib <folder>        # slicer module from a folder
#   -Headed shows the browser, -NoOpen does not open the report.
param(
    [string]$Tik = '',
    [string]$Repo = '',
    [string]$Lib = '',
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
$a = @("$here", '-p', 'no:cacheprovider', '-W', 'ignore', '-q')
if ($Tik) { $a += @('-k', $Tik) }
if ($Repo) { $a += @('--repo', $Repo) }
if ($Lib) { $a += @('--lib', $Lib) }
if ($Headed) { $a += '--headed' }
python -m pytest @a
$code = $LASTEXITCODE
$report = Join-Path $here 'ataskaita\index.html'
if ((Test-Path $report) -and -not $NoOpen) { explorer $report }
exit $code
