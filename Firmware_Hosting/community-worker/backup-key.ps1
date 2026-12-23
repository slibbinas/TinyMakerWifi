# Makes the key of the weekly copy and puts it on the server and into the backup repository.
cmd /c "gh auth status >nul 2>&1"
if ($LASTEXITCODE) { Write-Host 'GitHub CLI is not signed in here: run gh auth login first. Nothing was changed.'; exit 1 }
$ErrorActionPreference = 'Stop'
$file = Join-Path $env:USERPROFILE 'Documents\TinyOwl\keystore\tinymaker-community-backup-key.txt'
$bytes = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$key = -join ($bytes | ForEach-Object { $_.ToString('x2') })
[IO.File]::WriteAllText($file, $key)
$env:XDG_CONFIG_HOME = Join-Path $env:APPDATA 'xdg.config'
Push-Location $PSScriptRoot
$ErrorActionPreference = 'Continue'
try { $key | npx.cmd wrangler secret put BACKUP_KEY; $a = $LASTEXITCODE } finally { Pop-Location }
gh secret set BACKUP_KEY --repo slibbinas/TinyMakerCommunityBackup --body $key; $b = $LASTEXITCODE
if ($a -or $b) { Write-Host 'FAILED: see the lines above.' } else { Write-Host 'Done: the key is on the server and in GitHub.' }
