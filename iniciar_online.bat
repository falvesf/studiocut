@echo off
title StudioCut - Online (Cloudflare Tunnel)
cd /d "%~dp0"
echo ========================================================
echo    StudioCut - Editor de Video Inteligente (Online)
echo    Cloudflare Tunnel + Aceleracao por Hardware
echo ========================================================
echo.

if not exist "dist\index.html" (
    echo Build do frontend nao encontrado. Gerando dist\...
    call npm run build
    if errorlevel 1 (
        echo Erro ao gerar o build. Verifique as dependencias com npm install.
        pause
        exit /b 1
    )
)

set "CF_CMD=cloudflared"
where cloudflared >nul 2>&1
if errorlevel 1 (
    if exist "%ProgramFiles%\cloudflared\cloudflared.exe" (
        set "CF_CMD=%ProgramFiles%\cloudflared\cloudflared.exe"
    ) else if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" (
        set "CF_CMD=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
    ) else (
        echo [ERRO] cloudflared nao encontrado no sistema.
        echo Instale com: winget install --id Cloudflare.cloudflared
        pause
        exit /b 1
    )
)

echo Iniciando servidor StudioCut na porta 4000 em outra janela...
start "StudioCut Server" cmd /k "cd /d "%~dp0" && node server/server.js"

timeout /t 3 /nobreak >nul

echo.
echo Iniciando Cloudflare Tunnel...
echo Copie o link https://....trycloudflare.com exibido abaixo para acessar online.
echo Feche esta janela para encerrar o tunel quando terminar.
echo.
"%CF_CMD%" tunnel --url http://localhost:4000
pause
