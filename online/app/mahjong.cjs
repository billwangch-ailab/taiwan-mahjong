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
const huResponseTime = 25_000;
const turnTime = 25_000;

function shuffledWall() {
  const wall = [...tiles.flatMap(tile => [tile, tile, tile, tile]), ...flowers];
  // Double-pass unbiased cryptographic Fisher-Yates shuffle
  for (let pass = 0; pass < 2; pass++) {
    for (let index = wall.length - 1; index > 0; index--) {
      const other = randomInt(index + 1);
      [wall[index], wall[other]] = [wall[other], wall[index]];
    }
  }
  return wall;
}

function balanceOpeningFlowers(wall, maxOpening = 3) {
  // Keep 100% of all 144 tiles intact, but prevent 5-8 flowers clumping in the
  // opening 65 tiles so players draw flowers naturally throughout the hand.
  const openingEnd = 65;
  const liveEnd = wall.length - reserve;
  const openingFlowerIdx = [];
  for (let i = 0; i < openingEnd; i++) {
    if (wall[i].startsWith("F")) openingFlowerIdx.push(i);
  }
  if (openingFlowerIdx.length <= maxOpening) return wall;
  const nonFlowerLive = [];
  for (let i = openingEnd; i < liveEnd; i++) {
    if (!wall[i].startsWith("F")) nonFlowerLive.push(i);
  }
  while (openingFlowerIdx.length > maxOpening && nonFlowerLive.length) {
    const pickF = openingFlowerIdx.splice(randomInt(openingFlowerIdx.length), 1)[0];
    const pickL = nonFlowerLive.splice(randomInt(nonFlowerLive.length), 1)[0];
    [wall[pickF], wall[pickL]] = [wall[pickL], wall[pickF]];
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

const windTiles = ["E", "S", "W", "N"];
const windLabels = ["東", "南", "西", "北"];
const dragonInfo = {R: "紅中", G: "青發", B: "白板"};
const baseScore = 100;
const perTaiScore = 20;

function decompositions(hand, needMelds) {
  const amounts = Array(34).fill(0);
  for (const tile of hand) amounts[tileIndex.get(tile)]++;
  const results = [];

  function findMelds(start, acc) {
    if (acc.length === needMelds) {
      if (amounts.every(a => a === 0)) results.push(acc.slice());
      return;
    }
    let first = start;
    while (first < 34 && amounts[first] === 0) first++;
    if (first === 34) return;
    if (amounts[first] >= 3) {
      amounts[first] -= 3;
      acc.push({kind: "triplet", tiles: [tiles[first], tiles[first], tiles[first]], concealed: true});
      findMelds(first, acc);
      acc.pop();
      amounts[first] += 3;
    }
    if (first < 27 && first % 9 < 7 && amounts[first + 1] && amounts[first + 2]) {
      amounts[first]--; amounts[first + 1]--; amounts[first + 2]--;
      acc.push({kind: "seq", tiles: [tiles[first], tiles[first + 1], tiles[first + 2]], concealed: true});
      findMelds(first, acc);
      acc.pop();
      amounts[first]++; amounts[first + 1]++; amounts[first + 2]++;
    }
  }

  const full = [];
  for (let i = 0; i < 34; i++) {
    if (amounts[i] < 2) continue;
    amounts[i] -= 2;
    results.length = 0;
    findMelds(0, []);
    for (const melds of results) full.push({pair: tiles[i], melds});
    amounts[i] += 2;
  }
  return full;
}

function scoreWin(game, winner, kind, winTile, from) {
  const player = game.players[winner];
  const concealedHand = kind === "self" ? [...player.hand] : [...player.hand, winTile];
  const beforeWinHand = [...concealedHand];
  beforeWinHand.splice(beforeWinHand.indexOf(winTile), 1);
  const openMelds = player.melds.map(m => ({
    kind: m.kind === "chi" ? "seq" : "triplet",
    tiles: m.tiles,
    concealed: m.kind === "closed",
    rawKind: m.kind
  }));
  const seatWindIdx = (winner - game.dealer + 4) % 4;
  const roundWindIdx = (game.roundWind ?? 0) % 4;
  const isMenqing = player.melds.every(m => m.kind === "closed");
  const allExposed = player.melds.filter(m => m.kind !== "closed").length === 5;
  const waitCount = tiles.filter(t => canHu([...beforeWinHand, t], player.melds.length)).length;
  const allTileList = [...concealedHand, ...player.melds.flatMap(m => m.tiles)];
  const suits = new Set(allTileList.filter(t => t.length === 2).map(t => t[1]));
  const hasHonors = allTileList.some(t => t.length === 1);
  const hasSeasons = ["F1", "F2", "F3", "F4"].every(f => player.flowers.includes(f));
  const hasGentlemen = ["F5", "F6", "F7", "F8"].every(f => player.flowers.includes(f));
  const ownFlowers = [`F${seatWindIdx + 1}`, `F${seatWindIdx + 5}`];

  const decomps = decompositions(concealedHand, 5 - player.melds.length);
  let best = null;

  for (const dec of decomps.length ? decomps : [{pair: winTile, melds: []}]) {
    const items = [];
    const add = (label, tai) => { if (tai > 0) items.push({label, tai}); };
    const allMelds = [...openMelds, ...dec.melds];
    const triplets = allMelds.filter(m => m.kind === "triplet");

    // Win method
    if (isMenqing && kind === "self") add("門清自摸", 3);
    else if (isMenqing) add("門清", 1);
    else if (kind === "self") add("自摸", 1);
    if (kind === "rob") add("搶槓胡", 1);
    if (kind === "self" && game.lastReplacement) add("槓上開花", 1);
    if (kind === "self" && game.wall.length <= reserve) add("海底撈月", 1);
    if (allExposed && kind !== "self") add("全求人", 2);

    // Flowers
    if (hasSeasons) add("花槓（四季）", 2);
    if (hasGentlemen) add("花槓（四君子）", 2);
    if (!hasSeasons && player.flowers.includes(ownFlowers[0])) add("正花", 1);
    if (!hasGentlemen && player.flowers.includes(ownFlowers[1])) add("正花", 1);

    // Dragons
    const dragonTriplets = triplets.filter(m => "RGB".includes(m.tiles[0]));
    const dragonPair = "RGB".includes(dec.pair);
    if (dragonTriplets.length === 3) add("大三元", 8);
    else if (dragonTriplets.length === 2 && dragonPair) add("小三元", 4);
    else {
      for (const m of dragonTriplets) add(dragonInfo[m.tiles[0]], 1);
    }

    // Winds
    const windTriplets = triplets.filter(m => windTiles.includes(m.tiles[0]));
    const windPair = windTiles.includes(dec.pair);
    if (windTriplets.length === 4) add("大四喜", 16);
    else if (windTriplets.length === 3 && windPair) add("小四喜", 8);
    else {
      const rw = windTiles[roundWindIdx];
      const sw = windTiles[seatWindIdx];
      if (windTriplets.some(m => m.tiles[0] === rw)) add(windLabels[roundWindIdx] + "風圈", 1);
      if (windTriplets.some(m => m.tiles[0] === sw)) add(windLabels[seatWindIdx] + "門風", 1);
    }

    // Suit patterns
    if (!suits.size && hasHonors) add("字一色", 8);
    else if (suits.size === 1 && !hasHonors) add("清一色", 8);
    else if (suits.size === 1 && hasHonors) add("混一色", 4);

    // Triplet / concealed triplet patterns
    if (triplets.length === 5) add("碰碰胡", 4);
    let concealedTrips = allMelds.filter(m => m.kind === "triplet" && m.concealed).length;
    if (kind !== "self" && dec.melds.some(m => m.kind === "triplet" && m.tiles[0] === winTile) &&
        !dec.melds.some(m => m.kind === "seq" && m.tiles.includes(winTile)) && dec.pair !== winTile) {
      concealedTrips = Math.max(0, concealedTrips - 1);
    }
    if (concealedTrips === 5) add("五暗刻", 8);
    else if (concealedTrips === 4) add("四暗刻", 5);
    else if (concealedTrips === 3) add("三暗刻", 2);

    // Pinghu (all sequences, no flowers, no honors, discard win, two-sided wait)
    const twoSided = dec.melds.some(m => {
      if (m.kind !== "seq" || !m.tiles.includes(winTile)) return false;
      const r0 = Number(m.tiles[0][0]);
      const rw = Number(winTile[0]);
      if (rw === r0 + 1) return false; // kanchan
      if (rw === r0 && r0 === 7) return false; // 789 waiting 7 is penchan
      if (rw === r0 + 2 && r0 === 1) return false; // 123 waiting 3 is penchan
      return true;
    });
    const isPinghu = kind !== "self" && !player.flowers.length && !hasHonors &&
      triplets.length === 0 && twoSided;
    if (isPinghu) add("平胡", 2);
    else if (waitCount === 1) add("獨聽", 1);

    const baseTai = items.reduce((sum, item) => sum + item.tai, 0);
    if (!best || baseTai > best.baseTai) best = {items, baseTai};
  }

  const streak = game.streak || 0;
  const dealerExtra = 1 + streak * 2;
  const dealerLabel = streak > 0 ? `莊家連${streak}拉${streak}` : "莊家";
  const deltas = [0, 0, 0, 0];
  let displayExtra = 0;

  if (kind === "self") {
    for (let s = 0; s < 4; s++) {
      if (s === winner) continue;
      const extra = (winner === game.dealer || s === game.dealer) ? dealerExtra : 0;
      const pay = baseScore + perTaiScore * (best.baseTai + extra);
      deltas[s] -= pay;
      deltas[winner] += pay;
    }
    displayExtra = winner === game.dealer ? dealerExtra : 0;
  } else {
    const extra = (winner === game.dealer || from === game.dealer) ? dealerExtra : 0;
    const pay = baseScore + perTaiScore * (best.baseTai + extra);
    deltas[from] -= pay;
    deltas[winner] += pay;
    displayExtra = extra;
  }

  const items = [...best.items];
  if (displayExtra > 0) items.push({label: dealerLabel, tai: displayExtra});
  if (!items.length) items.push({label: "底胡", tai: 0});
  const totalTai = best.baseTai + displayExtra;
  const scores = (game.scores || [2000, 2000, 2000, 2000]).map((s, i) => s + deltas[i]);

  return {
    base: baseScore,
    perTai: perTaiScore,
    items,
    baseTai: best.baseTai,
    dealerExtra: displayExtra,
    totalTai,
    deltas,
    scores,
    dealerNote: kind === "self" && winner !== game.dealer ? `${dealerLabel}另加 ${dealerExtra} 台` : ""
  };
}

class Mahjong {
  constructor(onChange) {
    this.onChange = onChange;
    this.step = 0;
    this.round = 0;
    this.phase = "lobby";
    this.dealer = 0;
    this.streak = 0;
    this.roundWind = 0;
    this.scores = [2000, 2000, 2000, 2000];
    this.settlement = null;
    this.lastReplacement = false;
    this.dice = null;
  }

  nextDealerSeat() {
    if (this.phase !== "finished") return this.dealer;
    if (this.result?.kind === "draw" || this.result?.winner === this.dealer) return this.dealer;
    return (this.dealer + 1) % 4;
  }

  start(wall = shuffledWall()) {
    if (!Array.isArray(this.scores)) this.scores = [2000, 2000, 2000, 2000];
    if (this.round === 0) {
      this.dealer = 0;
      this.streak = 0;
      this.roundWind = 0;
    } else if (this.result?.kind === "draw" || this.result?.winner === this.dealer) {
      this.streak = (this.streak || 0) + 1;
    } else {
      this.dealer = (this.dealer + 1) % 4;
      this.streak = 0;
      if (this.dealer === 0) this.roundWind = ((this.roundWind || 0) + 1) % 4;
    }
    this.round++;
    this.dice = [randomInt(6) + 1, randomInt(6) + 1, randomInt(6) + 1];
    // Cut wall by dice sum & avoid clumping all flowers into opening deal
    const cut = (this.dice[0] + this.dice[1] + this.dice[2]) * 2;
    const rawWall = [...wall.slice(cut % wall.length), ...wall.slice(0, cut % wall.length)];
    this.wall = balanceOpeningFlowers(rawWall, 3);
    this.players = Array.from({length: 4}, () => ({hand: [], river: [], melds: [], flowers: []}));
    this.turn = this.dealer;
    this.pending = null;
    this.result = null;
    this.settlement = null;
    this.lastReplacement = false;
    // Authentic Taiwanese 4x4 dealing: 4 tiles per seat x 4 rounds, then opening flower replacement
    for (let batch = 0; batch < 4; batch++) {
      for (let seat = 0; seat < 4; seat++) {
        const who = nextSeat(this.dealer, seat);
        for (let k = 0; k < 4; k++) this.players[who].hand.push(this.wall.shift());
      }
    }
    this.players[this.dealer].hand.push(this.wall.shift());
    // Sequential opening flower replacement (Dealer -> South -> West -> North)
    for (let seat = 0; seat < 4; seat++) {
      const who = nextSeat(this.dealer, seat);
      const hand = this.players[who].hand;
      for (let i = hand.length - 1; i >= 0; i--) {
        if (hand[i].startsWith("F")) {
          this.players[who].flowers.push(hand.splice(i, 1)[0]);
          this.take(who, true);
        }
      }
    }
    this.drawn = this.players[this.dealer].hand.at(-1) ?? null;
    this.advance("discard");
  }

  advance(phase) {
    this.phase = phase;
    this.turnDeadline = phase === "discard" ? Date.now() + turnTime : null;
    this.step++;
  }

  autoTimeout(now = Date.now()) {
    if (this.phase !== "discard" || !this.turnDeadline || now < this.turnDeadline) return false;
    const player = this.players[this.turn];
    if (!player?.hand?.length) return false;
    const fallback = this.drawn && player.hand.includes(this.drawn)
      ? this.drawn : player.hand[player.hand.length - 1];
    const suggested = botAction(this, this.turn, "normal");
    const action = suggested && suggested.startsWith("discard:") ? suggested : "discard:" + fallback;
    return this.act(this.turn, action, this.step);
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
    this.lastReplacement = replacement;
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
    const hasHuOption = options.some(list => list.some(option => option.kind === "hu"));
    const waitMs = hasHuOption ? huResponseTime : responseTime;
    this.pending = {from, tile, rob, options, choices: new Map(), deadline: Date.now() + waitMs};
    this.advance("respond");
    if (!options.some(list => list.length)) {
      this.resolveReaction();
      return;
    }
    if (this.onChange) {
      this.timer = setTimeout(() => {
        this.resolveReaction();
        this.onChange();
      }, waitMs);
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
    player.melds.push({kind: claim.kind, tiles: claim.tiles, from, ...(claim.kind === "chi" ? {claimed: tile} : {})});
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
    if (!Array.isArray(this.scores)) this.scores = [2000, 2000, 2000, 2000];
    if (result.kind === "draw") {
      this.settlement = {
        base: baseScore, perTai: perTaiScore, items: [{label: "流局（莊家連莊）", tai: 0}],
        baseTai: 0, dealerExtra: 0, totalTai: 0, deltas: [0, 0, 0, 0], scores: [...this.scores], dealerNote: ""
      };
    } else {
      this.settlement = scoreWin(this, result.winner, result.kind, result.tile, result.from);
      this.scores = [...this.settlement.scores];
    }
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
    return {phase, step, round, turn, dealer, nextDealer: this.nextDealerSeat(), dice: this.dice || null,
      turnDeadline: this.turnDeadline || null,
      streak: this.streak || 0, roundWind: this.roundWind || 0,
      scores: this.scores || [2000, 2000, 2000, 2000], result, settlement: this.settlement || null,
      players, hand, drawn, reaction, winningHand,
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
  if (level === "hard" || level === "normal") {
    const candidates = [...new Set(player.hand)].map(tile => {
      const next = player.hand.slice();
      next.splice(next.indexOf(tile), 1);
      const {dist, total} = ukeireFor(next, player.melds.length, visible);
      const idx = tileIndex.get(tile);
      const terminalBias = idx >= 27 ? 3 : (idx % 9 === 0 || idx % 9 === 8) ? 1 : 0;
      if (level === "hard") {
        const {score: safe, danger} = discardSafety(game, seat, tile, visible);
        const defenseWeight = danger && dist >= 2 ? 32 : danger ? 8 : 2;
        return {tile, score: -dist * 10000 + total * 100 + safe * defenseWeight + terminalBias};
      }
      // Normal: solid shanten + ukeire tile efficiency without heavy defense
      return {tile, score: -dist * 10000 + total * 100 + terminalBias + randomInt(12)};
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

function computerSeats(humanNames = "", needed = 3) {
  const taken = (Array.isArray(humanNames) ? humanNames : [humanNames])
    .filter(Boolean)
    .map(name => String(name).normalize("NFKC").trim().toLowerCase());
  const names = ["Zack", "Elisa", "Pat", "Niko", "Joey", "Jensen Huang", "Julia Roberts"]
    .filter(name => !taken.includes(name.toLowerCase()));
  return Array.from({length: Math.min(needed, names.length)}, () => ({
    name: names.splice(randomInt(names.length), 1)[0], bot: true
  }));
}

module.exports = {Mahjong, canHu, scoreWin, shuffledWall, botAction, randomInt, computerSeats};
