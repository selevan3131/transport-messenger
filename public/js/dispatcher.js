// Проверка авторизации
const token = localStorage.getItem('token');
const user = JSON.parse(localStorage.getItem('user') || 'null');
if (!token || !user || user.role !== 'dispatcher') {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
}

document.getElementById('userName').textContent = user.display_name;

// ===== ЭЛЕМЕНТЫ ЧАТА =====
const driversList = document.getElementById('driversList');
const chatArea = document.getElementById('chatArea');
const chatEmpty = document.getElementById('chatEmpty');
const chatHeader = document.getElementById('chatHeader');
const chatUserName = document.getElementById('chatUserName');
const chatUserStatus = document.getElementById('chatUserStatus');
const messagesArea = document.getElementById('messagesArea');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const attachBtn = document.getElementById('attachBtn');
const fileInput = document.getElementById('fileInput');
const filePreview = document.getElementById('filePreview');
const fileNameEl = document.getElementById('fileName');
const removeFileBtn = document.getElementById('removeFile');
const typingIndicator = document.getElementById('typingIndicator');
const inputArea = document.getElementById('inputArea');
const deleteDriverBtn = document.getElementById('deleteDriverBtn');

// Модальные окна
const addDriverBtn = document.getElementById('addDriverBtn');
const addDriverModal = document.getElementById('addDriverModal');
const addDriverForm = document.getElementById('addDriverForm');
const cancelAddDriver = document.getElementById('cancelAddDriver');
const modalError = document.getElementById('modalError');

// Навигация
const navTabs = document.querySelectorAll('#dispatcherNav .nav-tab');
const sections = {
  chat: document.getElementById('sectionChat'),
  dashboard: document.getElementById('sectionDashboard'),
  tasks: document.getElementById('sectionTasks'),
  broadcast: document.getElementById('sectionBroadcast'),
  gps: document.getElementById('sectionGps'),
  shifts: document.getElementById('sectionShifts'),
  fuel: document.getElementById('sectionFuel'),
  docs: document.getElementById('sectionDocs'),
  vehicles: document.getElementById('sectionVehicles'),
  salary: document.getElementById('sectionSalary'),
  reports: document.getElementById('sectionReports'),
  sos: document.getElementById('sectionSos'),
  settings: document.getElementById('sectionSettings')
};

// Поиск
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
const searchResultsList = document.getElementById('searchResultsList');
const closeSearchBtn = document.getElementById('closeSearch');

// Пересылка
const forwardMenu = document.getElementById('forwardMenu');
const forwardMenuList = document.getElementById('forwardMenuList');
let forwardMessageId = null;

// Контекстное меню
const contextMenu = document.getElementById('contextMenu');
const emojiPicker = document.getElementById('emojiPicker');
let contextMessageId = null;
let contextMessageType = null; // 'sent' или 'received'

// Ответ
const replyPreview = document.getElementById('replyPreview');
const replyPreviewText = document.getElementById('replyPreviewText');
let replyToId = null;

// Закреплённые
const pinnedBanner = document.getElementById('pinnedBanner');
const pinnedText = document.getElementById('pinnedText');

// Шаблоны (чат)
const templateBtn = document.getElementById('templateBtn');
const templatesDropdown = document.getElementById('templatesDropdown');
const templatesDropdownList = document.getElementById('templatesDropdownList');

// ===== СОСТОЯНИЕ =====
let drivers = [];
let activeDriverId = null;
let pendingFile = null;
let typingTimeout = null;
let onlineUsers = new Set();
let unreadCounts = {};
let searchTimeout = null;
let gpsMap = null;
let gpsMarkers = {};
let gpsTrackLayer = null;
let sosMap = null;
let sosMarkers = {};
let dashboardInterval = null;
let chatTemplates = [];
let chartInstances = {};

// ===== ИНИЦИАЛИЗАЦИЯ =====
Notify.init();

// Тёмная тема
if (localStorage.getItem('darkMode') === '1') {
  document.body.classList.add('dark-theme');
  const toggle = document.getElementById('darkModeToggle');
  if (toggle) toggle.checked = true;
}

document.getElementById('darkModeBtn').addEventListener('click', () => {
  document.body.classList.toggle('dark-theme');
  const isDark = document.body.classList.contains('dark-theme');
  localStorage.setItem('darkMode', isDark ? '1' : '0');
  const toggle = document.getElementById('darkModeToggle');
  if (toggle) toggle.checked = isDark;
});

const darkModeToggle = document.getElementById('darkModeToggle');
if (darkModeToggle) {
  darkModeToggle.addEventListener('change', () => {
    const isDark = darkModeToggle.checked;
    document.body.classList.toggle('dark-theme', isDark);
    localStorage.setItem('darkMode', isDark ? '1' : '0');
  });
}

// ===== НАВИГАЦИЯ =====
navTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.section;
    navTabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    Object.values(sections).forEach(s => { if (s) s.classList.remove('active'); });
    if (sections[target]) sections[target].classList.add('active');

    // Загрузка данных при переключении
    if (target === 'dashboard') loadDashboard();
    if (target === 'tasks') loadTasks();
    if (target === 'broadcast') loadBroadcasts();
    if (target === 'gps') { initMap(); loadGPS(); }
    if (target === 'shifts') loadShifts();
    if (target === 'fuel') loadFuel();
    if (target === 'docs') loadDocuments();
    if (target === 'vehicles') { loadVehicles(); loadMaintenance(); }
    if (target === 'salary') loadSalary();
    if (target === 'reports') loadReports();
    if (target === 'sos') { loadSOS(); initSosMap(); }
    if (target === 'settings') { loadWebhooks(); loadBackups(); loadTemplatesSettings(); }
  });
});

// ===== SOCKET.IO =====
const chat = new ChatSocket();

chat.on('connected', () => {
  loadDrivers();
  checkExpiringDocuments();
  loadChatTemplates();
});

chat.on('messageNew', (msg) => {
  const sender = drivers.find(d => d.id === msg.sender_id);
  const senderName = sender ? sender.display_name : (msg.sender_name || 'Водитель');

  if (msg.sender_id === activeDriverId) {
    appendMessage(msg, 'received');
    scrollToBottom();
    chat.markRead(msg.sender_id);
    Notify.notifyNewMessage(senderName, msg.text);
  } else {
    unreadCounts[msg.sender_id] = (unreadCounts[msg.sender_id] || 0) + 1;
    updateDriverItem(msg.sender_id);
    Notify.notifyNewMessage(senderName, msg.text);
  }
});

chat.on('messageSent', (msg) => {
  if (msg.receiver_id === activeDriverId) {
    appendMessage(msg, 'sent');
    scrollToBottom();
  }
});

// Галочки: доставлено
chat.on('messageDelivered', (data) => {
  const el = messagesArea.querySelector(`.message[data-id="${data.messageId}"] .msg-status`);
  if (el) { el.textContent = '✓'; el.title = 'Доставлено'; }
});

// Галочки: прочитано
chat.on('messageRead', (data) => {
  messagesArea.querySelectorAll('.message.sent .msg-status').forEach(el => {
    el.textContent = '✓✓';
    el.classList.add('read');
    el.title = 'Прочитано';
  });
});

// Пересылка подтверждена
chat.on('messageForwarded', (data) => {
  const driverName = drivers.find(d => d.id === data.toDriverId)?.display_name || 'водителю';
  Notify.notifyNewMessage('Переслано', 'Сообщение переслано ' + driverName);
});

chat.on('userOnline', (data) => {
  onlineUsers.add(data.userId);
  updateDriverItem(data.userId);
  if (data.userId === activeDriverId) chatUserStatus.textContent = 'онлайн';
});

chat.on('userOffline', (data) => {
  onlineUsers.delete(data.userId);
  updateDriverItem(data.userId);
  if (data.userId === activeDriverId) chatUserStatus.textContent = 'офлайн';
});

chat.on('onlineList', (ids) => {
  onlineUsers = new Set(ids);
  renderDriversList();
});

chat.on('typingStart', (data) => {
  if (data.userId === activeDriverId) typingIndicator.textContent = data.name + ' печатает...';
});

chat.on('typingStop', (data) => {
  if (data.userId === activeDriverId) typingIndicator.textContent = '';
});

chat.connect();

// Дополнительные сокет-события
const waitSocket = setInterval(() => {
  if (chat.socket && chat.socket.connected) {
    // GPS
    chat.socket.on('gps:update', (data) => {
      if (sections.gps.classList.contains('active')) updateMapMarker(data);
    });
    // Задания
    chat.socket.on('task:updated', () => {
      if (sections.tasks.classList.contains('active')) loadTasks();
    });
    // Реакции
    chat.socket.on('message:reaction-update', (data) => {
      updateMessageReactions(data.messageId, data.reactions);
    });
    // Редактирование
    chat.socket.on('message:edited', (data) => {
      const msgEl = messagesArea.querySelector(`.message[data-id="${data.messageId}"]`);
      if (msgEl) {
        const textEl = msgEl.querySelector('.text');
        if (textEl) textEl.innerHTML = escapeHtml(data.text) + '<span class="msg-edited">(ред.)</span>';
      }
    });
    // Удаление
    chat.socket.on('message:deleted', (data) => {
      const msgEl = messagesArea.querySelector(`.message[data-id="${data.messageId}"]`);
      if (msgEl) msgEl.remove();
    });
    // Закрепление
    chat.socket.on('message:pinned', (data) => {
      if (activeDriverId) loadPinnedMessages(activeDriverId);
    });
    // Рассылка
    chat.socket.on('broadcast:new', () => {
      if (sections.broadcast.classList.contains('active')) loadBroadcasts();
    });
    // SOS
    chat.socket.on('sos:new', (data) => {
      handleNewSOS(data);
    });
    chat.socket.on('sos:updated', (data) => {
      if (sections.sos.classList.contains('active')) loadSOS();
    });
    clearInterval(waitSocket);
  }
}, 200);

// ===== SOS ЗВУК И БАННЕР =====
function handleNewSOS(data) {
  // Воспроизводим тревожный звук
  playSOSSound();
  // Показываем баннер
  const banner = document.getElementById('sosBanner');
  const bannerText = document.getElementById('sosBannerText');
  bannerText.textContent = 'SOS от ' + escapeHtml(data.driver_name) + (data.message ? ': ' + escapeHtml(data.message) : '');
  banner.classList.remove('hidden');

  document.getElementById('sosBannerBtn').onclick = () => {
    // Переключаемся на вкладку SOS
    navTabs.forEach(t => t.classList.remove('active'));
    document.querySelector('[data-section="sos"]').classList.add('active');
    Object.values(sections).forEach(s => { if (s) s.classList.remove('active'); });
    sections.sos.classList.add('active');
    loadSOS();
    initSosMap();
    banner.classList.add('hidden');
  };

  // Уведомление
  Notify.notifyNewMessage('SOS!', data.driver_name + ': ' + (data.message || 'Сигнал тревоги'));

  // Обновляем SOS если открыт
  if (sections.sos.classList.contains('active')) loadSOS();
}

function playSOSSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    // Тревожная сирена — три тона
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 600 + i * 200;
      gain.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.3);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + (i + 1) * 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.3);
      osc.stop(ctx.currentTime + (i + 1) * 0.3);
    }
  } catch (e) { console.warn('Не удалось воспроизвести SOS звук'); }
}

// ===== ГОЛОСОВЫЕ СООБЩЕНИЯ С ТРАНСКРИПЦИЕЙ =====
const voiceBtn = document.getElementById('voiceBtn');
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

voiceBtn.addEventListener('click', () => {
  if (isRecording) stopRecording();
  else startRecording();
});

async function startRecording() {
  if (!activeDriverId) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    audioChunks = [];
    mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const file = new File([blob], 'voice_' + Date.now() + '.webm', { type: 'audio/webm' });

      // Попытка транскрипции через Web Speech API
      attemptTranscription(blob);

      const uploadResult = await uploadFile(file, token);
      if (uploadResult) {
        const isPriority = document.getElementById('priorityCheck').checked;
        chat.sendMessage(activeDriverId, null, uploadResult.filePath, uploadResult.fileName);
      }
    };
    mediaRecorder.start();
    isRecording = true;
    voiceBtn.classList.add('recording');
    voiceBtn.innerHTML = '&#9632;';
  } catch (err) {
    alert('Нет доступа к микрофону.');
  }
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  isRecording = false;
  voiceBtn.classList.remove('recording');
  voiceBtn.innerHTML = '&#127908;';
}

// Транскрипция голосовых сообщений (Web Speech API)
function attemptTranscription(blob) {
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) return;
  try {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'ru-RU';
    recognition.continuous = false;
    recognition.interimResults = false;

    // Воспроизводим аудио в фоне для распознавания
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);

    recognition.onresult = (e) => {
      const text = e.results[0][0].transcript;
      if (text) {
        // Находим последнее аудио-сообщение и добавляем транскрипцию
        const lastAudio = messagesArea.querySelector('.message:last-child .attachment audio');
        if (lastAudio) {
          const transcDiv = document.createElement('div');
          transcDiv.className = 'voice-transcription';
          transcDiv.textContent = '📝 ' + text;
          lastAudio.parentElement.parentElement.querySelector('.attachment').appendChild(transcDiv);
        }
      }
    };

    recognition.onerror = () => {}; // Тихо игнорируем ошибки
    recognition.start();
    audio.play().catch(() => {});
    // Остановим распознавание через 30 секунд
    setTimeout(() => { try { recognition.stop(); } catch (e) {} }, 30000);
  } catch (e) { /* Транскрипция не доступна */ }
}

// ===== ВИДЕОСООБЩЕНИЯ =====
const videoBtn = document.getElementById('videoBtn');
const videoPreviewOverlay = document.getElementById('videoPreviewOverlay');
const videoPreviewPlayer = document.getElementById('videoPreviewPlayer');
const videoRecordStop = document.getElementById('videoRecordStop');
const videoRecordCancel = document.getElementById('videoRecordCancel');
let videoRecorder = null;
let videoChunks = [];
let videoStream = null;

videoBtn.addEventListener('click', startVideoRecording);

async function startVideoRecording() {
  if (!activeDriverId) return;
  try {
    videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    videoPreviewPlayer.srcObject = videoStream;
    videoPreviewOverlay.classList.remove('hidden');

    videoRecorder = new MediaRecorder(videoStream, { mimeType: 'video/webm' });
    videoChunks = [];
    videoRecorder.ondataavailable = (e) => { if (e.data.size > 0) videoChunks.push(e.data); };
    videoRecorder.onstop = async () => {
      videoStream.getTracks().forEach(t => t.stop());
      videoPreviewPlayer.srcObject = null;
      videoPreviewOverlay.classList.add('hidden');

      if (videoChunks.length === 0) return;
      const blob = new Blob(videoChunks, { type: 'video/webm' });
      const file = new File([blob], 'video_' + Date.now() + '.webm', { type: 'video/webm' });
      const uploadResult = await uploadFile(file, token);
      if (uploadResult) {
        chat.sendMessage(activeDriverId, null, uploadResult.filePath, uploadResult.fileName);
      }
    };
    videoRecorder.start();
  } catch (err) {
    alert('Нет доступа к камере.');
  }
}

videoRecordStop.addEventListener('click', () => {
  if (videoRecorder && videoRecorder.state !== 'inactive') videoRecorder.stop();
});

videoRecordCancel.addEventListener('click', () => {
  videoChunks = [];
  if (videoRecorder && videoRecorder.state !== 'inactive') videoRecorder.stop();
  if (videoStream) videoStream.getTracks().forEach(t => t.stop());
  videoPreviewPlayer.srcObject = null;
  videoPreviewOverlay.classList.add('hidden');
});

// ===== УВЕДОМЛЕНИЯ ОБ ИСТЕКАЮЩИХ ДОКУМЕНТАХ =====
async function checkExpiringDocuments() {
  try {
    const res = await fetch('/api/documents/expiring', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;
    const docs = await res.json();
    if (docs.length === 0) return;

    const alertsEl = document.getElementById('docAlerts');
    const now = new Date();

    const items = docs.map(doc => {
      const expires = new Date(doc.expires_at);
      const daysLeft = Math.ceil((expires - now) / 86400000);
      const driverName = doc.driver_name || 'Водитель';
      const typeLabels = { 'license': 'Права', 'sts': 'СТС', 'insurance': 'ОСАГО', 'medical': 'Медосмотр', 'other': 'Документ' };
      const typeName = typeLabels[doc.doc_type] || doc.doc_type;

      let urgency = 'warning';
      let text = '';
      if (daysLeft < 0) {
        urgency = 'danger';
        text = `${typeName} (${driverName}) — ИСТЁК ${Math.abs(daysLeft)} дн. назад`;
      } else if (daysLeft <= 1) {
        urgency = 'danger';
        text = `${typeName} (${driverName}) — истекает СЕГОДНЯ!`;
      } else if (daysLeft <= 7) {
        urgency = 'danger';
        text = `${typeName} (${driverName}) — истекает через ${daysLeft} дн.`;
      } else {
        text = `${typeName} (${driverName}) — истекает через ${daysLeft} дн.`;
      }

      return `<div class="doc-alert ${urgency}">${text}</div>`;
    });

    alertsEl.innerHTML = '<div class="doc-alerts-header">Внимание! Истекающие документы:</div>' + items.join('');
    alertsEl.style.display = 'block';

    const critical = docs.filter(d => {
      const daysLeft = Math.ceil((new Date(d.expires_at) - now) / 86400000);
      return daysLeft <= 7;
    });
    if (critical.length > 0) {
      Notify.notifyNewMessage('Документы', critical.length + ' документ(ов) истекает в ближайшие 7 дней!');
    }
  } catch (err) {
    console.error('Ошибка проверки документов:', err);
  }
}

// ===== СПИСОК ВОДИТЕЛЕЙ =====
async function loadDrivers() {
  try {
    const res = await fetch('/api/users', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    drivers = await res.json();

    for (const d of drivers) {
      const countRes = await fetch('/api/messages/unread-count/' + d.id, { headers: { 'Authorization': 'Bearer ' + token } });
      if (countRes.ok) { const data = await countRes.json(); unreadCounts[d.id] = data.count; }
    }

    renderDriversList();
    populateDriverSelects();
  } catch (err) { console.error('Ошибка загрузки водителей:', err); }
}

function renderDriversList() {
  driversList.innerHTML = '';
  drivers.forEach(d => {
    const item = document.createElement('div');
    item.className = 'driver-item' + (d.id === activeDriverId ? ' active' : '');
    item.dataset.id = d.id;
    const isOnline = onlineUsers.has(d.id);
    const unread = unreadCounts[d.id] || 0;
    item.innerHTML = `
      <span class="online-dot ${isOnline ? 'online' : ''}"></span>
      <div class="driver-info">
        <div class="driver-name">${escapeHtml(d.display_name)}</div>
        <div class="last-message">${isOnline ? 'онлайн' : 'офлайн'}</div>
      </div>
      ${unread > 0 ? '<span class="unread-badge">' + unread + '</span>' : ''}
    `;
    item.addEventListener('click', () => selectDriver(d));
    driversList.appendChild(item);
  });
}

function updateDriverItem() { renderDriversList(); }

function populateDriverSelects() {
  const selects = [
    'taskFilterDriver', 'taskDriver', 'shiftFilterDriver', 'fuelFilterDriver',
    'docFilterDriver', 'docDriver', 'gpsDriverSelect', 'salaryFilterDriver',
    'salaryDriver', 'reportDriver', 'vehicleDriver'
  ];
  selects.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const isFilter = id.includes('Filter') || id === 'gpsDriverSelect' || id === 'reportDriver';
    const currentVal = sel.value;
    sel.innerHTML = isFilter ? '<option value="">Все водители</option>' : '';
    drivers.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.display_name;
      sel.appendChild(opt);
    });
    if (currentVal) sel.value = currentVal;
  });
}

// ===== ЧАТ =====
async function selectDriver(driver) {
  activeDriverId = driver.id;
  chatEmpty.classList.add('hidden');
  chatHeader.classList.remove('hidden');
  messagesArea.classList.remove('hidden');
  typingIndicator.classList.remove('hidden');
  inputArea.classList.remove('hidden');

  chatUserName.textContent = driver.display_name;
  chatUserStatus.textContent = onlineUsers.has(driver.id) ? 'онлайн' : 'офлайн';

  unreadCounts[driver.id] = 0;
  renderDriversList();

  // Сбрасываем ответ
  cancelReply();

  try {
    const res = await fetch('/api/messages/' + driver.id, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const messages = await res.json();
    messagesArea.innerHTML = '';
    messages.forEach(msg => {
      const type = msg.sender_id === user.id ? 'sent' : 'received';
      appendMessage(msg, type);
    });
    scrollToBottom();
    chat.markRead(driver.id);

    // Загрузить закреплённые
    loadPinnedMessages(driver.id);
  } catch (err) { console.error('Ошибка загрузки истории:', err); }
}

// ===== КОНТЕКСТНОЕ МЕНЮ СООБЩЕНИЙ =====
function appendMessage(msg, type) {
  const div = document.createElement('div');
  div.className = 'message ' + type;
  div.dataset.id = msg.id;

  // Приоритет
  if (msg.is_priority) div.classList.add('priority');

  let content = '';

  // Метка пересылки
  if (msg.forwarded_from) {
    content += '<div class="forwarded-label">' + escapeHtml(msg.forwarded_from) + '</div>';
  }

  // Цитата ответа
  if (msg.reply_to_text || msg.replyToId) {
    const quoteText = msg.reply_to_text || '...';
    content += '<div class="msg-reply-quote">' + escapeHtml(quoteText) + '</div>';
  }

  if (msg.text) {
    content += '<div class="text">' + escapeHtml(msg.text);
    if (msg.is_edited) content += '<span class="msg-edited">(ред.)</span>';
    content += '</div>';
  }

  if (msg.file_path) {
    const ext = (msg.file_name || '').split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
      content += '<div class="attachment"><img src="/' + msg.file_path + '" alt="' + escapeHtml(msg.file_name) + '" onclick="window.open(this.src)"></div>';
    } else if (['mp3', 'ogg', 'webm', 'wav'].includes(ext) && !msg.file_name?.startsWith('video_')) {
      content += '<div class="attachment"><audio controls src="/' + msg.file_path + '"></audio></div>';
    } else if (['mp4', 'webm'].includes(ext) && (msg.file_name?.startsWith('video_') || ext === 'mp4')) {
      content += '<div class="attachment"><video controls src="/' + msg.file_path + '"></video></div>';
    } else if (['webm'].includes(ext) && msg.file_name?.startsWith('voice_')) {
      content += '<div class="attachment"><audio controls src="/' + msg.file_path + '"></audio></div>';
    } else {
      content += '<div class="attachment"><a href="/' + msg.file_path + '" target="_blank">' + escapeHtml(msg.file_name || 'Файл') + '</a></div>';
    }
  }

  // Время + статус доставки
  let statusIcon = '';
  if (type === 'sent') {
    if (msg.is_read) {
      statusIcon = '<span class="msg-status read" title="Прочитано">✓✓</span>';
    } else {
      statusIcon = '<span class="msg-status" title="Отправлено">✓</span>';
    }
  }

  content += '<span class="time">' + formatTime(msg.created_at) + ' ' + statusIcon + '</span>';

  // Реакции
  if (msg.reactions && msg.reactions.length > 0) {
    content += renderReactions(msg.reactions);
  }

  div.innerHTML = content;

  // Правый клик — контекстное меню
  div.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, msg.id, type, msg);
  });

  // Клик на сообщение — быстрые реакции (для полученных)
  div.addEventListener('click', (e) => {
    // Не реагировать на клики по кнопкам внутри
    if (e.target.closest('.msg-reaction') || e.target.closest('.msg-edit-inline') || e.target.closest('a') || e.target.closest('audio') || e.target.closest('video') || e.target.closest('img')) return;
    showEmojiPicker(e.clientX, e.clientY, msg.id);
  });

  messagesArea.appendChild(div);
}

// Отрисовка реакций
function renderReactions(reactions) {
  if (!reactions || reactions.length === 0) return '';
  // Группируем по эмодзи
  const grouped = {};
  reactions.forEach(r => {
    const emoji = r.emoji || r;
    if (!grouped[emoji]) grouped[emoji] = 0;
    grouped[emoji]++;
  });
  let html = '<div class="msg-reactions">';
  for (const [emoji, count] of Object.entries(grouped)) {
    html += `<span class="msg-reaction" data-emoji="${emoji}">${emoji}${count > 1 ? '<span class="reaction-count">' + count + '</span>' : ''}</span>`;
  }
  html += '</div>';
  return html;
}

// Обновление реакций сообщения
function updateMessageReactions(messageId, reactions) {
  const msgEl = messagesArea.querySelector(`.message[data-id="${messageId}"]`);
  if (!msgEl) return;
  // Удаляем старые реакции
  const oldReactions = msgEl.querySelector('.msg-reactions');
  if (oldReactions) oldReactions.remove();
  // Добавляем новые
  if (reactions && reactions.length > 0) {
    const timeEl = msgEl.querySelector('.time');
    if (timeEl) timeEl.insertAdjacentHTML('afterend', renderReactions(reactions));
  }
}

// Контекстное меню
function showContextMenu(x, y, messageId, type, msg) {
  contextMessageId = messageId;
  contextMessageType = type;

  // Показать/скрыть пункты для собственных сообщений
  contextMenu.querySelectorAll('.ctx-own-only').forEach(el => {
    el.style.display = (type === 'sent') ? 'block' : 'none';
  });

  contextMenu.style.left = Math.min(x, window.innerWidth - 200) + 'px';
  contextMenu.style.top = Math.min(y, window.innerHeight - 250) + 'px';
  contextMenu.classList.remove('hidden');
}

// Реакция через клик
function showEmojiPicker(x, y, messageId) {
  contextMessageId = messageId;
  emojiPicker.style.left = Math.min(x, window.innerWidth - 250) + 'px';
  emojiPicker.style.top = Math.min(y - 50, window.innerHeight - 60) + 'px';
  emojiPicker.classList.remove('hidden');
}

// Обработчики эмодзи
emojiPicker.querySelectorAll('.emoji-option').forEach(opt => {
  opt.addEventListener('click', (e) => {
    e.stopPropagation();
    const emoji = opt.dataset.emoji;
    if (contextMessageId && chat.socket) {
      chat.socket.emit('message:react', { messageId: contextMessageId, emoji });
    }
    emojiPicker.classList.add('hidden');
  });
});

// Контекстное меню — Ответить
document.getElementById('ctxReply').addEventListener('click', () => {
  contextMenu.classList.add('hidden');
  if (!contextMessageId) return;
  replyToId = contextMessageId;
  const msgEl = messagesArea.querySelector(`.message[data-id="${contextMessageId}"]`);
  const textEl = msgEl?.querySelector('.text');
  replyPreviewText.textContent = textEl ? textEl.textContent.substring(0, 100) : '...';
  replyPreview.classList.remove('hidden');
  messageInput.focus();
});

// Контекстное меню — Реакция
document.getElementById('ctxReact').addEventListener('click', (e) => {
  contextMenu.classList.add('hidden');
  const rect = contextMenu.getBoundingClientRect();
  showEmojiPicker(rect.left, rect.top, contextMessageId);
});

// Контекстное меню — Закрепить
document.getElementById('ctxPin').addEventListener('click', () => {
  contextMenu.classList.add('hidden');
  if (contextMessageId && chat.socket && activeDriverId) {
    chat.socket.emit('message:pin', { messageId: contextMessageId, chatUserId: activeDriverId });
  }
});

// Контекстное меню — Переслать
document.getElementById('ctxForward').addEventListener('click', (e) => {
  contextMenu.classList.add('hidden');
  const rect = contextMenu.getBoundingClientRect();
  showForwardMenu(rect.left, rect.top, contextMessageId);
});

// Контекстное меню — Редактировать
document.getElementById('ctxEdit').addEventListener('click', () => {
  contextMenu.classList.add('hidden');
  if (!contextMessageId) return;
  const msgEl = messagesArea.querySelector(`.message[data-id="${contextMessageId}"]`);
  if (!msgEl) return;
  const textEl = msgEl.querySelector('.text');
  if (!textEl) return;

  const currentText = textEl.textContent.replace('(ред.)', '').trim();
  // Создаём inline-редактор
  const editDiv = document.createElement('div');
  editDiv.className = 'msg-edit-inline';
  editDiv.innerHTML = `<input type="text" value="${escapeHtml(currentText)}"><button class="btn btn-sm btn-primary">✓</button><button class="btn btn-sm btn-cancel">✕</button>`;
  textEl.after(editDiv);
  textEl.style.display = 'none';

  const editInput = editDiv.querySelector('input');
  editInput.focus();
  editInput.setSelectionRange(editInput.value.length, editInput.value.length);

  // Сохранить
  const saveEdit = () => {
    const newText = editInput.value.trim();
    if (newText && newText !== currentText && chat.socket) {
      chat.socket.emit('message:edit', { messageId: contextMessageId, text: newText });
      textEl.innerHTML = escapeHtml(newText) + '<span class="msg-edited">(ред.)</span>';
    }
    textEl.style.display = '';
    editDiv.remove();
  };

  editDiv.querySelector('.btn-primary').addEventListener('click', saveEdit);
  editDiv.querySelector('.btn-cancel').addEventListener('click', () => {
    textEl.style.display = '';
    editDiv.remove();
  });
  editInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveEdit();
    if (e.key === 'Escape') { textEl.style.display = ''; editDiv.remove(); }
  });
});

// Контекстное меню — Удалить
document.getElementById('ctxDelete').addEventListener('click', () => {
  contextMenu.classList.add('hidden');
  if (!contextMessageId) return;
  if (!confirm('Удалить сообщение?')) return;
  if (chat.socket) {
    chat.socket.emit('message:delete', { messageId: contextMessageId });
    const msgEl = messagesArea.querySelector(`.message[data-id="${contextMessageId}"]`);
    if (msgEl) msgEl.remove();
  }
});

// Закрыть меню при клике вне
document.addEventListener('click', (e) => {
  if (!e.target.closest('.context-menu')) contextMenu.classList.add('hidden');
  if (!e.target.closest('.emoji-picker') && !e.target.closest('.message')) emojiPicker.classList.add('hidden');
  if (!e.target.closest('.forward-menu')) forwardMenu.classList.add('hidden');
  if (!e.target.closest('.templates-dropdown') && !e.target.closest('#templateBtn')) templatesDropdown.classList.add('hidden');
});

// Отмена ответа
document.getElementById('replyPreviewClose').addEventListener('click', cancelReply);
function cancelReply() {
  replyToId = null;
  replyPreview.classList.add('hidden');
}

// Закреплённые сообщения
async function loadPinnedMessages(userId) {
  try {
    const res = await fetch('/api/messages/pinned/' + userId, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) { pinnedBanner.classList.add('hidden'); return; }
    const pinned = await res.json();
    if (pinned.length === 0) { pinnedBanner.classList.add('hidden'); return; }
    const last = pinned[pinned.length - 1];
    pinnedText.textContent = last.text || '(файл)';
    pinnedBanner.classList.remove('hidden');
  } catch { pinnedBanner.classList.add('hidden'); }
}

document.getElementById('pinnedClose').addEventListener('click', () => pinnedBanner.classList.add('hidden'));

// ===== ПЕРЕСЫЛКА =====
function showForwardMenu(x, y, messageId) {
  forwardMessageId = messageId;
  forwardMenuList.innerHTML = '';
  drivers.forEach(d => {
    if (d.id === activeDriverId) return;
    const item = document.createElement('div');
    item.className = 'forward-menu-item';
    item.textContent = d.display_name;
    item.addEventListener('click', () => {
      forwardMessage(forwardMessageId, d.id);
      forwardMenu.classList.add('hidden');
    });
    forwardMenuList.appendChild(item);
  });

  if (forwardMenuList.children.length === 0) {
    forwardMenuList.innerHTML = '<div class="forward-menu-item disabled">Нет других водителей</div>';
  }

  forwardMenu.style.left = Math.min(x, window.innerWidth - 200) + 'px';
  forwardMenu.style.top = Math.min(y, window.innerHeight - 200) + 'px';
  forwardMenu.classList.remove('hidden');
}

function forwardMessage(messageId, toDriverId) {
  if (chat.socket) {
    chat.socket.emit('message:forward', { messageId, toDriverId });
  }
}

// ===== ШАБЛОНЫ (быстрые ответы в чате) =====
async function loadChatTemplates() {
  try {
    const res = await fetch('/api/templates?role=dispatcher', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    chatTemplates = await res.json();
  } catch { chatTemplates = []; }
}

templateBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (templatesDropdown.classList.contains('hidden')) {
    templatesDropdownList.innerHTML = '';
    if (chatTemplates.length === 0) {
      templatesDropdownList.innerHTML = '<div class="template-dropdown-item" style="color:var(--gray-400)">Нет шаблонов. Добавьте в Настройках.</div>';
    } else {
      chatTemplates.forEach(tpl => {
        const item = document.createElement('div');
        item.className = 'template-dropdown-item';
        item.innerHTML = `<div class="tpl-title">${escapeHtml(tpl.title || tpl.name || '')}</div><div class="tpl-preview">${escapeHtml((tpl.text || '').substring(0, 60))}</div>`;
        item.addEventListener('click', () => {
          messageInput.value = tpl.text || '';
          messageInput.focus();
          templatesDropdown.classList.add('hidden');
        });
        templatesDropdownList.appendChild(item);
      });
    }
    templatesDropdown.classList.remove('hidden');
  } else {
    templatesDropdown.classList.add('hidden');
  }
});

// ===== ОТПРАВКА СООБЩЕНИЯ =====
async function sendMessage() {
  const text = messageInput.value.trim();
  if (!text && !pendingFile) return;
  if (!activeDriverId) return;

  let filePath = null;
  let fileName = null;

  if (pendingFile) {
    const uploadResult = await uploadFile(pendingFile, token);
    if (uploadResult) { filePath = uploadResult.filePath; fileName = uploadResult.fileName; }
    clearFile();
  }

  const isPriority = document.getElementById('priorityCheck').checked;

  // Отправляем через сокет с дополнительными полями
  if (chat.socket && chat.socket.connected) {
    chat.socket.emit('message:send', {
      receiverId: activeDriverId,
      text: text || null,
      filePath,
      fileName,
      replyToId: replyToId || undefined,
      isPriority: isPriority || undefined
    });
  } else {
    chat.sendMessage(activeDriverId, text || null, filePath, fileName);
  }

  messageInput.value = '';
  messageInput.style.height = 'auto';
  document.getElementById('priorityCheck').checked = false;
  cancelReply();
  if (typingTimeout) { clearTimeout(typingTimeout); chat.stopTyping(activeDriverId); }
}

sendBtn.addEventListener('click', sendMessage);
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + 'px';
  if (activeDriverId) {
    chat.startTyping(activeDriverId);
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => chat.stopTyping(activeDriverId), 2000);
  }
});

// Файлы
attachBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  if (fileInput.files.length > 0) {
    pendingFile = fileInput.files[0];
    fileNameEl.textContent = pendingFile.name;
    filePreview.classList.add('active');
    filePreview.classList.remove('hidden');
  }
});
removeFileBtn.addEventListener('click', clearFile);

function clearFile() {
  pendingFile = null;
  fileInput.value = '';
  filePreview.classList.remove('active');
}

// Удаление водителя
deleteDriverBtn.addEventListener('click', async () => {
  if (!activeDriverId) return;
  const driver = drivers.find(d => d.id === activeDriverId);
  if (!confirm('Удалить водителя ' + driver.display_name + '?')) return;
  try {
    const res = await fetch('/api/users/' + activeDriverId, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
    if (res.ok) {
      activeDriverId = null;
      chatEmpty.classList.remove('hidden');
      chatHeader.classList.add('hidden');
      messagesArea.classList.add('hidden');
      typingIndicator.classList.add('hidden');
      inputArea.classList.add('hidden');
      pinnedBanner.classList.add('hidden');
      loadDrivers();
    }
  } catch { alert('Ошибка удаления'); }
});

// Добавление водителя
addDriverBtn.addEventListener('click', () => { addDriverModal.classList.add('active'); modalError.style.display = 'none'; });
cancelAddDriver.addEventListener('click', () => { addDriverModal.classList.remove('active'); addDriverForm.reset(); });
addDriverModal.addEventListener('click', (e) => { if (e.target === addDriverModal) { addDriverModal.classList.remove('active'); addDriverForm.reset(); } });

addDriverForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  modalError.style.display = 'none';
  const displayName = document.getElementById('driverDisplayName').value.trim();
  const username = document.getElementById('driverUsername').value.trim();
  const password = document.getElementById('driverPassword').value;
  if (!displayName || !username || !password) { modalError.textContent = 'Заполните все поля'; modalError.style.display = 'block'; return; }

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ display_name: displayName, username, password })
    });
    const data = await res.json();
    if (!res.ok) { modalError.textContent = data.error || 'Ошибка'; modalError.style.display = 'block'; return; }
    addDriverModal.classList.remove('active');
    addDriverForm.reset();
    loadDrivers();
  } catch { modalError.textContent = 'Ошибка соединения'; modalError.style.display = 'block'; }
});

// ===== ПОИСК =====
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimeout);
  const q = searchInput.value.trim();
  if (q.length < 2) { searchResults.classList.add('hidden'); return; }
  searchTimeout = setTimeout(async () => {
    try {
      const res = await fetch('/api/search?q=' + encodeURIComponent(q), { headers: { 'Authorization': 'Bearer ' + token } });
      if (!res.ok) return;
      const results = await res.json();
      searchResults.classList.remove('hidden');
      if (results.length === 0) { searchResultsList.innerHTML = '<div class="empty-state">Ничего не найдено</div>'; return; }
      searchResultsList.innerHTML = results.map(m => `<div class="search-result-item">
        <div class="search-result-sender">${escapeHtml(m.sender_name || 'Неизвестный')}</div>
        <div class="search-result-text">${escapeHtml(m.text || '')}</div>
        <div class="search-result-time">${formatDate(m.created_at)}</div>
      </div>`).join('');
    } catch (err) { console.error(err); }
  }, 400);
});

closeSearchBtn.addEventListener('click', () => { searchResults.classList.add('hidden'); searchInput.value = ''; });

// ===== ДАШБОРД =====
async function loadDashboard() {
  try {
    const res = await fetch('/api/reports/dashboard', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const data = await res.json();
    const container = document.getElementById('dashboardCards');

    // Количество онлайн водителей
    const onlineCount = onlineUsers.size;

    // Дополнительные запросы
    let activeSOS = 0;
    let expiringDocs = 0;
    let activeShifts = 0;

    try {
      const sosRes = await fetch('/api/sos/active', { headers: { 'Authorization': 'Bearer ' + token } });
      if (sosRes.ok) { const sosData = await sosRes.json(); activeSOS = sosData.length || 0; }
    } catch {}

    try {
      const docsRes = await fetch('/api/documents/expiring', { headers: { 'Authorization': 'Bearer ' + token } });
      if (docsRes.ok) { const docsData = await docsRes.json(); expiringDocs = docsData.length || 0; }
    } catch {}

    try {
      const shiftsRes = await fetch('/api/shifts/current', { headers: { 'Authorization': 'Bearer ' + token } });
      if (shiftsRes.ok) { const shiftsData = await shiftsRes.json(); activeShifts = shiftsData.length || 0; }
    } catch {}

    container.innerHTML = `
      <div class="dashboard-card dc-success">
        <div class="dc-icon">🟢</div>
        <div class="dc-value">${onlineCount}</div>
        <div class="dc-label">Водители онлайн</div>
      </div>
      <div class="dashboard-card">
        <div class="dc-icon">📋</div>
        <div class="dc-value">${data.active_tasks || data.activeTasks || 0}</div>
        <div class="dc-label">Активные задания</div>
      </div>
      <div class="dashboard-card ${activeSOS > 0 ? 'dc-danger' : ''}">
        <div class="dc-icon">🆘</div>
        <div class="dc-value">${activeSOS}</div>
        <div class="dc-label">Открытые SOS</div>
      </div>
      <div class="dashboard-card ${expiringDocs > 0 ? 'dc-warning' : ''}">
        <div class="dc-icon">📄</div>
        <div class="dc-value">${expiringDocs}</div>
        <div class="dc-label">Истекающие документы</div>
      </div>
      <div class="dashboard-card">
        <div class="dc-icon">⛽</div>
        <div class="dc-value">${data.fuel_this_month || data.fuelThisMonth || 0} л</div>
        <div class="dc-label">Топливо за месяц</div>
      </div>
      <div class="dashboard-card dc-success">
        <div class="dc-icon">⏱</div>
        <div class="dc-value">${activeShifts}</div>
        <div class="dc-label">Активные смены</div>
      </div>
    `;

    document.getElementById('dashboardUpdated').textContent = 'Обновлено: ' + new Date().toLocaleTimeString('ru-RU');

    // Автообновление каждые 30 секунд
    if (dashboardInterval) clearInterval(dashboardInterval);
    dashboardInterval = setInterval(() => {
      if (sections.dashboard.classList.contains('active')) loadDashboard();
      else clearInterval(dashboardInterval);
    }, 30000);
  } catch (err) { console.error('Ошибка загрузки дашборда:', err); }
}

// ===== ЗАДАНИЯ =====
const createTaskBtn = document.getElementById('createTaskBtn');
const createTaskModal = document.getElementById('createTaskModal');
const createTaskForm = document.getElementById('createTaskForm');
const cancelCreateTask = document.getElementById('cancelCreateTask');
const taskFilterDriver = document.getElementById('taskFilterDriver');
const taskFilterStatus = document.getElementById('taskFilterStatus');

createTaskBtn.addEventListener('click', () => createTaskModal.classList.add('active'));
cancelCreateTask.addEventListener('click', () => { createTaskModal.classList.remove('active'); createTaskForm.reset(); });
createTaskModal.addEventListener('click', (e) => { if (e.target === createTaskModal) { createTaskModal.classList.remove('active'); createTaskForm.reset(); } });

createTaskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = {
    driver_id: Number(document.getElementById('taskDriver').value),
    title: document.getElementById('taskTitle').value.trim(),
    description: document.getElementById('taskDescription').value.trim() || null,
    route_from: document.getElementById('taskFrom').value.trim() || null,
    route_to: document.getElementById('taskTo').value.trim() || null
  };
  try {
    const res = await fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    if (res.ok) { createTaskModal.classList.remove('active'); createTaskForm.reset(); loadTasks(); }
  } catch (err) { console.error(err); }
});

taskFilterDriver.addEventListener('change', loadTasks);
taskFilterStatus.addEventListener('change', loadTasks);

async function loadTasks() {
  try {
    let url = '/api/tasks?';
    if (taskFilterDriver.value) url += 'driverId=' + taskFilterDriver.value + '&';
    if (taskFilterStatus.value) url += 'status=' + taskFilterStatus.value + '&';
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const tasks = await res.json();
    const body = document.getElementById('tasksBody');
    if (tasks.length === 0) { body.innerHTML = '<div class="empty-state">Нет заданий</div>'; return; }

    const statusLabels = { 'new': 'Новое', 'accepted': 'Принято', 'in_progress': 'В работе', 'done': 'Выполнено', 'cancelled': 'Отменено' };
    const statusColors = { 'new': '#3b82f6', 'accepted': '#f59e0b', 'in_progress': '#8b5cf6', 'done': '#16a34a', 'cancelled': '#6b7280' };

    body.innerHTML = tasks.map(t => {
      const driverName = drivers.find(d => d.id === t.driver_id)?.display_name || 'Водитель #' + t.driver_id;
      const cancelBtn = ['new', 'accepted', 'in_progress'].includes(t.status) ? `<button class="btn btn-sm btn-danger task-cancel" data-id="${t.id}">Отменить</button>` : '';
      return `<div class="task-card-disp">
        <div class="task-card-header"><span class="task-status" style="background:${statusColors[t.status]}">${statusLabels[t.status]}</span><span class="task-driver-name">${escapeHtml(driverName)}</span><span class="task-date">${formatDate(t.created_at)}</span></div>
        <div class="task-title">${escapeHtml(t.title)}</div>
        ${t.description ? '<div class="task-desc">' + escapeHtml(t.description) + '</div>' : ''}
        ${t.route_from || t.route_to ? '<div class="task-route">' + escapeHtml(t.route_from || '?') + ' → ' + escapeHtml(t.route_to || '?') + '</div>' : ''}
        <div class="task-actions">${cancelBtn}</div>
      </div>`;
    }).join('');

    body.querySelectorAll('.task-cancel').forEach(btn => {
      btn.addEventListener('click', async () => {
        await fetch('/api/tasks/' + btn.dataset.id + '/status', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ status: 'cancelled' }) });
        loadTasks();
      });
    });
  } catch (err) { console.error(err); }
}

// ===== РАССЫЛКИ =====
const sendBroadcastBtn = document.getElementById('sendBroadcastBtn');
const broadcastText = document.getElementById('broadcastText');

sendBroadcastBtn.addEventListener('click', async () => {
  const text = broadcastText.value.trim();
  if (!text) return;
  try {
    const res = await fetch('/api/broadcast', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ text }) });
    if (res.ok) {
      if (chat.socket) chat.socket.emit('broadcast:send', { text });
      broadcastText.value = '';
      loadBroadcasts();
    }
  } catch (err) { console.error(err); }
});

async function loadBroadcasts() {
  try {
    const res = await fetch('/api/broadcast', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const items = await res.json();
    const el = document.getElementById('broadcastHistory');
    if (items.length === 0) { el.innerHTML = '<div class="empty-state">Нет рассылок</div>'; return; }
    el.innerHTML = items.map(b => `<div class="broadcast-card"><div class="broadcast-text">${escapeHtml(b.text)}</div><div class="broadcast-meta">${b.sender_name || 'Диспетчер'} — ${formatDate(b.created_at)}</div></div>`).join('');
  } catch (err) { console.error(err); }
}

// ===== GPS КАРТА (Leaflet + OpenStreetMap) =====
document.getElementById('refreshGpsBtn').addEventListener('click', loadGPS);

function initMap() {
  if (gpsMap) return;
  gpsMap = L.map('gpsMap').setView([55.75, 37.62], 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap'
  }).addTo(gpsMap);
  setTimeout(() => gpsMap.invalidateSize(), 200);
}

function updateMapMarker(data) {
  if (!gpsMap) return;
  const { driverId, name, lat, lng, speed } = data;
  const popupText = `<b>${name}</b>${speed ? '<br>' + speed + ' км/ч' : ''}`;

  if (gpsMarkers[driverId]) {
    gpsMarkers[driverId].setLatLng([lat, lng]).setPopupContent(popupText);
  } else {
    gpsMarkers[driverId] = L.marker([lat, lng]).addTo(gpsMap).bindPopup(popupText);
  }
}

async function loadGPS() {
  try {
    const res = await fetch('/api/gps/latest', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const locations = await res.json();
    const body = document.getElementById('gpsBody');

    if (locations.length === 0) {
      body.innerHTML = '<div class="empty-state">Нет данных GPS</div>';
      return;
    }

    if (gpsMap) {
      Object.values(gpsMarkers).forEach(m => gpsMap.removeLayer(m));
      gpsMarkers = {};

      const bounds = [];
      locations.forEach(loc => {
        const isOnline = onlineUsers.has(loc.driver_id);
        const popupText = `<b>${loc.driver_name}</b>${loc.speed ? '<br>' + loc.speed + ' км/ч' : ''}<br><small>${isOnline ? 'онлайн' : 'офлайн'}</small>`;

        const icon = L.divIcon({
          className: 'gps-marker-icon ' + (isOnline ? 'online' : 'offline'),
          html: `<div class="marker-dot"></div><div class="marker-label">${escapeHtml(loc.driver_name)}</div>`,
          iconSize: [100, 30],
          iconAnchor: [50, 15]
        });

        gpsMarkers[loc.driver_id] = L.marker([loc.lat, loc.lng], { icon }).addTo(gpsMap).bindPopup(popupText);
        bounds.push([loc.lat, loc.lng]);
      });

      if (bounds.length > 0) {
        gpsMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 });
      }
    }

    // Боковая панель — Информация о расстоянии (если выбран водитель)
    let distanceHtml = '';
    const gpsDistInfo = document.getElementById('gpsDistanceInfo');
    if (gpsDistInfo) gpsDistInfo.classList.add('hidden');

    body.innerHTML = distanceHtml + locations.map(loc => {
      const isOnline = onlineUsers.has(loc.driver_id);
      return `<div class="gps-card" data-driver="${loc.driver_id}">
        <div class="gps-header">
          <span class="online-dot ${isOnline ? 'online' : ''}"></span>
          <strong>${escapeHtml(loc.driver_name)}</strong>
          ${loc.speed ? '<span class="gps-speed">' + loc.speed + ' км/ч</span>' : ''}
        </div>
        <div class="gps-coords">${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}</div>
        <div class="gps-time">${formatDate(loc.created_at)}</div>
      </div>`;
    }).join('');

    body.querySelectorAll('.gps-card').forEach(card => {
      card.addEventListener('click', () => {
        const dId = Number(card.dataset.driver);
        const marker = gpsMarkers[dId];
        if (marker && gpsMap) {
          gpsMap.setView(marker.getLatLng(), 14);
          marker.openPopup();
        }
      });
    });
  } catch (err) { console.error(err); }
}

// GPS: Показать трек
document.getElementById('gpsShowTrack').addEventListener('click', async () => {
  const driverId = document.getElementById('gpsDriverSelect').value;
  const from = document.getElementById('gpsDateFrom').value;
  const to = document.getElementById('gpsDateTo').value;
  if (!driverId) { alert('Выберите водителя'); return; }

  // Удалить предыдущий трек
  if (gpsTrackLayer && gpsMap) {
    gpsMap.removeLayer(gpsTrackLayer);
    gpsTrackLayer = null;
  }

  try {
    let url = '/api/gps/track/' + driverId + '?';
    if (from) url += 'from=' + from + '&';
    if (to) url += 'to=' + to + '&';
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const track = await res.json();
    if (track.length === 0) { alert('Нет данных трека за выбранный период'); return; }

    const points = track.map(p => [p.lat, p.lng]);
    gpsTrackLayer = L.polyline(points, { color: '#2563eb', weight: 3, opacity: 0.8 }).addTo(gpsMap);
    gpsMap.fitBounds(gpsTrackLayer.getBounds(), { padding: [50, 50] });

    // Расстояние
    let distUrl = '/api/gps/distance/' + driverId + '?';
    if (from) distUrl += 'from=' + from + '&';
    if (to) distUrl += 'to=' + to + '&';
    const distRes = await fetch(distUrl, { headers: { 'Authorization': 'Bearer ' + token } });
    if (distRes.ok) {
      const distData = await distRes.json();
      const gpsDistInfo = document.getElementById('gpsDistanceInfo');
      if (gpsDistInfo) {
        gpsDistInfo.innerHTML = `<strong>Расстояние:</strong> ${distData.distance || distData.total_km || '—'} км`;
        gpsDistInfo.classList.remove('hidden');
      }
    }
  } catch (err) { console.error('Ошибка загрузки трека:', err); }
});

// ===== СМЕНЫ =====
const shiftFilterDriver = document.getElementById('shiftFilterDriver');
shiftFilterDriver.addEventListener('change', loadShifts);

async function loadShifts() {
  try {
    let url = '/api/shifts?';
    if (shiftFilterDriver.value) url += 'driver_id=' + shiftFilterDriver.value;
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const shifts = await res.json();
    const body = document.getElementById('shiftsBody');
    if (shifts.length === 0) { body.innerHTML = '<div class="empty-state">Нет данных о сменах</div>'; return; }

    body.innerHTML = `<table class="data-table">
      <thead><tr><th>Водитель</th><th>Начало</th><th>Конец</th><th>Часы</th></tr></thead>
      <tbody>${shifts.map(s => {
        const driverName = drivers.find(d => d.id === s.driver_id)?.display_name || 'ID ' + s.driver_id;
        let hours = '';
        if (s.start_time && s.end_time) { hours = ((new Date(s.end_time) - new Date(s.start_time)) / 3600000).toFixed(1) + ' ч'; }
        else if (s.start_time && !s.end_time) { hours = 'в работе'; }
        return `<tr><td>${escapeHtml(driverName)}</td><td>${formatDate(s.start_time)}</td><td>${s.end_time ? formatDate(s.end_time) : '—'}</td><td>${hours}</td></tr>`;
      }).join('')}</tbody>
    </table>`;
  } catch (err) { console.error(err); }
}

// ===== ТОПЛИВО =====
const fuelFilterDriver = document.getElementById('fuelFilterDriver');
fuelFilterDriver.addEventListener('change', loadFuel);

async function loadFuel() {
  try {
    let url = '/api/fuel?';
    if (fuelFilterDriver.value) url += 'driver_id=' + fuelFilterDriver.value;
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const records = await res.json();
    const body = document.getElementById('fuelBody');
    if (records.length === 0) { body.innerHTML = '<div class="empty-state">Нет записей о топливе</div>'; return; }

    const totalLiters = records.reduce((s, r) => s + (r.liters || 0), 0);
    const totalCost = records.reduce((s, r) => s + (r.cost || 0), 0);

    body.innerHTML = `
      <div class="fuel-stats">
        <div class="stat-card"><div class="stat-value">${totalLiters.toFixed(1)} л</div><div class="stat-label">Всего литров</div></div>
        <div class="stat-card"><div class="stat-value">${totalCost.toFixed(0)} ₽</div><div class="stat-label">Общая стоимость</div></div>
        <div class="stat-card"><div class="stat-value">${records.length}</div><div class="stat-label">Заправок</div></div>
      </div>
      <table class="data-table"><thead><tr><th>Водитель</th><th>Литры</th><th>Стоимость</th><th>Пробег</th><th>Заметка</th><th>Дата</th></tr></thead>
      <tbody>${records.map(r => {
        const driverName = drivers.find(d => d.id === r.driver_id)?.display_name || 'ID ' + r.driver_id;
        return `<tr><td>${escapeHtml(driverName)}</td><td>${r.liters} л</td><td>${r.cost ? r.cost + ' ₽' : '—'}</td><td>${r.odometer ? r.odometer + ' км' : '—'}</td><td>${r.note ? escapeHtml(r.note) : '—'}</td><td>${formatDate(r.created_at)}</td></tr>`;
      }).join('')}</tbody></table>`;
  } catch (err) { console.error(err); }
}

// ===== ДОКУМЕНТЫ =====
const addDocBtn = document.getElementById('addDocBtn');
const addDocModal = document.getElementById('addDocModal');
const addDocForm = document.getElementById('addDocForm');
const cancelAddDoc = document.getElementById('cancelAddDoc');
const docFilterDriver = document.getElementById('docFilterDriver');

addDocBtn.addEventListener('click', () => addDocModal.classList.add('active'));
cancelAddDoc.addEventListener('click', () => { addDocModal.classList.remove('active'); addDocForm.reset(); });
addDocModal.addEventListener('click', (e) => { if (e.target === addDocModal) { addDocModal.classList.remove('active'); addDocForm.reset(); } });
docFilterDriver.addEventListener('change', loadDocuments);

addDocForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  let filePath = null, fileName = null;
  const docFile = document.getElementById('docFile');
  if (docFile.files.length > 0) {
    const result = await uploadFile(docFile.files[0], token);
    if (result) { filePath = result.filePath; fileName = result.fileName; }
  }
  const data = {
    driver_id: Number(document.getElementById('docDriver').value),
    doc_type: document.getElementById('docType').value,
    doc_name: document.getElementById('docTitle').value.trim(),
    expires_at: document.getElementById('docExpires').value || null,
    file_path: filePath, file_name: fileName
  };
  try {
    const res = await fetch('/api/documents', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    if (res.ok) { addDocModal.classList.remove('active'); addDocForm.reset(); loadDocuments(); }
  } catch (err) { console.error(err); }
});

async function loadDocuments() {
  try {
    let url = '/api/documents?';
    if (docFilterDriver.value) url += 'driver_id=' + docFilterDriver.value;
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const docs = await res.json();
    const body = document.getElementById('docsBody');
    const typeLabels = { 'license': 'Права', 'sts': 'СТС', 'insurance': 'ОСАГО', 'medical': 'Медосмотр', 'other': 'Другое' };
    if (docs.length === 0) { body.innerHTML = '<div class="empty-state">Нет документов</div>'; return; }

    body.innerHTML = docs.map(doc => {
      const driverName = drivers.find(d => d.id === doc.driver_id)?.display_name || 'ID ' + doc.driver_id;
      const expiresDate = doc.expires_at ? new Date(doc.expires_at) : null;
      const isExpiring = expiresDate && (expiresDate - new Date()) < 30 * 86400000 && expiresDate > new Date();
      const isExpired = expiresDate && expiresDate < new Date();
      return `<div class="doc-card-disp ${isExpired ? 'expired' : isExpiring ? 'expiring' : ''}">
        <div class="doc-card-header"><span class="doc-type-badge">${typeLabels[doc.doc_type] || doc.doc_type}</span><span class="doc-driver">${escapeHtml(driverName)}</span></div>
        <div class="doc-title">${escapeHtml(doc.doc_name)}</div>
        ${expiresDate ? '<div class="doc-expires">' + (isExpired ? 'Истёк: ' : 'До: ') + expiresDate.toLocaleDateString('ru-RU') + '</div>' : ''}
        ${doc.file_path ? '<a href="/' + doc.file_path + '" target="_blank" class="doc-link">Скачать</a>' : ''}
      </div>`;
    }).join('');
  } catch (err) { console.error(err); }
}

// ===== ТРАНСПОРТ =====
const vehicleModal = document.getElementById('vehicleModal');
const vehicleForm = document.getElementById('vehicleForm');

document.getElementById('addVehicleBtn').addEventListener('click', () => {
  document.getElementById('vehicleModalTitle').textContent = 'Добавить ТС';
  document.getElementById('vehicleId').value = '';
  vehicleForm.reset();
  vehicleModal.classList.add('active');
});

document.getElementById('cancelVehicle').addEventListener('click', () => { vehicleModal.classList.remove('active'); vehicleForm.reset(); });
vehicleModal.addEventListener('click', (e) => { if (e.target === vehicleModal) { vehicleModal.classList.remove('active'); } });

vehicleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('vehicleId').value;
  const data = {
    plate: document.getElementById('vehiclePlate').value.trim(),
    brand: document.getElementById('vehicleBrand').value.trim() || null,
    model: document.getElementById('vehicleModel').value.trim() || null,
    year: Number(document.getElementById('vehicleYear').value) || null,
    odometer: Number(document.getElementById('vehicleOdometer').value) || null
  };
  const driverVal = document.getElementById('vehicleDriver').value;

  try {
    let res;
    if (id) {
      res = await fetch('/api/vehicles/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    } else {
      res = await fetch('/api/vehicles', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    }
    if (res.ok) {
      // Назначение водителя
      const vehicle = await res.json();
      const vId = id || vehicle.id;
      if (driverVal && vId) {
        await fetch('/api/vehicles/' + vId + '/assign', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ driver_id: Number(driverVal) }) });
      }
      vehicleModal.classList.remove('active');
      vehicleForm.reset();
      loadVehicles();
    }
  } catch (err) { console.error(err); }
});

async function loadVehicles() {
  try {
    const res = await fetch('/api/vehicles', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const vehicles = await res.json();
    const body = document.getElementById('vehiclesBody');
    if (vehicles.length === 0) { body.innerHTML = '<div class="empty-state">Нет транспортных средств</div>'; return; }

    body.innerHTML = `<table class="data-table">
      <thead><tr><th>Гос. номер</th><th>Марка</th><th>Модель</th><th>Год</th><th>Пробег</th><th>Водитель</th><th>Действия</th></tr></thead>
      <tbody>${vehicles.map(v => {
        const driverName = v.driver_name || (v.driver_id ? (drivers.find(d => d.id === v.driver_id)?.display_name || 'ID ' + v.driver_id) : '—');
        return `<tr>
          <td><strong>${escapeHtml(v.plate || '')}</strong></td>
          <td>${escapeHtml(v.brand || '—')}</td>
          <td>${escapeHtml(v.model || '—')}</td>
          <td>${v.year || '—'}</td>
          <td>${v.odometer ? v.odometer + ' км' : '—'}</td>
          <td>${escapeHtml(driverName)}</td>
          <td class="vehicle-actions">
            <button class="btn btn-sm btn-primary vehicle-edit" data-id="${v.id}">Ред.</button>
            <button class="btn btn-sm btn-danger vehicle-delete" data-id="${v.id}">Удалить</button>
          </td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;

    // Редактировать ТС
    body.querySelectorAll('.vehicle-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const v = vehicles.find(x => x.id === Number(btn.dataset.id));
        if (!v) return;
        document.getElementById('vehicleModalTitle').textContent = 'Редактировать ТС';
        document.getElementById('vehicleId').value = v.id;
        document.getElementById('vehiclePlate').value = v.plate || '';
        document.getElementById('vehicleBrand').value = v.brand || '';
        document.getElementById('vehicleModel').value = v.model || '';
        document.getElementById('vehicleYear').value = v.year || '';
        document.getElementById('vehicleOdometer').value = v.odometer || '';
        document.getElementById('vehicleDriver').value = v.driver_id || '';
        vehicleModal.classList.add('active');
      });
    });

    // Удалить ТС
    body.querySelectorAll('.vehicle-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Удалить транспортное средство?')) return;
        await fetch('/api/vehicles/' + btn.dataset.id, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
        loadVehicles();
      });
    });
  } catch (err) { console.error(err); }
}

// ===== ОБСЛУЖИВАНИЕ =====
const maintenanceModal = document.getElementById('maintenanceModal');
const maintenanceForm = document.getElementById('maintenanceForm');

document.getElementById('addMaintenanceBtn').addEventListener('click', async () => {
  // Заполняем список транспорта
  try {
    const res = await fetch('/api/vehicles', { headers: { 'Authorization': 'Bearer ' + token } });
    if (res.ok) {
      const vehicles = await res.json();
      const sel = document.getElementById('maintenanceVehicle');
      sel.innerHTML = '';
      vehicles.forEach(v => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = (v.plate || '') + ' ' + (v.brand || '') + ' ' + (v.model || '');
        sel.appendChild(opt);
      });
    }
  } catch {}
  maintenanceForm.reset();
  maintenanceModal.classList.add('active');
});

document.getElementById('cancelMaintenance').addEventListener('click', () => { maintenanceModal.classList.remove('active'); });
maintenanceModal.addEventListener('click', (e) => { if (e.target === maintenanceModal) maintenanceModal.classList.remove('active'); });

maintenanceForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = {
    vehicle_id: Number(document.getElementById('maintenanceVehicle').value),
    type: document.getElementById('maintenanceType').value.trim(),
    description: document.getElementById('maintenanceDesc').value.trim() || null,
    cost: Number(document.getElementById('maintenanceCost').value) || null,
    mileage: Number(document.getElementById('maintenanceMileage').value) || null,
    next_date: document.getElementById('maintenanceNext').value || null
  };
  try {
    const res = await fetch('/api/maintenance', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    if (res.ok) { maintenanceModal.classList.remove('active'); maintenanceForm.reset(); loadMaintenance(); }
  } catch (err) { console.error(err); }
});

async function loadMaintenance() {
  try {
    const res = await fetch('/api/maintenance', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const records = await res.json();
    const list = document.getElementById('maintenanceList');

    if (records.length === 0) {
      list.innerHTML = '<div class="empty-state">Нет записей обслуживания</div>';
    } else {
      list.innerHTML = `<table class="data-table">
        <thead><tr><th>Транспорт</th><th>Тип</th><th>Описание</th><th>Стоимость</th><th>Пробег</th><th>Дата</th></tr></thead>
        <tbody>${records.map(r => `<tr>
          <td>${escapeHtml(r.vehicle_plate || r.vehicle_id || '—')}</td>
          <td>${escapeHtml(r.type || '—')}</td>
          <td>${escapeHtml(r.description || '—')}</td>
          <td>${r.cost ? r.cost + ' ₽' : '—'}</td>
          <td>${r.mileage ? r.mileage + ' км' : '—'}</td>
          <td>${formatDate(r.created_at)}</td>
        </tr>`).join('')}</tbody>
      </table>`;
    }

    // Предстоящее обслуживание
    const upcomingRes = await fetch('/api/maintenance/upcoming', { headers: { 'Authorization': 'Bearer ' + token } });
    if (upcomingRes.ok) {
      const upcoming = await upcomingRes.json();
      const upEl = document.getElementById('maintenanceUpcoming');
      if (upcoming.length > 0) {
        upEl.innerHTML = '<h4 style="margin-bottom:8px;color:var(--danger)">Предстоящее обслуживание:</h4>' +
          upcoming.map(u => `<div class="doc-card-disp expiring" style="margin-bottom:6px">
            <strong>${escapeHtml(u.vehicle_plate || '')}</strong> — ${escapeHtml(u.type || '')}
            ${u.next_date ? '<br>Дата: ' + new Date(u.next_date).toLocaleDateString('ru-RU') : ''}
          </div>`).join('');
      } else {
        upEl.innerHTML = '';
      }
    }
  } catch (err) { console.error(err); }
}

// ===== ЗАРПЛАТА =====
const salaryModal = document.getElementById('salaryModal');
const salaryForm = document.getElementById('salaryForm');

document.getElementById('addSalaryBtn').addEventListener('click', () => {
  salaryForm.reset();
  document.getElementById('salaryCalcResult').classList.add('hidden');
  salaryModal.classList.add('active');
});

document.getElementById('cancelSalary').addEventListener('click', () => { salaryModal.classList.remove('active'); });
salaryModal.addEventListener('click', (e) => { if (e.target === salaryModal) salaryModal.classList.remove('active'); });

// Авто-расчёт
document.getElementById('salaryCalcBtn').addEventListener('click', async () => {
  const driverId = document.getElementById('salaryDriver').value;
  const from = document.getElementById('salaryFrom').value;
  const to = document.getElementById('salaryTo').value;
  if (!driverId || !from || !to) { alert('Выберите водителя и период'); return; }

  try {
    const res = await fetch(`/api/salary/calculate/${driverId}?from=${from}&to=${to}`, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const data = await res.json();
    const resultEl = document.getElementById('salaryCalcResult');
    resultEl.innerHTML = `<strong>Расчёт:</strong> Оклад: ${data.base || 0} ₽, Бонус: ${data.bonus || 0} ₽, Штраф: ${data.penalty || 0} ₽, <strong>Итого: ${data.total || 0} ₽</strong>`;
    resultEl.classList.remove('hidden');

    // Заполняем поля
    if (data.base) document.getElementById('salaryBase').value = data.base;
    if (data.bonus) document.getElementById('salaryBonus').value = data.bonus;
    if (data.penalty) document.getElementById('salaryPenalty').value = data.penalty;
  } catch (err) { console.error(err); }
});

salaryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = {
    driver_id: Number(document.getElementById('salaryDriver').value),
    period_from: document.getElementById('salaryFrom').value,
    period_to: document.getElementById('salaryTo').value,
    base: Number(document.getElementById('salaryBase').value) || 0,
    bonus: Number(document.getElementById('salaryBonus').value) || 0,
    penalty: Number(document.getElementById('salaryPenalty').value) || 0
  };
  try {
    const res = await fetch('/api/salary', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    if (res.ok) { salaryModal.classList.remove('active'); salaryForm.reset(); loadSalary(); }
  } catch (err) { console.error(err); }
});

const salaryFilterDriver = document.getElementById('salaryFilterDriver');
salaryFilterDriver.addEventListener('change', loadSalary);

async function loadSalary() {
  try {
    let url = '/api/salary?';
    if (salaryFilterDriver.value) url += 'driver_id=' + salaryFilterDriver.value;
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const records = await res.json();
    const body = document.getElementById('salaryBody');
    if (records.length === 0) { body.innerHTML = '<div class="empty-state">Нет начислений</div>'; return; }

    const statusLabels = { 'draft': 'Черновик', 'approved': 'Утверждён', 'paid': 'Выплачен' };
    const statusColors = { 'draft': '#6b7280', 'approved': '#f59e0b', 'paid': '#16a34a' };

    body.innerHTML = `<table class="data-table">
      <thead><tr><th>Водитель</th><th>Период</th><th>Оклад</th><th>Бонус</th><th>Штраф</th><th>Итого</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody>${records.map(r => {
        const driverName = drivers.find(d => d.id === r.driver_id)?.display_name || 'ID ' + r.driver_id;
        const total = (r.base || 0) + (r.bonus || 0) - (r.penalty || 0);
        const status = r.status || 'draft';
        let actions = '';
        if (status === 'draft') actions = `<button class="btn btn-sm btn-primary salary-approve" data-id="${r.id}">Утвердить</button>`;
        if (status === 'approved') actions = `<button class="btn btn-sm" style="background:var(--success);color:#fff" data-id="${r.id}" class="salary-pay">Выплатить</button>`;

        return `<tr>
          <td>${escapeHtml(driverName)}</td>
          <td>${r.period_from ? formatDateShort(r.period_from) : '—'} — ${r.period_to ? formatDateShort(r.period_to) : '—'}</td>
          <td>${r.base || 0} ₽</td>
          <td>${r.bonus || 0} ₽</td>
          <td>${r.penalty || 0} ₽</td>
          <td><strong>${total} ₽</strong></td>
          <td><span class="salary-status" style="background:${statusColors[status]}">${statusLabels[status] || status}</span></td>
          <td>${actions}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;

    // Утверждение
    body.querySelectorAll('.salary-approve').forEach(btn => {
      btn.addEventListener('click', async () => {
        await fetch('/api/salary/' + btn.dataset.id + '/status', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ status: 'approved' }) });
        loadSalary();
      });
    });

    // Выплата
    body.querySelectorAll('[class*="salary-pay"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await fetch('/api/salary/' + btn.dataset.id + '/status', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ status: 'paid' }) });
        loadSalary();
      });
    });
  } catch (err) { console.error(err); }
}

// ===== ОТЧЁТЫ =====
document.getElementById('loadReportBtn').addEventListener('click', loadReports);
document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);

async function loadReports() {
  const from = document.getElementById('reportFrom').value;
  const to = document.getElementById('reportTo').value;
  const driverId = document.getElementById('reportDriver').value;

  try {
    // Основной отчёт за период
    let url = '/api/reports/period?';
    if (from) url += 'from=' + from + '&';
    if (to) url += 'to=' + to + '&';
    if (driverId) url += 'driver_id=' + driverId + '&';

    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    let reportData = {};
    if (res.ok) reportData = await res.json();

    // Сводка
    const summary = document.getElementById('reportsSummary');
    summary.innerHTML = `
      <div class="stat-card"><div class="stat-value">${reportData.total_tasks || 0}</div><div class="stat-label">Заданий</div></div>
      <div class="stat-card"><div class="stat-value">${reportData.completed_tasks || 0}</div><div class="stat-label">Выполнено</div></div>
      <div class="stat-card"><div class="stat-value">${(reportData.total_fuel || 0).toFixed(0)} л</div><div class="stat-label">Топливо</div></div>
      <div class="stat-card"><div class="stat-value">${(reportData.total_hours || 0).toFixed(1)} ч</div><div class="stat-label">Часы работы</div></div>
      <div class="stat-card"><div class="stat-value">${(reportData.total_distance || 0).toFixed(0)} км</div><div class="stat-label">Пробег</div></div>
    `;

    // Графики Chart.js
    buildCharts(reportData);

    // Рейтинг водителей
    const ratingRes = await fetch('/api/reports/drivers-rating', { headers: { 'Authorization': 'Bearer ' + token } });
    if (ratingRes.ok) {
      const rating = await ratingRes.json();
      const ratingEl = document.getElementById('driversRating');
      if (rating.length === 0) {
        ratingEl.innerHTML = '<div class="empty-state">Нет данных</div>';
      } else {
        ratingEl.innerHTML = `<table class="data-table">
          <thead><tr><th>#</th><th>Водитель</th><th>Заданий</th><th>Выполнено</th><th>Рейтинг</th></tr></thead>
          <tbody>${rating.map((r, i) => `<tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(r.driver_name || 'ID ' + r.driver_id)}</td>
            <td>${r.total_tasks || 0}</td>
            <td>${r.completed_tasks || 0}</td>
            <td><strong>${r.rating || '—'}</strong></td>
          </tr>`).join('')}</tbody>
        </table>`;
      }
    }
  } catch (err) { console.error('Ошибка загрузки отчётов:', err); }
}

function buildCharts(data) {
  // Уничтожаем предыдущие графики
  Object.values(chartInstances).forEach(c => { try { c.destroy(); } catch {} });
  chartInstances = {};

  // График заданий
  if (data.tasks_by_date) {
    const ctx = document.getElementById('chartTasks').getContext('2d');
    chartInstances.tasks = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: Object.keys(data.tasks_by_date),
        datasets: [{
          label: 'Задания',
          data: Object.values(data.tasks_by_date),
          backgroundColor: 'rgba(37, 99, 235, 0.6)',
          borderColor: '#2563eb',
          borderWidth: 1
        }]
      },
      options: { responsive: true, plugins: { title: { display: true, text: 'Задания по дням' } } }
    });
  }

  // График топлива
  if (data.fuel_by_date) {
    const ctx = document.getElementById('chartFuel').getContext('2d');
    chartInstances.fuel = new Chart(ctx, {
      type: 'line',
      data: {
        labels: Object.keys(data.fuel_by_date),
        datasets: [{
          label: 'Литры',
          data: Object.values(data.fuel_by_date),
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.1)',
          fill: true,
          tension: 0.3
        }]
      },
      options: { responsive: true, plugins: { title: { display: true, text: 'Расход топлива' } } }
    });
  }

  // График часов
  if (data.hours_by_date) {
    const ctx = document.getElementById('chartHours').getContext('2d');
    chartInstances.hours = new Chart(ctx, {
      type: 'line',
      data: {
        labels: Object.keys(data.hours_by_date),
        datasets: [{
          label: 'Часы',
          data: Object.values(data.hours_by_date),
          borderColor: '#16a34a',
          backgroundColor: 'rgba(22, 163, 74, 0.1)',
          fill: true,
          tension: 0.3
        }]
      },
      options: { responsive: true, plugins: { title: { display: true, text: 'Часы работы' } } }
    });
  }
}

async function exportCSV() {
  const from = document.getElementById('reportFrom').value;
  const to = document.getElementById('reportTo').value;
  let url = '/api/reports/export/csv?type=general';
  if (from) url += '&from=' + from;
  if (to) url += '&to=' + to;

  try {
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) { alert('Ошибка экспорта'); return; }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'report_' + (from || 'all') + '_' + (to || 'all') + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  } catch (err) { console.error(err); }
}

// ===== SOS =====
document.getElementById('refreshSosBtn').addEventListener('click', loadSOS);

function initSosMap() {
  if (sosMap) return;
  const el = document.getElementById('sosMap');
  if (!el) return;
  sosMap = L.map('sosMap').setView([55.75, 37.62], 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap'
  }).addTo(sosMap);
  setTimeout(() => sosMap.invalidateSize(), 200);
}

async function loadSOS() {
  try {
    const res = await fetch('/api/sos', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const alerts = await res.json();
    const body = document.getElementById('sosBody');

    if (alerts.length === 0) { body.innerHTML = '<div class="empty-state">Нет SOS-сигналов</div>'; return; }

    const statusLabels = { 'active': 'Активный', 'acknowledged': 'Принят', 'resolved': 'Разрешён' };
    const statusColors = { 'active': '#dc2626', 'acknowledged': '#f59e0b', 'resolved': '#16a34a' };

    body.innerHTML = alerts.map(a => {
      const status = a.status || 'active';
      const isActive = status === 'active' || status === 'acknowledged';
      return `<div class="sos-card ${isActive ? 'active-sos' : ''}">
        <div class="sos-header">
          <span class="sos-driver">${escapeHtml(a.driver_name || 'Водитель')}</span>
          <span class="sos-status-badge" style="background:${statusColors[status]}">${statusLabels[status] || status}</span>
          <span class="sos-time">${formatDate(a.created_at)}</span>
        </div>
        ${a.message ? '<div class="sos-message">' + escapeHtml(a.message) + '</div>' : ''}
        ${a.lat && a.lng ? '<div class="sos-coords">' + a.lat + ', ' + a.lng + '</div>' : ''}
        <div class="sos-actions">
          ${status === 'active' ? '<button class="btn btn-sm btn-primary sos-ack" data-id="' + a.id + '">Принять</button>' : ''}
          ${isActive ? '<button class="btn btn-sm" style="background:var(--success);color:#fff" data-id="' + a.id + '" class="sos-resolve">Разрешить</button>' : ''}
        </div>
      </div>`;
    }).join('');

    // SOS маркеры на мини-карте
    if (sosMap) {
      Object.values(sosMarkers).forEach(m => sosMap.removeLayer(m));
      sosMarkers = {};
      const bounds = [];
      alerts.forEach(a => {
        if (!a.lat || !a.lng) return;
        const isActive = (a.status === 'active' || a.status === 'acknowledged');
        const icon = L.divIcon({
          className: 'sos-map-icon',
          html: `<div style="background:${isActive ? '#dc2626' : '#16a34a'};width:16px;height:16px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.3)"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        });
        sosMarkers[a.id] = L.marker([a.lat, a.lng], { icon }).addTo(sosMap).bindPopup(`<b>${escapeHtml(a.driver_name || 'Водитель')}</b><br>${a.message || ''}`);
        bounds.push([a.lat, a.lng]);
      });
      if (bounds.length > 0) sosMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
    }

    // Обработчики кнопок
    body.querySelectorAll('.sos-ack').forEach(btn => {
      btn.addEventListener('click', () => {
        if (chat.socket) chat.socket.emit('sos:acknowledge', { alertId: Number(btn.dataset.id) });
        setTimeout(loadSOS, 500);
      });
    });

    body.querySelectorAll('[class*="sos-resolve"]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (chat.socket) chat.socket.emit('sos:resolve', { alertId: Number(btn.dataset.id) });
        setTimeout(loadSOS, 500);
      });
    });
  } catch (err) { console.error(err); }
}

// ===== НАСТРОЙКИ — ВЕБХУКИ =====
const webhookModal = document.getElementById('webhookModal');
const webhookForm = document.getElementById('webhookForm');

document.getElementById('addWebhookBtn').addEventListener('click', () => {
  document.getElementById('webhookModalTitle').textContent = 'Добавить вебхук';
  document.getElementById('webhookId').value = '';
  webhookForm.reset();
  document.getElementById('webhookActive').checked = true;
  webhookModal.classList.add('active');
});

document.getElementById('cancelWebhook').addEventListener('click', () => webhookModal.classList.remove('active'));
webhookModal.addEventListener('click', (e) => { if (e.target === webhookModal) webhookModal.classList.remove('active'); });

webhookForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('webhookId').value;
  const data = {
    url: document.getElementById('webhookUrl').value.trim(),
    event: document.getElementById('webhookEvent').value.trim(),
    active: document.getElementById('webhookActive').checked
  };
  try {
    let res;
    if (id) {
      res = await fetch('/api/webhooks/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    } else {
      res = await fetch('/api/webhooks', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    }
    if (res.ok) { webhookModal.classList.remove('active'); webhookForm.reset(); loadWebhooks(); }
  } catch (err) { console.error(err); }
});

async function loadWebhooks() {
  try {
    const res = await fetch('/api/webhooks', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const hooks = await res.json();
    const list = document.getElementById('webhooksList');
    if (hooks.length === 0) { list.innerHTML = '<div class="empty-state">Нет вебхуков</div>'; return; }

    list.innerHTML = hooks.map(h => `<div class="webhook-card">
      <div class="wh-info">
        <div class="wh-url">${escapeHtml(h.url)}</div>
        <div class="wh-event">${escapeHtml(h.event)} — ${h.active ? '✅ Активен' : '❌ Отключён'}</div>
      </div>
      <div class="wh-actions">
        <button class="btn btn-sm btn-primary wh-edit" data-id="${h.id}">Ред.</button>
        <button class="btn btn-sm wh-test" data-id="${h.id}" style="background:#f59e0b;color:#fff">Тест</button>
        <button class="btn btn-sm btn-danger wh-delete" data-id="${h.id}">Удалить</button>
      </div>
    </div>`).join('');

    list.querySelectorAll('.wh-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const h = hooks.find(x => x.id === Number(btn.dataset.id));
        if (!h) return;
        document.getElementById('webhookModalTitle').textContent = 'Редактировать вебхук';
        document.getElementById('webhookId').value = h.id;
        document.getElementById('webhookUrl').value = h.url;
        document.getElementById('webhookEvent').value = h.event;
        document.getElementById('webhookActive').checked = h.active;
        webhookModal.classList.add('active');
      });
    });

    list.querySelectorAll('.wh-test').forEach(btn => {
      btn.addEventListener('click', async () => {
        const res = await fetch('/api/webhooks/test/' + btn.dataset.id, { method: 'POST', headers: { 'Authorization': 'Bearer ' + token } });
        alert(res.ok ? 'Тест отправлен!' : 'Ошибка тестирования');
      });
    });

    list.querySelectorAll('.wh-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Удалить вебхук?')) return;
        await fetch('/api/webhooks/' + btn.dataset.id, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
        loadWebhooks();
      });
    });
  } catch (err) { console.error(err); }
}

// ===== НАСТРОЙКИ — БЭКАПЫ =====
document.getElementById('createBackupBtn').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/backup/create', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token } });
    if (res.ok) { alert('Бэкап создан!'); loadBackups(); }
    else alert('Ошибка создания бэкапа');
  } catch { alert('Ошибка соединения'); }
});

async function loadBackups() {
  try {
    const res = await fetch('/api/backup', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const backups = await res.json();
    const list = document.getElementById('backupsList');
    if (backups.length === 0) { list.innerHTML = '<div class="empty-state">Нет бэкапов</div>'; return; }

    list.innerHTML = backups.map(b => `<div class="backup-card">
      <div style="flex:1">
        <div style="font-weight:500">${escapeHtml(b.filename || b.name || 'Бэкап')}</div>
        <div style="font-size:12px;color:var(--gray-400)">${formatDate(b.created_at)} — ${b.size ? (b.size / 1024).toFixed(1) + ' KB' : ''}</div>
      </div>
    </div>`).join('');
  } catch (err) { console.error(err); }
}

// ===== НАСТРОЙКИ — ШАБЛОНЫ =====
const templateSettingsModal = document.getElementById('templateModal');
const templateSettingsForm = document.getElementById('templateForm');

document.getElementById('addTemplateBtn').addEventListener('click', () => {
  document.getElementById('templateModalTitle').textContent = 'Добавить шаблон';
  document.getElementById('templateId').value = '';
  templateSettingsForm.reset();
  templateSettingsModal.classList.add('active');
});

document.getElementById('cancelTemplate').addEventListener('click', () => templateSettingsModal.classList.remove('active'));
templateSettingsModal.addEventListener('click', (e) => { if (e.target === templateSettingsModal) templateSettingsModal.classList.remove('active'); });

templateSettingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('templateId').value;
  const data = {
    title: document.getElementById('templateTitle').value.trim(),
    text: document.getElementById('templateText').value.trim(),
    role: 'dispatcher'
  };
  try {
    let res;
    if (id) {
      res = await fetch('/api/templates/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    } else {
      res = await fetch('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify(data) });
    }
    if (res.ok) { templateSettingsModal.classList.remove('active'); templateSettingsForm.reset(); loadTemplatesSettings(); loadChatTemplates(); }
  } catch (err) { console.error(err); }
});

async function loadTemplatesSettings() {
  try {
    const res = await fetch('/api/templates?role=dispatcher', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) return;
    const templates = await res.json();
    const list = document.getElementById('templatesList');
    if (templates.length === 0) { list.innerHTML = '<div class="empty-state">Нет шаблонов</div>'; return; }

    list.innerHTML = templates.map(t => `<div class="template-mgmt-card">
      <div class="tpl-info">
        <div style="font-weight:500">${escapeHtml(t.title || t.name || '')}</div>
        <div style="font-size:12px;color:var(--gray-400)">${escapeHtml((t.text || '').substring(0, 80))}</div>
      </div>
      <div class="tpl-actions">
        <button class="btn btn-sm btn-primary tpl-edit" data-id="${t.id}">Ред.</button>
        <button class="btn btn-sm btn-danger tpl-delete" data-id="${t.id}">Удалить</button>
      </div>
    </div>`).join('');

    list.querySelectorAll('.tpl-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = templates.find(x => x.id === Number(btn.dataset.id));
        if (!t) return;
        document.getElementById('templateModalTitle').textContent = 'Редактировать шаблон';
        document.getElementById('templateId').value = t.id;
        document.getElementById('templateTitle').value = t.title || t.name || '';
        document.getElementById('templateText').value = t.text || '';
        templateSettingsModal.classList.add('active');
      });
    });

    list.querySelectorAll('.tpl-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Удалить шаблон?')) return;
        await fetch('/api/templates/' + btn.dataset.id, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
        loadTemplatesSettings();
        loadChatTemplates();
      });
    });
  } catch (err) { console.error(err); }
}

// Подтабы настроек
document.querySelectorAll('.settings-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.stab;
    document.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
    const panel = document.getElementById('settings' + target.charAt(0).toUpperCase() + target.slice(1));
    if (panel) panel.classList.add('active');
  });
});

// ===== ВЫХОД =====
document.getElementById('logoutBtn').addEventListener('click', () => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
});

// ===== УТИЛИТЫ =====
function scrollToBottom() { messagesArea.scrollTop = messagesArea.scrollHeight; }
function escapeHtml(text) { if (!text) return ''; const div = document.createElement('div'); div.textContent = text; return div.innerHTML; }
function formatTime(dateStr) {
  if (!dateStr) return '';
  try { const d = new Date(dateStr); return isNaN(d.getTime()) ? dateStr : d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
  catch { return dateStr; }
}
function formatDate(dateStr) {
  if (!dateStr) return '';
  try { const d = new Date(dateStr); return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
  catch { return dateStr; }
}
function formatDateShort(dateStr) {
  if (!dateStr) return '';
  try { const d = new Date(dateStr); return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('ru-RU'); }
  catch { return dateStr; }
}
