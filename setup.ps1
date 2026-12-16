<#
.SYNOPSIS
Unified Windows setup script for Dance Skill System (IT4409).

.PARAMETER Mode
AI runtime mode to configure: 'real' (default, NVIDIA GPU required) or 'mock' (CPU-only deterministic fixtures).

.PARAMETER SeedDemo
Explicitly seed demo accounts and sample lessons/submissions (optional; never resets existing data).

.PARAMETER SkipBuild
Skip backend/frontend production builds after setup.

.PARAMETER DbUrl
Optional PostgreSQL connection string for non-interactive setup (never logged).
#>
[CmdletBinding()]
param(
    [ValidateSet("real", "mock")]
    [string]$Mode = "real",
    [switch]$SeedDemo,
    [switch]$SkipBuild,
    [string]$DbUrl = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$AiDir = Join-Path $RepoRoot "ai-service"
$ModelInstaller = Join-Path $RepoRoot "scripts\install-ai-models.ps1"

function Require-Command {
    param([string]$Name, [string]$Hint)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $cmd) {
        throw "Missing required tool '$Name'. $Hint"
    }
    return $cmd.Source
}

function Test-TcpPort {
    param([string]$TargetHost = "127.0.0.1", [int]$Port = 5432)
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

function Set-EnvKey {
    param(
        [string]$FilePath,
        [string]$Key,
        [string]$Value
    )
    $lines = if (Test-Path -LiteralPath $FilePath) {
        Get-Content -LiteralPath $FilePath -Encoding UTF8
    } else {
        @()
    }
    $pattern = "^\s*" + [regex]::Escape($Key) + "\s*="
    $updated = $false
    $out = foreach ($line in $lines) {
        if ($line -match $pattern) {
            $updated = $true
            "$Key=$Value"
        } else {
            $line
        }
    }
    if (-not $updated) {
        $out += "$Key=$Value"
    }
    Set-Content -LiteralPath $FilePath -Value $out -Encoding UTF8
}

function Get-EnvKey {
    param([string]$FilePath, [string]$Key)
    if (-not (Test-Path -LiteralPath $FilePath)) {
        return ""
    }
    $pattern = "^\s*" + [regex]::Escape($Key) + "\s*=\s*(.*)$"
    foreach ($line in (Get-Content -LiteralPath $FilePath -Encoding UTF8)) {
        if ($line -match $pattern) {
            return $Matches[1].Trim().Trim('"').Trim("'")
        }
    }
    return ""
}

function New-RandomSecret {
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', '')
}

Write-Host "=== Dance Skill System Setup (Mode: $Mode) ==="

# 1. Check system prerequisites
$null = Require-Command -Name "git" -Hint "Install Git for Windows: https://git-scm.com/download/win"
$nodeExe = Require-Command -Name "node" -Hint "Install Node.js 22 LTS (>=22.13.0): https://nodejs.org/"
$null = Require-Command -Name "npm" -Hint "Install Node.js 22 LTS (includes npm)."
$pyExe = Require-Command -Name "python" -Hint "Install Python 3.10-3.12 and ensure 'python' is on PATH."

$nodeVerText = (& $nodeExe -v).Trim().TrimStart("v")
$nodeParts = $nodeVerText.Split(".")
if ([int]$nodeParts[0] -lt 20) {
    throw "Node.js $nodeVerText is too old. Please install Node.js 22 LTS (>=22.13.0)."
} elseif ([int]$nodeParts[0] -lt 22) {
    Write-Warning "Detected Node.js $nodeVerText; backend/package.json recommends >=22.13.0."
}

if ($Mode -eq "real") {
    $nvidiaSmi = Get-Command "nvidia-smi" -ErrorAction SilentlyContinue
    if (-not $nvidiaSmi) {
        throw "NVIDIA GPU driver ('nvidia-smi') was not found. Install NVIDIA GPU drivers for Real mode, or run '.\setup.ps1 -Mode mock' for CPU-only mode."
    }
    & $nvidiaSmi.Source --query-gpu=name,driver_version --format=csv,noheader | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "nvidia-smi failed to query GPU. Verify your NVIDIA driver installation before running Real mode."
    }
}

if (-not (Test-TcpPort -TargetHost "127.0.0.1" -Port 5432)) {
    throw @"
PostgreSQL is not reachable on 127.0.0.1:5432.
Start your PostgreSQL 16+ service and ensure database 'dance_skill' exists:
  CREATE ROLE dance_skill WITH LOGIN PASSWORD '<your-password>';
  CREATE DATABASE dance_skill OWNER dance_skill;
"@
}
Write-Host "[OK] System prerequisites verified."

# 2. Prepare AI Python venv & dependencies BEFORE backend seeding (seed-artifacts.js uses Python renderer)
$AiVenvDir = Join-Path $AiDir ".venv"
$AiPython = Join-Path $AiVenvDir "Scripts\python.exe"
if (-not (Test-Path -LiteralPath $AiPython)) {
    Write-Host "Creating ai-service virtual environment..."
    & $pyExe -m venv $AiVenvDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to create Python virtual environment at $AiVenvDir"
    }
}

if ($Mode -eq "real") {
    $hasRealTorch = $false
    & $AiPython -c "import torch, ultralytics; assert torch.cuda.is_available()" 2>$null
    if ($LASTEXITCODE -eq 0) {
        $hasRealTorch = $true
        Write-Host "[OK] Existing AI venv already has CUDA-enabled PyTorch and ultralytics."
    }
    if (-not $hasRealTorch) {
        Write-Host "Installing PyTorch CUDA 12.1 baseline (D-009) and requirements-real.txt..."
        & $AiPython -m pip install --upgrade pip
        & $AiPython -m pip install torch==2.2.1 torchvision==0.17.1 --index-url https://download.pytorch.org/whl/cu121
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to install PyTorch CUDA 12.1 wheels in $AiVenvDir. Check Python version compatibility (3.10-3.12 recommended for D-009)."
        }
        & $AiPython -m pip install -r (Join-Path $AiDir "requirements-real.txt") gdown
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to install ai-service/requirements-real.txt."
        }
        & $AiPython -c "import torch; assert torch.cuda.is_available(), 'CUDA unavailable'"
        if ($LASTEXITCODE -ne 0) {
            throw "PyTorch was installed, but torch.cuda.is_available() is False. Verify NVIDIA driver/CUDA compatibility."
        }
    }
    Write-Host "Installing/verifying AI models via scripts/install-ai-models.ps1..."
    & powershell -NoProfile -ExecutionPolicy Bypass -File $ModelInstaller
    if ($LASTEXITCODE -ne 0) {
        throw "AI model installation failed."
    }
} else {
    $hasMockDeps = $false
    & $AiPython -c "import fastapi, uvicorn, pydantic, httpx, numpy, pytest" 2>$null
    if ($LASTEXITCODE -eq 0) {
        $hasMockDeps = $true
        Write-Host "[OK] Existing AI venv already has mock-mode dependencies."
    }
    if (-not $hasMockDeps) {
        Write-Host "Installing ai-service/requirements.txt..."
        & $AiPython -m pip install -r (Join-Path $AiDir "requirements.txt")
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to install ai-service/requirements.txt."
        }
    }
}

# 3. Generate missing .env files from templates without overwriting existing configs
$BackendEnv = Join-Path $BackendDir ".env"
$AiEnv = Join-Path $AiDir ".env"
$FrontendEnv = Join-Path $FrontendDir ".env"

if (-not (Test-Path -LiteralPath $BackendEnv)) {
    Copy-Item -LiteralPath (Join-Path $BackendDir ".env.example") -Destination $BackendEnv
    if ([string]::IsNullOrWhiteSpace($DbUrl)) {
        $secPw = Read-Host "Enter PostgreSQL password for user 'dance_skill' (input hidden)" -AsSecureString
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPw)
        try {
            $plainPw = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
        } finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
        $encodedPw = [System.Uri]::EscapeDataString($plainPw)
        $DbUrl = "`"postgresql://dance_skill:${encodedPw}@localhost:5432/dance_skill?schema=public`""
    }
    Set-EnvKey -FilePath $BackendEnv -Key "DATABASE_URL" -Value $DbUrl
    $generatedKey = New-RandomSecret
    Set-EnvKey -FilePath $BackendEnv -Key "AI_API_KEY" -Value $generatedKey
    Write-Host "[OK] Created backend/.env"
} else {
    Write-Host "[OK] Preserved existing backend/.env"
}

$sharedAiKey = Get-EnvKey -FilePath $BackendEnv -Key "AI_API_KEY"
if ([string]::IsNullOrWhiteSpace($sharedAiKey)) {
    $sharedAiKey = New-RandomSecret
    Set-EnvKey -FilePath $BackendEnv -Key "AI_API_KEY" -Value $sharedAiKey
}

if (-not (Test-Path -LiteralPath $AiEnv)) {
    Copy-Item -LiteralPath (Join-Path $AiDir ".env.example") -Destination $AiEnv
    Set-EnvKey -FilePath $AiEnv -Key "AI_MODE" -Value $Mode
    Set-EnvKey -FilePath $AiEnv -Key "AI_DEVICE" -Value $(if ($Mode -eq "real") { "cuda" } else { "cpu" })
    Set-EnvKey -FilePath $AiEnv -Key "AI_API_KEY" -Value $sharedAiKey
    if ($Mode -eq "real") {
        $ModelRoot = Join-Path $RepoRoot "_external_models"
        Set-EnvKey -FilePath $AiEnv -Key "POSE3D_BACKEND" -Value "tcpformer"
        Set-EnvKey -FilePath $AiEnv -Key "POSE2D_MODEL" -Value (Join-Path $ModelRoot "checkpoints\yolo11s-pose.pt")
        Set-EnvKey -FilePath $AiEnv -Key "TCPFORMER_REPO_DIR" -Value (Join-Path $ModelRoot "TCPFormer")
        Set-EnvKey -FilePath $AiEnv -Key "TCPFORMER_CHECKPOINT" -Value (Join-Path $ModelRoot "checkpoints\TCPFormer_h36m_81_405.pth.tr")
        Set-EnvKey -FilePath $AiEnv -Key "TCPFORMER_CONFIG" -Value (Join-Path $ModelRoot "TCPFormer\configs\h36m\TCPFormer_h36m_81.yaml")
    }
    Write-Host "[OK] Created ai-service/.env (AI_MODE=$Mode)"
} else {
    Write-Host "[OK] Preserved existing ai-service/.env"
}

if (-not (Test-Path -LiteralPath $FrontendEnv)) {
    Copy-Item -LiteralPath (Join-Path $FrontendDir ".env.example") -Destination $FrontendEnv
    Write-Host "[OK] Created frontend/.env"
} else {
    Write-Host "[OK] Preserved existing frontend/.env"
}

# 4. Install backend & frontend dependencies using lockfiles
Push-Location $BackendDir
try {
    if (-not (Test-Path -LiteralPath (Join-Path $BackendDir "node_modules"))) {
        Write-Host "Installing backend dependencies (npm ci)..."
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw "backend npm ci failed." }
    } else {
        Write-Host "[OK] backend/node_modules already present."
    }
    Write-Host "Running Prisma generate & migrate deploy..."
    & npm run prisma:generate
    if ($LASTEXITCODE -ne 0) { throw "prisma:generate failed." }
    & npm run prisma:migrate
    if ($LASTEXITCODE -ne 0) { throw "prisma:migrate failed." }

    if ($SeedDemo) {
        Write-Host "Seeding demo data (npm run prisma:seed)..."
        & npm run prisma:seed
        if ($LASTEXITCODE -ne 0) { throw "prisma:seed failed." }
    }

    if (-not $SkipBuild) {
        Write-Host "Building backend..."
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "backend build failed." }
    }
} finally {
    Pop-Location
}

Push-Location $FrontendDir
try {
    if (-not (Test-Path -LiteralPath (Join-Path $FrontendDir "node_modules"))) {
        Write-Host "Installing frontend dependencies (npm ci)..."
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw "frontend npm ci failed." }
    } else {
        Write-Host "[OK] frontend/node_modules already present."
    }
    if (-not $SkipBuild) {
        Write-Host "Building frontend..."
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "frontend build failed." }
    }
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "=== Setup Complete ==="
Write-Host "Start all services with: powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -Mode $Mode"
