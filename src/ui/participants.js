const list = document.querySelector("#participants");
const status = document.querySelector("#participants-status");
const play = document.querySelector("#start-round");
const roundStatus = document.querySelector("#round-status");
const countdown = document.querySelector("#round-countdown");
const scoreTable = document.querySelector("#live-scores");
const scoreRows = scoreTable.tBodies[0];
const scoresStatus = document.querySelector("#scores-status");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let starting = false;
let countdownEndsAt = 0;
let playVisible = false;

function renderCountdown() {
  const seconds = Math.max(0, Math.ceil((countdownEndsAt - performance.now()) / 1000));
  countdown.hidden = seconds === 0;
  if (seconds > 0) countdown.textContent = String(seconds);
  play.hidden = !playVisible || seconds > 0;
  play.disabled = starting || seconds > 0;
}

play.addEventListener("click", async () => {
  starting = true;
  renderCountdown();
  roundStatus.textContent = "";
  const sentAt = performance.now();
  try {
    const response = await fetch("/api/round/play", { method: "POST" });
    const data = await response.json();
    if (response.ok) {
      countdownEndsAt = (performance.now() + sentAt) / 2 + data.remainingMs;
      playVisible = false;
    } else {
      roundStatus.textContent = data.error;
    }
  } catch {
    roundStatus.textContent = "Could not reach the server. Try again.";
  } finally {
    starting = false;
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
    if (countdownEndsAt === previousDeadline) {
      countdownEndsAt = (performance.now() + sentAt) / 2 + state.remainingMs;
      playVisible = state.playVisible;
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
  const ranked = participants.filter(({ score, bestScore }) => score !== null || bestScore !== null)
    .sort((a, b) => best(b) - best(a) || a.nickname.localeCompare(b.nickname));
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
    }
    row.cells[0].textContent = `#${index + 1}`;
    row.cells[1].textContent = nickname;
    row.cells[2].textContent = score === null ? "—" : String(score).padStart(5, "0");
    row.cells[3].textContent = String(best(player)).padStart(5, "0");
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
}

async function refresh() {
  try {
    const response = await fetch("/api/participants");
    if (!response.ok) throw new Error("Could not load the participant list.");
    const participants = await response.json();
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
    renderScores(participants);
  } catch {
    status.textContent = "Could not refresh the participant list.";
    scoresStatus.textContent = "Could not refresh live scores.";
  } finally {
    window.setTimeout(refresh, 500);
  }
}

refresh();
refreshCountdown();
