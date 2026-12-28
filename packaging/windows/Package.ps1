#requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$RuntimeArchive,
    [Parameter(Mandatory)][string]$Output,
    [ValidateNotNull()][scriptblock]$Signer,
    [ValidateNotNullOrEmpty()][string]$ExpectedPublisher
)
$ErrorActionPreference = 'Stop'
$signing = @{}
if ($PSBoundParameters.ContainsKey('Signer') -or $PSBoundParameters.ContainsKey('ExpectedPublisher')) {
    if (-not $Signer -or [string]::IsNullOrWhiteSpace($ExpectedPublisher)) { throw 'Supply both Signer and ExpectedPublisher.' }
    $signing = @{ Signer = $Signer; ExpectedPublisher = $ExpectedPublisher }
}
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$archive = (Resolve-Path -LiteralPath $RuntimeArchive).Path
if ((Get-FileHash -LiteralPath $archive).Hash -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') {
    throw 'Expected the official Node.js 24.24.0 Windows x64 archive.'
}
if (-not $IsWindows -or -not [IO.Path]::IsPathFullyQualified($Output) -or (Test-Path -LiteralPath $Output) -or
    [IO.Path]::GetFullPath($Output).StartsWith($repo + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Build on Windows into a new, absolute output directory outside the checkout.'
}
$version = (Get-Content -Raw "$repo/package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version.' }
foreach ($audit in @('source','build')) {
    if ($audit -eq 'build') { node "$repo/scripts/audit.mjs" --build }
    else { node "$repo/scripts/audit.mjs" }
    if ($LASTEXITCODE) { throw 'Privacy checks failed.' }
}
$stage = (New-Item -ItemType Directory -Path "$Output/stage").FullName
node "$repo/scripts/package-files.mjs" $stage
if ($LASTEXITCODE) { throw 'Package staging failed.' }
$runtime = (New-Item -ItemType Directory -Path "$stage/runtime").FullName
$inputZip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($name in 'node.exe','LICENSE') {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($inputZip.GetEntry("node-v24.24.0-win-x64/$name"), "$runtime\$name")
    }
} finally { $inputZip.Dispose() }
$signature = Get-AuthenticodeSignature -LiteralPath "$runtime\node.exe"
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=OpenJS Foundation,') {
    throw 'Invalid Windows Node.js signature.'
}
$prefix = "$Output\Agent-Office-$version-windows-x64"
$zip = "$prefix-Portable.zip"
$installer = "$prefix-Setup.exe"
& "$PSScriptRoot/Build.ps1" @signing -Mode Launcher -Output "$stage\Agent Office.exe"
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
& "$PSScriptRoot/Build.ps1" @signing -Mode Installer -Archive $zip -Output $installer
$verify = Start-Process -FilePath $installer -ArgumentList '/verify' -WindowStyle Hidden -PassThru -Wait
if ($verify.ExitCode -ne 0) { throw 'The embedded archive failed verification.' }
$checks = foreach ($path in $installer,$zip) {
    (Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($path)
}
[IO.File]::WriteAllText("$Output\SHA256SUMS.txt", ($checks -join [char]10) + [char]10)
$checks
