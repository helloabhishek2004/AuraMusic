# The key that signs updates. It lives outside the repository, and its password is locked
# to this Windows account. Losing it means installed copies can no longer be updated.
#   signing.ps1 create   makes the key once
#   signing.ps1 unlock   prints the password, for bundle.mjs only
param([Parameter(Mandatory)][ValidateSet('create', 'unlock')]$do)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$folder = Join-Path $env:LOCALAPPDATA 'AuraMusicSigning'
$key = Join-Path $folder 'auramusic-desktop-updates.key'
$locked = Join-Path $folder 'auramusic-desktop-updates.password.dpapi'

if ($do -eq 'unlock') {
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($locked), $null, 'CurrentUser')
    [Console]::Out.Write([Text.Encoding]::UTF8.GetString($bytes))
    return
}
if ((Test-Path $key) -or (Test-Path $locked)) { throw 'The key is already there.' }
$random = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($random)
$password = [Convert]::ToBase64String($random)
[IO.File]::WriteAllBytes($locked, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($password), $null, 'CurrentUser'))
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $password
& npx.cmd tauri signer generate --ci -w $key -p $password | Out-Null
if (-not (Test-Path "$key.pub")) { Remove-Item $locked; throw 'The key was not made.' }
'Made. Public key:'
Get-Content "$key.pub"
