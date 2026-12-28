(function () {
  'use strict';

  const THREE = window.THREE;
  const fallback = window.ChristmasScene;

  function createFallback(options) {
    if (!fallback || typeof fallback.create !== 'function') throw new Error('No scene renderer is available');
    if (options && options.canvas && !options.canvas.getContext('2d')) {
      const replacement = options.canvas.cloneNode(false);
      options.canvas.replaceWith(replacement);
      options = Object.assign({}, options, { canvas: replacement });
    }
    const scene = fallback.create(options);
    if (options.scene) options.scene.dataset.renderer = 'canvas';
    scene.setExpansion = scene.setExpansion || (() => {});
    scene.setMode = scene.setMode || (() => {});
    scene.rotateBy = scene.rotateBy || (() => {});
    scene.setPhotos = () => {};
    scene.focusPhoto = () => {};
    scene.focusPoint = () => null;
    scene.setGestureInput = () => {};
    scene.snowAlongGesture = scene.snowAlongGesture || (() => {});
    return scene;
  }

  function create(options) {
    if (!THREE || !options || !options.canvas) return createFallback(options);
    const { canvas, scene: sceneElement, anchors, onPositions, onTap, onPhotoSelect } = options;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: true,
      powerPreference: 'low-power',
      premultipliedAlpha: true,
    });
    if (!gl) return createFallback(options);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: false, powerPreference: 'low-power' });
    } catch {
      return createFallback(options);
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 650 ? 1.15 : 1.35));
    renderer.setClearColor(0, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const world = new THREE.Scene();
    world.fog = new THREE.FogExp2(0x103730, .018);
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 80);
    camera.position.set(0, 0, 12);

    const ambient = new THREE.HemisphereLight(0xb5ded2, 0x09221e, 1.7);
    world.add(ambient);
    const keyLight = new THREE.PointLight(0xffe2bb, 32, 12);
    keyLight.position.set(-2.8, 3.4, 3.5);
    world.add(keyLight);
    const fillLight = new THREE.PointLight(0x8edbbd, 12, 10);
    fillLight.position.set(3.3, 0.6, -2.8);
    world.add(fillLight);

    const treeRig = new THREE.Group();
    treeRig.position.y = -0.03;
    world.add(treeRig);
    const treeShape = new THREE.Group();
    const treeDetails = new THREE.Group();
    treeRig.add(treeShape, treeDetails);

    const random = window.ChristmasCore ? window.ChristmasCore.createRandom(20261225) : Math.random;
    const listeners = [];
    const disposable = [];
    const photoObjects = [];
    let width = 1;
    let height = 1;
    let resizeObserver = null;
    let frameId = 0;
    let previousTime = 0;
    let time = 0;
    let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let snowEnabled = !paused;
    let occupied = false;
    let dragging = null;
    let rotation = 0.16;
    let targetRotation = rotation;
    let rotationSpeed = 0.085;
    let mode = 'tree';
    let expansion = 0;
    let targetExpansion = 0;
    let flash = 0;
    let destroyed = false;
    let focusedPhoto = null;
    let lastExpansionPercent = -1;
    let gestureInput = null;
    let lastGestureInput = null;
    let gestureRelease = 0;
    const TAU = Math.PI * 2;
    const mobile = window.innerWidth < 650;
    const scatteredObjects = [];
    const gifts = [];
    const giftRay = new THREE.Raycaster();
    const rippleEffects = [];
    const meteorEffects = [];
    const gestureSnowEffects = [];
    const glowTexture = radialTexture([[0, 1], [0.12, .8], [.32, .26], [.62, .065], [1, 0]]);
    const bulbTexture = radialTexture([[0, 1], [.15, 1], [.21, .92], [.28, .36], [.52, .1], [1, 0]]);
    const fields = [];
    const garlands = [];
    const particles = createCanopyParticles();
    const snow = createSnow();
    const rippleGeometry = new THREE.RingGeometry(0.97, 1, 64);
    disposable.push(rippleGeometry);
    sceneElement.dataset.renderer = 'webgl';

    function radialTexture(stops) {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 96;
      const paint = sprite.getContext('2d');
      const gradient = paint.createRadialGradient(48, 48, 0, 48, 48, 48);
      stops.forEach(([at, opacity]) => gradient.addColorStop(at, 'rgba(255,255,255,' + opacity + ')'));
      paint.fillStyle = gradient;
      paint.fillRect(0, 0, 96, 96);
      const texture = new THREE.CanvasTexture(sprite);
      disposable.push(texture);
      return texture;
    }

    function glow(parent, size, color, opacity) {
      const material = new THREE.SpriteMaterial({
        map: glowTexture, color, opacity, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.setScalar(size);
      parent.add(sprite);
      disposable.push(material);
      return sprite;
    }

    function polar(angle, radius, y) {
      return new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
    }

    function canopyRadius(t) {
      return 0.045 + 1.49 * Math.pow(t, 0.91);
    }

    // The same sprigs and bulbs travel along curved paths into a tilted spiral.
    // Attribute buffers stay on the GPU. Motion uses elapsed time, independent of FPS.
    function addField(positions, destinations, colors, seeds, sizes) {
      const geometry = new THREE.BufferGeometry();
      for (const [name, data, components] of [
        ['position', positions, 3], ['destination', destinations, 3], ['tint', colors, 3],
        ['seed', seeds, 1], ['diameter', sizes, 1],
      ]) {
        if (data) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, components));
      }
      const lights = Boolean(sizes);
      const material = new THREE.ShaderMaterial({
        defines: lights ? { BULBS: 1 } : {},
        uniforms: {
          spread: { value: 0 }, clock: { value: 0 }, intensity: { value: 1 },
          hand: { value: new THREE.Vector3() }, pixels: { value: 1 },
          bulb: { value: bulbTexture }, aspect: { value: 1 },
        },
        transparent: lights, depthWrite: !lights,
        blending: lights ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
        vertexShader: `
          attribute vec3 destination;
          attribute vec3 tint;
          attribute float seed;
          uniform float spread;
          uniform float clock;
          uniform float intensity;
          uniform vec3 hand;
          uniform float aspect;
          varying vec3 lightColor;
          #ifdef BULBS
            attribute float diameter;
            uniform float pixels;
          #endif
          void main() {
            // Bulbs peel away first. Branch tips follow in waves from the crown.
            float layer = clamp((2.0 - position.y) / 4.0, 0., 1.);
            #ifdef BULBS
              float delay = seed * .12;
            #else
              float delay = .06 + layer * .12 + seed * .08;
            #endif
            float t = smoothstep(delay, delay + .74, spread);
            vec3 p = mix(position, destination, t);
            float arc = (0.65 + seed * 0.84) * t * (1.0 - t) * 4.0;
            p.xz = mat2(cos(arc), sin(arc), -sin(arc), cos(arc)) * p.xz;
            p.y += (seed - 0.32) * arc + t * 0.1 * sin(clock + seed * 33.0);
            p.xz *= 1. + .21 * arc;
            vec4 view = modelViewMatrix * vec4(p, 1.);
            vec4 clip = projectionMatrix * view;
            vec2 delta = clip.xy / clip.w - hand.xy;
            delta.x *= aspect;
            float falloff = max(0., 1. - length(delta) * 2.0);
            view.xy += delta * hand.z * falloff * falloff * 3.2;
            gl_Position = projectionMatrix * view;
            float depth = clamp(0.9 + view.z * 0.12 + 1.36, 0.45, 1.15);
            #ifdef BULBS
              float pulse = 0.75 + 0.25 * sin(clock * (1.5 + seed * 2.) + seed * 190.);
              float sparkle = pow(pulse, 10.0);
              gl_PointSize = max(1., diameter * pixels * (1. + sparkle * 0.38 + t * 0.24) / -view.z);
              lightColor = tint * (pulse + sparkle * 0.7 + .36 * arc) * intensity * depth;
            #else
              lightColor = tint * depth * (1. + (intensity - 1.) * 0.45 + t * 0.38);
            #endif
          }
        `,
        fragmentShader: `
          varying vec3 lightColor;
          uniform sampler2D bulb;
          void main() {
            #ifdef BULBS
              gl_FragColor = vec4(lightColor, texture2D(bulb, gl_PointCoord).a);
            #else
              gl_FragColor = vec4(lightColor, 1.0);
            #endif
            #include <colorspace_fragment>
          }
        `,
      });
      const object = lights ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
      object.frustumCulled = false;
      treeShape.add(object);
      disposable.push(geometry, material);
      fields.push(material.uniforms);
    }

    function orbit(seed, radius, angle) {
      return polar(angle, radius, 0.26 * Math.sin(angle * 2 + radius) +
        Math.cos(angle) * radius * 0.21 + (seed - 0.5) * (2.85 - radius * 0.29) - 0.14);
    }

    function addFoliage() {
      const vertices = [], away = [], colors = [], seeds = [];
      const green = [0x0a3528, 0x11523a, 0x186248, 0x20734b, 0x34865a, 0x47976a, 0x78ae7d];
      const palette = green.map((color) => new THREE.Color(color));
      const levels = mobile ? 29 : 38;
      for (let level = 0; level < levels; level += 1) {
        const t = (level + 1) / levels;
        const branches = Math.floor(9 + t * (mobile ? 44 : 66));
        for (let b = 0; b < branches; b += 1) {
          const a = TAU * (b + random() * 0.48) / branches + level * 2.4;
          const radius = canopyRadius(t) * (0.87 + 0.12 * random() + 0.045 * Math.sin(t * 49));
          const length = 0.13 + t * 0.48;
          const y = 2.04 - t * 3.89 + random() * 0.1;
          const tint = random();
          const needles = mobile ? 21 : 32;
          for (let i = 0; i < needles; i += 1) {
            const f = random();
            const r = radius - length * (1 - f);
            const h = y + (1 - f) * length * 0.42 + f * f * 0.095;
            const side = (i % 2 ? 1 : -1) * (0.32 + random() * 1.1);
            const base = polar(a, r, h);
            const tip = polar(a + side, (0.075 + random() * 0.16) * (0.56 + t * 0.58),
              (random() - 0.45) * 0.16 + f * 0.03).add(base);
            const edge = polar(a - Math.PI / 2, 0.022 + random() * 0.042, -0.035);
            const color = palette[Math.floor((tint * 0.25 + f * 0.35 + random() * 0.4) * 6.99)];
            const seed = random();
            const rad = 0.2 + 3.97 * Math.sqrt(random());
            const dest = orbit(seed, rad, rad * 1.12 + Math.floor(random() * 4) * TAU / 4 + random() * 1.14);
            for (let k = 0; k < 3; k += 1) {
              const v = k === 2 ? tip : base.clone().addScaledVector(edge, k ? 1 : -1);
              vertices.push(v.x, v.y, v.z);
              away.push(dest.x + (v.x - base.x) * .265, dest.y + (v.y - base.y) * .265, dest.z + (v.z - base.z) * .265);
              const light = k === 2 ? 1.4 : 0.56;
              colors.push(color.r * light, color.g * light, color.b * light);
              seeds.push(seed);
            }
          }
        }
      }
      addField(vertices, away, colors, seeds);
    }

    function addLights() {
      const vertices = [], away = [], colors = [], seeds = [], sizes = [];
      const count = mobile ? 3700 : 6500;
      const palette = [0xffcb68, 0xffedaf, 0xff932c, 0xfffcdf, 0x71d592, 0xff4226].map((v) => new THREE.Color(v));
      for (let i = 0; i < count; i += 1) {
        const t = Math.sqrt(random());
        const strand = i < 290;
        const bright = strand || random() < .075;
        const a = strand ? t * TAU * 5.2 + 2.6 : random() * TAU;
        const r = canopyRadius(t) * (strand ? 1.03 : .62 + random() * .51);
        const pos = polar(a, r + (strand ? .06 : 0), 2.02 - t * 3.88 + Math.sin(a * 3) * .045);
        const seed = random();
        const rad = 0.17 + Math.pow(random(), .62) * 4.25;
        const angle = rad * 1.16 + i % 4 * TAU / 4 + random() * .85;
        const dest = orbit(seed, rad, angle);
        if (bright && !strand) dest.y *= 1.65;
        const color = palette[strand ? i % 2 : Math.floor(random() * palette.length)];
        const light = bright ? 1.08 : 0.32 + random() * .52;
        vertices.push(pos.x, pos.y, pos.z);
        away.push(dest.x, dest.y, dest.z);
        colors.push(color.r * light, color.g * light, color.b * light);
        seeds.push(seed);
        sizes.push(bright ? .079 + random() * .116 : .021 + random() * .052);
      }
      addField(vertices, away, colors, seeds, sizes);
    }

    // A woven red sash and an independent fine gold garland. Each cross section
    // is sampled in both formations so the hem unfurls along with the branches.
    function addRibbon(gold) {
      const stops = gold ?
        [[-1, 0xa26423], [-.7, 0xffc348], [-.24, 0xfff5b1], [.62, 0xffc743], [1, 0xb97025]] :
        [[-1, 0x8b350c], [-.96, 0xffe995], [-.82, 0xe19930], [-.8, 0x741626], [-.65, 0xbe1325],
          [-.14, 0xeb2733], [.18, 0xd31924], [.76, 0x9a0e20], [.8, 0xffca4f], [.95, 0xffe79a], [1, 0x995315]];
      const positions = [], away = [], colors = [], indices = [];
      const samples = 384;
      for (let i = 0; i <= samples; i += 1) {
        const t = i / samples;
        const angle = (t * (gold ? 3.85 : 3.15) - .16) * TAU + (gold ? 2.12 : 0);
        const wave = Math.sin(angle * 2 + .9);
        const y = 1.98 - 3.85 * t + wave * t * .073;
        const radius = canopyRadius(t) + .092 + .025 * wave;
        const ga = angle * .77;
        const gr = .76 + 3.24 * t;
        const gy = .85 - 1.88 * t + .36 * Math.sin(ga * 1.6) + .16 * Math.cos(ga) * gr;
        const half = (gold ? .024 : .084) * (.43 + .66 * Math.sqrt(t));
        stops.forEach(([s, hex], j) => {
          const offset = half * s;
          const point = polar(angle, radius - offset * .38 + .012 * (1 - s * s), y + offset);
          const dest = polar(ga, gr + offset * .82, gy + offset * .76);
          const tint = new THREE.Color(hex).multiplyScalar(.84 + .24 * Math.sin(angle * 3.1 + s * .35) + .08 * wave);
          positions.push(point.x, point.y, point.z);
          away.push(dest.x, dest.y, dest.z);
          colors.push(tint.r, tint.g, tint.b);
          const k = i * stops.length + j;
          const prev = k - stops.length;
          if (i && j) indices.push(prev - 1, prev, k, k, k - 1, prev - 1);
        });
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(indices);
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(away, 3)];
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
      const ribbon = new THREE.Mesh(geometry, material);
      treeDetails.add(ribbon);
      garlands.push(ribbon);
      disposable.push(geometry, material);
    }

    function scatter(object, away, grow) {
      treeDetails.add(object);
      scatteredObjects.push({ object, home: object.position.clone(), scale: object.scale.x, away, grow });
    }

    function addOrnaments() {
      const sphere = new THREE.SphereGeometry(1, 18, 14);
      const cap = new THREE.CylinderGeometry(.24, .31, .31, 8);
      const materials = [0xe11b2c, 0xffbb40, 0xffeed3, 0x9e001c, 0xeb872c].map((color) =>
        new THREE.MeshPhongMaterial({ color, specular: 0xfff1d5, shininess: 70, emissive: color, emissiveIntensity: .17 }));
      for (let i = 0; i < 66; i += 1) {
        const t = .095 + Math.sqrt((i + .5) / 66) * .86;
        const angle = i * 2.4 + random() * .36;
        const size = (.044 + random() * .066) * (.64 + t * .46);
        const item = new THREE.Group();
        const ball = new THREE.Mesh(sphere, materials[i % materials.length]);
        const hook = new THREE.Mesh(cap, materials[1]);
        hook.position.y = 1.06;
        item.add(ball, hook);
        item.scale.setScalar(size);
        item.position.copy(polar(angle, canopyRadius(t) + .09, 2.03 - t * 3.88));
        scatter(item, polar(i * 2.4, 2.1 + random() * 3.2, (random() - .5) * 4.65), 1.25 + random() * 1.2);
      }
      disposable.push(sphere, cap, ...materials);
    }

    function addGroundAndGifts() {
      const pool = glow(world, 1, 0x9de1bc, .26);
      pool.position.set(0, -2.16, 0);
      pool.scale.set(6.2, .56, 1);
      const dust = [];
      for (let i = 0; i < 1200; i += 1) {
        const angle = random() * TAU;
        const r = (.5 + random() * 1.53) * (random() > .9 ? 1.32 : 1);
        dust.push(r * Math.sin(angle), -2.16 + random() * .056, r * Math.cos(angle) * .59);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
      const material = new THREE.PointsMaterial({ color: 0xffe3a1, map: bulbTexture, transparent: true, size: .036,
        blending: THREE.AdditiveBlending, opacity: .68, depthWrite: false });
      world.add(new THREE.Points(geometry, material));
      const cube = new THREE.BoxGeometry();
      const bow = new THREE.TorusGeometry(.16, .035, 5, 16);
      const gold = new THREE.MeshPhongMaterial({ color: 0xffcb55, emissive: 0x704217, specular: 0xffe7ac });
      disposable.push(geometry, material, cube, bow, gold);
      const wraps = [0xc61323, 0x00765c, 0xe79034, 0x831024].map((color) =>
        new THREE.MeshPhongMaterial({ color, shininess: 24, emissive: color, emissiveIntensity: .12 }));
      disposable.push(...wraps);
      for (let i = 0; i < 12; i += 1) {
        const group = new THREE.Group();
        const size = .21 + random() * .21;
        const paper = wraps[i % wraps.length];
        for (const [x, y, z, h, wrap] of [[1, .82, 1, 0, paper], [1.06, .17, 1.06, .38, paper],
          [.15, .89, 1.075, .04, gold], [1.075, .89, .15, .04, gold]]) {
          const part = new THREE.Mesh(cube, wrap);
          part.scale.set(x, y, z);
          part.position.y = h;
          group.add(part);
        }
        for (const dir of [-1, 1]) {
          const loop = new THREE.Mesh(bow, gold);
          loop.scale.y = .56;
          loop.position.set(dir * .15, .6, 0);
          loop.rotation.z = dir * .5;
          group.add(loop);
        }
        group.scale.setScalar(size);
        group.position.copy(polar(TAU * i / 12, 1.16 + random() * .37, -2.12 + size * .4));
        group.rotation.y = i * .73;
        gifts.push(group);
        scatter(group, polar(i * 2.43, 3.25 + random() * 1.85, (random() - .55) * 4.65), 1.52);
      }
    }

    function addTopStar() {
      const star = new THREE.Group();
      const vertices = [], colors = [];
      const rim = (i) => {
        const a = Math.PI / 2 + i * Math.PI / 5;
        const r = i % 2 ? .124 : .287;
        return [Math.cos(a) * r, Math.sin(a) * r, 0];
      };
      for (let i = 0; i < 10; i += 1) {
        vertices.push(0, 0, .15, ...rim(i), ...rim(i + 1));
        const tint = new THREE.Color([0xffec88, 0xf7a830, 0xffe294, 0xe88b17, 0xfffaab][i % 5]);
        colors.push(1, .96, .56, tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      });
      const face = new THREE.Mesh(geometry, material);
      face.renderOrder = 10;
      star.add(face);
      const aura = [
        glow(star, 1.68, 0xffa329, .61),
        glow(star, .78, 0xffde77, .42),
      ];
      aura[0].position.z = -.03;
      aura[1].position.z = .17;
      for (const angle of [0, Math.PI / 2]) {
        const flare = glow(star, 1, 0xffec9a, .72);
        flare.position.z = .18;
        flare.scale.set(1.65, .036, 1);
        flare.material.rotation = angle;
        aura.push(flare);
      }
      aura.forEach((item) => {
        item.material.depthTest = false;
        item.renderOrder = 11;
      });
      star.position.set(0, 2.19, 0);
      // The star is part of the tree, so it must inherit the same yaw and tilt
      // as the branches while the scene rotates.
      treeRig.add(star);
      disposable.push(geometry, material);
      return star;
    }

    function createCanopyParticles() {
      addFoliage();
      addLights();
      addRibbon(false);
      addRibbon(true);
      addOrnaments();
      addGroundAndGifts();
      return { star: addTopStar() };
    }

    function createSnow() {
      // Screen-space layers keep the flakes and distant bokeh across the entire
      // viewport while the tree pulls back. Only the falling snow is optional.
      const layers = [];
      const textures = [radialTexture([[0, 1], [.48, .91], [.77, .5], [1, 0]]), glowTexture];
      for (const [count, size, opacity, speed, soft] of [
        [360, 2, .69, 0, false], [56, 26, .32, 0, true],
        [260, 3, .8, .043, false], [110, 5, .78, .072, false], [32, 29, .65, .097, true],
      ]) {
        const positions = new Float32Array((mobile ? Math.ceil(count * .52) : count) * 3);
        for (let i = 0; i < positions.length; i += 3) {
          positions[i] = random() * 2 - 1;
          positions[i + 1] = random() * 2 - 1;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const material = new THREE.PointsMaterial({
          color: soft && !speed ? 0xffdf9e : 0xf5ffff, size, opacity, transparent: true,
          map: textures[soft ? 1 : 0], depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false,
        });
        const points = new THREE.Points(geometry, material);
        points.position.z = speed >= .07 ? 3 : -6;
        world.add(points);
        disposable.push(geometry, material);
        layers.push({ points, positions, speed });
      }
      return layers;
    }

    function updateSnow(delta) {
      for (const { points, positions, speed } of snow) {
        points.visible = !speed || snowEnabled;
        const half = (camera.position.z - points.position.z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        points.scale.set(half * camera.aspect, half, 1);
        points.position.y = -camera.view.offsetY * half * 2 / height;
        if (!speed || !points.visible || !delta) continue;
        for (let i = 0; i < positions.length; i += 3) {
          positions[i + 1] -= speed * delta * (1 + .43 * Math.sin(i));
          positions[i] += Math.cos(time * .78 + i) * .017 * delta;
          if (positions[i + 1] < -1.02) {
            positions[i + 1] = 1.02;
            positions[i] = random() * 2 - 1;
          }
        }
        points.geometry.attributes.position.needsUpdate = true;
      }
    }

    function makePhotoCard(photo, index) {
      const card = new THREE.Group();
      const width = 0.58;
      const height = 0.72;
      const canvasTexture = document.createElement('canvas');
      canvasTexture.width = 320;
      canvasTexture.height = 400;
      const paint = canvasTexture.getContext('2d');
      paint.fillStyle = '#efe6d3';
      paint.fillRect(0, 0, 320, 400);
      paint.fillStyle = '#172c25';
      paint.fillRect(14, 14, 292, 319);
      const image = photo.image;
      if (image && image.width && image.height) {
        const ratio = Math.max(292 / image.width, 319 / image.height);
        const cropWidth = 292 / ratio;
        const cropHeight = 319 / ratio;
        paint.drawImage(image, (image.width - cropWidth) / 2, (image.height - cropHeight) / 2, cropWidth, cropHeight, 14, 14, 292, 319);
      }
      paint.fillStyle = '#62513c';
      paint.font = '20px Georgia, serif';
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      const caption = Array.from(String(photo.caption || '冬日回忆')).slice(0, 22).join('');
      paint.fillText(caption, 160, 363, 280);
      const texture = new THREE.CanvasTexture(canvasTexture);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false, fog: false });
      const geometry = new THREE.PlaneGeometry(width, height);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.photoId = photo.id;
      card.add(mesh);
      const frameGeometry = new THREE.EdgesGeometry(geometry);
      const frameMaterial = new THREE.LineBasicMaterial({ color: 0xe5d2a4, transparent: true, depthWrite: false, opacity: .9 });
      const frame = new THREE.LineSegments(frameGeometry, frameMaterial);
      frame.position.z = 0.006;
      frame.userData.photoId = photo.id;
      card.add(frame);

      const t = .23 + ((index * 3) % 10) * .073;
      const radius = canopyRadius(t) + .29;
      const angle = (index % 2 ? 1 : -1) * (.42 + (index % 3) * .23) + Math.floor(index / 5) * Math.PI;
      card.position.copy(polar(angle, radius, 2.05 - t * 3.88));
      card.userData.phase = index * 2.4 + .45;
      card.userData.home = card.position.clone();
      card.userData.away = new THREE.Vector3();
      world.add(card);
      photoObjects.push({ id: photo.id, group: card, mesh, frame, texture, geometry, material, frameGeometry, frameMaterial });
      return card;
    }

    function clearPhotos() {
      photoObjects.forEach((photo) => {
        world.remove(photo.group);
        photo.texture.dispose();
        photo.geometry.dispose();
        photo.material.dispose();
        photo.frameGeometry.dispose();
        photo.frameMaterial.dispose();
      });
      photoObjects.length = 0;
      focusedPhoto = null;
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1) return;
      width = bounds.width;
      height = bounds.height;
      const styles = getComputedStyle(sceneElement);
      const top = parseFloat(styles.getPropertyValue('--stage-top')) || 65;
      const bottom = parseFloat(styles.getPropertyValue('--stage-bottom')) || 90;
      const availableHeight = Math.max(height * .46, height - top - bottom);
      camera.aspect = width / height;
      const span = Math.max(5.09 * height / availableHeight, 3.82 / camera.aspect);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(span / 24));
      camera.setViewOffset(width, height, 0, (bottom - top) * .5, width, height);
      renderer.setSize(width, height, false);
      requestRender();
    }

    function screenPosition(point) {
      const v = point.clone().project(camera);
      return { x: (v.x + 1) * width / 2, y: (1 - v.y) * height / 2, depth: v.z };
    }

    function projectAnchors() {
      if (!onPositions || !anchors) return;
      const starPosition = particles.star.getWorldPosition(new THREE.Vector3());
      const positions = { top: screenPosition(starPosition) };
      Object.entries(anchors).forEach(([id, point]) => {
        const vector = new THREE.Vector3(point.x * 1.75, point.y * 1.7, point.z * 1.45);
        vector.x *= 1 + expansion * 2.2;
        vector.applyMatrix4(treeRig.matrixWorld);
        positions[id] = screenPosition(vector);
      });
      onPositions(positions);
    }

    function updatePhotos(delta, span) {
      const total = photoObjects.length;
      const across = span * camera.aspect;
      const narrow = across < 6;
      const columns = Math.min(total, narrow ? 2 : 4);
      const rows = Math.ceil(total / columns);
      photoObjects.forEach((photo, index) => {
        const card = photo.group;
        const { home, phase } = card.userData;
        const row = Math.floor(index / columns);
        const count = Math.min(columns, total - row * columns);
        const col = index % columns;
        const sway = Math.sin(time * .86 + phase + rotation);
        const depth = 1.72 + Math.cos(phase + rotation) * .56;
        const factor = (camera.position.z - depth) / camera.position.z;
        const x = count === 1 ? (row % 2 ? .18 : -.18) : (col / (count - 1) - .5) * (narrow ? .56 : .73);
        const rowOffset = rows === 1 ? 0 : (.5 - row / (rows - 1)) * (narrow ? .465 : .51);
        const y = rowOffset + Math.sin(col * 2.6) * (rows > 1 ? .015 : .051) + (narrow ? .015 : 0);
        // Rotate the attachment point, never the print. Distribute the opened
        // prints in screen space to avoid occluding each other on portrait phones.
        const dest = card.userData.away;
        dest.set((x + .027 * sway) * across * factor, (y * span + sway * .13) * factor, depth);
        card.position.copy(home).applyMatrix4(treeRig.matrixWorld);
        const front = THREE.MathUtils.smoothstep(card.position.z, -.24, .34);
        const delay = .11 + (index % 5) * .038;
        const blend = THREE.MathUtils.smoothstep(expansion, delay, delay + .73);
        const lift = 4 * blend * (1 - blend);
        card.position.lerp(dest, blend);
        card.position.y += sway * .023 + lift * (.34 + .19 * Math.cos(phase));
        card.position.z += lift * .64;
        card.rotation.z = Math.sin(phase) * (.14 + lift * .26) + sway * .045;
        const selected = photo.id === focusedPhoto;
        // Keep the prints and their edges in front of the opened garlands.
        photo.mesh.renderOrder = selected ? 5 : 3;
        photo.frame.renderOrder = photo.mesh.renderOrder + 1;
        photo.material.depthTest = photo.frameMaterial.depthTest = false;
        photo.material.opacity = front + (1 - front) * THREE.MathUtils.smoothstep(blend, 0, .42);
        const size = Math.min(1.54, across * (narrow ? .29 : .25), span * (narrow ? .49 : .58) / rows);
        const desired = THREE.MathUtils.lerp(.81 * front, size, blend) * (selected ? 1.13 : 1);
        card.visible = desired > .06;
        card.scale.setScalar(paused ? desired : THREE.MathUtils.lerp(card.scale.x, desired, 1 - Math.exp(-delta * 12)));
        photo.frameMaterial.color.set(selected ? 0xffbf48 : 0xffe7b5);
        photo.frameMaterial.opacity = photo.material.opacity * (selected ? 1 : .6);
        photo.screen = screenPosition(card.position);
        photo.screen.size = card.scale.x * height * .72 / span * camera.position.z / (camera.position.z - card.position.z);
      });
    }

    function render(now) {
      frameId = 0;
      if (destroyed || document.hidden) return;
      if (previousTime && now - previousTime < 15 && !paused) { requestRender(); return; }
      const elapsed = previousTime ? Math.min(.1, Math.max(0, (now - previousTime) / 1000)) : 0;
      const delta = paused ? 0 : elapsed;
      previousTime = now;
      if (!paused) {
        time += delta;
        expansion = window.ChristmasCore.advanceExpansion(expansion, targetExpansion, delta);
        if (!dragging && !occupied) targetRotation += delta * rotationSpeed * (1 + expansion * 1.15);
        rotation += (targetRotation - rotation) * (1 - Math.exp(-delta * 8));
        flash = Math.max(0, flash - delta);
      } else {
        rotation = targetRotation;
      }

      const blend = expansion * expansion * (3 - 2 * expansion);
      camera.position.z = 12 + blend * 1.6;
      camera.updateMatrixWorld();
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const span = 2 * half * camera.position.z;
      const spanX = span * camera.aspect;
      const orbitScale = Math.min(1.02, spanX / 12.1);
      treeRig.rotation.y = rotation;
      const tilt = gestureInput && !occupied ? (gestureInput.y - .5) * .29 : 0;
      treeRig.rotation.x += (tilt - treeRig.rotation.x) * (paused ? 1 : 1 - Math.exp(-delta * 7));
      particles.star.position.y = 2.19 - blend * .43;
      particles.star.rotation.y = Math.sin(time * .68) * .22;
      particles.star.scale.setScalar(1 + Math.sin(time * 1.76) * .042 + flash * .14);
      treeRig.updateMatrixWorld(true);
      treeShape.scale.set(1 + (orbitScale - 1) * blend, 1, 1 + (orbitScale - 1) * blend);
      garlands.forEach((ribbon, index) => {
        const unwind = THREE.MathUtils.smoothstep(expansion, index ? .04 : .13, index ? .89 : .98);
        ribbon.scale.copy(treeShape.scale);
        ribbon.rotation.y = -2.4 * unwind * (1 - unwind);
        ribbon.morphTargetInfluences[0] = unwind;
      });
      scatteredObjects.forEach(({ object, home, away, scale, grow }, index) => {
        const delay = (index % 7) * .028;
        const travel = THREE.MathUtils.smoothstep(expansion, delay, delay + .82);
        const arc = 4 * travel * (1 - travel);
        // Leave headroom for the nearest orbit, including the gift bows.
        const radiusScale = Math.min(1.1, spanX / 12.35);
        object.position.copy(away);
        object.position.x *= radiusScale;
        object.position.z *= radiusScale;
        const near = Math.max(0, object.position.z * Math.cos(rotation) - object.position.x * Math.sin(rotation));
        const margin = 1 - near / camera.position.z;
        object.position.y = (away.y + Math.sin(time + away.x) * .09) * margin * .93;
        object.position.lerp(home, 1 - travel);
        const turn = arc * (.48 + .062 * (index % 7));
        const { x, z } = object.position;
        object.position.x = x * Math.cos(turn) - z * Math.sin(turn);
        object.position.z = x * Math.sin(turn) + z * Math.cos(turn);
        object.position.y += arc * (.25 + .22 * Math.sin(index));
        object.scale.setScalar(scale * (1 + (grow * Math.sqrt(margin) * Math.min(1, spanX / 7) - 1) * travel));
      });

      const input = gestureInput || lastGestureInput;
      if (!gestureInput) gestureRelease = Math.max(0, gestureRelease - delta * 5);
      for (const uniforms of fields) {
        uniforms.spread.value = expansion;
        uniforms.clock.value = time;
        uniforms.intensity.value = 1 + flash * .84;
        uniforms.pixels.value = height * renderer.getPixelRatio() / (2 * half);
        uniforms.aspect.value = camera.aspect;
        if (input) {
          const force = input.gesture === 'open-palm' ? 1 : input.gesture === 'pinch' ? -.6 : 0;
          uniforms.hand.value.set(input.x * 2 - 1, 1 - input.y * 2, force * gestureRelease * input.confidence);
        }
      }
      updateSnow(delta);
      updatePhotos(delta, span);
      const percent = Math.round(expansion * 100);
      if (options.onExpansion && percent !== lastExpansionPercent) {
        lastExpansionPercent = percent;
        options.onExpansion(expansion);
      }
      // Short-lived responses still need to expire while the main scene is paused.
      // Keeping their own clock avoids leaving a click ripple frozen forever.
      updateEffects(paused ? elapsed : delta);
      renderer.render(world, camera);
      projectAnchors();
      if (!paused || rippleEffects.length || meteorEffects.length || gestureSnowEffects.length) requestRender();
    }

    function requestRender() {
      if (!frameId && !destroyed && !document.hidden) frameId = requestAnimationFrame(render);
    }

    function light(big) {
      flash = big ? 1.5 : 0.8;
      ripple(width / 2, height * 0.55);
      requestRender();
    }

    function setExpansion(value, immediate = true) {
      targetExpansion = Math.max(0, Math.min(1, Number(value) || 0));
      if (immediate || paused) expansion = targetExpansion;
      requestRender();
    }

    function setPaused(value) {
      paused = Boolean(value);
      previousTime = 0;
      if (paused) {
        flash = 0;
        rippleEffects.slice().forEach((effect) => removeEffect(rippleEffects, effect));
        meteorEffects.slice().forEach((effect) => removeEffect(meteorEffects, effect));
      }
      requestRender();
    }

    function removeEffect(collection, effect) {
      world.remove(effect.object);
      effect.object.traverse((item) => {
        if (item.material) item.material.dispose();
        if (item.geometry && item.geometry !== rippleGeometry) item.geometry.dispose();
      });
      collection.splice(collection.indexOf(effect), 1);
    }

    function ripple(x, y) {
      const nx = Number.isFinite(x) ? x / width : 0.5;
      const ny = Number.isFinite(y) ? y / height : 0.5;
      const rayPoint = new THREE.Vector3(nx * 2 - 1, 1 - ny * 2, 0.5).unproject(camera);
      const direction = rayPoint.sub(camera.position).normalize();
      const position = camera.position.clone().addScaledVector(direction, -camera.position.z / direction.z);
      const material = new THREE.MeshBasicMaterial({ color: 0xffd58d, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(rippleGeometry, material);
      ring.position.copy(position);
      world.add(ring);
      rippleEffects.push({ object: ring, age: paused ? 0.42 : 0 });
      if (rippleEffects.length > 5) removeEffect(rippleEffects, rippleEffects[0]);
      requestRender();
    }

    function shootStar() {
      const group = new THREE.Group();
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(-1.1, 0.42, 0),
      ]);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffdd95, transparent: true, opacity: 0.8, depthWrite: false }));
      const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: 0xffe5b5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      head.scale.setScalar(0.3);
      group.add(line, head);
      world.add(group);
      meteorEffects.push({ object: group, age: paused ? 0.62 : 0 });
      if (meteorEffects.length > 3) removeEffect(meteorEffects, meteorEffects[0]);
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
          const material = new THREE.SpriteMaterial({
            map: glowTexture, color: 0xf4ffff, transparent: true, opacity: 0,
            depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
          });
          const sprite = new THREE.Sprite(material);
          world.add(sprite);
          gestureSnowEffects.push({
            object: sprite,
            x: Math.max(0, Math.min(1, point.x + (random() - .5) * .018)),
            y: Math.max(0, Math.min(1, point.y + (random() - .5) * .018)),
            age: paused ? .12 : 0,
            life: 1.45 + random() * .9,
            speed: .12 + random() * .16,
            size: .055 + random() * .045,
            drift: 1.5 + random() * 2,
            sway: .018 + random() * .03,
            phase: random() * TAU,
          });
        }
      }
      while (gestureSnowEffects.length > 180) removeEffect(gestureSnowEffects, gestureSnowEffects[0]);
      requestRender();
    }

    function updateGestureSnow(delta) {
      const distance = camera.position.z - 2.2;
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * distance;
      gestureSnowEffects.slice().forEach((effect) => {
        effect.age += delta;
        const progress = effect.age / effect.life;
        const x = effect.x + Math.sin(effect.age * effect.drift + effect.phase) * effect.sway;
        const y = effect.y + effect.age * effect.speed;
        effect.object.position.set((x * 2 - 1) * half * camera.aspect, (0.5 - y) * 2 * half, 2.2);
        effect.object.scale.setScalar(effect.size * (1 + Math.sin(effect.age * 5 + effect.phase) * .12));
        effect.object.material.opacity = Math.min(1, progress * 5, (1 - progress) * 2.2) * .88;
        if (effect.age > effect.life || y > 1.15) removeEffect(gestureSnowEffects, effect);
      });
    }

    function updateEffects(delta) {
      rippleEffects.slice().forEach((effect) => {
        effect.age += delta;
        effect.object.scale.setScalar(0.15 + effect.age * 1.4);
        effect.object.material.opacity = Math.max(0, 0.8 * (1 - effect.age / 1.3));
        if (effect.age > 1.3) removeEffect(rippleEffects, effect);
      });
      meteorEffects.slice().forEach((effect) => {
        effect.age += delta;
        effect.object.position.set(-2.4 + effect.age * 4.6, 2.7 - effect.age * 1.8, 1);
        effect.object.children.forEach((item) => { item.material.opacity = Math.max(0, 1 - effect.age / 1.6); });
        if (effect.age > 1.6) removeEffect(meteorEffects, effect);
      });
      updateGestureSnow(delta);
    }

    function nearestPhoto(x, y, gesture) {
      let best = null;
      let distance = Infinity;
      for (const photo of photoObjects) {
        if (!photo.group.visible || !photo.screen || photo.screen.size < 12) continue;
        const dx = x * width - photo.screen.x;
        const dy = y * height - photo.screen.y;
        const angle = photo.group.rotation.z;
        const localX = Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle));
        const localY = Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle));
        const margin = gesture ? Math.min(width, height) * .145 : 0;
        if (localX > photo.screen.size * .405 + margin || localY > photo.screen.size * .5 + margin) continue;
        const score = gesture ? Math.hypot(dx, dy) : photo.screen.depth;
        if (score < distance) { best = photo.id; distance = score; }
      }
      return best;
    }

    function focusPoint(x, y) {
      focusedPhoto = nearestPhoto(x, y, true);
      requestRender();
      return focusedPhoto;
    }

    function giftAt(x, y) {
      if (!options.onGiftSelect) return false;
      giftRay.setFromCamera({ x: 2 * x - 1, y: 1 - 2 * y }, camera);
      return giftRay.intersectObjects(gifts, true).some((hit) => expansion > .5 || hit.point.z > 0);
    }

    function handlePointerDown(event) {
      if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
      dragging = { id: event.pointerId, x: event.clientX, y: event.clientY, rotation: targetRotation, moved: false };
      canvas.setPointerCapture(event.pointerId);
    }

    function handlePointerMove(event) {
      if (!dragging && event.pointerType === 'mouse') {
        const bounds = canvas.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / width;
        const y = (event.clientY - bounds.top) / height;
        canvas.style.cursor = nearestPhoto(x, y, false) || giftAt(x, y) ? 'pointer' : '';
      }
      if (!dragging || event.pointerId !== dragging.id) return;
      const dx = event.clientX - dragging.x;
      if (Math.hypot(dx, event.clientY - dragging.y) > 5) dragging.moved = true;
      if (dragging.moved) {
        targetRotation = dragging.rotation + dx * 0.006;
        rotation = targetRotation;
        requestRender();
      }
    }

    function handlePointerUp(event) {
      if (!dragging || event.pointerId !== dragging.id) return;
      const wasTap = event.type === 'pointerup' && !dragging.moved;
      dragging = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (!wasTap) return;
      const bounds = canvas.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / width;
      const y = (event.clientY - bounds.top) / height;
      const photoId = nearestPhoto(x, y, false);
      if (photoId && onPhotoSelect) {
        focusedPhoto = photoId;
        onPhotoSelect(photoId);
      } else if (giftAt(x, y)) {
        options.onGiftSelect();
      } else if (onTap) {
        onTap(event.clientX - bounds.left, event.clientY - bounds.top);
      }
      requestRender();
    }

    function listen(element, type, handler, settings) {
      element.addEventListener(type, handler, settings);
      listeners.push(() => element.removeEventListener(type, handler, settings));
    }

    listen(canvas, 'pointerdown', handlePointerDown);
    listen(canvas, 'pointermove', handlePointerMove);
    listen(canvas, 'pointerup', handlePointerUp);
    listen(canvas, 'pointercancel', handlePointerUp);
    listen(canvas, 'lostpointercapture', () => { dragging = null; });
    listen(canvas, 'keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        targetRotation += event.key === 'ArrowLeft' ? -0.28 : 0.28;
        requestRender();
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        setExpansion(targetExpansion + (event.key === 'ArrowDown' ? 0.2 : -0.2), false);
        if (options.onKeyboardExpansion) options.onKeyboardExpansion(targetExpansion);
      }
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        if (frameId) cancelAnimationFrame(frameId);
        frameId = 0;
        dragging = null;
      } else { previousTime = 0; requestRender(); }
    });
    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(sceneElement);
    } else listen(window, 'resize', resize);

    resize();
    requestRender();

    return {
      light: () => light(false),
      celebrate: () => light(true),
      shootStar,
      ripple,
      setPaused,
      setSnow(value) { snowEnabled = Boolean(value); requestRender(); },
      snowAlongGesture,
      setOccupied(value) { occupied = Boolean(value); },
      focusAnchor(id) {
        if (!anchors || !anchors[id]) return;
        const point = anchors[id];
        const desired = Math.atan2(point.x, point.z || 0.1);
        targetRotation = rotation - Math.atan2(Math.sin(rotation + desired), Math.cos(rotation + desired));
        requestRender();
      },
      setWishColor() { requestRender(); },
      setExpansion,
      setGestureInput(input) {
        const previous = gestureInput;
        if (!previous && !input) return;
        gestureInput = input && input.active ? input : null;
        if (gestureInput) {
          if (!occupied && !dragging && previous && previous.gesture === input.gesture && input.gesture === 'open-palm') {
            targetRotation += THREE.MathUtils.clamp(input.x - previous.x, -.13, .13) * 2.3;
          }
          lastGestureInput = input;
          gestureRelease = 1;
        } else if (paused) gestureRelease = 0;
        requestRender();
      },
      setMode(nextMode) {
        mode = nextMode || 'tree';
        if (mode === 'galaxy') targetExpansion = 1;
        else if (mode === 'tree') targetExpansion = 0;
        if (paused && (mode === 'tree' || mode === 'galaxy')) expansion = targetExpansion;
        if (mode === 'spin') rotationSpeed = 1.22;
        else rotationSpeed = 0.085;
        requestRender();
      },
      rotateBy(amount) { targetRotation += Number(amount) || 0; requestRender(); },
      setPhotos(photos) {
        clearPhotos();
        (photos || []).slice(0, 10).forEach(makePhotoCard);
        requestRender();
      },
      focusPhoto(id) {
        if (id === focusedPhoto) return;
        focusedPhoto = id || null;
        requestRender();
      },
      photoPosition(id) { return photoObjects.find((photo) => photo.id === id)?.screen; },
      focusPoint,
      resize,
      destroy() {
        destroyed = true;
        if (frameId) cancelAnimationFrame(frameId);
        if (resizeObserver) resizeObserver.disconnect();
        listeners.forEach((remove) => remove());
        gestureInput = null;
        lastGestureInput = null;
        clearPhotos();
        rippleEffects.slice().forEach((effect) => removeEffect(rippleEffects, effect));
        meteorEffects.slice().forEach((effect) => removeEffect(meteorEffects, effect));
        gestureSnowEffects.slice().forEach((effect) => removeEffect(gestureSnowEffects, effect));
        disposable.forEach((resource) => resource.dispose && resource.dispose());
        renderer.dispose();
      },
    };
  }

  window.ChristmasScene = { create };
})();
