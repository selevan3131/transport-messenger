// Обёртка над Socket.io клиентом с надёжным переподключением
class ChatSocket {
  constructor() {
    this.socket = null;
    this.handlers = {};
    this.pendingMessages = []; // Очередь неотправленных сообщений
    this.reconnectCount = 0;
  }

  // Подключение к серверу
  connect() {
    const token = localStorage.getItem('token');
    if (!token) {
      window.location.href = '/';
      return;
    }

    this.socket = io({
      auth: { token },
      transports: ['polling', 'websocket'],
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: Infinity, // Бесконечные попытки
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000, // Макс. задержка 15 сек
      randomizationFactor: 0.3,
      timeout: 15000
    });

    this.socket.on('connect', () => {
      console.log('Подключено к серверу (попытка #' + this.reconnectCount + ')');
      this.reconnectCount = 0;
      this._trigger('connected');

      // Отправляем накопленные сообщения
      this._flushPendingMessages();
    });

    this.socket.on('disconnect', (reason) => {
      console.log('Отключено от сервера:', reason);
      this._trigger('disconnected', reason);

      // Если сервер разорвал — переподключаемся
      if (reason === 'io server disconnect') {
        this.socket.connect();
      }
    });

    this.socket.on('reconnect_attempt', (attempt) => {
      this.reconnectCount = attempt;
      this._trigger('reconnecting', attempt);
    });

    this.socket.on('reconnect', () => {
      console.log('Переподключение успешно');
      this._trigger('reconnected');
    });

    this.socket.on('connect_error', (err) => {
      console.error('Ошибка подключения:', err.message);
      if (err.message === 'Требуется авторизация' || err.message === 'Неверный токен') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/';
      }
    });

    // Входящее сообщение
    this.socket.on('message:new', (msg) => this._trigger('messageNew', msg));
    // Подтверждение отправки
    this.socket.on('message:sent', (msg) => this._trigger('messageSent', msg));
    // Сообщения прочитаны
    this.socket.on('message:read-ack', (data) => this._trigger('messageRead', data));
    // Сообщение доставлено
    this.socket.on('message:delivered', (data) => this._trigger('messageDelivered', data));
    // Сообщение переслано
    this.socket.on('message:forwarded', (data) => this._trigger('messageForwarded', data));
    // Статусы пользователей
    this.socket.on('user:online', (data) => this._trigger('userOnline', data));
    this.socket.on('user:offline', (data) => this._trigger('userOffline', data));
    this.socket.on('users:online-list', (ids) => this._trigger('onlineList', ids));
    // Набор текста
    this.socket.on('typing:start', (data) => this._trigger('typingStart', data));
    this.socket.on('typing:stop', (data) => this._trigger('typingStop', data));

    // Пинг каждые 25 сек для поддержания соединения через туннель
    this._keepAliveInterval = setInterval(() => {
      if (this.socket && this.socket.connected) {
        this.socket.emit('ping');
      }
    }, 25000);
  }

  // Отправить сообщение (с очередью при офлайне)
  sendMessage(receiverId, text, filePath, fileName, forwardedFrom) {
    const msg = { receiverId, text, filePath, fileName, forwardedFrom };
    if (this.socket && this.socket.connected) {
      this.socket.emit('message:send', msg);
    } else {
      // Сохраняем в очередь
      this.pendingMessages.push(msg);
      console.log('Сообщение добавлено в очередь (нет соединения)');
    }
  }

  // Отправить накопленные сообщения
  _flushPendingMessages() {
    while (this.pendingMessages.length > 0) {
      const msg = this.pendingMessages.shift();
      this.socket.emit('message:send', msg);
      console.log('Отправлено из очереди:', msg.text || '[файл]');
    }
  }

  // Пометить прочитанным
  markRead(senderId) {
    if (this.socket) this.socket.emit('message:read', { senderId });
  }

  // Индикатор набора
  startTyping(receiverId) {
    if (this.socket && this.socket.connected) this.socket.emit('typing:start', { receiverId });
  }

  stopTyping(receiverId) {
    if (this.socket && this.socket.connected) this.socket.emit('typing:stop', { receiverId });
  }

  // Подписка на события
  on(event, handler) {
    if (!this.handlers[event]) this.handlers[event] = [];
    this.handlers[event].push(handler);
  }

  _trigger(event, data) {
    if (this.handlers[event]) {
      this.handlers[event].forEach(h => h(data));
    }
  }
}
