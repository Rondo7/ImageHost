// Share one animated texture across the gallery. Each card samples a different
// region, so adding a card doesn't start another particle simulation.
(() => {
  const side = 320;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const tile = document.createElement('canvas');
  tile.width = tile.height = Math.round(side * scale);
  const ctx = tile.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';

  const particles = [];
  function drawDust(time) {
    if (!particles.length) {
      for (let i = 0; i < 9600; i++) {
        const depth = Math.random() ** 2;
        particles.push({
          x: Math.random() * side, y: Math.random() * side,
          phase: Math.random() * Math.PI * 2,
          speed: .8 + Math.random() * 2,
          radius: 2 + depth * 8,
          size: .65 + depth * 1.15,
          light: .4 + Math.random() * .6
        });
      }
    }

    ctx.clearRect(0, 0, side, side);
    for (const p of particles) {
      // Nearby grains follow the same currents but orbit and fade independently.
      const angle = p.phase + time * p.speed;
      const x = p.x + 12 * Math.sin(p.y * .044 + time * 1.35) + p.radius * Math.cos(angle);
      const y = p.y + 10 * Math.cos(p.x * .058 - time * 1.1) + p.radius * Math.sin(angle * 1.3);
      ctx.globalAlpha = p.light * (.55 + .45 * Math.sin(angle * 1.7));
      ctx.fillRect((x + side) % side, (y + side) % side, p.size, p.size);
    }
  }

  const visible = new Set();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, lastDraw = -Infinity;
  function schedule() {
    if (!frame && visible.size && !document.hidden) frame = requestAnimationFrame(paint);
  }
  function paint(now) {
    frame = 0;
    if (!visible.size || document.hidden) return;
    if (!reduced.matches) schedule();
    if (now - lastDraw < 1000 / 30 - 1 && !reduced.matches) return;
    lastDraw = now;
    drawDust(reduced.matches ? 0 : now / 1000);
    for (const layer of visible) layer.draw();
  }

  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting && target.isConnected) visible.add(target);
      else visible.delete(target);
    }
    schedule();
  });
  const resize = new ResizeObserver(entries => {
    for (const {target, contentRect} of entries) {
      const {width, height} = contentRect;
      // Bound the backing surface for full-screen previews.
      const ratio = Math.min(scale, 1280 / Math.max(width, height));
      target.canvas.width = Math.round(width * ratio);
      target.canvas.height = Math.round(height * ratio);
    }
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', schedule);

  customElements.define('spoiler-dust', class extends HTMLElement {
    constructor() {
      super();
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d');
      this.offsetX = Math.floor(Math.random() * tile.width);
      this.offsetY = Math.floor(Math.random() * tile.height);
    }
    connectedCallback() {
      if (!this.ctx) return;
      this.append(this.canvas);
      observer.observe(this);
      resize.observe(this);
    }
    disconnectedCallback() {
      observer.unobserve(this);
      resize.unobserve(this);
      visible.delete(this);
    }
    draw() {
      const {width, height} = this.canvas;
      this.ctx.clearRect(0, 0, width, height);
      for (let y = -this.offsetY; y < height; y += tile.height) {
        for (let x = -this.offsetX; x < width; x += tile.width) {
          this.ctx.drawImage(tile, x, y);
        }
      }
    }
  });
})();
