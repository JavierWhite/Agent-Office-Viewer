#requires -Version 5.1
# Shared by Windows guest QA and offline kit preparation. No file writes.
function Resolve-OfficeLocalDirectory([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:[\\/]' -or $Path.Substring(2).Contains(':')) {
        throw 'Choose an absolute, local Windows drive path.'
    }
    $full = [IO.Path]::GetFullPath($Path)
    $current = [IO.Path]::GetPathRoot($full)
    if ([IO.DriveInfo]::new($current).DriveType -ne 'Fixed') {
        throw 'Use a local fixed drive for staging.'
    }
    foreach ($part in $full.Substring($current.Length).Split('\')) {
        if (!$part) { continue }
        $current = [IO.Path]::Combine($current, $part)
        $attributes = [IO.File]::GetAttributes($current)
        if (($attributes -band [IO.FileAttributes]::ReparsePoint) -or
            !($attributes -band [IO.FileAttributes]::Directory)) {
            throw 'Use an existing local directory without links or junctions.'
        }
    }
    return $current
}

function Get-OfficeReleaseFile([string]$Source, [string]$Name) {
    $path = [IO.Path]::Combine($source, $Name)
    $attributes = [IO.File]::GetAttributes($path)
    if ($attributes -band ([IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::Directory)) {
        throw "Expected a regular file for $Name."
    }
    return $path
}

function Read-OfficeWindowsRelease {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$ReleaseDirectory,
        [string]$Version,
        [string]$ExpectedManifestSha256
    )
    $source = Resolve-OfficeLocalDirectory $ReleaseDirectory
    $manifest = Get-OfficeReleaseFile $source 'SHA256SUMS.txt'
    if ((Get-Item -LiteralPath $manifest).Length -gt 4096) { throw 'Unexpected manifest size.' }
    $manifestBytes = [IO.File]::ReadAllBytes($manifest)
    if ($ExpectedManifestSha256) {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $digest = [BitConverter]::ToString($sha.ComputeHash($manifestBytes)).Replace('-', '') }
        finally { $sha.Dispose() }
        if ($digest -ne $ExpectedManifestSha256) { throw 'Manifest differs from the approved digest.' }
    }
    $windows = [ordered]@{}
    $seen = @{}
    $contents = [Text.Encoding]::UTF8.GetString($manifestBytes).TrimStart([char]0xFEFF).TrimEnd([char[]]"`r`n")
    foreach ($line in ($contents -split '\r?\n')) {
        if ($line -cnotmatch '^([a-fA-F0-9]{64})  (Agent-Office-([0-9]+\.[0-9]+\.[0-9]+)-(windows-x64-(?:Setup\.exe|Portable\.zip)|ubuntu-x64\.tar\.gz))$') {
            throw 'Malformed or unrecognized release manifest entry.'
        }
        $digest, $name, $number, $platform = $Matches[1], $Matches[2], $Matches[3], $Matches[4]
        if (!$Version) { $Version = $number }
        if ($number -cne $Version) { throw 'Mismatched release versions.' }
        if ($seen.ContainsKey($name)) { throw 'Duplicate release manifest entry.' }
        $seen[$name] = $true
        if ($platform -eq 'ubuntu-x64.tar.gz') { continue }
        $file = Get-OfficeReleaseFile $source $name
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest) {
            throw "Digest mismatch for $name."
        }
        $windows[$name] = $digest.ToLowerInvariant()
    }
    if ($windows.Count -ne 2) { throw 'Expected both the Windows installer and the portable ZIP.' }
    return [PSCustomObject]@{ Directory = $source; Version = $Version; Hashes = $windows }
}
