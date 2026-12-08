param([ValidateSet('apps','watch','ocr','selftest')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
function Emit($Value) { [Console]::WriteLine(($Value | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing
  $references = @([System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.TextPatternIdentifiers].Assembly.Location,
    [System.Windows.Rect].Assembly.Location, [System.Drawing.Bitmap].Assembly.Location, 'System.dll')
  Add-Type -Path (Join-Path $PSScriptRoot 'WindowsReader.cs') -ReferencedAssemblies $references
  if ($Mode -eq 'selftest') { Emit @{type='ready'; uia=$true}; exit }
  if ($Mode -eq 'apps') {
    $session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
    $apps = @(Get-Process | Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -ne 0 } | ForEach-Object {
      try { if ($_.Path) { @{name=($_.ProcessName + '.exe'); path=$_.Path} } } catch { }
    } | Sort-Object { $_.path } -Unique)
    Emit @{type='apps'; apps=$apps}; exit
  }
  $config = [Console]::ReadLine() | ConvertFrom-Json
  $paths = @($config.paths)
  if ($paths.Count -gt 20 -or $paths.Count -lt 1) { throw 'No allowed apps.' }
  function IsAllowed($Info) { return $null -ne $Info -and $paths -contains $Info.Path }
  if ($Mode -eq 'ocr') {
    $foreground = [ContextOverlay.WindowsReader]::Foreground()
    if (!(IsAllowed $foreground)) { Emit @{type='error'; code='not-allowed'}; exit }
    if ($null -eq $config.expected -or $config.expected.handle -ne $foreground.Handle -or $config.expected.pid -ne $foreground.Pid) { Emit @{type='error';code='changed'}; exit }
    [byte[]]$png = [ContextOverlay.WindowsReader]::Capture($foreground)
    # Windows OCR works in memory. No screenshot is written to disk or uploaded.
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
    function Await($Operation, [Type]$ResultType) {
      $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
      $task = $method.MakeGenericMethod($ResultType).Invoke($null,@($Operation))
      if (!$task.Wait(10000)) { throw 'OCR timeout.' }
      return $task.Result
    }
    $memory = New-Object System.IO.MemoryStream(,$png)
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -eq $engine) { Emit @{type='error';code='ocr-language'}; exit }
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $current = [ContextOverlay.WindowsReader]::Foreground()
    if (!(IsAllowed $current) -or $current.Handle -ne $foreground.Handle -or $current.Pid -ne $foreground.Pid) { Emit @{type='error';code='changed'}; exit }
    Emit @{type='ocr';path=$foreground.Path;text=$result.Text}
    $bitmap.Dispose(); $stream.Dispose(); $memory.Dispose(); exit
  }
  Emit @{type='ready'}
  $candidate = ''; $sent = ''; $appKey = ''; $settled = [DateTime]::UtcNow; $heartbeat = $settled
  $lastByWindow = @{}
  $hash = [System.Security.Cryptography.SHA256]::Create()
  # Closing stdin revokes the helper even if its parent is terminated.
  [ContextOverlay.WindowsReader]::MonitorInput()
  while (![ContextOverlay.WindowsReader]::InputClosed) {
    $now = [DateTime]::UtcNow
    if (($now-$heartbeat).TotalSeconds -ge 2) { Emit @{type='heartbeat'}; $heartbeat=$now }
    $foreground = [ContextOverlay.WindowsReader]::Foreground()
    if (!(IsAllowed $foreground)) {
      if ($appKey) { Emit @{type='foreground';path=$null} }
      $candidate=''; $sent=''; $appKey=''; Start-Sleep -Milliseconds 200; continue
    }
    $key = $foreground.Path + ':' + $foreground.Handle
    if ($key -ne $appKey) {
      $candidate=''; $sent=''; $appKey=$key
      Emit @{type='foreground';path=$foreground.Path;pid=$foreground.Pid;handle=$foreground.Handle}
    }
    if ([ContextOverlay.WindowsReader]::SelectionInProgress()) { $settled=$now; Start-Sleep -Milliseconds 100; continue }
    $text = [ContextOverlay.WindowsReader]::SelectedText($foreground)
    $current = [ContextOverlay.WindowsReader]::Foreground()
    if ($null -eq $current -or $current.Handle -ne $foreground.Handle -or $current.Pid -ne $foreground.Pid -or !(IsAllowed $current)) { $candidate=''; Start-Sleep -Milliseconds 200; continue }
    if ($text -ne $candidate) { $candidate=$text; $settled=$now }
    if (!$text) { $sent=''; $lastByWindow.Remove($key) }
    if ($text -and $text -ne $sent -and ($now-$settled).TotalMilliseconds -ge 700) {
      $sent=$text
      $fingerprint = [Convert]::ToBase64String($hash.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($text)))
      if ($lastByWindow[$key] -ne $fingerprint) {
        if ($lastByWindow.Count -ge 100) { $lastByWindow.Clear() }
        $lastByWindow[$key]=$fingerprint
        Emit @{type='selection';path=$foreground.Path;text=$text}
      }
    }
    Start-Sleep -Milliseconds 200
  }
} catch { Emit @{type='error';code='unavailable'}; exit 1 }
