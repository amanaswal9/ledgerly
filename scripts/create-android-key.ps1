# Creates the key that signs Android releases. Run it once, ever.
#
# keytool asks for the password itself and hides it. This script never sees the
# password and nothing writes it to disk. The key is kept outside the project
# so it cannot be committed.

param(
    [string]$Folder = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Ledgerly signing key')
)

$ErrorActionPreference = 'Stop'
$key = Join-Path $Folder 'ledgerly-release.p12'

# Replacing the key would make every installed copy impossible to update.
if (Test-Path -LiteralPath $key) {
    Write-Host "A key already exists at $key. Nothing was changed."
    exit 1
}

$keytool = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\keytool.exe' } else { 'keytool' }
New-Item -ItemType Directory -Force -Path $Folder | Out-Null

Write-Host ''
Write-Host 'Choose a password for the signing key, at least 12 characters long.'
Write-Host 'Nothing appears while you type. That is normal.'
Write-Host ''

# The name is public in every signed app, so it holds no personal details.
# Android expects a key to stay valid for decades: 10000 days is about 27 years.
& $keytool -genkeypair -keystore $key -storetype PKCS12 -alias ledgerly `
    -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=Ledgerly'

if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $key)) {
    Write-Host 'The key was not created. Run the script again to retry.'
    exit 1
}

Write-Host ''
Write-Host "Key created: $key"
Write-Host 'Copy that file to a USB stick or another safe place now, and save the'
Write-Host 'password in a password manager. Neither can be recovered if lost.'
