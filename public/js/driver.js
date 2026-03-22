// ===================================================================
// Интерфейс водителя — полная версия
// ===================================================================

// Проверка авторизации
const token = localStorage.getItem('token');
const user = JSON.parse(localStorage.getItem('user') || 'null');
if (!token || !user || user.role !== 'driver') {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
}

// ===== ЭЛЕМЕНТЫ =====
const messagesArea = document.getElementById('messagesArea');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const attachBtn = document.getElementById('attachBtn');
const fileInput = document.getElementById('fileInput');
const videoInput = document.getElementById('videoInput');
const filePreview = document.getElementById('filePreview');
const fileNameEl = document.getElementById('fileName');
const removeFileBtn = document.getElementById('removeFile');
const typingIndicator = document.getElementById('typingIndicator');
const connectionStatus = document.getElementById('connectionStatus');
const dispatcherStatus = document.getElementById('dispatcherStatus');
const headerTitle = document.getElementById('headerTitle');
const logoutBtn = document.getElementById('logoutBtn');
const menuBtn = document.getElementById('menuBtn');
const shiftBtn = document.getElementById('shiftBtn');
const voiceBtn = document.getElementById('voiceBtn');
const videoRecordBtn = document.getElementById('videoRecordBtn');
const sosBtn = document.getElementById('sosBtn');
const priorityToggle = document.getElementById('priorityToggle');
const quickRepliesContainer = document.getElementById('quickReplies');

// Табы
const tabs = document.querySelectorAll('#driverTabs .tab');
const tabContents = {
  chat: document.getElementById('tabChat'),
  tasks: document.getElementById('tabTasks'),
  fuel: document.getElementById('tabFuel'),
  docs: document.getElementById('tabDocs'),
  vehicle: document.getElementById('tabVehicle'),
  inspect: document.getElementById('tabInspect')
};

// Меню
const menuModal = document.getElementById('menuModal');
const closeMenuBtn = document.getElementById('closeMenu');
const darkModeToggle = document.getElementById('darkModeToggle');
const gpsToggle = document.getElementById('gpsToggle');

// Топливо
const fuelForm = document.getElementById('fuelForm');
const fuelList = document.getElementById('fuelList');

// Задания и документы
const tasksList = document.getElementById('tasksList');
const docsList = document.getElementById('docsList');

// Ответ / редактирование
const replyPreview = document.getElementById('replyPreview');
const replyPreviewText = document.getElementById('replyPreviewText');
const replyPreviewClose = document.getElementById('replyPreviewClose');
const editPreview = document.getElementById('editPreview');
const editPreviewText = document.getElementById('editPreviewText');
const editPreviewClose = document.getElementById('editPreviewClose');

// Контекстное меню
const contextMenu = document.getElementById('contextMenu');
const emojiPicker = document.getElementById('emojiPicker');

// Подпись
const signatureModal = document.getElementById('signatureModal');
const signatureCanvas = document.getElementById('signatureCanvas');
const signatureClearBtn = document.getElementById('signatureClear');
const signatureSaveBtn = document.getElementById('signatureSave');
const signatureCloseBtn = document.getElementById('signatureClose');

// ===== СОСТОЯНИЕ =====
let dispatcherId = null;
let pendingFile = null;
let typingTimeout = null;
let currentShift = null;
let gpsIntervalId = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let isVideoRecording = false;
let videoMediaRecorder = null;
let videoChunks = [];
let isPriority = false;
let replyToId = null;
let editingMessageId = null;
let contextMessageId = null;
let contextMessageOwn = false;
let longPressTimer = null;
let signatureTaskId = null;
let signatureCtx = null;
let signatureDrawing = false;
let inspectionPhotos = {}; // { itemName: filePath }

// ===== ИНИЦИАЛИЗАЦИЯ =====
Notify.init();

// Тёмная тема — восстановление
if (localStorage.getItem('darkMode') === '1') {
  document.body.classList.add('dark-theme');
  darkModeToggle.checked = true;
}

// GPS — восстановление
if (localStorage.getItem('gpsEnabled') === '1') {
  gpsToggle.checked = true;
}

// ===== ТАБЫ =====
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    Object.values(tabContents).forEach(c => c.classList.remove('active'));
    tabContents[target].classList.add('active');

    // Подгружаем данные при переключении
    if (target === 'tasks') loadTasks();
    if (target === 'fuel') loadFuelHistory();
    if (target === 'docs') loadDocuments();
    if (target === 'chat') scrollToBottom();
    if (target === 'vehicle') loadVehicleTab();
    if (target === 'inspect') loadInspectionTab();
  });
});

// ===== SOCKET.IO =====
const chat = new ChatSocket();

chat.on('connected', () => {
  connectionStatus.classList.remove('visible');
  loadHistory();
  loadCurrentShift();
  loadQuickReplies();
});

chat.on('disconnected', () => {
  connectionStatus.classList.add('visible');
});

// Новое входящее сообщение
chat.on('messageNew', (msg) => {
  appendMessage(msg, 'received');
  scrollToBottom();
  Notify.notifyNewMessage('Диспетчер', msg.text);
  chat.markRead(msg.sender_id);
});

// Подтверждение отправки
chat.on('messageSent', (msg) => {
  appendMessage(msg, 'sent');
  scrollToBottom();
});

// Галочка: доставлено
chat.on('messageDelivered', (data) => {
  const el = messagesArea.querySelector(`.message[data-id="${data.messageId}"] .msg-status`);
  if (el) { el.textContent = '✓'; el.title = 'Доставлено'; }
});

// Галочка: прочитано
chat.on('messageRead', (data) => {
  messagesArea.querySelectorAll('.message.sent .msg-status').forEach(el => {
    el.textContent = '✓✓';
    el.classList.add('read');
    el.title = 'Прочитано';
  });
});

// Статусы онлайн
chat.on('userOnline', (data) => {
  if (data.userId === dispatcherId) dispatcherStatus.textContent = 'онлайн';
});

chat.on('userOffline', (data) => {
  if (data.userId === dispatcherId) dispatcherStatus.textContent = 'офлайн';
});

chat.on('onlineList', (ids) => {
  if (dispatcherId && ids.includes(dispatcherId)) dispatcherStatus.textContent = 'онлайн';
});

// Набор текста
chat.on('typingStart', () => {
  typingIndicator.textContent = 'Диспетчер печатает...';
});

chat.on('typingStop', () => {
  typingIndicator.textContent = '';
});

chat.connect();

// Подписка на дополнительные события сокета
function setupExtraSocketEvents() {
  if (!chat.socket) return;

  // Рассылка
  chat.socket.on('broadcast:new', (data) => {
    const div = document.createElement('div');
    div.className = 'message broadcast';
    div.innerHTML = '<div class="broadcast-label">Рассылка</div>'
      + '<div class="text">' + escapeHtml(data.text) + '</div>'
      + '<span class="time">' + (data.created_at || '') + '</span>';
    messagesArea.appendChild(div);
    scrollToBottom();
    Notify.notifyNewMessage('Рассылка', data.text);
  });

  // Обновление задания
  chat.socket.on('task:updated', () => {
    if (tabContents.tasks.classList.contains('active')) loadTasks();
  });

  // Реакция обновлена
  chat.socket.on('message:reaction-update', (data) => {
    updateReactionsUI(data.messageId, data.reactions || []);
  });

  // Сообщение отредактировано
  chat.socket.on('message:edited', (data) => {
    const msgEl = messagesArea.querySelector(`.message[data-id="${data.messageId}"]`);
    if (msgEl) {
      const textEl = msgEl.querySelector('.text');
      if (textEl) {
        textEl.innerHTML = escapeHtml(data.text) + ' <span class="edited-label">(ред.)</span>';
      }
    }
  });

  // Сообщение удалено
  chat.socket.on('message:deleted', (data) => {
    const msgEl = messagesArea.querySelector(`.message[data-id="${data.messageId}"]`);
    if (msgEl) {
      msgEl.classList.add('deleted');
      const textEl = msgEl.querySelector('.text');
      if (textEl) textEl.textContent = 'Сообщение удалено';
      // Убираем вложения
      const att = msgEl.querySelector('.attachment');
      if (att) att.remove();
      // Убираем реакции
      const react = msgEl.querySelector('.reactions-bar');
      if (react) react.remove();
    }
  });
}

// Ждём подключения сокета
const waitSocket = setInterval(() => {
  if (chat.socket && chat.socket.connected) {
    setupExtraSocketEvents();
    clearInterval(waitSocket);
  }
}, 200);

// ===== ЗАГРУЗКА ШАБЛОНОВ БЫСТРЫХ ОТВЕТОВ =====
async function loadQuickReplies() {
  try {
    const res = await fetch('/api/templates?role=driver', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) {
      // Фоллбэк — стандартные кнопки
      setDefaultQuickReplies();
      return;
    }
    const templates = await res.json();
    if (!templates.length) {
      setDefaultQuickReplies();
      return;
    }

    quickRepliesContainer.innerHTML = '';
    templates.forEach(t => {
      const btn = document.createElement('button');
      btn.className = 'qr-btn';
      btn.dataset.text = t.text;
      btn.textContent = t.title || t.text;
      quickRepliesContainer.appendChild(btn);
    });
    bindQuickReplies();
  } catch {
    setDefaultQuickReplies();
  }
}

function setDefaultQuickReplies() {
  const defaults = ['Принял', 'В пути', 'На месте', 'Задержка', 'Готово'];
  quickRepliesContainer.innerHTML = '';
  defaults.forEach(text => {
    const btn = document.createElement('button');
    btn.className = 'qr-btn';
    btn.dataset.text = text;
    btn.textContent = text;
    quickRepliesContainer.appendChild(btn);
  });
  bindQuickReplies();
}

function bindQuickReplies() {
  quickRepliesContainer.querySelectorAll('.qr-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!dispatcherId) return;
      chat.sendMessage(dispatcherId, btn.dataset.text, null, null);
    });
  });
}

// ===== ЗАГРУЗКА ИСТОРИИ ЧАТА =====
async function loadHistory() {
  try {
    const usersRes = await fetch('/api/users/dispatcher', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!usersRes.ok) return;
    const dispData = await usersRes.json();
    dispatcherId = dispData.id;
    headerTitle.textContent = dispData.display_name || 'Диспетчер';

    const res = await fetch('/api/messages/' + dispatcherId, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const messages = await res.json();

    messagesArea.innerHTML = '';
    messages.forEach(msg => {
      const type = msg.sender_id === user.id ? 'sent' : 'received';
      appendMessage(msg, type);
    });
    scrollToBottom();
    chat.markRead(dispatcherId);
  } catch (err) {
    console.error('Ошибка загрузки истории:', err);
  }
}

// ===== ОТОБРАЖЕНИЕ СООБЩЕНИЯ =====
function appendMessage(msg, type) {
  const div = document.createElement('div');
  div.className = 'message ' + type;
  div.dataset.id = msg.id;

  // Приоритет — красная рамка
  if (msg.isPriority || msg.is_priority) {
    div.classList.add('priority');
  }

  let content = '';

  // Метка пересылки
  if (msg.forwarded_from) {
    content += '<div class="forwarded-label">' + escapeHtml(msg.forwarded_from) + '</div>';
  }

  // Цитата ответа
  if (msg.reply_to_text || msg.replyTo) {
    const replyText = msg.reply_to_text || (msg.replyTo && msg.replyTo.text) || '';
    if (replyText) {
      content += '<div class="reply-quote" data-reply-id="' + (msg.reply_to_id || '') + '">'
        + '<span class="reply-quote-text">' + escapeHtml(replyText) + '</span></div>';
    }
  }

  if (msg.text) {
    const editedMark = msg.is_edited ? ' <span class="edited-label">(ред.)</span>' : '';
    content += '<div class="text">' + escapeHtml(msg.text) + editedMark + '</div>';
  }

  if (msg.file_path) {
    const ext = (msg.file_name || '').split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
      content += '<div class="attachment"><img src="/' + msg.file_path + '" alt="' + escapeHtml(msg.file_name) + '" onclick="window.open(this.src)"></div>';
    } else if (['mp3', 'ogg', 'wav'].includes(ext)) {
      content += '<div class="attachment"><audio controls src="/' + msg.file_path + '"></audio></div>';
    } else if (ext === 'webm') {
      // Определяем аудио или видео по имени файла
      if ((msg.file_name || '').startsWith('voice_')) {
        content += '<div class="attachment"><audio controls src="/' + msg.file_path + '"></audio>';
        // Показываем расшифровку если есть
        if (msg.transcription) {
          content += '<div class="transcription">' + escapeHtml(msg.transcription) + '</div>';
        }
        content += '</div>';
      } else if ((msg.file_name || '').startsWith('video_')) {
        content += '<div class="attachment"><video controls src="/' + msg.file_path + '" style="max-width:100%;border-radius:8px"></video></div>';
      } else {
        content += '<div class="attachment"><audio controls src="/' + msg.file_path + '"></audio></div>';
      }
    } else if (['mp4', 'mov', 'avi'].includes(ext)) {
      content += '<div class="attachment"><video controls src="/' + msg.file_path + '" style="max-width:100%;border-radius:8px"></video></div>';
    } else {
      content += '<div class="attachment"><a href="/' + msg.file_path + '" target="_blank">' + escapeHtml(msg.file_name || 'Файл') + '</a></div>';
    }
  }

  // Реакции
  const reactions = msg.reactions || [];
  if (reactions.length > 0) {
    content += buildReactionsHTML(reactions);
  }

  // Время + статус для отправленных
  let statusIcon = '';
  if (type === 'sent') {
    if (msg.is_read) {
      statusIcon = '<span class="msg-status read" title="Прочитано">✓✓</span>';
    } else {
      statusIcon = '<span class="msg-status" title="Отправлено">✓</span>';
    }
  }

  content += '<span class="time">' + formatTime(msg.created_at) + ' ' + statusIcon + '</span>';
  div.innerHTML = content;

  // Long-press / right-click для контекстного меню
  setupMessageContextMenu(div, msg, type);

  messagesArea.appendChild(div);
}

// Построение HTML для реакций
function buildReactionsHTML(reactions) {
  // Группируем по эмодзи
  const counts = {};
  reactions.forEach(r => {
    const emoji = r.emoji || r;
    if (!counts[emoji]) counts[emoji] = 0;
    counts[emoji]++;
  });

  let html = '<div class="reactions-bar">';
  Object.entries(counts).forEach(([emoji, count]) => {
    html += '<span class="reaction-badge">' + emoji + (count > 1 ? ' ' + count : '') + '</span>';
  });
  html += '</div>';
  return html;
}

// Обновить реакции на сообщении
function updateReactionsUI(messageId, reactions) {
  const msgEl = messagesArea.querySelector(`.message[data-id="${messageId}"]`);
  if (!msgEl) return;

  // Убираем старые реакции
  const oldBar = msgEl.querySelector('.reactions-bar');
  if (oldBar) oldBar.remove();

  if (reactions.length > 0) {
    const timeEl = msgEl.querySelector('.time');
    if (timeEl) {
      timeEl.insertAdjacentHTML('beforebegin', buildReactionsHTML(reactions));
    }
  }
}

// ===== КОНТЕКСТНОЕ МЕНЮ СООБЩЕНИЯ =====
function setupMessageContextMenu(div, msg, type) {
  let pressTimer = null;

  // Long-press на мобильных
  div.addEventListener('touchstart', (e) => {
    pressTimer = setTimeout(() => {
      e.preventDefault();
      showContextMenu(e.touches[0].clientX, e.touches[0].clientY, msg, type);
    }, 500);
  }, { passive: false });

  div.addEventListener('touchend', () => clearTimeout(pressTimer));
  div.addEventListener('touchmove', () => clearTimeout(pressTimer));

  // Правый клик на десктопе
  div.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, msg, type);
  });
}

function showContextMenu(x, y, msg, type) {
  contextMessageId = msg.id;
  contextMessageOwn = (type === 'sent');

  // Показываем/скрываем кнопки редактирования/удаления для своих сообщений
  contextMenu.querySelectorAll('.ctx-own-only').forEach(btn => {
    btn.style.display = contextMessageOwn ? 'block' : 'none';
  });

  // Позиционируем меню
  contextMenu.style.left = Math.min(x, window.innerWidth - 160) + 'px';
  contextMenu.style.top = Math.min(y, window.innerHeight - 180) + 'px';
  contextMenu.classList.add('active');

  // Сохраняем текст сообщения для ответа/редактирования
  contextMenu._msgText = msg.text || '';
}

// Обработчики контекстного меню
contextMenu.querySelectorAll('.ctx-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const action = btn.dataset.action;
    contextMenu.classList.remove('active');

    if (action === 'reply') {
      startReply(contextMessageId, contextMenu._msgText);
    } else if (action === 'react') {
      showEmojiPicker(contextMessageId);
    } else if (action === 'edit') {
      startEdit(contextMessageId, contextMenu._msgText);
    } else if (action === 'delete') {
      deleteMessage(contextMessageId);
    }
  });
});

// Закрытие меню при клике вне
document.addEventListener('click', () => {
  contextMenu.classList.remove('active');
  emojiPicker.classList.remove('active');
});

// ===== ОТВЕТ НА СООБЩЕНИЕ =====
function startReply(msgId, text) {
  replyToId = msgId;
  editingMessageId = null;
  editPreview.classList.remove('active');
  replyPreviewText.textContent = text ? (text.length > 60 ? text.slice(0, 60) + '...' : text) : '[файл]';
  replyPreview.classList.add('active');
  messageInput.focus();
}

replyPreviewClose.addEventListener('click', () => {
  replyToId = null;
  replyPreview.classList.remove('active');
});

// ===== РЕДАКТИРОВАНИЕ СООБЩЕНИЯ =====
function startEdit(msgId, text) {
  editingMessageId = msgId;
  replyToId = null;
  replyPreview.classList.remove('active');
  editPreviewText.textContent = text ? (text.length > 60 ? text.slice(0, 60) + '...' : text) : '';
  editPreview.classList.add('active');
  messageInput.value = text || '';
  messageInput.focus();
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + 'px';
}

editPreviewClose.addEventListener('click', () => {
  editingMessageId = null;
  editPreview.classList.remove('active');
  messageInput.value = '';
  messageInput.style.height = 'auto';
});

// ===== УДАЛЕНИЕ СООБЩЕНИЯ =====
async function deleteMessage(msgId) {
  if (!confirm('Удалить сообщение?')) return;
  try {
    await fetch('/api/messages/' + msgId, {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer ' + token }
    });
    // Также через сокет
    if (chat.socket) chat.socket.emit('message:delete', { messageId: msgId });

    // Обновляем UI
    const msgEl = messagesArea.querySelector(`.message[data-id="${msgId}"]`);
    if (msgEl) {
      msgEl.classList.add('deleted');
      const textEl = msgEl.querySelector('.text');
      if (textEl) textEl.textContent = 'Сообщение удалено';
      const att = msgEl.querySelector('.attachment');
      if (att) att.remove();
    }
  } catch (err) {
    console.error('Ошибка удаления:', err);
  }
}

// ===== ПАНЕЛЬ ЭМОДЗИ =====
function showEmojiPicker(msgId) {
  emojiPicker.dataset.msgId = msgId;
  emojiPicker.classList.add('active');

  // Позиционируем рядом с сообщением
  const msgEl = messagesArea.querySelector(`.message[data-id="${msgId}"]`);
  if (msgEl) {
    const rect = msgEl.getBoundingClientRect();
    emojiPicker.style.left = Math.min(rect.left, window.innerWidth - 220) + 'px';
    emojiPicker.style.top = Math.max(rect.top - 50, 10) + 'px';
  }
}

emojiPicker.querySelectorAll('.emoji-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const emoji = btn.dataset.emoji;
    const msgId = emojiPicker.dataset.msgId;
    emojiPicker.classList.remove('active');

    // Отправляем реакцию через API и сокет
    fetch('/api/messages/' + msgId + '/react', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji })
    }).catch(err => console.error('Ошибка реакции:', err));

    if (chat.socket) chat.socket.emit('message:react', { messageId: Number(msgId), emoji });
  });
});

// ===== ОТПРАВКА / РЕДАКТИРОВАНИЕ СООБЩЕНИЯ =====
async function sendMessage() {
  const text = messageInput.value.trim();

  // Режим редактирования
  if (editingMessageId) {
    if (!text) return;
    try {
      await fetch('/api/messages/' + editingMessageId + '/edit', {
        method: 'PUT',
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
      if (chat.socket) chat.socket.emit('message:edit', { messageId: editingMessageId, text });

      // Обновляем UI
      const msgEl = messagesArea.querySelector(`.message[data-id="${editingMessageId}"]`);
      if (msgEl) {
        const textEl = msgEl.querySelector('.text');
        if (textEl) textEl.innerHTML = escapeHtml(text) + ' <span class="edited-label">(ред.)</span>';
      }
    } catch (err) {
      console.error('Ошибка редактирования:', err);
    }

    editingMessageId = null;
    editPreview.classList.remove('active');
    messageInput.value = '';
    messageInput.style.height = 'auto';
    return;
  }

  // Обычная отправка
  if (!text && !pendingFile) return;
  if (!dispatcherId) return;

  let filePath = null;
  let fileName = null;

  if (pendingFile) {
    const uploadResult = await uploadFile(pendingFile, token);
    if (uploadResult) {
      filePath = uploadResult.filePath;
      fileName = uploadResult.fileName;
    }
    clearFile();
  }

  // Отправляем через сокет с расширенными параметрами
  const msgData = {
    receiverId: dispatcherId,
    text: text || null,
    filePath,
    fileName,
    replyToId: replyToId || undefined,
    isPriority: isPriority || undefined
  };

  if (chat.socket && chat.socket.connected) {
    chat.socket.emit('message:send', msgData);
  } else {
    chat.sendMessage(dispatcherId, text || null, filePath, fileName);
  }

  messageInput.value = '';
  messageInput.style.height = 'auto';

  // Сбрасываем ответ
  if (replyToId) {
    replyToId = null;
    replyPreview.classList.remove('active');
  }

  // Сбрасываем приоритет
  if (isPriority) {
    isPriority = false;
    priorityToggle.classList.remove('active');
  }

  if (typingTimeout) {
    clearTimeout(typingTimeout);
    chat.stopTyping(dispatcherId);
  }
}

// Обработчики отправки
sendBtn.addEventListener('click', sendMessage);
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Автовысота textarea + индикатор набора
messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + 'px';

  if (dispatcherId) {
    chat.startTyping(dispatcherId);
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => chat.stopTyping(dispatcherId), 2000);
  }
});

// ===== ПРИОРИТЕТ =====
priorityToggle.addEventListener('click', () => {
  isPriority = !isPriority;
  priorityToggle.classList.toggle('active', isPriority);
});

// ===== ПРИКРЕПЛЕНИЕ ФАЙЛОВ =====
attachBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files.length > 0) {
    pendingFile = fileInput.files[0];
    fileNameEl.textContent = pendingFile.name;
    filePreview.classList.add('active');
  }
});

removeFileBtn.addEventListener('click', clearFile);

function clearFile() {
  pendingFile = null;
  fileInput.value = '';
  filePreview.classList.remove('active');
}

// ===== ГОЛОСОВЫЕ СООБЩЕНИЯ + ТРАНСКРИПЦИЯ =====
voiceBtn.addEventListener('click', async () => {
  if (isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
});

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    audioChunks = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const file = new File([blob], 'voice_' + Date.now() + '.webm', { type: 'audio/webm' });

      if (!dispatcherId) return;

      // Попытка транскрипции через Web Speech API
      let transcription = null;
      transcription = await tryTranscribe(blob);

      const uploadResult = await uploadFile(file, token);
      if (uploadResult) {
        const msgData = {
          receiverId: dispatcherId,
          text: transcription ? '[Голосовое] ' + transcription : null,
          filePath: uploadResult.filePath,
          fileName: uploadResult.fileName
        };
        if (chat.socket && chat.socket.connected) {
          chat.socket.emit('message:send', msgData);
        } else {
          chat.sendMessage(dispatcherId, msgData.text, uploadResult.filePath, uploadResult.fileName);
        }
      }
    };

    mediaRecorder.start();
    isRecording = true;
    voiceBtn.classList.add('recording');
    voiceBtn.innerHTML = '&#9632;'; // Квадрат (стоп)
  } catch (err) {
    console.error('Нет доступа к микрофону:', err);
    alert('Нет доступа к микрофону. Разрешите в настройках браузера.');
  }
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  isRecording = false;
  voiceBtn.classList.remove('recording');
  voiceBtn.innerHTML = '&#127908;'; // Микрофон
}

// Транскрипция через Web Speech API
function tryTranscribe(audioBlob) {
  return new Promise((resolve) => {
    // Проверяем поддержку SpeechRecognition
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      resolve(null);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'ru-RU';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      let resolved = false;

      recognition.onresult = (event) => {
        if (!resolved) {
          resolved = true;
          const transcript = event.results[0][0].transcript;
          resolve(transcript);
        }
      };

      recognition.onerror = () => {
        if (!resolved) { resolved = true; resolve(null); }
      };

      recognition.onend = () => {
        if (!resolved) { resolved = true; resolve(null); }
      };

      // SpeechRecognition работает с микрофоном в реальном времени,
      // здесь пытаемся использовать для живой записи — как фоллбэк возвращаем null
      // Реальная транскрипция записанного аудио требует серверного API
      resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// ===== ВИДЕОСООБЩЕНИЯ =====
videoRecordBtn.addEventListener('click', async () => {
  if (isVideoRecording) {
    stopVideoRecording();
  } else {
    startVideoRecording();
  }
});

async function startVideoRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    videoMediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    videoChunks = [];

    videoMediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) videoChunks.push(e.data);
    };

    videoMediaRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(videoChunks, { type: 'video/webm' });
      const file = new File([blob], 'video_' + Date.now() + '.webm', { type: 'video/webm' });

      if (!dispatcherId) return;
      const uploadResult = await uploadFile(file, token);
      if (uploadResult) {
        const msgData = {
          receiverId: dispatcherId,
          text: null,
          filePath: uploadResult.filePath,
          fileName: uploadResult.fileName
        };
        if (chat.socket && chat.socket.connected) {
          chat.socket.emit('message:send', msgData);
        } else {
          chat.sendMessage(dispatcherId, null, uploadResult.filePath, uploadResult.fileName);
        }
      }
    };

    videoMediaRecorder.start();
    isVideoRecording = true;
    videoRecordBtn.classList.add('recording');
    videoRecordBtn.innerHTML = '&#9632;';
  } catch (err) {
    console.error('Нет доступа к камере:', err);
    alert('Нет доступа к камере. Разрешите в настройках браузера.');
  }
}

function stopVideoRecording() {
  if (videoMediaRecorder && videoMediaRecorder.state !== 'inactive') {
    videoMediaRecorder.stop();
  }
  isVideoRecording = false;
  videoRecordBtn.classList.remove('recording');
  videoRecordBtn.innerHTML = '&#127909;';
}

// ===== SOS КНОПКА =====
sosBtn.addEventListener('click', () => {
  if (!confirm('Отправить сигнал SOS?')) return;

  // Вибрация
  if (navigator.vibrate) {
    navigator.vibrate([200, 100, 200, 100, 200]);
  }

  // Получаем GPS
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const data = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          message: 'SOS от водителя ' + (user.display_name || user.username)
        };

        // Через сокет
        if (chat.socket) chat.socket.emit('sos:alert', data);

        // Через API
        fetch('/api/sos', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        }).catch(err => console.error('SOS API ошибка:', err));

        alert('SOS отправлен! Координаты: ' + data.lat.toFixed(5) + ', ' + data.lng.toFixed(5));
      },
      () => {
        // GPS недоступен — отправляем без координат
        const data = { lat: null, lng: null, message: 'SOS от водителя (GPS недоступен)' };
        if (chat.socket) chat.socket.emit('sos:alert', data);
        fetch('/api/sos', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        }).catch(err => console.error('SOS API ошибка:', err));
        alert('SOS отправлен (без координат).');
      },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  } else {
    const data = { lat: null, lng: null, message: 'SOS от водителя (GPS не поддерживается)' };
    if (chat.socket) chat.socket.emit('sos:alert', data);
    fetch('/api/sos', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).catch(err => console.error('SOS API ошибка:', err));
    alert('SOS отправлен (GPS не поддерживается).');
  }
});

// ===== ЗАДАНИЯ =====
async function loadTasks() {
  try {
    const res = await fetch('/api/tasks', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const tasks = await res.json();

    if (tasks.length === 0) {
      tasksList.innerHTML = '<div class="empty-state">Нет заданий</div>';
      return;
    }

    tasksList.innerHTML = tasks.map(task => {
      const statusLabels = {
        'new': 'Новое', 'accepted': 'Принято', 'in_progress': 'В работе',
        'done': 'Выполнено', 'cancelled': 'Отменено'
      };
      const statusColors = {
        'new': '#3b82f6', 'accepted': '#f59e0b', 'in_progress': '#8b5cf6',
        'done': '#16a34a', 'cancelled': '#6b7280'
      };

      const nextActions = {
        'new': { status: 'accepted', label: 'Принять' },
        'accepted': { status: 'in_progress', label: 'Начать' },
        'in_progress': { status: 'done', label: 'Завершить' }
      };

      const action = nextActions[task.status];
      const actionBtn = action
        ? `<button class="btn btn-primary btn-sm task-action" data-id="${task.id}" data-status="${action.status}">${action.label}</button>`
        : '';

      const photoBtn = task.status === 'in_progress' || task.status === 'done'
        ? `<button class="btn btn-sm task-photo-btn" data-id="${task.id}">Фото</button>`
        : '';

      // Кнопка подписи при завершении
      const signBtn = action && action.status === 'done'
        ? `<button class="btn btn-sm task-sign-btn" data-id="${task.id}">Подписать</button>`
        : '';

      return `<div class="task-card">
        <div class="task-header">
          <span class="task-status" style="background:${statusColors[task.status]}">${statusLabels[task.status]}</span>
          <span class="task-date">${formatDate(task.created_at)}</span>
        </div>
        <div class="task-title">${escapeHtml(task.title)}</div>
        ${task.description ? '<div class="task-desc">' + escapeHtml(task.description) + '</div>' : ''}
        ${task.route_from || task.route_to ? '<div class="task-route">' + escapeHtml(task.route_from || '') + ' → ' + escapeHtml(task.route_to || '') + '</div>' : ''}
        <div class="task-actions">${actionBtn} ${photoBtn} ${signBtn}</div>
      </div>`;
    }).join('');

    // Обработчики кнопок
    tasksList.querySelectorAll('.task-action').forEach(btn => {
      btn.addEventListener('click', () => changeTaskStatus(btn.dataset.id, btn.dataset.status));
    });

    tasksList.querySelectorAll('.task-photo-btn').forEach(btn => {
      btn.addEventListener('click', () => uploadTaskPhoto(btn.dataset.id));
    });

    tasksList.querySelectorAll('.task-sign-btn').forEach(btn => {
      btn.addEventListener('click', () => openSignaturePad(btn.dataset.id));
    });
  } catch (err) {
    console.error('Ошибка загрузки заданий:', err);
  }
}

async function changeTaskStatus(taskId, status) {
  try {
    const res = await fetch('/api/tasks/' + taskId + '/status', {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (res.ok) {
      if (chat.socket) chat.socket.emit('task:status', { taskId: Number(taskId), status });
      loadTasks();
    }
  } catch (err) {
    console.error('Ошибка смены статуса:', err);
  }
}

function uploadTaskPhoto(taskId) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.capture = 'environment';
  input.onchange = async () => {
    if (!input.files.length) return;
    const result = await uploadFile(input.files[0], token);
    if (!result) return;

    await fetch('/api/tasks/' + taskId + '/photos', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: result.filePath, fileName: result.fileName })
    });
    loadTasks();
  };
  input.click();
}

// ===== ЭЛЕКТРОННАЯ ПОДПИСЬ =====
function openSignaturePad(taskId) {
  signatureTaskId = taskId;
  signatureModal.classList.add('active');
  initSignatureCanvas();
}

function initSignatureCanvas() {
  signatureCtx = signatureCanvas.getContext('2d');
  signatureCtx.fillStyle = '#fff';
  signatureCtx.fillRect(0, 0, signatureCanvas.width, signatureCanvas.height);
  signatureCtx.strokeStyle = '#000';
  signatureCtx.lineWidth = 2;
  signatureCtx.lineCap = 'round';
  signatureDrawing = false;

  // Мышь
  signatureCanvas.onmousedown = (e) => {
    signatureDrawing = true;
    signatureCtx.beginPath();
    signatureCtx.moveTo(e.offsetX, e.offsetY);
  };
  signatureCanvas.onmousemove = (e) => {
    if (!signatureDrawing) return;
    signatureCtx.lineTo(e.offsetX, e.offsetY);
    signatureCtx.stroke();
  };
  signatureCanvas.onmouseup = () => { signatureDrawing = false; };
  signatureCanvas.onmouseleave = () => { signatureDrawing = false; };

  // Тач
  signatureCanvas.ontouchstart = (e) => {
    e.preventDefault();
    signatureDrawing = true;
    const rect = signatureCanvas.getBoundingClientRect();
    const t = e.touches[0];
    signatureCtx.beginPath();
    signatureCtx.moveTo(t.clientX - rect.left, t.clientY - rect.top);
  };
  signatureCanvas.ontouchmove = (e) => {
    e.preventDefault();
    if (!signatureDrawing) return;
    const rect = signatureCanvas.getBoundingClientRect();
    const t = e.touches[0];
    signatureCtx.lineTo(t.clientX - rect.left, t.clientY - rect.top);
    signatureCtx.stroke();
  };
  signatureCanvas.ontouchend = () => { signatureDrawing = false; };
}

signatureClearBtn.addEventListener('click', () => {
  if (signatureCtx) {
    signatureCtx.fillStyle = '#fff';
    signatureCtx.fillRect(0, 0, signatureCanvas.width, signatureCanvas.height);
  }
});

signatureSaveBtn.addEventListener('click', async () => {
  if (!signatureTaskId) return;
  const dataUrl = signatureCanvas.toDataURL('image/png');

  try {
    await fetch('/api/signatures', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId: Number(signatureTaskId), signature: dataUrl })
    });
    alert('Подпись сохранена');
    signatureModal.classList.remove('active');
    signatureTaskId = null;
  } catch (err) {
    console.error('Ошибка сохранения подписи:', err);
    alert('Ошибка сохранения подписи');
  }
});

signatureCloseBtn.addEventListener('click', () => {
  signatureModal.classList.remove('active');
  signatureTaskId = null;
});

// ===== ТОПЛИВО =====
fuelForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = {
    liters: parseFloat(document.getElementById('fuelLiters').value),
    cost: parseFloat(document.getElementById('fuelCost').value) || null,
    odometer: parseInt(document.getElementById('fuelOdometer').value) || null,
    note: document.getElementById('fuelNote').value.trim() || null
  };

  try {
    const res = await fetch('/api/fuel', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (res.ok) {
      fuelForm.reset();
      loadFuelHistory();
    }
  } catch (err) {
    console.error('Ошибка записи топлива:', err);
  }
});

async function loadFuelHistory() {
  try {
    const res = await fetch('/api/fuel', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const records = await res.json();

    if (records.length === 0) {
      fuelList.innerHTML = '<div class="empty-state">Нет записей</div>';
      return;
    }

    fuelList.innerHTML = records.map(r => `
      <div class="fuel-card">
        <div class="fuel-header">
          <strong>${r.liters} л</strong>
          ${r.cost ? '<span>' + r.cost + ' ₽</span>' : ''}
        </div>
        ${r.odometer ? '<div class="fuel-detail">Пробег: ' + r.odometer + ' км</div>' : ''}
        ${r.note ? '<div class="fuel-detail">' + escapeHtml(r.note) + '</div>' : ''}
        <div class="fuel-date">${formatDate(r.created_at)}</div>
      </div>
    `).join('');
  } catch (err) {
    console.error('Ошибка загрузки топлива:', err);
  }
}

// ===== ДОКУМЕНТЫ =====
async function loadDocuments() {
  try {
    const res = await fetch('/api/documents', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const docs = await res.json();

    if (docs.length === 0) {
      docsList.innerHTML = '<div class="empty-state">Нет документов</div>';
      return;
    }

    const typeLabels = {
      'license': 'Права', 'sts': 'СТС', 'insurance': 'ОСАГО',
      'medical': 'Медосмотр', 'other': 'Другое'
    };

    docsList.innerHTML = docs.map(doc => {
      const expiresDate = doc.expires_at ? new Date(doc.expires_at) : null;
      const isExpiring = expiresDate && (expiresDate - new Date()) < 30 * 86400000;
      const isExpired = expiresDate && expiresDate < new Date();

      return `<div class="doc-card ${isExpired ? 'expired' : isExpiring ? 'expiring' : ''}">
        <div class="doc-type">${typeLabels[doc.doc_type] || doc.doc_type}</div>
        <div class="doc-name">${escapeHtml(doc.doc_name)}</div>
        ${expiresDate ? '<div class="doc-expires">' + (isExpired ? 'Истёк: ' : 'До: ') + expiresDate.toLocaleDateString('ru-RU') + '</div>' : ''}
        ${doc.file_path ? '<a href="/' + doc.file_path + '" target="_blank" class="doc-link">Открыть</a>' : ''}
      </div>`;
    }).join('');
  } catch (err) {
    console.error('Ошибка загрузки документов:', err);
  }
}

// ===== ВКЛАДКА: ТРАНСПОРТНОЕ СРЕДСТВО =====
async function loadVehicleTab() {
  loadVehicleInfo();
  loadMileageHistory();
  fillBreakdownGPS();
}

async function loadVehicleInfo() {
  const vehicleDetails = document.getElementById('vehicleDetails');
  const vehicleEmpty = document.getElementById('vehicleEmpty');

  try {
    const res = await fetch('/api/vehicles', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) {
      vehicleEmpty.textContent = 'Не удалось загрузить данные ТС';
      return;
    }
    const vehicles = await res.json();
    // Ищем ТС, назначенное текущему водителю
    const myVehicle = Array.isArray(vehicles)
      ? vehicles.find(v => v.assigned_driver_id === user.id)
      : null;

    if (!myVehicle) {
      vehicleEmpty.textContent = 'ТС не назначено';
      vehicleEmpty.style.display = 'block';
      vehicleDetails.style.display = 'none';
      return;
    }

    vehicleEmpty.style.display = 'none';
    vehicleDetails.style.display = 'block';
    vehicleDetails.innerHTML = `
      <div class="vehicle-info-grid">
        <div class="vehicle-field"><span class="vehicle-label">Марка/Модель</span><span class="vehicle-value">${escapeHtml(myVehicle.make || '')} ${escapeHtml(myVehicle.model || '')}</span></div>
        <div class="vehicle-field"><span class="vehicle-label">Гос. номер</span><span class="vehicle-value">${escapeHtml(myVehicle.plate_number || '-')}</span></div>
        <div class="vehicle-field"><span class="vehicle-label">Год выпуска</span><span class="vehicle-value">${myVehicle.year || '-'}</span></div>
        <div class="vehicle-field"><span class="vehicle-label">VIN</span><span class="vehicle-value">${escapeHtml(myVehicle.vin || '-')}</span></div>
        <div class="vehicle-field"><span class="vehicle-label">Пробег</span><span class="vehicle-value">${myVehicle.odometer ? myVehicle.odometer + ' км' : '-'}</span></div>
      </div>
    `;
  } catch (err) {
    console.error('Ошибка загрузки ТС:', err);
    vehicleEmpty.textContent = 'Ошибка загрузки';
  }
}

// Автозаполнение GPS для поломки
function fillBreakdownGPS() {
  const gpsField = document.getElementById('breakdownGps');
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        gpsField.value = pos.coords.latitude.toFixed(6) + ', ' + pos.coords.longitude.toFixed(6);
      },
      () => { gpsField.value = 'Недоступно'; },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  } else {
    gpsField.value = 'GPS не поддерживается';
  }
}

// Отправка поломки
document.getElementById('breakdownForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const description = document.getElementById('breakdownDesc').value.trim();
  const severity = document.getElementById('breakdownSeverity').value;
  const gpsValue = document.getElementById('breakdownGps').value;
  const photoFile = document.getElementById('breakdownPhoto').files[0];

  let photoPath = null;
  if (photoFile) {
    const result = await uploadFile(photoFile, token);
    if (result) photoPath = result.filePath;
  }

  // Парсим GPS
  let lat = null, lng = null;
  if (gpsValue && gpsValue.includes(',')) {
    const parts = gpsValue.split(',').map(s => parseFloat(s.trim()));
    if (!isNaN(parts[0]) && !isNaN(parts[1])) {
      lat = parts[0];
      lng = parts[1];
    }
  }

  try {
    const res = await fetch('/api/breakdowns', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ description, severity, photo: photoPath, lat, lng })
    });
    if (res.ok) {
      alert('Поломка зарегистрирована');
      document.getElementById('breakdownForm').reset();
      fillBreakdownGPS();
    } else {
      alert('Ошибка при отправке');
    }
  } catch (err) {
    console.error('Ошибка отправки поломки:', err);
  }
});

// Пробег
document.getElementById('mileageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const odometer = parseInt(document.getElementById('mileageOdometer').value);
  if (!odometer) return;

  try {
    const res = await fetch('/api/mileage', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ odometer })
    });
    if (res.ok) {
      document.getElementById('mileageOdometer').value = '';
      loadMileageHistory();
    }
  } catch (err) {
    console.error('Ошибка записи пробега:', err);
  }
});

async function loadMileageHistory() {
  const mileageList = document.getElementById('mileageList');
  try {
    const res = await fetch('/api/mileage', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const records = await res.json();

    if (!records.length) {
      mileageList.innerHTML = '<div class="empty-state">Нет записей</div>';
      return;
    }

    mileageList.innerHTML = records.map(r => `
      <div class="mileage-card">
        <strong>${r.odometer} км</strong>
        <span class="fuel-date">${formatDate(r.created_at)}</span>
      </div>
    `).join('');
  } catch (err) {
    console.error('Ошибка загрузки пробега:', err);
  }
}

// ===== ВКЛАДКА: ОСМОТР (ПРЕДРЕЙСОВЫЙ) =====
async function loadInspectionTab() {
  // Показываем статус сегодняшнего осмотра
  const statusBanner = document.getElementById('inspectionStatus');
  try {
    const res = await fetch('/api/inspections/latest/' + user.id, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (res.ok) {
      const insp = await res.json();
      if (insp && insp.created_at) {
        const inspDate = new Date(insp.created_at).toLocaleDateString('ru-RU');
        const today = new Date().toLocaleDateString('ru-RU');
        if (inspDate === today) {
          statusBanner.style.display = 'block';
          statusBanner.className = 'inspection-status-banner done';
          statusBanner.textContent = 'Осмотр на сегодня выполнен (' + new Date(insp.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + ')';
        } else {
          statusBanner.style.display = 'block';
          statusBanner.className = 'inspection-status-banner pending';
          statusBanner.textContent = 'Осмотр сегодня не выполнен';
        }
      } else {
        statusBanner.style.display = 'block';
        statusBanner.className = 'inspection-status-banner pending';
        statusBanner.textContent = 'Осмотр сегодня не выполнен';
      }
    }
  } catch {
    statusBanner.style.display = 'none';
  }

  // Показываем/скрываем кнопки фото для непройденных пунктов
  setupInspectionCheckboxes();
}

function setupInspectionCheckboxes() {
  const checklist = document.getElementById('inspectionChecklist');
  checklist.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    const photoBtn = cb.closest('.check-item').querySelector('.check-photo-btn');
    cb.addEventListener('change', () => {
      // Если не отмечен — показываем кнопку фото
      photoBtn.style.display = cb.checked ? 'none' : 'inline-block';
    });
    // Инициализация
    photoBtn.style.display = cb.checked ? 'none' : 'inline-block';
  });

  // Кнопки фото для пунктов осмотра
  checklist.querySelectorAll('.check-photo-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const itemName = btn.dataset.item;
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.capture = 'environment';
      input.onchange = async () => {
        if (!input.files.length) return;
        const result = await uploadFile(input.files[0], token);
        if (result) {
          inspectionPhotos[itemName] = result.filePath;
          btn.textContent = 'Фото ✓';
          btn.classList.add('photo-done');
        }
      };
      input.click();
    });
  });
}

// Отправка осмотра
document.getElementById('inspectionForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const checklist = {};
  document.getElementById('inspectionChecklist').querySelectorAll('input[type="checkbox"]').forEach(cb => {
    checklist[cb.name] = cb.checked;
  });

  const odometer = parseInt(document.getElementById('inspectionOdometer').value);
  const notes = document.getElementById('inspectionNotes').value.trim();

  const data = {
    checklist,
    photos: inspectionPhotos,
    odometer,
    notes: notes || null
  };

  try {
    const res = await fetch('/api/inspections', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (res.ok) {
      alert('Осмотр отправлен');
      inspectionPhotos = {};
      document.getElementById('inspectionForm').reset();
      // Сбрасываем фото-кнопки
      document.querySelectorAll('.check-photo-btn').forEach(btn => {
        btn.textContent = 'Фото';
        btn.classList.remove('photo-done');
      });
      loadInspectionTab();
    } else {
      alert('Ошибка при отправке осмотра');
    }
  } catch (err) {
    console.error('Ошибка отправки осмотра:', err);
  }
});

// ===== СМЕНА =====
async function loadCurrentShift() {
  try {
    const res = await fetch('/api/shifts/current', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) {
      shiftBtn.textContent = 'Начать';
      currentShift = null;
      return;
    }
    const data = await res.json();
    if (data && data.id && !data.end_time) {
      currentShift = data;
      updateShiftTimer();
    } else {
      shiftBtn.textContent = 'Начать';
      currentShift = null;
    }
  } catch {
    shiftBtn.textContent = 'Начать';
  }
}

function updateShiftTimer() {
  if (!currentShift) return;
  const start = new Date(currentShift.start_time);

  function tick() {
    const diff = Date.now() - start.getTime();
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    shiftBtn.textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  tick();
  setInterval(tick, 60000);
}

shiftBtn.addEventListener('click', async () => {
  if (currentShift) {
    if (!confirm('Завершить смену?')) return;
    try {
      await fetch('/api/shifts/end', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token }
      });
      currentShift = null;
      shiftBtn.textContent = 'Начать';
      stopGPS();
    } catch (err) {
      console.error(err);
    }
  } else {
    try {
      const res = await fetch('/api/shifts/start', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' }
      });
      if (res.ok) {
        const data = await res.json();
        currentShift = { id: data.id, start_time: data.start_time || new Date().toISOString() };
        updateShiftTimer();
        if (gpsToggle.checked) startGPS();
      }
    } catch (err) {
      console.error(err);
    }
  }
});

// ===== GPS =====
function startGPS() {
  if (gpsIntervalId) return;
  if (!navigator.geolocation) {
    alert('GPS не поддерживается');
    return;
  }

  function sendPosition() {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const data = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speed: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : null,
          heading: pos.coords.heading || null
        };
        if (chat.socket) chat.socket.emit('gps:update', data);
      },
      (err) => console.warn('GPS ошибка:', err.message),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  sendPosition();
  gpsIntervalId = setInterval(sendPosition, 30000);
  localStorage.setItem('gpsEnabled', '1');
}

function stopGPS() {
  if (gpsIntervalId) {
    clearInterval(gpsIntervalId);
    gpsIntervalId = null;
  }
}

gpsToggle.addEventListener('change', () => {
  if (gpsToggle.checked) {
    startGPS();
    localStorage.setItem('gpsEnabled', '1');
  } else {
    stopGPS();
    localStorage.setItem('gpsEnabled', '0');
  }
});

// Автозапуск GPS если включён
if (gpsToggle.checked) {
  startGPS();
}

// ===== ТЁМНАЯ ТЕМА =====
darkModeToggle.addEventListener('change', () => {
  document.body.classList.toggle('dark-theme', darkModeToggle.checked);
  localStorage.setItem('darkMode', darkModeToggle.checked ? '1' : '0');
});

// ===== МЕНЮ =====
menuBtn.addEventListener('click', () => menuModal.classList.add('active'));
closeMenuBtn.addEventListener('click', () => menuModal.classList.remove('active'));
menuModal.addEventListener('click', (e) => {
  if (e.target === menuModal) menuModal.classList.remove('active');
});

// ===== ВЫХОД =====
logoutBtn.addEventListener('click', () => {
  stopGPS();
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
});

// ===== УТИЛИТЫ =====
function scrollToBottom() {
  messagesArea.scrollTop = messagesArea.scrollHeight;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatTime(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch { return dateStr; }
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' })
      + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch { return dateStr; }
}
