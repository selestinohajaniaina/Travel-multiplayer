import { THEMES } from "../scenes/runner/themes.js";

const route = document.querySelector("#travel-route");
const stops = new Map();
const markers = new Map();

if (route) {
  for (const { id, name } of [...THEMES].reverse()) {
    const stop = document.createElement("li");
    const title = document.createElement("span");
    title.className = "route-stop-title";
    title.textContent = name;
    const players = document.createElement("div");
    players.className = "route-stop-players";
    stop.append(title, players);
    route.append(stop);
    stops.set(id, players);
  }
}

export function updateTravelRoute(participants) {
  if (!route) return;
  const stillPresent = new Set(participants.map(({ publicId }) => publicId));
  const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const moves = [];

  for (const { publicId, nickname, themeId } of participants) {
    const destination = stops.get(themeId) ?? stops.get(THEMES[0].id);
    let marker = markers.get(publicId);
    if (!marker) {
      marker = document.createElement("span");
      marker.className = "route-player";
      markers.set(publicId, marker);
    }
    if (animate && marker.parentElement && marker.parentElement !== destination) {
      moves.push([marker, marker.getBoundingClientRect()]);
    }
    if (marker.textContent !== nickname) marker.textContent = nickname;
  }

  for (const [id, marker] of markers) {
    if (stillPresent.has(id)) continue;
    marker.getAnimations().forEach((animation) => animation.cancel());
    marker.remove();
    markers.delete(id);
  }

  for (const { publicId, themeId } of participants) {
    const marker = markers.get(publicId);
    const destination = stops.get(themeId) ?? stops.get(THEMES[0].id);
    if (marker.parentElement === destination) continue;
    marker.getAnimations().forEach((animation) => animation.cancel());
    destination.append(marker);
  }

  for (const [marker, previous] of moves) {
    const current = marker.getBoundingClientRect();
    marker.animate([
      { transform: `translate(${previous.left - current.left}px, ${previous.top - current.top}px)` },
      { transform: "translate(0, 0)" },
    ], { duration: 650, easing: "ease-in-out" });
  }
}
