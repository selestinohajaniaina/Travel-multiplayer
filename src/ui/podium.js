const podium = document.querySelector("#podium");
let shown = false;
let stopFireworks;
const colors = ["#f2bd55", "#ff737d", "#82dbff", "#a3ec9d", "#dfb6ff"];

podium?.addEventListener("close", () => {
  if (podium.open) return;
  stopFireworks?.();
  stopFireworks = undefined;
  const effects = podium.querySelector(".podium-effects");
  effects.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
  effects.replaceChildren();
});

function celebrate(effects) {
  const random = (min, max) => min + Math.random() * (max - min);
  const particle = (className, x, y, color) => {
    const element = document.createElement("span");
    element.className = className;
    Object.assign(element.style, { left: x, top: y, backgroundColor: color });
    effects.append(element);
    return element;
  };

  for (let i = 0; i < 52; i++) {
    const star = i % 4 === 0;
    const spiral = !star && i % 3 === 0;
    const shape = star ? "podium-star" : spiral ? "podium-streamer" : "podium-confetti";
    const color = star ? (i % 8 === 0 ? "#fff5c4" : "#ffffff") : colors[i % colors.length];
    const piece = particle(shape, `${random(0, 100)}%`, "-30px", color);
    const drift = random(-105, 105);
    const spin = random(-420, 420);
    const keyframes = star ? [
      { transform: "translateY(-15px) scale(0.65)", opacity: 0 },
      { offset: 0.28, transform: "translateY(24vh) scale(1)", opacity: 1 },
      { offset: 0.5, transform: "translateY(52vh) scale(0.7)", opacity: 0.32 },
      { offset: 0.72, transform: "translateY(74vh) scale(1.15)", opacity: 1 },
      { transform: "translateY(105vh) scale(0.7)", opacity: 0 },
    ] : [
      { transform: "translate(0, -15px) rotate(0deg)", opacity: 0 },
      { offset: 0.26, transform: `translate(${drift * 0.55}px, 24vh) rotate(${spin * 0.25}deg) rotateY(50deg)`, opacity: 1 },
      { offset: 0.58, transform: `translate(${-drift * 0.25}px, 56vh) rotate(${spin * 0.58}deg) rotateY(170deg)`, opacity: 1 },
      { offset: 0.85, opacity: 0.95 },
      { transform: `translate(${drift}px, 105vh) rotate(${spin}deg) rotateY(360deg)`, opacity: 0 },
    ];
    piece.animate(keyframes, {
      delay: random(0, 1300),
      duration: star ? random(4200, 6200) : random(2650, 4600),
      iterations: Infinity,
      fill: "both",
    });
  }

  stopFireworks = launchFireworks(effects, random);
}

function launchFireworks(effects, random) {
  const canvas = document.createElement("canvas");
  canvas.className = "podium-fireworks";
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  effects.prepend(canvas);
  const rockets = [];
  let sparks = [];
  let previousTime;
  let nextLaunch = 0;
  let frame;

  function trail(x, y, endX, endY, color, opacity, width) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = color;
    ctx.globalAlpha = opacity;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function draw(time) {
    const width = effects.clientWidth;
    const height = effects.clientHeight;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    const dt = Math.min((time - (previousTime ?? time)) / 1000, 0.032);
    previousTime = time;
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";

    if (time >= nextLaunch && width && height) {
      rockets.push({
        from: random(0.15, 0.85), target: random(0.16, 0.84),
        rise: random(0.57, 0.8), age: 0, duration: random(0.65, 1.05),
        color: colors[Math.floor(random(0, colors.length))],
      });
      nextLaunch = time + random(460, 850);
    }

    for (let i = rockets.length - 1; i >= 0; i--) {
      const rocket = rockets[i];
      rocket.age += dt;
      const progress = Math.min(1, rocket.age / rocket.duration);
      const x = width * (rocket.from + (rocket.target - rocket.from) * progress);
      const y = height * (1 - rocket.rise * progress * (2 - progress));
      if (progress < 1) {
        const tail = Math.min(68, 16 + height * 0.045 * (1 - progress));
        trail(x, y, x - (rocket.target - rocket.from) * 16, y + tail, rocket.color, 0.8, 3);
        trail(x, y, x, y + 5, "#fff6df", 1, 4);
        continue;
      }
      rockets.splice(i, 1);
      const speed = Math.min(width, height) * random(0.32, 0.55);
      const phase = random(0, Math.PI * 2);
      for (let j = 0; j < 72; j++) {
        const angle = phase + j * Math.PI * 2 / 72 + random(-0.055, 0.055);
        const velocity = speed * random(0.38, 1.15);
        sparks.push({
          x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity,
          life: random(0.9, 1.9), age: 0, color: j % 9 ? rocket.color : "#fff6df",
        });
      }
    }

    sparks = sparks.filter((spark) => {
      spark.age += dt;
      if (spark.age >= spark.life) return false;
      const drag = Math.exp(-1.15 * dt);
      spark.vx *= drag;
      spark.vy = spark.vy * drag + 115 * dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      const fade = (1 - spark.age / spark.life) ** 1.5;
      trail(spark.x, spark.y, spark.x - spark.vx * 0.065, spark.y - spark.vy * 0.065,
        spark.color, fade * random(0.78, 1), 2.2);
      return true;
    });
    frame = window.requestAnimationFrame(draw);
  }

  frame = window.requestAnimationFrame(draw);
  return () => window.cancelAnimationFrame(frame);
}

export function updatePodium(completed, ranked) {
  if (!podium) return;
  if (!completed) {
    shown = false;
    if (podium.open) podium.close();
    return;
  }
  if (shown) return;
  const winners = ranked.filter(({ score }) => score !== null).slice(0, 3);
  if (!winners.length) return;

  podium.querySelector(".podium-winners").replaceChildren(...winners.map(({ nickname, score }, index) => {
    const card = document.createElement("li");
    card.className = `podium-place place-${index + 1}`;
    const rank = document.createElement("span");
    rank.className = "podium-rank";
    rank.textContent = `#${index + 1}`;
    const name = document.createElement("strong");
    name.textContent = nickname;
    const points = document.createElement("span");
    points.className = "podium-points";
    points.textContent = String(score).padStart(5, "0");
    card.append(rank, name, points);
    return card;
  }));

  shown = true;
  podium.showModal();
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    celebrate(podium.querySelector(".podium-effects"));
  }
}
