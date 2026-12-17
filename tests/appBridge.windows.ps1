param([Parameter(Mandatory=$true)][string]$Dir)
$ErrorActionPreference='Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or !(Test-Path 'C:\output')) {
    throw 'Run in Windows Sandbox with a writable output folder.'
}
if (Get-Process -Name md-kit -ErrorAction SilentlyContinue) { throw 'Close the existing editor first.' }
$utf8 = [Text.UTF8Encoding]::new($false)
[void][IO.Directory]::CreateDirectory('C:\output')
$log = 'C:\output\gui-check.txt'
$work = 'C:\mdkit-check-' + [guid]::NewGuid().ToString('N')
[void][IO.Directory]::CreateDirectory($work)
$doc = Join-Path $work 'note.md'
$client = Join-Path $Dir 'cli\mdkit-cli.exe'
$desktop = Join-Path $Dir 'md-kit.exe'
$app = $null
$failure = $null
[IO.File]::WriteAllText($log,"START $Dir $work" + [Environment]::NewLine, $utf8)

function Write-Check([string]$Text) {
    [IO.File]::AppendAllText($log,$Text + [Environment]::NewLine,$utf8)
}

function Invoke-DesktopRequest([string[]]$Options,[switch]$AllowFailure) {
    if ($app.HasExited) { throw "Desktop exited with code $($app.ExitCode)" }
    $cmd = @('app') + $Options + @('--root',$work,'--json')
    # All arguments are generated below. User-supplied installation paths go through FilePath.
    $info = [Diagnostics.ProcessStartInfo]::new($client, ($cmd -join ' '))
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WorkingDirectory = $work
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf8
    $p = [Diagnostics.Process]::Start($info)
    try {
        $stdout = $p.StandardOutput.ReadToEndAsync()
        $stderr = $p.StandardError.ReadToEndAsync()
        if (!$p.WaitForExit(20000)) { $p.Kill(); throw "CLI timeout: $Options" }
        $text = $stdout.Result
        $err = $stderr.Result
        if (!$text -or $err) { throw "CLI transport: $Options exit=$($p.ExitCode) stderr=$err" }
        $reply = $text | ConvertFrom-Json
        if (!$AllowFailure -and (!$reply.ok -or $p.ExitCode -ne 0)) { throw "$Options exit=$($p.ExitCode) => $text" }
        return $reply
    } finally {
        $p.Dispose()
    }
}

function Wait-EditorSelection([string]$Kind) {
    $wait = [Diagnostics.Stopwatch]::StartNew()
    do {
        $reply = Invoke-DesktopRequest -Options @('selection') -AllowFailure
        if ($reply.ok -and $reply.editor -eq $Kind -and $reply.tabId -eq $opened.tabId -and $reply.selectionId) { return $reply }
        if (!$reply.ok -and $reply.error.code -ne 'EDITOR_BUSY') { throw "Selection $Kind failed: $($reply.error.code)" }
        Start-Sleep -Milliseconds 250
    } while ($wait.Elapsed.TotalSeconds -lt 40)
    throw "Selection $Kind unavailable after 40 seconds"
}

try {
    foreach ($exe in @($desktop,$client)) {
        if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Executable not found: $exe" }
    }
    $env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER=(Get-ChildItem 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application' -Directory | Where-Object {Test-Path "$($_.FullName)\msedgewebview2.exe"} |Sort-Object Name -Descending|Select-Object -First 1).FullName
    if (!$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER) { throw 'WebView2 runtime not found' }
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $work 'webview'
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--disable-background-networking --disable-component-update --no-first-run'
    $env:USERPROFILE = Join-Path $work 'profile'
    $env:HOME = $env:USERPROFILE
    [void][IO.Directory]::CreateDirectory($env:USERPROFILE)
    $session = Join-Path $env:USERPROFILE '.mdkit\desktop.json'
    $content = '# Offline native check' + [char]10 + [char]10 + 'original body' + [char]10
    [IO.File]::WriteAllText($doc,$content,$utf8)
    [IO.File]::SetLastWriteTimeUtc($doc, [DateTime]::UtcNow.AddDays(-1))
    $before = [IO.File]::GetLastWriteTimeUtc($doc)
    $start = [Diagnostics.Stopwatch]::StartNew()
    $app = Start-Process -FilePath $desktop -WorkingDirectory $work -WindowStyle Hidden -PassThru
    Write-Check "Desktop PID=$($app.Id) WebView2=$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER"
    $tabs = $null
    do {
        if ($app.HasExited) { throw "Desktop stopped before becoming ready: $($app.ExitCode)" }
        if ($start.Elapsed.TotalSeconds -ge 90) { throw "Desktop not ready in 90 seconds ($session)" }
        Start-Sleep -Milliseconds 250
        if (Test-Path -LiteralPath $session) { $tabs = Invoke-DesktopRequest -Options @('tabs') -AllowFailure }
    } until ($tabs.ok)
    Write-Check "PASS app tabs in $($start.ElapsedMilliseconds) ms"
    $opened = Invoke-DesktopRequest -Options @('open','note.md','--line','3')
    if (!$opened.tabId -or $opened.path -ne $doc) { throw "Wrong active path: $($opened.path)" }
    $tabs = Invoke-DesktopRequest -Options @('tabs')
    if ($tabs.activeTabId -ne $opened.tabId -or !($tabs.tabs | Where-Object { $_.tabId -eq $opened.tabId })) { throw 'Opened tab missing' }
    Write-Check "PASS app open tab=$($opened.tabId) path=$($opened.path)"
    $active = Invoke-DesktopRequest -Options @('active')
    if ($active.content -cne $content -or $active.tabId -ne $opened.tabId) { throw 'Incorrect initial editor bytes' }
    Write-Check "PASS app active revision=$($active.revision)"
    foreach ($mode in @('preview','split','source')) {
        $view = Invoke-DesktopRequest -Options @('view',$mode)
        if ($view.mode -ne $mode) { throw "Mode mismatch: $mode" }
        if ($mode -ne 'split') {
            $selection = Wait-EditorSelection -Kind $mode
            Write-Check "PASS app selection editor=$mode replaceable=$($selection.replaceable)"
        }
        Write-Check "PASS app view $mode"
    }
    $edit = Invoke-DesktopRequest -Options @('replace-selection','--tab-id',$selection.tabId,'--revision',[string]$selection.revision,'--selection-id',$selection.selectionId,'--text','offline-replacement') -AllowFailure
    if ($selection.replaceable) {
        if (!$edit.ok -or !$edit.changed) { throw 'Nonempty selection not replaced' }
        Write-Check "PASS app replace-selection revision=$($edit.revision)"
    } else {
        # Open with --line positions a caret. No mouse, key injection or developer tools.
        if ($edit.ok -or $edit.error.code -ne 'UNSUPPORTED_SELECTION') { throw "Wrong empty selection response: $($edit.error.code)" }
        Write-Check 'PASS app replace-selection rejected empty selection (UNSUPPORTED_SELECTION)'
    }
    $active = Invoke-DesktopRequest -Options @('active')
    if ($edit.ok) {
        if (!$active.content.Contains('offline-replacement')) { throw 'Edited state missing' }
    } elseif ($active.content -cne $content) { throw 'Rejected edit changed editor content' }
    $saved = Invoke-DesktopRequest -Options @('save','--tab-id',$active.tabId,'--revision',[string]$active.revision)
    $after = [IO.File]::GetLastWriteTimeUtc($doc)
    if ($saved.path -ne $doc -or $saved.revision -ne $active.revision) { throw 'Wrong saved version' }
    if ($after -le $before) { throw 'Save did not update the on-disk timestamp' }
    $expectedBytes = [Convert]::ToBase64String($utf8.GetBytes($active.content))
    if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($doc)) -cne $expectedBytes) { throw 'Saved bytes do not match active content' }
    Write-Check "PASS app save content matches. Disk timestamp UTC $($before.ToString('o')) -> $($after.ToString('o'))"
} catch {
    $failure = "$_ $($_.ScriptStackTrace)"
} finally {
    if ($app) {
        try {
            if (!$app.HasExited) {
                if (!$app.CloseMainWindow() -or !$app.WaitForExit(5000)) {
                    if (!$app.HasExited) { $app.Kill(); $app.WaitForExit() }
                }
            }
            Write-Check "Stopped desktop PID=$($app.Id)"
        } catch { $failure = "$failure Shutdown: $_" }
        $app.Dispose()
    }
}
if ($failure) { Write-Check "FAIL $failure"; exit 1 }
Write-Check 'PASS 7/7 app commands. Hidden desktop and real files, no UI interaction.'
exit 0
