@echo off
cd /d C:\Users\thrisha\Downloads\Velzenix-POS\Velzenix-POS
start cmd /k npm start
timeout /t 25
cloudflared.exe tunnel --url http://localhost:5555
