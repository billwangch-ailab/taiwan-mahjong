const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "practice.html"), "utf8");
const scripts = Array.from(html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g),
  ([, src, inline]) => src ? fs.readFileSync(path.join(__dirname, src), "utf8") : inline);
const saved = new Map();

class Element {
  children = [];
  dataset = {};
  events = {};
  classes = new Set();
  classList = {
    add: value => this.classes.add(value),
    toggle: (value, enabled) => enabled ? this.classes.add(value) : this.classes.delete(value)
  };
  value = "";
  textContent = "";
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  add(option) { this.append(option); }
  addEventListener(name, handler) { this.events[name] = handler; }
  setAttribute(name, value) { this[name] = value; }
  get firstElementChild() { return this.children[0]; }
  focus() {}
  click() { if (!this.disabled) this.events.click?.(); }
  querySelectorAll() { return descendants(this).filter(node => node.dataset?.value !== undefined); }
}

function descendants(node) {
  return (node.children ?? []).flatMap(child => [child, ...descendants(child)]);
}

function boot() {
  const ids = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, new Element()]));
  const tabs = Object.fromEntries([...html.matchAll(/data-mode="([^"]+)"/g)].map(([, mode]) => {
    const tab = new Element();
    tab.dataset.mode = mode;
    return [mode, tab];
  }));
  for (const [, id, value] of html.matchAll(/<select id="([^"]+)"><option value="([^"]*)"/g)) {
    ids.get(id).value = value;
  }
  function Option(text, value) { Object.assign(this, {text, value}); }
  const context = vm.createContext({
    structuredClone,
    Option,
    localStorage: {getItem:key => saved.get(key) ?? null, setItem:(key, value) => saved.set(key, value)},
    document: {
      getElementById: id => ids.get(id),
      querySelectorAll: () => Object.values(tabs),
      createElement: tag => Object.assign(new Element(), {tag}),
      createTextNode: text => Object.assign(new Element(), {textContent:text})
    }
  });
  for (const script of scripts) {
    if (!script.includes("const BoardView =")) vm.runInContext(script, context);
  }
  vm.runInContext("const BoardView = {example: () => []}", context);
  return {context, ids, tabs, card:ids.get("card")};
}

const app = boot();
const {questions, advancedQuestions, compareDiscards, completesHand, tileCounts, Table} = vm.runInContext(
  "({questions, advancedQuestions, compareDiscards, completesHand, tileCounts, Table})", app.context);
assert.equal(new Set(questions.map(question => question.id)).size, questions.length);
const scenarios = advancedQuestions.filter(question => question.answer);
const alternatives = [
  {extra:"", original:8, best:11, options:["2m"]},
  {extra:"", original:9, best:10, options:["1m"]},
  {extra:"3m", original:7, best:8, options:["3m", "6m"]}
];
assert.equal(scenarios.length, alternatives.length);
for (const [index, card] of scenarios.entries()) {
  assert(!completesHand(tileCounts(card.hand.split(" ")), 5 - card.melds.length));
  const [best, second] = compareDiscards(card);
  assert.equal(best.discard, card.answer);
  assert(best.total > second.total);
  const variant = alternatives[index];
  assert.equal(best.total, variant.original);
  const changed = compareDiscards({...card, seen:variant.extra});
  assert.equal(changed[0].total, variant.best);
  assert.equal(JSON.stringify(changed.filter(row => row.total === variant.best)
    .map(row => row.discard).sort()), JSON.stringify(variant.options));
}
const wallCase = compareDiscards(scenarios[0]).find(row => row.discard === "2m");
assert(wallCase.waits.some(({tile, unseen}) => tile === "1m" && unseen === 0));
const current = target => descendants(target.card);
function click(target, predicate) {
  const node = current(target).find(predicate);
  assert(node, "Expected control not rendered");
  node.click();
}

app.tabs.quiz.click();
assert(current(app).some(node => node.textContent === advancedQuestions[0].title));
app.ids.get("topic").value = "0";
app.ids.get("topic").events.change();
assert(!current(app).some(node => node.tag === "table"));
click(app, node => node.dataset?.value === "1m");
assert(current(app).some(node => node.tag === "table"));
assert(current(app).some(node => node.className === "picked"));
assert.equal(app.ids.get("rate").textContent, "0%");
app.tabs.board.click();
app.tabs.quiz.click();
assert(current(app).some(node => node.className === "picked"));
app.tabs.errors.click();
click(app, node => node.dataset?.value === "9m");
assert.equal(app.ids.get("rate").textContent, "0%");
app.tabs.flash.click();
click(app, node => node.textContent === "翻面看解答");
assert(current(app).some(node => node.tag === "table"));
click(app, node => node.textContent === "普通・3 天");
assert.equal(app.ids.get("due").textContent, questions.length - 1);
assert.equal(boot().ids.get("today").textContent, 3);
app.tabs.quiz.click();
app.ids.get("difficulty").value = "basic";
app.ids.get("difficulty").events.change();
assert(current(app).some(node => node.textContent === "留下兩面聽，這巡打哪張？"));
console.log(questions.length + " questions checked. Discard counts, changed scenarios, filters and review flows passed.");

const expected = {
  31: {"7m":"3碰", "9s":"1吃", "5s":"-"},
  2: {"2p":"1吃", "5p":"-", "8m":"2胡"},
  47: {"2p":"1吃", "9m":"3碰", "8m":"-"},
  4: {"9m":"3明槓", "4m":"1吃", "1s":"3碰"},
  62: {"8s":"3碰", "9m":"2碰", "3p":"-"},
  8: {"8p":"2碰", "7s":"-"},
  42: {"9s":"-", "7m":"1吃", "6p":"1吃", "3s":"2胡"},
  64: {"5p":"3碰", "6s":"3碰", "8m":"-"}
};
for (const {deal} of advancedQuestions.filter(q => q.deal)) {
  const prior = Table.opening(deal).at(-1);
  assert.equal(Table.decision(prior).kind, "play");
  assert(!Table.validWin(prior.players[0]));
  for (const [tile, result] of Object.entries(expected[deal])) {
    const bot = Table.decision(Table.advance(prior, tile)).bot;
    assert.equal(bot ? bot.seat + bot.type : "-", result, "opening " + deal + " discard " + tile);
  }
}

function verifyTiles(game) {
  const tiles = [...game.wall];
  if (game.last?.upgrade) tiles.push(game.last.tile);
  for (const [seat, player] of game.players.entries()) {
    tiles.push(...player.river, ...player.hand, ...player.flowers, ...player.groups.flatMap(g => g.tiles));
    const extra = game.turn === seat && (game.phase === "discard" ||
      (game.phase === "end" && game.event.action !== "流局"));
    const expected = 16 + Number(extra) - player.groups.length * 3;
    assert.equal(player.hand.length, expected, JSON.stringify(game.event));
  }
  assert.equal(tiles.length, 144);
  for (const flower of Table.flowers) assert.equal(Table.count(tiles, flower), 1);
  assert(tileCounts(tiles.filter(t => !Table.flowers.includes(t))).every(n => n === 4));
  assert(game.wall.length >= 16);
}

// Rotate a real wait to put the human next in line for the winning discard.
const offered = Table.advance(Table.opening(2).at(-1), "8m");
const [east, south, west, north] = offered.players;
offered.players = [west, north, east, south];
offered.turn = offered.last.from = offered.event.actor = 2;
assert.equal(Table.decision(offered).options[0].type, "胡");
const declined = Table.advance(offered, "pass");
assert(declined.players[0].passed);
assert(!Table.validWin(declined.players[0], "8m"));
assert.equal(declined.turn, 3);
const nextOffer = Table.advance(declined);
assert.equal(nextOffer.event.action, "打出");
const draw = Table.advance(nextOffer, "pass");
assert.equal(draw.turn, 0);
assert(draw.players[0].passed);
const cleared = Table.advance(draw, draw.drawn);
assert(Table.validWin(cleared.players[0], "8m"));
verifyTiles(cleared);

// Move the other three copies from concealed hands into a pung, preserving all 144 tiles.
const robbed = structuredClone(offered);
const owner = robbed.players[2];
owner.river.pop();
for (const seat of [1, 3]) {
  const hand = robbed.players[seat].hand;
  hand[hand.indexOf("8m")] = owner.hand.splice(owner.hand.indexOf("1m"), 1)[0];
}
owner.hand.splice(owner.hand.indexOf("8m"), 1);
owner.groups.push({type:"碰", tiles:["8m","8m","8m"], from:3});
robbed.last.upgrade = true;
verifyTiles(robbed);
const won = Table.advance(robbed, 0);
assert.equal(won.event.action, "搶槓胡");
assert.equal(won.players[2].groups[0].type, "碰");
verifyTiles(won);
const unclaimed = Table.advance(robbed, "pass");
assert.equal(unclaimed.event.action, "加槓");
assert.equal(unclaimed.phase, "replace");
verifyTiles(unclaimed);

const coverage = new Set();
for (let seed = 1; seed <= 60; seed++) {
  let game = Table.start(seed);
  for (let turn = 0; turn < 250; turn++) {
    verifyTiles(game);
    coverage.add(game.event.action);
    const pending = Table.decision(game);
    if (pending.kind === "end") break;
    let command;
    if (pending.kind === "play") {
      command = pending.options.length ? 0 : Table.choices(game, 0)[0].tile;
    } else if (pending.kind === "claim") {
      command = seed % 3 === 0 ? "pass" : 0;
    }
    const before = JSON.stringify(game);
    const next = Table.advance(game, command, pending);
    assert.equal(JSON.stringify(game), before);
    if (["吃","碰","明槓"].includes(next.event.action)) {
      assert.deepEqual(next.wall,game.wall);
      if (next.event.action === "吃") assert.equal(next.turn, (game.turn + 1) % 4);
    }
    if (next.event.action === "摸進") assert.equal(next.drawn, game.wall[0]);
    if (next.event.action === "補進") assert.equal(next.drawn, game.wall.at(-1));
    game = next;
  }
  assert.equal(game.phase,"end");
}
for (const action of ["吃", "碰", "明槓", "補進", "亮花", "自摸", "胡牌"]) assert(coverage.has(action), action);
console.log("60 rounds passed", [...coverage].join(" "));
