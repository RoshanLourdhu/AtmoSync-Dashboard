<#
.SYNOPSIS
    Graceful shutdown manager for AtmoSync processes started by start_atmosync.ps1.
.DESCRIPTION
    Stops only the tracked Python/Node processes in logs/atmosync_pids.json.
    Optionally stops Docker Compose services when -StopDocker is passed, without
    deleting Kafka volumes, Snowflake records, or Superset database data.
#>
[CmdletBinding()]
param(
    [switch]$StopDocker
)

$ErrorActionPreference = "Continue"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogsDir = Join-Path $ProjectRoot "logs"
$PidFile = Join-Path $LogsDir "atmosync_pids.json"
$StartupLog = Join-Path $LogsDir "startup.log"

function Write-StopLog {
    param([string]$Message)
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $line = "$ts [INFO] [shutdown] $Message"
    if (Test-Path $LogsDir) {
        Add-Content -Path $StartupLog -Value $line -Encoding UTF8
    }
    Write-Host $line -ForegroundColor Yellow
}

if (-not (Test-Path $PidFile)) {
    Write-StopLog "No PID tracking file found at $PidFile. Nothing to stop."
} else {
    $pidData = Get-Content $PidFile -Raw | ConvertFrom-Json
    foreach ($prop in $pidData.PSObject.Properties) {
        $svc = $prop.Name
        $procId = [int]$prop.Value.pid
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($null -ne $proc) {
            Write-StopLog "Stopping $svc (PID $procId)..."
            try {
                Stop-Process -Id $procId -Force -ErrorAction Stop
                Write-StopLog "Stopped $svc (PID $procId)."
            } catch {
                Write-StopLog "Failed to stop $svc (PID $procId): $_"
            }
        } else {
            Write-StopLog "$svc (PID $procId) is already stopped."
        }
    }
    Remove-Item -Path $PidFile -Force -ErrorAction SilentlyContinue
}

if ($StopDocker) {
    Write-StopLog "Stopping Docker Compose services (preserving all volumes and data)..."
    Push-Location $ProjectRoot
    docker compose -f docker-compose.kafka.yml stop | Out-Null
    Pop-Location
    Push-Location (Join-Path $ProjectRoot "dashboard")
    docker compose -f docker-compose.yml stop | Out-Null
    Pop-Location
    Write-StopLog "Docker services stopped cleanly (volumes preserved)."
}

Write-StopLog "AtmoSync shutdown complete."
