# Windows x64, .NET Framework 4.8, PowerShell 7 (build time only).
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Launcher','Installer')][string] $Mode,
    [Parameter(Mandatory)][string] $Output,
    [string] $Archive,
    [ValidateNotNull()][scriptblock] $Signer,
    [ValidateNotNullOrEmpty()][string] $ExpectedPublisher
)

$ErrorActionPreference = 'Stop'
if ($PSBoundParameters.ContainsKey('Signer') -or $PSBoundParameters.ContainsKey('ExpectedPublisher')) {
    if (-not $Signer -or [string]::IsNullOrWhiteSpace($ExpectedPublisher)) { throw 'Supply both Signer and ExpectedPublisher.' }
}
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework x64 compiler is required.' }
if (-not [IO.Path]::IsPathFullyQualified($Output) -or (Test-Path -LiteralPath $Output)) {
    throw 'Choose a new absolute executable output path.'
}
$Output = [IO.Path]::GetFullPath($Output)
$repo = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path
$version = (Get-Content -LiteralPath "$repo/package.json" -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a three-part application version.' }
$temp = [IO.Path]::Combine([IO.Path]::GetDirectoryName($Output), 'compile-' + [Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($temp) | Out-Null

function New-OfficeIcon {
    # Read the existing pixel sprite, keeping the executable and browser icons identical.
    Add-Type -AssemblyName System.Drawing
    $brand = [IO.File]::ReadAllText("$repo/src/components/Brand.tsx")
    $rows = [regex]::Matches($brand, "'([.#WoOYb]{20})'") | ForEach-Object { $_.Groups[1].Value }
    if ($rows.Count -ne 19) { throw 'Unexpected brand sprite.' }
    $colors = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $colors.Add('#','#191d29')
    $colors.Add('o','#fd7344')
    $colors.Add('O','#ed992f')
    $colors.Add('Y','#ffdc50')
    $colors.Add('W','#fffce0')
    $colors.Add('b','#393340')
    $image = [Drawing.Bitmap]::new(64,64)
    $canvas = [Drawing.Graphics]::FromImage($image)
    try {
        foreach ($key in $colors.Keys) {
            $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($colors[$key]))
            try {
                for ($y=0; $y -lt 19; $y++) {
                    for ($x=0; $x -lt 20; $x++) {
                        if ([string]$rows[$y][$x] -ceq $key) { $canvas.FillRectangle($brush,2+3*$x,3+3*$y,3,3) }
                    }
                }
            } finally { $brush.Dispose() }
        }
        $png = [IO.MemoryStream]::new()
        $image.Save($png,[Drawing.Imaging.ImageFormat]::Png)
        $writer = [IO.BinaryWriter]::new([IO.File]::Create("$temp\app.ico"))
        try {
            $writer.Write([byte[]]@(0,0,1,0,1,0,64,64,0,0,1,0,32,0))
            $writer.Write([int]$png.Length)
            $writer.Write([int]22)
            $writer.Write($png.ToArray())
        } finally { $writer.Dispose(); $png.Dispose() }
    } finally { $canvas.Dispose(); $image.Dispose() }
}

function Invoke-OfficeCompiler([string]$Name, [string]$Target, [string[]]$Resources) {
    $parameters = @('/nologo','/target:winexe','/platform:x64','/optimize+','/debug-','/codepage:65001',
        '/warnaserror+',"/out:$Target","/win32icon:$temp\app.ico","/define:$Name",
        '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.IO.Compression.dll',
        '/r:Microsoft.CSharp.dll', "$temp\Version.cs", "$PSScriptRoot\Common.cs")
    $parameters += $Resources
    if ($Name -eq 'LAUNCH') {
        $parameters += @("$PSScriptRoot\Launcher.cs", "$PSScriptRoot\ServerLifetime.cs")
    } else {
        $parameters += "$PSScriptRoot\Setup.cs"
    }
    & $compiler @parameters
    if ($LASTEXITCODE -ne 0) { throw "Compilation failed for $Name." }
    # Sign each binary before hashing the ZIP or embedding the uninstaller.
    # Only a release operator can provide a signer. No credentials in this project.
    if ($Signer) {
        & $Signer $Target
        $signature = Get-AuthenticodeSignature -LiteralPath $Target
        if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or
            $signature.SignerCertificate.Subject -cne $ExpectedPublisher -or -not $signature.TimeStamperCertificate) {
            throw "Missing or invalid timestamped publisher signature for $Name."
        }
    }
}

try {
    New-OfficeIcon
    $metadata = @"
using System.Reflection;
[assembly: AssemblyTitle("Agent Office")]
[assembly: AssemblyProduct("Agent Office")]
[assembly: AssemblyVersion("$version")]
[assembly: AssemblyInformationalVersion("$version")]
"@
    [IO.File]::WriteAllText("$temp\Version.cs", $metadata)
    if ($Mode -eq 'Launcher') {
        Invoke-OfficeCompiler LAUNCH $Output @()
    } else {
        $zipPath = (Resolve-Path -LiteralPath $Archive).Path
        if ($zipPath.Contains(',')) { throw 'Move the build archive to a path without commas.' }
        $inventory = [Collections.Generic.List[string]]::new()
        $inventory.Add((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash)
        $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
        try {
            foreach ($item in $zip.Entries) {
                if ($item.FullName.EndsWith('/')) { continue }
                if ($item.FullName -match '[\x00-\x1f]') { throw 'Invalid package entry.' }
                $data = $item.Open()
                try {
                    $inventory.Add((Get-FileHash -InputStream $data -Algorithm SHA256).Hash + ' ' + $item.FullName)
                } finally { $data.Dispose() }
            }
        } finally { $zip.Dispose() }
        [IO.File]::WriteAllLines("$temp\hashes", $inventory)
        Invoke-OfficeCompiler UNINSTALL "$temp\remove.exe" @("/resource:$temp\hashes,hashes")
        Invoke-OfficeCompiler INSTALL $Output @("/resource:$temp\hashes,hashes","/resource:$zipPath,payload","/resource:$temp\remove.exe,remover")
    }
} finally {
    foreach ($name in 'Version.cs','app.ico','hashes','remove.exe') {
        [IO.File]::Delete([IO.Path]::Combine($temp,$name))
    }
    [IO.Directory]::Delete($temp,$false)
}
