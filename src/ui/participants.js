const list = document.querySelector("#participants");
const status = document.querySelector("[role=status]");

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
