<#
.SYNOPSIS
Start AI Service, Backend, and Frontend in dependency order on Windows.

.PARAMETER Mode
AI runtime mode: 'real' (default, enforces CUDA + TCPFormer without silent fallback) or 'mock'.

.PARAMETER FrontendDev
Use Vite dev server instead of 'vite preview' for the frontend.
#>
[CmdletBinding()]
param(
    [ValidateSet("real", "mock")]
    [string]$Mode = "real",
    [switch]$FrontendDev
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$AiDir = Join-Path $RepoRoot "ai-service"
$RunDir = Join-Path $RepoRoot ".run"
$PidFile = Join-Path $RunDir "pids.json"
$ModelInstaller = Join-Path $RepoRoot "scripts\install-ai-models.ps1"

function Test-TcpPort {
    param([string]$TargetHost = "127.0.0.1", [int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(1000, $false)) {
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

function Wait-ForHttp {
    param([string]$Url, [int]$TimeoutSec = 30)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300) {
                return $true
            }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    return $false
}

function Get-ProcessMetadata {
    param(
        [string]$ServiceName,
        [int]$ProcId,
        [int]$Port,
        [string]$ExpectedMarker
    )
    $proc = Get-Process -Id $ProcId -ErrorAction Stop
    $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcId" -ErrorAction Stop
    return @{
        name = $ServiceName
        pid = $ProcId
        port = $Port
        processName = $proc.ProcessName
        executablePath = $cim.ExecutablePath
        startTimeUtc = $proc.StartTime.ToUniversalTime().ToString("o")
        commandLine = $cim.CommandLine
        expectedMarker = $ExpectedMarker
    }
}

function Stop-LaunchedProcesses {
    param([array]$Launched)
    foreach ($entry in $Launched) {
        $procId = [int]$entry.pid
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if (-not $proc) { continue }
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
        if ($cim -and $cim.CommandLine -and $cim.CommandLine.Contains($entry.expectedMarker)) {
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        }
    }
}

if (-not (Test-TcpPort -TargetHost "127.0.0.1" -Port 5432)) {
    throw "PostgreSQL is not reachable on 127.0.0.1:5432. Start PostgreSQL first."
}

foreach ($portCheck in @(@{ Port = 8000; Name = "AI Service" }, @{ Port = 3000; Name = "Backend" }, @{ Port = 5173; Name = "Frontend" })) {
    if (Test-TcpPort -TargetHost "127.0.0.1" -Port $portCheck.Port) {
        throw "Port $($portCheck.Port) ($($portCheck.Name)) is already in use. Stop the existing service (or run .\stop.ps1) before starting."
    }
}

$AiPython = Join-Path $AiDir ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $AiPython)) {
    throw "Missing ai-service/.venv. Run .\setup.ps1 -Mode $Mode first."
}

$NodeCmd = Get-Command "node" -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    throw "Node.js ('node') is required on PATH."
}
$NodeExe = $NodeCmd.Source

if ($Mode -eq "real") {
    & $AiPython -c "import torch; assert torch.cuda.is_available()" 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw "Real mode requires CUDA, but torch.cuda.is_available() is False. Refusing to silently fall back to mock or CPU."
    }
    & powershell -NoProfile -ExecutionPolicy Bypass -File $ModelInstaller -CheckOnly
    if ($LASTEXITCODE -ne 0) {
        throw "Real mode model verification failed. Run .\scripts\install-ai-models.ps1 first."
    }
}

$BackendMain = Join-Path $BackendDir "dist\src\main.js"
if (-not (Test-Path -LiteralPath $BackendMain)) {
    throw "Backend build artifact missing ($BackendMain). Run 'npm run build' in backend/ or .\setup.ps1."
}

$ViteBin = Join-Path $FrontendDir "node_modules\vite\bin\vite.js"
if (-not (Test-Path -LiteralPath $ViteBin)) {
    throw "Frontend Vite binary missing ($ViteBin). Run 'npm ci' in frontend/ or .\setup.ps1."
}
if (-not $FrontendDev -and -not (Test-Path -LiteralPath (Join-Path $FrontendDir "dist\index.html"))) {
    throw "Frontend build artifact missing (frontend/dist/index.html). Run 'npm run build' in frontend/ or use -FrontendDev."
}

if (-not (Test-Path -LiteralPath $RunDir)) {
    New-Item -ItemType Directory -Path $RunDir -Force | Out-Null
}

$launched = @()

try {
    # 1. Start AI Service
    $aiLogOut = Join-Path $RunDir "ai-service.out.log"
    $aiLogErr = Join-Path $RunDir "ai-service.err.log"
    $prevAiMode = $env:AI_MODE
    $prevAiDevice = $env:AI_DEVICE
    $prevPose3d = $env:POSE3D_BACKEND
    try {
        $env:AI_MODE = $Mode
        $env:AI_DEVICE = if ($Mode -eq "real") { "cuda" } else { "cpu" }
        $env:POSE3D_BACKEND = if ($Mode -eq "real") { "tcpformer" } else { "auto" }

        $aiProc = Start-Process -FilePath $AiPython `
            -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000") `
            -WorkingDirectory $AiDir `
            -RedirectStandardOutput $aiLogOut `
            -RedirectStandardError $aiLogErr `
            -PassThru `
            -WindowStyle Hidden
    } finally {
        $env:AI_MODE = $prevAiMode
        $env:AI_DEVICE = $prevAiDevice
        $env:POSE3D_BACKEND = $prevPose3d
    }

    if (-not (Wait-ForHttp -Url "http://127.0.0.1:8000/v1/health" -TimeoutSec 30)) {
        Stop-Process -Id $aiProc.Id -Force -ErrorAction SilentlyContinue
        throw "AI Service failed to become healthy on port 8000. Check $aiLogErr"
    }
    $launched += (Get-ProcessMetadata -ServiceName "ai-service" -ProcId $aiProc.Id -Port 8000 -ExpectedMarker "uvicorn app.main:app")
    Write-Host "[OK] AI Service started (PID $($aiProc.Id), mode=$Mode)"

    # 2. Start Backend (compiled production entrypoint directly via node)
    $beLogOut = Join-Path $RunDir "backend.out.log"
    $beLogErr = Join-Path $RunDir "backend.err.log"
    $beProc = Start-Process -FilePath $NodeExe `
        -ArgumentList @("`"$BackendMain`"") `
        -WorkingDirectory $BackendDir `
        -RedirectStandardOutput $beLogOut `
        -RedirectStandardError $beLogErr `
        -PassThru `
        -WindowStyle Hidden

    if (-not (Wait-ForHttp -Url "http://127.0.0.1:3000/it4788/ai-jobs/health" -TimeoutSec 30)) {
        Stop-Process -Id $beProc.Id -Force -ErrorAction SilentlyContinue
        throw "Backend failed to become healthy on port 3000. Check $beLogErr"
    }
    $launched += (Get-ProcessMetadata -ServiceName "backend" -ProcId $beProc.Id -Port 3000 -ExpectedMarker $BackendDir)
    Write-Host "[OK] Backend started (PID $($beProc.Id))"

    # 3. Start Frontend (directly via node + vite.js, no cmd.exe/npm wrapper)
    $feLogOut = Join-Path $RunDir "frontend.out.log"
    $feLogErr = Join-Path $RunDir "frontend.err.log"
    $feArgs = if ($FrontendDev) {
        @("`"$ViteBin`"", "--host", "0.0.0.0", "--port", "5173", "--strictPort")
    } else {
        @("`"$ViteBin`"", "preview", "--host", "0.0.0.0", "--port", "5173", "--strictPort")
    }
    $feProc = Start-Process -FilePath $NodeExe `
        -ArgumentList $feArgs `
        -WorkingDirectory $FrontendDir `
        -RedirectStandardOutput $feLogOut `
        -RedirectStandardError $feLogErr `
        -PassThru `
        -WindowStyle Hidden

    if (-not (Wait-ForHttp -Url "http://127.0.0.1:5173" -TimeoutSec 20)) {
        Stop-Process -Id $feProc.Id -Force -ErrorAction SilentlyContinue
        throw "Frontend failed to become reachable on port 5173. Check $feLogErr"
    }
    $launched += (Get-ProcessMetadata -ServiceName "frontend" -ProcId $feProc.Id -Port 5173 -ExpectedMarker $FrontendDir)
    Write-Host "[OK] Frontend started (PID $($feProc.Id))"
} catch {
    Stop-LaunchedProcesses -Launched $launched
    throw
}

$pidState = @{
    repoRoot = $RepoRoot
    mode = $Mode
    startedAt = (Get-Date).ToUniversalTime().ToString("o")
    processes = $launched
}
$pidState | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $PidFile -Encoding UTF8

Write-Host ""
Write-Host "SkillSocial is running at: http://127.0.0.1:5173"
Write-Host "Check health: powershell -NoProfile -ExecutionPolicy Bypass -File .\health-check.ps1 -ExpectedMode $Mode"
Write-Host "Stop all:     powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1"
