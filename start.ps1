# DeliveryPulse Local Startup Script (Windows PowerShell)
# Starts the FastAPI backend (port 8000) and React Vite frontend (port 5173)

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$FrontendDir = Join-Path $ProjectRoot "frontend"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Virtual environment not found at $VenvPython" -ForegroundColor Red
    Write-Host "Run: python -m venv .venv; .\.venv\Scripts\pip install -r backend\requirements.txt"
    exit 1
}

if (-not (Test-Path (Join-Path $ProjectRoot ".env"))) {
    Write-Host "NOTE: .env file not found. Copy .env.example to .env and add your Google Maps API keys." -ForegroundColor Yellow
}

Write-Host "Starting DeliveryPulse Backend on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $VenvPython `
    -ArgumentList "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload" `
    -WorkingDirectory $ProjectRoot `
    -PassThru

Start-Sleep -Seconds 2

Write-Host "Starting DeliveryPulse Frontend on http://localhost:5173 ..." -ForegroundColor Cyan
$FrontendProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory $FrontendDir `
    -PassThru

Write-Host ""
Write-Host "DeliveryPulse is running:" -ForegroundColor Green
Write-Host "  Frontend: http://localhost:5173"
Write-Host "  API Docs: http://127.0.0.1:8000/docs"
Write-Host ""
Write-Host "Press Ctrl+C to stop both servers." -ForegroundColor Gray

try {
    Wait-Process -Id $BackendProc.Id, $FrontendProc.Id
} finally {
    if ($BackendProc -and -not $BackendProc.HasExited) { Stop-Process -Id $BackendProc.Id -Force }
    if ($FrontendProc -and -not $FrontendProc.HasExited) { Stop-Process -Id $FrontendProc.Id -Force }
}
