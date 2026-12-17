import Phaser from "phaser";
import createCourseTextures from "./runner/createCourseTextures.js";
import RunnerCourse from "./runner/RunnerCourse.js";
import { compactMobileButton, configureButtonInput } from "../ui/configureButtonInput.js";
import { THEMES, THEME_STEP } from "./runner/themes.js";
import createKeyboardMenu from "../ui/createKeyboardMenu.js";
import {
  PLAYER_SPRITES,
  createPlayerSpriteAnimations,
  loadPlayerSprites,
} from "./runner/playerSprites.js";

const fontUrl = new URL("../assets/fonts/SuperPixel.ttf", import.meta.url).href;
const clickUrl = new URL("../assets/song/popup.mp3", import.meta.url).href;
const songUrl = new URL("../assets/song/startup.mp3", import.meta.url).href;
const runSongUrl = new URL("../assets/song/step-1.mp3", import.meta.url).href;
const obstacleSongUrl = new URL("../assets/song/pick-up.mp3", import.meta.url).href;

const BUTTON_HEIGHT = 50;
const BUTTON_COUNT = 4;
const SUPER_PIXEL_FAMILY = "SuperPixel";
const isSuperPixelLoaded = () =>
  Array.from(document.fonts).some(
    (font) =>
      font.family.replace(/["']/g, "") === SUPER_PIXEL_FAMILY &&
      font.status === "loaded"
  );
const COLORS = {
  normal: 0x6f321b,
  hover: 0x934821,
  pressed: 0x4c2116,
  selected: 0x3f7d32,
  border: 0xf2bd55,
};

const JUMP_SPEED = 610;
// const BASE_SPEED = 310;
const BASE_SPEED = 150;
const MAX_SPEED = 560;
const PLAYER_X_RATIO = 0.23;
const MOBILE_PLAYER_X_RATIO = 0.08;
const GRASS_SCALE = 0.625;
const GRASS_HEIGHT = 50;
const STATE = { READY: "ready", RUNNING: "running", OVER: "game-over" };
const MAX_LIVES = 3;
const INVINCIBLE_MS = 1600; // durée d'invulnérabilité après un coup

export default class MovementScene extends Phaser.Scene {
  constructor() {
    super("Movement");
  }

  preload() {
    THEMES.forEach((t) => this.load.image(`runner-bg-${t.id}`, t.url));
    if (!isSuperPixelLoaded()) {
      this.load.font(SUPER_PIXEL_FAMILY, fontUrl, "truetype");
    }
    loadPlayerSprites(this);
    this.load.audio("click-move", clickUrl);
    this.load.audio("song-move", songUrl);
    this.load.audio("run-song-move", runSongUrl);
    this.load.audio("obstacle-song-move", obstacleSongUrl);
  }

  create() {
    this.rng = new Phaser.Math.RandomDataGenerator();
    this.createRunnerTextures();
    this.createEnvironment();
    createPlayerSpriteAnimations(this);
    this.createPlayer();
    this.course = new RunnerCourse(this);
    this.createSounds();
    this.createInterface();
    this.createControls();

    this.physics.add.collider(this.player, this.ground);
    this.physics.add.overlap(
      this.player,
      this.course.hazards,
      this.handleObstacleCollision,
      undefined,
      this
    );
    this.physics.add.collider(
      this.player,
      this.course.platforms,
      undefined,
      this.canLandOnPlatform,
      this
    );

    this.scale.on("resize", this.layout, this);
    this.input.on("pointerdown", this.handleAction, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off("resize", this.layout, this);
      this.input.off("pointerdown", this.handleAction, this);
    });

    this.layout({ width: this.scale.width, height: this.scale.height });
    this.roundController = new AbortController();
    this.waitingForRound = false;
    this.requestingRound = false;
    this.roundPollActive = false;
    this.countdownEndsAt = null;
    this.runId = null;
    this.roomId = null;
    this.readyChangedAt = 0;
    const onPageHide = (event) => {
      if (event.persisted) return;
      if (this.runId !== null) {
        this.finishRound();
      } else if (this.waitingForRound) {
        fetch("/api/round/ready", { method: "DELETE", keepalive: true }).catch(() => {});
      }
    };
    window.addEventListener("pagehide", onPageHide);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener("pagehide", onPageHide);
      this.roundController.abort();
      clearTimeout(this.roundPoll);
    });
    this.resetGame();

    this.moveSong.play();
  }

  createSounds() {
    this.clickSong = this.sound.add("click-move", {
      loop: false,
    });
    this.runSong = this.sound.add("run-song-move", {
      loop: true,
    });
    this.obstacleSong = this.sound.add("obstacle-song-move", {
      loop: false,
    });
    this.moveSong = this.sound.add("song-move", {
      loop: true,
    });
  }

  createRunnerTextures() {
    createCourseTextures(this);
  }

  createEnvironment() {
    const first = THEMES[0];
    this.currentTheme = first;
    this.changingTheme = false;
    this.sky = this.add
      .rectangle(0, 0, 10, 10, first.sky)
      .setOrigin(0)
      .setDepth(-10);
    this.background = this.add
      .tileSprite(0, 0, 10, 10, `runner-bg-${first.id}`)
      .setOrigin(0)
      .setAlpha(0.68)
      .setDepth(-9);
    this.vegasStars = Array.from({ length: 24 }, (_, index) => ({
      shape: this.add.star(0, 0, 5, 4, Phaser.Math.Between(8, 13), 0xffdf79)
        .setStrokeStyle(1, 0xfff4c2)
        .setDepth(4)
        .setVisible(false),
      x: (index + Phaser.Math.FloatBetween(0.2, 0.8)) / 24,
      phase: Phaser.Math.FloatBetween(0, 1),
      speed: Phaser.Math.FloatBetween(0.11, 0.22),
      spin: Phaser.Math.FloatBetween(-1.6, 1.6),
    }));
    this.createTravelClues();
    this.distantPlants = this.add
      .tileSprite(0, 0, 10, 170, `course-distant-plants-${first.id}`)
      .setOrigin(0)
      .setDepth(-5);
    this.groundVisual = this.add
      .tileSprite(0, 0, 10, 96, `course-ground-${first.id}`)
      .setOrigin(0)
      .setDepth(1);
    this.foregroundGrass = this.add
      .tileSprite(0, 0, 10, GRASS_HEIGHT, `course-grass-${first.id}`)
      .setOrigin(0)
      .setTileScale(GRASS_SCALE)
      .setDepth(3)
      .setAlpha(0.8);

    this.ground = this.add.rectangle(0, 0, 10, 32, 0x000000, 0);
    this.ground.setOrigin(0.5, 0);
    this.physics.add.existing(this.ground, true);
  }

  createPlayer() {
    this.characterIndex = 0;
    this.character = PLAYER_SPRITES[this.characterIndex];
    this.player = this.physics.add.sprite(0, 0, this.character.texture, 0);
    this.player.setDepth(6).setCollideWorldBounds(true);
    this.currentPlayerAnimation = null;
    this.applyCharacter(this.characterIndex);
  }

  createControls() {
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys({
      jump: Phaser.Input.Keyboard.KeyCodes.SPACE,
      restart: Phaser.Input.Keyboard.KeyCodes.R,
      back: Phaser.Input.Keyboard.KeyCodes.ESC,
      charPrev: Phaser.Input.Keyboard.KeyCodes.A,
      charNext: Phaser.Input.Keyboard.KeyCodes.D,
    });
  }

  createInterface() {
    const style = {
      fontFamily: "SuperPixel, monospace",
      color: "#fff4c2",
      stroke: "#2c2418",
      strokeThickness: 5,
    };
    this.scoreText = this.add
      .text(20, 18, "SCORE 00000", { ...style, fontSize: "19px" })
      .setDepth(20);
    this.messageText = this.add
      .text(0, 0, "", {
        ...style,
        fontSize: "22px",
        align: "center",
        lineSpacing: 12,
      })
      .setOrigin(0.5)
      .setDepth(20);

    this.themeText = this.add
      .text(0, 0, "", {
        ...style,
        fontSize: "44px",
        strokeThickness: 8,
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setDepth(25)
      .setAlpha(0);

    this.buttons = [];
    this.createButton(["READY", "READY"], 0);
    this.replayButton = this.createButton(["REPLAY", "REPLAY"], 0);
    this.unreadyButton = this.createButton(["UNREADY", "UNREADY"], 0);
    this.createButton(["Home", "Startup"], 1);

    this.keyboardMenu = createKeyboardMenu(this, {
      getButtons: () => this.buttons,
      setSelected: (b, on) =>
        this.setButtonState(b, on ? "selected" : "normal"),
      activate: (b) => b.activate(),
    });

    this.createHearts();
    this.createCharacterPicker();
  }

  layout({ width, height }) {
    this.physics.world.setBounds(0, 0, width, height);
    this.groundY = Math.max(280, height - 92);

    this.layoutScenery(width, height);

    this.ground.setPosition(width / 2, this.groundY).setSize(width, 32);
    this.ground.body.setSize(width, 32);
    this.ground.body.updateFromGameObject();
    this.course.relayout(this.groundY);

    const playerXRatio = this.scale.scaleMode === Phaser.Scale.EXPAND
      ? MOBILE_PLAYER_X_RATIO
      : PLAYER_X_RATIO;
    this.playerX = Phaser.Math.Clamp(width * playerXRatio, 100, 300);
    this.player.setX(this.playerX);
    if (this.isPlayerGrounded() || this.state !== STATE.RUNNING) {
      this.placePlayerOnGround();
    }
    this.messageText.setPosition(width / 2, Math.max(110, height * 0.32));

    const themeSize = Phaser.Math.Clamp(width / 18, 24, 56);
    this.themeText.setFontSize(`${themeSize}px`).setPosition(width / 2, 24);

    this.layoutHearts(width);
    this.layoutPicker(width, height);

    this.layoutButtons({ width, height });
    this.layoutTexts({ width, height });
  }

  resetGame() {
    this.lives = MAX_LIVES;
    this.clearInvincibility();
    this.updateHearts(false);

    this.pendingTheme = null;
    this.themeStartScore = 0;
    this.cameras.main.resetFX();
    this.changingTheme = false;
    this.distance = 0;
    this.runTime = 0;
    this.scrollSpeed = BASE_SPEED;
    this.applyTheme(THEMES[0]);
    this.course.reset(this.groundY, this.scale.width);
    this.player.setVelocity(0, 0).setAcceleration(0, 0).setFlipX(false);
    this.placePlayerOnGround();
    this.scoreText.setText("SCORE 00000");

    this.state = STATE.READY;
    this.playPlayerAnimation(this.animKey("idle"));
    this.messageText
      .setText("PRESS READY TO JOIN THE NEXT ROUND")
      .setVisible(true);
    this.toggleHideButtons(true);
  }

  async setRoundReady(ready) {
    if (this.requestingRound || this.countdownEndsAt !== null) return;
    if (ready === this.waitingForRound) return;

    const { signal } = this.roundController;
    this.requestingRound = true;
    const sentAt = performance.now();
    try {
      const response = await fetch("/api/round/ready", {
        method: ready ? "POST" : "DELETE",
        signal,
      });
      const data = await response.json();
      if (signal.aborted) return;
      if (!ready && response.status === 409 && typeof data.remainingMs === "number") {
        this.beginCountdown(data.remainingMs, sentAt, data.runId, data.roomId);
        return;
      }
      if (!response.ok) {
        if (this.countdownEndsAt === null) this.messageText.setText(data.error);
        return;
      }
      this.waitingForRound = ready;
      this.readyChangedAt = performance.now();
      this.toggleHideButtons(true);
      this.messageText.setText(ready ? "READY\nWAITING FOR PLAY" :
        this.state === STATE.OVER ? `GAME OVER\nFINAL SCORE ${this.formatScore()}` :
          "PRESS READY TO JOIN THE NEXT ROUND");
      if (ready && !this.roundPollActive) this.pollRound();
    } catch {
      if (!signal.aborted && this.countdownEndsAt === null) {
        this.messageText.setText("COULD NOT REACH THE SERVER. TRY AGAIN.");
      }
    } finally {
      if (!signal.aborted) this.requestingRound = false;
    }
  }

  async pollRound() {
    if (!this.waitingForRound && this.roomId === null) {
      this.roundPollActive = false;
      return;
    }
    this.roundPollActive = true;
    const { signal } = this.roundController;
    const sentAt = performance.now();
    try {
      const response = await fetch("/api/round", { signal });
      if (!response.ok) throw new Error("Could not load the round.");
      const { remainingMs, runId, roomId, ready } = await response.json();
      if (signal.aborted || sentAt < this.readyChangedAt) return;
      if (this.roomId !== null && roomId !== this.roomId) {
        this.leaveEndedRoom();
      } else if (this.waitingForRound && this.roomId === null) {
        if (remainingMs !== null) this.beginCountdown(remainingMs, sentAt, runId, roomId);
        else if (!ready) this.leaveEndedRoom();
      }
    } catch {
      if (!signal.aborted && this.waitingForRound && this.countdownEndsAt === null) {
        this.messageText.setText("RECONNECTING TO THE SERVER...");
      }
    } finally {
      if (!signal.aborted && (this.waitingForRound || this.roomId !== null)) {
        this.roundPoll = setTimeout(() => this.pollRound(), 200);
      } else if (!signal.aborted) {
        this.roundPollActive = false;
      }
    }
  }

  beginCountdown(remainingMs, sentAt, runId, roomId) {
    if (!this.waitingForRound || this.countdownEndsAt !== null) return;
    const receivedAt = performance.now();
    this.countdownEndsAt = receivedAt + remainingMs - (receivedAt - sentAt) / 2;
    this.runId = runId;
    this.roomId = roomId;
    this.toggleHideButtons(false);
    this.messageText.setScale(2.5);
  }

  leaveEndedRoom() {
    this.roomId = null;
    this.runId = null;
    this.countdownEndsAt = null;
    this.waitingForRound = false;
    this.messageText.setScale(1);
    this.runSong.stop();
    if (!this.moveSong.isPlaying) this.moveSong.play();
    this.resetGame();
    this.messageText.setText("ROOM ENDED\nPRESS READY FOR THE NEXT ROOM");
  }

  finishRound() {
    if (this.runId === null) return;
    const query = new URLSearchParams({
      runId: this.runId,
      score: Math.floor(this.distance / 100),
    });
    fetch(`/api/round/finish?${query}`, { method: "POST", keepalive: true }).catch(() => {});
  }

  async replay() {
    if (this.state !== STATE.OVER || this.requestingRound || !this.runId) return;
    const { signal } = this.roundController;
    const roomId = this.roomId;
    this.requestingRound = true;
    const query = new URLSearchParams({ runId: this.runId });
    try {
      const response = await fetch(`/api/round/replay?${query}`, { method: "POST", signal });
      const data = await response.json();
      if (signal.aborted || roomId !== this.roomId) return;
      if (!response.ok) {
        this.messageText.setText(data.error);
        return;
      }
      this.runId = data.runId;
      this.resetGame();
      this.startGame();
    } catch {
      if (!signal.aborted && roomId === this.roomId) {
        this.messageText.setText("COULD NOT REACH THE SERVER. TRY AGAIN.");
      }
    } finally {
      if (!signal.aborted) this.requestingRound = false;
    }
  }

  publishScore(score) {
    const now = performance.now();
    if (now < this.nextScoreAt || score <= this.publishedScore || this.sendingScore) return;
    this.nextScoreAt = now + 250;
    const runId = this.runId;
    const query = new URLSearchParams({ runId, score });
    this.sendingScore = true;
    fetch(`/api/round/score?${query}`, { method: "POST", signal: this.roundController.signal })
      .then((response) => {
        if (response.ok && this.runId === runId) this.publishedScore = score;
      })
      .catch(() => {})
      .finally(() => {
        if (this.runId === runId) this.sendingScore = false;
      });
  }

  startGame() {
    this.publishedScore = 0;
    this.nextScoreAt = 0;
    this.sendingScore = false;
    this.state = STATE.RUNNING;
    this.messageText.setVisible(false);
    this.playPlayerAnimation(this.animKey("run"));
    // Hide all buttons of playing the game
    this.toggleHideButtons(false);
    // Play songs
    this.moveSong.stop();
    this.runSong.play();
  }

  handleAction() {
    if (this.state === STATE.RUNNING) this.jump();
  }

  jump() {
    if (!this.isPlayerGrounded()) return;
    this.player.setVelocityY(-JUMP_SPEED);
    this.playPlayerAnimation(this.animKey("jump"));
  }

  isPlayerGrounded() {
    return Boolean(
      this.player?.body?.blocked.down || this.player?.body?.touching.down
    );
  }

  canLandOnPlatform(player, platform) {
    if (player.body.velocity.y < 0) return false;
    const previousBottom = player.body.prev
      ? player.body.prev.y + player.body.height
      : player.body.bottom;
    return previousBottom <= platform.body.top + 14;
  }

  placePlayerOnGround() {
    const { hitbox, frame, scale } = this.character;
    const bodyBottom = (hitbox.y + hitbox.h - frame / 2) * scale;
    this.player.setPosition(this.playerX, this.groundY - bodyBottom);
  }

  handleObstacleCollision() {
    if (this.state !== STATE.RUNNING || this.invincible) return;

    this.lives -= 1;
    this.updateHearts(true);
    this.cameras.main.shake(150, 0.006);

    if (this.lives > 0) {
      this.obstacleSong.play();
      this.startInvincibility();
      return;
    }

    // Plus de vie : game over (code existant ci-dessous)
    this.clearInvincibility();
    this.state = STATE.OVER;
    this.finishRound();

    this.course.stop();
    this.player.setVelocityX(0);
    this.playPlayerAnimation(this.animKey("idle"));
    this.messageText
      .setText(`GAME OVER\nFINAL SCORE ${this.formatScore()}`)
      .setVisible(true);
    // Hide all buttons of playing the game
    this.toggleHideButtons(true);
    this.runSong.stop();
    this.obstacleSong.play();
    this.moveSong.play();
  }

  playPlayerAnimation(key) {
    if (this.currentPlayerAnimation === key) return;
    this.currentPlayerAnimation = key;
    this.player.play(key);
  }

  formatScore() {
    return String(Math.floor(this.distance / 100)).padStart(5, "0");
  }

  update(_time, delta) {
    if (this.countdownEndsAt !== null) {
      const remaining = Math.ceil((this.countdownEndsAt - performance.now()) / 1000);
      if (remaining > 0) {
        this.messageText.setText(String(remaining));
      } else {
        this.countdownEndsAt = null;
        this.waitingForRound = false;
        this.messageText.setScale(1);
        if (this.state === STATE.OVER) this.resetGame();
        this.startGame();
      }
      return;
    }

    const seconds = Math.min(delta, 50) / 1000;
    if (this.currentTheme.id === "vegas") {
      this.updateVegasStars(seconds);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.restart)) {
      if (this.state === STATE.OVER) this.replay();
      return;
    }
    const actionPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.jump) ||
      Phaser.Input.Keyboard.JustDown(this.cursors.up);
    if (actionPressed) this.handleAction();

    if (this.state === STATE.READY) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.charPrev))
        this.changeCharacter(-1);
      if (Phaser.Input.Keyboard.JustDown(this.keys.charNext))
        this.changeCharacter(1);
    }

    this.player.setX(this.playerX).setVelocityX(0);
    if (this.state !== STATE.RUNNING) return;

    if (this.currentTheme.id === "beach") {
      this.updateBeachClue(seconds);
    }
    if (this.currentTheme.id === "boston") {
      this.updateBostonPlane(seconds);
    }

    this.runTime += seconds;
    this.scrollSpeed = Math.min(MAX_SPEED, BASE_SPEED + this.runTime * 5); // SPEED & VITESSE
    this.distance += this.scrollSpeed * seconds;
    this.background.tilePositionX += this.scrollSpeed * seconds * 0.035;
    this.distantPlants.tilePositionX += this.scrollSpeed * seconds * 0.18;
    this.groundVisual.tilePositionX += this.scrollSpeed * seconds;
    this.foregroundGrass.tilePositionX += this.scrollSpeed * seconds * 1.12;

    this.course.update(seconds, this.scrollSpeed, this.scale.width);

    this.scoreText.setText(`SCORE ${this.formatScore()}`);
    this.publishScore(Math.floor(this.distance / 100));

    const score = Math.floor(this.distance / 100);

    // 1) Prochain thème : seulement si le thème actuel a duré THEME_STEP points
    //    ET que toutes ses séquences ont été générées.
    if (
      !this.pendingTheme &&
      !this.changingTheme &&
      score - this.themeStartScore >= THEME_STEP &&
      this.course.allSequencesSpawned()
    ) {
      const next =
        THEMES[(THEMES.indexOf(this.currentTheme) + 1) % THEMES.length];
      this.pendingTheme = next;
      this.course.queueTheme(next.id);
    }

    // 2) Changement du fond quand l'ancien thème est passé derrière le joueur
    if (this.pendingTheme && this.course.themeReached(this.playerX)) {
      const next = this.pendingTheme;
      this.pendingTheme = null;
      this.course.themeBoundary = null;
      this.themeStartScore = score; // le compteur repart du changement réel
      this.changeTheme(next);
    }

    if (!this.isPlayerGrounded()) {
      this.playPlayerAnimation(
        this.player.body.velocity.y < 0
          ? this.animKey("jump")
          : this.animKey("fall")
      );
    } else {
      this.playPlayerAnimation(this.animKey("run"));
    }
  }

  createButton([labelText, message], index) {
    const { x, y, w } = this.getButtonPosition(BUTTON_COUNT, index);
    const button = this.add.container(x, y).setDepth(10).setAlpha(1);
    button.background = this.add.graphics();
    button.label = this.add
      .text(0, -3, labelText, {
        fontFamily: "SuperPixel, Arial, sans-serif",
        fontSize: "24px",
        color: "#fff0b5",
        stroke: "#35160e",
        strokeThickness: 5,
      })
      .setOrigin(0.5);
    button.add([button.background, button.label]);
    compactMobileButton(button, button.background, button.label);
    configureButtonInput(button, w, BUTTON_HEIGHT);
    button.state = "normal";
    button.message = message;
    button.menuIndex = index;
    button.on("pointerover", () => this.setButtonState(button, "hover"));
    button.on("pointerout", () => this.setButtonState(button, "normal"));
    button.on("pointerdown", () => this.setButtonState(button, "pressed"));

    button.activate = () => {
      if (this.requestingRound || this.countdownEndsAt !== null) return;
      this.clickSong.play();
      if (button.message === "READY") {
        this.setRoundReady(true);
      } else if (button.message === "REPLAY") {
        this.replay();
      } else if (button.message === "UNREADY") {
        this.setRoundReady(false);
      } else {
        this.moveSong.stop();
        this.scene.start("Startup");
      }
    };
    button.on("pointerup", () => {
      this.setButtonState(button, "hover");
      button.activate();
    });

    this.drawButton(button);
    this.buttons.push(button);
    return button;
  }

  drawButton(button) {
    const width = button.width;
    const height = button.height;
    button.background.clear();
    button.background.fillStyle(0x091d12, 0.4);
    button.background.fillRoundedRect(
      -width / 2 + 4,
      -height / 2 + 6,
      width - 8,
      height - 2,
      15
    );
    button.background.fillStyle(COLORS[button.state], 0.98);
    button.background.fillRoundedRect(
      -width / 2,
      -height / 2,
      width,
      height - 6,
      15
    );
    button.background.lineStyle(
      button.state === "selected" ? 4 : 3,
      COLORS.border,
      1
    );
    button.background.strokeRoundedRect(
      -width / 2,
      -height / 2,
      width,
      height - 6,
      15
    );
    button.background.lineStyle(2, 0xffd77b, 0.4);
    button.background.lineBetween(
      -width / 2 + 22,
      -height / 2 + 9,
      width / 2 - 22,
      -height / 2 + 9
    );
  }

  setButtonState(button, state) {
    button.state = state;
    this.drawButton(button);
    this.tweens.killTweensOf(button);

    // const scale = state === "pressed" ? 0.96 : state === "hover" ? 1.035 : 1;

    const scale =
      state === "pressed"
        ? 0.96
        : state === "hover" || state === "selected"
        ? 1.035
        : 1;

    this.tweens.add({ targets: button, scale, duration: 90, ease: "Quad.Out" });
  }

  getButtonPosition(nomberOfButton, position) {
    const W = this.scale.width;
    const H = this.scale.height;
    const gap = 10;

    let x = W / 2;
    let y = H / 2 + BUTTON_HEIGHT * 2;
    y = y + gap * position + position * BUTTON_HEIGHT;

    if (nomberOfButton > 4) {
      x /= 2;
    }

    let w = Math.min(320, W / 2);
    w = Math.max(160, w);
    return { x, y, w };
  }

  toggleHideButtons(visible) {
    const gameOver = this.state === STATE.OVER;
    this.buttons.forEach((button) => {
      let showButton = button !== this.replayButton && button !== this.unreadyButton;
      if (gameOver) showButton = button === this.replayButton;
      else if (this.waitingForRound) showButton = button === this.unreadyButton;
      button.setVisible(visible && showButton);
    });
    this.pickerItems?.forEach((item) => item.setVisible(visible && !gameOver && !this.waitingForRound));
  }

  layoutButtons({ width, height }) {
    this.buttons?.forEach((e) => {
      const { x, y, w } = this.getButtonPosition(BUTTON_COUNT, e.menuIndex);
      e.setPosition(x, y);
      configureButtonInput(e, w, BUTTON_HEIGHT);
      this.drawButton(e);
    });
  }

  layoutTexts({ width, height }) {
    let fontSize = Math.min(20, width / 25);
    fontSize = Math.max(fontSize, 10);
    this.messageText.setFontSize(`${fontSize}px`);
  }

  layoutScenery(width, height) {
    const img = this.background.texture.getSourceImage();
    this.sky.setSize(width, height);
    this.background
      .setSize(width, height)
      .setTileScale(Math.max(width / img.width, height / img.height));
    this.distantPlants.setPosition(0, this.groundY - 168).setSize(width, 170);
    this.groundVisual
      .setPosition(0, this.groundY)
      .setSize(width, height - this.groundY);
    this.foregroundGrass
      .setPosition(0, this.groundY - GRASS_HEIGHT + 4)
      .setSize(width, GRASS_HEIGHT);
  }

  applyTheme(theme) {
    this.currentTheme = theme;
    this.sky.setFillStyle(theme.sky);
    this.background.setTexture(`runner-bg-${theme.id}`);
    this.distantPlants.setTexture(`course-distant-plants-${theme.id}`);
    this.groundVisual.setTexture(`course-ground-${theme.id}`);
    this.foregroundGrass.setTexture(`course-grass-${theme.id}`);
    this.layoutScenery(this.scale.width, this.scale.height);
    const showStars = theme.id === "vegas";
    this.vegasStars.forEach(({ shape }) => shape.setVisible(showStars));
    this.vegasStarTime = 0;
    if (showStars) this.updateVegasStars(0);
    const showPlaque = theme.id === "beach";
    this.beachClue.setVisible(showPlaque);
    this.beachClueDistance = 0;
    if (showPlaque) this.updateBeachClue(0);
    const showPlane = theme.id === "boston";
    this.bostonPlane.setVisible(showPlane);
    this.bostonFlightTime = 0;
    if (showPlane) this.updateBostonPlane(0);
  }

  createTravelClues() {
    const fontFamily = "SuperPixel, monospace";
    const post = this.add.rectangle(0, -37, 10, 74, 0x70462e);
    const plaque = this.add.rectangle(0, -81, 134, 45, 0xffedbd)
      .setStrokeStyle(4, 0x70462e);
    const beachText = this.add.text(0, -81, "Stars", {
      fontFamily,
      fontSize: "22px",
      color: "#563218",
    }).setOrigin(0.5);
    this.beachClue = this.add.container(0, 0, [post, plaque, beachText])
      .setDepth(2)
      .setVisible(false);

    const banner = this.add.rectangle(-160, 1, 230, 33, 0xfff3d0)
      .setStrokeStyle(2, 0x503450);
    const bannerText = this.add.text(-160, 1, "your word is STARS", {
      fontFamily,
      fontSize: "16px",
      color: "#503450",
    }).setOrigin(0.5);
    const plane = this.add.graphics();
    plane.lineStyle(2, 0x503450);
    plane.lineBetween(-45, 1, -27, -1);
    plane.fillStyle(0xcb3d43);
    plane.fillTriangle(-26, 0, -29, -15, -16, -3);
    plane.fillEllipse(0, 0, 60, 18);
    plane.fillStyle(0xffebbe);
    plane.fillEllipse(12, -5, 18, 10);
    plane.fillStyle(0xa5293d);
    plane.fillTriangle(-10, 1, 12, 1, -6, 19);
    plane.lineStyle(2, 0x503450);
    plane.lineBetween(31, -10, 31, 10);
    this.bostonPlane = this.add.container(0, 0, [banner, bannerText, plane])
      .setDepth(4)
      .setVisible(false);
  }

  updateBeachClue(seconds) {
    this.beachClueDistance += seconds * this.scrollSpeed;
    const { width } = this.scale;
    const margin = 76;
    const travelWidth = width + 2 * margin;
    const distance = (width * 0.28 + margin + this.beachClueDistance) % travelWidth;
    this.beachClue.setPosition(width + margin - distance, this.groundY);
  }

  updateBostonPlane(seconds) {
    this.bostonFlightTime += seconds;
    const time = this.bostonFlightTime;
    const { width, height } = this.scale;
    const x = (width * 0.5 + time * 145) % (width + 330) - 40;
    this.bostonPlane.setPosition(x, Math.max(115, height * 0.25) + 8 * Math.sin(time * 1.8));
  }

  updateVegasStars(seconds) {
    this.vegasStarTime += seconds;
    const time = this.vegasStarTime;
    const { width } = this.scale;
    this.vegasStars.forEach(({ shape, x, phase, speed, spin }) => {
      const progress = (phase + time * speed) % 1;
      const drift = 12 * Math.sin(time * 1.7 + phase * 2 * Math.PI);
      shape
        .setPosition(x * width + drift, progress * (this.groundY + 14) - 14)
        .setRotation(time * spin + phase * 2 * Math.PI)
        .setAlpha(0.55 + 0.4 * Math.sin(progress * Math.PI));
    });
  }

  changeTheme(theme) {
    this.changingTheme = true;
    const cam = this.cameras.main;
    cam.once("camerafadeoutcomplete", () => {
      this.applyTheme(theme);
      // this.course.reset(this.groundY, this.scale.width); // nouveaux obstacles du thème

      this.tweens.killTweensOf(this.themeText);
      this.themeText.setText(theme.name).setAlpha(1).setScale(0.6);
      this.tweens.add({
        targets: this.themeText,
        scale: 1,
        duration: 300,
        ease: "Back.Out",
      });
      this.tweens.add({
        targets: this.themeText,
        alpha: 0,
        delay: 2000,
        duration: 700,
      });

      this.tweens.add({
        targets: this.themeText,
        alpha: 0,
        delay: 1200,
        duration: 600,
      });
      cam.once("camerafadeincomplete", () => (this.changingTheme = false));
      cam.fadeIn(300, 255, 244, 194);
    });
    cam.fadeOut(300, 255, 244, 194);
  }

  createHearts() {
    const makeHeart = (key, fill, stroke) => {
      if (this.textures.exists(key)) return;
      const g = this.make.graphics({ add: false });
      g.fillStyle(stroke).fillCircle(10, 11, 9).fillCircle(24, 11, 9);
      g.fillTriangle(1, 14, 33, 14, 17, 32);
      g.fillStyle(fill).fillCircle(10, 11, 7).fillCircle(24, 11, 7);
      g.fillTriangle(3, 14, 31, 14, 17, 29);
      if (key === "heart-full") {
        g.fillStyle(0xff9aa8).fillCircle(8, 8, 3);
      }
      g.generateTexture(key, 34, 34);
      g.destroy();
    };
    makeHeart("heart-full", 0xe63946, 0x4a0f18);
    makeHeart("heart-empty", 0x3b2a2e, 0x1c1215);

    this.hearts = Array.from({ length: MAX_LIVES }, () =>
      this.add.image(0, 0, "heart-full").setOrigin(1, 0).setDepth(20)
    );
  }

  layoutHearts(width) {
    this.hearts?.forEach((heart, i) =>
      heart.setPosition(width - 20 - (MAX_LIVES - 1 - i) * 40, 16)
    );
  }

  updateHearts(animateLoss = false) {
    this.hearts?.forEach((heart, i) => {
      const full = i < this.lives;
      heart.setTexture(full ? "heart-full" : "heart-empty");
      if (animateLoss && i === this.lives) {
        this.tweens.add({
          targets: heart,
          scale: { from: 1.5, to: 1 },
          duration: 250,
          ease: "Back.Out",
        });
      }
    });
  }

  startInvincibility() {
    this.invincible = true;
    this.blinkTween?.stop();
    this.blinkTween = this.tweens.add({
      targets: this.player,
      alpha: 0.25,
      yoyo: true,
      repeat: -1,
      duration: 90,
    });
    this.invincibleTimer?.remove();
    this.invincibleTimer = this.time.delayedCall(INVINCIBLE_MS, () =>
      this.clearInvincibility()
    );
  }

  clearInvincibility() {
    this.invincible = false;
    this.blinkTween?.stop();
    this.blinkTween = null;
    this.invincibleTimer?.remove();
    this.invincibleTimer = null;
    this.player?.setAlpha(1);
  }

  // Clé d'animation du personnage actuel : "cat-run", "person-1-jump", etc.
  animKey(name) {
    return `${this.character.id}-${name}`;
  }

  applyCharacter(index) {
    const count = PLAYER_SPRITES.length;
    this.characterIndex = (index + count) % count;
    this.character = PLAYER_SPRITES[this.characterIndex];
    const { texture, scale, hitbox } = this.character;

    this.currentPlayerAnimation = null;
    this.player.setTexture(texture, 0).setScale(scale);
    this.player.body.setSize(hitbox.w, hitbox.h).setOffset(hitbox.x, hitbox.y);
    this.pickerName?.setText(this.character.name);
    if (this.groundY !== undefined) this.placePlayerOnGround();
    this.playPlayerAnimation(
      this.animKey(this.state === STATE.RUNNING ? "run" : "idle")
    );
  }

  changeCharacter(step) {
    if (this.state !== STATE.READY || this.waitingForRound) return;
    this.clickSong?.play();
    this.applyCharacter(this.characterIndex + step);
  }

  createCharacterPicker() {
    const style = {
      fontFamily: "SuperPixel, monospace",
      color: "#fff4c2",
      stroke: "#2c2418",
      strokeThickness: 5,
    };
    this.pickerName = this.add
      .text(0, 0, this.character.name, { ...style, fontSize: "22px" })
      .setOrigin(0.5)
      .setDepth(20);
    const arrow = (label, step) => {
      const text = this.add
        .text(0, 0, label, {
          ...style,
          fontSize: "36px",
          padding: { x: 18, y: 8 },
        })
        .setOrigin(0.5)
        .setDepth(20)
        .setInteractive({ useHandCursor: true });
      compactMobileButton(text, text);
      text.on("pointerover", () => text.setColor("#ffd872"));
      text.on("pointerout", () => text.setColor("#fff4c2"));
      text.on("pointerup", () => this.changeCharacter(step));
      return text;
    };
    this.pickerPrev = arrow("<", -1);
    this.pickerNext = arrow(">", 1);
    this.pickerItems = [this.pickerName, this.pickerPrev, this.pickerNext];
  }

  layoutPicker(width, height) {
    if (!this.pickerName) return;
    const y = height / 2 + 34;
    const gap = Math.min(150, width / 2 - 50);
    this.pickerName
      .setPosition(width / 2, y)
      .setFontSize(`${Phaser.Math.Clamp(width / 30, 14, 24)}px`);
    this.pickerPrev.setPosition(width / 2 - gap, y);
    this.pickerNext.setPosition(width / 2 + gap, y);
  }
}
