#requires -Version 7.0
# Inside Windows Sandbox only, with reviewed release artifacts and a NEW work folder.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$Work,
    [ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedManifestSha256
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Use Windows Sandbox on Windows x64.' }
. (Join-Path $PSScriptRoot '../../packaging/windows/ReleaseInputs.ps1')
foreach ($path in $Installer, $Archive, $Work) {
    if ($path -notmatch '^[A-Za-z]:[\\/]' -or $path.Substring(2).Contains(':')) {
        throw 'Use absolute paths on a local guest drive.'
    }
}
$Installer = [IO.Path]::GetFullPath($Installer)
$Archive = [IO.Path]::GetFullPath($Archive)
$release = Read-OfficeWindowsRelease -ReleaseDirectory ([IO.Path]::GetDirectoryName($Installer)) -ExpectedManifestSha256 $ExpectedManifestSha256
$base = Join-Path $release.Directory ("Agent-Office-" + $release.Version + "-windows-x64")
if ($Installer -ine ($base + '-Setup.exe') -or $Archive -ine ($base + '-Portable.zip')) {
    throw 'Use the matching Setup and Portable files beside the reviewed SHA256SUMS.txt.'
}
$Work = [IO.Path]::GetFullPath($Work).TrimEnd('\')
$parent = Resolve-OfficeLocalDirectory ([IO.Path]::GetDirectoryName($Work))
if ((Test-Path -LiteralPath $Work) -or $Work -match '[. ]$' -or $parent -eq $release.Directory) {
    throw 'Choose an unused guest work directory separate from the release folder.'
}
$Work = [IO.Directory]::CreateDirectory($Work).FullName
# Execute only guest-local copies. Recheck them against the digests read
# above before extraction or launch.
foreach ($name in $release.Hashes.Keys) {
    $target = Join-Path $Work $name
    [IO.File]::Copy((Get-OfficeReleaseFile $release.Directory $name), $target, $false)
    $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
    if ($hash -ne $release.Hashes[$name]) { throw 'Guest copy does not match the reviewed digest.' }
    Write-Output ("SHA256 {0} {1}" -f $hash, $name)
}
$Installer = Join-Path $Work ([IO.Path]::GetFileName($Installer))
$Archive = Join-Path $Work ([IO.Path]::GetFileName($Archive))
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
$test = [Diagnostics.Process]::Start($process)
$test.WaitForExit()
if ($test.ExitCode -ne 0) { throw "Packaged Windows checks failed with exit code $($test.ExitCode)." }
