const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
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
    Option,
    localStorage: {getItem:key => saved.get(key) ?? null, setItem:(key, value) => saved.set(key, value)},
    document: {
      getElementById: id => ids.get(id),
      querySelectorAll: () => Object.values(tabs),
      createElement: tag => Object.assign(new Element(), {tag}),
      createTextNode: text => Object.assign(new Element(), {textContent:text})
    }
  });
  for (const script of scripts) vm.runInContext(script, context);
  return {context, ids, tabs, card:ids.get("card")};
}

const app = boot();
const {questions, advancedQuestions, compareDiscards} = vm.runInContext(
  "({questions, advancedQuestions, compareDiscards})", app.context);
assert.equal(new Set(questions.map(question => question.id)).size, questions.length);
const scenarios = advancedQuestions.filter(question => question.answer);
const alternatives = [
  {extra:"2m 2m 3m 3m 5m 5m 5m 6m 8m 8m 8m 9m", original:10, best:7, options:["1m"]},
  {extra:"3m 4m", original:14, best:14, options:["3m", "7m"]},
  {extra:"3m", original:7, best:8, options:["3m", "6m"]}
];
assert.equal(scenarios.length, alternatives.length);
for (const [index, card] of scenarios.entries()) {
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
const wallCase = compareDiscards(scenarios[1]).find(row => row.discard === "7m");
assert(wallCase.waits.some(({tile, unseen}) => tile === "1m" && unseen === 0));
const current = target => descendants(target.card);
function click(target, predicate) {
  const node = current(target).find(predicate);
  assert(node, "Expected control not rendered");
  node.click();
}

assert(current(app).some(node => node.textContent === advancedQuestions[0].title));
assert(!current(app).some(node => node.tag === "table"));
click(app, node => node.dataset?.value === "1m");
assert(current(app).some(node => node.tag === "table"));
assert(current(app).some(node => node.className === "picked"));
assert.equal(app.ids.get("rate").textContent, "0%");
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
