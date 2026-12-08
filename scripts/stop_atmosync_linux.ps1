<#
.SYNOPSIS
    Gracefully stops AtmoSync Linux Docker application containers without removing
    Docker volumes, Kafka data, Snowflake records, or Superset infrastructure.
#>
[CmdletBinding()]
param(
    [switch]$IncludeInfrastructure
)

$ErrorActionPreference = "Continue"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $ProjectRoot

Write-Host "Stopping AtmoSync Linux application containers (preserving all volumes)..." -ForegroundColor Yellow
docker compose -f docker-compose.linux.yml stop

if ($IncludeInfrastructure) {
    Write-Host "Stopping Kafka and Superset containers (preserving volumes)..." -ForegroundColor Yellow
    docker compose -f docker-compose.kafka.yml stop
    Push-Location (Join-Path $ProjectRoot "dashboard")
    docker compose -f docker-compose.yml stop
    Pop-Location
}

Pop-Location
Write-Host "AtmoSync Linux Docker shutdown complete." -ForegroundColor Green
