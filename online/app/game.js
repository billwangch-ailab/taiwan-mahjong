"use strict";

(() => {
  const seatNames = ["東", "南", "西", "北"];
  const flowerNames = ["春", "夏", "秋", "冬", "梅", "蘭", "菊", "竹"];
  const labels = {chi: "吃", pong: "碰", kong: "明槓", closed: "暗槓", add: "加槓", hu: "胡", pass: "過"};
  const allTiles = [...["m", "p", "s"].flatMap(s => Array.from({length: 9}, (_, i) => (i + 1) + s)), ..."ESWNRGB"];
  const tileIdx = new Map(allTiles.map((t, i) => [t, i]));
  const page = new URL(location.href);
  const requestedRoom = (page.searchParams.get("room") || "").toUpperCase();
  const storageKey = "mahjong-room-seat-v1";
  const api = document.documentElement.dataset.api || "";
  const hosted = document.documentElement.dataset.transport === "poll";
  const lobby = $("game-lobby");
  const room = $("room");
  const board = $("game-board");
  const notice = $("game-error");
  const form = $("room-form");
  const nickname = $("player-name");
  const codeInput = $("join-code");
  let session;
  let state;
  let stream;
  let busy = false;
  let pollGeneration = 0;
  let revision = -1;
  let tingActive = false;
  let pickingTing = false;
  let tingRound = -1;
  let autoPlay = false;
  let autoTimer = null;
  let autoStep = -1;
  let lastAudioState = null;
  let settlementClosedRound = -1;
  let shownDiceRound = -1;
  let diceTimer = null;
  let activeDice = null;
  let alertedHuStep = -1;

  // Audio, difficulty & speed preferences (pure client-side Web Audio + Web Speech)
  const audioKey = "mahjong-audio-v1";
  const diffKey = "mahjong-difficulty-v1";
  const speedKey = "mahjong-speed-v1";
  const audioPrefs = {sfx: true, voice: true, bgm: false};
  try {
    const savedAudio = JSON.parse(localStorage.getItem(audioKey));
    if (savedAudio && typeof savedAudio === "object") Object.assign(audioPrefs, savedAudio);
  } catch {}
  let difficulty = "normal";
  try {
    const savedDiff = localStorage.getItem(diffKey);
    if (savedDiff === "easy" || savedDiff === "normal" || savedDiff === "hard") difficulty = savedDiff;
  } catch {}
  let botSpeed = "normal";
  try {
    const savedSpeed = localStorage.getItem(speedKey);
    if (savedSpeed === "slow" || savedSpeed === "normal" || savedSpeed === "fast") botSpeed = savedSpeed;
  } catch {}

  let audioCtx = null;
  let bgmTimer = null;
  let bgmStep = 0;

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function saveAudioPrefs() {
    try { localStorage.setItem(audioKey, JSON.stringify(audioPrefs)); } catch {}
  }

  function playTileClack(pitch = 1, gainScale = 1) {
    if (!audioPrefs.sfx) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Crisp bone/ivory transient click
    const len = Math.floor(ctx.sampleRate * 0.045);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1900 * pitch, t);
    bp.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.32 * gainScale, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    noise.connect(bp).connect(ng).connect(ctx.destination);
    noise.start(t);
    // Warm resonant tile body + soft felt thud
    for (const [freq, amp, dur] of [[1580 * pitch, 0.11, 0.042], [2860 * pitch, 0.06, 0.032], [175, 0.14, 0.055]]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = freq < 300 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(amp * gainScale, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.005);
    }
  }

  function playTone(freq, delay, dur, vol = 0.08, type = "triangle") {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2400, t);
    g.gain.setValueAtTime(0.0008, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(lp).connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function playSfx(kind) {
    if (!audioPrefs.sfx) return;
    if (kind === "discard") {
      playTileClack(0.95 + Math.random() * 0.12, 1.0);
    } else if (kind === "draw") {
      playTileClack(1.22, 0.45);
    } else if (kind === "shuffle") {
      for (let i = 0; i < 6; i++) setTimeout(() => playTileClack(0.9 + (i % 3) * 0.12, 0.55), i * 52);
    } else if (kind === "call") {
      playTileClack(1.08, 0.9);
      playTone(659.25, 0.02, 0.2, 0.08);
      playTone(880, 0.09, 0.28, 0.09);
    } else if (kind === "ting") {
      playTone(783.99, 0, 0.22, 0.09);
      playTone(1046.5, 0.11, 0.36, 0.11);
    } else if (kind === "dice") {
      [0, 75, 145, 225, 310, 410].forEach((ms, i) =>
        setTimeout(() => playTileClack(1.18 + (i % 3) * 0.14, 0.72 - i * 0.08), ms));
    } else if (kind === "huReady") {
      playTone(880, 0, 0.16, 0.11);
      playTone(1174.66, 0.1, 0.22, 0.12);
      playTone(1318.5, 0.2, 0.34, 0.12);
    } else if (kind === "hu") {
      [523.25, 659.25, 783.99, 880, 1046.5].forEach((f, i) => playTone(f, i * 0.075, 0.42, 0.1));
      playTone(1318.5, 0.38, 0.65, 0.09, "sine");
    }
  }

  function speak(text) {
    if (!audioPrefs.voice || !("speechSynthesis" in window)) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "zh-TW";
      utter.rate = 1.18;
      utter.pitch = 1.05;
      const voices = synth.getVoices();
      const tw = voices.find(v => /zh[-_]TW/i.test(v.lang)) || voices.find(v => /zh/i.test(v.lang));
      if (tw) utter.voice = tw;
      synth.speak(utter);
    } catch {}
  }

  // Gentle Taiwanese pentatonic plucked-string BGM loop
  const bgmMelody = [
    [523.25, 261.63], [659.25, 0], [783.99, 392.0], [659.25, 0],
    [880.0, 329.63], [783.99, 0], [659.25, 392.0], [587.33, 0],
    [523.25, 220.0], [587.33, 0], [659.25, 329.63], [783.99, 0],
    [880.0, 293.66], [1046.5, 0], [783.99, 392.0], [0, 0]
  ];

  function stopBgm() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function startBgm() {
    stopBgm();
    if (!audioPrefs.bgm || document.hidden) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    bgmTimer = setInterval(() => {
      if (!audioPrefs.bgm || document.hidden) return;
      const [lead, bass] = bgmMelody[bgmStep % bgmMelody.length];
      bgmStep++;
      if (lead) playTone(lead, 0, 0.52, 0.036, "triangle");
      if (bass) playTone(bass, 0, 0.68, 0.024, "sine");
    }, 430);
  }

  function syncAudioButtons() {
    const sfxBtn = $("toggle-sfx");
    const voiceBtn = $("toggle-voice");
    const bgmBtn = $("toggle-bgm");
    if (sfxBtn) {
      sfxBtn.setAttribute("aria-pressed", String(audioPrefs.sfx));
      sfxBtn.textContent = audioPrefs.sfx ? "音效 開" : "音效 關";
    }
    if (voiceBtn) {
      voiceBtn.setAttribute("aria-pressed", String(audioPrefs.voice));
      voiceBtn.textContent = audioPrefs.voice ? "語音 開" : "語音 關";
    }
    if (bgmBtn) {
      bgmBtn.setAttribute("aria-pressed", String(audioPrefs.bgm));
      bgmBtn.textContent = audioPrefs.bgm ? "配樂 開" : "配樂 關";
    }
  }

  function announceTransition(prev, next) {
    if (!next || next.phase === "lobby") return;
    if (!prev || prev.round !== next.round) {
      playSfx("shuffle");
      return;
    }
    if (prev.step === next.step) return;
    if (next.phase === "finished" && prev.phase !== "finished") {
      if (next.result?.kind && next.result.kind !== "draw") {
        playSfx("hu");
        const call = next.result.kind === "self" ? "自摸" : next.result.kind === "rob" ? "搶槓胡" : "胡了";
        speak(call);
      }
      return;
    }
    if (next.players && prev.players) {
      for (let i = 0; i < next.players.length; i++) {
        const nm = next.players[i].melds;
        const pm = prev.players[i].melds;
        if (nm.length > pm.length) {
          const added = nm[nm.length - 1];
          playSfx("call");
          speak(added.kind === "chi" ? "吃" : added.kind === "pong" ? "碰" : "槓");
          return;
        }
        if (nm.some((m, idx) => pm[idx] && m.kind !== pm[idx].kind)) {
          playSfx("call");
          speak("槓");
          return;
        }
        if (next.players[i].flowers.length > prev.players[i].flowers.length) {
          playSfx("call");
          speak("補花");
          return;
        }
      }
      for (let i = 0; i < next.players.length; i++) {
        const nr = next.players[i].river;
        const pr = prev.players[i].river;
        if (nr.length > pr.length) {
          const thrown = nr[nr.length - 1];
          playSfx("discard");
          speak(tileName(thrown));
          return;
        }
      }
    }
    if (next.phase === "discard" && next.turn === next.you && next.drawn) {
      playSfx("draw");
    }
  }

  function canHuHand(hand, openMelds) {
    const groups = 5 - openMelds;
    if (hand.length !== groups * 3 + 2) return false;
    const amounts = Array(34).fill(0);
    for (const tile of hand) {
      const idx = tileIdx.get(tile);
      if (idx === undefined) return false;
      amounts[idx]++;
    }
    function complete() {
      const first = amounts.findIndex(a => a > 0);
      if (first === -1) return true;
      if (amounts[first] >= 3) {
        amounts[first] -= 3;
        const ok = complete();
        amounts[first] += 3;
        if (ok) return true;
      }
      if (first < 27 && first % 9 < 7 && amounts[first + 1] && amounts[first + 2]) {
        for (let i = first; i < first + 3; i++) amounts[i]--;
        const ok = complete();
        for (let i = first; i < first + 3; i++) amounts[i]++;
        if (ok) return true;
      }
      return false;
    }
    return amounts.some((amount, idx) => {
      if (amount < 2) return false;
      amounts[idx] -= 2;
      const ok = complete();
      amounts[idx] += 2;
      return ok;
    });
  }

  function waitsFor(hand, openMelds) {
    if (hand.length !== (5 - openMelds) * 3 + 1) return [];
    const waits = [];
    for (const tile of allTiles) {
      if (canHuHand([...hand, tile], openMelds)) waits.push(tile);
    }
    return waits;
  }

  function tenpaiDiscards(hand, openMelds) {
    const map = new Map();
    if (hand.length !== (5 - openMelds) * 3 + 2) return map;
    for (const tile of new Set(hand)) {
      const rest = [...hand];
      rest.splice(rest.indexOf(tile), 1);
      const waits = waitsFor(rest, openMelds);
      if (waits.length) map.set(tile, waits);
    }
    return map;
  }

  function unseenLeft(tile, extraSeen) {
    let seen = 0;
    if (state) {
      for (const t of state.hand || []) if (t === tile) seen++;
      for (const p of state.players || []) {
        for (const t of p.river || []) if (t === tile) seen++;
        for (const m of p.melds || []) for (const t of m.tiles || []) if (t === tile) seen++;
      }
    }
    if (extraSeen === tile) seen++;
    return Math.max(0, 4 - seen);
  }

  function formatWaits(waits, discardTile) {
    return waits.map(t => tileName(t) + "×" + unseenLeft(t, discardTile)).join("・");
  }

  function clearAuto() {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function resetTing() {
    clearAuto();
    tingActive = false;
    pickingTing = false;
    autoStep = -1;
  }

  function error(message = "") {
    notice.textContent = message;
    notice.hidden = !message;
  }

  function remember(value) {
    session = value;
    try {
      if (value) {
        const stamped = {...value, savedAt: Date.now()};
        localStorage.setItem(storageKey, JSON.stringify(stamped));
        sessionStorage.setItem(storageKey, JSON.stringify(stamped));
      } else {
        localStorage.removeItem(storageKey);
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      // The current tab can still play if browser storage is unavailable.
    }
  }

  function tileStrip(codes, className = "", onPick, drawn) {
    const strip = el("div", "tiles " + className);
    codes.forEach((code, index) => {
      let tile;
      if (!code) {
        tile = el("span", "tile back");
        tile.setAttribute("role", "img");
        tile.setAttribute("aria-label", "暗槓牌背");
      } else if (code.startsWith("F")) {
        const index = Number(code[1]);
        const name = flowerNames[index - 1];
        const season = index <= 4;
        tile = el("span", "tile flower flower-" + index + " " + (season ? "flower-red" : "flower-blue"));
        const art = el("span", "tile-art");
        art.append(
          el("span", "flower-char", name),
          el("span", "flower-num", String(season ? index : index - 4))
        );
        tile.append(art);
        tile.setAttribute("role", "img");
        tile.setAttribute("aria-label", name + "花");
      } else {
        tile = tileFor(code, onPick);
        if (drawn && index === codes.length - 1) tile.classList.add("drawn");
      }
      strip.append(tile);
    });
    return strip;
  }

  function updateAddress(code) {
    page.searchParams.set("play", "1");
    if (code) page.searchParams.set("room", code);
    else page.searchParams.delete("room");
    history.replaceState(null, "", page.href);
  }

  function backToLobby(message) {
    resetTing();
    autoPlay = false;
    tingRound = -1;
    lastAudioState = null;
    shownDiceRound = -1;
    activeDice = null;
    if (diceTimer) { clearTimeout(diceTimer); diceTimer = null; }
    stream?.close();
    stream = null;
    pollGeneration++;
    revision = -1;
    state = null;
    remember(null);
    updateAddress("");
    lobby.hidden = false;
    room.hidden = true;
    $("game-help").hidden = true;
    error(message);
  }

  function showLoading() {
    lobby.hidden = true;
    room.hidden = false;
    $("room-invite").hidden = true;
    $("room-title").textContent = "單人對局";
    $("game-help").hidden = false;
    board.replaceChildren(el("div", "game-loading", "正在洗牌開桌…"));
  }

  function connectionText(message) {
    if ($("game-connection").textContent !== message) $("game-connection").textContent = message;
  }

  async function poll(generation) {
    if (generation !== pollGeneration || document.hidden) return;
    try {
      const response = await fetch(api + "/api/rooms/" + session.code + "/state", {
        headers: {Authorization: "Bearer " + session.token},
        signal: AbortSignal.timeout(6000)
      });
      const next = await response.json();
      if (generation !== pollGeneration) return;
      if (response.status === 403 || response.status === 404) {
        backToLobby(next.error);
        return;
      }
      if (!response.ok) throw new Error(next.error);
      if (next.revision > revision) {
        revision = next.revision;
        state = next;
        render();
      }
      if ($("game-connection").textContent !== "已複製房間連結" &&
          $("game-connection").textContent !== "連結已選取，請複製") connectionText("已連線");
    } catch {
      if (generation === pollGeneration) connectionText("重新連線中…");
    }
    if (generation === pollGeneration && !document.hidden) {
      const wait = state?.phase === "finished" || state?.phase === "lobby" ? 1800 : 950;
      setTimeout(() => poll(generation), wait);
    }
  }

  function connect() {
    stream?.close();
    connectionText("連線中…");
    if (hosted) {
      poll(++pollGeneration);
      return;
    }
    const connection = new EventSource("/api/rooms/" + session.code + "/events?seat=" +
      encodeURIComponent(session.token));
    stream = connection;
    connection.onopen = () => { $("game-connection").textContent = "已連線"; };
    connection.onerror = () => { $("game-connection").textContent = "重新連線中…"; };
    connection.onmessage = event => {
      if (stream !== connection) return;
      const next = JSON.parse(event.data);
      if (next.error) {
        backToLobby(next.error);
        return;
      }
      state = next;
      render();
    };
  }

  async function send(path, payload, token) {
    const headers = {"Content-Type": "application/json"};
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(api + path, {method: "POST", headers, body: JSON.stringify(payload)});
    const data = await response.json();
    if (!response.ok) {
      if (data.state && data.state.step >= (state?.step ?? 0) && (data.state.revision ?? revision) >= revision) {
        state = data.state;
        revision = data.state.revision ?? revision;
        render();
      }
      throw new Error(data.error);
    }
    return data;
  }

  async function enter(create, solo = false) {
    if (busy) return;
    if (location.protocol === "file:") {
      lobby.hidden = false;
      room.hidden = true;
      error("四人對局請從遊戲伺服器開啟。");
      const link = el("a", "", "開啟本機牌桌");
      link.href = "http://localhost:8787/?play=1";
      notice.append(link);
      return;
    }
    const code = codeInput.value.trim().toUpperCase();
    if (!create && !/^[A-Z2-9]{5}$/.test(code)) {
      error("請輸入 5 碼房間碼。");
      codeInput.focus();
      return;
    }
    busy = true;
    error();
    if (solo) {
      resetTing();
      lastAudioState = null;
      stream?.close();
      stream = null;
      pollGeneration++;
      revision = -1;
      showLoading();
    }
    try {
      const result = await send("/api/rooms", {
        name: nickname.value.trim() || "玩家", code: create ? "" : code, solo, difficulty, speed: botSpeed
      });
      state = result.state;
      revision = state.revision ?? -1;
      remember({code: state.code, token: result.token, solo});
      updateAddress(solo ? "" : state.code);
      render();
      connect();
    } catch (problem) {
      lobby.hidden = false;
      room.hidden = true;
      error(problem.message === "Failed to fetch" ? "無法連上遊戲伺服器。" : problem.message);
    } finally {
      busy = false;
    }
  }

  async function act(action) {
    if (!state || busy) return;
    busy = true;
    error();
    let shouldRender = false;
    try {
      const result = await send("/api/rooms/" + state.code + "/action", {step: state.step, action}, session.token);
      if (action === "leave") backToLobby();
      else if (result.state && result.state.revision > revision) {
        state = result.state;
        revision = state.revision;
        shouldRender = true;
      } else if (tingActive && state) {
        shouldRender = true;
      }
    } catch (problem) {
      error(problem.message);
    } finally {
      busy = false;
      if (shouldRender && state && state.phase !== "lobby") render();
    }
  }

  function renderLobby() {
    const seats = el("div", "room-slots");
    state.seats.forEach((name, seat) => {
      const slot = el("div", "room-slot");
      slot.append(el("span", "", "座位 " + (seat + 1) + (seat === state.host ? " ・ 房主" : "")),
        el("strong", "", name ? name + (seat === state.you ? "（你）" : "") : "等待玩家"));
      seats.append(slot);
    });
    const actions = el("div", "actions");
    if (state.host === state.you) {
      const full = state.seats.every(Boolean);
      const start = button("開局", "btn primary", () => act("start"));
      start.disabled = !full;
      actions.append(start);
      if (!full) {
        actions.append(button("補電腦開局", "btn", () => act("start_bots")));
      }
    }
    actions.append(button("離開房間", "btn", () => act("leave")));
    board.replaceChildren(seats, actions);
  }

  function playerName(seat) {
    return seat === state.you ? "你" : state.seats[seat];
  }

  function seatBadge(seat, own = false) {
    const player = state.players[seat];
    const wind = seatNames[(seat - state.dealer + 4) % 4];
    const badge = el("div", "seat-badge");
    badge.append(el("span", "seat-wind", wind));
    const meta = el("span", "seat-meta");
    meta.append(el("span", "seat-name", playerName(seat)));
    if (seat === state.dealer) {
      const streak = state.streak || 0;
      meta.append(el("span", "dealer-tag", streak > 0 ? "連" + streak : "莊"));
    }
    if (own && tingActive) meta.append(el("span", "ting-tag", "聽"));
    if (Array.isArray(state.scores) && own) meta.append(el("span", "seat-score", String(state.scores[seat])));
    if (!own) meta.append(el("span", "seat-count", player.count + "張"));
    badge.append(meta);
    return badge;
  }

  function flowerTray(flowers) {
    if (!flowers.length) return null;
    const tray = el("div", "flower-tray");
    tray.setAttribute("aria-label", "花牌");
    tray.append(tileStrip(flowers));
    return tray;
  }

  function meldStrip(meld) {
    let tiles = meld.tiles;
    let eatenIdx = -1;
    if (meld.kind === "chi" && meld.claimed && tiles.length === 3) {
      const others = [];
      let found = false;
      for (const t of tiles) {
        if (!found && t === meld.claimed) found = true;
        else others.push(t);
      }
      if (found && others.length === 2) {
        tiles = [others[0], meld.claimed, others[1]];
        eatenIdx = 1;
      }
    }
    const group = tileStrip(tiles);
    if (eatenIdx >= 0 && group.children[eatenIdx]) {
      group.children[eatenIdx].classList.add("eaten-tile");
    }
    group.setAttribute("aria-label", labels[meld.kind]);
    return group;
  }

  function meldsView(melds, className = "seat-melds") {
    if (!melds.length) return null;
    const wrap = el("div", className);
    melds.forEach(meld => {
      const box = el("div", "meld-group");
      box.append(meldStrip(meld));
      wrap.append(box);
    });
    return wrap;
  }

  function oppWall(count, orientation) {
    const wall = el("div", "opp-wall " + orientation);
    wall.setAttribute("role", "img");
    wall.setAttribute("aria-label", "暗手 " + count + " 張");
    for (let i = 0; i < count; i++) wall.append(el("span", "stand-tile"));
    return wall;
  }

  function seatView(seat, direction) {
    const player = state.players[seat];
    const box = el("div", "game-seat seat-" + direction);
    if (state.phase === "discard" && seat === state.turn) box.classList.add("active");
    const header = el("div", "seat-header");
    header.append(seatBadge(seat, false));
    const flowers = flowerTray(player.flowers);
    if (flowers) header.append(flowers);
    box.append(header);
    const play = el("div", "seat-play");
    play.append(oppWall(player.count, direction === "top" ? "horizontal" : "vertical"));
    const melds = meldsView(player.melds);
    if (melds) play.append(melds);
    box.append(play);
    return box;
  }

  function currentPrompt() {
    if (state.phase === "finished") {
      const {result} = state;
      if (result.kind === "draw") return "流局 ・ 牌牆已用完";
      const kind = result.kind === "self" ? "自摸" : result.kind === "rob" ? "搶槓胡" : "胡牌";
      return playerName(result.winner) + " ・ " + kind + " " + tileName(result.tile);
    }
    if (pickingTing) return "請選一張亮起的牌打出，隨即進入聽牌自動跟打";
    if (state.reaction) {
      const {from, tile, rob} = state.reaction;
      return playerName(from) + (rob ? "加槓 " : "打出 ") + tileName(tile);
    }
    if (state.turn === state.you) {
      if (autoPlay) {
        return state.drawn ? "代打中 ・ 摸到" + tileName(state.drawn) + "…" : "代打中…";
      }
      if (tingActive && !state.options.some(o => o.kind === "hu")) {
        return state.drawn ? "自動跟打中 ・ 摸到" + tileName(state.drawn) + "…" : "自動跟打中…";
      }
      return state.drawn ? "你摸到" + tileName(state.drawn) + "，請選一張捨牌" : "輪到你出牌";
    }
    return (autoPlay ? "代打中 ・ " : "") + "輪到 " + playerName(state.turn) + " 出牌";
  }

  function chooseAutoDiscard(hand, openMeldsCount) {
    const dw = tenpaiDiscards(hand, openMeldsCount);
    if (dw.size) {
      let bestTile = null;
      let bestScore = -1;
      for (const [tile, waits] of dw) {
        const total = waits.reduce((s, w) => s + unseenLeft(w, tile), 0);
        if (total > bestScore) { bestScore = total; bestTile = tile; }
      }
      if (bestTile) return bestTile;
    }
    const counts = new Map();
    for (const t of hand) counts.set(t, (counts.get(t) || 0) + 1);
    let worstTile = hand[hand.length - 1];
    let worstKeep = Infinity;
    for (const tile of counts.keys()) {
      let keep = (counts.get(tile) - 1) * 6;
      const idx = tileIdx.get(tile);
      if (idx !== undefined && idx < 27) {
        const suitStart = Math.floor(idx / 9) * 9;
        for (const d of [-2, -1, 1, 2]) {
          const n = idx + d;
          if (n >= suitStart && n < suitStart + 9) {
            keep += (counts.get(allTiles[n]) || 0) * (Math.abs(d) === 1 ? 3 : 1.5);
          }
        }
        const col = idx % 9;
        if (col === 0 || col === 8) keep -= 1.2;
      } else {
        keep -= 3;
      }
      if (keep < worstKeep) { worstKeep = keep; worstTile = tile; }
    }
    return worstTile;
  }

  function chooseAutoRespond(options, hand, openMeldsCount) {
    const hu = options.find(o => o.kind === "hu");
    if (hu) return hu.id;
    let bestId = "pass";
    let bestWaits = 0;
    for (const opt of options) {
      if (opt.kind !== "pong" && opt.kind !== "chi") continue;
      const used = opt.used || (opt.tiles ? opt.tiles.slice(1) : []);
      const rest = [...hand];
      let valid = true;
      for (const u of used) {
        const idx = rest.indexOf(u);
        if (idx < 0) { valid = false; break; }
        rest.splice(idx, 1);
      }
      if (!valid) continue;
      const dw = tenpaiDiscards(rest, openMeldsCount + 1);
      for (const [d, waits] of dw) {
        const total = waits.reduce((s, w) => s + unseenLeft(w, d), 0);
        if (total > bestWaits) { bestWaits = total; bestId = opt.id; }
      }
    }
    return bestId;
  }

  function scheduleAuto(openMeldsCount, hasHu) {
    clearAuto();
    if (busy || autoStep === state.step) return;
    const autoDelay = botSpeed === "slow" ? 1150 : botSpeed === "fast" ? 500 : 800;
    if (autoPlay) {
      if (state.phase === "discard" && state.turn === state.you) {
        const step = state.step;
        const choice = hasHu ? "hu" : "discard:" + chooseAutoDiscard(state.hand, openMeldsCount);
        autoTimer = setTimeout(() => {
          autoTimer = null;
          if (!autoPlay || !state || state.step !== step || busy) return;
          autoStep = step;
          act(choice);
        }, hasHu ? 500 : autoDelay);
      } else if (state.phase === "respond" && state.options.length) {
        const step = state.step;
        const choice = chooseAutoRespond(state.options, state.hand, openMeldsCount);
        autoTimer = setTimeout(() => {
          autoTimer = null;
          if (!autoPlay || !state || state.step !== step || busy) return;
          autoStep = step;
          act(choice);
        }, hasHu ? 500 : 650);
      }
      return;
    }
    if (!tingActive || hasHu) return;
    if (state.phase === "discard" && state.turn === state.you) {
      const candidate = state.drawn && state.hand.includes(state.drawn) ? state.drawn : null;
      if (!candidate) {
        tingActive = false;
        return;
      }
      const rest = [...state.hand];
      rest.splice(rest.indexOf(candidate), 1);
      if (!waitsFor(rest, openMeldsCount).length) {
        tingActive = false;
        return;
      }
      const step = state.step;
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (!tingActive || !state || state.step !== step || busy) return;
        if (state.options.some(o => o.kind === "hu")) return;
        autoStep = step;
        act("discard:" + candidate);
      }, autoDelay);
    } else if (state.phase === "respond" && state.options.some(o => o.id === "pass")) {
      const step = state.step;
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (!tingActive || !state || state.step !== step || busy) return;
        if (state.options.some(o => o.kind === "hu")) return;
        autoStep = step;
        act("pass");
      }, 600);
    }
  }

  function renderPlay() {
    if (state.round !== tingRound || (state.phase !== "discard" && state.phase !== "respond")) {
      resetTing();
      tingRound = state.round;
    }
    const ownPlayer = state.players[state.you];
    const openMeldsCount = ownPlayer.melds.length;
    const canDiscard = state.phase === "discard" && state.turn === state.you;
    const hasHu = state.options.some(o => o.kind === "hu");
    const discardWaits = canDiscard ? tenpaiDiscards(state.hand, openMeldsCount) : new Map();
    const currentWaits = !canDiscard && (state.phase === "discard" || state.phase === "respond")
      ? waitsFor(state.hand, openMeldsCount) : [];
    if (pickingTing && (!canDiscard || !discardWaits.size || hasHu)) pickingTing = false;
    if (tingActive && !canDiscard && !currentWaits.length && (state.phase === "discard" || state.phase === "respond")) {
      tingActive = false;
    }

    const surface = el("div", "game-surface");
    const table = el("div", "four-way");
    const center = el("div", "table-center");
    const compass = el("div", "table-compass");
    const core = el("div", "compass-core");
    const rw = seatNames[(state.roundWind || 0) % 4];
    core.append(el("span", "compass-round", rw + "風・第 " + state.round + " 局"), el("span", "compass-rem", "餘 " + state.remaining + " 張"));
    compass.append(core);
    const directions = ["bottom", "right", "top", "left"];
    for (const [offset, direction] of directions.entries()) {
      const seat = (state.you + offset) % 4;
      const wind = seatNames[(seat - state.dealer + 4) % 4];
      const dir = el("span", "compass-dir " + direction + (state.phase === "discard" && seat === state.turn ? " lit" : ""), wind);
      compass.append(dir);
      if (offset > 0) table.append(seatView(seat, direction));
      const pile = tileStrip(state.players[seat].river, "discard-pile pile-" + direction);
      pile.setAttribute("role", "group");
      pile.setAttribute("aria-label", playerName(seat) + "的捨牌");
      if (state.reaction && !state.reaction.rob && state.reaction.from === seat && pile.lastElementChild) {
        pile.lastElementChild.classList.add("last-discard");
      }
      center.append(pile);
    }
    center.append(compass);
    table.append(center);

    // Bottom own console: badge + flowers + own melds + turn prompt + action calls + standing hand rack
    const own = el("div", "game-seat game-own seat-bottom");
    if (state.phase === "discard" && state.turn === state.you) own.classList.add("active");
    const bar = el("div", "own-bar");
    const ownLeft = el("div", "own-left");
    ownLeft.append(seatBadge(state.you, true));
    const ownFlowers = flowerTray(ownPlayer.flowers);
    if (ownFlowers) ownLeft.append(ownFlowers);
    const waitsPill = el("span", "ting-waits");
    if (tingActive) {
      const activeWaits = canDiscard && state.drawn && discardWaits.has(state.drawn)
        ? discardWaits.get(state.drawn) : currentWaits;
      if (activeWaits.length) waitsPill.textContent = "聽：" + formatWaits(activeWaits);
    } else if (pickingTing) {
      const firstEntry = discardWaits.entries().next().value;
      if (firstEntry) waitsPill.textContent = "打" + tileName(firstEntry[0]) + " → 聽：" + formatWaits(firstEntry[1], firstEntry[0]);
    } else if (currentWaits.length) {
      waitsPill.textContent = "已聽：" + formatWaits(currentWaits);
    }
    if (waitsPill.textContent) ownLeft.append(waitsPill);
    bar.append(ownLeft);
    const ownMelds = meldsView(ownPlayer.melds, "own-melds");
    if (ownMelds) bar.append(ownMelds);
    own.append(bar);

    const statusRow = el("div", "game-status-row");
    const status = el("p", "game-turn", currentPrompt());
    status.setAttribute("aria-live", "polite");
    if (state.reaction || (state.phase === "discard" && state.turnDeadline)) {
      const timer = el("span");
      timer.id = "claim-timer";
      status.append(timer);
    }
    statusRow.append(status);
    if (hasHu && alertedHuStep !== state.step) {
      alertedHuStep = state.step;
      playSfx("huReady");
      if (tingActive) speak(state.phase === "discard" ? "自摸" : "可以胡");
    }
    const actions = el("div", "actions game-buttons");
    for (const option of state.options) {
      const isHu = option.kind === "hu";
      const label = isHu
        ? (state.phase === "discard" ? "自摸胡！" : "胡！")
        : labels[option.kind] + (option.tiles ? " " + option.tiles.map(tileName).join("・") : "");
      const cls = isHu ? "btn primary hu-btn" : option.kind === "pass" ? "btn pass-btn" : "btn";
      actions.append(button(label, cls, () => {
        clearAuto();
        if (option.kind !== "hu" && option.kind !== "pass") tingActive = false;
        act(option.id);
      }));
    }
    if (state.phase === "discard" || state.phase === "respond") {
      if (autoPlay) {
        actions.append(button("取消代打", "btn auto-btn active", () => {
          clearAuto();
          autoPlay = false;
          render();
        }));
      } else {
        if (tingActive) {
          actions.append(button("取消自動", "btn ting-btn active", () => {
            clearAuto();
            tingActive = false;
            render();
          }));
        } else if (canDiscard && !hasHu && discardWaits.size) {
          actions.append(button(pickingTing ? "取消聽" : "聽", "btn ting-btn" + (pickingTing ? " active" : ""), () => {
            pickingTing = !pickingTing;
            render();
          }));
        } else if (!canDiscard && !hasHu && currentWaits.length) {
          actions.append(button("聽（自動跟打）", "btn ting-btn", () => {
            tingActive = true;
            playSfx("ting");
            speak("聽");
            render();
          }));
        }
        actions.append(button("代打", "btn auto-btn", () => {
          clearAuto();
          pickingTing = false;
          autoPlay = true;
          autoStep = -1;
          render();
        }));
      }
    }
    if (state.phase === "finished") {
      if (settlementClosedRound === state.round) {
        actions.append(button("查看結算", "btn", () => {
          settlementClosedRound = -1;
          render();
        }));
      }
      const nextDealer = state.nextDealer ?? state.dealer;
      const canStartNext = state.you === nextDealer || state.host === state.you;
      if (canStartNext) {
        const label = state.you === nextDealer || session?.solo ? "🎲 擲骰開局" : "代為開局";
        actions.append(button(label, state.you === nextDealer || session?.solo ? "btn primary" : "btn", () => {
          settlementClosedRound = -1;
          act("start");
        }));
      }
    }
    if (actions.children.length) statusRow.append(actions);
    own.append(statusRow);

    if (state.winningHand && settlementClosedRound === state.round) own.append(tileStrip(state.winningHand, "winning-hand"));
    const tray = el("div", "hand-tray" + (tingActive || autoPlay ? " ting-locked" : ""));
    const allowPick = canDiscard && !autoPlay && (!tingActive || hasHu);
    const onDiscard = allowPick ? code => {
      clearAuto();
      if (pickingTing) {
        if (!discardWaits.has(code)) return;
        tingActive = true;
        pickingTing = false;
        autoStep = state.step;
        playSfx("ting");
        speak("聽");
      }
      act("discard:" + code);
    } : null;
    const handStrip = tileStrip(state.hand, "game-hand", onDiscard, state.drawn);
    if (pickingTing) {
      for (const tile of handStrip.children) {
        const code = tile.dataset.value;
        const waits = discardWaits.get(code);
        if (waits) {
          tile.classList.add("ting-pick");
          const preview = () => { waitsPill.textContent = "打" + tileName(code) + " → 聽：" + formatWaits(waits, code); };
          tile.addEventListener("mouseenter", preview);
          tile.addEventListener("focus", preview);
        } else {
          tile.classList.add("ting-dim");
          tile.disabled = true;
        }
      }
    }
    tray.append(handStrip);
    own.append(tray);
    table.append(own);

    surface.append(table);
    if (state.phase === "discard" && state.round !== shownDiceRound) {
      shownDiceRound = state.round;
      const rolled = Array.isArray(state.dice) && state.dice.length === 3
        ? state.dice
        : [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      activeDice = {round: state.round, dice: rolled, dealer: state.dealer, roundWind: state.roundWind || 0};
      playSfx("dice");
      if (diceTimer) clearTimeout(diceTimer);
      diceTimer = setTimeout(() => {
        diceTimer = null;
        activeDice = null;
        const ov = board.querySelector(".dice-overlay");
        if (ov) ov.remove();
      }, 1550);
    }
    if (activeDice && activeDice.round === state.round && state.phase !== "finished") {
      surface.append(renderDiceOverlay(activeDice));
    }
    if (state.phase === "finished" && settlementClosedRound !== state.round) {
      surface.append(renderSettlement());
    }
    board.replaceChildren(surface);
    tick();
    scheduleAuto(openMeldsCount, hasHu);
  }

  const diePips = {1:[5], 2:[1,9], 3:[1,5,9], 4:[1,3,7,9], 5:[1,3,5,7,9], 6:[1,3,4,6,7,9]};
  function renderDiceOverlay({round, dice, dealer, roundWind}) {
    const overlay = el("div", "dice-overlay");
    const card = el("div", "dice-card");
    const rw = seatNames[roundWind % 4];
    const sum = dice[0] + dice[1] + dice[2];
    const openSeat = (dealer + sum - 1) % 4;
    const openWind = seatNames[(openSeat - dealer + 4) % 4];
    card.append(el("div", "dice-title", rw + "風・第 " + round + " 局 ・ 莊家：" + playerName(dealer)));
    const row = el("div", "dice-row");
    for (const val of dice) {
      const die = el("span", "die face-" + val + (val === 1 || val === 4 ? " red-face" : ""));
      die.setAttribute("aria-label", val + " 點");
      for (const pos of diePips[val] || [5]) {
        const pip = el("i");
        pip.style.gridArea = Math.ceil(pos / 3) + " / " + ((pos - 1) % 3 + 1);
        die.append(pip);
      }
      row.append(die);
    }
    card.append(row);
    const meta = el("div", "dice-meta");
    meta.append(
      document.createTextNode(dice.join(" + ") + " = "),
      el("strong", "", sum + " 點"),
      document.createTextNode(" ・ " + openWind + "家（" + playerName(openSeat) + "）開門")
    );
    card.append(meta);
    overlay.append(card);
    overlay.addEventListener("click", () => {
      if (diceTimer) { clearTimeout(diceTimer); diceTimer = null; }
      activeDice = null;
      overlay.remove();
    });
    return overlay;
  }

  function renderSettlement() {
    const overlay = el("div", "settlement-overlay");
    const card = el("div", "settlement-card");
    const {result, settlement} = state;
    const isDraw = result?.kind === "draw";
    const head = el("div", "settlement-head");
    const titleText = isDraw ? "流局" :
      result.kind === "self" ? "自摸！" : result.kind === "rob" ? "搶槓胡！" : "胡牌！";
    const subText = isDraw
      ? "牌牆已用完 ・ 莊家連莊"
      : playerName(result.winner) + " 胡 " + tileName(result.tile) +
        (result.from !== undefined ? "（放槍：" + playerName(result.from) + "）" : "（三家各付）");
    head.append(el("h3", "", titleText), el("span", "settlement-sub", subText));
    card.append(head);

    if (!isDraw && result?.winner !== undefined) {
      const winnerPlayer = state.players[result.winner];
      const tilesBox = el("div", "settlement-tiles");
      for (const meld of winnerPlayer.melds) tilesBox.append(meldStrip(meld));
      if (state.winningHand) {
        const handStrip = tileStrip(state.winningHand);
        let marked = false;
        for (const node of [...handStrip.children].reverse()) {
          if (!marked && node.getAttribute("aria-label") === tileName(result.tile)) {
            node.classList.add("win-tile");
            marked = true;
          }
        }
        tilesBox.append(handStrip);
      }
      if (winnerPlayer.flowers.length) tilesBox.append(tileStrip(winnerPlayer.flowers));
      card.append(tilesBox);
    }

    if (settlement) {
      const tags = el("div", "tai-tags");
      for (const item of settlement.items) {
        const tag = el("span", "tai-tag");
        tag.append(document.createTextNode(item.label + " "));
        if (item.tai > 0) tag.append(el("strong", "", "+" + item.tai + "台"));
        tags.append(tag);
      }
      card.append(tags);
      if (!isDraw) {
        const sum = el("div", "tai-summary");
        sum.append(
          el("span", "", "共 " + settlement.totalTai + " 台（底 " + settlement.base + " ・ 每台 " + settlement.perTai + "）"),
          settlement.dealerNote ? el("small", "", settlement.dealerNote) : el("small", "", "")
        );
        card.append(sum);
      }
      const grid = el("div", "score-grid");
      for (let s = 0; s < 4; s++) {
        const delta = settlement.deltas[s] || 0;
        const total = settlement.scores[s] ?? 2000;
        const wind = seatNames[(s - state.dealer + 4) % 4];
        const cell = el("div", "score-cell" + (delta > 0 ? " winner" : delta < 0 ? " loser" : ""));
        cell.append(
          el("span", "", wind + " ・ " + playerName(s) + (s === state.dealer ? "（莊）" : "")),
          el("div", "delta" + (delta > 0 ? " pos" : delta < 0 ? " neg" : ""), (delta > 0 ? "+" : "") + delta),
          el("div", "total", "積分 " + total)
        );
        grid.append(cell);
      }
      card.append(grid);
    }

    const nextDealer = state.nextDealer ?? (isDraw || result?.winner === state.dealer ? state.dealer : (state.dealer + 1) % 4);
    const nextIsStreak = nextDealer === state.dealer;
    const nextText = nextIsStreak
      ? "下局由 " + playerName(nextDealer) + " 連莊（連" + ((state.streak || 0) + 1) + "）"
      : "下局輪由 " + playerName(nextDealer) + " 坐莊";
    const footer = el("div", "settlement-actions");
    footer.append(el("span", "settlement-next", nextText));
    const btns = el("div", "settlement-btns");
    btns.append(button("看牌桌", "btn", () => {
      settlementClosedRound = state.round;
      render();
    }));
    const isNextDealer = state.you === nextDealer;
    const isHost = state.host === state.you;
    if (isNextDealer || (isHost && session?.solo)) {
      btns.append(button("🎲 擲骰開局", "btn primary", () => {
        settlementClosedRound = -1;
        act("start");
      }));
    } else if (isHost) {
      btns.append(button("代為開局", "btn", () => {
        settlementClosedRound = -1;
        act("start");
      }));
    }
    footer.append(btns);
    card.append(footer);
    overlay.append(card);
    return overlay;
  }

  function tick() {
    const timer = $("claim-timer");
    if (!timer || !state) return;
    if (state.reaction) {
      const seconds = Math.max(0, Math.ceil((state.reaction.deadline - Date.now()) / 1000));
      timer.textContent = " ・ " + seconds + " 秒";
      timer.classList.toggle("urgent", seconds <= 5);
    } else if (state.phase === "discard" && state.turnDeadline) {
      const seconds = Math.max(0, Math.ceil((state.turnDeadline - Date.now()) / 1000));
      timer.textContent = " ・ " + seconds + " 秒";
      timer.classList.toggle("urgent", seconds <= 5);
      if (seconds === 0 && state.turn === state.you && !busy && autoStep !== state.step) {
        autoStep = state.step;
        const choice = chooseAutoDiscard(state.hand, state.players[state.you].melds.length);
        act("discard:" + choice);
      }
    }
  }

  function render() {
    announceTransition(lastAudioState, state);
    lastAudioState = state;
    lobby.hidden = true;
    room.hidden = false;
    $("game-help").hidden = false;
    const isSolo = Boolean(session?.solo);
    const title = $("room-title");
    if (isSolo) {
      title.textContent = "單人對局";
    } else {
      title.replaceChildren(document.createTextNode("房間 "), el("strong", "", state.code));
    }
    if (state.difficulty && $("bot-difficulty")) {
      difficulty = state.difficulty;
      $("bot-difficulty").value = difficulty;
    }
    if (state.speed && $("bot-speed")) {
      botSpeed = state.speed;
      $("bot-speed").value = botSpeed;
    }
    $("difficulty-wrap").hidden = !isSolo;
    $("speed-wrap").hidden = !isSolo && state.phase === "lobby";
    $("new-solo").hidden = !isSolo && state.phase === "lobby";
    $("open-lobby").textContent = isSolo ? "多人開房" : "回大廳";
    $("room-invite").hidden = isSolo || state.phase !== "lobby";
    $("invite-link").value = page.href;
    if (state.phase === "lobby") renderLobby();
    else renderPlay();
  }

  $("game-preview").append(tileStrip(["R", "G", "B", "8m", "1p", "1s", "F1", "F5"]));
  $("solo-game").addEventListener("click", () => enter(true, true));
  $("new-solo").addEventListener("click", () => enter(true, true));
  $("open-lobby").addEventListener("click", () => backToLobby());
  $("create-room").addEventListener("click", () => enter(true));
  if ($("bot-difficulty")) {
    $("bot-difficulty").value = difficulty;
    $("bot-difficulty").addEventListener("change", async event => {
      difficulty = event.target.value;
      try { localStorage.setItem(diffKey, difficulty); } catch {}
      if (state && session?.solo && state.phase !== "lobby") {
        try {
          await send("/api/rooms/" + state.code + "/action",
            {step: state.step, action: "difficulty:" + difficulty}, session.token);
        } catch {
          // Older backend revisions still apply difficulty on next solo table.
        }
      }
    });
  }
  if ($("bot-speed")) {
    $("bot-speed").value = botSpeed;
    $("bot-speed").addEventListener("change", async event => {
      botSpeed = event.target.value;
      try { localStorage.setItem(speedKey, botSpeed); } catch {}
      if (state && state.host === state.you && state.phase !== "lobby") {
        try {
          await send("/api/rooms/" + state.code + "/action",
            {step: state.step, action: "speed:" + botSpeed}, session.token);
        } catch {
          // Older backend revisions still apply speed on next room or after Sites redeploy.
        }
      }
    });
  }
  $("toggle-sfx")?.addEventListener("click", () => {
    audioPrefs.sfx = !audioPrefs.sfx;
    saveAudioPrefs();
    syncAudioButtons();
    if (audioPrefs.sfx) playTileClack(1.1, 0.7);
  });
  $("toggle-voice")?.addEventListener("click", () => {
    audioPrefs.voice = !audioPrefs.voice;
    saveAudioPrefs();
    syncAudioButtons();
    if (audioPrefs.voice) speak("語音已開啟");
    else if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  });
  $("toggle-bgm")?.addEventListener("click", () => {
    audioPrefs.bgm = !audioPrefs.bgm;
    saveAudioPrefs();
    syncAudioButtons();
    if (audioPrefs.bgm) startBgm();
    else stopBgm();
  });
  document.addEventListener("pointerdown", () => {
    ensureAudio();
    if (audioPrefs.bgm && !bgmTimer) startBgm();
  }, {once: true});
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopBgm();
    else {
      if (audioPrefs.bgm) startBgm();
      if (hosted && session) poll(++pollGeneration);
    }
  });
  // Fullscreen & mobile landscape menu toggle
  const fsBtn = $("toggle-fullscreen");
  if (fsBtn && document.documentElement.requestFullscreen) {
    fsBtn.hidden = false;
    const syncFs = () => {
      fsBtn.textContent = document.fullscreenElement ? "離開全螢幕" : "全螢幕";
    };
    fsBtn.addEventListener("click", async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          screen.orientation?.lock?.("landscape").catch(() => {});
        } else {
          await document.exitFullscreen();
        }
      } catch {}
    });
    document.addEventListener("fullscreenchange", syncFs);
  }
  const toolsBtn = $("toggle-tools");
  if (toolsBtn) {
    toolsBtn.addEventListener("click", () => {
      const open = document.body.classList.toggle("show-tools");
      toolsBtn.setAttribute("aria-pressed", String(open));
      toolsBtn.textContent = open ? "✕ 關閉" : "⚙ 設定";
    });
    board.addEventListener("pointerdown", () => {
      if (document.body.classList.contains("show-tools")) {
        document.body.classList.remove("show-tools");
        toolsBtn.setAttribute("aria-pressed", "false");
        toolsBtn.textContent = "⚙ 設定";
      }
    });
  }
  const navBtn = $("toggle-nav");
  if (navBtn) {
    navBtn.addEventListener("click", () => {
      const shown = document.body.classList.toggle("show-nav");
      navBtn.setAttribute("aria-pressed", String(shown));
      navBtn.textContent = shown ? "收起選單" : "選單";
    });
  }
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  // One-click PWA install button (Android/Desktop Chrome/Edge native prompt + iOS Safari guide)
  const installBtn = $("install-app");
  const installDialog = $("install-dialog");
  let deferredInstall = null;
  const isStandalone = window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (installBtn && !isStandalone) {
    if (isIos) installBtn.hidden = false;
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      deferredInstall = event;
      installBtn.hidden = false;
    });
    window.addEventListener("appinstalled", () => {
      deferredInstall = null;
      installBtn.hidden = true;
    });
    installBtn.addEventListener("click", async () => {
      if (deferredInstall) {
        deferredInstall.prompt();
        const choice = await deferredInstall.userChoice.catch(() => null);
        if (choice?.outcome === "accepted") installBtn.hidden = true;
        deferredInstall = null;
      } else if (installDialog?.showModal) {
        installDialog.showModal();
      }
    });
  }
  $("close-install")?.addEventListener("click", () => installDialog?.close?.());
  syncAudioButtons();
  form.addEventListener("submit", event => {
    event.preventDefault();
    enter(false);
  });
  $("copy-invite").addEventListener("click", async () => {
    const field = $("invite-link");
    try {
      await navigator.clipboard.writeText(field.value);
      $("game-connection").textContent = "已複製房間連結";
    } catch {
      field.focus();
      field.select();
      $("game-connection").textContent = "連結已選取，請複製";
    }
  });
  const gameTab = document.querySelector('[data-mode="game"]');
  if (gameTab) {
    gameTab.addEventListener("click", () => {
      if (!state && !busy && !requestedRoom && location.protocol !== "file:") enter(true, true);
    });
  }
  let previous = null;
  try {
    const raw = sessionStorage.getItem(storageKey) || localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && (!parsed.savedAt || Date.now() - parsed.savedAt < 6 * 60 * 60 * 1000)) {
      previous = parsed;
    }
  } catch {
    previous = null;
  }
  if (requestedRoom) codeInput.value = requestedRoom;
  setMode("game");
  if (previous?.code && previous.token && (!requestedRoom || requestedRoom === previous.code) &&
      location.protocol !== "file:") {
    remember(previous);
    updateAddress(previous.solo ? "" : previous.code);
    showLoading();
    connect();
  } else if (requestedRoom) {
    lobby.hidden = false;
    room.hidden = true;
  } else if (location.protocol !== "file:") {
    enter(true, true);
  } else {
    lobby.hidden = false;
  }
  setInterval(tick, 250);
})();
