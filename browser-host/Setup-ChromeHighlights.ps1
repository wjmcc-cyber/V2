[CmdletBinding(SupportsShouldProcess = $true)]
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$extensionDirectory = Join-Path $projectRoot 'browser-extension'
$manifestSource = Get-Content -LiteralPath (Join-Path $extensionDirectory 'manifest.json') -Raw | ConvertFrom-Json
$keyBytes = [Convert]::FromBase64String($manifestSource.key)
$sha = [System.Security.Cryptography.SHA256]::Create()
try { $digest = $sha.ComputeHash($keyBytes) } finally { $sha.Dispose() }
$letters = 'abcdefghijklmnop'
$extensionId = -join (0..15 | ForEach-Object { [string]$letters[($digest[$_] -shr 4)] + [string]$letters[($digest[$_] -band 15)] })
$hostDirectory = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ContextOverlayV2\ChromeHighlights'
$hostManifest = Join-Path $hostDirectory 'com.context_overlay_v2.highlights.json'
$launcher = Join-Path $hostDirectory 'launch.cmd'
$registryPath = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.context_overlay_v2.highlights'

if ($Uninstall) {
    if (-not $PSCmdlet.ShouldProcess($registryPath, 'Remove this current-user Chrome helper registration')) { exit }
    if (Test-Path -LiteralPath $registryPath) {
        $registered = (Get-Item -LiteralPath $registryPath).GetValue('')
        if ($registered -ne $hostManifest) { throw 'A different helper is registered. Nothing was removed.' }
        Remove-Item -LiteralPath $registryPath
    }
    foreach ($generated in @($hostManifest, $launcher)) {
        if (Test-Path -LiteralPath $generated) { Remove-Item -LiteralPath $generated }
    }
    Write-Host 'Chrome highlight helper registration removed. Remove the extension in Chrome separately.'
    exit
}

$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$scriptPath = Join-Path $PSScriptRoot 'native-host.mjs'
$configPath = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Context Overlay V2\highlight-bridge.json'
foreach ($path in @($nodePath, $scriptPath, $configPath)) {
    if ($path -match '[&|<>^%!"\r\n]') { throw 'The helper paths contain characters unsupported by the Windows launcher. Use a simple project path.' }
}
if (-not $PSCmdlet.ShouldProcess("$registryPath for extension $extensionId", 'Register the local Chrome highlight helper')) {
    Write-Host "Extension folder: $extensionDirectory"
    Write-Host "Helper launcher: $launcher"
    exit
}
New-Item -ItemType Directory -Path $hostDirectory -Force | Out-Null
$launchText = "@echo off`r`n`"$nodePath`" `"$scriptPath`" `"--config=$configPath`" %*`r`n"
[IO.File]::WriteAllText($launcher, $launchText, [Text.UTF8Encoding]::new($false))
$manifest = @{ name = 'com.context_overlay_v2.highlights'; description = 'Local Context Overlay V2 highlight connection';
    path = $launcher; type = 'stdio'; allowed_origins = @("chrome-extension://$extensionId/") }
[IO.File]::WriteAllText($hostManifest, ($manifest | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
New-Item -Path $registryPath -Force | Out-Null
Set-Item -LiteralPath $registryPath -Value $hostManifest
Write-Host 'Registered the Chrome helper for the current Windows user only.'
Write-Host "In chrome://extensions, turn on Developer mode, choose Load unpacked, and select: $extensionDirectory"
Write-Host "Expected extension ID: $extensionId"
Write-Host 'Enable highlight mode in Context Overlay V2, then enable this helper on the sites you choose.'
