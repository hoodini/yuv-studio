# Brings the studio back when it is down. The "YUV Studio Watchdog" scheduled task runs this every 2 minutes
# (docs/REMOTE.md has the commands that register it).
#
# Down means nothing listens on the port, twice, 45 seconds apart, so a restart by hand is left alone. A studio that
# listens but does not answer is only written to the log, never killed: it may be in the middle of an export.
# After 5 starts within an hour it tries only every 30 minutes, so a broken build does not start in a loop.
# The log of the run that ended is kept as data\studio-down-<time>.log (the last 5), because each start overwrites it.
param([int]$Port = 5177, [string]$Task = 'YUV Studio', [int]$ConfirmSeconds = 45)
$root = Split-Path $PSScriptRoot
$data = Join-Path $root 'data'
$log = Join-Path $data 'watchdog.log'
New-Item -ItemType Directory -Force $data | Out-Null

function Say($text) {
  # Kept small: the last 500 lines.
  $lines = @(if (Test-Path $log) { Get-Content $log -Tail 499 }) + "$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss')) $text"
  Set-Content -Path $log -Value $lines -Encoding UTF8
}
function Up { [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) }

if (Up) {
  try { Invoke-WebRequest "http://127.0.0.1:$Port/api/health" -TimeoutSec 20 -UseBasicParsing | Out-Null }
  catch { Say "listening but not answering: $($_.Exception.Message)" }
  exit 0
}
# An update takes the studio down for a while and brings it back itself (scripts/updater.mjs).
$updating = Join-Path $data 'update\update.log'
if ((Test-Path $updating) -and (Get-Item $updating).LastWriteTime -gt (Get-Date).AddMinutes(-3)) { exit 0 }
Start-Sleep -Seconds $ConfirmSeconds
if (Up) { exit 0 }

# How many starts in the last hour, and when the last one was.
$starts = @(if (Test-Path $log) {
    Get-Content $log | Where-Object { $_ -match '^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) down, starting' } | ForEach-Object { [datetime]::ParseExact($_.Substring(0, 19), 'yyyy-MM-dd HH:mm:ss', [Globalization.CultureInfo]::InvariantCulture) }
  })
$recent = @($starts | Where-Object { $_ -gt (Get-Date).AddHours(-1) })
if ($recent.Count -ge 5 -and $recent[-1] -gt (Get-Date).AddMinutes(-30)) { exit 0 }

$old = Join-Path $data 'studio.log'
if (Test-Path $old) {
  Copy-Item $old (Join-Path $data "studio-down-$((Get-Date).ToString('yyyyMMdd-HHmmss')).log") -ErrorAction SilentlyContinue
  Get-ChildItem $data -Filter 'studio-down-*.log' | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item -ErrorAction SilentlyContinue
}
Say 'down, starting'
# Through its own task, so it belongs to Windows and not to whatever window or session happened to start it.
if (Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue) { Start-ScheduledTask -TaskName $Task }
else { Start-Process wscript.exe -ArgumentList "`"$(Join-Path $PSScriptRoot 'start-studio.vbs')`"" }
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 1
  if (Up) { Say "back up after $($i + 1) s"; exit 0 }
}
Say 'did not come up within 60 s; see data\studio.log'
exit 1
