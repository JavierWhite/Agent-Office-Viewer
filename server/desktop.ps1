#requires -Version 7.0
<#
.SYNOPSIS
Open the built Agent Office site in an existing Edge or Chrome app window.
.DESCRIPTION
Reuses the local server or starts server/start.ts in the background. No startup
registration. Use -DryRun to check the prerequisites and loopback page only.
#>
[CmdletBinding()]
param(
    [ValidateSet('Auto', 'Edge', 'Chrome')]
    [string] $Browser = 'Auto',
    [ValidatePattern('\A[a-z0-9][a-z0-9-]{0,47}\z')]
    [string] $Portrait,
    [ValidateSet('team', 'summer', 'suit', 'studio', 'dress', 'cosplay')]
    [string] $Outfit,
    [switch] $DryRun
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) {
    throw 'This launcher requires Windows. On other systems run node server/start.ts from the project root.'
}

$root = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $PSScriptRoot 'start.ts'
$index = Join-Path $root 'dist\index.html'
if (-not (Test-Path -LiteralPath $index -PathType Leaf)) {
    throw 'Missing dist/index.html. Run pnpm build first.'
}
if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Missing server/start.ts.' }
$page = [IO.File]::ReadAllText($index)
if (-not $page.Contains('<title>Agent Office</title>')) { throw 'Unexpected build. Run pnpm build first.' }

$port = $env:AGENT_OFFICE_PORT
if ([string]::IsNullOrEmpty($port)) { $port = '5180' }
if ($port -notmatch '\A[1-9][0-9]{0,4}\z' -or [int]$port -gt 65535) {
    throw 'AGENT_OFFICE_PORT must be a decimal port from 1 to 65535.'
}
$url = "http://127.0.0.1:$port/"
$destination = $url
if ($Portrait) {
    $slug = $Portrait.ToLowerInvariant()
    $profiles = Get-Content -Raw -LiteralPath (Join-Path $root 'src/data/pixelProfiles.json') | ConvertFrom-Json
    $study = $profiles | Where-Object { $_.id -ceq $slug }
    if (-not $study) {
        throw 'Choose an active portrait from the character registry.'
    }
    $destination += "?portrait=$slug"
    if ($Outfit) {
        # Match withWardrobe in src/engine/identity.ts so a requested look never silently becomes Suit.
        $looks = @('team', 'suit')
        $looks += if ($study.male) { 'studio' } else { 'dress' }
        if ($slug -eq 'luna') { $looks += 'summer' }
        $costumes = Get-Content -Raw -LiteralPath (Join-Path $root 'src/data/cosplay.json') | ConvertFrom-Json -AsHashtable
        if ($costumes.Contains($slug)) { $looks += 'cosplay' }
        if ($Outfit -notin $looks) { throw "For $slug choose -Outfit $($looks -join ', ')." }
        $destination += '&outfit=' + $Outfit.ToLowerInvariant()
    }
} elseif ($Outfit) {
    throw 'Choose a portrait when specifying an outfit.'
}

# Limit discovery to conventional browser locations. Don't accept arbitrary
# executables, switches or URLs from the caller.
$browsers = [ordered]@{
    Edge = 'Microsoft\Edge\Application\msedge.exe'
    Chrome = 'Google\Chrome\Application\chrome.exe'
}
$exe = $null
foreach ($name in $browsers.Keys) {
    if ($Browser -ne 'Auto' -and $Browser -ne $name) { continue }
    foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
        if (-not $base) { continue }
        $candidate = Join-Path $base $browsers[$name]
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $exe = $candidate
            break
        }
    }
    if ($exe) { break }
}
if (-not $exe) { throw "No matching Edge or Chrome installation. Run node server/start.ts and open $destination manually." }

function Test-AgentOfficePage {
    # Never follow redirects, contact a proxy, or request a feed or project.
    try {
        $response = $client.GetAsync($url).GetAwaiter().GetResult()
    } catch {
        $cause = $_.Exception.GetBaseException()
        if ($cause -is [Net.Sockets.SocketException] -and $cause.SocketErrorCode -eq 'ConnectionRefused') {
            return $false
        }
        throw "Unable to verify the service at $url. Check the local port."
    }
    try {
        if ([int]$response.StatusCode -ne 200 -or
            -not $response.Headers.Contains('Content-Security-Policy') -or
            $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() -cne $page) {
            throw "A different service or build is using $url. Close it or select another AGENT_OFFICE_PORT."
        }
        return $true
    } finally {
        $response.Dispose()
    }
}

$handler = [Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $false
$handler.AllowAutoRedirect = $false
$client = [Net.Http.HttpClient]::new($handler)
$client.Timeout = [TimeSpan]::FromSeconds(3)
$client.MaxResponseContentBufferSize = 65536
try {
    $running = Test-AgentOfficePage
    if (-not $running) {
        $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $node -or [Diagnostics.FileVersionInfo]::GetVersionInfo($node.Source).ProductMajorPart -lt 24) {
            throw 'Install Node.js 24 or newer on PATH before starting the local server.'
        }
    }
    if ($DryRun) {
        $plan = if ($running) { 'reuse the matching server' } else { 'start the local Node server' }
        Write-Output "Dry run passed. Would $plan and open $destination in $name. No processes started."
        return
    }
    if (-not $running) {
        $server = Start-Process -FilePath $node.Source -ArgumentList ('"' + $entry + '"') -WorkingDirectory $root -WindowStyle Hidden -PassThru
        $deadline = [DateTime]::UtcNow.AddSeconds(12)
        do {
            Start-Sleep -Milliseconds 200
            $running = Test-AgentOfficePage
        } until ($running -or $server.HasExited -or [DateTime]::UtcNow -gt $deadline)
        if (-not $running) { throw 'Server startup failed. Run node server/start.ts in a terminal to see the error.' }
    }
} finally {
    $client.Dispose()
}

Start-Process -FilePath $exe -ArgumentList "--app=$destination"
Write-Output "Requested an Agent Office window at $destination. Closing the window leaves the local server running."
