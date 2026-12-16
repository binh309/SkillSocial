<#
.SYNOPSIS
Verify PostgreSQL, AI Service, Backend, and Frontend health, connectivity, and expected AI mode.

.PARAMETER ExpectedMode
Expected AI mode: 'any' (default), 'real', or 'mock'.
#>
[CmdletBinding()]
param(
    [ValidateSet("any", "real", "mock")]
    [string]$ExpectedMode = "any"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$allHealthy = $true

function Test-TcpPort {
    param([string]$TargetHost = "127.0.0.1", [int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(1500, $false)) {
            return $false
        }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

if (Test-TcpPort -TargetHost "127.0.0.1" -Port 5432) {
    Write-Host "[OK] PostgreSQL (127.0.0.1:5432): UP"
} else {
    Write-Host "[FAIL] PostgreSQL (127.0.0.1:5432): DOWN"
    $allHealthy = $false
}

try {
    $aiResp = Invoke-WebRequest -Uri "http://127.0.0.1:8000/v1/health" -UseBasicParsing -TimeoutSec 3
    $aiJson = $aiResp.Content | ConvertFrom-Json
    if ($aiJson.status -ne "ok") {
        Write-Host "[FAIL] AI Service (8000): degraded status=$($aiJson.status)"
        $allHealthy = $false
    } elseif ($ExpectedMode -ne "any" -and $aiJson.mode -ne $ExpectedMode) {
        Write-Host "[FAIL] AI Service (8000): mode mismatch (expected=$ExpectedMode, actual=$($aiJson.mode))"
        $allHealthy = $false
    } elseif ($ExpectedMode -eq "real" -and (-not $aiJson.gpuAvailable)) {
        Write-Host "[FAIL] AI Service (8000): ExpectedMode=real requires gpuAvailable=true, got false"
        $allHealthy = $false
    } else {
        Write-Host "[OK] AI Service (8000): HTTP $($aiResp.StatusCode) | status=$($aiJson.status) | mode=$($aiJson.mode) | gpu=$($aiJson.gpuAvailable) | device=$($aiJson.deviceName)"
    }
} catch {
    Write-Host "[FAIL] AI Service (8000): DOWN ($($_.Exception.Message))"
    $allHealthy = $false
}

try {
    $beResp = Invoke-WebRequest -Uri "http://127.0.0.1:3000/it4788/ai-jobs/health" -UseBasicParsing -TimeoutSec 3
    $beJson = $beResp.Content | ConvertFrom-Json
    $modeOk = $true
    if ($ExpectedMode -eq "mock" -and ($beJson.mode -notin @("CONFIGURED_MOCK", "FALLBACK_MOCK"))) {
        $modeOk = $false
    } elseif ($ExpectedMode -eq "real" -and ($beJson.mode -notlike "REAL_*")) {
        $modeOk = $false
    }

    if (-not $beJson.backendOnline -or -not $beJson.aiServiceReachable -or ($beJson.workerState -in @("OFFLINE", "ERROR"))) {
        Write-Host "[FAIL] Backend (3000): degraded/disconnected (online=$($beJson.backendOnline), aiReachable=$($beJson.aiServiceReachable), worker=$($beJson.workerState), mode=$($beJson.mode))"
        $allHealthy = $false
    } elseif (-not $modeOk) {
        Write-Host "[FAIL] Backend (3000): mode mismatch (expected=$ExpectedMode, backendMode=$($beJson.mode))"
        $allHealthy = $false
    } else {
        Write-Host "[OK] Backend (3000): HTTP $($beResp.StatusCode) | aiReachable=$($beJson.aiServiceReachable) | mode=$($beJson.mode) | worker=$($beJson.workerState)"
    }
} catch {
    Write-Host "[FAIL] Backend (3000): DOWN ($($_.Exception.Message))"
    $allHealthy = $false
}

try {
    $feResp = Invoke-WebRequest -Uri "http://127.0.0.1:5173" -UseBasicParsing -TimeoutSec 3
    if ($feResp.StatusCode -eq 200) {
        Write-Host "[OK] Frontend (5173): HTTP $($feResp.StatusCode)"
    } else {
        Write-Host "[FAIL] Frontend (5173): HTTP $($feResp.StatusCode)"
        $allHealthy = $false
    }
} catch {
    Write-Host "[FAIL] Frontend (5173): DOWN ($($_.Exception.Message))"
    $allHealthy = $false
}

if (-not $allHealthy) {
    exit 1
}
exit 0
