import Phaser from "phaser";

const backgroundUrl = new URL("../assets/lakorobe/backgroundBamboo.png", import.meta.url).href;
const litleBambooUrl = new URL("../assets/lakorobe/litle-bamboo.png", import.meta.url).href;
const bararataUrl = new URL("../assets/lakorobe/bararata.png", import.meta.url).href;
const feuilleUrl = new URL("../assets/lakorobe/feuille.png", import.meta.url).href;
const fontUrl = new URL("../assets/fonts/SuperPixel.ttf", import.meta.url).href;
const musicUrl = new URL("../assets/song/startup1.mp3", import.meta.url).href;
const clickUrl = new URL("../assets/song/popup.mp3", import.meta.url).href;

const SUPER_PIXEL_FAMILY = "SuperPixel";
const isSuperPixelLoaded = () =>
  Array.from(document.fonts).some(
    (font) =>
      font.family.replace(/["']/g, "") === SUPER_PIXEL_FAMILY &&
      font.status === "loaded"
  );
export default class Startup extends Phaser.Scene {
  constructor() {
    super("Startup");
  }

  preload() {
    // image
    this.load.image("startup-background", backgroundUrl);
    this.load.spritesheet("litle-bamboo", litleBambooUrl, {
      frameWidth: 335,
      frameHeight: 480,
    });

    // 11 × 11 images de 184 px gardent la planche sous 2048 px.
    this.load.spritesheet("bararata", bararataUrl, {
      frameWidth: 184,
      frameHeight: 184,
    });

    this.load.spritesheet("feuille", feuilleUrl, {
      frameWidth: 480,
      frameHeight: 480,
    });

    this.load.audio("startup", musicUrl);
    this.load.audio("click", clickUrl);

    // font
    // Phaser's FontFile isn't cached. Starting this scene again would create a
    // second FontFace promise for the same global browser font.
    if (!isSuperPixelLoaded()) {
      this.load.font(SUPER_PIXEL_FAMILY, fontUrl, "truetype");
    }
  }

  create() {
    this.background = this.add.image(0, 0, "startup-background");

    this.bamboo = this.showAnimations(
      "bamboo",
      "litle-bamboo",
      20,
      this.scale.height,
      0,
      3,
      3,
      1
    );
    this.bararata = this.showAnimations(
      "bararata",
      "bararata",
      (2 * this.scale.width) / 3 + 60,
      this.scale.height + 20,
      0,
      120,
      11
    );
    this.feuille = this.showAnimations(
      "feuille",
      "feuille",
      0,
      this.scale.height / 2 - 80,
      0,
      5,
      7
    );
    this.startupSong = this.sound.add("startup", {
      loop: true,
    });

    this.startupSong.play();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.startupSong.stop();
      this.startupSong.destroy();
    });

    this.clickSong = this.sound.add("click", {
      loop: false,
    });

    const form = document.querySelector("#join-form");
    const submit = form.querySelector("button");
    const status = form.querySelector("[role=status]");
    const onSubmit = async (event) => {
      event.preventDefault();
      const data = new URLSearchParams(new FormData(form));
      submit.disabled = true;
      try {
        const response = await fetch("/api/participants", { method: "POST", body: data });
        if (!response.ok) {
          status.textContent = response.status === 400
            ? "Enter a nickname between 1 and 24 characters."
            : "Could not join the server. Try again.";
          return;
        }
        const { nickname } = await response.json();
        this.clickSong.play();
        this.scene.start("Loading", { target: "Movement", data: { nickname } });
      } catch {
        status.textContent = "Could not join the server. Try again.";
      } finally {
        submit.disabled = false;
      }
    };

    status.textContent = "";
    form.hidden = false;
    form.addEventListener("submit", onSubmit);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      form.hidden = true;
      form.removeEventListener("submit", onSubmit);
      this.clickSong.destroy();
    });
    this.setResize();
  }

  setResize() {
    this.scale.on("resize", this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      this.scale.off("resize", this.layout, this)
    );
    this.layout({
      width: this.scale.width,
      height: this.scale.height,
    });
  }

  layout({ width, height }) {
    this.layoutBackground({
      width: this.scale.width,
      height: this.scale.height,
    });
    this.layoutBamboo({
      width: this.scale.width,
      height: this.scale.height,
    });
    this.layoutBararata({
      width: this.scale.width,
      height: this.scale.height,
    });
    this.layoutFeuille({
      width: this.scale.width,
      height: this.scale.height,
    });
  }

  layoutBackground({ width, height }) {
    this.background
      .setPosition(width / 2, height / 2)
      .setScale(
        Math.max(width / this.background.width, height / this.background.height)
      );
  }

  layoutBamboo({ width, height }) {
    const portrait = height > width;
    const compact = width < 600 || height < 650;
    const percent = 0.3;
    const bambooScale = Math.min(
      (portrait ? width * percent : Math.min(width * percent, 640)) /
        this.bamboo.width,
      (portrait ? height * percent : height * percent) / this.bamboo.height
    );
    this.bamboo.setOrigin(0, 1).setScale(bambooScale);
  }

  layoutBararata({ width, height }) {
    const portrait = height > width;
    const compact = width < 600 || height < 650;
    const percent = 0.4;
    const bararataScale = Math.min(
      (portrait ? width * percent : Math.min(width * percent, 640)) /
        this.bararata.width,
      (portrait ? height * percent : height * percent) / this.bararata.height
    );
    this.bararata.setOrigin(0, 1).setScale(bararataScale);
    this.bararata.setPosition(
      (2 * this.scale.width) / 3 + 60,
      this.scale.height + 20
    );
  }

  layoutFeuille({ width, height }) {
    const portrait = height > width;
    const compact = width < 600 || height < 650;
    const percent = 0.4;
    const feuilleScale = Math.min(
      (portrait ? width * percent : Math.min(width * percent, 640)) /
        this.feuille.width,
      (portrait ? height * percent : height * percent) / this.feuille.height
    );
    this.feuille.setOrigin(0, 1).setScale(feuilleScale);
  }

  showAnimations(
    key,
    name,
    x,
    y,
    start = 0,
    end = 44,
    frameRate = 12,
    scale = 0.5
  ) {
    if (!this.anims.exists(key)) {
      this.anims.create({
        key: key,
        frames: this.anims.generateFrameNumbers(name, {
          start: start,
          end: end,
        }),
        frameRate: frameRate,
        repeat: -1,
      });
    }

    const anim = this.add.sprite(x, y, name);
    anim.setScale(scale);
    anim.setOrigin(0, 1);
    anim.play(key);
    return anim;
  }
}
