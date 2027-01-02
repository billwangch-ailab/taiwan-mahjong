// The build prepends the shared engine and the two browser assets to this module.
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const roomLifetime = 6 * 60 * 60 * 1000;
const botDelayFor = speed => speed === "slow" ? 1800 : speed === "fast" ? 600 : 1100;
const headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"};

const reply = (value, status = 200) => Response.json(value, {status, headers});
const bad = (error, status) => reply({error}, status);
const invalidSeat = () => bad("座位已失效，請重新加入房間。", 403);

async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, {stream: true});
    }
    const data = JSON.parse(text + decoder.decode());
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function ticket() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
}

function unpack(row) {
  const {game: saved, ...fields} = JSON.parse(row.data);
  const game = Object.assign(new Mahjong(), saved);
  if (game.pending) game.pending.choices = new Map(game.pending.choices);
  return {code: row.code, revision: row.revision, ...fields, game};
}

function pack({host, seats, game, botAt, difficulty, speed}) {
  const {onChange, timer, pending, ...fields} = game;
  const response = pending && {...pending, choices: [...pending.choices]};
  return JSON.stringify({host, seats, botAt, difficulty: difficulty || "normal",
    speed: speed || "normal", game: {...fields, pending: response}});
}

function stateFor(room, seat) {
  return {code: room.code, revision: room.revision, you: seat, host: room.host,
    difficulty: room.difficulty || "normal", speed: room.speed || "normal",
    seats: room.seats.map(player => player?.name ?? null), ...room.game.view(seat)};
}

const loadRoom = (db, code) => db.prepare(
  "SELECT code, revision, data FROM rooms WHERE code = ? AND touched >= ?"
).bind(code, Date.now() - roomLifetime).first();

async function saveRoom(db, room) {
  const result = await db.prepare(
    "UPDATE rooms SET revision = revision + 1, data = ?, touched = ? WHERE code = ? AND revision = ?"
  ).bind(pack(room), Date.now(), room.code, room.revision).run();
  if (!result.meta.changes) return false;
  room.revision++;
  return true;
}

function updateBots(room, now) {
  const {game, seats} = room;
  const delay = botDelayFor(room.speed);
  if (game.phase === "respond" && game.pending.deadline <= now) {
    game.resolveReaction();
    room.botAt = now + delay;
    return true;
  }
  if (game.phase === "discard" && game.turnDeadline && now >= game.turnDeadline && !seats[game.turn]?.bot) {
    if (game.autoTimeout(now)) {
      room.botAt = now + delay;
      return true;
    }
  }
  if (now < room.botAt) return false;
  for (let seat = 0; seat < seats.length; seat++) {
    if (!seats[seat]?.bot) continue;
    const action = botAction(game, seat, room.difficulty || "normal");
    if (action && game.act(seat, action, game.step)) {
      room.botAt = now + delay;
      return true;
    }
  }
  return false;
}

async function enter(request, db) {
  const data = await readJson(request);
  const name = typeof data?.name === "string" && data.name.trim().slice(0, 16);
  if (!name) return bad("請輸入暱稱。", 400);
  const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
  const token = ticket();
  if (!code) {
    const player = {name, token};
    const seats = [player, null, null, null];
    const game = new Mahjong();
    const now = Date.now();
    const difficulty = data.difficulty === "easy" || data.difficulty === "hard" ? data.difficulty : "normal";
    const speed = data.speed === "slow" || data.speed === "fast" ? data.speed : "normal";
    if (data.solo === true) {
      seats.splice(1, 3, ...computerSeats(name));
      game.start();
    }
    await db.prepare("DELETE FROM rooms WHERE touched < ?").bind(now - roomLifetime).run();
    for (let attempt = 0; attempt < 6; attempt++) {
      const newCode = Array.from({length: 5}, () => alphabet[randomInt(alphabet.length)]).join("");
      const room = {code: newCode, revision: 0, host: 0, seats, game, botAt: now + botDelayFor(speed), difficulty, speed};
      const created = await db.prepare(
        "INSERT OR IGNORE INTO rooms (code, revision, data, touched) VALUES (?, 0, ?, ?)"
      ).bind(newCode, pack(room), now).run();
      if (created.meta.changes) return reply({token, state: stateFor(room, 0)}, 201);
    }
    return bad("暫時無法建立房間，請再試一次。", 503);
  }
  if (!/^[A-Z2-9]{5}$/.test(code)) return bad("請輸入 5 碼房間碼。", 400);
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await loadRoom(db, code);
    if (!row) return bad("找不到房間，請確認房間碼。", 404);
    const room = unpack(row);
    const seat = room.seats.indexOf(null);
    if (seat < 0 || room.game.phase !== "lobby") return bad("房間已滿或已開局。", 409);
    room.seats[seat] = {name, token};
    if (await saveRoom(db, room)) return reply({token, state: stateFor(room, seat)}, 201);
  }
  return bad("房間正在更新，請再試一次。", 503);
}

async function accessRoom(request, db, code, write) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32})$/)?.[1];
  if (!token) return invalidSeat();
  const command = write ? await readJson(request) : null;
  if (write && (!command || typeof command.action !== "string")) return bad("無法讀取操作。", 400);
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await loadRoom(db, code);
    if (!row) return invalidSeat();
    const room = unpack(row);
    const seat = room.seats.findIndex(player => player?.token === token);
    if (seat < 0) return invalidSeat();
    const {game, seats} = room;
    const now = Date.now();
    if (updateBots(room, now) && !await saveRoom(db, room)) continue;
    if (!write) return reply(stateFor(room, seat));

    const {action, step} = command;
    if (action === "leave" && game.phase === "lobby") {
      seats[seat] = null;
      if (seat === room.host) room.host = seats.findIndex(Boolean);
      if (room.host === -1) {
        const deleted = await db.prepare("DELETE FROM rooms WHERE code = ? AND revision = ?")
          .bind(room.code, room.revision).run();
        if (deleted.meta.changes) return reply({});
      } else if (await saveRoom(db, room)) return reply({});
      continue;
    }
    if (action.startsWith("difficulty:") && seat === room.host) {
      const next = action.slice(11);
      if (next === "easy" || next === "normal" || next === "hard") {
        room.difficulty = next;
        if (await saveRoom(db, room)) return reply({state: stateFor(room, seat)});
        continue;
      }
    }
    if (action.startsWith("speed:") && seat === room.host) {
      const next = action.slice(6);
      if (next === "slow" || next === "normal" || next === "fast") {
        room.speed = next;
        if (await saveRoom(db, room)) return reply({state: stateFor(room, seat)});
        continue;
      }
    }
    if (action === "start_bots" && seat === room.host && game.phase === "lobby" && step === game.step) {
      const existing = seats.filter(Boolean).map(p => p.name);
      const empty = seats.filter(p => !p).length;
      const bots = computerSeats(existing, empty);
      for (let i = 0; i < seats.length; i++) if (!seats[i] && bots.length) seats[i] = bots.shift();
      if (seats.every(Boolean)) game.start();
    } else if (action === "start" && seats.every(Boolean) && step === game.step &&
        ((game.phase === "lobby" && seat === room.host) ||
         (game.phase === "finished" && (seat === room.host || seat === game.nextDealerSeat())))) {
      game.start();
    } else if (!game.act(seat, action, step)) {
      return reply({error: "牌局已更新，或這一步目前不能做。", state: stateFor(room, seat)}, 409);
    }
    room.botAt = now + botDelayFor(room.speed);
    if (await saveRoom(db, room)) return reply({state: stateFor(room, seat)});
  }
  return bad("牌桌正在同步，請再試一次。", 409);
}

const pagesOrigin = "https://billwangch-ailab.github.io";
async function handle(request, env) {
    const url = new URL(request.url);
    const {pathname} = url;
    const method = request.method;
    if (method === "GET" || method === "HEAD") {
      if (pathname === "/" || pathname === "/index.html" || pathname === "/game.js") {
        const js = pathname === "/game.js";
        return new Response(method === "HEAD" ? null : js ? browserScript : browserPage, {
          headers: {...headers, "Content-Type": js ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8"}
        });
      }
    }
    if (method === "POST") {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin && origin !== pagesOrigin) return bad("請從遊戲頁面送出操作。", 403);
      if (!request.headers.get("Content-Type")?.startsWith("application/json")) return bad("無法讀取操作。", 415);
    }
    try {
      if (method === "POST" && pathname === "/api/rooms") return await enter(request, env.DB);
      const route = pathname.match(/^\/api\/rooms\/([A-Z2-9]{5})\/(state|action)$/);
      if (route && ((route[2] === "state" && method === "GET") ||
          (route[2] === "action" && method === "POST"))) {
        return await accessRoom(request, env.DB, route[1], method === "POST");
      }
      return bad("找不到此頁。", 404);
    } catch (error) {
      console.error("Mahjong request failed", error.name);
      return bad("牌桌伺服器暫時無法回應。", 503);
    }
}

export default {
  async fetch(request, env) {
    if (request.headers.get("Origin") !== pagesOrigin) return handle(request, env);
    const response = request.method === "OPTIONS" ? new Response(null, {status: 204}) : await handle(request, env);
    response.headers.set("Access-Control-Allow-Origin", pagesOrigin);
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    response.headers.set("Vary", "Origin");
    return response;
  }
};
