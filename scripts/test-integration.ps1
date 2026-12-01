[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$dockerPath = (Get-Command docker -ErrorAction SilentlyContinue).Source

if (-not $dockerPath) {
  $defaultDockerPath = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
  if (Test-Path -LiteralPath $defaultDockerPath) {
    $dockerPath = $defaultDockerPath
  } else {
    throw 'Docker não foi encontrado. Instale/inicie o Docker Desktop e abra um novo terminal.'
  }
}

function Invoke-Docker([string[]]$Arguments) {
  Write-Host "[Docker] docker $($Arguments -join ' ')" -ForegroundColor Cyan
  & $dockerPath @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Falhou: docker $($Arguments -join ' ')" }
}

Push-Location $projectRoot
$previousWebTestUrl = $env:WEB_TEST_URL
try {
  Invoke-Docker @('compose', '-f', 'compose.yaml', '-f', 'compose.test.yaml', '-p', 'smartpick-teste', 'up', '-d', '--build', '--wait', '--wait-timeout', '180')
  Invoke-Docker @('compose', '-f', 'compose.yaml', '-f', 'compose.test.yaml', '-p', 'smartpick-teste', 'exec', '-T', 'db', 'pg_isready', '-U', 'smartpick_test', '-d', 'smartpick_test')

  foreach ($check in @(
    @{ Url = 'http://127.0.0.1:13000/health'; Service = 'api' },
    @{ Url = 'http://127.0.0.1:18000/health'; Service = 'engine' }
  )) {
    $response = Invoke-RestMethod -Uri $check.Url -TimeoutSec 10
    if ($response.status -ne 'ok' -or $response.service -ne $check.Service) {
      throw "$($check.Service) não respondeu saudável em $($check.Url)."
    }
    Write-Host "[$($check.Service)] saudável em $($check.Url)" -ForegroundColor Green
  }

  $web = Invoke-WebRequest -Uri 'http://127.0.0.1:15173' -UseBasicParsing -TimeoutSec 10
  if ($web.StatusCode -ne 200) { throw "Frontend respondeu HTTP $($web.StatusCode), esperado 200." }
  Write-Host '[web] respondeu HTTP 200 em http://127.0.0.1:15173' -ForegroundColor Green

  $env:WEB_TEST_URL = 'http://127.0.0.1:15173'
  Push-Location (Join-Path $projectRoot 'apps/web')
  try {
    Write-Host '[web] npm run test:integration' -ForegroundColor Cyan
    npm.cmd run test:integration
    if ($LASTEXITCODE -ne 0) { throw 'Falhou: npm run test:integration' }
  } finally { Pop-Location }

  Write-Host 'Suíte integrada ponta a ponta concluída com sucesso. A composição isolada smartpick-teste permanece ativa para inspeção.' -ForegroundColor Green
} finally {
  if ($null -eq $previousWebTestUrl) { Remove-Item Env:WEB_TEST_URL -ErrorAction SilentlyContinue }
  else { $env:WEB_TEST_URL = $previousWebTestUrl }
  Pop-Location
}
