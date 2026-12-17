# NSIS strings are too short for many user PATHs. Edit the raw registry value
# without expanding variables, changing its type or rewriting unrelated entries.
param(
    [Parameter(Mandatory)][string]$Directory,
    [Parameter(Mandatory)][ValidateSet('0','1')][string]$Enabled,
    [string]$Owned = '',
    [string]$EnvironmentKey = 'Environment'
)
$ErrorActionPreference = 'Stop'
function ConvertTo-PathEntry([string]$Entry) {
    [Environment]::ExpandEnvironmentVariables($Entry.Trim().Trim('"')).TrimEnd('\','/')
}
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($EnvironmentKey)
try {
    $raw = $key.GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
    $kind = if ($null -eq $raw) { 'ExpandString' } else { $key.GetValueKind('Path') }
    if ($kind -notin 'String','ExpandString') { throw 'Unsupported PATH registry type' }
    $entries = [Collections.Generic.List[string]]::new()
    if ($raw) { $entries.AddRange([string[]]($raw.Split(';'))) }
    $managed = $false
    if ($Owned) {
        # Remove just our last literal entry, leaving manually added equivalents alone.
        $index = $entries.LastIndexOf($Owned)
        if ($index -ge 0) {
            if ($Enabled -eq '1' -and $Owned -ceq $Directory) { $managed = $true }
            else { $entries.RemoveAt($index) }
        }
    }
    if ($Enabled -eq '1' -and !$managed) {
        if ($Directory.Contains(';')) { throw 'Cannot add a directory containing a semicolon to PATH' }
        $normalized = foreach ($entry in $entries) { ConvertTo-PathEntry $entry }
        if ($normalized -notcontains (ConvertTo-PathEntry $Directory)) {
            $entries.Add($Directory)
            $managed = $true
        }
    }
    $next = $entries -join ';'
    if ($next -cne [string]$raw) {
        if ($next.Length -ge 32767) { throw 'PATH is too long' }
        if ($entries.Count) { $key.SetValue('Path', $next, $kind) }
        else { $key.DeleteValue('Path', $false) }
    }
    # Only claim ownership when the installer added the entry.
    if ($managed) { exit 10 }
    exit 0
} finally {
    $key.Dispose()
}
