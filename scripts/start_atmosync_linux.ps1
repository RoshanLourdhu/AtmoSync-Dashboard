<#
.SYNOPSIS
    Starts the AtmoSync Python pipeline, FastAPI backend, dbt scheduler, and React/Vite
    frontend inside Linux Docker containers, reusing existing Kafka & Superset stacks.
#>
[CmdletBinding()]
param(
    [int]$ReadyTimeoutSeconds = 90
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $ProjectRoot

function Write-Step {
    param([string]$Msg, [string]$Color = "Cyan")
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    Write-Host "$ts [linux-launcher] $Msg" -ForegroundColor $Color
}

try {
    # 1. Verify Docker Desktop in Linux-container mode
    $osType = (docker info --format "{{.OSType}}" 2>$null).Trim()
    if ($LASTEXITCODE -ne 0 -or $osType -ne "linux") {
        throw "Docker Engine must be running in Linux-container mode (detected: '$osType')."
    }
    Write-Step "Docker Engine verified in Linux-container mode." "Green"

    # 2. Ensure existing Kafka and Superset stacks are running (do not duplicate)
    Write-Step "Ensuring Kafka Compose stack is running..."
    docker compose -f docker-compose.kafka.yml up -d | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to start docker-compose.kafka.yml" }

    Write-Step "Ensuring Superset Compose stack is running..."
    Push-Location (Join-Path $ProjectRoot "dashboard")
    docker compose -f docker-compose.yml up -d | Out-Null
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Failed to start dashboard/docker-compose.yml" }
    Pop-Location

    # 3. Stop any host-side tracked processes that would conflict with container ports
    $stopHost = Join-Path $PSScriptRoot "stop_atmosync.ps1"
    if (Test-Path $stopHost) {
        & $stopHost | Out-Null
    }

    # 4. Validate docker-compose.linux.yml
    Write-Step "Validating docker-compose.linux.yml..."
    docker compose -f docker-compose.linux.yml config -q
    if ($LASTEXITCODE -ne 0) { throw "docker-compose.linux.yml validation failed." }

    # 5. Build shared Python image once and start Linux runtime containers
    Write-Step "Building shared AtmoSync Python Linux image..."
    docker build -t atmosync-python:latest -f Dockerfile.python .
    if ($LASTEXITCODE -ne 0) { throw "Failed to build atmosync-python:latest." }

    Write-Step "Building frontend and starting AtmoSync Linux Docker containers..."
    docker compose -f docker-compose.linux.yml up -d --build
    if ($LASTEXITCODE -ne 0) { throw "Failed to start docker-compose.linux.yml services." }

    # 6. Wait for FastAPI and Frontend readiness
    $deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
    $apiOk = $false
    $uiOk = $false
    while ((Get-Date) -lt $deadline) {
        if (-not $apiOk) {
            try {
                $r = Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/health" -UseBasicParsing -TimeoutSec 3
                if ($r.StatusCode -eq 200) { $apiOk = $true }
            } catch {}
        }
        if (-not $uiOk) {
            try {
                $u = Invoke-WebRequest -Uri "http://127.0.0.1:5173/" -UseBasicParsing -TimeoutSec 3
                if ($u.StatusCode -eq 200) { $uiOk = $true }
            } catch {}
        }
        if ($apiOk -and $uiOk) { break }
        Start-Sleep -Seconds 3
    }

    Write-Host ""
    Write-Host "=========== AtmoSync Linux Docker Runtime Summary ===========" -ForegroundColor White
    docker compose -f docker-compose.linux.yml ps
    Write-Host "-------------------------------------------------------------"
    Write-Host "  React Command Centre : http://127.0.0.1:5173/"
    Write-Host "  FastAPI Docs         : http://127.0.0.1:8000/docs"
    Write-Host "  Superset Dashboard   : http://localhost:8088/superset/dashboard/1/"
    Write-Host "============================================================="

    if (-not ($apiOk -and $uiOk)) {
        throw "Timed out waiting for FastAPI ($apiOk) or Frontend ($uiOk) readiness."
    }
    Write-Step "All AtmoSync Linux Docker services are running and ready." "Green"
} finally {
    Pop-Location
}
