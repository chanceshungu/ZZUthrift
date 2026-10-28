# Check the current ZZU Thrift checkout without installing dependencies.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/check-local.ps1
# Optional: powershell -ExecutionPolicy Bypass -File scripts/check-local.ps1 -E2E
param([switch]$E2E)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

function Run-Check {
    param([string]$Label, [string]$WorkingDir, [string]$Command, [string[]]$Arguments)
    Write-Host ""
    Write-Host "=== $Label ===" -ForegroundColor Cyan
    Push-Location (Join-Path $root $WorkingDir)
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "$Label failed (exit code $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }
}

Write-Host "ZZU Thrift: local checks (no installations)" -ForegroundColor Green
Run-Check "Backend tests" "backend" "python" @("-m", "pytest")
Run-Check "Frontend tests" "frontend" "npm" @("test")
Run-Check "Frontend production build" "frontend" "npm" @("run", "build")
if ($E2E) {
    Run-Check "Frontend Playwright E2E" "frontend" "npm" @("run", "test:e2e")
}
Write-Host ""
Write-Host "All selected checks passed." -ForegroundColor Green
