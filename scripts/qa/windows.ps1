#requires -Version 7.0
# Run with reviewed release artifacts in a NEW folder outside the build tree.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$Work
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Run this check on a clean Windows x64 runner.' }
$Installer = (Get-Item -LiteralPath $Installer).FullName
$Archive = (Get-Item -LiteralPath $Archive).FullName
if (-not [IO.Path]::IsPathFullyQualified($Work) -or (Test-Path -LiteralPath $Work)) {
    throw 'Choose a new, absolute work directory.'
}
$Work = (New-Item -ItemType Directory -Path $Work).FullName
$portable = Join-Path $Work 'Portable office'
[IO.Compression.ZipFile]::ExtractToDirectory($Archive, $portable)
$node = Join-Path $portable 'runtime\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Portable ZIP lacks its own runtime.' }

# Do not inherit tokens, proxies, runtime overrides, developer PATH or user home.
$process = [Diagnostics.ProcessStartInfo]::new()
$process.FileName = $node
$process.WorkingDirectory = $Work
$process.UseShellExecute = $false
$process.Environment.Clear()
foreach ($key in 'SystemRoot','windir','SystemDrive','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ComSpec','PROCESSOR_ARCHITECTURE') {
    $value = [Environment]::GetEnvironmentVariable($key)
    if ($value) { $process.Environment[$key] = $value }
}
$process.Environment['PATH'] = Join-Path $env:SystemRoot 'System32'
foreach ($key in 'USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','CODEX_HOME','CLAUDE_CONFIG_DIR','AGENT_OFFICE_DIR','XDG_DATA_HOME') {
    $process.Environment[$key] = (New-Item -ItemType Directory -Path (Join-Path $Work $key)).FullName
}
$process.Environment['TMP'] = $process.Environment['TEMP']
$process.Environment['HOME'] = $process.Environment['USERPROFILE']
$process.Environment['OPENCODE_DB'] = Join-Path $Work 'empty.sqlite'
$process.ArgumentList.Add((Join-Path $PSScriptRoot 'windows.mjs'))
$process.ArgumentList.Add($Installer)
$process.ArgumentList.Add($portable)
# Edge needs Windows' own user locations for process startup. It uses a fresh
# --user-data-dir and the packaged server only inherits the test profile.
$process.ArgumentList.Add($env:USERPROFILE)
$process.ArgumentList.Add($env:APPDATA)
foreach ($file in $Installer, $Archive) {
    Write-Output ("SHA256 {0} {1}" -f (Get-FileHash -LiteralPath $file).Hash, [IO.Path]::GetFileName($file))
}
$test = [Diagnostics.Process]::Start($process)
$test.WaitForExit()
if ($test.ExitCode -ne 0) { throw "Packaged Windows checks failed with exit code $($test.ExitCode)." }
