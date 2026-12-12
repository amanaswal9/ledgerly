# Signs a finished Android release with the key from create-android-key.ps1.
#
# apksigner asks for the password itself and hides it. Build the app first with
# "npm run tauri android build -- --apk".

param(
    [string]$Apk = (Join-Path $PSScriptRoot '..\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release-unsigned.apk'),
    [string]$Key = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Ledgerly signing key\ledgerly-release.p12'),
    [string]$Output = (Join-Path $PSScriptRoot '..\..\installers')
)

$ErrorActionPreference = 'Stop'

foreach ($file in $Apk, $Key) {
    if (-not (Test-Path -LiteralPath $file)) {
        Write-Host "File not found: $file"
        exit 1
    }
}

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$tools = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory |
    Where-Object { $_.Name -match '^\d+(\.\d+)+$' } |
    Sort-Object { [version]$_.Name } | Select-Object -Last 1 -ExpandProperty FullName
$config = Get-Content -Raw (Join-Path $PSScriptRoot '..\src-tauri\tauri.conf.json') | ConvertFrom-Json
$name = "Ledgerly_$($config.version)_android.apk"

# The Android tools cannot open paths longer than 260 characters, so the work
# happens in a short temporary folder.
$work = Join-Path ([IO.Path]::GetTempPath()) "ledgerly-sign-$PID"
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $unsigned = Join-Path $work 'unsigned.apk'
    $aligned = Join-Path $work 'aligned.apk'
    $signed = Join-Path $work $name
    Copy-Item -LiteralPath $Apk -Destination $unsigned

    # Newer phones load native code in 16 KB pages.
    & "$tools\zipalign.exe" -P 16 4 $unsigned $aligned
    if ($LASTEXITCODE -ne 0) { throw 'The app could not be aligned.' }

    Write-Host 'Type the password of the signing key. Nothing appears while you type.'
    & "$tools\apksigner.bat" sign --ks $Key --ks-key-alias ledgerly --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw 'Signing failed. Check the password and run the script again.' }

    & "$tools\apksigner.bat" verify --print-certs $signed
    if ($LASTEXITCODE -ne 0) { throw 'The signature could not be verified.' }

    New-Item -ItemType Directory -Force -Path $Output | Out-Null
    Copy-Item -LiteralPath $signed -Destination $Output -Force
    Write-Host ''
    Write-Host "Signed and checked: $name"
} finally {
    Remove-Item -Recurse -Force -LiteralPath $work
}
