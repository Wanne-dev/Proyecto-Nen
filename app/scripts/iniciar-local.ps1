$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$backend = Join-Path $root 'app\backend'
$frontend = Join-Path $root 'app\frontend'

function Test-Port($port) {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

function Wait-Url($url, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    try {
      $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3
      if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500) { return $true }
    } catch { }
    Start-Sleep -Seconds 1
  }
  return $false
}

if (-not (Test-Port 3000)) {
  $tsNodeDir = Get-ChildItem (Join-Path $root 'app\node_modules\.pnpm') -Directory -Filter 'ts-node@*' -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
  if ($tsNodeDir) {
    $register = Join-Path $tsNodeDir 'node_modules\ts-node\register'
    $env:TS_NODE_TRANSPILE_ONLY = '1'
    $backendCommand = "node --trace-uncaught -r `"$register`" src/app.ts"
  } else {
    $backendCommand = 'npm run dev'
  }
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $backendCommand -WorkingDirectory $backend -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $root 'backend.log') -RedirectStandardError (Join-Path $root 'backend-error.log')
}

if (-not (Wait-Url 'http://127.0.0.1:3000/api/v1/health' 120)) {
  throw 'El backend no respondio en 120 segundos. Revisa backend.log y backend-error.log.'
}

if (-not (Test-Port 5173)) {
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' -WorkingDirectory $frontend -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $root 'frontend.log') -RedirectStandardError (Join-Path $root 'frontend-error.log')
}

if (-not (Wait-Url 'http://127.0.0.1:5173/' 120)) {
  throw 'El frontend no respondio en 120 segundos. Revisa frontend.log y frontend-error.log.'
}

Write-Output 'BACKEND=OK FRONTEND=OK'
