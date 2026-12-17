#requires -Version 7.0
param(
    [Parameter(Mandatory)] [string] $Executable,
    [Parameter(Mandatory)] [string[]] $Arguments,
    [AllowEmptyString()] [string] $Text
)

$ErrorActionPreference = 'Stop'
if ($Arguments -contains '--stdin' -or $Arguments -contains '--json') {
    throw 'The helper supplies --json and uses --stdin only when -Text is provided.'
}
$hasText = $PSBoundParameters.ContainsKey('Text')
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)
$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path)
$start.UseShellExecute = $false
$start.WorkingDirectory = $PWD.ProviderPath
$start.RedirectStandardInput = $true
$start.RedirectStandardOutput = $true
$start.StandardInputEncoding = $utf8
$start.StandardOutputEncoding = $utf8
foreach ($arg in $Arguments) { $start.ArgumentList.Add($arg) }
$start.ArgumentList.Add('--json')
if ($hasText) { $start.ArgumentList.Add('--stdin') }

$process = [System.Diagnostics.Process]::Start($start)
try {
    $output = $process.StandardOutput.ReadToEndAsync()
    try {
        if ($hasText) { $process.StandardInput.Write($Text) }
    } finally {
        $process.StandardInput.Close()
    }
    $process.WaitForExit()
    $json = $output.GetAwaiter().GetResult()
    $options = @{ AsHashtable = $true }
    if ($PSVersionTable.PSVersion -ge [version]'7.5') { $options.DateKind = 'String' }
    $reply = $json | ConvertFrom-Json @options
    if ($process.ExitCode -ne 0 -or !$reply.ok) {
        throw "$($reply.error.code) $($reply.error.message)"
    }
    # Older PowerShell releases parse ISO timestamps even in verbatim Markdown.
    foreach ($key in 'content', 'text', 'value') {
        if ($reply[$key] -is [datetime]) {
            $document = [System.Text.Json.JsonDocument]::Parse($json)
            try { $reply[$key] = $document.RootElement.GetProperty($key).GetString() }
            finally { $document.Dispose() }
        }
    }
    $reply
} finally {
    $process.Dispose()
}
