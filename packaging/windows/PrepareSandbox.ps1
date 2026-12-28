#requires -Version 5.1
# Use a trusted release manifest. A matching digest verifies bytes, not publisher identity.
# Keep the kit outside the public checkout. The host-only .wsb contains a local path.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ReleaseDirectory,
    [Parameter(Mandatory)][string]$Output,
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')][string]$Version,
    [ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedManifestSha256
)
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'ReleaseInputs.ps1')

$source = Resolve-OfficeLocalDirectory $ReleaseDirectory
$Output = $Output.TrimEnd('\', '/')
$parent = Resolve-OfficeLocalDirectory ([IO.Path]::GetDirectoryName($Output))
$leaf = [IO.Path]::GetFileName($Output)
if (!$leaf -or $leaf -match '[. ]$|[:%]|^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)' -or $parent.Contains('%')) {
    throw 'Choose a new output folder without environment variable references.'
}
$Output = [IO.Path]::Combine($parent, $leaf)
$checkout = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot, '..', '..')).TrimEnd('\')
if ($Output.StartsWith($checkout + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the Sandbox kit outside the source checkout.'
}
if (Test-Path -LiteralPath $Output) { throw 'The output folder must be new.' }

$verified = Read-OfficeWindowsRelease -ReleaseDirectory $source -Version $Version -ExpectedManifestSha256 $ExpectedManifestSha256
$Version = $verified.Version
$windows = $verified.Hashes

# Construct a single read-only mapping. There is no guest startup command.
[xml]$config = @'
<Configuration>
  <VGpu>Disable</VGpu>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <AudioInput>Disable</AudioInput>
  <VideoInput>Disable</VideoInput>
  <PrinterRedirection>Disable</PrinterRedirection>
  <MappedFolders>
    <MappedFolder>
      <HostFolder />
      <SandboxFolder>C:\Release</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
</Configuration>
'@
$config.SelectSingleNode('/Configuration/MappedFolders/MappedFolder/HostFolder').InnerText = [IO.Path]::Combine($Output, 'Release')

# Publish only a complete kit. Never share the original build directory.
$stage = [IO.Path]::Combine($parent, 'OfficeQA-' + [Guid]::NewGuid().ToString('N'))
$payload = [IO.Path]::Combine($stage, 'Release')
[IO.Directory]::CreateDirectory($payload) | Out-Null
$checks = foreach ($name in $windows.Keys) {
    $destination = [IO.Path]::Combine($payload, $name)
    [IO.File]::Copy((Get-OfficeReleaseFile $source $name), $destination, $false)
    if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $windows[$name]) {
        throw "Staged digest mismatch for $name."
    }
    $windows[$name] + '  ' + $name
}
[IO.File]::WriteAllLines([IO.Path]::Combine($payload, 'SHA256SUMS.txt'), [string[]]$checks, [Text.Encoding]::ASCII)
$config.Save([IO.Path]::Combine($stage, 'Offline.wsb'))
[IO.Directory]::Move($stage, $Output)
Write-Output "Prepared Agent Office $Version. No VM or installer was started."
Write-Output 'On a supported Windows edition review the read-only mapping before opening Offline.wsb.'
Write-Output 'Copy the three files to guest storage and verify both hashes inside the guest before testing.'
