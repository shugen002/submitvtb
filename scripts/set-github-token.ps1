#!/usr/bin/env pwsh
<#
  把剪贴板里的 GitHub token 先验一遍，再写进 Worker secret。

  用法：
    1. 在 GitHub 复制 token（fine-grained 或 classic 都行）
    2. pwsh ./scripts/set-github-token.ps1
    3. 打开 https://submitvtb.r18g.fun/api/health 看到 "ok": true 就通了
#>
param(
  [string]$Repo = 'RootStation/vdb',
  [string]$Token = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Token) {
  $Token = Get-Clipboard -Raw
}

if (-not $Token) {
  Write-Error '剪贴板是空的，也没有传 -Token'
  exit 1
}

$token = $Token.Trim().Trim('"').Trim("'")
if ($token -match '^(?i)bearer\s+') { $token = $token -replace '^(?i)bearer\s+', '' }

$prefix = $token.Substring(0, [Math]::Min(12, $token.Length))
Write-Host "读到 $($token.Length) 个字符，开头是：$prefix…"

if ($token -notmatch '^(github_pat_|gh[pousr]_)') {
  Write-Error '这不像 GitHub token：fine-grained 应以 github_pat_ 开头，classic 应以 ghp_ 开头。剪贴板里可能只是 token 的一部分，或者混进了别的字符。'
  exit 1
}

$headers = @{ Authorization = "Bearer $token"; 'User-Agent' = 'submit-vdb-setup' }

try {
  $user = Invoke-RestMethod -Headers $headers -Uri 'https://api.github.com/user'
  Write-Host "GitHub 认可这个 token，账号：$($user.login)" -ForegroundColor Green
} catch {
  $code = [int]$_.Exception.Response.StatusCode
  Write-Error "GitHub 拒绝了这个 token（HTTP $code）。如果是 401，说明 token 无效或已过期。"
  exit 1
}

try {
  $repo = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$Repo"
  $perm = $repo.permissions
  Write-Host "仓库 $Repo 可达；push=$($perm.push) admin=$($perm.admin)"
  if (-not $perm.push) {
    Write-Warning "这个 token 对 $Repo 没有写权限。fine-grained token 需要 Contents: Read and write，并且组织可能要求批准。"
  }
} catch {
  $code = [int]$_.Exception.Response.StatusCode
  Write-Warning "读不到 $Repo（HTTP $code）。可能没勾选这个仓库，或组织还没批准这个 fine-grained token。"
}

$apiDir = Join-Path $PSScriptRoot '..\apps\api'
Set-Location $apiDir

if (-not $env:CLOUDFLARE_API_TOKEN) {
  $cfConfig = Join-Path $env:APPDATA 'xdg.config\cloudflare\config\default.json'
  if (Test-Path $cfConfig) {
    $env:CLOUDFLARE_API_TOKEN = (Get-Content $cfConfig -Raw | ConvertFrom-Json).oauth_token
    Write-Host '已从 cf 配置读取 Cloudflare 凭据'
  }
}

Write-Host '正在写入 Worker secret GITHUB_TOKEN …'
$token | npx wrangler secret put GITHUB_TOKEN

Write-Host ''
Write-Host '完成。60 秒内访问 https://submitvtb.r18g.fun/api/health ，'
Write-Host '应该看到 github: { configured: true, ok: true, login: "..." }'
