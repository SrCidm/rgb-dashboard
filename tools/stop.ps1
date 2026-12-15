# Stops the RGB Dashboard server started from this installation (used by the installer/uninstaller).
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine -like "*$root*server.js*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
