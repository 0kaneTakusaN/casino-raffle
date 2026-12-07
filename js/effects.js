// 紙吹雪・コインのエフェクト（canvas）

const COLORS = ['#f1deaa', '#cba95f', '#f5eedb', '#ffffff', '#b3262e', '#9a9a9a'];
const MAX_PARTICLES = 700;

export class Fx {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.p = [];
    this.running = false;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const d = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.h = innerHeight;
    this.c.width = this.w * d;
    this.c.height = this.h * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
  }

  add(part) {
    if (this.p.length < MAX_PARTICLES) this.p.push(part);
  }

  make(x, y, vx, vy, coinRate) {
    const coin = Math.random() < coinRate;
    return {
      x, y, vx, vy,
      coin,
      size: coin ? 9 + Math.random() * 7 : 7 + Math.random() * 7,
      color: COLORS[(Math.random() * COLORS.length) | 0],
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.3,
      phase: Math.random() * Math.PI * 2,
      vp: 0.1 + Math.random() * 0.2,
    };
  }

  // (x, y) から上向きに飛び散る
  burst(x, y, n = 120, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
      const sp = (5 + Math.random() * 11) * power;
      this.add(this.make(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.35));
    }
    this.start();
  }

  // 画面上から降らせる
  rain(n = 150) {
    for (let i = 0; i < n; i++) {
      this.add(this.make(Math.random() * this.w, -20 - Math.random() * this.h * 0.8, (Math.random() - 0.5) * 2, 1 + Math.random() * 3, 0.3));
    }
    this.start();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      this.step();
      if (this.p.length) requestAnimationFrame(tick);
      else {
        this.running = false;
        this.ctx.clearRect(0, 0, this.w, this.h);
      }
    };
    requestAnimationFrame(tick);
  }

  step() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    this.p = this.p.filter((q) => q.y < this.h + 40 && q.x > -60 && q.x < this.w + 60);
    for (const q of this.p) {
      q.vy += q.coin ? 0.32 : 0.18;
      q.vx *= 0.985;
      const term = q.coin ? 11 : 3.2; // 終端速度（紙吹雪はゆっくり落ちる）
      if (q.vy > term) q.vy = term;
      if (!q.coin) q.vx += Math.sin(q.phase) * 0.08;
      q.x += q.vx;
      q.y += q.vy;
      q.rot += q.vr;
      q.phase += q.vp;

      ctx.save();
      ctx.translate(q.x, q.y);
      if (q.coin) {
        const sx = Math.abs(Math.cos(q.phase));
        ctx.scale(Math.max(sx, 0.08), 1);
        const r = q.size;
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
        g.addColorStop(0, '#fbf0cc');
        g.addColorStop(0.5, '#cba95f');
        g.addColorStop(1, '#6e5426');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#5a4520';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.rotate(q.rot);
        ctx.scale(1, Math.cos(q.phase));
        ctx.fillStyle = q.color;
        ctx.fillRect(-q.size / 2, -q.size / 4, q.size, q.size / 2);
      }
      ctx.restore();
    }
  }
}
