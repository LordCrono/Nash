$ErrorActionPreference = "Stop"
$Root = Join-Path $env:USERPROFILE "NASH-ComfyUI"
$Comfy = Join-Path $Root "ComfyUI"
$Venv = Join-Path $Root ".venv"
$Logs = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $Root,$Logs | Out-Null

$PythonCmd = Get-Command python -ErrorAction SilentlyContinue
$GitCmd = Get-Command git -ErrorAction SilentlyContinue
if (-not $PythonCmd) { throw "Python 3.11–3.13 não encontrado. Instale Python e marque 'Add Python to PATH'." }
if (-not $GitCmd) { throw "Git não encontrado. Instale Git for Windows e execute novamente." }
$Python = $PythonCmd.Source
$Git = $GitCmd.Source
$PythonVersion = & $Python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($PythonVersion -notmatch '^3\.(11|12|13)$') { throw "Use Python 3.11, 3.12 ou 3.13. Versão detectada: $PythonVersion" }

if (-not (Test-Path $Comfy)) {
  & $Git clone https://github.com/comfyanonymous/ComfyUI.git $Comfy
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar ComfyUI." }
}
if (-not (Test-Path (Join-Path $Venv "Scripts\python.exe"))) {
  & $Python -m venv $Venv
  if ($LASTEXITCODE -ne 0) { throw "Falha ao criar ambiente Python." }
}
$Vpy = Join-Path $Venv "Scripts\python.exe"
& $Vpy -m pip install --upgrade pip
# CPU-only: ComfyUI será apenas o orquestrador. Higgsfield executa a geração na nuvem.
& $Vpy -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar PyTorch CPU." }
& $Vpy -m pip install -r (Join-Path $Comfy "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências do ComfyUI." }

$Plugin = Join-Path $Comfy "custom_nodes\pryx-comfyui-higgsfield"
$Pin = "e74bbf597f4fe15014f94f472124bf168662b034"
if (-not (Test-Path $Plugin)) {
  & $Git clone https://github.com/PRYX-STUDIO/pryx-comfyui-higgsfield.git $Plugin
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar PRYX ComfyUI Higgsfield." }
}
& $Git -C $Plugin fetch origin $Pin
& $Git -C $Plugin checkout $Pin
if ($LASTEXITCODE -ne 0) { throw "Falha ao fixar a revisão PRYX validada." }
& $Vpy -m pip install -r (Join-Path $Plugin "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências PRYX." }
& $Vpy -m pip install aiohttp
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências do gateway." }

$GatewaySource = Join-Path $Root "nash_comfyui_gateway.py"
$GatewayRepo = Join-Path $PSScriptRoot "nash_comfyui_gateway.py"
if (-not (Test-Path $GatewayRepo)) { throw "Coloque este script na pasta scripts do repositório NASH junto de nash_comfyui_gateway.py." }
Copy-Item $GatewayRepo $GatewaySource -Force

$secretJson = & $Vpy -c "import secrets,json; print(json.dumps({'token':secrets.token_urlsafe(48),'password':secrets.token_urlsafe(24)}))"
$secret = $secretJson | ConvertFrom-Json
$User = "nash"
$PrivateFile = Join-Path $Root "private-credentials.txt"
@"
ComfyUI URL: preencherá quando o Quick Tunnel iniciar
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = URL HTTPS do Quick Tunnel
COMFYUI_PUBLIC_URL = a mesma URL HTTPS
COMFYUI_API_TOKEN = token Bearer acima (criar como Secret)
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

$env:NASH_COMFY_TOKEN = $secret.token
$env:NASH_COMFY_BASIC_USER = $User
$env:NASH_COMFY_BASIC_PASSWORD = $secret.password
$env:NASH_COMFY_UPSTREAM = "http://127.0.0.1:8188"
$env:NASH_COMFY_GATEWAY_PORT = "8190"

$ComfyLog = Join-Path $Logs "comfyui.log"
$ComfyErr = Join-Path $Logs "comfyui.err"
$ComfyProc = Start-Process -FilePath $Vpy -ArgumentList @("main.py","--listen","127.0.0.1","--port","8188","--cpu") -WorkingDirectory $Comfy -RedirectStandardOutput $ComfyLog -RedirectStandardError $ComfyErr -PassThru
Set-Content (Join-Path $Root "comfyui.pid") $ComfyProc.Id

$ready = $false
for ($i=0; $i -lt 90; $i++) {
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:8188/system_stats" -TimeoutSec 3 | Out-Null
    $ready = $true
    break
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw "ComfyUI não iniciou. Consulte $ComfyLog" }

$GatewayLog = Join-Path $Logs "gateway.log"
$GatewayErr = Join-Path $Logs "gateway.err"
$GatewayProc = Start-Process -FilePath $Vpy -ArgumentList @($GatewaySource) -WorkingDirectory $Root -RedirectStandardOutput $GatewayLog -RedirectStandardError $GatewayErr -PassThru
Set-Content (Join-Path $Root "gateway.pid") $GatewayProc.Id
$gatewayReady = $false
for ($i=0; $i -lt 30; $i++) {
  try {
    $headers = @{ Authorization = "Bearer $($secret.token)" }
    Invoke-RestMethod -Uri "http://127.0.0.1:8190/nash-gateway/health" -Headers $headers -TimeoutSec 2 | Out-Null
    $gatewayReady = $true
    break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $gatewayReady) { throw "Gateway autenticado não iniciou. Consulte $GatewayErr" }

$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
$CloudflaredExe = if ($Cloudflared) { $Cloudflared.Source } else { Join-Path $Root "cloudflared.exe" }
if (-not $Cloudflared) {
  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $CloudflaredExe
}
$TunnelLog = Join-Path $Logs "cloudflared.log"
$TunnelErr = Join-Path $Logs "cloudflared.err"
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList @("tunnel","--url","http://127.0.0.1:8190","--no-autoupdate") -RedirectStandardOutput $TunnelLog -RedirectStandardError $TunnelErr -PassThru
Set-Content (Join-Path $Root "cloudflared.pid") $TunnelProc.Id

$TunnelUrl = $null
for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  $logText = ""
  if (Test-Path $TunnelErr) { $logText += Get-Content $TunnelErr -Raw }
  if (Test-Path $TunnelLog) { $logText += Get-Content $TunnelLog -Raw }
  $match = [regex]::Match($logText, "https://[a-z0-9-]+\.trycloudflare\.com")
  if ($match.Success) { $TunnelUrl = $match.Value; break }
}
if (-not $TunnelUrl) { throw "Quick Tunnel não retornou URL. Consulte $TunnelErr" }

@"
ComfyUI URL: $TunnelUrl
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = $TunnelUrl
COMFYUI_PUBLIC_URL = $TunnelUrl
COMFYUI_API_TOKEN = $($secret.token)  [criar como Secret]
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

Write-Host ""
Write-Host "NASH × ComfyUI iniciado." -ForegroundColor Green
Write-Host "URL HTTPS: $TunnelUrl"
Write-Host "Credenciais protegidas salvas em: $PrivateFile"
Write-Host "Abra a URL no navegador e use o usuário/senha Basic Auth do arquivo."
Write-Host "Depois, em ComfyUI → Settings → PRYX ComfyUI Higgsfield → Credentials, conecte sua chave API Higgsfield."
Write-Host "No Cloudflare Worker do NASH, configure COMFYUI_BASE_URL e COMFYUI_PUBLIC_URL como variáveis e COMFYUI_API_TOKEN como Secret."
Write-Host "O PC precisa permanecer ligado enquanto o iPhone usar o ComfyUI. O Quick Tunnel muda de URL quando for recriado."
) { throw "Use Python 3.11, 3.12 ou 3.13. Versão detectada: $PythonVersion" }

if (-not (Test-Path $Comfy)) {
  & $Git clone https://github.com/comfyanonymous/ComfyUI.git $Comfy
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar ComfyUI." }
}
if (-not (Test-Path (Join-Path $Venv "Scripts\python.exe"))) {
  & $Python -m venv $Venv
  if ($LASTEXITCODE -ne 0) { throw "Falha ao criar ambiente Python." }
}
$Vpy = Join-Path $Venv "Scripts\python.exe"
& $Vpy -m pip install --upgrade pip
# CPU-only: ComfyUI será apenas o orquestrador. Higgsfield executa a geração na nuvem.
& $Vpy -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar PyTorch CPU." }
& $Vpy -m pip install -r (Join-Path $Comfy "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências do ComfyUI." }

$Plugin = Join-Path $Comfy "custom_nodes\pryx-comfyui-higgsfield"
$Pin = "e74bbf597f4fe15014f94f472124bf168662b034"
if (-not (Test-Path $Plugin)) {
  & $Git clone https://github.com/PRYX-STUDIO/pryx-comfyui-higgsfield.git $Plugin
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar PRYX ComfyUI Higgsfield." }
}
& $Git -C $Plugin fetch origin $Pin
& $Git -C $Plugin checkout $Pin
if ($LASTEXITCODE -ne 0) { throw "Falha ao fixar a revisão PRYX validada." }
& $Vpy -m pip install -r (Join-Path $Plugin "requirements.txt")
& $Vpy -m pip install aiohttp
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências PRYX/gateway." }

$GatewaySource = Join-Path $Root "nash_comfyui_gateway.py"
$GatewayRepo = Join-Path $PSScriptRoot "nash_comfyui_gateway.py"
if (-not (Test-Path $GatewayRepo)) { throw "Coloque este script na pasta scripts do repositório NASH junto de nash_comfyui_gateway.py." }
Copy-Item $GatewayRepo $GatewaySource -Force

$secretJson = & $Vpy -c "import secrets,json; print(json.dumps({'token':secrets.token_urlsafe(48),'password':secrets.token_urlsafe(24)}))"
$secret = $secretJson | ConvertFrom-Json
$User = "nash"
$PrivateFile = Join-Path $Root "private-credentials.txt"
@"
ComfyUI URL: preencherá quando o Quick Tunnel iniciar
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = URL HTTPS do Quick Tunnel
COMFYUI_PUBLIC_URL = a mesma URL HTTPS
COMFYUI_API_TOKEN = token Bearer acima (criar como Secret)
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

$env:NASH_COMFY_TOKEN = $secret.token
$env:NASH_COMFY_BASIC_USER = $User
$env:NASH_COMFY_BASIC_PASSWORD = $secret.password
$env:NASH_COMFY_UPSTREAM = "http://127.0.0.1:8188"
$env:NASH_COMFY_GATEWAY_PORT = "8190"

$ComfyLog = Join-Path $Logs "comfyui.log"
$ComfyErr = Join-Path $Logs "comfyui.err"
$ComfyProc = Start-Process -FilePath $Vpy -ArgumentList @("main.py","--listen","127.0.0.1","--port","8188","--cpu") -WorkingDirectory $Comfy -RedirectStandardOutput $ComfyLog -RedirectStandardError $ComfyErr -PassThru
Set-Content (Join-Path $Root "comfyui.pid") $ComfyProc.Id

$ready = $false
for ($i=0; $i -lt 90; $i++) {
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:8188/system_stats" -TimeoutSec 3 | Out-Null
    $ready = $true
    break
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw "ComfyUI não iniciou. Consulte $ComfyLog" }

$GatewayLog = Join-Path $Logs "gateway.log"
$GatewayErr = Join-Path $Logs "gateway.err"
$GatewayProc = Start-Process -FilePath $Vpy -ArgumentList @($GatewaySource) -WorkingDirectory $Root -RedirectStandardOutput $GatewayLog -RedirectStandardError $GatewayErr -PassThru
Set-Content (Join-Path $Root "gateway.pid") $GatewayProc.Id
$gatewayReady = $false
for ($i=0; $i -lt 30; $i++) {
  try {
    $headers = @{ Authorization = "Bearer $($secret.token)" }
    Invoke-RestMethod -Uri "http://127.0.0.1:8190/nash-gateway/health" -Headers $headers -TimeoutSec 2 | Out-Null
    $gatewayReady = $true
    break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $gatewayReady) { throw "Gateway autenticado não iniciou. Consulte $GatewayErr" }

$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
$CloudflaredExe = if ($Cloudflared) { $Cloudflared.Source } else { Join-Path $Root "cloudflared.exe" }
if (-not $Cloudflared) {
  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $CloudflaredExe
}
$TunnelLog = Join-Path $Logs "cloudflared.log"
$TunnelErr = Join-Path $Logs "cloudflared.err"
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList @("tunnel","--url","http://127.0.0.1:8190","--no-autoupdate") -RedirectStandardOutput $TunnelLog -RedirectStandardError $TunnelErr -PassThru
Set-Content (Join-Path $Root "cloudflared.pid") $TunnelProc.Id

$TunnelUrl = $null
for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  $logText = ""
  if (Test-Path $TunnelErr) { $logText += Get-Content $TunnelErr -Raw }
  if (Test-Path $TunnelLog) { $logText += Get-Content $TunnelLog -Raw }
  $match = [regex]::Match($logText, "https://[a-z0-9-]+\.trycloudflare\.com")
  if ($match.Success) { $TunnelUrl = $match.Value; break }
}
if (-not $TunnelUrl) { throw "Quick Tunnel não retornou URL. Consulte $TunnelErr" }

@"
ComfyUI URL: $TunnelUrl
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = $TunnelUrl
COMFYUI_PUBLIC_URL = $TunnelUrl
COMFYUI_API_TOKEN = $($secret.token)  [criar como Secret]
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

Write-Host ""
Write-Host "NASH × ComfyUI iniciado." -ForegroundColor Green
Write-Host "URL HTTPS: $TunnelUrl"
Write-Host "Credenciais protegidas salvas em: $PrivateFile"
Write-Host "Abra a URL no navegador e use o usuário/senha Basic Auth do arquivo."
Write-Host "Depois, em ComfyUI → Settings → PRYX ComfyUI Higgsfield → Credentials, conecte sua chave API Higgsfield."
Write-Host "No Cloudflare Worker do NASH, configure COMFYUI_BASE_URL e COMFYUI_PUBLIC_URL como variáveis e COMFYUI_API_TOKEN como Secret."
Write-Host "O PC precisa permanecer ligado enquanto o iPhone usar o ComfyUI. O Quick Tunnel muda de URL quando for recriado."
) { throw "Use Python 3.11, 3.12 ou 3.13. Versão detectada: $PythonVersion" }

if (-not (Test-Path $Comfy)) {
  & $Git clone https://github.com/comfyanonymous/ComfyUI.git $Comfy
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar ComfyUI." }
}
if (-not (Test-Path (Join-Path $Venv "Scripts\python.exe"))) {
  & $Python -m venv $Venv
  if ($LASTEXITCODE -ne 0) { throw "Falha ao criar ambiente Python." }
}
$Vpy = Join-Path $Venv "Scripts\python.exe"
& $Vpy -m pip install --upgrade pip
# CPU-only: ComfyUI será apenas o orquestrador. Higgsfield executa a geração na nuvem.
& $Vpy -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar PyTorch CPU." }
& $Vpy -m pip install -r (Join-Path $Comfy "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências do ComfyUI." }

$Plugin = Join-Path $Comfy "custom_nodes\pryx-comfyui-higgsfield"
$Pin = "e74bbf597f4fe15014f94f472124bf168662b034"
if (-not (Test-Path $Plugin)) {
  & $Git clone https://github.com/PRYX-STUDIO/pryx-comfyui-higgsfield.git $Plugin
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar PRYX ComfyUI Higgsfield." }
}
& $Git -C $Plugin fetch origin $Pin
& $Git -C $Plugin checkout $Pin
if ($LASTEXITCODE -ne 0) { throw "Falha ao fixar a revisão PRYX validada." }
& $Vpy -m pip install -r (Join-Path $Plugin "requirements.txt")
& $Vpy -m pip install aiohttp
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências PRYX/gateway." }

$GatewaySource = Join-Path $Root "nash_comfyui_gateway.py"
$GatewayRepo = Join-Path $PSScriptRoot "nash_comfyui_gateway.py"
if (-not (Test-Path $GatewayRepo)) { throw "Coloque este script na pasta scripts do repositório NASH junto de nash_comfyui_gateway.py." }
Copy-Item $GatewayRepo $GatewaySource -Force

$secretJson = & $Vpy -c "import secrets,json; print(json.dumps({'token':secrets.token_urlsafe(48),'password':secrets.token_urlsafe(24)}))"
$secret = $secretJson | ConvertFrom-Json
$User = "nash"
$PrivateFile = Join-Path $Root "private-credentials.txt"
@"
ComfyUI URL: preencherá quando o Quick Tunnel iniciar
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = URL HTTPS do Quick Tunnel
COMFYUI_PUBLIC_URL = a mesma URL HTTPS
COMFYUI_API_TOKEN = token Bearer acima (criar como Secret)
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

$env:NASH_COMFY_TOKEN = $secret.token
$env:NASH_COMFY_BASIC_USER = $User
$env:NASH_COMFY_BASIC_PASSWORD = $secret.password
$env:NASH_COMFY_UPSTREAM = "http://127.0.0.1:8188"
$env:NASH_COMFY_GATEWAY_PORT = "8190"

$ComfyLog = Join-Path $Logs "comfyui.log"
$ComfyErr = Join-Path $Logs "comfyui.err"
$ComfyProc = Start-Process -FilePath $Vpy -ArgumentList @("main.py","--listen","127.0.0.1","--port","8188","--cpu") -WorkingDirectory $Comfy -RedirectStandardOutput $ComfyLog -RedirectStandardError $ComfyErr -PassThru
Set-Content (Join-Path $Root "comfyui.pid") $ComfyProc.Id

$ready = $false
for ($i=0; $i -lt 90; $i++) {
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:8188/system_stats" -TimeoutSec 3 | Out-Null
    $ready = $true
    break
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw "ComfyUI não iniciou. Consulte $ComfyLog" }

$GatewayLog = Join-Path $Logs "gateway.log"
$GatewayErr = Join-Path $Logs "gateway.err"
$GatewayProc = Start-Process -FilePath $Vpy -ArgumentList @($GatewaySource) -WorkingDirectory $Root -RedirectStandardOutput $GatewayLog -RedirectStandardError $GatewayErr -PassThru
Set-Content (Join-Path $Root "gateway.pid") $GatewayProc.Id
$gatewayReady = $false
for ($i=0; $i -lt 30; $i++) {
  try {
    $headers = @{ Authorization = "Bearer $($secret.token)" }
    Invoke-RestMethod -Uri "http://127.0.0.1:8190/nash-gateway/health" -Headers $headers -TimeoutSec 2 | Out-Null
    $gatewayReady = $true
    break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $gatewayReady) { throw "Gateway autenticado não iniciou. Consulte $GatewayErr" }

$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
$CloudflaredExe = if ($Cloudflared) { $Cloudflared.Source } else { Join-Path $Root "cloudflared.exe" }
if (-not $Cloudflared) {
  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $CloudflaredExe
}
$TunnelLog = Join-Path $Logs "cloudflared.log"
$TunnelErr = Join-Path $Logs "cloudflared.err"
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList @("tunnel","--url","http://127.0.0.1:8190","--no-autoupdate") -RedirectStandardOutput $TunnelLog -RedirectStandardError $TunnelErr -PassThru
Set-Content (Join-Path $Root "cloudflared.pid") $TunnelProc.Id

$TunnelUrl = $null
for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  $logText = ""
  if (Test-Path $TunnelErr) { $logText += Get-Content $TunnelErr -Raw }
  if (Test-Path $TunnelLog) { $logText += Get-Content $TunnelLog -Raw }
  $match = [regex]::Match($logText, "https://[a-z0-9-]+\.trycloudflare\.com")
  if ($match.Success) { $TunnelUrl = $match.Value; break }
}
if (-not $TunnelUrl) { throw "Quick Tunnel não retornou URL. Consulte $TunnelErr" }

@"
ComfyUI URL: $TunnelUrl
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = $TunnelUrl
COMFYUI_PUBLIC_URL = $TunnelUrl
COMFYUI_API_TOKEN = $($secret.token)  [criar como Secret]
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

Write-Host ""
Write-Host "NASH × ComfyUI iniciado." -ForegroundColor Green
Write-Host "URL HTTPS: $TunnelUrl"
Write-Host "Credenciais protegidas salvas em: $PrivateFile"
Write-Host "Abra a URL no navegador e use o usuário/senha Basic Auth do arquivo."
Write-Host "Depois, em ComfyUI → Settings → PRYX ComfyUI Higgsfield → Credentials, conecte sua chave API Higgsfield."
Write-Host "No Cloudflare Worker do NASH, configure COMFYUI_BASE_URL e COMFYUI_PUBLIC_URL como variáveis e COMFYUI_API_TOKEN como Secret."
Write-Host "O PC precisa permanecer ligado enquanto o iPhone usar o ComfyUI. O Quick Tunnel muda de URL quando for recriado."
) { throw "Use Python 3.11, 3.12 ou 3.13. Versão detectada: $PythonVersion" }

if (-not (Test-Path $Comfy)) {
  & $Git clone https://github.com/comfyanonymous/ComfyUI.git $Comfy
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar ComfyUI." }
}
if (-not (Test-Path (Join-Path $Venv "Scripts\python.exe"))) {
  & $Python -m venv $Venv
  if ($LASTEXITCODE -ne 0) { throw "Falha ao criar ambiente Python." }
}
$Vpy = Join-Path $Venv "Scripts\python.exe"
& $Vpy -m pip install --upgrade pip
# CPU-only: ComfyUI será apenas o orquestrador. Higgsfield executa a geração na nuvem.
& $Vpy -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar PyTorch CPU." }
& $Vpy -m pip install -r (Join-Path $Comfy "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências do ComfyUI." }

$Plugin = Join-Path $Comfy "custom_nodes\pryx-comfyui-higgsfield"
$Pin = "e74bbf597f4fe15014f94f472124bf168662b034"
if (-not (Test-Path $Plugin)) {
  & $Git clone https://github.com/PRYX-STUDIO/pryx-comfyui-higgsfield.git $Plugin
  if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar PRYX ComfyUI Higgsfield." }
}
& $Git -C $Plugin fetch origin $Pin
& $Git -C $Plugin checkout $Pin
if ($LASTEXITCODE -ne 0) { throw "Falha ao fixar a revisão PRYX validada." }
& $Vpy -m pip install -r (Join-Path $Plugin "requirements.txt")
& $Vpy -m pip install aiohttp
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependências PRYX/gateway." }

$GatewaySource = Join-Path $Root "nash_comfyui_gateway.py"
$GatewayRepo = Join-Path $PSScriptRoot "nash_comfyui_gateway.py"
if (-not (Test-Path $GatewayRepo)) { throw "Coloque este script na pasta scripts do repositório NASH junto de nash_comfyui_gateway.py." }
Copy-Item $GatewayRepo $GatewaySource -Force

$secretJson = & $Vpy -c "import secrets,json; print(json.dumps({'token':secrets.token_urlsafe(48),'password':secrets.token_urlsafe(24)}))"
$secret = $secretJson | ConvertFrom-Json
$User = "nash"
$PrivateFile = Join-Path $Root "private-credentials.txt"
@"
ComfyUI URL: preencherá quando o Quick Tunnel iniciar
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = URL HTTPS do Quick Tunnel
COMFYUI_PUBLIC_URL = a mesma URL HTTPS
COMFYUI_API_TOKEN = token Bearer acima (criar como Secret)
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

$env:NASH_COMFY_TOKEN = $secret.token
$env:NASH_COMFY_BASIC_USER = $User
$env:NASH_COMFY_BASIC_PASSWORD = $secret.password
$env:NASH_COMFY_UPSTREAM = "http://127.0.0.1:8188"
$env:NASH_COMFY_GATEWAY_PORT = "8190"

$ComfyLog = Join-Path $Logs "comfyui.log"
$ComfyErr = Join-Path $Logs "comfyui.err"
$ComfyProc = Start-Process -FilePath $Vpy -ArgumentList @("main.py","--listen","127.0.0.1","--port","8188","--cpu") -WorkingDirectory $Comfy -RedirectStandardOutput $ComfyLog -RedirectStandardError $ComfyErr -PassThru
Set-Content (Join-Path $Root "comfyui.pid") $ComfyProc.Id

$ready = $false
for ($i=0; $i -lt 90; $i++) {
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:8188/system_stats" -TimeoutSec 3 | Out-Null
    $ready = $true
    break
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw "ComfyUI não iniciou. Consulte $ComfyLog" }

$GatewayLog = Join-Path $Logs "gateway.log"
$GatewayErr = Join-Path $Logs "gateway.err"
$GatewayProc = Start-Process -FilePath $Vpy -ArgumentList @($GatewaySource) -WorkingDirectory $Root -RedirectStandardOutput $GatewayLog -RedirectStandardError $GatewayErr -PassThru
Set-Content (Join-Path $Root "gateway.pid") $GatewayProc.Id
$gatewayReady = $false
for ($i=0; $i -lt 30; $i++) {
  try {
    $headers = @{ Authorization = "Bearer $($secret.token)" }
    Invoke-RestMethod -Uri "http://127.0.0.1:8190/nash-gateway/health" -Headers $headers -TimeoutSec 2 | Out-Null
    $gatewayReady = $true
    break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $gatewayReady) { throw "Gateway autenticado não iniciou. Consulte $GatewayErr" }

$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
$CloudflaredExe = if ($Cloudflared) { $Cloudflared.Source } else { Join-Path $Root "cloudflared.exe" }
if (-not $Cloudflared) {
  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $CloudflaredExe
}
$TunnelLog = Join-Path $Logs "cloudflared.log"
$TunnelErr = Join-Path $Logs "cloudflared.err"
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList @("tunnel","--url","http://127.0.0.1:8190","--no-autoupdate") -RedirectStandardOutput $TunnelLog -RedirectStandardError $TunnelErr -PassThru
Set-Content (Join-Path $Root "cloudflared.pid") $TunnelProc.Id

$TunnelUrl = $null
for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  $logText = ""
  if (Test-Path $TunnelErr) { $logText += Get-Content $TunnelErr -Raw }
  if (Test-Path $TunnelLog) { $logText += Get-Content $TunnelLog -Raw }
  $match = [regex]::Match($logText, "https://[a-z0-9-]+\.trycloudflare\.com")
  if ($match.Success) { $TunnelUrl = $match.Value; break }
}
if (-not $TunnelUrl) { throw "Quick Tunnel não retornou URL. Consulte $TunnelErr" }

@"
ComfyUI URL: $TunnelUrl
Usuário Basic Auth: $User
Senha Basic Auth: $($secret.password)
Token Bearer para o Worker NASH: $($secret.token)

Cloudflare Worker:
COMFYUI_BASE_URL = $TunnelUrl
COMFYUI_PUBLIC_URL = $TunnelUrl
COMFYUI_API_TOKEN = $($secret.token)  [criar como Secret]
"@ | Set-Content -Path $PrivateFile -Encoding UTF8
icacls $PrivateFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

Write-Host ""
Write-Host "NASH × ComfyUI iniciado." -ForegroundColor Green
Write-Host "URL HTTPS: $TunnelUrl"
Write-Host "Credenciais protegidas salvas em: $PrivateFile"
Write-Host "Abra a URL no navegador e use o usuário/senha Basic Auth do arquivo."
Write-Host "Depois, em ComfyUI → Settings → PRYX ComfyUI Higgsfield → Credentials, conecte sua chave API Higgsfield."
Write-Host "No Cloudflare Worker do NASH, configure COMFYUI_BASE_URL e COMFYUI_PUBLIC_URL como variáveis e COMFYUI_API_TOKEN como Secret."
Write-Host "O PC precisa permanecer ligado enquanto o iPhone usar o ComfyUI. O Quick Tunnel muda de URL quando for recriado."
