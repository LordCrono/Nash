$ErrorActionPreference = "Continue"
$Root = Join-Path $env:USERPROFILE "NASH-ComfyUI"
foreach ($name in @("cloudflared","gateway","comfyui")) {
  $file = Join-Path $Root "$name.pid"
  if (Test-Path $file) {
    $id = [int](Get-Content $file -Raw).Trim()
    $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($proc) {
      Stop-Process -Id $id -Force
      Write-Host "Encerrado $name (PID $id)."
    }
    Remove-Item $file -Force -ErrorAction SilentlyContinue
  }
}
Write-Host "NASH ComfyUI local encerrado. O arquivo de credenciais foi mantido em $Root\private-credentials.txt."
