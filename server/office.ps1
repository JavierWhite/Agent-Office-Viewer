[CmdletBinding()]
param([switch]$Install, [switch]$Uninstall, [switch]$Stop)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $PSScriptRoot 'start.ts'
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Agent Office.lnk'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $PSCommandPath + '"'
if ($Uninstall -or $Install) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($startup)
    if ((Test-Path -LiteralPath $startup) -and $link.Arguments -ne $arguments) {
        throw 'A different Agent Office shortcut already exists.'
    }
    if ($Uninstall) {
        if (Test-Path -LiteralPath $startup) { Remove-Item -LiteralPath $startup }
        Write-Output 'Agent Office startup disabled.'
        if (-not $Stop) { return }
    }
}
if ($Stop) {
    Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains('"' + $entry + '"') } |
        ForEach-Object { Stop-Process -Id $_.ProcessId }
    return
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'dist\index.html'))) {
    throw 'Build Agent Office before starting it.'
}
# Discover the current packaged runtimes again at each sign-in after Store updates.
$runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object -Property Version -Descending | Select-Object -First 1
$codex = Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1
if ($codex) { $env:Path = (Join-Path $codex.InstallLocation 'app\resources') + ';' + $env:Path }
if ($runtime) { $env:Path = (Join-Path $runtime.InstallLocation 'dependencies\node\bin') + ';' + $env:Path }
$env:Path = (Join-Path $env:USERPROFILE '.local\bin') + ';' + $env:Path
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ($Install) {
    $link.TargetPath = (Get-Process -Id $PID).Path
    $link.WorkingDirectory = $root
    $link.Arguments = $arguments
    $link.Description = 'Start the local Agent Office dashboard at sign-in'
    $link.WindowStyle = 7
    $link.Save()
    Write-Output 'Agent Office startup enabled for this Windows account.'
}
Start-Process -FilePath $node -ArgumentList ('"' + $entry + '"') -WorkingDirectory $root -WindowStyle Hidden
