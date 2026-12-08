<#
.SYNOPSIS
    Idempotent one-click startup manager for the AtmoSync Cold-Chain Command Centre.
.DESCRIPTION
    Starts Docker Desktop (if needed), Kafka, topic `container-sensor-data`, Superset,
    FastAPI backend, Kafka consumer, sensor simulator, dbt scheduler, and React/Vite frontend.
    Tracks managed PIDs in logs/atmosync_pids.json and writes structured logs to logs/.
#>
[CmdletBinding()]
param(
    [int]$DockerTimeoutSeconds = 90,
    [int]$ServiceTimeoutSeconds = 90,
    [double]$SimulatorIntervalSeconds = 5.0,
    [double]$DbtIntervalSeconds = 60.0
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogsDir = Join-Path $ProjectRoot "logs"
$PidFile = Join-Path $LogsDir "atmosync_pids.json"
$StatusFile = Join-Path $LogsDir "startup_latest.json"
$StartupLog = Join-Path $LogsDir "startup.log"
$PythonExe = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$FrontendDir = Join-Path $ProjectRoot "frontend"

New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null

function Write-Log {
    param([string]$Level, [string]$Service, [string]$Message)
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $line = "$ts [$Level] [$Service] $Message"
    Add-Content -Path $StartupLog -Value $line -Encoding UTF8
    if ($Level -eq "ERROR") {
        Write-Host $line -ForegroundColor Red
    } elseif ($Level -eq "WARN") {
        Write-Host $line -ForegroundColor Yellow
    } else {
        Write-Host $line -ForegroundColor Cyan
    }
}

function Test-PortListening {
    param([int]$Port)
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return $null -ne $conn
}

function Test-HttpOk {
    param([string]$Url, [int]$TimeoutSec = 4)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
    } catch {
        return $false
    }
}

function Test-PidAlive {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return $false }
    $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    return $null -ne $proc
}

$ExistingPids = @{}
if (Test-Path $PidFile) {
    try {
        $raw = Get-Content $PidFile -Raw | ConvertFrom-Json
        foreach ($prop in $raw.PSObject.Properties) {
            $ExistingPids[$prop.Name] = $prop.Value
        }
    } catch {
        Write-Log "WARN" "launcher" "Could not parse existing PID file; starting fresh tracking."
    }
}

$ServiceResults = [ordered]@{}
$ManagedPids = [ordered]@{}

function Record-Result {
    param([string]$Name, [string]$Status, [string]$Ownership, [string]$Detail, [int]$ProcessId = 0)
    $ServiceResults[$Name] = [ordered]@{
        service = $Name
        status = $Status
        ownership = $Ownership
        pid = if ($ProcessId -gt 0) { $ProcessId } else { $null }
        detail = $Detail
        checked_at = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    }
    if ($ProcessId -gt 0) {
        $ManagedPids[$Name] = @{
            pid = $ProcessId
            started_at = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        }
    }
}

function Start-TrackedProcess {
    param(
        [string]$ServiceKey,
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$WorkingDirectory,
        [int]$PortToCheck = 0,
        [string]$HealthUrl = "",
        [int]$ReadyTimeoutSec = 30
    )

    if ($ExistingPids.ContainsKey($ServiceKey)) {
        $prevPid = [int]$ExistingPids[$ServiceKey].pid
        if (Test-PidAlive -ProcessId $prevPid) {
            Write-Log "INFO" $ServiceKey "Already running under launcher PID $prevPid; skipping duplicate."
            Record-Result -Name $ServiceKey -Status "LIVE" -Ownership "launcher" -Detail "Already running (PID $prevPid)" -ProcessId $prevPid
            return $true
        }
    }

    if ($PortToCheck -gt 0 -and (Test-PortListening -Port $PortToCheck)) {
        Write-Log "INFO" $ServiceKey "Port $PortToCheck already listening externally; skipping duplicate."
        Record-Result -Name $ServiceKey -Status "LIVE" -Ownership "external" -Detail "Detected external listener on port $PortToCheck"
        return $true
    }

    $outLog = Join-Path $LogsDir "$ServiceKey.out.log"
    $errLog = Join-Path $LogsDir "$ServiceKey.err.log"

    Write-Log "INFO" $ServiceKey "Starting process..."
    $proc = Start-Process -FilePath $FilePath `
        -ArgumentList $ArgumentList `
        -WorkingDirectory $WorkingDirectory `
        -WindowStyle Hidden `
        -RedirectStandardOutput $outLog `
        -RedirectStandardError $errLog `
        -PassThru

    $deadline = (Get-Date).AddSeconds($ReadyTimeoutSec)
    if ($HealthUrl -ne "") {
        while ((Get-Date) -lt $deadline) {
            if (-not (Test-PidAlive -ProcessId $proc.Id)) {
                Write-Log "ERROR" $ServiceKey "Process exited prematurely (PID $($proc.Id)). Check $errLog"
                Record-Result -Name $ServiceKey -Status "ERROR" -Ownership "launcher" -Detail "Process exited prematurely; see logs/$ServiceKey.err.log"
                return $false
            }
            if (Test-HttpOk -Url $HealthUrl) {
                Write-Log "INFO" $ServiceKey "Healthy at $HealthUrl (PID $($proc.Id))."
                Record-Result -Name $ServiceKey -Status "LIVE" -Ownership "launcher" -Detail "Healthy at $HealthUrl (PID $($proc.Id))" -ProcessId $proc.Id
                return $true
            }
            Start-Sleep -Seconds 2
        }
        Write-Log "ERROR" $ServiceKey "Timed out waiting for $HealthUrl."
        Record-Result -Name $ServiceKey -Status "ERROR" -Ownership "launcher" -Detail "Timed out waiting for $HealthUrl" -ProcessId $proc.Id
        return $false
    } else {
        Start-Sleep -Seconds 3
        if (-not (Test-PidAlive -ProcessId $proc.Id)) {
            Write-Log "ERROR" $ServiceKey "Process exited during startup (PID $($proc.Id)). Check $errLog"
            Record-Result -Name $ServiceKey -Status "ERROR" -Ownership "launcher" -Detail "Exited during startup; see logs/$ServiceKey.err.log"
            return $false
        }
        Write-Log "INFO" $ServiceKey "Running (PID $($proc.Id))."
        Record-Result -Name $ServiceKey -Status "LIVE" -Ownership "launcher" -Detail "Running (PID $($proc.Id))" -ProcessId $proc.Id
        return $true
    }
}

Write-Log "INFO" "launcher" "=== AtmoSync One-Click Startup Initiated ==="

# 1. Check Python & Node prerequisites
if (-not (Test-Path $PythonExe)) {
    Write-Log "ERROR" "python" "Virtual environment not found at $PythonExe"
    exit 1
}

# 2. Check / start Docker Desktop
$dockerReady = $false
try {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerReady = $true }
} catch { $dockerReady = $false }

if (-not $dockerReady) {
    $dockerDesktopExe = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    if (Test-Path $dockerDesktopExe) {
        Write-Log "INFO" "docker" "Docker engine not ready. Launching Docker Desktop..."
        Start-Process -FilePath $dockerDesktopExe | Out-Null
        $deadline = (Get-Date).AddSeconds($DockerTimeoutSeconds)
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Seconds 3
            try {
                docker info *> $null
                if ($LASTEXITCODE -eq 0) {
                    $dockerReady = $true
                    break
                }
            } catch {}
        }
    }
}

if (-not $dockerReady) {
    Write-Log "ERROR" "docker" "Docker Engine is not available. Start Docker Desktop and retry."
    Record-Result -Name "docker" -Status "OFFLINE" -Ownership "external" -Detail "Docker Engine unavailable"
    $ServiceResults | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8
    exit 1
}
Write-Log "INFO" "docker" "Docker Engine is ready."
Record-Result -Name "docker" -Status "LIVE" -Ownership "external" -Detail "Docker Engine ready"

# 3. Start Kafka via docker-compose.kafka.yml
Write-Log "INFO" "kafka" "Starting Kafka Compose stack..."
Push-Location $ProjectRoot
try {
    docker compose -f docker-compose.kafka.yml up -d | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker compose -f docker-compose.kafka.yml up -d failed" }

    $kafkaReady = $false
    $deadline = (Get-Date).AddSeconds($ServiceTimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        docker exec atmosync-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list *> $null
        if ($LASTEXITCODE -eq 0) {
            $kafkaReady = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $kafkaReady) {
        throw "Kafka broker did not become ready within ${ServiceTimeoutSeconds}s"
    }
    Write-Log "INFO" "kafka" "Kafka broker is ready on localhost:9092."
    Record-Result -Name "kafka" -Status "LIVE" -Ownership "docker" -Detail "Kafka broker listening on localhost:9092"

    # 4. Ensure topic `container-sensor-data` exists without deleting messages
    docker exec atmosync-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --create --if-not-exists --topic container-sensor-data --partitions 3 --replication-factor 1 *> $null
    if ($LASTEXITCODE -ne 0) { throw "Failed to verify/create topic container-sensor-data" }
    Write-Log "INFO" "kafka_topic" "Verified topic 'container-sensor-data'."
    Record-Result -Name "kafka_topic" -Status "LIVE" -Ownership "docker" -Detail "Topic container-sensor-data ready"
} catch {
    Write-Log "ERROR" "kafka" "$_"
    Record-Result -Name "kafka" -Status "ERROR" -Ownership "docker" -Detail "$_"
    $ServiceResults | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8
    Pop-Location
    exit 1
}
Pop-Location

# 5. Start Superset via dashboard/docker-compose.yml
Write-Log "INFO" "superset" "Starting Apache Superset Compose stack..."
Push-Location (Join-Path $ProjectRoot "dashboard")
try {
    docker compose -f docker-compose.yml up -d | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker compose -f dashboard/docker-compose.yml up -d failed" }

    $supersetReady = $false
    $deadline = (Get-Date).AddSeconds($ServiceTimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-HttpOk -Url "http://localhost:8088/health") {
            $supersetReady = $true
            break
        }
        Start-Sleep -Seconds 3
    }
    if ($supersetReady) {
        Write-Log "INFO" "superset" "Superset is healthy on http://localhost:8088"
        Record-Result -Name "superset" -Status "LIVE" -Ownership "docker" -Detail "Healthy at http://localhost:8088"
    } else {
        Write-Log "WARN" "superset" "Superset did not respond on /health within ${ServiceTimeoutSeconds}s; continuing."
        Record-Result -Name "superset" -Status "STARTING" -Ownership "docker" -Detail "Container started; /health timed out"
    }
} catch {
    Write-Log "WARN" "superset" "Superset startup warning: $_"
    Record-Result -Name "superset" -Status "ERROR" -Ownership "docker" -Detail "$_"
}
Pop-Location

# 6. Start FastAPI backend
$okFastApi = Start-TrackedProcess `
    -ServiceKey "fastapi_backend" `
    -FilePath $PythonExe `
    -ArgumentList @("-m", "uvicorn", "backend.app.main:app", "--host", "127.0.0.1", "--port", "8000") `
    -WorkingDirectory $ProjectRoot `
    -PortToCheck 8000 `
    -HealthUrl "http://127.0.0.1:8000/api/health" `
    -ReadyTimeoutSec 35

# 7. Start Kafka consumer, Sensor simulator, and dbt scheduler
$okConsumer = Start-TrackedProcess `
    -ServiceKey "kafka_consumer" `
    -FilePath $PythonExe `
    -ArgumentList @("-m", "streaming.consumer.consumer") `
    -WorkingDirectory $ProjectRoot

$okSimulator = Start-TrackedProcess `
    -ServiceKey "sensor_simulator" `
    -FilePath $PythonExe `
    -ArgumentList @("-m", "sensor_simulator.simulator", "--interval", "$SimulatorIntervalSeconds") `
    -WorkingDirectory $ProjectRoot

$okDbt = Start-TrackedProcess `
    -ServiceKey "dbt_scheduler" `
    -FilePath $PythonExe `
    -ArgumentList @("scripts/run_dbt_scheduler.py", "--interval", "$DbtIntervalSeconds") `
    -WorkingDirectory $ProjectRoot

# 8. Start React/Vite frontend
$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmCmd) { $npmCmd = "npm.cmd" }
$okFrontend = Start-TrackedProcess `
    -ServiceKey "vite_frontend" `
    -FilePath $npmCmd `
    -ArgumentList @("run", "dev", "--", "--host", "127.0.0.1", "--port", "5173") `
    -WorkingDirectory $FrontendDir `
    -PortToCheck 5173 `
    -HealthUrl "http://127.0.0.1:5173/" `
    -ReadyTimeoutSec 30

# Persist PIDs and status summary
$ManagedPids | ConvertTo-Json -Depth 4 | Set-Content -Path $PidFile -Encoding UTF8
$ServiceResults | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8

Write-Host ""
Write-Host "================ AtmoSync Startup Summary ================" -ForegroundColor White
foreach ($k in $ServiceResults.Keys) {
    $r = $ServiceResults[$k]
    Write-Host ("  {0,-18} : {1,-10} ({2}) - {3}" -f $r.service, $r.status, $r.ownership, $r.detail)
}
Write-Host "----------------------------------------------------------"
Write-Host "  React Command Centre : http://127.0.0.1:5173/"
Write-Host "  Superset Dashboard   : http://localhost:8088/superset/dashboard/1/"
Write-Host "  FastAPI Docs         : http://127.0.0.1:8000/docs"
Write-Host "  Logs Directory       : $LogsDir"
Write-Host "=========================================================="

if (-not ($okFastApi -and $okConsumer -and $okSimulator -and $okDbt -and $okFrontend)) {
    Write-Log "ERROR" "launcher" "One or more services failed to start cleanly. See logs/ for details."
    exit 1
}

Write-Log "INFO" "launcher" "All AtmoSync services started cleanly."
exit 0
