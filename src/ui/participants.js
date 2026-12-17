const list = document.querySelector("#participants");
const status = document.querySelector("#participants-status");
const play = document.querySelector("#start-round");
const roundStatus = document.querySelector("#round-status");
const countdown = document.querySelector("#round-countdown");
let starting = false;
let countdownEndsAt = 0;

function renderCountdown() {
  const seconds = Math.max(0, Math.ceil((countdownEndsAt - performance.now()) / 1000));
  countdown.hidden = seconds === 0;
  if (seconds > 0) countdown.textContent = String(seconds);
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
    const { remainingMs } = await response.json();
    if (countdownEndsAt === previousDeadline) {
      countdownEndsAt = (performance.now() + sentAt) / 2 + remainingMs;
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
    list.replaceChildren(...participants.map(({ nickname }) => {
      const item = document.createElement("li");
      item.textContent = nickname;
      return item;
    }));
    status.textContent = participants.length ? "" : "No participants yet.";
  } catch {
    status.textContent = "Could not refresh the participant list.";
  } finally {
    window.setTimeout(refresh, 3000);
  }
}

refresh();
refreshCountdown();
