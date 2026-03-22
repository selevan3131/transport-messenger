#!/bin/bash
# Скрипт запуска мессенджера + туннеля
# Использование: bash start.sh

export PATH="/c/Program Files/nodejs:$PATH"
cd "$(dirname "$0")"

# Убиваем старые процессы
echo "Останавливаю старые процессы..."
powershell -Command "Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force" 2>/dev/null

# Запускаем сервер
echo "Запускаю сервер..."
node server/app.js &
SERVER_PID=$!
sleep 2

# Проверяем что сервер запустился
if ! curl -s http://localhost:3000/ > /dev/null 2>&1; then
  echo "ОШИБКА: Сервер не запустился!"
  exit 1
fi
echo "Сервер работает на http://localhost:3000"

# Запускаем туннель
echo "Запускаю туннель..."
ssh -R 80:localhost:3000 serveo.net 2>&1 | while read line; do
  if echo "$line" | grep -q "Forwarding HTTP"; then
    URL=$(echo "$line" | grep -oE 'https://[^ ]+')
    echo ""
    echo "============================================"
    echo "  ССЫЛКА ДЛЯ ВОДИТЕЛЕЙ:"
    echo "  $URL"
    echo "============================================"
    echo ""
    # Сохраняем ссылку в файл
    echo "$URL" > current-url.txt
    echo "Ссылка сохранена в current-url.txt"
  fi
  echo "$line"
done

wait $SERVER_PID
