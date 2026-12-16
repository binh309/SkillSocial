<#
.SYNOPSIS
Reproducible AI model installation and verification for Dance Skill System (Windows).

.DESCRIPTION
Clones AsukaCamellia/TCPFormer at verified commit 4949a680272232c332bb12b40a3feaf900609b05,
downloads TCPFormer_h36m_81_405.pth.tr and yolo11s-pose.pt into _external_models/checkpoints/,
and verifies exact SHA-256 checksums recorded during Module 16C verification.

.PARAMETER CheckOnly
Verify existing repository commit, config file, and checkpoint SHA-256 hashes without downloading.

.PARAMETER ModelRoot
Optional override for the external models root directory (defaults to <RepoRoot>\_external_models).
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [string]$ModelRoot = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ModelRoot)) {
    $ModelRoot = Join-Path $RepoRoot "_external_models"
} else {
    $ModelRoot = [System.IO.Path]::GetFullPath($ModelRoot)
}

$TcpFormerRepoUrl = "https://github.com/AsukaCamellia/TCPFormer.git"
$TcpFormerCommit = "4949a680272232c332bb12b40a3feaf900609b05"

$TcpFormerDir = Join-Path $ModelRoot "TCPFormer"
$TcpFormerConfig = Join-Path $TcpFormerDir "configs\h36m\TCPFormer_h36m_81.yaml"
$CheckpointsDir = Join-Path $ModelRoot "checkpoints"

$TcpFormerCkptName = "TCPFormer_h36m_81_405.pth.tr"
$TcpFormerCkptPath = Join-Path $CheckpointsDir $TcpFormerCkptName
$TcpFormerCkptSha256 = "2dcde1d61cf6f8d2e6ab91965af5dd184f24091f0a24b79b36b4217d9a2067e3"
$TcpFormerGdriveId = "14D_gfCflgl67-nl0L2MJijbARizbphnP"

$YoloCkptName = "yolo11s-pose.pt"
$YoloCkptPath = Join-Path $CheckpointsDir $YoloCkptName
$YoloCkptSha256 = "1060bda4a27012060eca246f9b2adeea22eabb045a1e58f8d229be29b7ebc2ba"
$YoloAssetUrl = "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s-pose.pt"

function Get-Sha256Lower {
    param([Parameter(Mandatory = $true)][string]$FilePath)
    return (Get-FileHash -Algorithm SHA256 -Path $FilePath).Hash.ToLowerInvariant()
}

function Find-PythonExe {
    $venvPy = Join-Path $RepoRoot "ai-service\.venv\Scripts\python.exe"
    if (Test-Path -LiteralPath $venvPy) {
        return $venvPy
    }
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pyCmd) {
        return $pyCmd.Source
    }
    return $null
}

function Ensure-Directory {
    param([Parameter(Mandatory = $true)][string]$DirPath)
    if (-not (Test-Path -LiteralPath $DirPath)) {
        New-Item -ItemType Directory -Path $DirPath -Force | Out-Null
    }
}

function Verify-Or-Prepare-TcpFormer {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        throw "Git is required on PATH to verify or clone TCPFormer."
    }

    if (Test-Path -LiteralPath $TcpFormerDir) {
        $dirty = & git -C $TcpFormerDir status --porcelain 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw "Existing TCPFormer directory is not a valid Git checkout: $TcpFormerDir"
        }
        if (-not [string]::IsNullOrWhiteSpace(($dirty -join "`n"))) {
            throw "Existing TCPFormer checkout has uncommitted local modifications; refusing to overwrite or discard changes: $TcpFormerDir"
        }

        $head = (& git -C $TcpFormerDir rev-parse HEAD 2>&1).Trim()
        if ($LASTEXITCODE -ne 0) {
            throw "Unable to read TCPFormer HEAD commit in $TcpFormerDir"
        }

        if ($head -ne $TcpFormerCommit) {
            if ($CheckOnly) {
                throw "TCPFormer commit mismatch in $TcpFormerDir (expected $TcpFormerCommit, got $head)."
            }
            Write-Host "Checking out pinned TCPFormer commit $TcpFormerCommit..."
            & git -C $TcpFormerDir fetch --quiet origin
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to fetch upstream TCPFormer commits."
            }
            & git -C $TcpFormerDir checkout --quiet $TcpFormerCommit
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to checkout TCPFormer commit $TcpFormerCommit."
            }
        }
    } else {
        if ($CheckOnly) {
            throw "TCPFormer repository not found at: $TcpFormerDir"
        }
        Write-Host "Cloning TCPFormer into $TcpFormerDir..."
        & git clone --quiet $TcpFormerRepoUrl $TcpFormerDir
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to clone TCPFormer from $TcpFormerRepoUrl"
        }
        & git -C $TcpFormerDir checkout --quiet $TcpFormerCommit
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to checkout pinned TCPFormer commit $TcpFormerCommit"
        }
    }

    if (-not (Test-Path -LiteralPath $TcpFormerConfig)) {
        throw "Expected TCPFormer config not found: $TcpFormerConfig"
    }
    Write-Host "[OK] TCPFormer repo verified at $TcpFormerCommit"
}

function Verify-Or-Download-Checkpoint {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$TargetPath,
        [Parameter(Mandatory = $true)][string]$ExpectedSha256,
        [Parameter(Mandatory = $true)][scriptblock]$DownloadAction
    )

    if (Test-Path -LiteralPath $TargetPath) {
        $actual = Get-Sha256Lower -FilePath $TargetPath
        if ($actual -eq $ExpectedSha256) {
            Write-Host "[OK] $Name checksum verified ($ExpectedSha256)"
            return
        }
        throw "Checksum mismatch for existing file '$TargetPath'. Expected $ExpectedSha256, got $actual. Remove or replace the corrupted file before retrying."
    }

    if ($CheckOnly) {
        throw "Missing checkpoint file: $TargetPath (expected SHA-256: $ExpectedSha256)"
    }

    $tempPath = "$TargetPath.download.$PID.tmp"
    if (Test-Path -LiteralPath $tempPath) {
        Remove-Item -LiteralPath $tempPath -Force
    }

    try {
        Write-Host "Downloading $Name..."
        & $DownloadAction $tempPath
        if (-not (Test-Path -LiteralPath $tempPath)) {
            throw "Download did not produce temporary file: $tempPath"
        }
        $actual = Get-Sha256Lower -FilePath $tempPath
        if ($actual -ne $ExpectedSha256) {
            throw "Downloaded $Name failed SHA-256 verification. Expected $ExpectedSha256, got $actual."
        }
        Move-Item -LiteralPath $tempPath -Destination $TargetPath
        Write-Host "[OK] $Name downloaded and verified ($ExpectedSha256)"
    } finally {
        if (Test-Path -LiteralPath $tempPath) {
            Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
        }
    }
}

if (-not $CheckOnly) {
    Ensure-Directory -DirPath $ModelRoot
    Ensure-Directory -DirPath $CheckpointsDir
}

Verify-Or-Prepare-TcpFormer

Verify-Or-Download-Checkpoint `
    -Name $TcpFormerCkptName `
    -TargetPath $TcpFormerCkptPath `
    -ExpectedSha256 $TcpFormerCkptSha256 `
    -DownloadAction {
        param($dest)
        $gdownCmd = Get-Command gdown -ErrorAction SilentlyContinue
        if ($gdownCmd) {
            & $gdownCmd.Source $TcpFormerGdriveId -O $dest
            if ($LASTEXITCODE -ne 0) {
                throw "gdown failed for Google Drive ID $TcpFormerGdriveId."
            }
            return
        }
        $pyExe = Find-PythonExe
        if ($pyExe) {
            & $pyExe -m gdown $TcpFormerGdriveId -O $dest
            if ($LASTEXITCODE -eq 0) {
                return
            }
        }
        throw "gdown is required to download $TcpFormerCkptName automatically (Google Drive ID: $TcpFormerGdriveId). Install gdown ('pip install gdown') or download manually and place it at '$TcpFormerCkptPath'."
    }

Verify-Or-Download-Checkpoint `
    -Name $YoloCkptName `
    -TargetPath $YoloCkptPath `
    -ExpectedSha256 $YoloCkptSha256 `
    -DownloadAction {
        param($dest)
        Invoke-WebRequest -Uri $YoloAssetUrl -OutFile $dest -UseBasicParsing
    }

Write-Host ""
Write-Host "Resolved AI Service Environment Paths:"
Write-Host "POSE2D_MODEL=$YoloCkptPath"
Write-Host "TCPFORMER_REPO_DIR=$TcpFormerDir"
Write-Host "TCPFORMER_CHECKPOINT=$TcpFormerCkptPath"
Write-Host "TCPFORMER_CONFIG=$TcpFormerConfig"
