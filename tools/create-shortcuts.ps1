# Creates a Desktop + Start Menu shortcut "RGB Dashboard" and (optionally) a Startup entry
# that starts the server in the background when you sign in to Windows.
# Usage: powershell -ExecutionPolicy Bypass -File tools\create-shortcuts.ps1 [-Startup]
param([switch]$Startup)
$tools = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $tools
$sh = New-Object -ComObject WScript.Shell
$wscript = "$env:WINDIR\System32\wscript.exe"

function New-Link($path, $arguments, $description) {
  $l = $sh.CreateShortcut($path)
  $l.TargetPath = $wscript; $l.Arguments = $arguments; $l.WorkingDirectory = $root
  $l.IconLocation = "$root\assets\icon.ico,0"; $l.Description = $description
  $l.Save(); Write-Output "Creado: $path"
}

$vbs = "`"$tools\launch.vbs`""
New-Link (Join-Path ([Environment]::GetFolderPath('Desktop')) 'RGB Dashboard.lnk') $vbs 'Controla las luces RGB de tu PC'
New-Link (Join-Path ([Environment]::GetFolderPath('Programs')) 'RGB Dashboard.lnk') $vbs 'Controla las luces RGB de tu PC'
if ($Startup) { New-Link (Join-Path ([Environment]::GetFolderPath('Startup')) 'RGB Dashboard (inicio).lnk') "$vbs background" 'Aplica tus luces RGB al iniciar Windows' }
