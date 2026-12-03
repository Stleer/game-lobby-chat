import {
  FirebaseRTDBAdapter,
  LocalDemoAdapter,
  generateRoomCode,
  normalizeRoomId
} from './realtime-adapter.js';

const AVATARS = ['🦊', '🐺', '🦅', '🐉', '⚡', '🛡️', '🎯', '👾'];
const ROLES = [
  { id: 'Atacante', icon: '⚔️', color: '#38bdf8' },
  { id: 'Suporte', icon: '🛡️', color: '#34d399' },
  { id: 'Estrategista', icon: '🧠', color: '#a78bfa' },
  { id: 'Tanque', icon: '🔥', color: '#fb7185' }
];
const EMOJIS = ['🔥', '🎮', '🚀', '🛡️', '⚔️', '✅', '😂', '👀', '💀', '🏆', '⏱️', '👏'];

const STORAGE_CONFIG_KEY = 'aether_firebase_config_v1';
const STORAGE_PROFILE_KEY = 'aether_player_profile_v1';
const SESSION_PLAYER_ID_KEY = 'aether_session_player_id_v1';

const state = {
  adapter: null,
  player: {
    id: getOrCreateSessionPlayerId(),
    name: '',
    avatar: AVATARS[0],
    role: ROLES[0].id,
    color: ROLES[0].color
  },
  roomId: null,
  roomMeta: null,
  players: [],
  messages: [],
  replyTo: null,
  soundEnabled: true,
  activeMobilePane: 'chat',
  typingTimer: null,
  isTypingSent: false,
  countdownInterval: null,
  lastMessageCount: 0,
  unsubRooms: null,
  unsubRoom: null
};

const el = {};

function cacheElements() {
  const ids = [
    'toast-container',
    'entry-view',
    'lobby-view',
    'btn-open-config-entry',
    'btn-open-config-lobby',
    'btn-banner-config',
    'entry-form',
    'player-name',
    'avatar-picker',
    'role-picker',
    'room-name',
    'room-mode',
    'room-max',
    'join-code',
    'rooms-list',
    'rooms-count-badge',
    'demo-banner',
    'lobby-room-name',
    'lobby-mode-badge',
    'lobby-room-code',
    'btn-copy-code',
    'btn-copy-invite',
    'match-status-pill',
    'match-status-text',
    'btn-sound-toggle',
    'btn-leave-room',
    'mobile-unread-dot',
    'mobile-player-count',
    'pane-roster',
    'pane-chat',
    'roster-count-title',
    'ready-summary-badge',
    'ready-progress-fill',
    'players-list',
    'demo-bot-controls',
    'btn-add-bot',
    'btn-bots-ready',
    'lobby-role-select',
    'btn-toggle-ready',
    'btn-ready-icon',
    'btn-ready-text',
    'btn-start-match',
    'typing-indicator',
    'chat-messages',
    'btn-scroll-bottom',
    'reply-preview',
    'reply-preview-author',
    'reply-preview-text',
    'btn-cancel-reply',
    'chat-form',
    'btn-emoji-toggle',
    'emoji-popover',
    'chat-input',
    'match-overlay',
    'match-overlay-title',
    'match-countdown-number',
    'match-overlay-desc',
    'btn-cancel-match',
    'btn-return-lobby',
    'config-modal',
    'btn-close-config',
    'cfg-paste-snippet',
    'firebase-config-form',
    'cfg-apiKey',
    'cfg-projectId',
    'cfg-databaseURL',
    'cfg-authDomain',
    'cfg-appId',
    'btn-clear-config'
  ];

  for (const id of ids) {
    el[id] = document.getElementById(id);
  }
}

function getOrCreateSessionPlayerId() {
  let id = sessionStorage.getItem(SESSION_PLAYER_ID_KEY);
  if (!id) {
    id = `plr_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_PLAYER_ID_KEY, id);
  }
  return id;
}

function loadSavedProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_PROFILE_KEY) || '{}');
    if (saved.name) state.player.name = saved.name;
    if (saved.avatar && AVATARS.includes(saved.avatar)) state.player.avatar = saved.avatar;
    const matchedRole = ROLES.find((r) => r.id === saved.role);
    if (matchedRole) {
      state.player.role = matchedRole.id;
      state.player.color = matchedRole.color;
    }
  } catch {
    // Ignore corrupt local profile
  }

  el['player-name'].value = state.player.name;
}

function saveProfile() {
  localStorage.setItem(
    STORAGE_PROFILE_KEY,
    JSON.stringify({
      name: state.player.name,
      avatar: state.player.avatar,
      role: state.player.role
    })
  );
}

function resolveFirebaseConfig() {
  const localRaw = localStorage.getItem(STORAGE_CONFIG_KEY);
  if (localRaw) {
    try {
      const parsed = JSON.parse(localRaw);
      if (parsed.apiKey && parsed.databaseURL) return parsed;
    } catch {
      // Fall through to env
    }
  }

  const envCfg = window.__FIREBASE_ENV__ || {};
  if (envCfg.apiKey && envCfg.databaseURL) {
    return envCfg;
  }
  return null;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type !== 'info' ? `toast--${type}` : ''}`;
  toast.textContent = message;
  el['toast-container'].appendChild(toast);
  setTimeout(() => toast.remove(), 3600);
}

function playTone(freq = 540, duration = 0.08, type = 'sine', volume = 0.05) {
  if (!state.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!playTone.ctx) playTone.ctx = new AudioCtx();
    const ctx = playTone.ctx;
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    // Audio playback blocked or unavailable
  }
}

/* ================= PICKERS & STATIC UI ================= */

function renderPickers() {
  el['avatar-picker'].innerHTML = '';
  for (const avatar of AVATARS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `avatar-option ${state.player.avatar === avatar ? 'is-selected' : ''}`;
    btn.textContent = avatar;
    btn.setAttribute('aria-checked', String(state.player.avatar === avatar));
    btn.addEventListener('click', () => {
      state.player.avatar = avatar;
      renderPickers();
    });
    el['avatar-picker'].appendChild(btn);
  }

  el['role-picker'].innerHTML = '';
  el['lobby-role-select'].innerHTML = '';
  for (const role of ROLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `role-option ${state.player.role === role.id ? 'is-selected' : ''}`;
    btn.innerHTML = `<span>${role.icon}</span><span>${role.id}</span>`;
    btn.addEventListener('click', () => {
      state.player.role = role.id;
      state.player.color = role.color;
      renderPickers();
    });
    el['role-picker'].appendChild(btn);

    const opt = document.createElement('option');
    opt.value = role.id;
    opt.textContent = `${role.icon} ${role.id}`;
    el['lobby-role-select'].appendChild(opt);
  }

  el['emoji-popover'].innerHTML = '';
  for (const emoji of EMOJIS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'emoji-btn';
    btn.textContent = emoji;
    btn.addEventListener('click', () => {
      el['chat-input'].value += emoji;
      el['emoji-popover'].classList.add('hidden');
      el['chat-input'].focus();
    });
    el['emoji-popover'].appendChild(btn);
  }
}

function updateConnectionIndicators() {
  const isFirebase = state.adapter?.getMode() === 'firebase';
  const pills = [el['btn-open-config-entry'], el['btn-open-config-lobby']];

  for (const pill of pills) {
    pill.classList.toggle('is-firebase', isFirebase);
    const label = pill.querySelector('.conn-pill__label');
    if (pill.id === 'btn-open-config-lobby') {
      label.textContent = isFirebase ? 'Firebase RTDB' : 'Modo Demo';
    } else {
      label.textContent = isFirebase ? 'Firebase Conectado' : 'Modo Demo Local';
    }
  }

  el['demo-banner'].classList.toggle('hidden', isFirebase);
  el['demo-bot-controls'].classList.toggle('hidden', isFirebase);
}

/* ================= ADAPTER LIFECYCLE ================= */

async function initAdapter() {
  if (state.unsubRooms) {
    state.unsubRooms();
    state.unsubRooms = null;
  }

  const fbConfig = resolveFirebaseConfig();
  if (fbConfig) {
    try {
      const fbAdapter = new FirebaseRTDBAdapter(fbConfig);
      await fbAdapter.init();
      state.adapter = fbAdapter;
      showToast('Conectado ao Firebase Realtime Database!', 'success');
    } catch (err) {
      console.error('Firebase init error:', err);
      showToast(`Erro no Firebase: ${err.message}. Usando Modo Demo.`, 'error');
      const demo = new LocalDemoAdapter();
      await demo.init();
      state.adapter = demo;
    }
  } else {
    const demo = new LocalDemoAdapter();
    await demo.init();
    state.adapter = demo;
  }

  updateConnectionIndicators();
  state.unsubRooms = state.adapter.subscribePublicRooms(renderRoomsList);
}

function renderRoomsList(rooms) {
  el['rooms-count-badge'].textContent = `${rooms.length} ${rooms.length === 1 ? 'sala' : 'salas'}`;
  el['rooms-list'].innerHTML = '';

  if (rooms.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<span class="empty-state__icon">📡</span><p>Nenhuma sala ativa no momento. Crie a primeira ao lado!</p>';
    el['rooms-list'].appendChild(empty);
    return;
  }

  for (const room of rooms) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'room-card';

    const left = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'room-card__name';
    nameEl.textContent = room.name;

    const metaEl = document.createElement('div');
    metaEl.className = 'room-card__meta';
    const codeSpan = document.createElement('span');
    codeSpan.className = 'room-card__code';
    codeSpan.textContent = `#${room.id}`;

    const modeSpan = document.createElement('span');
    modeSpan.textContent = room.mode || 'Arena';

    const slotsSpan = document.createElement('span');
    slotsSpan.textContent = `${room.playerCount || 1}/${room.maxPlayers || 6} jogadores`;

    metaEl.append(codeSpan, modeSpan, slotsSpan);
    left.append(nameEl, metaEl);

    const badge = document.createElement('span');
    badge.className = `badge ${room.status === 'waiting' ? 'badge--emerald' : 'badge--amber'}`;
    badge.textContent = room.status === 'waiting' ? 'Aberta' : 'Iniciando';

    card.append(left, badge);
    card.addEventListener('click', () => {
      switchEntryTab('join');
      el['join-code'].value = room.id;
      if (el['player-name'].value.trim()) {
        joinExistingRoom(room.id);
      } else {
        el['player-name'].focus();
        showToast(`Código ${room.id} preenchido. Informe seu codinome e entre!`);
      }
    });

    el['rooms-list'].appendChild(card);
  }
}

/* ================= ENTRY & ROOM ACTIONS ================= */

function switchEntryTab(tabName) {
  document.querySelectorAll('.entry-tab').forEach((btn) => {
    const active = btn.dataset.entryTab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.querySelectorAll('.entry-tab-panel').forEach((panel) => {
    panel.classList.toggle('is-active', panel.id === `tab-${tabName}`);
  });
}

function validateNickname() {
  const name = el['player-name'].value.trim();
  if (name.length < 2) {
    showToast('Digite um codinome com pelo menos 2 caracteres.', 'error');
    el['player-name'].focus();
    return null;
  }
  state.player.name = name;
  saveProfile();
  return name;
}

async function createAndEnterRoom() {
  if (!validateNickname()) return;

  const roomName = el['room-name'].value.trim() || `Sala de ${state.player.name}`;
  const mode = el['room-mode'].value;
  const maxPlayers = Number(el['room-max'].value);
  const roomId = generateRoomCode();

  try {
    await state.adapter.createRoom({
      roomId,
      name: roomName,
      mode,
      maxPlayers,
      player: state.player
    });
    enterLobbyView(roomId);
  } catch (err) {
    showToast(`Não foi possível criar a sala: ${err.message}`, 'error');
  }
}

async function joinExistingRoom(explicitCode) {
  if (!validateNickname()) return;
  const code = normalizeRoomId(explicitCode || el['join-code'].value);
  if (!code) {
    showToast('Informe o código da sala para entrar.', 'error');
    el['join-code'].focus();
    return;
  }

  try {
    await state.adapter.joinRoom({ roomId: code, player: state.player });
    enterLobbyView(code);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function enterLobbyView(roomId) {
  state.roomId = roomId;
  state.lastMessageCount = 0;
  state.replyTo = null;
  renderReplyPreview();

  el['entry-view'].classList.add('hidden');
  el['lobby-view'].classList.remove('hidden');
  el['lobby-room-code'].textContent = roomId;
  el['lobby-role-select'].value = state.player.role;

  const url = new URL(window.location.href);
  url.searchParams.set('room', roomId);
  window.history.replaceState({}, '', url);

  if (state.unsubRoom) state.unsubRoom();
  state.unsubRoom = state.adapter.subscribeRoom(roomId, {
    onMeta: handleRoomMetaUpdate,
    onPlayers: handlePlayersUpdate,
    onMessages: handleMessagesUpdate,
    onNotFound: () => {
      showToast('Esta sala foi encerrada.', 'info');
      exitLobbyToEntry(false);
    }
  });

  playTone(620, 0.1, 'triangle');
}

async function exitLobbyToEntry(notifyServer = true) {
  stopCountdownTimer();
  el['match-overlay'].classList.add('hidden');

  if (state.unsubRoom) {
    state.unsubRoom();
    state.unsubRoom = null;
  }

  if (notifyServer && state.roomId && state.adapter) {
    await state.adapter.leaveRoom(state.roomId, state.player.id, state.player.name).catch(() => {});
  }

  state.roomId = null;
  state.roomMeta = null;
  state.players = [];
  state.messages = [];

  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState({}, '', url);

  el['lobby-view'].classList.add('hidden');
  el['entry-view'].classList.remove('hidden');
}

/* ================= LOBBY REAL-TIME HANDLERS ================= */

function handleRoomMetaUpdate(meta) {
  state.roomMeta = meta;
  el['lobby-room-name'].textContent = meta.name || 'Sala de Espera';
  el['lobby-mode-badge'].textContent = meta.mode || 'Arena';

  const statusPill = el['match-status-pill'];
  statusPill.classList.remove('status-pill--waiting', 'status-pill--ready', 'status-pill--starting');

  if (meta.status === 'starting') {
    statusPill.classList.add('status-pill--starting');
    el['match-status-text'].textContent = 'Iniciando Partida...';
    startCountdownOverlay(meta.countdownStart);
  } else if (meta.status === 'in_match') {
    statusPill.classList.add('status-pill--ready');
    el['match-status-text'].textContent = 'Partida em Andamento';
    showInMatchOverlay();
  } else {
    statusPill.classList.add('status-pill--waiting');
    el['match-status-text'].textContent = 'Aguardando Jogadores';
    stopCountdownTimer();
    el['match-overlay'].classList.add('hidden');
  }

  renderRosterControls();
}

function handlePlayersUpdate(players) {
  // Check if local player was kicked
  const stillHere = players.some((p) => p.id === state.player.id);
  if (!stillHere && state.roomId && players.length > 0) {
    showToast('Você saiu ou foi removido da sala.', 'error');
    exitLobbyToEntry(false);
    return;
  }

  state.players = players;
  renderPlayersRoster();
  renderTypingIndicator();
  renderRosterControls();
}

function handleMessagesUpdate(messages) {
  const prevCount = state.lastMessageCount;
  state.messages = messages;
  state.lastMessageCount = messages.length;

  const container = el['chat-messages'];
  const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 90;

  renderChatMessages();

  if (messages.length > prevCount && prevCount > 0) {
    const newest = messages[messages.length - 1];
    if (newest.senderId !== state.player.id) {
      playTone(newest.type === 'system' ? 440 : 720, 0.07, 'sine', 0.04);
      if (state.activeMobilePane !== 'chat') {
        el['mobile-unread-dot'].classList.remove('hidden');
      }
    }
  }

  if (nearBottom || prevCount === 0) {
    scrollChatToBottom();
  } else if (messages.length > prevCount) {
    el['btn-scroll-bottom'].classList.remove('hidden');
  }
}

/* ================= RENDERING ================= */

function renderPlayersRoster() {
  const maxPlayers = state.roomMeta?.maxPlayers || 6;
  const readyCount = state.players.filter((p) => p.ready).length;
  const total = state.players.length;
  const pct = total > 0 ? Math.round((readyCount / total) * 100) : 0;

  el['roster-count-title'].textContent = `${total} / ${maxPlayers} Jogadores`;
  el['mobile-player-count'].textContent = String(total);
  el['ready-summary-badge'].textContent = `${readyCount} ${readyCount === 1 ? 'pronto' : 'prontos'}`;
  el['ready-summary-badge'].className = `badge ${total > 0 && readyCount === total ? 'badge--emerald' : 'badge--amber'}`;
  el['ready-progress-fill'].style.width = `${pct}%`;

  const amIHost = state.roomMeta?.hostId === state.player.id;
  el['players-list'].innerHTML = '';

  for (const player of state.players) {
    const isSelf = player.id === state.player.id;
    const card = document.createElement('div');
    card.className = `player-card ${isSelf ? 'is-self' : ''} ${player.ready ? 'is-ready' : ''}`;

    const left = document.createElement('div');
    left.className = 'player-card__left';

    const avatar = document.createElement('div');
    avatar.className = 'player-avatar';
    avatar.textContent = player.avatar || '🎮';

    const info = document.createElement('div');
    info.className = 'player-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'player-name-row';

    const nameEl = document.createElement('span');
    nameEl.className = 'player-name';
    nameEl.textContent = isSelf ? `${player.name} (Você)` : player.name;
    nameRow.appendChild(nameEl);

    if (player.isHost || player.id === state.roomMeta?.hostId) {
      const crown = document.createElement('span');
      crown.className = 'host-crown';
      crown.title = 'Líder da Sala';
      crown.textContent = '👑';
      nameRow.appendChild(crown);
    }

    const roleEl = document.createElement('div');
    roleEl.className = 'player-role';
    roleEl.textContent = player.role || 'Jogador';

    info.append(nameRow, roleEl);
    left.append(avatar, info);

    const right = document.createElement('div');
    right.className = 'player-card__right';

    const chip = document.createElement('span');
    chip.className = `ready-chip ${player.ready ? 'ready-chip--yes' : 'ready-chip--no'}`;
    chip.textContent = player.ready ? 'PRONTO' : 'ESPERANDO';
    right.appendChild(chip);

    if (amIHost && !isSelf) {
      const kick = document.createElement('button');
      kick.type = 'button';
      kick.className = 'kick-btn';
      kick.title = `Remover ${player.name}`;
      kick.textContent = '✕';
      kick.addEventListener('click', () => {
        state.adapter.kickPlayer(state.roomId, player.id, player.name);
      });
      right.appendChild(kick);
    }

    card.append(left, right);
    el['players-list'].appendChild(card);
  }
}

function renderRosterControls() {
  const self = state.players.find((p) => p.id === state.player.id);
  const isReady = Boolean(self?.ready);
  const amIHost = state.roomMeta?.hostId === state.player.id;

  el['btn-toggle-ready'].classList.toggle('is-ready', isReady);
  el['btn-ready-icon'].textContent = isReady ? '✕' : '✓';
  el['btn-ready-text'].textContent = isReady ? 'CANCELAR PRONTO' : 'ESTOU PRONTO';

  el['btn-start-match'].classList.toggle('hidden', !amIHost);
  if (amIHost) {
    const allReady = state.players.length > 0 && state.players.every((p) => p.ready);
    el['btn-start-match'].querySelector('span').textContent = allReady
      ? 'INICIAR PARTIDA AGORA'
      : 'FORÇAR INÍCIO DA PARTIDA';
  }
}

function renderTypingIndicator() {
  const typingNames = state.players
    .filter((p) => p.typing && p.id !== state.player.id)
    .map((p) => p.name);

  if (typingNames.length === 0) {
    el['typing-indicator'].textContent = '';
  } else if (typingNames.length === 1) {
    el['typing-indicator'].textContent = `${typingNames[0]} está digitando...`;
  } else {
    el['typing-indicator'].textContent = `${typingNames.join(', ')} estão digitando...`;
  }
}

function formatTime(ts) {
  if (!ts) return '';
  const date = new Date(ts);
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function renderChatMessages() {
  const container = el['chat-messages'];
  container.innerHTML = '';

  for (const msg of state.messages) {
    if (msg.type === 'system') {
      const sys = document.createElement('div');
      sys.className = 'msg-system';
      sys.textContent = `${msg.text} • ${formatTime(msg.createdAt)}`;
      container.appendChild(sys);
      continue;
    }

    const isSelf = msg.senderId === state.player.id;
    const row = document.createElement('div');
    row.className = `msg-row ${isSelf ? 'is-self' : ''}`;

    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.textContent = msg.senderAvatar || '🎮';

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';

    const meta = document.createElement('div');
    meta.className = 'msg-meta';

    const author = document.createElement('span');
    author.className = 'msg-author';
    author.textContent = msg.senderName || 'Jogador';
    if (msg.senderColor) author.style.color = msg.senderColor;

    const roleTag = document.createElement('span');
    roleTag.className = 'msg-role-tag';
    roleTag.textContent = msg.senderRole || 'Lobby';

    const time = document.createElement('span');
    time.className = 'msg-time';
    time.textContent = formatTime(msg.createdAt);

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'msg-reply-btn';
    replyBtn.title = 'Responder';
    replyBtn.textContent = '↩';
    replyBtn.addEventListener('click', () => {
      state.replyTo = {
        author: msg.senderName,
        text: msg.text
      };
      renderReplyPreview();
      el['chat-input'].focus();
    });

    meta.append(author, roleTag, time, replyBtn);
    bubble.appendChild(meta);

    if (msg.replyTo) {
      const quote = document.createElement('div');
      quote.className = 'msg-quote';
      const qAuthor = document.createElement('strong');
      qAuthor.textContent = `${msg.replyTo.author}: `;
      const qText = document.createElement('span');
      qText.textContent = msg.replyTo.text;
      quote.append(qAuthor, qText);
      bubble.appendChild(quote);
    }

    const text = document.createElement('div');
    text.className = 'msg-text';
    text.textContent = msg.text;
    bubble.appendChild(text);

    row.append(avatar, bubble);
    container.appendChild(row);
  }
}

function renderReplyPreview() {
  if (!state.replyTo) {
    el['reply-preview'].classList.add('hidden');
    return;
  }
  el['reply-preview-author'].textContent = state.replyTo.author;
  el['reply-preview-text'].textContent = state.replyTo.text;
  el['reply-preview'].classList.remove('hidden');
}

function scrollChatToBottom() {
  const container = el['chat-messages'];
  container.scrollTop = container.scrollHeight;
  el['btn-scroll-bottom'].classList.add('hidden');
}

/* ================= COUNTDOWN / MATCH OVERLAY ================= */

function stopCountdownTimer() {
  if (state.countdownInterval) {
    clearInterval(state.countdownInterval);
    state.countdownInterval = null;
  }
}

function startCountdownOverlay(countdownStart) {
  stopCountdownTimer();
  const amIHost = state.roomMeta?.hostId === state.player.id;

  el['match-overlay'].classList.remove('hidden');
  el['match-overlay-title'].textContent = 'PREPARANDO PARTIDA';
  el['match-overlay-desc'].textContent = 'Todos os jogadores sincronizados. Entrando na arena...';
  el['btn-cancel-match'].classList.toggle('hidden', !amIHost);
  el['btn-return-lobby'].classList.add('hidden');

  const startMs = countdownStart || Date.now();
  let lastShown = null;

  const tick = () => {
    const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
    const remaining = Math.max(0, 5 - elapsedSec);
    el['match-countdown-number'].textContent = String(remaining);

    if (remaining !== lastShown && remaining > 0) {
      lastShown = remaining;
      playTone(480 + (5 - remaining) * 60, 0.09, 'triangle');
    }

    if (remaining <= 0) {
      stopCountdownTimer();
      if (amIHost && state.roomMeta?.status === 'starting') {
        state.adapter.updateRoomStatus(state.roomId, { status: 'in_match' });
        state.adapter.sendMessage(state.roomId, {
          type: 'system',
          text: '🚀 Partida iniciada! Bom jogo a todos!'
        });
      }
      showInMatchOverlay();
    }
  };

  tick();
  state.countdownInterval = setInterval(tick, 250);
}

function showInMatchOverlay() {
  stopCountdownTimer();
  const amIHost = state.roomMeta?.hostId === state.player.id;

  el['match-overlay'].classList.remove('hidden');
  el['match-overlay-title'].textContent = 'PARTIDA ENCONTRADA!';
  el['match-countdown-number'].textContent = 'GG';
  el['match-overlay-desc'].textContent = 'O esquadrão entrou na partida. Quando terminarem, o líder pode retornar à sala de espera.';
  el['btn-cancel-match'].classList.add('hidden');
  el['btn-return-lobby'].classList.toggle('hidden', !amIHost);
  playTone(880, 0.22, 'triangle');
}

/* ================= CHAT & LOBBY ACTIONS ================= */

async function handleSendMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || !state.roomId) return;

  const payload = {
    type: 'chat',
    senderId: state.player.id,
    senderName: state.player.name,
    senderAvatar: state.player.avatar,
    senderColor: state.player.color,
    senderRole: state.player.role,
    text
  };

  if (state.replyTo) {
    payload.replyTo = { ...state.replyTo };
  }

  el['chat-input'].value = '';
  state.replyTo = null;
  renderReplyPreview();
  clearTypingState();

  await state.adapter.sendMessage(state.roomId, payload);
  scrollChatToBottom();
}

function notifyTyping() {
  if (!state.roomId || !state.adapter) return;
  if (!state.isTypingSent) {
    state.isTypingSent = true;
    state.adapter.setTyping(state.roomId, state.player.id, true).catch(() => {});
  }

  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => {
    clearTypingState();
  }, 1800);
}

function clearTypingState() {
  clearTimeout(state.typingTimer);
  if (state.isTypingSent && state.roomId && state.adapter) {
    state.isTypingSent = false;
    state.adapter.setTyping(state.roomId, state.player.id, false).catch(() => {});
  }
}

/* ================= CONFIG MODAL ================= */

function openConfigModal() {
  const current = resolveFirebaseConfig() || {};
  el['cfg-apiKey'].value = current.apiKey || '';
  el['cfg-projectId'].value = current.projectId || '';
  el['cfg-databaseURL'].value = current.databaseURL || '';
  el['cfg-authDomain'].value = current.authDomain || '';
  el['cfg-appId'].value = current.appId || '';
  el['cfg-paste-snippet'].value = '';
  el['config-modal'].classList.remove('hidden');
}

function parseSnippetToFields(raw) {
  const keys = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId'];
  let found = 0;
  for (const key of keys) {
    const regex = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`);
    const match = raw.match(regex);
    if (match && el[`cfg-${key}`]) {
      el[`cfg-${key}`].value = match[1].trim();
      found += 1;
    }
  }
  if (found > 0) {
    showToast(`${found} campo(s) extraído(s) do snippet!`, 'success');
  }
}

async function copyText(text, successMsg) {
  let copied = false;

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    } finally {
      textarea.remove();
    }
  }

  if (copied) {
    showToast(successMsg, 'success');
  } else {
    window.prompt('Não foi possível copiar automaticamente. Copie com Ctrl+C:', text);
  }
}

/* ================= EVENT BINDINGS ================= */

function bindEvents() {
  // Entry tabs
  document.querySelectorAll('.entry-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchEntryTab(btn.dataset.entryTab));
  });

  // Entry form submission via clicked button
  el['entry-form'].addEventListener('submit', (e) => {
    e.preventDefault();
    const submitter = e.submitter;
    const action = submitter?.dataset.action || 'create';
    if (action === 'join') {
      joinExistingRoom();
    } else {
      createAndEnterRoom();
    }
  });

  // Config modal triggers
  el['btn-open-config-entry'].addEventListener('click', openConfigModal);
  el['btn-open-config-lobby'].addEventListener('click', openConfigModal);
  el['btn-banner-config'].addEventListener('click', openConfigModal);
  el['btn-close-config'].addEventListener('click', () => el['config-modal'].classList.add('hidden'));

  el['cfg-paste-snippet'].addEventListener('input', (e) => {
    parseSnippetToFields(e.target.value);
  });

  el['firebase-config-form'].addEventListener('submit', async (e) => {
    e.preventDefault();
    const config = {
      apiKey: el['cfg-apiKey'].value.trim(),
      projectId: el['cfg-projectId'].value.trim(),
      databaseURL: el['cfg-databaseURL'].value.trim(),
      authDomain: el['cfg-authDomain'].value.trim(),
      appId: el['cfg-appId'].value.trim()
    };

    if (!config.apiKey || !config.databaseURL) {
      showToast('Preencha pelo menos apiKey e databaseURL.', 'error');
      return;
    }

    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    el['config-modal'].classList.add('hidden');
    await initAdapter();
  });

  el['btn-clear-config'].addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_CONFIG_KEY);
    el['config-modal'].classList.add('hidden');
    await initAdapter();
    showToast('Modo Demo Local ativado.');
  });

  // Lobby topbar actions
  el['btn-leave-room'].addEventListener('click', () => exitLobbyToEntry(true));

  el['btn-copy-code'].addEventListener('click', () => {
    if (!state.roomId) return;
    copyText(state.roomId, `Código ${state.roomId} copiado!`);
  });

  el['btn-copy-invite'].addEventListener('click', () => {
    if (!state.roomId) return;
    const inviteUrl = new URL(window.location.href);
    inviteUrl.searchParams.set('room', state.roomId);
    copyText(inviteUrl.toString(), 'Link de convite copiado!');
  });

  el['btn-sound-toggle'].addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    el['btn-sound-toggle'].textContent = state.soundEnabled ? '🔊' : '🔇';
    el['btn-sound-toggle'].setAttribute('aria-pressed', String(state.soundEnabled));
  });

  // Mobile pane switcher
  document.querySelectorAll('.mobile-switcher__btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.mobilePane;
      state.activeMobilePane = target;
      document.querySelectorAll('.mobile-switcher__btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.mobilePane === target);
      });
      el['pane-chat'].classList.toggle('is-mobile-active', target === 'chat');
      el['pane-roster'].classList.toggle('is-mobile-active', target === 'roster');
      if (target === 'chat') {
        el['mobile-unread-dot'].classList.add('hidden');
        scrollChatToBottom();
      }
    });
  });

  // Roster actions
  el['lobby-role-select'].addEventListener('change', async (e) => {
    const newRole = e.target.value;
    const roleObj = ROLES.find((r) => r.id === newRole);
    state.player.role = newRole;
    if (roleObj) state.player.color = roleObj.color;
    saveProfile();
    await state.adapter.setPlayerRole(state.roomId, state.player.id, newRole);
  });

  el['btn-toggle-ready'].addEventListener('click', async () => {
    const self = state.players.find((p) => p.id === state.player.id);
    const nextReady = !self?.ready;
    await state.adapter.setPlayerReady(state.roomId, state.player.id, nextReady);
    await state.adapter.sendMessage(state.roomId, {
      type: 'system',
      text: nextReady ? `${state.player.name} está pronto!` : `${state.player.name} cancelou o pronto.`
    });
    playTone(nextReady ? 780 : 380, 0.08, 'sine');
  });

  el['btn-start-match'].addEventListener('click', async () => {
    await state.adapter.updateRoomStatus(state.roomId, {
      status: 'starting',
      countdownStart: Date.now()
    });
    await state.adapter.sendMessage(state.roomId, {
      type: 'system',
      text: '⏱️ Líder iniciou a contagem regressiva para a partida!'
    });
  });

  el['btn-cancel-match'].addEventListener('click', async () => {
    await state.adapter.updateRoomStatus(state.roomId, {
      status: 'waiting',
      countdownStart: null
    });
    await state.adapter.sendMessage(state.roomId, {
      type: 'system',
      text: 'Contagem regressiva cancelada pelo líder.'
    });
  });

  el['btn-return-lobby'].addEventListener('click', async () => {
    await state.adapter.updateRoomStatus(state.roomId, {
      status: 'waiting',
      countdownStart: null
    });
    await state.adapter.sendMessage(state.roomId, {
      type: 'system',
      text: 'Esquadrão retornou à sala de espera para nova rodada.'
    });
  });

  // Demo bot helpers
  el['btn-add-bot'].addEventListener('click', async () => {
    try {
      await state.adapter.addDemoBot?.(state.roomId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  el['btn-bots-ready'].addEventListener('click', async () => {
    await state.adapter.setDemoBotsReady?.(state.roomId);
  });

  // Chat interactions
  el['chat-form'].addEventListener('submit', (e) => {
    e.preventDefault();
    handleSendMessage(el['chat-input'].value);
  });

  el['chat-input'].addEventListener('input', () => {
    if (el['chat-input'].value.trim()) {
      notifyTyping();
    } else {
      clearTypingState();
    }
  });

  document.querySelectorAll('.callout-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      handleSendMessage(chip.dataset.callout);
    });
  });

  el['btn-cancel-reply'].addEventListener('click', () => {
    state.replyTo = null;
    renderReplyPreview();
  });

  el['btn-emoji-toggle'].addEventListener('click', (e) => {
    e.stopPropagation();
    el['emoji-popover'].classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!el['emoji-popover'].contains(e.target) && e.target !== el['btn-emoji-toggle']) {
      el['emoji-popover'].classList.add('hidden');
    }
  });

  el['chat-messages'].addEventListener('scroll', () => {
    const c = el['chat-messages'];
    const nearBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 90;
    if (nearBottom) {
      el['btn-scroll-bottom'].classList.add('hidden');
    }
  });

  el['btn-scroll-bottom'].addEventListener('click', scrollChatToBottom);

  window.addEventListener('beforeunload', () => {
    if (state.roomId && state.adapter?.getMode() === 'demo') {
      state.adapter.leaveRoom(state.roomId, state.player.id, state.player.name);
    }
  });
}

async function bootstrap() {
  cacheElements();
  loadSavedProfile();
  renderPickers();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const inviteRoom = params.get('room');
  if (inviteRoom) {
    switchEntryTab('join');
    el['join-code'].value = normalizeRoomId(inviteRoom);
  }

  await initAdapter();
}

bootstrap();
