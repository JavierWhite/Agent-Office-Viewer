#requires -Version 7.0
# Compile the installer with isolated shell directories and an in-memory registry.
# Optional trusted staging folder enables real .lnk launches in /smoke mode.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Work, [string]$LauncherDirectory)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [IO.Path]::IsPathFullyQualified($Work) -or (Test-Path -LiteralPath $Work)) {
    throw 'Choose a fresh absolute Windows test folder.'
}
$Work = (New-Item -ItemType Directory -Path $Work).FullName
$src = (Resolve-Path "$PSScriptRoot/../../packaging/windows").Path
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$setup = Get-Content "$src\Setup.cs" -Raw
if ($setup -match 'Microsoft\.Win32\.Registry|System\.Environment|RegistryKey|DllImport' -or
    $setup -notmatch 'Registry.CurrentUser' -or $setup -notmatch 'Environment.GetFolderPath') {
    throw 'Review shell isolation before running the installer tests.'
}
$sample = 'Agent Office.exe','runtime/node.exe','server/start.ts','package.json','LICENSE','dist/index.html'
$hashes = foreach ($name in $sample) {
    $file = Join-Path "$Work/sample" $name
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file)) | Out-Null
    [IO.File]::WriteAllText($file,"Test file $name")
    (Get-FileHash -LiteralPath $file).Hash + ' ' + $name
}
[IO.Compression.ZipFile]::CreateFromDirectory("$Work/sample","$Work/payload")
$lines = @((Get-FileHash -LiteralPath "$Work/payload").Hash) + $hashes
[IO.File]::WriteAllLines("$Work/hashes",$lines)
[IO.File]::WriteAllText("$Work/remover","Test uninstaller")
& $compiler /nologo /target:exe /platform:x64 /warnaserror+ /define:INSTALL /main:ShortcutChecks /codepage:65001 "/out:$Work\Check.exe" /r:System.IO.Compression.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll "/resource:$Work\hashes,hashes" "/resource:$Work\payload,payload" "/resource:$Work\remover,remover" "$src\Common.cs" "$src\Setup.cs" "$PSScriptRoot\ShortcutChecks.cs"
if ($LASTEXITCODE) { throw 'Compilation failed.' }
$arguments = @()
if ($LauncherDirectory) { $arguments += (Resolve-Path -LiteralPath $LauncherDirectory).Path }
& "$Work/Check.exe" @arguments
if ($LASTEXITCODE) { throw 'Shortcut regression check failed.' }
$remove = "$Work\sample\Uninstall Agent Office.exe"
& $compiler /nologo /target:exe /platform:x64 /warnaserror+ /define:UNINSTALL /main:ShortcutChecks /codepage:65001 "/out:$remove" /r:System.IO.Compression.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll "/resource:$Work\hashes,hashes" "$src\Common.cs" "$src\Setup.cs" "$PSScriptRoot\ShortcutChecks.cs"
if ($LASTEXITCODE) { throw 'Uninstaller check compilation failed.' }
$info = [Diagnostics.ProcessStartInfo]::new($remove)
$info.WorkingDirectory = "$Work\sample"
$info.UseShellExecute = $false
$info.Environment['TEMP'] = $info.Environment['TMP'] = $Work
$process = [Diagnostics.Process]::Start($info)
$process.WaitForExit()
if ($process.ExitCode -ne 0) { throw 'Self-removal failed.' }
