# Starts the RGB Dashboard server (hidden) if needed, then opens it as an app window.
# -Background: only start the server (used at Windows sign-in).
param([switch]$Background, [int]$Port = 7777)
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Test-Up {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $Port); $c.Close(); $true } catch { $false }
}

if (-not (Test-Up)) {
  # Installed/portable builds ship their own Node.js in runtime\; a git clone uses the system one.
  $node = Join-Path $root 'runtime\node.exe'
  if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
  if (-not $node) { $node = "$env:ProgramFiles\nodejs\node.exe" }
  $logDir = Join-Path $env:APPDATA 'RGB Dashboard'; New-Item -ItemType Directory -Force $logDir | Out-Null
  Start-Process -FilePath $node -ArgumentList "`"$root\src\server.js`"", '--port', $Port -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput "$logDir\server.log" -RedirectStandardError "$logDir\server-error.log"
  for ($i = 0; $i -lt 60 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 250 }
}

if (-not $Background) {
  $url = "http://localhost:$Port"
  $browsers = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
                "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")
  $b = $browsers | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($b) { Start-Process $b -ArgumentList "--app=$url", '--window-size=1320,920' } else { Start-Process $url }
}
