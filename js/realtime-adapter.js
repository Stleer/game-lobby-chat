const FIREBASE_SDK_VERSION = '10.14.1';
const DEMO_STORAGE_KEY = 'aether_lobby_demo_rooms_v1';
const DEMO_CHANNEL_NAME = 'aether_lobby_demo_bus_v1';

const BOT_PROFILES = [
  { name: 'Kestrel', avatar: '🦅', role: 'Atacante', color: '#38bdf8' },
  { name: 'Valkyrie', avatar: '🛡️', role: 'Suporte', color: '#34d399' },
  { name: 'Cipher', avatar: '⚡', role: 'Estrategista', color: '#a78bfa' },
  { name: 'Titan_X', avatar: '🔥', role: 'Tanque', color: '#fb7185' }
];

const BOT_LINES = [
  'Bora fechar o esquadrão! Estou pronto.',
  'Alguém quer trocar de função? Posso cobrir suporte.',
  'Conexão está lisinha por aqui 🚀',
  'Só esperando o líder dar start!'
];

/**
 * Normalizes a room ID so codes like "aet-402" and "AET-402" resolve identically.
 */
export function normalizeRoomId(code) {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

/**
 * Generates a short human-friendly lobby code (e.g. AET-482).
 */
export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `AET-${suffix}`;
}

function createId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Firebase Realtime Database adapter using modular v10 ESM CDN.
 */
export class FirebaseRTDBAdapter {
  constructor(config) {
    this.config = config;
    this.app = null;
    this.db = null;
    this.sdk = null;
    this.activeDisconnectRef = null;
  }

  getMode() {
    return 'firebase';
  }

  async init() {
    if (this.db) return;

    const appMod = await import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`);
    const dbMod = await import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-database.js`);

    this.sdk = { ...appMod, ...dbMod };
    const existingApps = appMod.getApps();
    const existing = existingApps.find((a) => a.name === 'aether-lobby');
    this.app = existing || appMod.initializeApp(this.config, 'aether-lobby');
    this.db = dbMod.getDatabase(this.app);
  }

  _ref(path) {
    return this.sdk.ref(this.db, path);
  }

  subscribePublicRooms(callback) {
    const roomsRef = this._ref('rooms');
    return this.sdk.onValue(roomsRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.entries(val)
        .map(([id, room]) => {
          const players = room.players ? Object.values(room.players) : [];
          return {
            id,
            ...(room.meta || {}),
            playerCount: players.length
          };
        })
        .filter((r) => r.name && r.playerCount > 0)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      callback(list);
    });
  }

  async createRoom({ roomId, name, mode, maxPlayers, player }) {
    const id = normalizeRoomId(roomId);
    const now = this.sdk.serverTimestamp();

    const roomData = {
      meta: {
        id,
        name,
        mode,
        maxPlayers: Number(maxPlayers),
        hostId: player.id,
        status: 'waiting',
        countdownStart: null,
        createdAt: now
      },
      players: {
        [player.id]: {
          ...player,
          isHost: true,
          ready: false,
          typing: false,
          joinedAt: now
        }
      }
    };

    await this.sdk.set(this._ref(`rooms/${id}`), roomData);
    await this._registerDisconnect(id, player.id);
    await this.sendMessage(id, {
      type: 'system',
      text: `${player.name} criou a sala "${name}" (${mode}).`
    });
    return id;
  }

  async joinRoom({ roomId, player }) {
    const id = normalizeRoomId(roomId);
    const metaSnap = await this.sdk.get(this._ref(`rooms/${id}/meta`));
    if (!metaSnap.exists()) {
      throw new Error(`Sala "${id}" não encontrada.`);
    }

    const meta = metaSnap.val();
    const playersSnap = await this.sdk.get(this._ref(`rooms/${id}/players`));
    const players = playersSnap.val() || {};
    const count = Object.keys(players).length;

    if (count >= (meta.maxPlayers || 6) && !players[player.id]) {
      throw new Error(`A sala "${meta.name}" está lotada (${count}/${meta.maxPlayers}).`);
    }

    const isHost = meta.hostId === player.id || count === 0;
    if (isHost && meta.hostId !== player.id) {
      await this.sdk.update(this._ref(`rooms/${id}/meta`), { hostId: player.id });
    }

    await this.sdk.set(this._ref(`rooms/${id}/players/${player.id}`), {
      ...player,
      isHost,
      ready: false,
      typing: false,
      joinedAt: this.sdk.serverTimestamp()
    });

    await this._registerDisconnect(id, player.id);
    await this.sendMessage(id, {
      type: 'system',
      text: `${player.name} entrou no esquadrão como ${player.role}.`
    });
    return id;
  }

  async _registerDisconnect(roomId, playerId) {
    if (this.activeDisconnectRef) {
      await this.activeDisconnectRef.cancel().catch(() => {});
    }
    const playerRef = this._ref(`rooms/${roomId}/players/${playerId}`);
    this.activeDisconnectRef = this.sdk.onDisconnect(playerRef);
    await this.activeDisconnectRef.remove();
  }

  async leaveRoom(roomId, playerId, playerName) {
    const id = normalizeRoomId(roomId);
    if (this.activeDisconnectRef) {
      await this.activeDisconnectRef.cancel().catch(() => {});
      this.activeDisconnectRef = null;
    }

    await this.sdk.remove(this._ref(`rooms/${id}/players/${playerId}`));

    const playersSnap = await this.sdk.get(this._ref(`rooms/${id}/players`));
    const remaining = playersSnap.val();

    if (!remaining || Object.keys(remaining).length === 0) {
      await this.sdk.remove(this._ref(`rooms/${id}`));
      return;
    }

    const metaSnap = await this.sdk.get(this._ref(`rooms/${id}/meta`));
    const meta = metaSnap.val();
    if (meta && meta.hostId === playerId) {
      const nextHost = Object.values(remaining).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0];
      if (nextHost) {
        await this.sdk.update(this._ref(`rooms/${id}/meta`), { hostId: nextHost.id });
        await this.sdk.update(this._ref(`rooms/${id}/players/${nextHost.id}`), { isHost: true });
        await this.sendMessage(id, {
          type: 'system',
          text: `${playerName} saiu. ${nextHost.name} agora é o líder da sala.`
        });
        return;
      }
    }

    await this.sendMessage(id, {
      type: 'system',
      text: `${playerName} saiu da sala.`
    });
  }

  subscribeRoom(roomId, handlers) {
    const id = normalizeRoomId(roomId);
    const metaUnsub = this.sdk.onValue(this._ref(`rooms/${id}/meta`), (snap) => {
      if (!snap.exists()) {
        handlers.onNotFound?.();
        return;
      }
      handlers.onMeta?.(snap.val());
    });

    const playersUnsub = this.sdk.onValue(this._ref(`rooms/${id}/players`), (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
      handlers.onPlayers?.(list);
    });

    const msgsQuery = this.sdk.query(
      this._ref(`rooms/${id}/messages`),
      this.sdk.orderByChild('createdAt'),
      this.sdk.limitToLast(120)
    );
    const msgsUnsub = this.sdk.onValue(msgsQuery, (snap) => {
      const val = snap.val() || {};
      const list = Object.entries(val)
        .map(([key, msg]) => ({ id: key, ...msg }))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      handlers.onMessages?.(list);
    });

    return () => {
      metaUnsub();
      playersUnsub();
      msgsUnsub();
    };
  }

  async sendMessage(roomId, message) {
    const id = normalizeRoomId(roomId);
    const msgRef = this.sdk.push(this._ref(`rooms/${id}/messages`));
    await this.sdk.set(msgRef, {
      ...message,
      createdAt: this.sdk.serverTimestamp()
    });
  }

  async setPlayerReady(roomId, playerId, ready) {
    const id = normalizeRoomId(roomId);
    await this.sdk.update(this._ref(`rooms/${id}/players/${playerId}`), { ready: Boolean(ready) });
  }

  async setPlayerRole(roomId, playerId, role) {
    const id = normalizeRoomId(roomId);
    await this.sdk.update(this._ref(`rooms/${id}/players/${playerId}`), { role });
  }

  async setTyping(roomId, playerId, typing) {
    const id = normalizeRoomId(roomId);
    await this.sdk.update(this._ref(`rooms/${id}/players/${playerId}`), { typing: Boolean(typing) });
  }

  async kickPlayer(roomId, targetPlayerId, targetName) {
    const id = normalizeRoomId(roomId);
    await this.sdk.remove(this._ref(`rooms/${id}/players/${targetPlayerId}`));
    await this.sendMessage(id, {
      type: 'system',
      text: `${targetName} foi removido(a) pelo líder da sala.`
    });
  }

  async updateRoomStatus(roomId, patch) {
    const id = normalizeRoomId(roomId);
    await this.sdk.update(this._ref(`rooms/${id}/meta`), patch);
  }
}

/**
 * Local BroadcastChannel + localStorage adapter for instant zero-config testing across browser tabs.
 */
export class LocalDemoAdapter {
  constructor() {
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(DEMO_CHANNEL_NAME) : null;
    this.listeners = new Set();
    this.botCounter = 0;

    if (this.channel) {
      this.channel.onmessage = () => this._emit();
    }
    window.addEventListener('storage', (ev) => {
      if (ev.key === DEMO_STORAGE_KEY) {
        this._emit();
      }
    });
  }

  getMode() {
    return 'demo';
  }

  async init() {
    const rooms = this._readRooms();
    if (Object.keys(rooms).length === 0) {
      const sampleId = 'AET-DEMO';
      const now = Date.now();
      rooms[sampleId] = {
        meta: {
          id: sampleId,
          name: 'Arena Treino (Demo)',
          mode: 'Arena 5v5',
          maxPlayers: 6,
          hostId: 'bot_seed_1',
          status: 'waiting',
          countdownStart: null,
          createdAt: now
        },
        players: {
          bot_seed_1: {
            id: 'bot_seed_1',
            name: 'Valkyrie',
            avatar: '🛡️',
            role: 'Suporte',
            color: '#34d399',
            isHost: true,
            ready: true,
            typing: false,
            isBot: true,
            joinedAt: now
          }
        },
        messages: {
          msg_seed_1: {
            id: 'msg_seed_1',
            type: 'system',
            text: 'Sala de demonstração iniciada. Abra outra aba ou adicione bots para testar em tempo real!',
            createdAt: now
          }
        }
      };
      this._writeRooms(rooms, false);
    }
  }

  _readRooms() {
    try {
      return JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  _writeRooms(rooms, notify = true) {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(rooms));
    if (notify) {
      this.channel?.postMessage({ ts: Date.now() });
      this._emit();
    }
  }

  _emit() {
    for (const fn of this.listeners) {
      fn();
    }
  }

  subscribePublicRooms(callback) {
    const pushRooms = () => {
      const rooms = this._readRooms();
      const list = Object.entries(rooms)
        .map(([id, room]) => ({
          id,
          ...(room.meta || {}),
          playerCount: Object.keys(room.players || {}).length
        }))
        .filter((r) => r.playerCount > 0)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      callback(list);
    };

    this.listeners.add(pushRooms);
    pushRooms();
    return () => this.listeners.delete(pushRooms);
  }

  async createRoom({ roomId, name, mode, maxPlayers, player }) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const now = Date.now();

    rooms[id] = {
      meta: {
        id,
        name,
        mode,
        maxPlayers: Number(maxPlayers),
        hostId: player.id,
        status: 'waiting',
        countdownStart: null,
        createdAt: now
      },
      players: {
        [player.id]: {
          ...player,
          isHost: true,
          ready: false,
          typing: false,
          joinedAt: now
        }
      },
      messages: {
        [createId('msg')]: {
          type: 'system',
          text: `${player.name} criou a sala "${name}" (${mode}).`,
          createdAt: now
        }
      }
    };

    this._writeRooms(rooms);
    return id;
  }

  async joinRoom({ roomId, player }) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) {
      throw new Error(`Sala "${id}" não encontrada no Modo Demo.`);
    }

    const players = room.players || {};
    const count = Object.keys(players).length;
    if (count >= (room.meta.maxPlayers || 6) && !players[player.id]) {
      throw new Error(`A sala "${room.meta.name}" está lotada (${count}/${room.meta.maxPlayers}).`);
    }

    const isHost = room.meta.hostId === player.id || count === 0;
    if (isHost) {
      room.meta.hostId = player.id;
    }

    players[player.id] = {
      ...player,
      isHost,
      ready: false,
      typing: false,
      joinedAt: Date.now()
    };

    room.messages[createId('msg')] = {
      type: 'system',
      text: `${player.name} entrou no esquadrão como ${player.role}.`,
      createdAt: Date.now()
    };

    this._writeRooms(rooms);
    return id;
  }

  async leaveRoom(roomId, playerId, playerName) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) return;

    delete room.players[playerId];
    const remaining = Object.values(room.players);

    if (remaining.length === 0) {
      delete rooms[id];
      this._writeRooms(rooms);
      return;
    }

    if (room.meta.hostId === playerId) {
      const human = remaining.find((p) => !p.isBot) || remaining[0];
      room.meta.hostId = human.id;
      human.isHost = true;
      room.messages[createId('msg')] = {
        type: 'system',
        text: `${playerName} saiu. ${human.name} agora é o líder da sala.`,
        createdAt: Date.now()
      };
    } else {
      room.messages[createId('msg')] = {
        type: 'system',
        text: `${playerName} saiu da sala.`,
        createdAt: Date.now()
      };
    }

    this._writeRooms(rooms);
  }

  subscribeRoom(roomId, handlers) {
    const id = normalizeRoomId(roomId);
    const sync = () => {
      const rooms = this._readRooms();
      const room = rooms[id];
      if (!room) {
        handlers.onNotFound?.();
        return;
      }
      handlers.onMeta?.(room.meta);
      handlers.onPlayers?.(
        Object.values(room.players || {}).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
      );
      handlers.onMessages?.(
        Object.entries(room.messages || {})
          .map(([k, m]) => ({ id: k, ...m }))
          .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      );
    };

    this.listeners.add(sync);
    sync();
    return () => this.listeners.delete(sync);
  }

  async sendMessage(roomId, message) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) return;

    const msgId = createId('msg');
    room.messages[msgId] = {
      ...message,
      createdAt: Date.now()
    };
    this._writeRooms(rooms);
  }

  async setPlayerReady(roomId, playerId, ready) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const player = rooms[id]?.players?.[playerId];
    if (!player) return;
    player.ready = Boolean(ready);
    this._writeRooms(rooms);
  }

  async setPlayerRole(roomId, playerId, role) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const player = rooms[id]?.players?.[playerId];
    if (!player) return;
    player.role = role;
    this._writeRooms(rooms);
  }

  async setTyping(roomId, playerId, typing) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const player = rooms[id]?.players?.[playerId];
    if (!player) return;
    player.typing = Boolean(typing);
    this._writeRooms(rooms);
  }

  async kickPlayer(roomId, targetPlayerId, targetName) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room || !room.players[targetPlayerId]) return;

    delete room.players[targetPlayerId];
    room.messages[createId('msg')] = {
      type: 'system',
      text: `${targetName} foi removido(a) pelo líder da sala.`,
      createdAt: Date.now()
    };
    this._writeRooms(rooms);
  }

  async updateRoomStatus(roomId, patch) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) return;
    room.meta = { ...room.meta, ...patch };
    this._writeRooms(rooms);
  }

  async addDemoBot(roomId) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) return;

    const count = Object.keys(room.players).length;
    if (count >= room.meta.maxPlayers) {
      throw new Error('Sala já atingiu o limite máximo de jogadores.');
    }

    const template = BOT_PROFILES[this.botCounter % BOT_PROFILES.length];
    this.botCounter += 1;
    const botId = createId('bot');
    const suffix = count > 1 ? `_${this.botCounter}` : '';

    room.players[botId] = {
      id: botId,
      name: `${template.name}${suffix}`,
      avatar: template.avatar,
      role: template.role,
      color: template.color,
      isHost: false,
      ready: false,
      typing: false,
      isBot: true,
      joinedAt: Date.now()
    };

    room.messages[createId('msg')] = {
      type: 'system',
      text: `${room.players[botId].name} (Bot) entrou no esquadrão.`,
      createdAt: Date.now()
    };

    const line = BOT_LINES[Math.floor(Math.random() * BOT_LINES.length)];
    room.messages[createId('msg')] = {
      type: 'chat',
      senderId: botId,
      senderName: room.players[botId].name,
      senderAvatar: template.avatar,
      senderColor: template.color,
      senderRole: template.role,
      text: line,
      createdAt: Date.now() + 10
    };

    this._writeRooms(rooms);
  }

  async setDemoBotsReady(roomId) {
    const id = normalizeRoomId(roomId);
    const rooms = this._readRooms();
    const room = rooms[id];
    if (!room) return;

    let changed = 0;
    for (const player of Object.values(room.players)) {
      if (player.isBot && !player.ready) {
        player.ready = true;
        changed += 1;
      }
    }

    if (changed > 0) {
      room.messages[createId('msg')] = {
        type: 'system',
        text: `${changed} bot(s) marcaram "Estou Pronto".`,
        createdAt: Date.now()
      };
      this._writeRooms(rooms);
    }
  }
}
