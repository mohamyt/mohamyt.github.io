/* Dense coarse-to-fine Lucas–Kanade optical-flow estimate.
 * Independently implemented from brightness constancy and local least squares.
 * Reference: https://visionbook.mit.edu/optical_flow.html
 * Estimates apparent image motion, not simulation ground truth.
 */
(() => {
  'use strict';
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  function sample(a, w, h, x, y) {
    x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1);
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const j = iy * w + ix, right = ix < w - 1 ? 1 : 0, down = iy < h - 1 ? w : 0;
    return (a[j] * (1 - fx) + a[j + right] * fx) * (1 - fy)
      + (a[j + down] * (1 - fx) + a[j + down + right] * fx) * fy;
  }
  function blur(a, w, h, light = false) {
    const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
    const k = light ? [0.25, 0.5, 0.25] : [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
    const radius = (k.length - 1) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) sum += a[y * w + clamp(x + d, 0, w - 1)] * k[d + radius];
      tmp[y * w + x] = sum;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) sum += tmp[clamp(y + d, 0, h - 1) * w + x] * k[d + radius];
      out[y * w + x] = sum;
    }
    return out;
  }
  function boxMean(a, out, tmp, w, h, radius = 3) {
    const size = radius * 2 + 1;
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) sum += a[y * w + clamp(d, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = sum / size;
        sum += a[y * w + clamp(x + radius + 1, 0, w - 1)] - a[y * w + clamp(x - radius, 0, w - 1)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) sum += tmp[clamp(d, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / size;
        sum += tmp[clamp(y + radius + 1, 0, h - 1) * w + x] - tmp[clamp(y - radius, 0, h - 1) * w + x];
      }
    }
  }
  function down(a, w, h) {
    const nw = Math.ceil(w / 2), nh = Math.ceil(h / 2), out = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      out[y * nw + x] = (sample(a, w, h, x * 2, y * 2) + sample(a, w, h, x * 2 + 1, y * 2)
        + sample(a, w, h, x * 2, y * 2 + 1) + sample(a, w, h, x * 2 + 1, y * 2 + 1)) / 4;
    }
    return {image: out, w: nw, h: nh};
  }
  // Area resampling avoids uneven integer-sized bins when quality changes.
  function resizeArea(a, sw, sh, w, h) {
    if (sw === w && sh === h) return a;
    const tmp = new Float32Array(w * sh), out = new Float32Array(w * h);
    const dx = sw / w, dy = sh / h;
    for (let y = 0; y < sh; y++) for (let x = 0; x < w; x++) {
      const left = x * dx, right = (x + 1) * dx;
      let sum = 0;
      for (let xx = Math.floor(left); xx < Math.ceil(right); xx++) {
        sum += a[y * sw + Math.min(sw - 1, xx)] * (Math.min(right, xx + 1) - Math.max(left, xx));
      }
      tmp[y * w + x] = sum / dx;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const top = y * dy, bottom = (y + 1) * dy;
      let sum = 0;
      for (let yy = Math.floor(top); yy < Math.ceil(bottom); yy++) {
        sum += tmp[Math.min(sh - 1, yy) * w + x] * (Math.min(bottom, yy + 1) - Math.max(top, yy));
      }
      out[y * w + x] = sum / dy;
    }
    return out;
  }
  function estimatePair(previous, current, width, height) {
    const levels = [{a: previous, b: current, w: width, h: height}];
    if (Math.min(width, height) >= 32) {
      const a = down(previous, width, height), b = down(current, width, height);
      levels.push({a: a.image, b: b.image, w: a.w, h: a.h});
    }
    let result = null;
    for (let level = levels.length - 1; level >= 0; level--) {
      const {a, b, w, h} = levels[level], n = w * h;
      const u = new Float32Array(n), v = new Float32Array(n), energy = new Float32Array(n);
      if (result) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const px = x * result.w / w, py = y * result.h / h;
        u[y * w + x] = sample(result.u, result.w, result.h, px, py) * w / result.w;
        v[y * w + x] = sample(result.v, result.w, result.h, px, py) * h / result.h;
      }
      const products = Array.from({length: 5}, () => new Float32Array(n));
      const sums = Array.from({length: 5}, () => new Float32Array(n));
      const tmp = new Float32Array(n);
      // Gradients are fixed for a pyramid level. Precomputing them replaces
      // eight repeated image samples per pixel with two gradient samples.
      const ax = new Float32Array(n), ay = new Float32Array(n);
      const bx = new Float32Array(n), by = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, left = y * w + Math.max(0, x - 1), right = y * w + Math.min(w - 1, x + 1);
        const up = Math.max(0, y - 1) * w + x, down = Math.min(h - 1, y + 1) * w + x;
        ax[i] = (a[right] - a[left]) / 2; ay[i] = (a[down] - a[up]) / 2;
        bx[i] = (b[right] - b[left]) / 2; by[i] = (b[down] - b[up]) / 2;
      }
      for (let iteration = 0; iteration < 3; iteration++) {
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * w + x, xx = x + u[i], yy = y + v[i];
          const ix = (sample(bx, w, h, xx, yy) + ax[i]) / 2;
          const iy = (sample(by, w, h, xx, yy) + ay[i]) / 2;
          const it = sample(b, w, h, xx, yy) - a[i];
          products[0][i] = ix * ix; products[1][i] = ix * iy; products[2][i] = iy * iy;
          products[3][i] = ix * it; products[4][i] = iy * it;
        }
        for (let k = 0; k < 5; k++) boxMean(products[k], sums[k], tmp, w, h);
        for (let i = 0; i < n; i++) {
          const aa = sums[0][i], ab = sums[1][i], bb = sums[2][i], trace = aa + bb;
          energy[i] = trace;
          if (trace < 0.000015) { u[i] = 0; v[i] = 0; continue; }
          // Regularization gives the minimum-motion solution at ambiguous straight fronts.
          const ridge = trace * 0.012 + 0.000002;
          const det = (aa + ridge) * (bb + ridge) - ab * ab;
          const du = (ab * sums[4][i] - (bb + ridge) * sums[3][i]) / det;
          const dv = (ab * sums[3][i] - (aa + ridge) * sums[4][i]) / det;
          u[i] = clamp(u[i] + clamp(du, -1.5, 1.5), -6, 6);
          v[i] = clamp(v[i] + clamp(dv, -1.5, 1.5), -6, 6);
        }
      }
      result = {u, v, energy, w, h};
    }
    return result;
  }
  function directionRGB(angle) {
    const h = ((angle / (2 * Math.PI)) % 1 + 1) % 1, sector = h * 6;
    const f = sector - Math.floor(sector), q = 1 - f;
    return [[1, f, 0], [q, 1, 0], [0, 1, f], [0, q, 1], [f, 0, 1], [1, 0, q]][Math.floor(sector) % 6];
  }
  class Estimator {
    constructor(sourceWidth, sourceHeight, options = {}) {
      this.sourceWidth = sourceWidth; this.sourceHeight = sourceHeight;
      const sourceEdge = Math.max(sourceWidth, sourceHeight);
      this.maxEdge = Math.min(sourceEdge, clamp(Number(options.maxEdge) || 480, 128, 480));
      this.minEdge = Math.min(this.maxEdge, clamp(Number(options.minEdge) || 224, 128, 480));
      this.budgetMs = clamp(Number(options.budgetMs) || 32, 12, 50);
      this.edge = this.maxEdge; this.pendingEdge = 0;
      this.samples = 0; this.qualityFrames = 0; this.averageMs = 0; this.lastComputeMs = 0;
      this.setResolution(this.edge);
      this.current = null; this.previous = null; this.time = 0; this.elapsed = 0;
      this.ready = false; this.dirty = true; this.field = null; this.moving = 0;
    }
    setResolution(edge) {
      const ratio = Math.min(1, edge / Math.max(this.sourceWidth, this.sourceHeight));
      this.w = Math.max(1, Math.round(this.sourceWidth * ratio));
      this.h = Math.max(1, Math.round(this.sourceHeight * ratio));
      this.pixels = new Uint8ClampedArray(this.w * this.h * 4);
      this.edge = edge; this.qualityFrames = 0;
    }
    adapt(cost) {
      this.samples++; this.qualityFrames++;
      // Ignore initial JIT warmup; use hysteresis to avoid quality oscillation.
      if (this.samples <= 2) return;
      this.averageMs = this.averageMs ? this.averageMs * 0.8 + cost * 0.2 : cost;
      if (this.qualityFrames >= 12 && this.averageMs > this.budgetMs * 1.25 && this.edge > this.minEdge) {
        this.pendingEdge = Math.max(this.minEdge, Math.floor(this.edge * 0.8));
      } else if (this.qualityFrames >= 48 && this.averageMs < this.budgetMs * 0.55 && this.edge < this.maxEdge) {
        this.pendingEdge = Math.min(this.maxEdge, Math.ceil(this.edge * 1.15));
      }
    }
    capture(timers, time, discontinuity = false) {
      // Keep native activity history. Resampling and smoothing are deferred
      // until flow is visible, and changing quality retains the same frame pair.
      const frame = new Float32Array(this.sourceWidth * this.sourceHeight);
      for (let i = 0; i < frame.length; i++) frame[i] = timers[i] > 0 ? 1 : 0;
      this.previous = discontinuity ? null : this.current;
      this.elapsed = time - this.time; this.current = frame; this.time = time;
      this.ready = !!this.previous && this.elapsed > 0; this.dirty = true;
    }
    getImage() {
      if (!this.dirty) return this;
      if (this.pendingEdge) { this.setResolution(this.pendingEdge); this.pendingEdge = 0; }
      const started = performance.now();
      this.dirty = false; this.moving = 0;
      const prepare = a => blur(resizeArea(a, this.sourceWidth, this.sourceHeight, this.w, this.h), this.w, this.h, true);
      this.field = this.ready ? estimatePair(prepare(this.previous), prepare(this.current), this.w, this.h) : null;
      const steps = Math.max(this.elapsed / 0.05, 0.001);
      for (let i = 0; i < this.w * this.h; i++) {
        // Standard white-centered direction palette: no motion is white,
        // while increasing speed increases color saturation.
        let r = 255, g = 255, b = 255;
        if (this.field) {
          const u = this.field.u[i] * this.sourceWidth / this.w / steps;
          const v = this.field.v[i] * this.sourceHeight / this.h / steps;
          const magnitude = Math.hypot(u, v), texture = this.field.energy[i];
          if (magnitude > 0.035 && texture > 0.00006) {
            const rgb = directionRGB(Math.atan2(v, u));
            const saturation = Math.pow(Math.min(1, magnitude / 1.6), 0.6) * Math.min(1, texture * 600);
            [r, g, b] = rgb.map(c => Math.round((1 - saturation + c * saturation) * 255)); this.moving++;
          }
        }
        const p = i * 4;
        this.pixels[p] = r; this.pixels[p + 1] = g; this.pixels[p + 2] = b; this.pixels[p + 3] = 255;
      }
      this.lastComputeMs = performance.now() - started;
      if (this.ready) this.adapt(this.lastComputeMs);
      return this;
    }
  }
  globalThis.RetinalFlow = {Estimator, estimatePair, directionRGB, blur};
})();
