import {mkdir, readFile, writeFile, copyFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";

const here = new URL("./", import.meta.url);
const source = new URL("./app/", here);
const [html, js, engine, worker] = await Promise.all(
  ["index.html", "game.js", "mahjong.cjs", "worker.mjs"].map(file =>
    readFile(new URL(file, source), "utf8"))
);
const assets = [
  "const browserPage = " + JSON.stringify(html.replace("<html ", '<html data-transport="poll" ')) + ";",
  "const browserScript = " + JSON.stringify(js) + ";",
  "const { Mahjong, botAction, randomInt, computerSeats } = (() => { const module = {exports:{}};\n" + engine +
    "\nreturn module.exports; })();"
];
await mkdir(new URL("dist/.openai/", here), {recursive: true});
await mkdir(new URL("dist/server/", here), {recursive: true});
await copyFile(new URL(".openai/hosting.json", here), new URL("dist/.openai/hosting.json", here));
const entry = new URL("dist/server/index.js", here);
await writeFile(entry, assets.join("\n") + "\n" + worker);
console.log("Built " + fileURLToPath(entry));
