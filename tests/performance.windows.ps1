# Use an isolated Windows Sandbox with builds in C:\input and a writable
# C:\output mapped folder. Both builds must use the same runtime and options.
# CSV columns: round,scenario,ipcMs,readyMs,workingSetBytes,startProcessMs,discoveryMs
param(
  [Parameter(Mandatory)][string]$Before,
  [Parameter(Mandatory)][string]$After,
  [ValidateRange(1,500)][int]$Runs=30
)
$ErrorActionPreference='Stop'
if($env:USERNAME -ne 'WDAGUtilityAccount' -or !(Test-Path C:\output) -or !(Test-Path C:\input)){
  throw 'Run this benchmark in a dedicated Windows Sandbox.'
}
if(Get-Process -Name md-kit -ErrorAction SilentlyContinue){throw 'Close the existing editor first.'}
$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER=(Get-ChildItem 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application' -Directory | Where-Object {Test-Path "$($_.FullName)\msedgewebview2.exe"} |Sort-Object Name -Descending|Select-Object -First 1).FullName
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--disable-background-networking --disable-component-update --no-first-run'
$env:RUST_BACKTRACE='1'
$session="$env:USERPROFILE\.mdkit\desktop.json"
$log="$env:LOCALAPPDATA\com.acegain.mdkit\logs\startup.log"
$utf8=[Text.UTF8Encoding]::new($false)
function Test-SessionStatus($Info,$Method) {
  $pipe=[IO.Pipes.NamedPipeClientStream]::new('.',$Info.endpoint.Substring(9),[IO.Pipes.PipeDirection]::InOut)
  try{
    $pipe.Connect(500)
    $line=@{token=$Info.token;id='benchmark';method=$Method;params=@{}}|ConvertTo-Json -Compress
    $bytes=$utf8.GetBytes($line+"`n")
    $pipe.Write($bytes,0,$bytes.Length)
    $reader=[IO.StreamReader]::new($pipe,$utf8)
    $reply=$reader.ReadLineAsync()
    if(!$reply.Wait(12000)){throw 'request timeout'}
    return ($reply.Result|ConvertFrom-Json)
  }finally{$pipe.Dispose()}
}

if(Test-Path $session){throw 'An existing desktop session was found.'}
$parent = "C:\mdkit-trial-$([guid]::NewGuid().ToString('N'))"
foreach($Label in 'before','after'){
  $dir = "$parent\$Label"
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  $build = if($Label -eq 'before'){$Before}else{$After}
  Copy-Item -LiteralPath $build -Destination "$dir\md-kit.exe"
  [IO.File]::WriteAllText("$dir\metrics.csv",'',$utf8)
  [IO.File]::WriteAllText("$dir\notes.md",("# Title`r`n`r`nText with **bold** and [test](./x.md).`r`n`r`n"*50),$utf8)
}
try{
  # Round zero warms both profiles. Reverse the order every round.
  $order = @('before','after')
  for($i=0;$i -le $Runs;$i++){
    foreach($Label in $order){
      $dir = "$parent\$Label"
      $env:WEBVIEW2_USER_DATA_FOLDER="$dir\profile"
      foreach($scenario in @('empty','file')){
        $argsList=@{}
        if($scenario -eq 'file'){$argsList.ArgumentList="$dir\notes.md"}
        $since=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $sw=[Diagnostics.Stopwatch]::StartNew()
        $p=Start-Process -FilePath "$dir\md-kit.exe" -WorkingDirectory $dir -WindowStyle Hidden -PassThru @argsList
        $processStarted=$sw.ElapsedMilliseconds
        try{
          do{
            Start-Sleep -Milliseconds 12
            if ($sw.ElapsedMilliseconds -gt 60000 -or $p.HasExited){throw "startup failed $i $scenario"}
          }while(!(Test-Path $session))
          $discovered=$sw.ElapsedMilliseconds
          $info=Get-Content -Raw $session | ConvertFrom-Json
          do{
            if($sw.ElapsedMilliseconds -gt 65000){throw "session unavailable $i $scenario"}
            if($scenario -eq 'empty'){$response=Test-SessionStatus $info 'tabs'}
            else{$response=Test-SessionStatus $info 'selection'}
            if(!$response.ok){Start-Sleep -Milliseconds 12}
          }until($response.ok)
          $ipc=$sw.ElapsedMilliseconds
          if($scenario -eq 'file' -and !$response.selectionId){throw 'missing live editor selection'}
          if($i -and $scenario -eq 'empty' -and $response.tabs.Count){throw 'welcome tab on repeated startup'}
          Start-Sleep -Milliseconds 300
          $recent=Get-Content $log -Tail 6
          $ready=$recent|Where-Object {
            $_ -match 'ReadyMica|ReadyFallback' -and [long]($_.Split(' ')[0]) -ge $since
          }|Select-Object -Last 1
          if(!$ready){throw "no ready event $recent"}
          $p.Refresh()
          "$i,$scenario,$ipc,$($ready.Split(' ')[1].Trim('+','m','s')),$($p.WorkingSet64),$processStarted,$discovered" | Add-Content "$dir\metrics.csv"
        }finally{
          $p.Refresh()
          if(!$p.HasExited){
            if(!$p.CloseMainWindow() -or !$p.WaitForExit(4000)){
              $p.Kill()
              $p.WaitForExit()
              "$i,$scenario" |Add-Content "C:\output\$Label.forced"
            }
          }
          if(Test-Path $session){Remove-Item -LiteralPath $session}
        }
        Start-Sleep -Milliseconds 270
      }
    }
    [Array]::Reverse($order)
    if($i%5 -eq 0){[IO.File]::WriteAllText("C:\output\progress.txt","$i of $Runs",$utf8)}
  }
  'done' | Set-Content "C:\output\benchmark.txt"
}catch{
  "$_ $($_.ScriptStackTrace)" | Set-Content "C:\output\benchmark.txt"
  exit 1
}finally{
  foreach($Label in 'before','after'){
    Copy-Item "$parent\$Label\metrics.csv" -Destination "C:\output\$Label.csv"
  }
}
