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

function botAction(game, seat) {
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
    return choice;
  }
  const kong = options.find(option => ["closed", "add"].includes(option.kind));
  if (kong) return kong.id;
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
    return {tile, score: waits * 100 - keep};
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
