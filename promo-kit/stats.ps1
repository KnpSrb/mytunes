# Цифры продвижения MyTunes: скачивания релизов, звёзды, посещения репозитория.
# Запуск из корня репозитория:  powershell -ExecutionPolicy Bypass -File promo-kit\stats.ps1
# Нужен gh (GitHub CLI) с входом в аккаунт владельца: трафик репозитория видит только он.
# Каждый запуск дописывает строку в promo-kit\stats-log.csv — так видно рост день ко дню.

$ErrorActionPreference = 'Stop'
$repo = 'KnpSrb/mytunes'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Get-Gh($path) { ((gh api $path) -join "`n") | ConvertFrom-Json }

$releases = Get-Gh "repos/$repo/releases?per_page=100"
$assets = foreach ($r in $releases) { foreach ($a in $r.assets) {
  [pscustomobject]@{ Tag = $r.tag_name; Name = $a.name; Downloads = [int]$a.download_count }
} }

function Get-Platform($n) {
  if ($n -match '^MyTunes-Demo-.*\.apk$') { 'android-demo' }
  elseif ($n -match '^MyTunes-Demo-.*\.exe$') { 'windows-demo' }
  elseif ($n -match 'Setup-.*\.exe$') { 'windows-setup' }
  elseif ($n -match 'Portable-.*\.exe$') { 'windows-portable' }
  elseif ($n -match '\.apk$') { 'android' }
  elseif ($n -match 'arm64\.dmg$') { 'mac-arm64' }
  elseif ($n -match 'x64\.dmg$') { 'mac-x64' }
  else { $null }   # latest.yml, .blockmap — служебные файлы автообновления
}

$byPlatform = $assets | ForEach-Object { $p = Get-Platform $_.Name; if ($p) { [pscustomobject]@{ Platform = $p; Downloads = $_.Downloads } } } |
  Group-Object Platform | ForEach-Object { [pscustomobject]@{ Platform = $_.Name; Downloads = ($_.Group | Measure-Object Downloads -Sum).Sum } } |
  Sort-Object Downloads -Descending
$total = ($byPlatform | Measure-Object Downloads -Sum).Sum
# Автообновление установленной версии качает новый Setup.exe само — это не новые пользователи.
$updaterHint = ($assets | Where-Object { $_.Name -eq 'latest.yml' } | Measure-Object Downloads -Sum).Sum

$info = Get-Gh "repos/$repo"
$views = $null; $clones = $null; $refs = @()
try {
  $views = Get-Gh "repos/$repo/traffic/views"
  $clones = Get-Gh "repos/$repo/traffic/clones"
  $refs = Get-Gh "repos/$repo/traffic/popular/referrers"
} catch { Write-Host 'Трафик недоступен (нужен вход владельцем репозитория).' -ForegroundColor Yellow }

Write-Host ''
Write-Host "MyTunes — $(Get-Date -Format 'yyyy-MM-dd HH:mm')" -ForegroundColor Green
Write-Host "Звёзды: $($info.stargazers_count)   Форки: $($info.forks_count)   Наблюдают: $($info.subscribers_count)"
Write-Host "Скачиваний файлов приложения за всё время: $total  (проверок автообновления: $updaterHint)"
$byPlatform | Format-Table -AutoSize
Write-Host 'Последние релизы:'
$assets | Where-Object { Get-Platform $_.Name } | Group-Object Tag | Select-Object -First 5 |
  ForEach-Object { '  {0,-10} {1,6}' -f $_.Name, ($_.Group | Measure-Object Downloads -Sum).Sum }
if ($views) {
  Write-Host ''
  Write-Host "Репозиторий за 14 дней: просмотров $($views.count) (уникальных $($views.uniques)), клонов $($clones.count)"
  if ($refs) { Write-Host 'Откуда приходят:'; $refs | ForEach-Object { '  {0,-28} {1,5} просм. / {2,4} чел.' -f $_.referrer, $_.count, $_.uniques } }
}

$log = Join-Path $PSScriptRoot 'stats-log.csv'
$row = [pscustomobject]@{
  date = Get-Date -Format 'yyyy-MM-dd'; stars = $info.stargazers_count; downloads_total = $total
  windows = (($byPlatform | Where-Object Platform -like 'windows-*' | Where-Object Platform -ne 'windows-demo') | Measure-Object Downloads -Sum).Sum
  mac = (($byPlatform | Where-Object Platform -like 'mac-*') | Measure-Object Downloads -Sum).Sum
  android = (($byPlatform | Where-Object Platform -eq 'android') | Measure-Object Downloads -Sum).Sum
  demo = (($byPlatform | Where-Object Platform -like '*-demo') | Measure-Object Downloads -Sum).Sum
  repo_views_14d = if ($views) { $views.count } else { '' }; repo_uniques_14d = if ($views) { $views.uniques } else { '' }
}
$row | Export-Csv -Path $log -Append -NoTypeInformation -Encoding UTF8
Write-Host ''
Write-Host "Записано в $log"
