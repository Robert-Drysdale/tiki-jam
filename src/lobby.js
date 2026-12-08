// Menus and the online lobby: title screen, practice setup, lobby (code + team shuffle + match settings), results.
// The host browser owns the lobby; everyone else mirrors what it broadcasts (see net.js / netsync.js).
import { hostRoom, joinRoom, friendlyError } from './net.js';
import { TEAM_NAMES } from './arena.js';

const GAME_VERSION = '2026-12-08.1'; // bump on every deploy: a host and a client on different versions are refused
const MAX_PLAYERS = 4;
const DEFAULT_SETTINGS = { teamSize: 2, roundsToWin: 3, gameLength: 'normal', botsFill: true };
const TEAM_VAR = ['var(--blue)', 'var(--orange)'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const loadName = () => { try { return localStorage.getItem('tikijam.name') || ''; } catch (e) { return ''; } };
const saveName = (n) => { try { localStorage.setItem('tikijam.name', n); } catch (e) { /* ignore */ } };

export function initLobby(game, hud) {
  const root = $('menu');
  const S = {
    screen: 'title',            // title | practice | lobby | game | pause | results
    name: loadName(), joinCode: '', msg: '', msgOk: false, busy: false,
    role: null,                 // 'host' | 'client' | null (practice / no lobby)
    net: null, code: '', myId: null, roster: [],
    settings: { ...DEFAULT_SETTINGS },
    practice: { teamSize: 1, roundsToWin: 3, gameLength: 'normal' },
    inMatch: false, result: null, practiceMatch: false, backTimer: 0,
    seen: {}, hostSeen: 0,      // heartbeat bookkeeping: a closed browser tab can take a long time to raise a "close" event
  };
  const joinParam = new URLSearchParams(location.search).get('join');
  if (joinParam) { S.joinCode = joinParam.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); S.msg = `Press Join to enter lobby ${S.joinCode}.`; S.msgOk = true; }

  const playerName = () => (S.name.trim() || 'Player').slice(0, 12);
  const me = () => S.roster.find((r) => r.id === S.myId);
  const teamsOf = () => [0, 1].map((t) => S.roster.filter((r) => r.team === t));

  // ---------- views ----------
  const seg = (label, key, opts, cur, editable, store) => `<div class="m-label">${label}</div><div class="m-seg">`
    + opts.map(([v, t]) => `<button data-act="set" data-store="${store}" data-key="${key}" data-val="${v}" class="${String(cur) === String(v) ? 'on' : ''}" ${editable ? '' : 'disabled'}>${t}</button>`).join('') + '</div>';

  const settingsBox = (st, editable, store, withBots) => `<div class="box m-box"><div class="m-set">`
    + seg('Rounds to win', 'roundsToWin', [[1, '1'], [3, '3'], [5, '5']], st.roundsToWin, editable, store)
    + seg('Game length', 'gameLength', [['short', 'Short'], ['normal', 'Normal'], ['long', 'Long']], st.gameLength, editable, store)
    + seg('Team size', 'teamSize', [[1, '1v1'], [2, '2v2']], st.teamSize, editable, store)
    + (withBots ? seg('Fill with bots', 'botsFill', [[true, 'On'], [false, 'Off']], st.botsFill, editable, store) : '')
    + '</div></div>';

  const titleView = () => `<div class="m-wrap">
    <div class="m-title"><span class="a">Tiki</span> <span class="b">Jam</span></div>
    <div class="m-sub">Hoop brawl</div>
    <div class="box m-box">
      <div class="m-label">Your name</div>
      <input id="name" class="m-field" maxlength="12" autocomplete="off" spellcheck="false" placeholder="Player" value="${esc(S.name)}">
      <button class="m-btn primary" data-act="create" ${S.busy ? 'disabled' : ''}>Create lobby</button>
      <div class="m-label">Join a friend's lobby</div>
      <div class="m-row"><input id="code" class="m-field code" maxlength="4" autocomplete="off" spellcheck="false" placeholder="CODE" value="${esc(S.joinCode)}">
        <button class="m-btn" data-act="join" ${S.busy ? 'disabled' : ''}>Join</button></div>
      <button class="m-btn ghost" data-act="practice" ${S.busy ? 'disabled' : ''}>Practice vs bots</button>
      <div class="m-msg ${S.msgOk ? 'ok' : ''}">${esc(S.msg)}</div>
    </div></div>`;

  const practiceView = () => `<div class="m-wrap">
    <div class="m-title" style="font-size:clamp(30px,6vw,52px)">Practice</div>
    <div class="m-sub">You vs bots. Keyboard + mouse joins automatically, press any gamepad button to add a pad player.</div>
    ${settingsBox(S.practice, true, 'practice', false)}
    <div class="m-actions"><button class="m-btn ghost" data-act="title">Back</button><button class="m-btn primary" data-act="startPractice">Start</button></div>
  </div>`;

  const lobbyStartBlock = () => {
    const cap = S.settings.teamSize, teams = teamsOf();
    if (teams.some((t) => t.length > cap)) return `Too many players on one team for ${cap}v${cap}: move someone.`;
    if (!S.settings.botsFill && (!teams[0].length || !teams[1].length)) return 'Each team needs a player, or turn bots on.';
    const waiting = S.roster.filter((r) => !r.host && !r.ready);
    if (waiting.length) return 'Waiting for ' + waiting.map((r) => r.name).join(', ') + ' to ready up.';
    return '';
  };

  const lobbyView = () => {
    const host = S.role === 'host', cap = S.settings.teamSize, teams = teamsOf();
    const chip = (r) => `<div class="m-chip ${r.id === S.myId ? 'you' : ''} ${host ? 'movable' : ''}" ${host ? `data-act="move" data-id="${esc(r.id)}" title="Click to move to the other team"` : ''}>`
      + `<span class="nm">${esc(r.name)}</span>${r.id === S.myId ? '<span class="tag">YOU</span>' : ''}`
      + (r.host ? '<span class="tag host">HOST</span>' : `<span class="tag ${r.ready ? 'rdy' : 'wait'}">${r.ready ? 'READY' : 'WAITING'}</span>`) + '</div>';
    const filler = (n) => Array.from({ length: Math.max(0, n) }, () => S.settings.botsFill ? '<div class="m-chip bot"><span class="nm">BOT</span></div>' : '<div class="m-chip empty"><span class="nm">Empty</span></div>').join('');
    const team = (t) => `<div class="box m-team t${t}"><div class="head"><span class="who">${TEAM_NAMES[t]}</span><span class="dev">${teams[t].length}/${cap}</span></div>`
      + teams[t].map(chip).join('') + filler(cap - teams[t].length) + '</div>';
    const block = host ? lobbyStartBlock() : '';
    const mine = me();
    return `<div class="m-wrap wide">
      <div class="m-head"><div><div class="m-label">Lobby code</div><div class="m-code">${esc(S.code)}</div></div>
        <button class="m-btn" data-act="copy">Copy invite link</button></div>
      <div class="m-teams">${team(0)}${team(1)}</div>
      ${settingsBox(S.settings, host, 'settings', true)}
      <div class="m-actions">
        ${host ? `<button class="m-btn" data-act="shuffle">Shuffle teams</button><button class="m-btn primary" data-act="start" ${block ? 'disabled' : ''}>Start match</button>`
          : `<button class="m-btn primary" data-act="ready">${mine && mine.ready ? 'Not ready' : 'Ready'}</button>`}
        <button class="m-btn ghost" data-act="leave">Leave</button>
      </div>
      <div class="m-hint">${host ? (block || 'Everyone is ready. Click a name to move them to the other team.') : 'Only the host can change teams and settings. Ready up when you are set.'}</div>
    </div>`;
  };

  const resultsView = () => {
    const r = S.result || { winner: 0, wins: [0, 0] };
    const host = S.role === 'host';
    let buttons;
    if (S.practiceMatch) buttons = '<button class="m-btn ghost" data-act="title">Back to title</button><button class="m-btn primary" data-act="again">Play again</button>';
    else if (host) buttons = '<button class="m-btn ghost" data-act="leave">Leave</button><button class="m-btn primary" data-act="backToLobby">Back to lobby</button>';
    else buttons = '<button class="m-btn ghost" data-act="leave">Leave</button>';
    return `<div class="m-wrap"><div class="box m-box m-result t${r.winner}">
      <div class="big" style="color:${TEAM_VAR[r.winner]}">${TEAM_NAMES[r.winner]} WINS THE MATCH</div>
      <div class="score">${r.wins[0]} - ${r.wins[1]}</div>
      <div class="m-actions">${buttons}</div>
      ${!S.practiceMatch && !host ? '<div class="m-hint">Waiting for the host to go back to the lobby…</div>' : ''}
    </div></div>`;
  };

  const pauseView = () => `<div class="m-wrap" style="width:280px"><div class="box m-box">
    <div class="m-label">Menu</div>
    <button class="m-btn primary" data-act="resume">Resume</button>
    <button class="m-btn" data-act="leave">${S.role ? 'Leave match' : 'Quit to title'}</button>
    ${S.role ? '<div class="m-hint">The match keeps running for everyone else.</div>' : ''}
  </div></div>`;

  const VIEWS = { title: titleView, practice: practiceView, lobby: lobbyView, results: resultsView, pause: pauseView };

  function render() {
    if (S.screen === 'game') { root.className = ''; root.innerHTML = ''; document.body.classList.remove('in-menu'); return; }
    const lite = S.screen === 'results' || S.screen === 'pause';
    root.className = 'show ' + (lite ? 'lite' : 'dim');
    document.body.classList.toggle('in-menu', !lite);
    root.innerHTML = VIEWS[S.screen]();
  }
  function go(screen) { S.screen = screen; render(); }
  function say(msg, ok = false) { S.msg = msg; S.msgOk = ok; render(); }

  // ---------- host ----------
  const lobbyMsg = () => ({ t: 'lobby', code: S.code, roster: S.roster, settings: S.settings });
  const pushLobby = () => { if (S.net && S.role === 'host') S.net.broadcast(lobbyMsg()); if (S.screen === 'lobby') render(); };

  async function createLobby() {
    S.name = playerName(); saveName(S.name);
    S.busy = true; say('Creating lobby…', true);
    try {
      S.net = await hostRoom({ onJoin() {}, onMessage: hostMessage, onLeave: hostSawLeave, onError: (e) => console.warn('peer error', e) });
    } catch (e) { S.busy = false; say(friendlyError(e)); return; }
    S.busy = false; S.role = 'host'; S.code = S.net.code; S.myId = 'local'; S.inMatch = false;
    S.settings = { ...DEFAULT_SETTINGS };
    S.roster = [{ id: 'local', name: S.name, team: 0, ready: true, host: true }];
    go('lobby');
  }

  function reject(id, reason) { S.net.send(id, { t: 'reject', reason }); setTimeout(() => S.net && S.net.kick(id), 300); }

  function hostMessage(id, m) {
    if (!m || typeof m !== 'object') return;
    S.seen[id] = performance.now();
    const inRoster = S.roster.find((r) => r.id === id);
    if (m.t === 'hello') {
      if (inRoster) return;
      if (S.inMatch) return reject(id, 'A match is already in progress. Try again when it ends.');
      if (m.ver !== GAME_VERSION) return reject(id, 'Different game version: refresh the page and try again.');
      if (S.roster.length >= MAX_PLAYERS) return reject(id, 'This lobby is full (4 players).');
      const counts = teamsOf().map((t) => t.length);
      S.roster.push({ id, name: String(m.name || 'Player').slice(0, 12), team: counts[0] <= counts[1] ? 0 : 1, ready: false, host: false });
      S.seen[id] = performance.now();
      S.net.send(id, { t: 'welcome', you: id });
      pushLobby();
      return;
    }
    if (!inRoster) return;
    if (m.t === 'ready') { inRoster.ready = !!m.on; pushLobby(); }
    else if (m.t === 'input') { if (S.inMatch) game.setRemoteInput('net:' + id, m); }
    else if (m.t === 'leave') removePlayer(id);
  }
  const hostSawLeave = (id) => removePlayer(id);

  function removePlayer(id) {
    const i = S.roster.findIndex((r) => r.id === id);
    if (i < 0) return;
    const [gone] = S.roster.splice(i, 1);
    if (S.inMatch) { const n = game.dropHuman('net:' + id); hud.toast(`${n || gone.name} left, a bot took over`); }
    pushLobby();
  }

  function normalizeTeams() {
    const cap = S.settings.teamSize;
    for (const t of [0, 1]) {
      const mine = S.roster.filter((r) => r.team === t);
      for (const r of mine.slice(cap)) { if (S.roster.filter((x) => x.team === 1 - t).length < cap) r.team = 1 - t; }
    }
  }

  function startMatch() {
    if (S.role !== 'host' || lobbyStartBlock()) return;
    S.inMatch = true; S.result = null; S.practiceMatch = false;
    S.roster.forEach((r) => { if (!r.host) r.ready = false; });
    const roster = S.roster.map((r) => ({ key: r.id === 'local' ? 'local' : 'net:' + r.id, name: r.name, team: r.team }));
    game.onMatchEnd = (w, wins) => matchEnded(w, wins);
    game.startOnline('host', roster, 'local', S.settings);
    game.broadcast = (m) => S.net && S.net.broadcast(m);
    S.net.broadcast({ t: 'start', roster, settings: S.settings });
    go('game');
  }

  function matchEnded(winner, wins) {
    S.result = { winner, wins };
    if (S.role === 'host') {
      S.net.broadcast({ t: 'matchEnd', winner, wins });
      clearTimeout(S.backTimer);
      S.backTimer = setTimeout(() => { if (S.screen === 'results' && S.role === 'host') backToLobby(); }, 20000);
    }
    go('results');
  }

  function backToLobby() {
    clearTimeout(S.backTimer);
    game.startAttract();
    S.inMatch = false;
    S.roster.forEach((r) => { if (!r.host) r.ready = false; });
    S.net.broadcast({ t: 'toLobby' });
    go('lobby');
    pushLobby();
  }

  // ---------- client ----------
  async function joinLobby() {
    S.name = playerName(); saveName(S.name);
    const code = S.joinCode.toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 4) return say('Enter the 4-letter lobby code.');
    S.busy = true; say('Joining…', true);
    try {
      S.net = await joinRoom(code, { onMessage: clientMessage, onClose: () => { if (S.net && S.role === 'client') leave('Lost connection to the host.'); } });
    } catch (e) { S.busy = false; S.net = null; say(friendlyError(e)); return; }
    S.busy = false; S.role = 'client'; S.code = code; S.myId = S.net.id; S.inMatch = false;
    S.hostSeen = performance.now();
    S.net.send({ t: 'hello', name: S.name, ver: GAME_VERSION });
    say('Connected, waiting for the host…', true);
  }

  function clientMessage(m) {
    if (!m || typeof m !== 'object') return;
    S.hostSeen = performance.now();
    switch (m.t) {
      case 'welcome': S.myId = m.you; break;
      case 'lobby':
        S.roster = m.roster; S.settings = m.settings; S.code = m.code;
        if (S.screen === 'title') go('lobby'); else if (S.screen === 'lobby') render();
        break;
      case 'start':
        S.inMatch = true; S.result = null; S.practiceMatch = false;
        game.onMatchEnd = null;
        game.startOnline('client', m.roster, 'net:' + S.myId, m.settings);
        game.sendInput = (msg) => S.net && S.net.send(msg);
        go('game');
        break;
      case 'snap': if (S.inMatch) game.snaps.push(m.s, m.s.e); break;
      case 'matchEnd': S.result = { winner: m.winner, wins: m.wins }; go('results'); break;
      case 'toLobby': game.startAttract(); S.inMatch = false; go('lobby'); break;
      case 'reject': leave(m.reason); break;
      case 'hostLeft': leave('The host left the game.'); break;
      default: break;
    }
  }

  // ---------- shared ----------
  function leave(msg) {
    const net = S.net, role = S.role;
    S.net = null; S.role = null; S.roster = []; S.inMatch = false; S.busy = false; S.practiceMatch = false;
    clearTimeout(S.backTimer);
    game.paused = false; game.sendInput = null; game.broadcast = null; game.onMatchEnd = null;
    if (net) {
      try { if (role === 'host') net.broadcast({ t: 'hostLeft' }); else net.send({ t: 'leave' }); } catch (e) { /* ignore */ }
      setTimeout(() => net.close(), 300);
    }
    game.startAttract();
    S.msg = msg || ''; S.msgOk = false;
    go('title');
  }

  function startPractice() {
    S.practiceMatch = true; S.result = null; S.inMatch = false;
    game.onMatchEnd = (w, wins) => { S.result = { winner: w, wins }; go('results'); };
    game.startPractice(S.practice);
    go('game');
  }

  function act(a, d) {
    switch (a) {
      case 'create': createLobby(); break;
      case 'join': joinLobby(); break;
      case 'practice': S.msg = ''; go('practice'); break;
      case 'title': leave(''); break;
      case 'startPractice': startPractice(); break;
      case 'again': startPractice(); break;
      case 'leave': leave(''); break;
      case 'resume': game.paused = false; go('game'); break;
      case 'shuffle': {
        if (S.role !== 'host') break;
        const order = shuffled(S.roster), off = Math.floor(Math.random() * 2);
        order.forEach((r, i) => { r.team = (i + off) % 2; });
        S.roster = order; normalizeTeams(); pushLobby();
        break;
      }
      case 'move': {
        if (S.role !== 'host') break;
        const r = S.roster.find((x) => x.id === d.id);
        if (!r) break;
        const other = 1 - r.team, there = S.roster.filter((x) => x.team === other);
        if (there.length >= S.settings.teamSize && there.length) there[there.length - 1].team = r.team; // full: swap places
        r.team = other; pushLobby();
        break;
      }
      case 'set': {
        const store = d.store === 'practice' ? S.practice : S.settings;
        if (d.store !== 'practice' && S.role !== 'host') break;
        const raw = d.val, val = raw === 'true' ? true : raw === 'false' ? false : (isNaN(Number(raw)) ? raw : Number(raw));
        store[d.key] = val;
        if (d.store === 'practice') render(); else { if (d.key === 'teamSize') normalizeTeams(); pushLobby(); }
        break;
      }
      case 'start': startMatch(); break;
      case 'ready': { const r = me(); if (r && S.net) S.net.send({ t: 'ready', on: !r.ready }); break; }
      case 'backToLobby': if (S.role === 'host') backToLobby(); break;
      case 'copy': {
        const url = `${location.origin}${location.pathname}?join=${S.code}`;
        const btn = root.querySelector('[data-act="copy"]');
        const done = () => { if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copy invite link'; }, 1500); } };
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => window.prompt('Copy this link:', url)); else window.prompt('Copy this link:', url);
        break;
      }
      default: break;
    }
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled) act(b.dataset.act, b.dataset);
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'name') S.name = e.target.value;
    if (e.target.id === 'code') { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); S.joinCode = e.target.value; }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'code') joinLobby();
  });

  // Heartbeat every 2 s in both directions; 8 s of silence = gone. Keeps lobbies clean when someone just closes the tab.
  setInterval(() => {
    if (!S.net) return;
    const now = performance.now();
    if (S.role === 'host') {
      S.net.broadcast({ t: 'ping' });
      for (const r of [...S.roster]) {
        if (r.host) continue;
        if (now - (S.seen[r.id] || now) > 8000) { removePlayer(r.id); S.net.kick(r.id); }
      }
    } else if (S.role === 'client') {
      S.net.send({ t: 'ping' });
      if (S.hostSeen && now - S.hostSeen > 8000) leave('Lost connection to the host.');
    }
  }, 2000);

  game.startAttract();
  render();

  return {
    state: S,
    // Esc during a match: open / close the small menu. Online the match keeps running; practice pauses.
    onEscape() {
      if (S.screen === 'game') { if (!S.role) game.paused = true; go('pause'); }
      else if (S.screen === 'pause') { game.paused = false; go('game'); }
    },
  };
}
