#!/usr/bin/env pwsh
<#
  一条命令部署：默认先 Worker 再 Pages。

  用法：
    pwsh ./scripts/deploy.ps1              # API + 前端
    pwsh ./scripts/deploy.ps1 -WebOnly     # 只改了前端
    pwsh ./scripts/deploy.ps1 -ApiOnly     # 只改了 Worker
    pwsh ./scripts/deploy.ps1 -Migrate     # 先跑 D1 迁移（新增 migration 时必须）
#>
param(
  [switch]$ApiOnly,
  [switch]$WebOnly,
  [switch]$Migrate
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

if ($ApiOnly -and $WebOnly) {
  Write-Error 'ApiOnly 和 WebOnly 不能同时用'
  exit 1
}

# wrangler 读 CLOUDFLARE_API_TOKEN；cf CLI 每次 whoami 会顺手刷新两小时有效期的 token。
try {
  if (Get-Command cf -ErrorAction SilentlyContinue) {
    cf auth whoami *> $null
  }
} catch {
  # cf 没登录也不致命，后面可能已经有环境变量
}

if (-not $env:CLOUDFLARE_API_TOKEN) {
  $cfConfig = Join-Path $env:APPDATA 'xdg.config\cloudflare\config\default.json'
  if (-not (Test-Path $cfConfig)) {
    Write-Error '找不到 Cloudflare 凭据：先运行 cf auth login，或设置 CLOUDFLARE_API_TOKEN'
    exit 1
  }
  $env:CLOUDFLARE_API_TOKEN = (Get-Content $cfConfig -Raw | ConvertFrom-Json).oauth_token
}

if (-not $WebOnly) {
  Push-Location (Join-Path $root 'apps/api')
  try {
    if ($Migrate) {
      Write-Host '==> 应用 D1 迁移' -ForegroundColor Cyan
      npx wrangler d1 migrations apply submit-vdb --remote
      if ($LASTEXITCODE -ne 0) { throw 'D1 迁移失败' }
    }

    Write-Host '==> 部署 Worker' -ForegroundColor Cyan
    npx wrangler deploy
    if ($LASTEXITCODE -ne 0) { throw 'Worker 部署失败' }
  } finally {
    Pop-Location
  }
}

if (-not $ApiOnly) {
  Write-Host '==> 构建前端' -ForegroundColor Cyan
  pnpm --filter @submit-vdb/web build
  if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }

  Push-Location (Join-Path $root 'apps/web')
  try {
    Write-Host '==> 部署 Pages' -ForegroundColor Cyan
    npx wrangler pages deploy dist --project-name submit-vdb --branch main --commit-dirty=true
    if ($LASTEXITCODE -ne 0) { throw 'Pages 部署失败' }
  } finally {
    Pop-Location
  }
}

Write-Host ''
Write-Host '完成。浏览器强刷一下（Ctrl+F5）：https://submitvtb.r18g.fun' -ForegroundColor Green
