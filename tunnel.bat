@echo off
title Messenger Tunnel
:loop
echo [%date% %time%] Запуск туннеля...
ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R 80:localhost:3000 serveo.net
echo [%date% %time%] Туннель оборвался. Переподключение через 3 сек...
timeout /t 3 /nobreak >nul
goto loop
