"use strict";

const BoardView = (() => {
  const {seats, winds, name, progress} = Table;
  const board = $("board");
  let history = [];
  let cursor = 0;
  let initial = 0;
  let revealed = true;
  let report = "history";
  let selected = -1;
  let timer;
  let playing = false;
  let gameSeed;
  let pending;
  let advice = [];
  let branch = null;
  const current = () => history[cursor];
  const submitTile = index => {
    const scroll = $("reportBody").scrollTop;
    selected = selected === index ? -1 : index;
    render();
    $("reportBody").scrollTop = scroll;
  };

  function icon(key) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [attr, value] of Object.entries({viewBox:"0 0 24 24", width:18, height:18,
        fill:"none", stroke:"currentColor", "stroke-width":1.9, "stroke-linecap":"round",
        "stroke-linejoin":"round", "aria-hidden":true})) svg.setAttribute(attr, value);
    for (const [tag, attrs] of Tools[key]) {
      const element = document.createElementNS(ns, tag);
      for (const [k,v] of Object.entries(attrs)) element.setAttribute(k,v);
      svg.append(element);
    }
    return svg;
  }

  const flowerMeta = {春:[1,1,"red"],夏:[2,2,"red"],秋:[3,3,"red"],冬:[4,4,"red"],梅:[5,1,"blue"],蘭:[6,2,"blue"],菊:[7,3,"blue"],竹:[8,4,"blue"]};
  function face(tile, control = false) {
    const label = tile ? name(tile) : "暗牌";
    const piece = el(control ? "button" : "span", "piece");
    piece.title = label;
    piece.setAttribute("aria-label", label);
    if (!tile) {
      piece.classList.add("covered");
    } else if (Table.flowers.includes(tile)) {
      const [id, num, tone] = flowerMeta[tile] || [1, 1, "red"];
      piece.classList.add("flower", "flower-" + id, "flower-" + tone);
      const art = el("span", "tile-art");
      art.append(
        el("span", "flower-char", tile),
        el("span", "flower-num", String(num))
      );
      art.setAttribute("aria-hidden", "true");
      piece.append(art);
    } else if (tile.length === 1) {
      piece.classList.add("honor", "honor-" + tile);
      const glyph = tile === "R" ? "中" : tile === "G" ? "發" : tile === "B" ? "" : label[0];
      const extra = tile === "R" ? " dragon-red" : tile === "G" ? " dragon-green" : tile === "B" ? " dragon-white" : "";
      const art = el("span", "tile-art" + extra, glyph);
      art.setAttribute("aria-hidden", "true");
      piece.append(art);
    } else {
      const suit = ({m:"wan", p:"dot", s:"bamboo"})[tile[1]];
      if (suit) piece.classList.add(suit);
      const sizeClass = tileRankNames[Number(tile[0])];
      if (sizeClass && (tile[1] === "p" || tile[1] === "s")) piece.classList.add(sizeClass);
      const art = tileFace(tile);
      art.setAttribute("aria-hidden", "true");
      piece.append(art);
    }
    return piece;
  }

  function seatRow(game, seat, example = false) {
    const player = game.players[seat];
    const shown = example || !seat || revealed || game.phase === "end";
    const active = game.turn === seat;
    const row = el("div", "seat" + (seat === 0 ? " mine" : "") + (active ? " active-seat" : ""));
    const badge = el("div", "owner");
    badge.append(el("b","wind",winds[seat]),el("strong","",seat === 0 ? "你" : seats[seat]));
    const body = el("div", "holding");
    const rack = el("div", "rack");
    const discard = !example && pending.kind === "play" && seat === 0 && !playing;
    player.hand.forEach((tile, index) => {
      const piece = face(shown ? tile : null, discard);
      if (active && game.drawn && index === player.hand.length - 1) piece.classList.add("fresh");
      if (discard) {
        piece.disabled = game.blocked.includes(tile);
        piece.setAttribute("aria-label", "選" + name(tile));
        piece.setAttribute("aria-pressed", String(selected === index));
        piece.addEventListener("click", () => submitTile(index));
      }
      rack.append(piece);
    });
    for (const group of player.groups) {
      const meld = el("div", "meld");
      meld.append(el("small","",group.type));
      let displayTiles = group.tiles;
      if (group.type === "吃" && group.claimed && group.tiles.length === 3) {
        const others = [];
        let found = false;
        for (const t of group.tiles) {
          if (!found && t === group.claimed) found = true;
          else others.push(t);
        }
        if (found && others.length === 2) displayTiles = [others[0], group.claimed, others[1]];
      }
      for (const [idx, code] of displayTiles.entries()) {
        const tileNode = face(shown || group.type !== "暗槓" ? code : null);
        if (group.type === "吃" && group.claimed && idx === 1) tileNode.classList.add("last-out");
        meld.append(tileNode);
      }
      rack.append(meld);
    }
    const river = el("div", "river");
    river.append(el("span", "river-label", "牌河"));
    for (const [i, tile] of player.river.entries()) {
      const piece = face(tile);
      if (game.last?.from === seat && !game.last.upgrade && i === player.river.length - 1) {
        piece.classList.add("last-out");
      }
      river.append(piece);
    }
    if (!player.river.length) river.append(el("span", "empty-river", "尚未出牌"));
    if (player.flowers.length) {
      const fl = el("span", "flowers");
      fl.append(el("span", "", "花"));
      for (const f of player.flowers) fl.append(face(f));
      river.append(fl);
    }
    body.append(rack, river);
    row.append(badge, body);
    return row;
  }

  function titleOf(event) {
    const masked = !revealed && event.actor && ["摸進","補進","暗槓"].includes(event.action);
    return seats[event.actor] + " " + event.action + (event.tile && !masked ? " " + name(event.tile) : "");
  }

  function stepDetail(game) {
    const e = game.event;
    if (!revealed && e.actor && game.phase !== "end") return "";
    return e.detail;
  }

  function renderHistory() {
    const list = el("div", "events");
    for (let i = cursor; i >= 0; i--) {
      const step = history[i];
      const entry = button("", "record", () => seek(i));
      entry.append(el("span","event-no",String(i).padStart(2, "0")));
      const copy = el("div");
      copy.append(el("strong", "", titleOf(step.event)));
      const detail = stepDetail(step);
      if (detail) copy.append(el("small","",detail));
      entry.append(copy);
      list.append(entry);
    }
    return list;
  }

  function renderAdvice(game) {
    const list = el("div","advice");
    if (!advice.length) {
      list.append(el("p","","輪到你捨牌時，可比較各種打法。"));
      return list;
    }
    list.append(el("p","caption","以自己的手牌與桌上亮牌估算，未見張數包含他家手牌。"));
    for (const row of advice) {
      const index = game.players[0].hand.indexOf(row.tile);
      const item = button("", "estimate", () => submitTile(index));
      item.disabled = playing;
      item.setAttribute("aria-pressed", String(game.players[0].hand[selected] === row.tile));
      const title = el("div");
      title.append(face(row.tile),el("strong","",progress(row.steps)),el("span","",row.total + " 張未見"));
      item.append(title);
      const line = row.useful.map(({tile,left}) => name(tile) + "×" + left).join("、");
      item.append(el("small", "", line || "無未見進張"));
      if (revealed) {
        const next = Table.advance(game, row.tile, pending);
        const bot = Table.decision(next).bot;
        const outcome = bot ? seats[bot.seat] + "會" + bot.type :
          Table.remaining(game) ? "無人接牌，下家摸牌" : "無人胡牌，流局";
        item.append(el("small","effect",outcome));
      }
      list.append(item);
    }
    return list;
  }

  function stop() {
    clearTimeout(timer);
    playing = false;
  }

  function seek(index) {
    stop();
    cursor = Math.min(history.length - 1, Math.max(0, index));
    selected = -1;
    render();
  }

  function previousChoice() {
    for (let i = cursor - 1; i >= 0; i--) {
      if (["claim","play"].includes(Table.decision(history[i]).kind)) return i;
    }
    return -1;
  }

  function apply(command) {
    const next = Table.advance(current(), command, pending);
    if (cursor + 1 < history.length) {
      const past = history[cursor + 1];
      if (branch && cursor < branch.at) branch = null;
      if (past.event.action === "打出" && next.event.action === "打出" && past.event.tile !== next.event.tile) {
        branch = {at:cursor, past:history.slice(cursor + 1)};
      }
      history.length = cursor + 1;
    }
    history.push(next);
    cursor++;
    selected = -1;
    report = "history";
    pending = Table.decision(next);
  }

  function move(command) {
    stop();
    apply(command);
    playing = pending.kind === "auto";
    render();
  }

  function tick() {
    if (cursor + 1 < history.length) {
      cursor++;
      pending = Table.decision(current());
      selected = -1;
    } else if (pending.kind === "auto") {
      apply();
    } else {
      stop();
      render();
      return;
    }
    if (pending.kind !== "auto") stop();
    render();
  }

  function skip() {
    stop();
    do {
      if (cursor + 1 < history.length) {
        cursor++;
        pending = Table.decision(current());
        selected = -1;
      } else if (pending.kind === "auto") apply();
      else break;
    } while (pending.kind === "auto");
    render();
  }

  function switchBranch() {
    const old = history.slice(branch.at + 1);
    history = [...history.slice(0, branch.at + 1), ...branch.past];
    branch.past = old;
    seek(history.length - 1);
  }

  function barFor(game) {
    const bar = $("moveBar");
    const text = el("div","prompt");
    const actions = el("div","decide");
    const btn = (label, fn, primary = false) => button(label, "desk-btn" + (primary ? " hot" : ""), fn);
    const choice = game.players[0].hand[selected];
    text.setAttribute("aria-live", "polite");
    if (pending.kind === "end") {
      text.append(el("strong","", game.event.action === "流局" ? "流局" : titleOf(game.event)),
        el("span","",game.event.detail));
      actions.append(btn("重打本局", () => reset(gameSeed), true),btn("下一局", random));
    } else if (pending.kind === "play" && !playing) {
      const row = advice.find(x => x.tile === choice);
      const hint = cursor === initial && revealed ? Table.rounds[$("deal").value]?.[1] : "";
      text.append(el("strong","", row ? "打" + name(choice) + "後 · " + progress(row.steps) +
        " · 有效未見 " + row.total + " 張" : "輪到你出牌"));
      if (row) text.append(el("span","", row.useful.map(({tile,left}) => name(tile)+"×"+left).join("、") || "無未見進張"));
      else text.append(el("span","", hint || (game.players[0].passed ? "過水中，打牌後解除。" : "東家 · " + game.players[0].hand.length + " 張暗手")));
      pending.options.forEach((option,i) => actions.append(btn(option.type + (option.tile ? name(option.tile) : ""), () => move(i))));
      const commit = btn(choice ? "打出" + name(choice) : "出牌", () => move(choice), true);
      commit.disabled = !choice;
      actions.append(commit);
    } else if (pending.kind === "claim" && !playing) {
      text.append(el("strong","",titleOf(game.event)), el("span","","輪到你回應"));
      pending.options.forEach((option,i) => {
        const withTiles = option.type === "吃" ? " " + option.take.map(name).join("、") : "";
        actions.append(btn(option.type + withTiles, () => move(i), true));
      });
      actions.append(btn("過", () => move("pass")));
    } else {
      text.append(el("strong","",titleOf(game.event)), el("span","",stepDetail(game)));
      actions.append(btn(playing ? "暫停" : "繼續", togglePlay), btn("到我決策",skip,true));
    }
    bar.replaceChildren(text, actions);
    if (branch && cursor > branch.at && !playing) {
      bar.append(btn("切回打" + name(branch.past[0].event.tile) + "的牌路", switchBranch));
    }
  }

  function render() {
    clearTimeout(timer);
    const game = current();
    pending = Table.decision(game);
    advice = pending.kind === "play" ? Table.choices(game,0) : [];
    $("remaining").textContent = "可摸 " + Table.remaining(game) + " 張";
    $("players").replaceChildren(...[2,3,1,0].map(seat => seatRow(game, seat)));
    barFor(game);
    $("reveal").setAttribute("aria-pressed",String(revealed));
    $("conceal").setAttribute("aria-pressed",String(!revealed));
    $("historyTab").setAttribute("aria-pressed",String(report === "history"));
    $("analysisTab").setAttribute("aria-pressed",String(report === "analysis"));
    $("reportBody").replaceChildren(report === "history" ? renderHistory() : renderAdvice(game));
    $("reportBody").scrollTop = 0;
    $("undo").disabled = previousChoice() < 0;
    $("back").disabled = cursor === 0;
    const canAdvance = cursor < history.length - 1 || pending.kind === "auto";
    $("next").disabled = $("forward").disabled = !canAdvance;
    $("play").disabled = !canAdvance && !playing;
    $("play").replaceChildren(icon(playing ? "Pause" : "Play"));
    $("play").title = playing ? "暫停" : "播放";
    $("play").setAttribute("aria-label",$("play").title);
    $("scrub").max = history.length - 1;
    $("scrub").value = cursor;
    $("step").textContent = cursor + " / " + (history.length - 1);
    if (playing) timer = setTimeout(tick, 1150);
  }

  function reset(seed) {
    stop();
    gameSeed = seed;
    branch = null;
    history = Table.opening(seed, $("deal").value !== "0");
    cursor = history.length - 1;
    selected = -1;
    report = "history";
    initial = cursor;
    render();
  }

  function random() {
    $("deal").value = "0";
    reset(Math.floor(Math.random() * 4294967296));
  }

  function togglePlay() {
    if (playing) stop();
    else playing = true;
    render();
  }

  for (const [id, key, handler] of [
    ["restart","RotateCcw",() => reset(gameSeed)],
    ["random","Dices",random],
    ["house","CircleHelp",() => { stop(); render(); $("tableRules").showModal(); }],
    ["undo","Undo2",() => seek(previousChoice())],
    ["back","ChevronLeft",() => seek(cursor - 1)],
    ["next","ChevronRight",() => {stop(); tick();}],
    ["forward","SkipForward",skip],
    ["play","Play",togglePlay]
  ]) {
    $(id).replaceChildren(icon(key));
    $(id).addEventListener("click",handler);
  }
  $("reveal").prepend(icon("Eye"));
  $("conceal").prepend(icon("EyeOff"));
  $("reveal").addEventListener("click", () => {revealed = true; render();});
  $("conceal").addEventListener("click", () => {revealed = false; render();});
  $("historyTab").addEventListener("click", () => {report = "history"; render();});
  $("analysisTab").addEventListener("click", () => {report = "analysis"; render();});
  $("deal").addEventListener("change", () => $("deal").value === "0" ? random() : reset(Number($("deal").value)));
  $("scrub").addEventListener("input", () => seek(Number($("scrub").value)));
  for (const tab of document.querySelectorAll("[data-mode]")) {
    tab.addEventListener("click", () => {if (board.hidden) {stop();render();}});
  }
  board.addEventListener("study", event => {
    $("deal").value = String(event.detail);
    revealed = true;
    reset(event.detail);
    board.scrollIntoView({block:"start"});
  });
  reset(Number($("deal").value));
  return {example:game => [2,3,1,0].map(seat => seatRow(game, seat, true))};
})();
