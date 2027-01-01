"use strict";

// Four seats in play order, with the human in the dealer's seat.
const Table = (() => {
  const seats = ["自己", "下家", "對家", "上家"];
  const winds = ["東", "南", "西", "北"];
  const flowers = [..."春夏秋冬梅蘭竹菊"];
  const order = [...tileCodes, ...flowers];
  const analyzer = new Tools.RuleSet("Taiwan");
  const honors = "ESWNBGR";
  const rank = tile => order.indexOf(tile);
  const sort = hand => hand.sort((a, b) => rank(a) - rank(b));
  const name = tile => flowers.includes(tile) ? tile : tileName(tile);
  const count = (hand, tile) => hand.filter(t => t === tile).length;
  const convert = tiles => Tools.tilesToHand(tiles.map(t =>
    t.length === 1 ? (honors.indexOf(t) + 1) + "z" : t
  ));
  const decode = t => t[1] === "z" ? honors[t[0] - 1] : t;
  const distance = hand => analyzer.calShanten(convert(hand));
  const remaining = game => Math.max(0, game.wall.length - 16);
  const progress = n => n === 0 ? "聽牌" : n < 0 ? "胡牌" : n + " 進聽";

  function remove(hand, tile) {
    const index = hand.indexOf(tile);
    if (index < 0) throw new Error("Tile unavailable: " + tile);
    hand.splice(index, 1);
  }

  function start(seed) {
    let random = seed >>> 0;
    const wall = [...tileCodes, ...tileCodes, ...tileCodes, ...tileCodes, ...flowers];
    for (let i = wall.length - 1; i > 0; i--) {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((random / 4294967296) * (i + 1));
      [wall[i], wall[j]] = [wall[j], wall[i]];
    }
    const players = seats.map(() => ({hand:[], river:[], groups:[], flowers:[], passed:false}));
    for (let round = 0; round < 4; round++) {
      for (const player of players) player.hand.push(...wall.splice(0, 4));
    }
    players[0].hand.push(wall.shift());
    for (const player of players) {
      while (player.hand.some(t => flowers.includes(t))) {
        const index = player.hand.findIndex(t => flowers.includes(t));
        player.flowers.push(player.hand[index]);
        player.hand[index] = wall.pop();
      }
      sort(player.hand);
    }
    return {seed, players, wall, turn:0, phase:"discard", last:null, blocked:[], drawn:null,
      event:{actor:0, action:"起手", detail:"東家坐莊，補花完成。"}};
  }

  function validWin(player, tile) {
    if (player.passed) return false;
    const hand = tile ? [...player.hand, tile] : player.hand;
    return hand.length === 3 * (5 - player.groups.length) + 2 &&
      completesHand(tileCounts(hand), 5 - player.groups.length);
  }

  function visible(game, seat) {
    return game.players.flatMap((p, i) => [
      ...p.river, ...p.groups.flatMap(group => group.type === "暗槓" && seat !== i ? [] : group.tiles),
      ...(seat === i ? p.hand : [])
    ]);
  }

  // All estimates use only this player's tiles and public information.
  function metrics(hand, known) {
    const result = analyzer.calUkeire(convert(hand));
    const useful = Object.keys(result.ukeire).map(decode)
      .map(tile => ({tile, left:4 - count(known, tile)}))
      .filter(entry => entry.left > 0);
    return {steps:result.shanten, useful, total:useful.reduce((sum, entry) => sum + entry.left, 0)};
  }

  function choices(game, seat, hand = game.players[seat].hand, blocked = game.blocked, known = visible(game, seat)) {
    const rows = [];
    for (const tile of new Set(hand)) {
      if (blocked.includes(tile)) continue;
      const rest = hand.slice();
      remove(rest, tile);
      rows.push({tile, ...metrics(rest, known)});
    }
    return rows.sort((a, b) => a.steps - b.steps || b.total - a.total ||
      count(known, b.tile) - count(known, a.tile) || rank(b.tile) - rank(a.tile));
  }

  function reactions(game, seat) {
    const {from, tile, upgrade} = game.last;
    if (from === seat) return [];
    const player = game.players[seat];
    const list = [];
    if (validWin(player, tile)) list.push({seat, type:"胡", priority:3});
    if (upgrade || !remaining(game)) return list;
    const copies = count(player.hand, tile);
    if (copies === 3) list.push({seat, type:"明槓", take:[tile,tile,tile], priority:2});
    if (copies >= 2) list.push({seat, type:"碰", take:[tile,tile], priority:2});
    if ((from + 1) % 4 === seat && tile.length === 2) {
      const n = Number(tile[0]);
      for (let low = Math.max(1, n - 2); low <= Math.min(n, 7); low++) {
        const take = [low, low+1, low+2].filter(i => i !== n).map(i => i + tile[1]);
        if (take.every(t => player.hand.includes(t))) list.push({seat, type:"吃", take, priority:1});
      }
    }
    // Do not offer calls with no legal follow-up discard.
    return list.filter(action => {
      if (!action.take || action.type === "明槓") return true;
      const rest = player.hand.slice();
      action.take.forEach(t => remove(rest, t));
      return rest.some(t => t !== tile);
    });
  }

  function botResponse(game, seat, actions) {
    if (!actions.length) return null;
    if (actions[0].type === "胡") return actions[0];
    const hand = game.players[seat].hand;
    const known = visible(game, seat);
    const before = metrics(hand, known);
    let best;
    for (const option of actions) {
      const rest = hand.slice();
      option.take.forEach(t => remove(rest, t));
      const after = option.type === "明槓" ? metrics(rest, known) :
        choices(game, seat, rest, [game.last.tile], known)[0];
      if (!after) continue;
      const gain = 1000 * (before.steps - after.steps) + after.total - before.total;
      if (gain > (option.type === "明槓" ? -1 : 2) && (!best || gain > best.gain)) {
        best = {...option, gain, detail:progress(before.steps) + " → " + progress(after.steps) +
          "，有效未見 " + before.total + " → " + after.total + " 張。"};
      }
    }
    return best;
  }

  function resolution(game) {
    const bots = [];
    let personal = [];
    for (let step = 1; step < 4; step++) {
      const seat = (game.last.from + step) % 4;
      const actions = reactions(game, seat);
      if (seat === 0) personal = actions;
      else {
        const response = botResponse(game, seat, actions);
        if (response) bots.push(response);
      }
    }
    const bot = bots.sort((a,b) => b.priority - a.priority)[0];
    const position = seat => (seat + 4 - game.last.from) % 4;
    const options = personal.filter(action => !bot || action.priority > bot.priority ||
      (action.priority === bot.priority && position(0) < position(bot.seat)));
    return {bot, options};
  }

  function selfOptions(game) {
    const seat = game.turn;
    const player = game.players[seat];
    const options = [];
    if (validWin(player)) options.push({type:"自摸", seat});
    if (game.blocked.length || !remaining(game)) return options;
    for (const tile of new Set(player.hand)) {
      if (count(player.hand, tile) === 4) options.push({seat, type:"暗槓", tile});
      if (player.groups.some(g => g.type === "碰" && g.tiles[0] === tile)) {
        options.push({seat, type:"加槓", tile});
      }
    }
    return options;
  }

  function finish(game, actor, action, tile, detail) {
    game.phase = "end";
    game.turn = actor;
    game.event = {actor, action, tile, detail};
  }

  function draw(game, tail) {
    const seat = game.turn;
    const p = game.players[seat];
    if (!remaining(game)) {
      finish(game, seat, "流局", null, "牌尾保留 16 張。");
      return;
    }
    const tile = tail ? game.wall.pop() : game.wall.shift();
    if (flowers.includes(tile)) {
      p.flowers.push(tile);
      game.phase = "replace";
      game.event = {actor:seat, action:"亮花", tile, detail:"花牌移到桌面，接著從牌尾補牌。"};
      return;
    }
    p.hand.push(tile);
    game.drawn = tile;
    game.phase = "discard";
    game.event = {actor:seat, action:tail ? "補進" : "摸進", tile, detail:tail ? "從牌尾補牌。" : "從牌牆前端摸牌。"};
  }

  function discard(game, tile, detail) {
    const seat = game.turn;
    const p = game.players[seat];
    remove(p.hand, tile);
    sort(p.hand);
    p.river.push(tile);
    p.passed = false;
    game.last = {from:seat, tile};
    game.phase = "response";
    game.blocked = [];
    game.drawn = null;
    game.event = {actor:seat, action:"打出", tile, detail};
  }

  function resolve(game, response) {
    const {from, tile, upgrade} = game.last;
    game.last = null;
    if (response?.type === "胡") {
      const winner = game.players[response.seat];
      if (!upgrade) game.players[from].river.pop();
      winner.hand.push(tile);
      finish(game, response.seat, upgrade ? "搶槓胡" : "胡牌", tile, seats[from] + "放槍，五組面子加一對將眼。");
      return;
    }
    if (upgrade) {
      const group = game.players[from].groups.find(g => g.type === "碰" && g.tiles[0] === tile);
      group.tiles.push(tile);
      group.type = "加槓";
      game.event = {actor:from, action:"加槓", tile, detail:"無人搶槓，接著補牌。"};
      game.phase = "replace";
      return;
    }
    if (!response) {
      game.turn = (from + 1) % 4;
      draw(game, false);
      return;
    }
    const {seat, type, take, detail} = response;
    const player = game.players[seat];
    game.players[from].river.pop();
    take.forEach(t => remove(player.hand, t));
    player.groups.push({type, tiles:sort([...take, tile]), from, ...(type === "吃" ? {claimed: tile} : {})});
    game.turn = seat;
    game.phase = type === "明槓" ? "replace" : "discard";
    game.blocked = type === "明槓" ? [] : [tile];
    const line = type === "明槓" ? "牌尾補牌。" : "跳過摸牌，直接出牌。";
    const tiles = take.map(name).join("、");
    game.event = {actor:seat, action:type, tile, detail:"用" + tiles + "接" + (from ? seats[from] : "你") + "的牌。" + (detail || line)};
  }

  function declare(game, option) {
    const {seat, tile, type} = option;
    const player = game.players[seat];
    if (type === "自摸") {
      finish(game, seat, type, game.drawn, "五組面子加一對將眼。");
      return;
    }
    game.drawn = null;
    if (type === "暗槓") {
      player.hand = player.hand.filter(t => t !== tile);
      player.groups.push({type, tiles:Array(4).fill(tile)});
      game.phase = "replace";
      game.event = {actor:seat, action:type, tile, detail:"牌尾補牌。"};
    } else {
      remove(player.hand, tile);
      game.last = {from:seat, tile, upgrade:true};
      game.phase = "response";
      game.event = {actor:seat, action:"申請加槓", tile, detail:"其他家可搶槓。"};
    }
    sort(player.hand);
  }

  // A command applies to one snapshot. No draws are rerolled when a branch is replayed.
  function decision(game) {
    if (game.phase === "end") return {kind:"end"};
    if (game.phase === "replace") return {kind:"auto"};
    if (game.phase === "response") {
      const {options, bot} = resolution(game);
      return {kind:options.length ? "claim" : "auto", options, bot};
    }
    return {kind:game.turn === 0 ? "play" : "auto", options:selfOptions(game)};
  }

  function advance(snapshot, command, pending = decision(snapshot)) {
    const game = structuredClone(snapshot);
    const player = game.players[game.turn];
    if (pending.kind === "end") throw new Error("Round ended");
    if (game.phase === "replace") draw(game, true);
    else if (game.phase === "response") {
      const pick = pending.options[command];
      if (pending.kind === "claim" && !pick && command !== "pass") throw new Error("Choose a call or pass");
      if (!pick && pending.options.some(action => action.type === "胡")) game.players[0].passed = true;
      resolve(game, pick || pending.bot);
    } else if (game.turn === 0) {
      if (pending.options[command]) declare(game, pending.options[command]);
      else {
        if (command === "自摸" || !player.hand.includes(command) || game.blocked.includes(command)) {
          throw new Error("Invalid discard");
        }
        discard(game, command, "等待其他三家的反應。");
      }
    } else {
      const win = pending.options.find(action => action.type === "自摸");
      if (win) {
        declare(game, win);
        return game;
      }
      const best = choices(game, game.turn)[0];
      const kong = pending.options.find(action => {
        if (!action.tile) return false;
        const rest = player.hand.slice();
        for (let i = action.type === "加槓" ? 1 : 4; i; i--) remove(rest, action.tile);
        return distance(rest) <= best.steps;
      });
      if (kong) declare(game, kong);
      else discard(game, best.tile, "優先縮短到聽牌的距離。打後" + progress(best.steps) + "，有效未見 " + best.total + " 張。");
    }
    return game;
  }

  // Each challenge is reached by normal play from a seeded deal. This keeps replay
  // and live play on the same wall, including calls and replacement draws.
  const rounds = {
    31: [4, "同樣留一進聽，七萬、九索、五索會讓誰先摸牌？"],
    2: [5, "同樣能留一進聽，誰已經在等你的牌？"],
    47: [5, "二筒、八萬、九萬的有效張數相同，哪張能讓三家都不接？"],
    4: [7, "哪張會被開槓？補完牌後誰最先從牆頭摸牌？"],
    62: [5, "八索或九萬，哪一手會讓三副露的對手再靠近聽牌？"],
    8: [6, "四進聽時，拆哪個對子會幫對家聽牌？"],
    42: [5, "哪張會放槍？哪兩張會幫下家吃進聽牌？"],
    64: [7, "同樣剩 20 張有效未見，怎麼避免幫上家碰進聽牌？"],
    25: [3, "打哪張單張風牌，能保留九索這對將眼和一進聽？"]
  };

  function opening(seed, preset = true) {
    const snapshots = [start(seed)];
    if (!preset) return snapshots;
    let turns = rounds[seed][0];
    while (true) {
      const game = snapshots.at(-1);
      const pending = decision(game);
      if (pending.kind === "end" || (pending.kind === "play" && turns === 0)) break;
      let action;
      if (pending.kind === "play") {
        action = choices(game, 0)[0].tile;
        turns--;
      } else if (pending.kind === "claim") action = "pass";
      snapshots.push(advance(game, action, pending));
    }
    return snapshots;
  }

  return {start, opening, rounds, decision, advance, reactions, choices, count, name, seats, winds, flowers,
    remaining, progress, visible, metrics, validWin, distance, sort};
})();
