// Модуль уведомлений: звук + всплывающие + мигание заголовка

const Notify = {
  _originalTitle: document.title,
  _blinkInterval: null,
  _audioCtx: null,
  _permitted: false,
  _audioUnlocked: false,

  // Инициализация
  init() {
    // Запрашиваем разрешение на уведомления при первом клике пользователя
    const requestOnClick = () => {
      this._unlockAudio();
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().then((p) => {
          this._permitted = (p === 'granted');
        });
      } else if ('Notification' in window && Notification.permission === 'granted') {
        this._permitted = true;
      }
      document.removeEventListener('click', requestOnClick);
    };
    document.addEventListener('click', requestOnClick);

    // Если уже разрешено
    if ('Notification' in window && Notification.permission === 'granted') {
      this._permitted = true;
    }

    // Сбрасываем мигание при фокусе
    window.addEventListener('focus', () => this.stopBlink());
  },

  // Разблокировать AudioContext (требуется пользовательское действие)
  _unlockAudio() {
    if (this._audioUnlocked) return;
    try {
      this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      // Играем тишину чтобы разблокировать
      const buf = this._audioCtx.createBuffer(1, 1, 22050);
      const src = this._audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this._audioCtx.destination);
      src.start(0);
      this._audioUnlocked = true;
    } catch (e) {}
  },

  // Воспроизвести звук уведомления
  playSound() {
    try {
      if (!this._audioCtx || this._audioCtx.state === 'closed') {
        this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      const ctx = this._audioCtx;

      // Если контекст приостановлен — возобновляем
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      // Первый тон
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.value = 880;
      gain1.gain.setValueAtTime(0.3, ctx.currentTime);
      gain1.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(ctx.currentTime);
      osc1.stop(ctx.currentTime + 0.3);

      // Второй тон (выше, с задержкой)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.value = 1100;
      gain2.gain.setValueAtTime(0.25, ctx.currentTime + 0.15);
      gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(ctx.currentTime + 0.15);
      osc2.stop(ctx.currentTime + 0.5);
    } catch (e) {
      console.warn('Не удалось воспроизвести звук:', e);
    }
  },

  // Всплывающее уведомление браузера
  showPopup(title, body) {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
      const notification = new Notification(title, {
        body: body,
        icon: '/css/msg-icon.svg',
        tag: 'messenger-' + Date.now(), // уникальный тег — не заменяет предыдущие
        requireInteraction: false,
        silent: true // звук играем сами
      });

      notification.onclick = () => {
        window.focus();
        notification.close();
      };

      setTimeout(() => notification.close(), 6000);
    } catch (e) {
      // На мобильных Notification может быть недоступен без Service Worker
      console.warn('Ошибка уведомления:', e);
    }
  },

  // Мигание заголовка вкладки
  startBlink(text) {
    if (this._blinkInterval) return;
    let show = true;
    this._blinkInterval = setInterval(() => {
      document.title = show ? text : this._originalTitle;
      show = !show;
    }, 1000);
  },

  stopBlink() {
    if (this._blinkInterval) {
      clearInterval(this._blinkInterval);
      this._blinkInterval = null;
      document.title = this._originalTitle;
    }
  },

  // Главный метод — вызвать при новом сообщении
  notifyNewMessage(senderName, messageText) {
    // Звук играем ВСЕГДА (и в активной вкладке тоже)
    this.playSound();

    const body = messageText || 'Отправлен файл';
    const shortBody = body.length > 60 ? body.slice(0, 60) + '...' : body;

    // Всплывающее — всегда (и в активной вкладке тоже, чтобы не пропустить)
    this.showPopup(senderName, shortBody);

    // Мигание заголовка — только если вкладка не в фокусе
    if (!document.hasFocus()) {
      this.startBlink('Новое сообщение!');
    }
  }
};
