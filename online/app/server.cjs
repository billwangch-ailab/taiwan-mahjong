const http = require("node:http");
const { randomBytes, randomInt } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { Mahjong, botAction, computerSeats } = require("./mahjong.cjs");

const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/game.js", ["game.js", "text/javascript"]]
]);
for (const [path, [file, type]] of assets) {
  assets.set(path, [readFileSync(join(__dirname, file)), type + "; charset=utf-8"]);
}

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const idleLimit = 6 * 60 * 60 * 1000;
const botDelayFor = speed => speed === "slow" ? 1800 : speed === "fast" ? 600 : 1100;

function json(response, status, value) {
  response.writeHead(status, {"Content-Type": "application/json; charset=utf-8"});
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2048) throw new Error("Invalid request");
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid request");
  return value;
}

function roomState(room, seat) {
  return {
    code: room.code,
    you: seat,
    host: room.host,
    difficulty: room.difficulty || "normal",
    speed: room.speed || "normal",
    seats: room.seats.map(player => player?.name ?? null),
    ...room.game.view(seat)
  };
}

function sendState(room, seat, stream) {
  if (stream.writableLength > 64 * 1024) {
    stream.destroy();
    return;
  }
  stream.write("data: " + JSON.stringify(roomState(room, seat)) + "\n\n");
}

function publish(room) {
  for (const [stream, seat] of room.streams) sendState(room, seat, stream);
  if (room.botTimer) return;
  const {game} = room;
  const bots = room.seats.flatMap((player, seat) => player?.bot ? [seat] : []);
  const ready = game.phase === "respond"
    ? bots.some(seat => game.choicesFor(seat).length)
    : game.phase === "discard" && room.seats[game.turn]?.bot;
  if (!ready) return;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    for (const seat of bots) {
      const action = botAction(game, seat, room.difficulty || "normal");
      if (action) {
        game.act(seat, action, game.step);
        break;
      }
    }
    publish(room);
  }, botDelayFor(room.speed));
  room.botTimer.unref();
}

function createServer() {
  const rooms = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (room.streams.size === 0 && now - room.touched > idleLimit) rooms.delete(code);
      for (const stream of room.streams.keys()) stream.write(": heartbeat\n\n");
    }
  }, 20_000);
  cleanup.unref();

  const server = http.createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    let url;
    try {
      url = new URL(request.url, "http://localhost");
    } catch {
      return json(response, 400, {error: "無法讀取網址。"});
    }
    const { pathname } = url;
    if (request.method === "GET" && assets.has(pathname)) {
      const [body, type] = assets.get(pathname);
      response.writeHead(200, {"Content-Type": type});
      response.end(body);
      return;
    }
    if (request.method === "POST" && request.headers.origin) {
      const host = request.headers.host;
      if (request.headers.origin !== "http://" + host && request.headers.origin !== "https://" + host) {
        json(response, 403, {error: "請從遊戲頁面送出操作。"});
        return;
      }
    }

    if (request.method === "POST" && pathname === "/api/rooms") {
      try {
        const data = await readJson(request);
        const name = typeof data.name === "string" && data.name.trim().slice(0, 16);
        if (!name) return json(response, 400, {error: "請輸入暱稱。"});
        const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
        let room = rooms.get(code);
        if (!code) {
          if (rooms.size >= 256) return json(response, 503, {error: "房間已滿，請稍後再試。"});
          let newCode;
          do {
            newCode = Array.from({length: 5}, () => alphabet[randomInt(alphabet.length)]).join("");
          } while (rooms.has(newCode));
          room = {code: newCode, seats: Array(4).fill(null), streams: new Map(), host: 0,
            difficulty: data.difficulty === "easy" || data.difficulty === "hard" ? data.difficulty : "normal",
            speed: data.speed === "slow" || data.speed === "fast" ? data.speed : "normal"};
          room.game = new Mahjong(() => publish(room));
          rooms.set(newCode, room);
        }
        if (!room) return json(response, 404, {error: "找不到房間，請確認房間碼。"});
        const seat = room.seats.indexOf(null);
        if (seat < 0 || room.game.phase !== "lobby") return json(response, 409, {error: "房間已滿或已開局。"});
        const token = randomBytes(24).toString("base64url");
        room.seats[seat] = {name, token};
        if (!code && data.solo === true) {
          room.seats.splice(1, 3, ...computerSeats(name));
          room.game.start();
        }
        room.touched = Date.now();
        publish(room);
        return json(response, 201, {token, state: roomState(room, seat)});
      } catch {
        if (!response.headersSent && !response.destroyed) json(response, 400, {error: "無法讀取房間資料。"});
      }
      return;
    }

    const route = pathname.match(/^\/api\/rooms\/([A-Z2-9]{5})\/(events|action)$/);
    const streamRequest = route?.[2] === "events" && request.method === "GET";
    const actionRequest = route?.[2] === "action" && request.method === "POST";
    if (!streamRequest && !actionRequest) return json(response, 404, {error: "找不到此頁。"});
    const room = rooms.get(route[1]);
    const token = streamRequest ? url.searchParams.get("seat") : request.headers.authorization?.slice(7);
    const seat = typeof token === "string" && token.length === 32
      ? (room?.seats.findIndex(player => player?.token === token) ?? -1) : -1;
    if (seat < 0) {
      const error = {error: "座位已失效，請重新加入房間。"};
      if (!streamRequest) return json(response, 403, error);
      response.writeHead(200, {"Content-Type": "text/event-stream"});
      response.end("data: " + JSON.stringify(error) + "\n\n");
      return;
    }
    room.touched = Date.now();

    if (streamRequest) {
      response.writeHead(200, {"Content-Type": "text/event-stream", "Connection": "keep-alive",
        "X-Accel-Buffering": "no"});
      room.streams.set(response, seat);
      response.on("close", () => room.streams.delete(response));
      sendState(room, seat, response);
      return;
    }

    try {
      const {action, step} = await readJson(request);
      if (room.seats[seat]?.token !== token) return json(response, 403, {error: "座位已失效。"});
      if (action === "leave" && room.game.phase === "lobby") {
        room.seats[seat] = null;
        for (const [stream, owner] of room.streams) {
          if (owner === seat) {
            room.streams.delete(stream);
            stream.end();
          }
        }
        if (room.seats.every(player => !player)) rooms.delete(room.code);
        else {
          if (room.host === seat) room.host = room.seats.findIndex(Boolean);
          publish(room);
        }
        return json(response, 200, {});
      }
      if (action.startsWith("difficulty:") && seat === room.host) {
        const next = action.slice(11);
        if (next === "easy" || next === "normal" || next === "hard") {
          room.difficulty = next;
          publish(room);
          return json(response, 200, {});
        }
      }
      if (action.startsWith("speed:") && seat === room.host) {
        const next = action.slice(6);
        if (next === "slow" || next === "normal" || next === "fast") {
          room.speed = next;
          publish(room);
          return json(response, 200, {});
        }
      }
      if (action === "start_bots" && seat === room.host && room.game.phase === "lobby" && step === room.game.step) {
        const existing = room.seats.filter(Boolean).map(p => p.name);
        const empty = room.seats.filter(p => !p).length;
        const bots = computerSeats(existing, empty);
        for (let i = 0; i < room.seats.length; i++) if (!room.seats[i] && bots.length) room.seats[i] = bots.shift();
        if (room.seats.every(Boolean)) room.game.start();
      } else if (action === "start" && room.seats.every(Boolean) && step === room.game.step &&
        ((room.game.phase === "lobby" && seat === room.host) ||
         (room.game.phase === "finished" && (seat === room.host || seat === room.game.nextDealerSeat())))) {
        room.game.start();
      } else if (!room.game.act(seat, action, step)) {
        return json(response, 409, {error: "牌局已更新，或這一步目前不能做。", state: roomState(room, seat)});
      }
      publish(room);
      return json(response, 200, {});
    } catch {
      if (!response.headersSent && !response.destroyed) json(response, 400, {error: "無法讀取操作。"});
    }
  });
  server.on("close", () => clearInterval(cleanup));
  return server;
}

if (require.main === module) {
  const port = Number(process.env.MAHJONG_PORT || 8787);
  const host = process.env.MAHJONG_HOST || "0.0.0.0";
  createServer().listen(port, host, () => console.log("牌桌筆記 http://localhost:" + port + "/?play=1"));
}

module.exports = {createServer};
