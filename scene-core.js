(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChristmasCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createRandom(seed) {
    let state = seed >>> 0;
    return function () {
      state += 0x6D2B79F5;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createTree(count, seed) {
    if (!Number.isFinite(count) || count <= 0) return [];
    const total = Math.min(15000, Math.floor(count));
    const random = createRandom(seed);
    const particles = [];
    const leaves = Math.floor(total * 0.74);
    const ribbonEnd = Math.floor(total * 0.94);

    for (let i = 0; i < total; i += 1) {
      const kind = i < leaves ? 'leaf' : i < ribbonEnd ? 'ribbon' : 'ornament';
      let t;
      let angle;
      let radius;

      if (kind === 'ribbon') {
        t = (i - leaves) / Math.max(1, ribbonEnd - leaves - 1);
        angle = t * Math.PI * 10 + 0.6;
        radius = Math.pow(t, 0.9) * 0.91 + 0.015;
      } else {
        t = Math.pow(random(), 0.72);
        angle = random() * Math.PI * 2;
        const branch = 0.9 + Math.sin(t * Math.PI * 14) * 0.07;
        const depth = kind === 'ornament' ? 1 : 0.38 + Math.sqrt(random()) * 0.62;
        radius = Math.pow(t, 0.9) * 0.9 * branch * depth;
      }

      particles.push({
        x: Math.cos(angle) * radius,
        y: 1.27 - t * 2.46,
        z: Math.sin(angle) * radius,
        size: kind === 'ornament' ? 2 + random() * 1.8 :
          kind === 'ribbon' ? 0.9 + random() * 0.7 : 0.5 + random() * 1.2,
        phase: random() * Math.PI * 2,
        kind,
        hue: random(),
      });
    }
    return particles;
  }

  function project(point, rotation, camera) {
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    const x = point.x * cosine - point.z * sine;
    const z = point.x * sine + point.z * cosine;
    const scale = camera / Math.max(0.2, camera - z);
    return { x: x * scale, y: point.y * scale, z, scale };
  }

  function frameDelta(previous, current) {
    return Math.min(0.05, Math.max(0, (current - previous) / 1000));
  }

  // Advance a shared timeline in seconds. Easing and phase offsets belong to
  // the individual layers, so reversing always retraces the same path.
  function advanceExpansion(current, target, delta) {
    const seconds = target > current ? 2.4 : 2.2;
    const step = Math.min(.08, Math.max(0, delta)) / seconds;
    if (Math.abs(target - current) <= step + 1e-9) return target;
    return current + Math.sign(target - current) * step;
  }

  function getQuality(width, reduced) {
    return {
      particles: reduced ? 2000 : width < 600 ? 2200 : 3400,
      snow: width < 600 ? 44 : 80,
      dpr: width < 600 ? 1.75 : 2,
    };
  }

  return { createRandom, createTree, project, frameDelta, advanceExpansion, getQuality };
});
