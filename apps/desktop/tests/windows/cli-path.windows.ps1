# Exercise the same Windows PowerShell host as the installer, using a disposable key.
$ErrorActionPreference = 'Stop'
$subkey = "Software\MDKitPathTest-$([guid]::NewGuid())"
$registry = [Microsoft.Win32.Registry]::CurrentUser
$key = $registry.CreateSubKey($subkey)
$cli = "$env:LOCALAPPDATA\MD Kit\cli"
$scriptPath = Join-Path $PSScriptRoot '..\..\src-tauri\windows\cli-path.ps1'

function Test-PathChange([string]$Enabled, [string]$Owned, [int]$Code, [string]$Expected) {
    # Windows PowerShell 5.1 drops empty arguments when starting a child
    # process. Use the script's empty default if there is no owned entry.
    $ownership = @()
    if ($Owned) { $ownership = @('-Owned', $Owned) }
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File $scriptPath -Directory $cli -Enabled $Enabled @ownership -EnvironmentKey $subkey
    if ($LASTEXITCODE -ne $Code) { throw "Unexpected exit status $LASTEXITCODE instead of $Code" }
    $actual = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if ($actual -cne $Expected) { throw "Unexpected Path value $actual" }
}

try {
    $original = '%SystemRoot%\Tools;' + ('C:\Long directory;' * 200) + ';C:\Last'
    $key.SetValue('Path', $original, 'ExpandString')
    Test-PathChange 1 '' 10 "$original;$cli"
    Test-PathChange 1 $cli 10 "$original;$cli"
    Test-PathChange 0 $cli 0 $original
    if ($key.GetValueKind('Path') -ne 'ExpandString') { throw 'Registry type changed' }
    $existing = 'C:\First;"%LOCALAPPDATA%\MD KIT\cli\";C:\Last'
    $key.SetValue('Path', $existing, 'ExpandString')
    Test-PathChange 1 '' 0 $existing
    Test-PathChange 0 '' 0 $existing
    $key.SetValue('Path', "D:\Other;$cli;D:\After", 'String')
    Test-PathChange 0 $cli 0 'D:\Other;D:\After'
    if ($key.GetValueKind('Path') -ne 'String') { throw 'Registry type changed' }
    $key.DeleteValue('Path')
    Test-PathChange 0 '' 0 ''
    Test-PathChange 1 '' 10 $cli
    Test-PathChange 0 $cli 0 ''
    Write-Output 'Windows user PATH checks passed'
} finally {
    $key.Dispose()
    $registry.DeleteSubKey($subkey)
}
