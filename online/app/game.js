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
  let autoTimer = null;
  let autoStep = -1;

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
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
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
    tingRound = -1;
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
    if (generation !== pollGeneration) return;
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
    if (generation === pollGeneration) setTimeout(() => poll(generation), 850);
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
      stream?.close();
      stream = null;
      pollGeneration++;
      revision = -1;
      showLoading();
    }
    try {
      const result = await send("/api/rooms", {name: nickname.value.trim() || "玩家", code: create ? "" : code, solo});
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
      const start = button("開局", "btn primary", () => act("start"));
      start.disabled = !state.seats.every(Boolean);
      actions.append(start);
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
    if (seat === state.dealer) meta.append(el("span", "dealer-tag", "莊"));
    if (own && tingActive) meta.append(el("span", "ting-tag", "聽"));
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

  function meldsView(melds, className = "seat-melds") {
    if (!melds.length) return null;
    const wrap = el("div", className);
    melds.forEach(meld => {
      const box = el("div", "meld-group");
      const group = tileStrip(meld.tiles);
      group.setAttribute("aria-label", labels[meld.kind]);
      box.append(group);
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
      if (tingActive && !state.options.some(o => o.kind === "hu")) {
        return state.drawn ? "自動跟打中 ・ 摸到" + tileName(state.drawn) + "…" : "自動跟打中…";
      }
      return state.drawn ? "你摸到" + tileName(state.drawn) + "，請選一張捨牌" : "輪到你出牌";
    }
    return "輪到 " + playerName(state.turn) + " 出牌";
  }

  function scheduleAuto(openMeldsCount, hasHu) {
    clearAuto();
    if (!tingActive || busy || hasHu || autoStep === state.step) return;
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
        autoStep = step;
        act("discard:" + candidate);
      }, 650);
    } else if (state.phase === "respond" && state.options.some(o => o.id === "pass")) {
      const step = state.step;
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (!tingActive || !state || state.step !== step || busy) return;
        autoStep = step;
        act("pass");
      }, 450);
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
    core.append(el("span", "compass-round", "第 " + state.round + " 局"), el("span", "compass-rem", "餘 " + state.remaining + " 張"));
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
    if (state.reaction) {
      const timer = el("span");
      timer.id = "claim-timer";
      status.append(timer);
    }
    statusRow.append(status);
    const actions = el("div", "actions game-buttons");
    for (const option of state.options) {
      const label = labels[option.kind] + (option.tiles ? " " + option.tiles.map(tileName).join("・") : "");
      const cls = option.kind === "hu" ? "btn primary" : option.kind === "pass" ? "btn pass-btn" : "btn";
      actions.append(button(label, cls, () => {
        clearAuto();
        if (option.kind !== "hu" && option.kind !== "pass") tingActive = false;
        act(option.id);
      }));
    }
    if (state.phase === "discard" || state.phase === "respond") {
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
          render();
        }));
      }
    }
    if (state.phase === "finished" && state.host === state.you) {
      actions.append(button("再開一局", "btn primary", () => act("start")));
    }
    if (actions.children.length) statusRow.append(actions);
    own.append(statusRow);

    if (state.winningHand) own.append(tileStrip(state.winningHand, "winning-hand"));
    const tray = el("div", "hand-tray" + (tingActive ? " ting-locked" : ""));
    const allowPick = canDiscard && (!tingActive || hasHu);
    const onDiscard = allowPick ? code => {
      clearAuto();
      if (pickingTing) {
        if (!discardWaits.has(code)) return;
        tingActive = true;
        pickingTing = false;
        autoStep = state.step;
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
    board.replaceChildren(surface);
    tick();
    scheduleAuto(openMeldsCount, hasHu);
  }

  function tick() {
    const timer = $("claim-timer");
    if (timer && state?.reaction) {
      const seconds = Math.max(0, Math.ceil((state.reaction.deadline - Date.now()) / 1000));
      timer.textContent = " ・ " + seconds + " 秒";
    }
  }

  function render() {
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
  let previous;
  try {
    previous = JSON.parse(sessionStorage.getItem(storageKey));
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
