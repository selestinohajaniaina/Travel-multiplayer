const list = document.querySelector("#participants");
const status = document.querySelector("#participants-status");
const play = document.querySelector("#start-round");
const roundStatus = document.querySelector("#round-status");
const countdown = document.querySelector("#round-countdown");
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
  } catch {
    status.textContent = "Could not refresh the participant list.";
  } finally {
    window.setTimeout(refresh, 1000);
  }
}

refresh();
refreshCountdown();
