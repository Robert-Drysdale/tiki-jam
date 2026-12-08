// Thin PeerJS wrapper: a room is one host peer with id "tikijam-<CODE>"; clients connect straight to it.
// PeerJS's free public broker only introduces the browsers to each other; game data goes peer to peer.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O
const PREFIX = 'tikijam-';
const TIMEOUT_MS = 10000;

let PeerCtor = null;
async function loadPeer() {
  if (PeerCtor) return PeerCtor;
  const m = await import('peerjs'); // loaded on demand so practice mode works even if the CDN is blocked
  PeerCtor = m.Peer || (m.default && m.default.Peer) || m.default;
  return PeerCtor;
}

export const genCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

function openPeer(Peer, id) {
  return new Promise((resolve, reject) => {
    const p = id ? new Peer(id) : new Peer();
    const to = setTimeout(() => { p.destroy(); reject(Object.assign(new Error('timeout'), { type: 'timeout' })); }, TIMEOUT_MS);
    p.on('open', () => { clearTimeout(to); resolve(p); });
    p.on('error', (e) => { clearTimeout(to); p.destroy(); reject(e); });
  });
}

export function friendlyError(e) {
  const t = e && e.type;
  if (t === 'peer-unavailable') return 'No lobby with that code. Check it and try again.';
  if (t === 'connect-timeout') return 'Found the lobby but could not connect to the host. Your network may be blocking direct connections: try the same Wi-Fi as the host, or turn mobile data off/on.';
  if (t === 'timeout') return 'Could not reach the matchmaking service. Check your connection and try again.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Could not reach the matchmaking service. Try again in a moment.';
  return 'Could not connect: ' + ((e && (e.message || e.type)) || 'unknown error');
}

// Host side. handlers: { onJoin(id), onMessage(id, msg), onLeave(id), onError(e) }
export async function hostRoom(h) {
  const Peer = await loadPeer();
  let peer = null, code = '';
  for (let i = 0; i < 6 && !peer; i++) {
    code = genCode();
    try { peer = await openPeer(Peer, PREFIX + code); } catch (e) { if (e.type !== 'unavailable-id') throw e; }
  }
  if (!peer) throw new Error('Could not reserve a lobby code, try again');
  const conns = new Map();
  peer.on('connection', (conn) => {
    conn.on('open', () => { conns.set(conn.peer, conn); h.onJoin(conn.peer); });
    conn.on('data', (m) => h.onMessage(conn.peer, m));
    conn.on('close', () => { if (conns.get(conn.peer) === conn) { conns.delete(conn.peer); h.onLeave(conn.peer); } });
    conn.on('error', () => {});
  });
  peer.on('error', (e) => h.onError && h.onError(e));
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  return {
    code,
    send(id, m) { const c = conns.get(id); if (c && c.open) c.send(m); },
    broadcast(m) { for (const c of conns.values()) if (c.open) c.send(m); },
    kick(id) { const c = conns.get(id); if (c) { conns.delete(id); c.close(); } },
    close() { try { peer.destroy(); } catch (e) { /* ignore */ } },
  };
}

// Client side. handlers: { onMessage(msg), onClose() }
export async function joinRoom(code, h) {
  const Peer = await loadPeer();
  const peer = await openPeer(Peer, null);
  const conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true, serialization: 'json' });
  await new Promise((resolve, reject) => {
    // The broker knew the lobby (otherwise it would have said peer-unavailable) but the two browsers couldn't link up.
    const to = setTimeout(() => reject(Object.assign(new Error('connect-timeout'), { type: 'connect-timeout' })), TIMEOUT_MS);
    const fail = (e) => { clearTimeout(to); reject(e); };
    conn.on('open', () => { clearTimeout(to); resolve(); });
    conn.on('error', fail);
    peer.on('error', fail);
  }).catch((e) => { try { peer.destroy(); } catch (x) { /* ignore */ } throw e; });
  conn.on('data', (m) => h.onMessage(m));
  conn.on('close', () => h.onClose());
  peer.on('error', () => {});
  return {
    id: peer.id,
    send(m) { if (conn.open) conn.send(m); },
    close() { try { conn.close(); peer.destroy(); } catch (e) { /* ignore */ } },
  };
}
