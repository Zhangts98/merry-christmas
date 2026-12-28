(function () {
  'use strict';
  const core = window.ChristmasCore;

  function create(options) {
    const { canvas, skyCanvas, page, scene, anchors, onPositions, onTap } = options;
    const context = canvas.getContext('2d');
    const sky = skyCanvas.getContext('2d');
    if (!context || !sky) throw new Error('Canvas is unavailable');
    const random = core.createRandom(12252026);
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stars = Array.from({ length: 85 }, () => ({
      x: random(), y: random(), size: 0.3 + random(), phase: random() * 6.28,
    }));
    const snowflakes = Array.from({ length: 80 }, () => ({
      x: random(), y: random(), radius: 0.45 + random() * 1.25,
      speed: 7 + random() * 15, phase: random() * 6.28,
    }));
    let centerY = 0, width = 1, height = 1, skyWidth = 1, skyHeight = 1, unit = 1;
    let quality, particles = [], projected = [];
    let paused = preference.matches, snow = !preference.matches, occupied = false;
    let frameId = 0, lastFrame = 0, time = 0, rotation = 0.3, targetRotation = 0.3;
    let expansion = 0, targetExpansion = 0, rotationSpeed = 0.085, mode = 'tree';
    let leanX = 0, leanY = 0, targetLeanX = 0, targetLeanY = 0;
    let drag = null, lit = false, lightAge = 100, burst = [], ripples = [], meteors = [], gestureSnowflakes = [];
    let wishColor = null, destroyed = false;
    const listeners = [];

    function listen(element, type, handler) {
      element.addEventListener(type, handler);
      listeners.push(() => element.removeEventListener(type, handler));
    }

    function makeGlow(red, green, blue) {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 64;
      const paint = sprite.getContext('2d');
      const gradient = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, '#fff8e8');
      gradient.addColorStop(0.09, `rgba(${red},${green},${blue},.95)`);
      gradient.addColorStop(0.23, `rgba(${red},${green},${blue},.36)`);
      gradient.addColorStop(0.55, `rgba(${red},${green},${blue},.07)`);
      gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
      paint.fillStyle = gradient;
      paint.fillRect(0, 0, 64, 64);
      return sprite;
    }

    const sprites = {
      gold: makeGlow(232, 184, 101), white: makeGlow(242, 235, 207),
      sage: makeGlow(133, 188, 163), rose: makeGlow(230, 160, 185), ice: makeGlow(154, 200, 234),
    };

    function requestRender() {
      if (!frameId && !document.hidden && !destroyed) frameId = requestAnimationFrame(render);
    }

    function resizeCanvas(element, paint, w, h, dpr) {
      const pixelWidth = Math.max(1, Math.round(w * dpr));
      const pixelHeight = Math.max(1, Math.round(h * dpr));
      if (element.width !== pixelWidth || element.height !== pixelHeight) {
        element.width = pixelWidth;
        element.height = pixelHeight;
      }
      paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1) return;
      width = bounds.width;
      height = bounds.height;
      const styles = getComputedStyle(scene);
      const top = parseFloat(styles.getPropertyValue('--stage-top')) || 65;
      const bottom = parseFloat(styles.getPropertyValue('--stage-bottom')) || 90;
      unit = Math.min(width / 2.3, Math.max(height * .46, height - top - bottom) / 3);
      centerY = (height + top - bottom) / 2;
      quality = core.getQuality(window.innerWidth, preference.matches);
      const dpr = Math.min(window.devicePixelRatio || 1, quality.dpr);
      resizeCanvas(canvas, context, width, height, dpr);
      skyWidth = page.clientWidth;
      skyHeight = page.clientHeight;
      resizeCanvas(skyCanvas, sky, skyWidth, skyHeight, Math.min(dpr, 1.5));
      if (particles.length !== quality.particles) {
        particles = core.createTree(quality.particles, 20261225);
        const random = core.createRandom(20261226);
        projected = particles.map((particle) => ({
          particle,
          home: { x: particle.x, y: particle.y, z: particle.z },
          galaxy: { x: (random() - 0.5) * 5.8, y: (random() - 0.5) * 4.8, z: (random() - 0.5) * 5.8 },
          x: 0, y: 0, z: 0, scale: 1,
        }));
      }
      requestRender();
    }

    function drawSky() {
      sky.clearRect(0, 0, skyWidth, skyHeight);
      stars.forEach((star) => {
        sky.globalAlpha = 0.2 + (1 + Math.sin(time * 0.6 + star.phase)) * 0.13;
        sky.fillStyle = '#d8ddc8';
        sky.beginPath();
        sky.arc(star.x * skyWidth, star.y * skyHeight, star.size, 0, Math.PI * 2);
        sky.fill();
      });
      if (snow) {
        for (let i = 0; i < quality.snow; i += 1) {
          const flake = snowflakes[i];
          const x = flake.x * skyWidth + Math.sin(time * 0.22 + flake.phase) * 20;
          const y = (flake.y * skyHeight + time * flake.speed) % (skyHeight + 15) - 7;
          sky.globalAlpha = 0.18 + flake.radius * 0.12;
          sky.fillStyle = '#e3e6d9';
          sky.beginPath();
          sky.arc(x, y, flake.radius, 0, Math.PI * 2);
          sky.fill();
        }
      }
      sky.globalAlpha = 1;
    }

    function drawGround(cx, cy, brightness) {
      const y = cy + unit * 1.34;
      context.save();
      context.translate(cx, y);
      context.scale(unit * 1.23, unit * 0.2);
      const halo = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      halo.addColorStop(0, `rgba(204,176,109,${0.11 * brightness})`);
      halo.addColorStop(1, 'rgba(158,160,105,0)');
      context.fillStyle = halo;
      context.fillRect(-1, -1, 2, 2);
      context.restore();
      [0.9, 1.08].forEach((size, index) => {
        context.strokeStyle = index ? '#cfba8210' : '#cfba8223';
        context.lineWidth = 0.65;
        context.beginPath();
        context.ellipse(cx, y + index * 3, unit * size, unit * (0.1 + index * 0.04), 0, 0, Math.PI * 2);
        context.stroke();
      });
      for (let i = 0; i < 36; i += 1) {
        const a = i * 2.39996, radius = Math.sqrt(i / 36);
        const x = cx + Math.cos(a) * radius * unit * 1.13;
        const py = y + Math.sin(a) * radius * unit * 0.17;
        context.globalAlpha = (0.18 + Math.sin(i + time) * 0.1) * brightness;
        context.drawImage(sprites.gold, x - 3, py - 3, 6, 6);
      }
      context.globalAlpha = 1;
    }

    function drawStar(cx, cy, brightness, angle) {
      const y = cy - unit * 1.4;
      const radius = Math.max(8, unit * 0.058);
      context.globalAlpha = Math.min(1, 0.55 * brightness);
      context.drawImage(sprites.gold, cx - radius * 5, y - radius * 5, radius * 10, radius * 10);
      context.globalAlpha = 1;
      context.save();
      context.translate(cx, y);
      // The Canvas fallback has no depth axis, so yaw is represented by the
      // star's visible face turning with the same tree rotation angle.
      context.rotate(angle);
      const pulse = 1 + Math.sin(time * 1.3) * 0.05;
      context.scale(pulse, pulse);
      context.shadowColor = '#f2cf83';
      context.shadowBlur = 16 * brightness;
      context.fillStyle = '#f9e4ad';
      context.strokeStyle = '#fff2cf';
      context.lineWidth = 0.6;
      context.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const r = i % 2 === 0 ? radius : radius * 0.43;
        if (i === 0) context.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
        else context.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
      }
      context.closePath();
      context.fill();
      context.stroke();
      context.shadowBlur = 0;
      context.strokeStyle = '#eed39a50';
      context.beginPath();
      context.moveTo(-radius * 2.2, 0); context.lineTo(radius * 2.2, 0);
      context.moveTo(0, -radius * 2.2); context.lineTo(0, radius * 2.2);
      context.stroke();
      context.restore();
    }

    function drawEffects(cx, cy) {
      const flash = Math.max(0, 1 - lightAge / 2.4);
      if (flash > 0 && !paused) {
        burst.forEach((spark) => {
          const x = cx + Math.cos(spark.angle) * spark.speed * lightAge;
          const y = cy - unit * 0.8 + Math.sin(spark.angle) * spark.speed * lightAge + lightAge ** 2 * 18;
          const size = spark.size * (1 + lightAge * 0.2);
          context.globalAlpha = flash * 0.85;
          context.drawImage(sprites.gold, x - size / 2, y - size / 2, size, size);
        });
      }
      ripples.forEach((ripple) => {
        const progress = ripple.age / 1.1;
        context.globalAlpha = Math.max(0, 1 - progress) * 0.7;
        context.strokeStyle = '#eed6a5';
        context.lineWidth = 0.8;
        context.beginPath();
        context.arc(ripple.x * width, ripple.y * height, 6 + progress * 52, 0, Math.PI * 2);
        context.stroke();
        for (let i = 0; i < 8; i += 1) {
          const a = i * Math.PI / 4;
          const x = ripple.x * width + Math.cos(a) * progress * 65;
          const y = ripple.y * height + Math.sin(a) * progress * 65;
          context.drawImage(sprites.gold, x - 4, y - 4, 8, 8);
        }
      });
      meteors.forEach((meteor) => {
        const p = meteor.age / 1.5;
        const x = width * (0.1 + p * 0.9);
        const y = height * (0.03 + p * 0.28);
        context.globalAlpha = Math.max(0, Math.sin(p * Math.PI));
        const trail = context.createLinearGradient(x - 70, y - 28, x, y);
        trail.addColorStop(0, '#e9cd9400'); trail.addColorStop(1, '#f9e4b4');
        context.strokeStyle = trail;
        context.lineWidth = 1.3;
        context.beginPath(); context.moveTo(x - 70, y - 28); context.lineTo(x, y); context.stroke();
        context.drawImage(sprites.white, x - 9, y - 9, 18, 18);
      });
      gestureSnowflakes.forEach((flake) => {
        const progress = flake.age / flake.life;
        const alpha = Math.min(1, progress * 5, (1 - progress) * 2.2);
        const x = flake.x * width + Math.sin(flake.age * flake.drift + flake.phase) * flake.sway;
        const y = flake.y * height + flake.age * flake.speed * height;
        context.save();
        context.globalAlpha = alpha * .9;
        context.translate(x, y);
        context.rotate(flake.rotation + flake.age * flake.spin);
        context.strokeStyle = '#f5ffff';
        context.lineWidth = Math.max(.7, flake.size * .14);
        context.beginPath();
        context.moveTo(-flake.size, 0); context.lineTo(flake.size, 0);
        context.moveTo(0, -flake.size); context.lineTo(0, flake.size);
        context.moveTo(-flake.size * .7, -flake.size * .7); context.lineTo(flake.size * .7, flake.size * .7);
        context.moveTo(-flake.size * .7, flake.size * .7); context.lineTo(flake.size * .7, -flake.size * .7);
        context.stroke();
        context.restore();
      });
      context.globalAlpha = 1;
    }

    function drawTree() {
      context.clearRect(0, 0, width, height);
      const cx = width * 0.5 + leanX * 5;
      const cy = centerY + leanY * 3;
      const brightness = (lit ? 1.3 : 1) + Math.max(0, 1 - lightAge / 1.8) * 0.65;
      drawGround(cx, cy, brightness);
      const glow = context.createRadialGradient(cx, cy, 0, cx, cy, unit * 1.35);
      glow.addColorStop(0, `rgba(209,175,95,${0.032 * brightness})`);
      glow.addColorStop(1, 'rgba(209,175,95,0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);
      const angle = rotation + leanX * 0.035;
      const blend = expansion * expansion * (3 - 2 * expansion);
      for (const vertex of projected) {
        const point = vertex.particle;
        const progress = Math.max(0, Math.min(1, (expansion - point.hue * .2) / .8));
        const travel = progress * progress * (3 - 2 * progress);
        const arc = 4 * travel * (1 - travel);
        const px = vertex.home.x + (vertex.galaxy.x - vertex.home.x) * travel;
        const py = vertex.home.y + (vertex.galaxy.y - vertex.home.y) * travel + arc * .24;
        const pz = vertex.home.z + (vertex.galaxy.z - vertex.home.z) * travel;
        const turn = angle + arc * (.6 + point.hue * .5);
        const x = px * Math.cos(turn) - pz * Math.sin(turn);
        vertex.z = px * Math.sin(turn) + pz * Math.cos(turn);
        vertex.scale = 6 / (6 - vertex.z);
        vertex.x = cx + x * vertex.scale * unit;
        vertex.y = cy - py * vertex.scale * unit;
      }
      projected.sort((a, b) => a.z - b.z);
      context.globalCompositeOperation = 'screen';
      for (const vertex of projected) {
        const point = vertex.particle;
        let sprite = point.hue > 0.88 ? sprites.sage : sprites.gold;
        let alpha = (0.47 + (vertex.z + 1) * 0.26) *
          (0.77 + Math.sin(time * 1.35 + point.phase) * 0.23) * brightness;
        let size = point.size * vertex.scale * (unit / 190) * 5;
        if (point.kind === 'ribbon') { sprite = sprites.white; alpha *= 1.07; size *= 1.1; }
        else if (point.kind === 'ornament') { sprite = point.hue > 0.65 ? sprites.white : sprites.gold; alpha *= 0.8; size *= 1.3; }
        else alpha *= 0.88;
        context.globalAlpha = Math.min(1, alpha);
        context.drawImage(sprite, vertex.x - size / 2, vertex.y - size / 2, size, size);
      }
      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';
      drawStar(cx, cy, brightness, angle);
      const positions = {};
      Object.entries(anchors).forEach(([id, point]) => {
        const projectedPoint = core.project({
          x: point.x * (1 + blend * 2.2),
          y: point.y + (point.y > 0 ? 1 : -1) * blend * (Math.abs(point.y) + 0.35),
          z: point.z * (1 + blend * 2.2),
        }, angle, 6);
        positions[id] = { x: cx + projectedPoint.x * unit, y: cy - projectedPoint.y * unit, depth: projectedPoint.z };
      });
      positions.top = { x: cx, y: cy - unit * 1.4, depth: 1 };
      if (wishColor && positions.wish) {
        const position = positions.wish;
        context.globalAlpha = 0.9;
        context.drawImage(sprites[wishColor] || sprites.gold, position.x - 24, position.y - 24, 48, 48);
        context.globalAlpha = 1;
      }
      drawEffects(cx, cy);
      onPositions(positions);
    }

    function render(now) {
      frameId = 0;
      const delta = lastFrame ? core.frameDelta(lastFrame, now) : 0;
      lastFrame = now;
      if (!paused) {
        time += delta; lightAge += delta;
        expansion = core.advanceExpansion(expansion, targetExpansion, delta);
        if (!drag && !occupied) targetRotation += delta * rotationSpeed;
        const smoothing = 1 - Math.exp(-delta * 7);
        rotation += (targetRotation - rotation) * smoothing;
        leanX += (targetLeanX - leanX) * smoothing;
        leanY += (targetLeanY - leanY) * smoothing;
      } else { rotation = targetRotation; }
      // Short-lived responses still need to expire while the main scene is paused.
      // The structural animation remains stopped, while ripples and particles keep
      // a small independent clock so an interaction cannot leave them frozen.
      ripples.forEach((ripple) => { ripple.age += delta; });
      meteors.forEach((meteor) => { meteor.age += delta; });
      gestureSnowflakes.forEach((flake) => { flake.age += delta; });
      ripples = ripples.filter((ripple) => ripple.age < 1.1);
      meteors = meteors.filter((meteor) => meteor.age < 1.5);
      gestureSnowflakes = gestureSnowflakes.filter((flake) => flake.age < flake.life);
      drawSky(); drawTree();
      if (options.onExpansion) options.onExpansion(expansion);
      if (!paused || ripples.length || meteors.length || gestureSnowflakes.length) requestRender();
    }

    function light(big) {
      lit = true;
      lightAge = paused ? 3 : 0;
      burst = Array.from({ length: big ? 110 : 55 }, () => ({
        angle: random() * Math.PI * 2,
        speed: 30 + random() * (big ? 150 : 100), size: 5 + random() * 8,
      }));
      requestRender();
    }

    function ripple(x, y) {
      ripples.push({ x: x / width, y: y / height, age: paused ? 0.35 : 0 });
      ripples = ripples.slice(-5);
      requestRender();
    }

    function snowAlongGesture(points) {
      const clean = (points || []).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
      if (!clean.length) return;
      const stride = Math.max(1, Math.floor(clean.length / 28));
      for (let index = 0; index < clean.length; index += stride) {
        const point = clean[index];
        const count = index % 2 ? 1 : 2;
        for (let copy = 0; copy < count; copy += 1) {
          gestureSnowflakes.push({
            x: Math.max(0, Math.min(1, point.x + (random() - .5) * .018)),
            y: Math.max(0, Math.min(1, point.y + (random() - .5) * .018)),
            age: paused ? .12 : 0,
            life: 1.45 + random() * .9,
            speed: .12 + random() * .16,
            size: 3 + random() * 4,
            drift: 1.5 + random() * 2,
            sway: 4 + random() * 9,
            phase: random() * Math.PI * 2,
            rotation: random() * Math.PI,
            spin: (random() - .5) * 2,
          });
        }
      }
      gestureSnowflakes = gestureSnowflakes.slice(-180);
      requestRender();
    }

    listen(canvas, 'pointerdown', (event) => {
      if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, angle: targetRotation, moved: false };
      canvas.setPointerCapture(event.pointerId);
    });
    listen(canvas, 'pointermove', (event) => {
      if (drag && event.pointerId === drag.id) {
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (Math.hypot(dx, dy) > 8) drag.moved = true;
        if (drag.moved) {
          targetRotation = drag.angle + dx * 0.009;
          rotation = targetRotation;
          requestRender();
        }
      } else if (event.pointerType === 'mouse' && !paused && !occupied) {
        const bounds = canvas.getBoundingClientRect();
        targetLeanX = ((event.clientX - bounds.left) / width - 0.5) * 2;
        targetLeanY = ((event.clientY - bounds.top) / height - 0.5) * 2;
      }
    });
    function endDrag(event) {
      if (!drag || event.pointerId !== drag.id) return;
      const tapped = event.type === 'pointerup' && !drag.moved;
      drag = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (tapped) {
        const bounds = canvas.getBoundingClientRect();
        (onTap || ripple)(event.clientX - bounds.left, event.clientY - bounds.top);
      }
    }
    listen(canvas, 'pointerup', endDrag);
    listen(canvas, 'pointercancel', endDrag);
    listen(canvas, 'lostpointercapture', () => { drag = null; });
    listen(canvas, 'pointerleave', () => { targetLeanX = 0; targetLeanY = 0; });
    listen(canvas, 'keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        targetExpansion = Math.max(0, Math.min(1, targetExpansion + (event.key === 'ArrowDown' ? .2 : -.2)));
        if (paused) expansion = targetExpansion;
        if (options.onKeyboardExpansion) options.onKeyboardExpansion(targetExpansion);
        requestRender();
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      targetRotation += event.key === 'ArrowLeft' ? -0.3 : 0.3;
      requestRender();
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(frameId); frameId = 0; drag = null; }
      else { lastFrame = 0; requestRender(); }
    });
    listen(preference, 'change', resize);
    let observer;
    if ('ResizeObserver' in window) {
      observer = new ResizeObserver(resize);
      observer.observe(scene); observer.observe(page);
    } else listen(window, 'resize', resize);
    resize();

    return {
      light: () => light(false),
      celebrate: () => light(true),
      shootStar() {
        meteors.push({ age: paused ? 0.65 : 0 }); meteors = meteors.slice(-3); requestRender();
      },
      ripple,
      snowAlongGesture,
      setPaused(value) {
        paused = value; lastFrame = 0;
        if (paused) { ripples = []; meteors = []; lightAge = 100; rotation = targetRotation; }
        requestRender();
      },
      setSnow(value) { snow = value; requestRender(); },
      setOccupied(value) {
        occupied = value;
        if (value) { targetLeanX = leanX; targetLeanY = leanY; }
      },
      focusAnchor(id) {
        if (!anchors[id]) return;
        const point = anchors[id];
        const desired = Math.atan2(point.x, point.z);
        targetRotation += Math.atan2(Math.sin(desired - targetRotation), Math.cos(desired - targetRotation));
        requestRender();
      },
      setWishColor(color) { wishColor = color; requestRender(); },
      setExpansion(value) {
        expansion = targetExpansion = Math.max(0, Math.min(1, Number(value) || 0));
        requestRender();
      },
      setMode(nextMode) {
        mode = nextMode || 'tree';
        if (mode === 'galaxy') targetExpansion = 1;
        else if (mode === 'tree') targetExpansion = 0;
        rotationSpeed = mode === 'spin' ? 1.2 : 0.085;
        if (paused && (mode === 'tree' || mode === 'galaxy')) expansion = targetExpansion;
        requestRender();
      },
      rotateBy(amount) { targetRotation += Number(amount) || 0; requestRender(); },
      setPhotos() {},
      focusPhoto() {},
      focusPoint() { return null; },
      resize,
      destroy() {
        destroyed = true; cancelAnimationFrame(frameId);
        if (observer) observer.disconnect();
        listeners.forEach((remove) => remove());
      },
    };
  }

  window.ChristmasScene = { create };
})();
