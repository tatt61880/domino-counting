(function () {
  'use strict';

  let stopAnimation = null;
  window.app.toggleHeaderAnimation = (header, button) => {
    if (stopAnimation) {
      stopAnimation();
      return;
    }
    const box = header.getBoundingClientRect();
    const height = window.innerHeight - box.bottom;
    if (height < 80) return;

    const icon = button.querySelector('img');
    const stage = document.createElement('div');
    stage.id = 'header-animation';
    stage.setAttribute('aria-hidden', 'true');
    stage.style.left = `${box.left}px`;
    stage.style.top = `${box.bottom}px`;
    stage.style.width = `${box.width}px`;
    stage.style.height = `${height}px`;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || !ctx.roundRect) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const render = createRenderer(ctx, box, icon.getBoundingClientRect(), height, reduced);
    stage.append(canvas);
    header.append(stage);
    const label = button.getAttribute('aria-label');
    button.setAttribute('aria-label', '再生を止める');
    icon.style.visibility = 'hidden';
    const controller = new AbortController();
    const { signal } = controller;
    stopAnimation = stop;
    stage.addEventListener('click', stop, { signal });
    for (const type of ['scroll', 'resize', 'pagehide']) window.addEventListener(type, stop, { signal });
    document.addEventListener('visibilitychange', stop, { signal });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' || event.key === 'Tab') stop();
      },
      { signal },
    );
    const start = performance.now();
    let frame;
    let lastPattern = -1;
    tick(start);

    function tick(now) {
      const elapsed = now - start;
      if (elapsed >= (reduced ? 3800 : 7040)) {
        stop();
        return;
      }
      // 動きを減らす設定では静止画が切り替わるときだけ描き直す。
      const pattern = Math.floor(elapsed / 950);
      if (!reduced || pattern !== lastPattern) render(elapsed, pattern);
      lastPattern = pattern;
      frame = requestAnimationFrame(tick);
    }

    function stop() {
      cancelAnimationFrame(frame);
      controller.abort();
      stage.remove();
      icon.style.removeProperty('visibility');
      button.setAttribute('aria-label', label);
      stopAnimation = null;
    }
  };

  const { PI: pi, sin, cos } = Math;
  const quarterTurn = pi / 2;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const step = (t, a, b) => ease(clamp((t - a) / (b - a)));
  const add = (a, b, s = 1) => a.map((x, i) => x + s * b[i]);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

  // マスの一辺を1とした牌の長さ、幅、厚みと、立てたときの間隔。
  const tileLength = 1.922;
  const tileWidth = 0.925;
  const thickness = 0.298;
  const spacing = 1.36;

  // 右下を除く3×3。原点は中央のマス、右が正のX、上が正のY。
  const initial = [
    [-1, -0.5, quarterTurn],
    [-0.5, 1, 0],
    [0, -0.5, quarterTurn],
    [1, 0.5, quarterTurn],
  ];

  // 2×2の中心と回す2枚の番号。左下、左上、右上の順で全4通りをたどる。
  const rotations = [
    [-0.5, -0.5, 0, 2],
    [-0.5, 0.5, 1, 2],
    [0.5, 0.5, 2, 3],
  ];

  function getTiling(phase) {
    const tiles = initial.map(([x, y, yaw]) => ({ x, y, yaw, lift: 0 }));
    rotations.forEach(([cx, cy, i, j], k) => {
      const u = clamp(phase - k);
      const a = quarterTurn * u;
      if (!u) return;
      for (const id of [i, j]) {
        const v = tiles[id];
        const x = v.x - cx;
        const y = v.y - cy;
        v.x = cx + x * cos(a) - y * sin(a);
        v.y = cy + x * sin(a) + y * cos(a);
        v.yaw += a;
        v.lift = sin(pi * u);
      }
    });
    return tiles;
  }

  const patterns = [0, 1, 2, 3].map(getTiling);

  // 目の数ごとの配置と、各牌の両端に描く目の数。
  const pips = [
    [],
    [[0, 0]],
    [
      [-1, -1],
      [1, 1],
    ],
    [
      [-1, -1],
      [0, 0],
      [1, 1],
    ],
    [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ],
    [
      [-1, -1],
      [-1, 1],
      [0, 0],
      [1, -1],
      [1, 1],
    ],
    [
      [-1, -1],
      [0, -1],
      [1, -1],
      [-1, 1],
      [0, 1],
      [1, 1],
    ],
  ];
  const faces = [
    [1, 3],
    [4, 2],
    [5, 1],
    [2, 6],
  ];

  // 水平角と仰角から、画面への正射影と手前方向を求める。
  function createCamera(az, el, scale, ox, oy) {
    const right = [cos(az), sin(az), 0];
    const down = [sin(az) * sin(el), -cos(az) * sin(el), -cos(el)];
    const eye = [sin(az) * cos(el), -cos(az) * cos(el), sin(el)];
    const vector = (p) => [dot(p, right) * scale, dot(p, down) * scale];
    const project = (p) => add([ox, oy], vector(p));
    return { eye, project, vector, scale };
  }

  // yawは平面上の向き、thetaは直立から倒した角度。
  function makeTile(i, center, yaw, theta, lift = 0) {
    const u = [sin(theta) * cos(yaw), sin(theta) * sin(yaw), cos(theta)];
    const v = [-sin(yaw), cos(yaw), 0];
    const n = [-cos(theta) * cos(yaw), -cos(theta) * sin(yaw), sin(theta)];
    return { i, center, axes: [u, v, n], lift };
  }

  // 最初に接触した時刻から次の牌が倒れ始める。最後の1枚だけ着地時にわずかに跳ねる。
  function fallAngles(t) {
    const startAt = [0, 334, 493, 642];
    const contact = Math.asin((spacing - thickness) / tileLength);
    const angles = [0, 0, 0, 0];
    if (t <= 0) return angles;
    let k = 0;
    while (k < 3 && t >= startAt[k + 1]) k++;
    if (k < 3) {
      const q = (t - startAt[k]) / (startAt[k + 1] - startAt[k]);
      angles[k] = contact * (k === 0 ? 0.17 * q + 0.83 * q * q : 0.88 * q + 0.12 * q * q);
    } else {
      const q = (t - startAt[3]) / 307;
      angles[3] =
        q < 1 ? quarterTurn * (0.7 * q + 0.3 * q * q) : quarterTurn - 0.046 * Math.abs(sin(14 * (q - 1))) * Math.exp(-7 * (q - 1));
    }
    // 隣の牌に触れる角は、2枚が平行になると先に倒れた牌の先端から次の牌の根元へ移る。
    for (let i = k - 1; i >= 0; i--) {
      const next = angles[i + 1];
      const gap = spacing * cos(next) - thickness;
      angles[i] = gap >= 0 ? next + Math.asin(gap / tileLength) : Math.atan2(spacing - thickness * cos(next), thickness * sin(next));
    }
    return angles;
  }

  function createRenderer(ctx, box, iconBox, height, reducedMotion) {
    const w = box.width;
    const headerHeight = box.height;
    const h = height + headerHeight;
    const homeX = iconBox.left - box.left + iconBox.width / 2;
    const homeY = iconBox.top - box.top + iconBox.height / 2;
    // 縦長の画面でも、4通りの縮小図がドミノから離れすぎないようにする。
    const sceneHeight = Math.min(height, w + 24);
    const sceneTop = headerHeight + (height - sceneHeight) / 2;
    const ratio = Math.min(3, Math.max(devicePixelRatio, 2));
    ctx.canvas.width = Math.round(w * ratio);
    ctx.canvas.height = Math.round(h * ratio);
    ctx.canvas.style.height = `${h}px`;

    function rect(x, y, a, b, r, fill, stroke, width = 0) {
      ctx.beginPath();
      ctx.roundRect(x, y, a, b, r);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }

    function disc(x, y, r, fill) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * pi);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function flat(x, y, s, alpha) {
      if (alpha <= 0) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      ctx.globalAlpha = alpha;
      for (let i = 0; i < 8; i++) rect((i % 3) - 1.5, Math.floor(i / 3) - 1.5, 1, 1, 0, i % 2 ? '#ffaa88' : '#ffbb88', '#fd7e00', 0.062);
      ctx.restore();
    }

    function drawFace(index, len, width, detail, pipAmount) {
      const l = len / 2;
      const d = width / 2;
      const gradient = ctx.createLinearGradient(-l, -d, l, d);
      gradient.addColorStop(0, detail ? '#ffd1a3' : '#fba15a');
      gradient.addColorStop(0.53, detail ? '#ffb57b' : '#ef8538');
      gradient.addColorStop(1, detail ? '#ff9b6b' : '#cf5726');
      rect(-l, -d, len, width, detail ? 0.072 : 0.036, gradient, '#b4531e', 0.021);
      if (!detail) return;
      rect(-l + 0.026, -d + 0.026, len - 0.052, width - 0.052, 0.055, null, '#ffdfba', 0.021);
      if (pipAmount === 0) return;
      ctx.save();
      ctx.globalAlpha *= pipAmount;
      rect(-0.012, -d + 0.07, 0.024, width - 0.14, 0.01, '#bd592d');
      for (const [side, value] of faces[index].entries()) {
        for (const [x, y] of pips[value]) {
          const u = (side - 0.5) * len * 0.5 + x * 0.218;
          const v = y * 0.215;
          disc(u, v + 0.014, 0.073, '#ffe0b8');
          disc(u, v, 0.069, '#9d391b');
          disc(u, v, 0.054, '#78321c');
        }
      }
      ctx.restore();
    }

    function drawShadow(tile, camera) {
      const { axes, center } = tile;
      const points = [];
      for (let k = 0; k < 8; k++) {
        const [x, y, z] = axes.reduce((p, u, i) => add(p, u, (((k >> i) & 1) - 0.5) * [tileLength, tileWidth, thickness][i]), center);
        points.push(camera.project([x + 0.24 * z, y - 0.3 * z, 0]));
      }
      points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      // 8頂点の地面への投影を囲む多角形を影にする。
      function hull(ps) {
        const part = [];
        for (const p of ps) {
          while (part.length > 1) {
            const a = part[part.length - 2];
            const b = part[part.length - 1];
            if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
            part.pop();
          }
          part.push(p);
        }
        part.pop();
        return part;
      }
      const poly = hull(points).concat(hull(points.slice().reverse()));
      ctx.save();
      ctx.beginPath();
      poly.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.closePath();
      ctx.fillStyle = 'rgba(76,47,32,.11)';
      ctx.shadowColor = 'rgba(52,35,20,.21)';
      ctx.shadowBlur = ratio * camera.scale * (0.045 + 0.08 * tile.lift);
      ctx.fill();
      ctx.restore();
    }

    function drawTile(tile, camera, dots) {
      const { i, center, axes, lift } = tile;
      const dims = [tileLength, tileWidth, thickness];
      for (const [k, a, b] of [
        [0, 2, 1],
        [1, 0, 2],
        [2, 0, 1],
      ]) {
        const facing = dot(axes[k], camera.eye);
        if (Math.abs(facing) < 0.001) continue;
        const offset = add(center, axes[k], (Math.sign(facing) * dims[k]) / 2);
        const [x, y] = camera.project(offset);
        const u = camera.vector(axes[a]);
        const v = camera.vector(axes[b]);
        ctx.save();
        ctx.transform(...u, ...v, x, y);
        ctx.scale(1 + lift * 0.045, 1 + lift * 0.045);
        drawFace(i, dims[a], dims[b], k === 2, dots);
        ctx.restore();
      }
    }

    function miniatures(phase, alpha) {
      const cell = Math.min(w / 24, sceneHeight / 21);
      const gap = cell * 4.4;
      if (alpha <= 0) return;
      for (let k = 0; k < 4; k++) {
        const amount = clamp(phase + 1 - k);
        if (amount === 0) continue;
        const x = w / 2 + (k - 1.5) * gap;
        const y = sceneTop + sceneHeight - 2.28 * cell;
        ctx.save();
        ctx.translate(x, y + 4 * (1 - amount));
        ctx.scale(cell, cell);
        ctx.globalAlpha = alpha * amount;
        for (const tile of patterns[k]) {
          ctx.save();
          ctx.translate(tile.x, -tile.y);
          ctx.rotate(-tile.yaw);
          rect(-0.935, -0.435, 1.87, 0.87, 0.08, '#ffbb88', '#fd7e00', 0.084);
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // アイコンの拡大 → 整列・ドミノ倒し → 3回の回転 → アイコンへ戻る。
    return function render(t, pattern) {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const grow = reducedMotion ? 1 : step(t, 30, 488);
      const shrink = reducedMotion ? 0 : step(t, 6540, 7010);
      const expansion = grow * (1 - shrink);
      const enter = reducedMotion ? 0 : step(t, 500, 1220);
      const exit = reducedMotion ? 0 : step(t, 2450, 3210);
      const row = enter * (1 - exit);
      const phase = reducedMotion ? pattern : step(t, 3760, 4210) + step(t, 4640, 5090) + step(t, 5520, 5970);
      const show = reducedMotion ? 1 : step(t, 260, 550) * (1 - step(t, 6380, 6680));
      const overview = reducedMotion ? 1 : step(t, 2490, 3140);
      const scale = Math.min(w / 5.3, sceneHeight / 5.43);
      const centerX = mix(homeX, w / 2, expansion);
      const centerY = mix(homeY, sceneTop + sceneHeight * (0.49 - 0.079 * overview), expansion);
      const cellSize = mix((iconBox.width * 14) / 48, scale, expansion);
      ctx.save();
      ctx.globalAlpha = reducedMotion ? 1 : step(t, 0, 310) * (1 - step(t, 6780, 7040));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, headerHeight, w, h - headerHeight);
      ctx.restore();
      // 倒れる動きに合わせて視点を移動し、最後に真上から見下ろす。
      const fallTime = t - 1440;
      const angles = fallAngles(fallTime);
      const travel = step(fallTime, 40, 970);
      const az = -0.56 * row;
      const el = mix(quarterTurn, 0.48 + 0.29 * travel, row);
      const rowScale = Math.min((w - 30) / 5.94, sceneHeight / 4.65);
      const camera = createCamera(az, el, mix(cellSize, rowScale, row), centerX, centerY + rowScale * row * (0.72 - 0.54 * travel));
      const folded = getTiling(phase);
      const tiles = folded.map(({ x, y, yaw, lift }, i) => {
        const theta = angles[i];
        const s = sin(theta);
        const c = cos(theta);
        const pivot = (i - 1.5) * spacing + 0.15 - 0.97 * travel;
        const group = [pivot + (tileLength * s - thickness * c) / 2, 0, (tileLength * c + thickness * s) / 2];
        // 2枚を回すときは、隣の牌に差しかかる前に厚みの分だけ持ち上げる。
        const base = [x, y, thickness / 2 + Math.min(0.52, 2.6 * lift)];
        const alignment = reducedMotion ? 0 : step(t, 490 + 42 * i, 1094 + 42 * i) * (1 - step(t, 2440 + 45 * i, 3085 + 45 * i));
        const center = base.map((v, k) => mix(v, group[k], alignment));
        const angle = mix(quarterTurn, theta, alignment);
        // 整列と敷き詰めの間は手前と奥に分かれ、左の牌ほど高い軌道を通る。
        const arc = sin(pi * alignment);
        center[1] += arc * (y < 0 ? -0.5 : 0.5);
        center[2] += arc * 0.4 * (4 - i);
        return makeTile(i, center, yaw * (1 - alignment ** 2), angle, lift);
      });
      if (show > 0) {
        ctx.save();
        ctx.globalAlpha = show;
        // 重なるときは左の牌が手前。敷き詰めを回転するときは持ち上げた2枚を最後に描く。
        tiles.sort((a, b) => a.lift - b.lift || b.i - a.i);
        for (const item of tiles) drawShadow(item, camera);
        for (const item of tiles) drawTile(item, camera, reducedMotion ? 0 : step(t, 490, 950) * (1 - step(t, 2740, 3220)));
        ctx.restore();
      }
      flat(centerX, centerY, cellSize, 1 - show);
      miniatures(phase, overview * show);
    };
  }
})();
