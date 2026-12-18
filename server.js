import { open } from "node:fs/promises";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import QRCode from "./vendor/qrcode/index.js";
import qrCorrection from "./vendor/qrcode/QRErrorCorrectLevel.js";
import { THEMES } from "./src/scenes/runner/themes.js";

const routes = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/participants", "public/participants.html"],
  ["/score", "public/score.html"],
  ["/favicon.svg", "public/favicon.svg"],
  ["/vendor/phaser.js", "node_modules/phaser/dist/phaser.esm.min.js"],
  ["/vendor/capacitor.js", "node_modules/@capacitor/core/dist/index.js"],
]);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
};

const participantsFile = process.env.TRAVEL_PARTICIPANTS_FILE ??
  fileURLToPath(new URL("participants-data.json", import.meta.url));
const historyFile = process.env.TRAVEL_PARTICIPANTS_FILE
  ? `${participantsFile}.history.json`
  : fileURLToPath(new URL("participants-history.json", import.meta.url));
let participants = new Map();
try {
  for (const [id, player] of JSON.parse(readFileSync(participantsFile, "utf8"))) {
    participants.set(id, player);
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const readyPlayers = new Set();
const runs = new Map();
const maxLives = 3;
const themeIds = new Set(THEMES.map(({ id }) => id));
const countdownMs = 5000;
let roundStartsAt = 0;
let roomId = null;
let history;

function writeJson(file, data) {
  const pendingFile = `${file}.tmp`;
  writeFileSync(pendingFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(pendingFile, file);
}

function archiveEvents(now, events) {
  try {
    if (!history) {
      try {
        const saved = JSON.parse(readFileSync(historyFile, "utf8"));
        if (!Array.isArray(saved)) throw new Error("Expected a JSON array.");
        history = saved;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        history = [];
      }
    }
    const timestamp = new Date(now).toISOString();
    const next = [...history, ...events.map((event) => ({ timestamp, ...event }))];
    writeJson(historyFile, next);
    history = next;
  } catch (error) {
    console.error("Could not save participant history:", error.message);
  }
}

function archivedPlayer(id) {
  const { publicId, nickname } = participants.get(id);
  return { id: publicId, nickname };
}

function runEvent(event, id, run, room, reason) {
  return {
    event, roomId: room, player: archivedPlayer(id), runId: run.id,
    startsAt: new Date(run.startAt).toISOString(), score: run.score,
    bestScore: participants.get(id).bestScore, ...(reason && { reason }),
  };
}

function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  }).end(JSON.stringify(data));
}

function lanAddresses() {
  try {
    return [...new Set(Object.values(networkInterfaces()).flat()
      .filter((entry) => entry.family === "IPv4" && !entry.internal)
      .map((entry) => entry.address))];
  } catch {
    return [];
  }
}

function joinLink(request, response) {
  const active = server.address();
  const addresses = lanAddresses();
  const local = request.socket.localAddress?.replace(/^::ffff:/, "");
  const ip = isIPv4(local ?? "") && !local.startsWith("127.") ? local : addresses[0];
  if (!ip || !["0.0.0.0", "::", ip].includes(active.address)) {
    sendJson(response, 200, { url: null });
    return;
  }

  const url = `http://${ip}:${active.port}/`;
  const code = new QRCode(-1, qrCorrection.M);
  code.addData(url);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${size + 8} ${size + 8}" shape-rendering="crispEdges"><path fill="white" d="M-4 -4h${size + 8}v${size + 8}H-4z"/><path d="${path}"/></svg>`;
  sendJson(response, 200, { url, qrCode: `data:image/svg+xml,${encodeURIComponent(svg)}` });
}

function saveParticipants(next, response) {
  try {
    writeJson(participantsFile, [...next]);
    participants = next;
    return true;
  } catch (error) {
    console.error("Could not save participants:", error.message);
    sendJson(response, 503, { error: "Could not save player data. Try again." });
    return false;
  }
}

function saveParticipant(id, player, response) {
  return saveParticipants(new Map(participants).set(id, player), response);
}

function recordScore(id, run, score, response) {
  const player = participants.get(id);
  if (player.bestScore === null || score > player.bestScore) {
    if (!saveParticipant(id, { ...player, bestScore: score }, response)) return false;
  }
  run.score = Math.max(run.score, score);
  return true;
}

async function join(request, response, sessionId) {
  if (request.headers["sec-fetch-site"] === "cross-site") {
    sendJson(response, 403, { error: "Request rejected." });
    return;
  }

  let body = "";
  request.setEncoding("utf8");
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (body.length > 1024) {
      sendJson(response, 413, { error: "Request body is too large." });
      request.resume();
      return;
    }
  }

  const nickname = new URLSearchParams(body).get("nickname")?.trim();
  if (!nickname || nickname.length > 24 || /\p{Cc}/u.test(nickname)) {
    sendJson(response, 400, { error: "Invalid nickname." });
    return;
  }

  const id = participants.has(sessionId) ? sessionId : randomUUID();
  const player = participants.get(id) ?? { publicId: randomUUID(), bestScore: null };
  if (player.nickname !== nickname && !saveParticipant(id, { ...player, nickname }, response)) return;
  archiveEvents(Date.now(), [{ event: "participant_joined", roomId, player: archivedPlayer(id) }]);
  sendJson(response, 200, { nickname }, {
    "Set-Cookie": `travel_participant=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`,
  });
}

function handleRound(request, response, pathname, query, sessionId) {
  if (request.method !== "GET" && request.headers["sec-fetch-site"] === "cross-site") {
    sendJson(response, 403, { error: "Request rejected." });
    return;
  }
  const now = Date.now();
  if (pathname === "/api/round/countdown") {
    if (request.method !== "GET") {
      response.writeHead(405, { Allow: "GET" }).end();
      return;
    }
    sendJson(response, 200, {
      remainingMs: roomId === null ? 0 : Math.max(0, roundStartsAt - now),
      playVisible: roomId === null && (roundStartsAt === 0 || readyPlayers.size > 0),
      roomActive: roomId !== null,
    });
    return;
  }
  if (pathname === "/api/round/play" && request.method === "POST") {
    if (roomId !== null || !readyPlayers.size) {
      const error = roomId !== null
        ? "A room is already in progress."
        : "No players are ready yet.";
      sendJson(response, 409, { error });
      return;
    }
    const resetPlayers = new Map(Array.from(participants, ([id, player]) => [
      id, { ...player, bestScore: 0 },
    ]));
    if (!saveParticipants(resetPlayers, response)) return;
    roundStartsAt = now + countdownMs;
    roomId = randomUUID();
    runs.clear();
    for (const id of readyPlayers) {
      runs.set(id, {
        id: randomUUID(), startAt: roundStartsAt, score: 0, lives: maxLives, deaths: 0, finished: false,
      });
    }
    readyPlayers.clear();
    archiveEvents(now, [
      { event: "room_started", roomId, startsAt: new Date(roundStartsAt).toISOString() },
      ...Array.from(runs, ([id, run]) => runEvent("run_scheduled", id, run, roomId)),
    ]);
    sendJson(response, 200, { remainingMs: countdownMs });
    return;
  }
  if (pathname === "/api/round/end" && request.method === "POST") {
    if (roomId !== null) {
      const events = [{ event: "room_ended", roomId }];
      for (const [id, run] of runs) {
        if (!run.finished) {
          const event = run.startAt > now ? "run_cancelled" : "run_finished";
          events.push(runEvent(event, id, run, roomId, "room_ended"));
        }
      }
      archiveEvents(now, events);
      roomId = null;
      readyPlayers.clear();
      for (const [id, run] of runs) {
        if (run.startAt > now) runs.delete(id);
        else run.finished = true;
      }
    }
    sendJson(response, 200, {});
    return;
  }
  if (!participants.has(sessionId)) {
    sendJson(response, 401, { error: "Join TRAVEL first." });
    return;
  }
  const run = runs.get(sessionId);
  const start = run && !run.finished ? run.startAt : undefined;
  if (pathname === "/api/round" && request.method === "GET") {
    const remainingMs = start === undefined ? null : Math.max(0, start - now);
    sendJson(response, 200, {
      remainingMs, runId: start === undefined ? null : run.id, roomId,
      ready: readyPlayers.has(sessionId),
      nickname: participants.get(sessionId).nickname,
    });
  } else if (pathname === "/api/round/ready" && request.method === "DELETE") {
    if (start !== undefined) {
      sendJson(response, 409, { remainingMs: Math.max(0, start - now), runId: run.id, roomId });
      return;
    }
    readyPlayers.delete(sessionId);
    sendJson(response, 200, {});
  } else if (pathname === "/api/round/ready" && request.method === "POST") {
    if (roomId !== null) {
      let assigned = run;
      if (!assigned || assigned.finished) {
        assigned = {
          id: randomUUID(), startAt: Math.max(now, roundStartsAt), score: 0, lives: maxLives, finished: false,
          deaths: run?.deaths ?? 0,
        };
        runs.set(sessionId, assigned);
        archiveEvents(now, [runEvent("run_joined", sessionId, assigned, roomId)]);
      }
      sendJson(response, 200, {
        remainingMs: Math.max(0, assigned.startAt - now), runId: assigned.id, roomId,
      });
      return;
    }
    readyPlayers.add(sessionId);
    sendJson(response, 200, {});
  } else if (request.method === "POST" &&
      ["/api/round/finish", "/api/round/replay", "/api/round/score"].includes(pathname)) {
    if (roomId === null) {
      sendJson(response, 409, { error: "The room has ended." });
      return;
    }
    const params = new URLSearchParams(query);
    const runId = params.get("runId");
    const lives = Number(params.get("lives") ?? maxLives);
    const themeId = params.get("theme");
    const themeVersion = Number(params.get("themeVersion"));
    if (pathname === "/api/round/replay" && run?.replayOf === runId) {
      sendJson(response, 200, { runId: run.id });
      return;
    }
    if (!run || run.id !== runId) {
      sendJson(response, 409, { error: "This run is no longer available." });
      return;
    }
    if (!Number.isInteger(lives) || lives < 0 || lives > maxLives) {
      sendJson(response, 400, { error: "Invalid lives." });
      return;
    }
    if (!run.finished && now >= run.startAt && themeIds.has(themeId) &&
        Number.isSafeInteger(themeVersion) && themeVersion > (run.themeVersion ?? 0)) {
      run.themeId = themeId;
      run.themeVersion = themeVersion;
    }
    if (pathname === "/api/round/finish") {
      if (!run.finished) {
        run.lives = Math.min(run.lives, lives);
        const score = Number(params.get("score"));
        if (now >= run.startAt && Number.isSafeInteger(score) && score >= 0) {
          if (!recordScore(sessionId, run, score, response)) return;
        }
        const event = run.startAt > now ? "run_cancelled" : "run_finished";
        archiveEvents(now, [runEvent(event, sessionId, run, roomId)]);
        run.finished = true;
      }
      sendJson(response, 200, {});
      return;
    }
    if (now < run.startAt) {
      sendJson(response, 409, { error: "The round has not started yet." });
      return;
    }
    if (pathname === "/api/round/replay") {
      const next = {
        id: randomUUID(), replayOf: run.id, startAt: now, score: 0, lives: maxLives,
        deaths: run.deaths + 1, finished: false,
      };
      const events = [];
      if (!run.finished) {
        const score = Number(params.get("score"));
        if (Number.isSafeInteger(score) && score >= 0 && !recordScore(sessionId, run, score, response)) return;
        events.push(runEvent("run_finished", sessionId, run, roomId, "replay"));
      }
      events.push(runEvent("run_replayed", sessionId, next, roomId));
      archiveEvents(now, events);
      runs.set(sessionId, next);
      sendJson(response, 200, { runId: next.id });
      return;
    }
    const rawScore = params.get("score");
    const score = Number(rawScore);
    if (rawScore === null || !Number.isSafeInteger(score) || score < 0) {
      sendJson(response, 400, { error: "Invalid score." });
      return;
    }
    if (!run.finished && !recordScore(sessionId, run, score, response)) return;
    if (!run.finished) run.lives = Math.min(run.lives, lives);
    sendJson(response, 200, {});
  } else {
    response.writeHead(405, {
      Allow: pathname === "/api/round" ? "GET" :
        pathname === "/api/round/ready" ? "POST, DELETE" : "POST",
    }).end();
  }
}

const server = createServer(async (request, response) => {
  const [pathname, query] = request.url.split("?", 2);
  const sessionId = request.headers.cookie?.match(/(?:^|;\s*)travel_participant=([\w-]+)/)?.[1];

  if (pathname === "/api/join-link" && request.method === "GET") {
    joinLink(request, response);
    return;
  }

  if (["/api/round", "/api/round/ready", "/api/round/play", "/api/round/countdown",
    "/api/round/finish", "/api/round/replay", "/api/round/score", "/api/round/end"].includes(pathname)) {
    handleRound(request, response, pathname, query, sessionId);
    return;
  }

  if (pathname === "/api/participants") {
    if (request.method === "GET") {
      const now = Date.now();
      const players = Array.from(participants, ([id, { publicId, nickname, bestScore }]) => {
        const run = runs.get(id);
        const start = run && !run.finished ? run.startAt : undefined;
        const status = start !== undefined && start <= now ? "running" :
          readyPlayers.has(id) || start !== undefined ? "ready" : "";
        const score = run && run.startAt <= now ? run.score : null;
        return {
          publicId, nickname, status, score, bestScore,
          lives: score === null ? null : run.lives,
          deaths: run?.deaths ?? 0,
          themeId: run?.themeId ?? THEMES[0].id,
        };
      });
      const completed = roomId === null && players.some(({ score }) => score !== null);
      sendJson(response, 200, players, { "X-Travel-Results": completed ? "final" : "live" });
    } else if (request.method === "POST") {
      try {
        await join(request, response, sessionId);
      } catch {
        if (!response.destroyed && !response.headersSent) {
          sendJson(response, 400, { error: "Could not read the request." });
        }
      }
    } else {
      response.writeHead(405, { Allow: "GET, POST" }).end();
    }
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  if ((pathname === "/" || pathname === "/index.html") &&
      new URLSearchParams(query).get("scene") === "movement" &&
      !participants.has(sessionId)) {
    response.writeHead(302, { Location: "/", "Cache-Control": "no-store" }).end();
    return;
  }
  const file = routes.get(pathname) ??
    (/^\/src\/(?:[\w-]+\/)*[\w-]+\.(?:js|css|png|jpe?g|mp3|ttf)$/.test(pathname)
      ? pathname.slice(1)
      : undefined);
  if (!file) {
    response.writeHead(404).end();
    return;
  }

  let handle;
  try {
    handle = await open(fileURLToPath(new URL(file, import.meta.url)));
    const { size } = await handle.stat();
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(file)],
      "Content-Length": size,
    });
    if (request.method === "HEAD") {
      response.end();
    } else {
      await pipeline(handle.createReadStream(), response);
    }
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
    } else {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  } finally {
    await handle?.close();
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, process.env.HOST ?? "0.0.0.0", () => {
  const { address, port: listeningPort } = server.address();
  if (address === "0.0.0.0" || address === "::") {
    const addresses = lanAddresses();
    for (const ip of addresses) {
      console.log(`TRAVEL (LAN) — http://${ip}:${listeningPort}`);
    }
    if (!addresses.length) {
      console.log(`TRAVEL (local) — http://127.0.0.1:${listeningPort}`);
    }
    return;
  }
  const host = address.includes(":") ? `[${address}]` : address;
  console.log(`TRAVEL — http://${host}:${listeningPort}`);
});
