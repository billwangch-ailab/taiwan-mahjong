function randomInt(limit) {
  const sample = new Uint32Array(1);
  const upper = 0x100000000 - (0x100000000 % limit);
  do { crypto.getRandomValues(sample); } while (sample[0] >= upper);
  return sample[0] % limit;
}

const tiles = [...["m", "p", "s"].flatMap(suit =>
  Array.from({length: 9}, (_, index) => (index + 1) + suit)), ..."ESWNRGB"];
const flowers = Array.from({length: 8}, (_, index) => "F" + (index + 1));
const tileIndex = new Map(tiles.map((tile, index) => [tile, index]));
const nextSeat = (seat, distance = 1) => (seat + distance) % 4;
const count = (hand, tile) => hand.filter(candidate => candidate === tile).length;
const reserve = 16;
const responseTime = 12_000;

function shuffledWall() {
  const wall = [...tiles.flatMap(tile => [tile, tile, tile, tile]), ...flowers];
  for (let index = wall.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [wall[index], wall[other]] = [wall[other], wall[index]];
  }
  return wall;
}

function canHu(hand, openMelds) {
  const groups = 5 - openMelds;
  if (hand.length !== groups * 3 + 2) return false;
  const amounts = Array(34).fill(0);
  for (const tile of hand) amounts[tileIndex.get(tile)]++;

  function complete() {
    const first = amounts.findIndex(amount => amount > 0);
    if (first === -1) return true;
    if (amounts[first] >= 3) {
      amounts[first] -= 3;
      const result = complete();
      amounts[first] += 3;
      if (result) return true;
    }
    if (first < 27 && first % 9 < 7 && amounts[first + 1] && amounts[first + 2]) {
      for (let index = first; index < first + 3; index++) amounts[index]--;
      const result = complete();
      for (let index = first; index < first + 3; index++) amounts[index]++;
      return result;
    }
    return false;
  }

  return amounts.some((amount, index) => {
    if (amount < 2) return false;
    amounts[index] -= 2;
    const result = complete();
    amounts[index] += 2;
    return result;
  });
}

class Mahjong {
  constructor(onChange) {
    this.onChange = onChange;
    this.step = 0;
    this.round = 0;
    this.phase = "lobby";
  }

  start(wall = shuffledWall()) {
    this.round++;
    this.wall = [...wall];
    this.players = Array.from({length: 4}, () => ({hand: [], river: [], melds: [], flowers: []}));
    this.dealer = (this.round - 1) % 4;
    this.turn = this.dealer;
    this.pending = null;
    this.result = null;
    for (let index = 0; index < 16; index++) {
      for (let seat = 0; seat < 4; seat++) this.take(nextSeat(this.dealer, seat));
    }
    this.drawn = this.take(this.dealer);
    this.advance("discard");
  }

  advance(phase) {
    this.phase = phase;
    this.step++;
  }

  take(seat, replacement = false) {
    while (this.wall.length > reserve) {
      const tile = replacement ? this.wall.pop() : this.wall.shift();
      if (!tile.startsWith("F")) {
        this.players[seat].hand.push(tile);
        return tile;
      }
      this.players[seat].flowers.push(tile);
      replacement = true;
    }
    return null;
  }

  draw(seat, replacement = false) {
    this.turn = seat;
    this.drawn = this.take(seat, replacement);
    if (!this.drawn) {
      this.end({kind: "draw"});
      return;
    }
    this.advance("discard");
  }

  discardOptions(seat) {
    const player = this.players[seat];
    const options = [];
    if (this.drawn && canHu(player.hand, player.melds.length)) options.push({id: "hu", kind: "hu"});
    if (this.wall.length <= reserve) return options;
    for (const tile of new Set(player.hand)) {
      if (count(player.hand, tile) === 4) options.push({id: "closed:" + tile, kind: "closed", tiles: [tile]});
    }
    for (const meld of player.melds) {
      if (meld.kind === "pong" && player.hand.includes(meld.tiles[0])) {
        options.push({id: "add:" + meld.tiles[0], kind: "add", tiles: [meld.tiles[0]]});
      }
    }
    return options;
  }

  reactionOptions(seat, from, tile, rob) {
    if (seat === from) return [];
    const player = this.players[seat];
    const options = [];
    if (canHu([...player.hand, tile], player.melds.length)) options.push({id: "hu", kind: "hu"});
    if (rob) return options;
    const same = count(player.hand, tile);
    if (same >= 2) options.push({id: "pong", kind: "pong", tiles: [tile, tile, tile]});
    if (same === 3 && this.wall.length > reserve) options.push({id: "kong", kind: "kong", tiles: [tile, tile, tile, tile]});
    const index = tileIndex.get(tile);
    if (seat === nextSeat(from) && index < 27) {
      const offset = index % 9;
      for (let first = Math.max(0, offset - 2); first <= Math.min(offset, 6); first++) {
        const sequence = tiles.slice(index - offset + first, index - offset + first + 3);
        const used = sequence.filter(candidate => candidate !== tile);
        if (used.every(candidate => player.hand.includes(candidate))) {
          options.push({id: "chi:" + used.join(","), kind: "chi", used, tiles: sequence});
        }
      }
    }
    return options;
  }

  beginReaction(from, tile, rob = false) {
    const options = this.players.map((_, seat) => this.reactionOptions(seat, from, tile, rob));
    this.pending = {from, tile, rob, options, choices: new Map(), deadline: Date.now() + responseTime};
    this.advance("respond");
    if (!options.some(list => list.length)) {
      this.resolveReaction();
      return;
    }
    if (this.onChange) {
      this.timer = setTimeout(() => {
        this.resolveReaction();
        this.onChange();
      }, responseTime);
      this.timer.unref();
    }
  }

  resolveReaction() {
    clearTimeout(this.timer);
    const {from, tile, rob, choices} = this.pending;
    this.pending = null;
    const priority = {hu: 3, kong: 2, pong: 2, chi: 1};
    const distance = seat => (seat - from + 4) % 4;
    const claims = [...choices].filter(([, option]) => option).sort(([seatA, a], [seatB, b]) =>
      priority[b.kind] - priority[a.kind] || distance(seatA) - distance(seatB));
    if (claims.length === 0) {
      if (rob) {
        const player = this.players[from];
        const meld = player.melds.find(candidate => candidate.kind === "pong" && candidate.tiles[0] === tile);
        this.remove(player.hand, tile);
        meld.kind = "add";
        meld.tiles.push(tile);
        this.draw(from, true);
      } else {
        this.draw(nextSeat(from));
      }
      return;
    }
    const [[seat, claim]] = claims;
    if (claim.kind === "hu") {
      this.end({kind: rob ? "rob" : "discard", winner: seat, from, tile});
      return;
    }
    this.players[from].river.pop();
    const player = this.players[seat];
    const used = claim.used ?? claim.tiles.slice(1);
    for (const candidate of used) this.remove(player.hand, candidate);
    player.melds.push({kind: claim.kind, tiles: claim.tiles, from});
    if (claim.kind === "kong") {
      this.draw(seat, true);
      return;
    }
    this.turn = seat;
    this.drawn = null;
    this.advance("discard");
  }

  remove(hand, tile) {
    hand.splice(hand.indexOf(tile), 1);
  }

  end(result) {
    this.result = result;
    this.advance("finished");
  }

  choicesFor(seat) {
    if (this.phase === "discard" && this.turn === seat) return this.discardOptions(seat);
    if (this.phase !== "respond" || this.pending.choices.has(seat)) return [];
    const options = this.pending.options[seat];
    return options.length ? [...options, {id: "pass", kind: "pass"}] : [];
  }

  act(seat, action, step) {
    if (step !== this.step) return false;
    if (this.phase === "respond") {
      const choice = this.choicesFor(seat).find(option => option.id === action);
      if (!choice) return false;
      this.pending.choices.set(seat, choice.kind === "pass" ? null : choice);
      if (this.pending.options.every((options, index) => !options.length || this.pending.choices.has(index))) {
        this.resolveReaction();
      }
      return true;
    }
    if (this.phase !== "discard" || this.turn !== seat || typeof action !== "string") return false;
    const player = this.players[seat];
    if (action.startsWith("discard:")) {
      const tile = action.slice(8);
      if (!player.hand.includes(tile)) return false;
      this.remove(player.hand, tile);
      player.river.push(tile);
      this.drawn = null;
      this.beginReaction(seat, tile);
      return true;
    }

    const choice = this.discardOptions(seat).find(option => option.id === action);
    if (!choice) return false;
    if (choice.kind === "hu") {
      this.end({kind: "self", winner: seat, tile: this.drawn});
    } else if (choice.kind === "closed") {
      const [tile] = choice.tiles;
      for (let index = 0; index < 4; index++) this.remove(player.hand, tile);
      player.melds.push({kind: "closed", tiles: [tile, tile, tile, tile]});
      this.draw(seat, true);
    } else {
      this.drawn = null;
      this.beginReaction(seat, choice.tiles[0], true);
    }
    return true;
  }

  view(seat) {
    if (this.phase === "lobby") return {phase: this.phase, step: this.step};
    const {phase, step, round, turn, dealer, result} = this;
    const players = this.players.map((player, index) => ({
      count: player.hand.length,
      river: player.river,
      flowers: player.flowers,
      melds: player.melds.map(meld => meld.kind === "closed" && index !== seat && phase !== "finished"
        ? {kind: "closed", tiles: [null, null, null, null]} : meld)
    }));
    const hand = [...this.players[seat].hand].sort((a, b) => tileIndex.get(a) - tileIndex.get(b));
    const drawn = turn === seat && phase === "discard" ? this.drawn : null;
    if (drawn) {
      this.remove(hand, drawn);
      hand.push(drawn);
    }
    const reaction = this.pending && {
      from: this.pending.from, tile: this.pending.tile, rob: this.pending.rob, deadline: this.pending.deadline
    };
    const winningHand = result?.winner !== undefined
      ? [...this.players[result.winner].hand, ...(result.from === undefined ? [] : [result.tile])]
          .sort((a, b) => tileIndex.get(a) - tileIndex.get(b)) : null;
    return {phase, step, round, turn, dealer, result, players, hand, drawn, reaction, winningHand,
      options: this.choicesFor(seat), remaining: Math.max(0, this.wall.length - reserve)};
  }
}

function liveWaits(hand, open, visible) {
  let remaining = 0;
  for (const tile of tiles) {
    const unseen = 4 - (visible.get(tile) || 0);
    if (unseen > 0 && canHu([...hand, tile], open)) remaining += unseen;
  }
  return remaining;
}

function shantenCounts(amounts, needMelds) {
  let best = 0;
  const maxUseful = needMelds * 2 + 1;

  function scan(index, melds, taatsu, hasPair) {
    if (best >= maxUseful) return;
    while (index < 34 && amounts[index] === 0) index++;
    if (index === 34) {
      const score = melds * 2 + Math.min(taatsu, needMelds - melds) + (hasPair ? 1 : 0);
      if (score > best) best = score;
      return;
    }
    let rem = 0;
    for (let k = index; k < 34; k++) rem += amounts[k];
    const maxAddMelds = Math.min(needMelds - melds, Math.floor(rem / 3));
    const maxAddTaatsu = Math.min(needMelds - melds - maxAddMelds, taatsu + Math.floor((rem - maxAddMelds * 3) / 2));
    const upper = (melds + maxAddMelds) * 2 + maxAddTaatsu + 1;
    if (upper <= best) return;

    const c = amounts[index];
    if (c >= 3 && melds < needMelds) {
      amounts[index] -= 3;
      scan(index, melds + 1, taatsu, hasPair);
      amounts[index] += 3;
    }
    if (index < 27 && index % 9 < 7 && amounts[index + 1] > 0 && amounts[index + 2] > 0 && melds < needMelds) {
      amounts[index]--; amounts[index + 1]--; amounts[index + 2]--;
      scan(index, melds + 1, taatsu, hasPair);
      amounts[index]++; amounts[index + 1]++; amounts[index + 2]++;
    }
    if (c >= 2) {
      amounts[index] -= 2;
      if (!hasPair) scan(index, melds, taatsu, true);
      if (melds + taatsu < needMelds) scan(index, melds, taatsu + 1, hasPair);
      amounts[index] += 2;
    }
    if (index < 27 && melds + taatsu < needMelds) {
      const col = index % 9;
      if (col < 8 && amounts[index + 1] > 0) {
        amounts[index]--; amounts[index + 1]--;
        scan(index, melds, taatsu + 1, hasPair);
        amounts[index]++; amounts[index + 1]++;
      }
      if (col < 7 && amounts[index + 2] > 0) {
        amounts[index]--; amounts[index + 2]--;
        scan(index, melds, taatsu + 1, hasPair);
        amounts[index]++; amounts[index + 2]++;
      }
    }
    scan(index + 1, melds, taatsu, hasPair);
  }

  scan(0, 0, 0, false);
  return needMelds * 2 - best;
}

function shantenHand(hand, open) {
  const amounts = Array(34).fill(0);
  for (const tile of hand) amounts[tileIndex.get(tile)]++;
  return shantenCounts(amounts, 5 - open);
}

function ukeireFor(hand, open, visible) {
  const needMelds = 5 - open;
  const amounts = Array(34).fill(0);
  for (const tile of hand) amounts[tileIndex.get(tile)]++;
  const dist = shantenCounts(amounts, needMelds);
  if (dist === 0) return {dist: 0, total: liveWaits(hand, open, visible)};
  let total = 0;
  for (let i = 0; i < 34; i++) {
    const unseen = 4 - (visible.get(tiles[i]) || 0);
    if (unseen <= 0) continue;
    amounts[i]++;
    if (shantenCounts(amounts, needMelds) < dist) total += unseen;
    amounts[i]--;
  }
  return {dist, total};
}

function discardSafety(game, seat, tile, visible) {
  const idx = tileIndex.get(tile);
  const seenCount = visible.get(tile) || 0;
  let score = 0;
  if (idx >= 27 && seenCount >= 3) score += 16;
  else if (idx >= 27 && seenCount === 2) score += 6;
  let threatPressure = 0;
  game.players.forEach((other, index) => {
    if (index === seat) return;
    const dangerous = other.melds.length >= 2;
    if (dangerous) threatPressure += other.melds.length;
    if (other.river.includes(tile)) score += dangerous ? 10 : 4;
  });
  const late = game.wall.length - reserve <= 28;
  if ((threatPressure >= 2 || late) && idx < 27) {
    const col = idx % 9;
    if (col === 0 || col === 8) score += 3;
    else if (col >= 2 && col <= 6 && seenCount === 1) score -= 5;
  }
  return {score, danger: threatPressure >= 2 || late};
}

function botAction(game, seat, difficulty = "normal") {
  const level = difficulty === "easy" || difficulty === "hard" ? difficulty : "normal";
  const options = game.choicesFor(seat);
  const hu = options.find(option => option.kind === "hu");
  if (hu) return hu.id;
  const player = game.players[seat];
  if (game.phase !== "respond" && (game.phase !== "discard" || game.turn !== seat)) return undefined;
  if (game.phase === "respond" && !options.length) return undefined;
  const visible = new Map();
  const seen = tile => visible.set(tile, (visible.get(tile) || 0) + 1);
  player.hand.forEach(seen);
  game.players.forEach((other, index) => {
    other.river.forEach(seen);
    other.melds.filter(meld => index === seat || meld.kind !== "closed").forEach(meld => meld.tiles.forEach(seen));
  });
  if (game.phase === "respond") {
    if (level === "hard") {
      const before = ukeireFor(player.hand, player.melds.length, visible);
      let bestScore = -before.dist * 10000 + before.total * 100 + 40;
      let choice = "pass";
      for (const option of options) {
        if (!option.tiles) continue;
        const rest = [...player.hand];
        for (const tile of option.used ?? option.tiles.slice(1)) rest.splice(rest.indexOf(tile), 1);
        if (option.kind === "kong") {
          const afterDist = shantenHand(rest, player.melds.length + 1);
          if (afterDist <= before.dist && before.dist <= 1) {
            const score = -afterDist * 10000 + before.total * 100 + 80;
            if (score > bestScore) { bestScore = score; choice = option.id; }
          }
          continue;
        }
        for (const discard of new Set(rest)) {
          const after = [...rest];
          after.splice(after.indexOf(discard), 1);
          const next = ukeireFor(after, player.melds.length + 1, visible);
          if (next.dist > before.dist) continue;
          if (next.dist === before.dist && (next.dist > 0 || next.total <= before.total)) continue;
          const score = -next.dist * 10000 + next.total * 100 + (option.kind === "pong" ? 20 : 0);
          if (score > bestScore) { bestScore = score; choice = option.id; }
        }
      }
      return choice;
    }
    const current = liveWaits(player.hand, player.melds.length, visible);
    let best = current ? current * 100 : 0;
    let choice = "pass";
    for (const option of options) {
      if (!option.tiles) continue;
      const rest = [...player.hand];
      for (const tile of option.used ?? option.tiles.slice(1)) rest.splice(rest.indexOf(tile), 1);
      const discards = option.kind === "kong" ? [null] : new Set(rest);
      for (const discard of discards) {
        const after = [...rest];
        if (discard) after.splice(after.indexOf(discard), 1);
        const wait = liveWaits(after, player.melds.length + 1, visible);
        const pair = after.some(tile => count(after, tile) >= 2);
        const score = wait * 100 + (pair ? 2 : -1) + (option.kind === "kong" ? 1 : 0);
        if (score > best) { best = score; choice = option.id; }
      }
    }
    if (level === "easy" && choice !== "pass" && best < 100 && randomInt(100) < 65) return "pass";
    return choice;
  }
  const kong = options.find(option => ["closed", "add"].includes(option.kind));
  if (kong) {
    if (level !== "hard") return kong.id;
    const beforeDist = shantenHand(player.hand, player.melds.length);
    const after = [...player.hand];
    const removeCount = kong.kind === "closed" ? 4 : 1;
    for (let i = 0; i < removeCount; i++) after.splice(after.indexOf(kong.tiles[0]), 1);
    if (shantenHand(after, player.melds.length + (kong.kind === "closed" ? 1 : 0)) <= beforeDist) return kong.id;
  }
  if (level === "hard") {
    const candidates = [...new Set(player.hand)].map(tile => {
      const next = player.hand.slice();
      next.splice(next.indexOf(tile), 1);
      const {dist, total} = ukeireFor(next, player.melds.length, visible);
      const {score: safe, danger} = discardSafety(game, seat, tile, visible);
      const defenseWeight = danger && dist >= 2 ? 32 : danger ? 8 : 2;
      const idx = tileIndex.get(tile);
      const terminalBias = idx >= 27 ? 3 : (idx % 9 === 0 || idx % 9 === 8) ? 1 : 0;
      return {tile, score: -dist * 10000 + total * 100 + safe * defenseWeight + terminalBias};
    });
    candidates.sort((a, b) => b.score - a.score);
    return "discard:" + candidates[0].tile;
  }
  const counts = new Map();
  for (const tile of player.hand) counts.set(tile, (counts.get(tile) ?? 0) + 1);
  const candidates = [...counts.keys()].map(tile => {
    const next = player.hand.slice();
    next.splice(next.indexOf(tile), 1);
    const waits = liveWaits(next, player.melds.length, visible);
    let keep = (counts.get(tile) - 1) * 5;
    const index = tileIndex.get(tile);
    if (index < 27) {
      for (const distance of [-2, -1, 1, 2]) {
        if (Math.floor((index + distance) / 9) === Math.floor(index / 9)) {
          keep += (counts.get(tiles[index + distance]) ?? 0) * (Math.abs(distance) === 1 ? 2 : 1);
        }
      }
    }
    const noise = level === "easy" ? randomInt(8) : 0;
    return {tile, score: waits * 100 - keep + noise};
  });
  candidates.sort((a, b) => b.score - a.score);
  return "discard:" + candidates[0].tile;
}

function computerSeats(humanName = "") {
  const names = ["Zack", "Elisa", "Pat", "Niko", "Joy", "麻將之神"].filter(name =>
    name.toLowerCase() !== humanName.normalize("NFKC").trim().toLowerCase());
  return Array.from({length: 3}, () => ({
    name: names.splice(randomInt(names.length), 1)[0], bot: true
  }));
}

module.exports = {Mahjong, canHu, shuffledWall, botAction, randomInt, computerSeats};
