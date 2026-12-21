$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$env:WINDOWS_PFX_BASE64 -or !$env:WINDOWS_PFX_PASSWORD) { throw 'Missing Windows signing credentials' }
$pfx = Join-Path $env:RUNNER_TEMP 'mdkit.pfx'
$config = Join-Path $env:RUNNER_TEMP 'signing.json'
$timestamp = 'http://timestamp.digicert.com'
try {
    [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_PFX_BASE64))
    $password = ConvertTo-SecureString $env:WINDOWS_PFX_PASSWORD -AsPlainText -Force
    $env:WINDOWS_PFX_BASE64 = $env:WINDOWS_PFX_PASSWORD = $null
    $cert = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $password |
        Where-Object HasPrivateKey | Select-Object -First 1
    if (!$cert) { throw 'Missing code signing certificate' }
    $windows = @{ certificateThumbprint=$cert.Thumbprint; digestAlgorithm='sha256'; timestampUrl=$timestamp; tsp=$true }
    @{ bundle=@{ windows=$windows } } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $config -Encoding utf8NoBOM
    $cli = 'cli/dist/mdkit-cli.exe'
    $tool = Get-ChildItem -Path 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe' |
        Sort-Object FullName -Descending | Select-Object -First 1
    & $tool.FullName sign /sha1 $cert.Thumbprint /fd SHA256 /tr $timestamp /td SHA256 $cli
    pnpm tauri bundle --ci --target $env:TARGET --bundles $env:BUNDLES --config $config
    $dir = "target/$env:TARGET/release"
    # Embedding the language transforms changes the MSI after WiX has signed it.
    $msi = @(Get-ChildItem -LiteralPath "$dir/bundle/msi" -Filter '*.msi')
    if ($msi.Count -ne 1 -or $msi[0].Name -notmatch '_(x64|arm64)\.msi$') { throw 'Expected a single multilingual MSI' }
    & $tool.FullName sign /sha1 $cert.Thumbprint /fd SHA256 /tr $timestamp /td SHA256 $msi[0].FullName
    $files = Get-Item $cli,"$dir/md-kit.exe","$dir/bundle/nsis/*.exe","$dir/bundle/msi/*.msi"
    foreach ($file in $files) {
        $sig = Get-AuthenticodeSignature -LiteralPath $file.FullName
        if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or !$sig.TimeStamperCertificate) {
            throw "Invalid or untimestamped Authenticode signature on $file"
        }
    }
} finally {
    Remove-Item -LiteralPath $pfx -Force -ErrorAction SilentlyContinue
    if ($cert) { Remove-Item -LiteralPath $cert.PSPath -DeleteKey -ErrorAction SilentlyContinue }
}
