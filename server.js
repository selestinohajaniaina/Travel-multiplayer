import { open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const routes = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/participants", "public/participants.html"],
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

const participants = new Map();
const readyPlayers = new Set();
const assignedStarts = new Map();
const countdownMs = 5000;
let roundStartsAt = 0;

function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  }).end(JSON.stringify(data));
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
  participants.set(id, { nickname });
  sendJson(response, 200, { nickname }, {
    "Set-Cookie": `travel_participant=${id}; Path=/; HttpOnly; SameSite=Lax`,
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
      remainingMs: Math.max(0, roundStartsAt - now),
      playVisible: roundStartsAt === 0 || (now >= roundStartsAt && readyPlayers.size > 0),
    });
    return;
  }
  if (pathname === "/api/round/play" && request.method === "POST") {
    if (roundStartsAt > now || !readyPlayers.size) {
      const error = roundStartsAt > now
        ? "A countdown is already in progress."
        : "No players are ready yet.";
      sendJson(response, 409, { error });
      return;
    }
    roundStartsAt = now + countdownMs;
    for (const id of readyPlayers) assignedStarts.set(id, roundStartsAt);
    readyPlayers.clear();
    sendJson(response, 200, { remainingMs: countdownMs });
    return;
  }
  if (!participants.has(sessionId)) {
    sendJson(response, 401, { error: "Join TRAVEL first." });
    return;
  }
  if (pathname === "/api/round" && request.method === "GET") {
    const start = assignedStarts.get(sessionId);
    const remainingMs = start === undefined ? null : Math.max(0, start - now);
    sendJson(response, 200, { remainingMs, startAt: start ?? null });
  } else if (pathname === "/api/round/ready" && request.method === "DELETE") {
    const start = assignedStarts.get(sessionId);
    if (start !== undefined) {
      sendJson(response, 409, { remainingMs: Math.max(0, start - now), startAt: start });
      return;
    }
    readyPlayers.delete(sessionId);
    sendJson(response, 200, {});
  } else if (pathname === "/api/round/ready" && request.method === "POST") {
    if (roundStartsAt > now) {
      sendJson(response, 409, { error: "A countdown is in progress. Try again shortly." });
      return;
    }
    assignedStarts.delete(sessionId);
    readyPlayers.add(sessionId);
    sendJson(response, 200, {});
  } else if (pathname === "/api/round/finish" && request.method === "POST") {
    const startAt = new URLSearchParams(query).get("startAt");
    if (startAt !== null && assignedStarts.get(sessionId) === Number(startAt)) {
      assignedStarts.delete(sessionId);
    }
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

  if (["/api/round", "/api/round/ready", "/api/round/play", "/api/round/countdown", "/api/round/finish"].includes(pathname)) {
    handleRound(request, response, pathname, query, sessionId);
    return;
  }

  if (pathname === "/api/participants") {
    if (request.method === "GET") {
      const now = Date.now();
      const players = Array.from(participants, ([id, { nickname }]) => {
        const start = assignedStarts.get(id);
        const status = start !== undefined && start <= now ? "running" :
          readyPlayers.has(id) || start !== undefined ? "ready" : "";
        return { nickname, status };
      });
      sendJson(response, 200, players);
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
server.listen(port, process.env.HOST ?? "127.0.0.1", () => {
  const address = server.address();
  console.log(`TRAVEL — http://${address.address}:${address.port}`);
});
