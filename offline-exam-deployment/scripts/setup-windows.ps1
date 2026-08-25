[CmdletBinding()]
param(
    [switch]$ResetConfig,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$deploymentRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $deploymentRoot '.env'
$databaseDirectory = Join-Path $deploymentRoot 'data\database'
$firewallRuleName = 'Offline Exam TCP 5000'

function New-RandomText([int]$byteCount) {
    $bytes = New-Object byte[] $byteCount
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
    }
    finally {
        $generator.Dispose()
    }

    return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Write-NewEnvironmentFile {
    $adminPassword = 'Exam-' + (New-RandomText 18)
    $jwtSecret = New-RandomText 48
    $content = @"
NODE_ENV=production
PORT=5000
HOST=0.0.0.0
DATABASE_URL=file:/app/data/database/exam-system.db
JWT_SECRET=$jwtSecret
JWT_EXPIRES_IN=8h
COOKIE_SECURE=false
DEFAULT_ADMIN_USERNAME=admin
DEFAULT_ADMIN_PASSWORD=$adminPassword
DATA_DIRECTORY=/app/data
IMPORT_DIRECTORY=/app/data/imports
EXPORT_DIRECTORY=/app/data/exports
BACKUP_DIRECTORY=/app/data/backups
LOG_DIRECTORY=/app/data/logs
MAX_QUESTION_IMPORT_SIZE_MB=10
CORS_ORIGINS=http://localhost:5000
APP_VERSION=1.0.0
ALOC_ENABLED=false
ALOC_BASE_URL=https://dev.aloc.com.ng/api/v1
ALOC_ACCESS_TOKEN=
ALOC_TIMEOUT_MS=8000
ALOC_MAX_RETRIES=1
EXTERNAL_QUESTION_PROVIDER=ALOC
QUESTION_SOURCE_MODE=LOCAL_ONLY
HYBRID_LOCAL_PERCENTAGE=100
"@

    $utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($envPath, $content.TrimStart(), $utf8WithoutBom)
    return $adminPassword
}

Write-Host 'Offline Exam - Windows setup' -ForegroundColor Cyan

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker Desktop is not installed or docker.exe is not on PATH. Install/start Docker Desktop, then retry.'
}

try {
    $dockerOs = (& docker info --format '{{.OSType}}' 2>$null).Trim()
}
catch {
    throw 'Docker Desktop is not running. Start it and wait until it reports that the engine is running.'
}
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop is not running. Start it and wait until it reports that the engine is running.'
}
if ($dockerOs -ne 'linux') {
    throw 'Docker Desktop is using Windows containers. From the Docker tray menu, choose Switch to Linux containers.'
}

Push-Location $deploymentRoot
try {
    $dataDirectories = @('database', 'imports', 'exports', 'backups', 'logs')
    foreach ($name in $dataDirectories) {
        New-Item -ItemType Directory -Force -Path (Join-Path $deploymentRoot "data\$name") | Out-Null
    }

    $databaseExists = @(Get-ChildItem -Path $databaseDirectory -File -Filter '*.db' -ErrorAction SilentlyContinue).Count -gt 0
    $createdEnvironment = $false
    $initialAdminPassword = $null

    if ($ResetConfig -and $databaseExists) {
        throw 'ResetConfig is blocked because a database already exists. Preserve .env or reset only after backing up/removing the database intentionally.'
    }

    if ($ResetConfig -and (Test-Path $envPath)) {
        $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        Copy-Item $envPath "$envPath.before-windows-$timestamp"
        Remove-Item $envPath
    }

    if (-not (Test-Path $envPath)) {
        $initialAdminPassword = Write-NewEnvironmentFile
        $createdEnvironment = $true
        Write-Host 'Created a secure, offline-first .env file.' -ForegroundColor Green
    }

    $environmentText = Get-Content $envPath -Raw
    if ($environmentText -match 'replace-with-' -or
        $environmentText -notmatch '(?m)^JWT_SECRET=.{32,}$' -or
        $environmentText -notmatch '(?m)^DEFAULT_ADMIN_PASSWORD=.{12,}$') {
        throw 'The existing .env contains placeholders or invalid credentials. For a new/empty database, rerun with -ResetConfig.'
    }

    & docker compose config --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose configuration validation failed.' }

    if (-not $SkipBuild) {
        Write-Host 'Building the application image (the first build needs internet access)...' -ForegroundColor Cyan
        & docker compose build
        if ($LASTEXITCODE -ne 0) { throw 'The Docker image build failed.' }
    }

    Write-Host 'Starting the application; migrations and the idempotent seed run automatically...' -ForegroundColor Cyan
    & docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw 'The application failed to start.' }

    $healthy = $false
    for ($attempt = 1; $attempt -le 60; $attempt++) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5000/api/v1/system/health' -TimeoutSec 3
            if ($response.StatusCode -eq 200) {
                $healthy = $true
                break
            }
        }
        catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $healthy) {
        & docker compose logs --tail 80 exam
        throw 'The health check did not become ready within two minutes. The recent container logs are shown above.'
    }

    if (Test-IsAdministrator) {
        $existingRule = Get-NetFirewallRule -DisplayName $firewallRuleName -ErrorAction SilentlyContinue
        if (-not $existingRule) {
            New-NetFirewallRule -DisplayName $firewallRuleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5000 -Profile Private | Out-Null
            Write-Host 'Allowed TCP 5000 on Windows Private networks.' -ForegroundColor Green
        }
    }
    else {
        Write-Warning 'Run this setup once from an Administrator PowerShell to add the LAN firewall rule automatically.'
    }

    $addresses = Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress -Unique

    Write-Host ''
    Write-Host 'Setup completed successfully.' -ForegroundColor Green
    Write-Host 'This laptop: http://localhost:5000'
    foreach ($address in $addresses) {
        Write-Host "Other devices: http://${address}:5000"
    }
    Write-Host 'Administrator username: admin'
    if ($createdEnvironment) {
        Write-Host "Initial administrator password: $initialAdminPassword" -ForegroundColor Yellow
        Write-Host 'Save it now. The application requires you to change it after the first login.' -ForegroundColor Yellow
    }
    else {
        Write-Host 'Administrator password: the value already stored in .env (only used when the admin was first seeded).'
    }
}
finally {
    Pop-Location
}
