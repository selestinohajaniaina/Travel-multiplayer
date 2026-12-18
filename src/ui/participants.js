import { updatePodium } from "./podium.js";
import { updateTravelRoute } from "./travelRoute.js";

const list = document.querySelector("#participants");
const status = document.querySelector("#participants-status");
const play = document.querySelector("#start-round");
const endRoom = document.querySelector("#end-room");
const roundStatus = document.querySelector("#round-status");
const countdown = document.querySelector("#round-countdown");
const scoreTable = document.querySelector("#live-scores");
const scoreRows = scoreTable.tBodies[0];
const scoresStatus = document.querySelector("#scores-status");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let roomRequestPending = false;
let roomActive = false;
let countdownEndsAt = 0;
let playVisible = false;

function renderCountdown() {
  const seconds = Math.max(0, Math.ceil((countdownEndsAt - performance.now()) / 1000));
  countdown.hidden = seconds === 0;
  if (seconds > 0) countdown.textContent = String(seconds);
  play.hidden = !playVisible || seconds > 0;
  play.disabled = roomRequestPending || seconds > 0;
  endRoom.hidden = !roomActive;
  endRoom.disabled = roomRequestPending;
}

play?.addEventListener("click", async () => {
  roomRequestPending = true;
  renderCountdown();
  roundStatus.textContent = "";
  const sentAt = performance.now();
  try {
    const response = await fetch("/api/round/play", { method: "POST" });
    const data = await response.json();
    if (response.ok) {
      countdownEndsAt = (performance.now() + sentAt) / 2 + data.remainingMs;
      playVisible = false;
      roomActive = true;
      roundStatus.textContent = "";
    } else {
      roundStatus.textContent = data.error;
    }
  } catch {
    roundStatus.textContent = "Could not reach the server. Try again.";
  } finally {
    roomRequestPending = false;
    renderCountdown();
  }
});

endRoom?.addEventListener("click", async () => {
  roomRequestPending = true;
  renderCountdown();
  roundStatus.textContent = "";
  try {
    const response = await fetch("/api/round/end", { method: "POST" });
    if (!response.ok) throw new Error("Could not end the room.");
    countdownEndsAt = 0;
    roomActive = false;
    roundStatus.textContent = "Room ended.";
  } catch {
    roundStatus.textContent = "Could not end the room. Try again.";
  } finally {
    roomRequestPending = false;
    renderCountdown();
  }
});

async function refreshCountdown() {
  const previousDeadline = countdownEndsAt;
  const sentAt = performance.now();
  try {
    const response = await fetch("/api/round/countdown");
    if (!response.ok) return;
    const state = await response.json();
    if (!roomRequestPending && countdownEndsAt === previousDeadline) {
      countdownEndsAt = (performance.now() + sentAt) / 2 + state.remainingMs;
      playVisible = state.playVisible;
      roomActive = state.roomActive;
    }
  } catch {
    // Keep the last known deadline during a temporary disconnect.
  } finally {
    renderCountdown();
    window.setTimeout(refreshCountdown, 250);
  }
}

function renderScores(participants) {
  const best = ({ score, bestScore }) => Math.max(score ?? 0, bestScore ?? 0);
  const rankScore = scoreTable.dataset.rankBy === "score" ? ({ score }) => score ?? -1 : best;
  const ranked = participants.filter(({ score, bestScore }) => score !== null || bestScore !== null)
    .sort((a, b) => rankScore(b) - rankScore(a) || a.nickname.localeCompare(b.nickname));
  const previous = Array.from(scoreRows.rows);
  const byPlayer = new Map(previous.map((row) => [row.dataset.playerId, row]));
  const reordered = previous.length !== ranked.length ||
    ranked.some(({ publicId }, index) => previous[index].dataset.playerId !== publicId);
  const positions = reordered && !reducedMotion.matches
    ? new Map(previous.map((row) => [row, row.getBoundingClientRect().top]))
    : new Map();

  const rows = ranked.map((player, index) => {
    const { publicId, nickname, score } = player;
    let row = byPlayer.get(publicId);
    if (!row) {
      row = document.createElement("tr");
      row.dataset.playerId = publicId;
      row.insertCell();
      row.insertCell();
      row.insertCell();
      row.insertCell();
      row.insertCell();
      row.insertCell();
    }
    row.cells[0].textContent = `#${index + 1}`;
    row.cells[1].textContent = nickname;
    row.cells[2].textContent = score === null ? "—" : String(score).padStart(5, "0");
    row.cells[3].textContent = String(best(player)).padStart(5, "0");
    row.cells[5].textContent = String(player.deaths ?? 0);
    const lifeCell = row.cells[4];
    const lives = player.lives;
    if (lifeCell.dataset.lives !== String(lives)) {
      lifeCell.dataset.lives = String(lives);
      if (Number.isInteger(lives)) {
        lifeCell.setAttribute("aria-label", `${lives} of 3 lives remaining`);
        lifeCell.replaceChildren(...Array.from({ length: 3 }, (_, index) => {
          const heart = document.createElement("span");
          heart.className = index < lives ? "life-heart" : "life-heart spent";
          heart.setAttribute("aria-hidden", "true");
          return heart;
        }));
      } else {
        lifeCell.removeAttribute("aria-label");
        lifeCell.textContent = "—";
      }
    }
    return row;
  });

  if (reordered) {
    previous.forEach((row) => row.getAnimations().forEach((animation) => animation.cancel()));
    scoreRows.replaceChildren(...rows);
    for (const row of rows) {
      if (!positions.has(row)) continue;
      const distance = positions.get(row) - row.getBoundingClientRect().top;
      if (Math.abs(distance) < 1) continue;
      row.animate([{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }],
        { duration: 320, easing: "ease-out" });
    }
  }
  scoreTable.hidden = rows.length === 0;
  scoresStatus.textContent = rows.length ? "" : "No scores yet.";
  return ranked;
}

async function refresh() {
  try {
    const response = await fetch("/api/participants");
    if (!response.ok) throw new Error("Could not load the participant list.");
    const participants = await response.json();
    renderParticipants(participants);
    const ranked = renderScores(participants);
    updateTravelRoute(participants);
    updatePodium(response.headers.get("X-Travel-Results") === "final", ranked);
  } catch {
    if (status) status.textContent = "Could not refresh the participant list.";
    scoresStatus.textContent = "Could not refresh live scores.";
  } finally {
    window.setTimeout(refresh, 500);
  }
}

function renderParticipants(participants) {
  if (!list) return;
  list.replaceChildren(...participants.map(({ nickname, status: playerStatus }) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = nickname;
    item.append(name);
    if (playerStatus === "ready" || playerStatus === "running") {
      const label = document.createElement("span");
      label.classList.add("player-status", playerStatus);
      label.textContent = playerStatus.toUpperCase();
      item.append(label);
    }
    return item;
  }));
  status.textContent = participants.length ? "" : "No participants yet.";
}

async function showJoinLink() {
  const status = document.querySelector("#join-link-status");
  try {
    const response = await fetch("/api/join-link");
    if (!response.ok) throw new Error("Could not load the join link.");
    const { url, qrCode } = await response.json();
    if (!url) {
      status.textContent = "No local network address is available.";
      return;
    }
    const link = document.querySelector("#join-link-address");
    link.href = url;
    link.textContent = url;
    link.hidden = false;
    const image = document.querySelector("#join-link-qr");
    image.src = qrCode;
    image.hidden = false;
    status.textContent = "";
  } catch {
    status.textContent = "Could not load the join link.";
  }
}

if (document.querySelector("#join-link-title")) showJoinLink();
refresh();
if (play) refreshCountdown();

