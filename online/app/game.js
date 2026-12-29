"use strict";

(() => {
  const seatNames = ["東", "南", "西", "北"];
  const flowerNames = ["春", "夏", "秋", "冬", "梅", "蘭", "菊", "竹"];
  const labels = {chi: "吃", pong: "碰", kong: "明槓", closed: "暗槓", add: "加槓", hu: "胡", pass: "過"};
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
    if (busy || (!solo && !form.reportValidity())) return;
    if (location.protocol === "file:") {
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
    try {
      const result = await send("/api/rooms", {name: nickname.value.trim() || "玩家", code: create ? "" : code, solo});
      state = result.state;
      remember({code: state.code, token: result.token});
      updateAddress(state.code);
      render();
      connect();
    } catch (problem) {
      error(problem.message === "Failed to fetch" ? "無法連上遊戲伺服器。" : problem.message);
    } finally {
      busy = false;
    }
  }

  async function act(action) {
    if (!state || busy) return;
    busy = true;
    error();
    try {
      const result = await send("/api/rooms/" + state.code + "/action", {step: state.step, action}, session.token);
      if (action === "leave") backToLobby();
      else if (result.state && result.state.revision > revision) {
        state = result.state;
        revision = state.revision;
        render();
      }
    } catch (problem) {
      error(problem.message);
    } finally {
      busy = false;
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
    if (state.reaction) {
      const {from, tile, rob} = state.reaction;
      return playerName(from) + (rob ? "加槓 " : "打出 ") + tileName(tile);
    }
    return state.turn === state.you
      ? state.drawn ? "你摸到" + tileName(state.drawn) + "，請選一張捨牌" : "輪到你出牌"
      : "輪到 " + playerName(state.turn) + " 出牌";
  }

  function renderPlay() {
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
    const ownPlayer = state.players[state.you];
    const bar = el("div", "own-bar");
    const ownLeft = el("div", "own-left");
    ownLeft.append(seatBadge(state.you, true));
    const ownFlowers = flowerTray(ownPlayer.flowers);
    if (ownFlowers) ownLeft.append(ownFlowers);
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
      actions.append(button(label, cls, () => act(option.id)));
    }
    if (state.phase === "finished" && state.host === state.you) {
      actions.append(button("再開一局", "btn primary", () => act("start")));
    }
    if (actions.children.length) statusRow.append(actions);
    own.append(statusRow);

    if (state.winningHand) own.append(tileStrip(state.winningHand, "winning-hand"));
    const tray = el("div", "hand-tray");
    const canDiscard = state.phase === "discard" && state.turn === state.you;
    tray.append(tileStrip(state.hand, "game-hand",
      canDiscard ? code => act("discard:" + code) : null, state.drawn));
    own.append(tray);
    table.append(own);

    surface.append(table);
    board.replaceChildren(surface);
    tick();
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
    $("room-code").textContent = state.code;
    $("room-invite").hidden = state.phase !== "lobby";
    $("invite-link").value = page.href;
    if (state.phase === "lobby") renderLobby();
    else renderPlay();
  }

  $("game-preview").append(tileStrip(["R", "G", "B", "8m", "1p", "1s", "F1", "F5"]));
  $("solo-game").addEventListener("click", () => enter(true, true));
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
    updateAddress(previous.code);
    connect();
  }
  setInterval(tick, 250);
})();
