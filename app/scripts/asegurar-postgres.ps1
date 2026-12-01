$ErrorActionPreference = 'Stop'

function Test-Pg {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort 5432 -ErrorAction SilentlyContinue)
}

if (Test-Pg) {
  Write-Output 'POSTGRES=OK'
  exit 0
}

$svc = Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($svc) {
  try {
    Start-Service -Name $svc.Name -ErrorAction Stop
    Start-Sleep -Seconds 2
  } catch {
    # Si el servicio requiere permisos, se intenta el arranque manual.
  }
}

if (Test-Pg) {
  Write-Output 'POSTGRES=OK'
  exit 0
}

$pgctl = Get-ChildItem 'C:\Program Files\PostgreSQL' -Recurse -Filter pg_ctl.exe -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $pgctl) {
  throw 'No se encontro pg_ctl.exe. Instala PostgreSQL o usa el arranque con Docker.'
}

$data = Join-Path (Split-Path (Split-Path $pgctl)) 'data'
$log = Join-Path $env:TEMP 'nen-postgres.log'
& $pgctl start -D $data -l $log -w
if (-not (Test-Pg)) {
  throw 'PostgreSQL no responde en el puerto 5432.'
}
Write-Output 'POSTGRES=OK'
