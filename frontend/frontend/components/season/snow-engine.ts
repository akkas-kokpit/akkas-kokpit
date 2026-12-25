/**
 * Giriş ekranındaki kar: yağar, kartın üstünde ve yerde birikir.
 * Biriken kar yana doğru itilince kar topuna dönüşür, kartın kenarından düşer ve dağılır.
 * React'ten bağımsızdır; snow-playground.tsx kurar ve durdurur.
 */

/** Kar topunun en büyük yarıçapı (px). Çapı bunun iki katıdır. */
const MAX_BALL_RADIUS = 12;
const MAX_BALLS = 8;
/** Birikinti sütunlarının genişliği (px) */
const CELL = 4;
const MAX_CAP = 18;
const MAX_GROUND = 34;
const STEP_MS = 1000 / 60;

type Flake = { x: number; y: number; r: number; speed: number; phase: number };
type Ball = { x: number; y: number; r: number; vx: number; vy: number; angle: number; idle: number };
type Particle = { x: number; y: number; vx: number; vy: number; r: number };

export type SnowLayout = {
  width: number;
  height: number;
  card: { left: number; right: number; top: number; bottom: number };
  /** Bu x değerinden sonrası açık renkli zemin (kar beyaz görünmez, hafif mavi çizilir) */
  lightFrom: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function capLimit(index: number, length: number) {
  // Kartın yuvarlak köşelerinde kar incelir
  return Math.min(MAX_CAP, 1 + Math.min(index, length - 1 - index) * 1.8);
}

export class SnowEngine {
  private layout: SnowLayout | null = null;
  private ground: number[] = [];
  private cap: number[] = [];
  private flakes: Flake[] = [];
  private balls: Ball[] = [];
  private particles: Particle[] = [];
  private pointer: { x: number; y: number } | null = null;
  private frame = 0;
  private last = 0;
  private pending = 0;
  private readonly context: CanvasRenderingContext2D;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** false: "hareketi azalt" açık; kar yağmaz, yalnızca birikinti çizilir */
    private readonly snowing: boolean,
  ) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas desteklenmiyor.");
    this.context = context;
  }

  setLayout(layout: SnowLayout) {
    const previous = this.layout;
    this.layout = layout;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(layout.width * ratio);
    this.canvas.height = Math.round(layout.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);

    // Genişlik değişmediyse (ör. hata mesajı kartı uzattı) birikmiş kar korunur
    if (!previous || previous.width !== layout.width) {
      const cells = Math.ceil(layout.width / CELL) + 1;
      this.ground = Array.from(
        { length: cells },
        (_, i) => 15 + Math.sin(i / 19) * 5 + Math.sin(i / 7) * 1.5,
      );
      this.balls = [];
      this.particles = [];
      const count = this.snowing ? Math.round(clamp(layout.width / 11, 30, 120)) : 0;
      this.flakes = Array.from({ length: count }, () =>
        this.newFlake(Math.random() * layout.height),
      );
    }

    const capCells = Math.max(2, Math.round((layout.card.right - layout.card.left) / CELL) + 1);
    if (this.cap.length !== capCells) {
      this.cap = Array.from({ length: capCells }, (_, i) =>
        Math.min(10 + Math.sin(i / 8) * 2, capLimit(i, capCells)),
      );
    }
    this.draw();
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      this.pending += Math.min(50, now - this.last);
      this.last = now;
      while (this.pending >= STEP_MS) {
        this.step();
        this.pending -= STEP_MS;
      }
      this.draw();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.frame);
  }

  pointerDown(x: number, y: number) {
    this.pointer = { x, y };
  }

  pointerEnd() {
    this.pointer = null;
  }

  pointerMove(x: number, y: number) {
    const from = this.pointer;
    this.pointer = { x, y };
    if (!from || !this.layout) return;

    const dx = x - from.x;
    const dy = y - from.y;
    const { card, height } = this.layout;
    const direction = dx < 0 ? -1 : 1;

    // İmlecin değdiği ya da itildiği için biraz önüne geçmiş top; böylece tek
    // itişte tek top büyür, her harekette yenisi çıkmaz
    let ball = this.balls.find((b) => {
      const ahead = (b.x - x) * direction;
      return (
        Math.hypot(b.x - x, b.y - y) < b.r + 14 ||
        (ahead > 0 && ahead < 90 && Math.abs(b.y - y) < 32)
      );
    });

    const onCap = x > card.left - 8 && x < card.right + 8 && y > card.top - 28 && y < card.top + 8;
    const groundTop = height - this.groundAt(x);
    const onGround = y > groundTop - 12;

    let area = 0;
    if ((onCap || onGround) && Math.abs(dx) >= 0.5) {
      const pile = onCap ? this.cap : this.ground;
      const origin = onCap ? card.left : 0;
      const first = Math.max(0, Math.round((Math.min(from.x, x) - origin) / CELL));
      const lastCell = Math.min(pile.length - 1, Math.round((Math.max(from.x, x) - origin) / CELL));
      for (let i = first; i <= lastCell; i++) area += this.take(pile, i, onCap ? 0.9 : 0.5);

      if (!ball && area > 8 && this.balls.length < MAX_BALLS) {
        const r = 3;
        ball = {
          x: x + direction * 8,
          y: (onCap ? card.top - 2 : height - 8) - r,
          r,
          vx: 0,
          vy: 0,
          angle: 0,
          idle: 0,
        };
        this.balls.push(ball);
      }
    }

    if (!ball) return;
    if (area > 0) this.grow(ball, area);
    if (Math.abs(dx) >= 0.5) {
      ball.vx = clamp(dx * 0.8, -8, 8);
      const ahead = x + direction * ball.r * 0.7;
      if ((ahead - ball.x) * direction > 0) ball.x = ahead;
    }
    if (dy < -5) ball.vy = Math.max(-9, dy * 0.6);
    ball.idle = 0;
  }

  private newFlake(y: number): Flake {
    return {
      x: Math.random() * (this.layout?.width ?? 0),
      y,
      r: 1 + Math.random() * 1.9,
      speed: 0.55 + Math.random() * 0.8,
      phase: Math.random() * 6,
    };
  }

  private groundAt(x: number) {
    return this.ground[clamp(Math.round(x / CELL), 0, this.ground.length - 1)] ?? 0;
  }

  private take(pile: number[], index: number, share: number) {
    if (index < 0 || index >= pile.length) return 0;
    const amount = pile[index] * share;
    pile[index] -= amount;
    return amount * CELL;
  }

  private land(pile: number[], index: number, amount: number) {
    for (let j = -2; j <= 2; j++) {
      const i = index + j;
      if (i >= 0 && i < pile.length) pile[i] += (amount * (3 - Math.abs(j))) / 9;
    }
  }

  /** Kar eklendikçe top büyür; en büyük boya gelince fazlası toz olarak savrulur */
  private grow(ball: Ball, area: number) {
    const wanted = Math.sqrt(ball.r * ball.r + area / Math.PI);
    const r = Math.min(MAX_BALL_RADIUS, wanted);
    ball.y -= r - ball.r;
    ball.r = r;
    if (wanted > MAX_BALL_RADIUS && this.particles.length < 120) {
      this.particles.push({
        x: ball.x,
        y: ball.y - r * 0.5,
        vx: ball.vx * 0.4 + (Math.random() - 0.5) * 2,
        vy: -1 - Math.random() * 1.6,
        r: 0.8 + Math.random() * 1.2,
      });
    }
  }

  private splat(ball: Ball) {
    const cells = Math.max(3, Math.round((ball.r * 2) / CELL) + 2);
    const height = (Math.PI * ball.r * ball.r) / (cells * CELL);
    const start = Math.round(ball.x / CELL - cells / 2);
    for (let j = 0; j < cells; j++) {
      const i = start + j;
      if (i >= 0 && i < this.ground.length) this.ground[i] += height * 0.9;
    }
    for (let j = 0; j < 6 + ball.r; j++) {
      this.particles.push({
        x: ball.x,
        y: ball.y + ball.r * 0.5,
        vx: (Math.random() - 0.5) * 5,
        vy: -1 - Math.random() * 3,
        r: 0.8 + Math.random() * 1.8,
      });
    }
  }

  /** Dik yığınlar yanlara kayar, birikinti sınırı aşmaz */
  private settle(pile: number[], limit: (index: number) => number) {
    for (let i = 0; i < pile.length - 1; i++) {
      const difference = pile[i] - pile[i + 1];
      if (Math.abs(difference) > 1.4) {
        pile[i] -= difference * 0.12;
        pile[i + 1] += difference * 0.12;
      }
    }
    for (let i = 0; i < pile.length; i++) pile[i] = clamp(pile[i], 0, limit(i));
  }

  private step() {
    if (!this.layout) return;
    const { width, height, card } = this.layout;

    this.flakes = this.flakes.map((flake) => {
      flake.y += flake.speed;
      flake.phase += 0.02;
      flake.x += Math.sin(flake.phase) * 0.3;
      if (flake.x > card.left && flake.x < card.right && flake.y > card.top - 4) {
        if (flake.y < card.top + 8) {
          this.land(this.cap, Math.round((flake.x - card.left) / CELL), 2);
          return this.newFlake(-5);
        }
        if (flake.y < card.bottom) return this.newFlake(-5);
      }
      if (flake.y > height - this.groundAt(flake.x)) {
        this.land(this.ground, Math.round(flake.x / CELL), 2);
        return this.newFlake(-5);
      }
      return flake;
    });

    this.balls = this.balls.filter((ball) => this.stepBall(ball, width, height));

    this.particles = this.particles.filter((p) => {
      p.vy += 0.25;
      p.x += p.vx;
      p.y += p.vy;
      return p.y < height - 8;
    });

    // Yerdeki kar kartın altına değmesin
    const groundLimit = Math.max(8, Math.min(MAX_GROUND, height - card.bottom - 6));
    this.settle(this.ground, () => groundLimit);
    this.settle(this.cap, (i) => capLimit(i, this.cap.length));
  }

  /** false dönerse top dağılmıştır */
  private stepBall(ball: Ball, width: number, height: number) {
    const card = this.layout!.card;
    ball.vy += 0.42;
    ball.x += ball.vx;
    ball.y += ball.vy;
    ball.angle += ball.vx / ball.r;

    if (ball.x < ball.r) {
      ball.x = ball.r;
      ball.vx *= -0.4;
    } else if (ball.x > width - ball.r) {
      ball.x = width - ball.r;
      ball.vx *= -0.4;
    }

    const onCard = ball.x > card.left && ball.x < card.right && ball.y < card.top;

    // Kartın yanından düşerken kenara takılmasın
    if (
      !onCard &&
      ball.y + ball.r > card.top &&
      ball.y < card.bottom &&
      ball.x > card.left - ball.r &&
      ball.x < card.right + ball.r
    ) {
      const side = ball.x < (card.left + card.right) / 2 ? -1 : 1;
      ball.x += side * 2;
      if (ball.vx * side < 0.6) ball.vx = side * 0.6;
    }

    const pile = onCard ? this.cap : this.ground;
    const index = clamp(
      Math.round((ball.x - (onCard ? card.left : 0)) / CELL),
      0,
      pile.length - 1,
    );
    const floor = onCard ? card.top - pile[index] * 0.3 : height - pile[index] * 0.6;

    if (ball.y + ball.r >= floor) {
      if (!onCard && ball.vy > 6) {
        this.splat(ball);
        return false;
      }
      ball.y = floor - ball.r;
      ball.vy = ball.vy > 2 ? -ball.vy * 0.25 : 0;
      ball.vx *= 0.965;
      if (Math.abs(ball.vx) > 0.4 && ball.r < MAX_BALL_RADIUS) {
        this.grow(ball, this.take(pile, index, 0.3));
      }
    }

    // Yerde duran top bir süre sonra eriyip kara karışır
    const resting = Math.abs(ball.vx) < 0.2 && Math.abs(ball.vy) < 0.6;
    ball.idle = resting ? ball.idle + 1 : 0;
    if (ball.idle > 480 && !onCard) {
      this.splat(ball);
      return false;
    }
    return true;
  }

  private drawPile(pile: number[], left: number, base: number, fill: string | CanvasGradient) {
    const c = this.context;
    c.beginPath();
    pile.forEach((height, i) => {
      if (i === 0) c.moveTo(left, base - height);
      else c.lineTo(left + i * CELL, base - height);
    });
    c.strokeStyle = "#9cc8d3";
    c.lineWidth = 1.5;
    c.stroke();
    c.lineTo(left + (pile.length - 1) * CELL, base);
    c.lineTo(left, base);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  private draw() {
    if (!this.layout) return;
    const c = this.context;
    const { width, height, card, lightFrom } = this.layout;
    c.clearRect(0, 0, width, height);

    for (const flake of this.flakes) {
      c.globalAlpha = 0.35 + flake.r * 0.2;
      c.fillStyle = flake.x >= lightFrom ? "#94c1cc" : "#ffffff";
      c.beginPath();
      c.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // Açık zeminde ve beyaz kartın üstünde kar seçilsin diye buz mavisi
    const white = "#f7fcfd";
    const ice = "#cfe8ef";
    this.drawPile(this.cap, card.left, card.top + 1, ice);
    if (lightFrom > 0 && lightFrom < width) {
      const blend = c.createLinearGradient(lightFrom - 60, 0, lightFrom + 60, 0);
      blend.addColorStop(0, white);
      blend.addColorStop(1, ice);
      this.drawPile(this.ground, 0, height + 2, blend);
    } else {
      this.drawPile(this.ground, 0, height + 2, lightFrom <= 0 ? ice : white);
    }

    c.lineWidth = 1;
    for (const ball of this.balls) {
      c.fillStyle = "#ffffff";
      c.strokeStyle = "#9fc3cd";
      c.beginPath();
      c.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(ball.x, ball.y, ball.r * 0.55, ball.angle, ball.angle + 1.4);
      c.stroke();
    }

    for (const p of this.particles) {
      c.fillStyle = p.x >= lightFrom ? "#a9ced7" : "#ffffff";
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      c.fill();
    }
  }
}
