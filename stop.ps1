<#
.SYNOPSIS
Stop tracked SkillSocial processes started by start.ps1 after verifying executable identity, start time, and project ownership.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$PidFile = Join-Path $RepoRoot ".run\pids.json"

if (-not (Test-Path -LiteralPath $PidFile)) {
    Write-Host "No tracked processes found ($PidFile does not exist)."
    exit 0
}

$state = Get-Content -LiteralPath $PidFile -Raw -Encoding UTF8 | ConvertFrom-Json
$refusedAny = $false

foreach ($entry in $state.processes) {
    $procId = [int]$entry.pid
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if (-not $proc) {
        Write-Host "[SKIP] $($entry.name) (PID $procId already exited)"
        continue
    }

    $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if (-not $cim) {
        Write-Warning "[REFUSED] $($entry.name) (PID $procId): unable to inspect Win32_Process metadata."
        $refusedAny = $true
        continue
    }

    # 1. Verify executable / process name
    if ($entry.processName -and ($proc.ProcessName -ine $entry.processName)) {
        Write-Warning "[REFUSED] $($entry.name) (PID $procId): processName mismatch (expected '$($entry.processName)', got '$($proc.ProcessName)')."
        $refusedAny = $true
        continue
    }

    # 2. Verify creation/start time within 2 seconds
    if ($entry.startTimeUtc) {
        $expectedStart = [DateTimeOffset]::Parse($entry.startTimeUtc).UtcDateTime
        $actualStart = $proc.StartTime.ToUniversalTime()
        if ([Math]::Abs(($actualStart - $expectedStart).TotalSeconds) -gt 2.0) {
            Write-Warning "[REFUSED] $($entry.name) (PID $procId): startTime mismatch (possible PID reuse)."
            $refusedAny = $true
            continue
        }
    }

    # 3. Verify project ownership in CommandLine (never terminate unrelated processes)
    $cmdLine = [string]$cim.CommandLine
    $marker = [string]$entry.expectedMarker
    $hasMarker = (-not [string]::IsNullOrWhiteSpace($marker)) -and $cmdLine.Contains($marker)
    $hasRepo = $cmdLine.Contains($RepoRoot)
    if (-not ($hasMarker -or $hasRepo)) {
        Write-Warning "[REFUSED] $($entry.name) (PID $procId): command line does not match this repository."
        $refusedAny = $true
        continue
    }

    # Stop verified direct child processes belonging to this repo first
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$procId" -ErrorAction SilentlyContinue
    foreach ($child in $children) {
        $cCmd = [string]$child.CommandLine
        if ($cCmd.Contains($RepoRoot) -or ($marker -and $cCmd.Contains($marker))) {
            Stop-Process -Id ([int]$child.ProcessId) -Force -ErrorAction SilentlyContinue
        }
    }

    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    Write-Host "[STOPPED] $($entry.name) (PID $procId)"
}

if ($refusedAny) {
    throw "One or more PIDs could not be verified as SkillSocial processes and were left running. Inspect $PidFile manually."
}

Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
Write-Host "All verified SkillSocial services stopped (PostgreSQL left running)."
