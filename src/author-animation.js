(function () {
  'use strict';

  // 1マスを1とする。最初と最後だけ、作者画像をボタンと同じ大きさ・位置に合わせる。
  const width = 6.4;
  const height = 5.2;
  const imageSize = 3.8;
  const imageTop = -2.48;
  const duration = 6.1;
  const mix = (a, b, u) => a + (b - a) * u;

  function step(t, a, b) {
    const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  }

  function arc(t, a, b) {
    const u = (t - a) / (b - a);
    return Math.max(0, 4 * u * (1 - u));
  }

  function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  }

  // ヘッダーのドミノと同じ4枚。
  const faces = [
    [1, 3],
    [4, 2],
    [5, 1],
    [2, 6],
  ];

  function tile(ctx, index, x, y, amount, angle = 0) {
    if (amount <= 0) return;
    ctx.save();
    ctx.globalAlpha *= amount;
    ctx.translate(x, y + (index < 2 ? -1.45 : 1.45) * (1 - amount));
    ctx.rotate(angle);
    const scale = 0.65 + 0.35 * amount;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#a64320';
    ctx.translate(0, 0.045);
    ctx.beginPath();
    ctx.roundRect(-0.945, -0.445, 1.89, 0.89, 0.09);
    ctx.fill();
    ctx.translate(0, -0.045);
    const face = ctx.createLinearGradient(-0.8, -0.45, 0.8, 0.45);
    face.addColorStop(0, '#ffdaaa');
    face.addColorStop(0.55, '#ffb57b');
    face.addColorStop(1, '#ff9553');
    ctx.fillStyle = face;
    ctx.strokeStyle = '#b4531e';
    ctx.lineWidth = 0.022;
    ctx.beginPath();
    ctx.roundRect(-0.945, -0.445, 1.89, 0.89, 0.09);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#bd592d';
    ctx.fillRect(-0.012, -0.36, 0.024, 0.72);
    ctx.strokeStyle = '#ffdfba';
    ctx.beginPath();
    ctx.roundRect(-0.913, -0.413, 1.826, 0.826, 0.06);
    ctx.stroke();
    for (const [side, n] of faces[index].entries()) {
      const cx = side - 0.5;
      const pip = (dx, dy) => {
        disc(ctx, cx + dx, dy + 0.018, 0.079, '#ffe6c1');
        disc(ctx, cx + dx, dy, 0.074, '#78321c');
      };
      if (n % 2) pip(0, 0);
      for (const d of [-0.21, 0.21]) {
        if (n >= 2) pip(d, d);
        if (n >= 4) pip(d, -d);
        if (n === 6) pip(0, d);
      }
    }
    ctx.restore();
  }

  function drawT(ctx, helper, t, angle = 0) {
    ctx.save();
    ctx.rotate(angle);
    const edge = helper ? '#067d85' : '#193f87';
    const color = ctx.createLinearGradient(0, -1, 0, 1);
    color.addColorStop(0, helper ? '#2ad0d0' : '#78ace2');
    color.addColorStop(1, helper ? '#18babb' : '#528cc9');
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.064;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-1.5, -1);
    ctx.lineTo(1.5, -1);
    ctx.lineTo(1.5, 0);
    ctx.lineTo(0.5, 0);
    ctx.lineTo(0.5, 1);
    ctx.lineTo(-0.5, 1);
    ctx.lineTo(-0.5, 0);
    ctx.lineTo(-1.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff4d';
    ctx.fillRect(-0.51, -0.96, 0.02, 0.96);
    ctx.fillRect(0.49, -0.96, 0.02, 0.96);
    ctx.fillRect(-0.5, -0.01, 1, 0.02);

    // 1枚目が降ってくると顔を下のマスへ避難させる。
    const duck = step(t, 0.76, 1.1) * (1 - step(t, 5.12, 5.47));
    const worried = !helper && t > 1.55 && t < 2.65;
    const blush = t > 3.18 && t < 5.19;
    ctx.translate(0, helper ? -0.5 : duck - 0.5);
    ctx.rotate(-angle);
    const size = 1 - 0.25 * duck;
    ctx.scale(size, size);
    ctx.strokeStyle = '#071b63';
    ctx.lineWidth = 0.066;
    for (const side of [-1, 1]) {
      const x = side * mix(0.69, 0.28, duck) + (worried ? 0.045 : 0);
      if (blush) disc(ctx, x + 0.1 * side, 0.11, 0.064, '#ffb5a5');
      ctx.beginPath();
      ctx.moveTo(x, -0.2);
      ctx.lineTo(x, -0.04);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-0.15, 0.13);
    ctx.quadraticCurveTo(0, worried ? -0.04 : 0.35, 0.15, 0.13);
    ctx.stroke();
    ctx.restore();
    if (worried) {
      const r = 0.08 * arc(t, 1.68, 2.39);
      const y = 0.42 + 0.7 * (t - 1.7);
      ctx.fillStyle = '#35b9e5';
      ctx.beginPath();
      ctx.moveTo(-0.68, y - 2 * r);
      ctx.arc(-0.68, y, r, -0.52, Math.PI + 0.52);
      ctx.fill();
    }
  }

  // 水色のTは頭の上から飛び出し、逆さになって右からはまり、最後は頭の上に戻る。
  function helperT(ctx, t) {
    const jump = step(t, 0.57, 0.89);
    if (jump === 1 && t < 2.32) return;
    const turn = step(t, 2.56, 3.03);
    const fit = step(t, 3.03, 3.24);
    const back = step(t, 5.03, 5.55);
    const size = jump < 1 ? 0.52 * (1 - jump) : step(t, 2.32, 2.54) * (0.5 + 0.4 * turn + 0.1 * fit - 0.48 * step(back, 0, 0.63));
    const angle = Math.PI * (turn - step(back, 0.12, 0.85));
    ctx.save();
    if (jump < 1) {
      ctx.translate(0.08 + 2.4 * jump, -1.57 - 0.43 * arc(jump, 0, 1));
    } else {
      const x = 2.1 - 0.7 * turn - 0.4 * fit;
      const y = 0.65 * (1 - fit) - 0.52 * arc(t, 2.56, 3.03);
      ctx.translate(x - 0.92 * step(back, 0.4, 1) + 0.84 * arc(back, 0, 1), y - 1.57 * step(back, 0.16, 0.68) + 0.17 * arc(back, 0, 0.45));
    }
    ctx.scale(size, size);
    drawT(ctx, true, t, angle);
    ctx.restore();
  }

  function result(ctx, solved, amount) {
    if (amount <= 0) return;
    ctx.save();
    ctx.globalAlpha *= amount;
    ctx.translate(0, 1.76 + 0.16 * (1 - amount));
    ctx.scale(0.01, 0.01);
    ctx.fillStyle = solved ? '#08734f' : '#ae2d23';
    ctx.font = 'bold 48px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(solved ? '1通り' : '0通り', 0, 0);
    ctx.restore();
  }

  function draw(ctx, icon, t) {
    const board = step(t, 0.33, 0.55) * (1 - step(t, 5.55, 5.77));
    if (board < 1) {
      ctx.globalAlpha = 1 - board;
      ctx.drawImage(icon, -imageSize / 2, imageTop, imageSize, imageSize);
    }
    if (!board) return;
    ctx.globalAlpha = board;

    const slide = step(t, 2.2, 2.63);
    const bounce = arc(t, 4.17, 4.52);
    const leave = step(t, 4.91, 5.11);
    ctx.save();
    ctx.translate(0, -0.19 * bounce);
    ctx.save();
    ctx.translate(-slide + step(t, 5.29, 5.53), 0);
    drawT(ctx, false, t);
    ctx.restore();
    helperT(ctx, t);

    // 横に2枚置くと2枚目の右半分がはみ出す。いったん持ち上げ、助けが来てから置き直す。
    const retry = step(t, 2.16, 2.47) * (1 - step(t, 3.32, 3.61));
    const tip = step(t, 1.55, 1.77) * (1 - step(t, 2.16, 2.38));
    const impact = arc(t, 1.58, 1.76) + arc(t, 3.61, 3.75);
    tile(ctx, 0, -0.5 - slide, -0.5 - 0.09 * arc(t, 1.22, 1.37), step(t, 0.86, 1.22) - leave);
    tile(ctx, 1, 1.5 - slide, -0.5 - 1.33 * retry - 0.09 * impact + 0.07 * tip, step(t, 1.25, 1.58) - leave, 0.2 * tip);
    // 2つのTを組み合わせた上段11110、下段01111の形では、横4枚のこの置き方だけが成立する。
    tile(ctx, 2, -0.5, 0.5, step(t, 3.64, 3.95) - leave);
    tile(ctx, 3, 1.5, 0.5, step(t, 3.86, 4.17) - leave);
    ctx.restore();

    const miss = step(t, 1.64, 1.78) * (1 - step(t, 2.16, 2.33));
    if (miss > 0) {
      ctx.save();
      ctx.translate(2 - slide, -1.39);
      ctx.scale(miss, miss);
      ctx.strokeStyle = '#c13129';
      ctx.lineWidth = 0.098;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.15, -0.15);
      ctx.lineTo(0.15, 0.15);
      ctx.moveTo(0.15, -0.15);
      ctx.lineTo(-0.15, 0.15);
      ctx.stroke();
      ctx.restore();
    }
    result(ctx, false, miss);
    result(ctx, true, step(t, 4.17, 4.37) * (1 - step(t, 4.79, 4.93)));
    for (const [x, y, delay] of [
      [-2.36, -1.45, 0],
      [-1.7, -1.6, 0.09],
      [2.35, -0.58, 0.04],
      [1.99, -1.2, 0.15],
    ]) {
      const r = 0.19 * arc(t - delay, 4.18, 4.88);
      if (r <= 0) continue;
      ctx.save();
      ctx.translate(x, y - (t - delay - 4.18) * 0.55);
      ctx.fillStyle = '#ffac05';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      for (let i = 0; i < 4; i++) {
        ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0);
        ctx.rotate(Math.PI / 2);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  window.app.playAuthorAnimation = (button, fromPointer = true) => {
    const stage = document.getElementById('author-animation');
    const icon = button.querySelector('img');
    if (!stage.showModal || stage.open || !icon.naturalWidth) return;
    const canvas = stage.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || !ctx.roundRect) return;
    const box = icon.getBoundingClientRect();
    const initial = box.width / imageSize;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const zoom = Math.min(100, w / width, h / height);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduced = motion.matches;
    const stills = [1.98, 3.27, 4.52];
    const controller = new AbortController();
    const { signal } = controller;
    motion.addEventListener('change', stop, { signal });
    stage.classList.toggle('from-pointer', fromPointer);
    stage.showModal();
    const density = Math.min(window.devicePixelRatio, 2, 2880 / Math.max(w, h));
    canvas.width = Math.round(w * density);
    canvas.height = Math.round(h * density);
    icon.style.visibility = 'hidden';
    stage.addEventListener('click', stop, { signal });
    stage.addEventListener('cancel', stop, { signal });
    stage.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Tab') stop();
      },
      { signal },
    );
    // キーボードでのフォーカス移動に伴う、再生前の遅延したscrollイベントは無視する。
    const startScrollX = window.scrollX;
    const startScrollY = window.scrollY;
    window.addEventListener(
      'scroll',
      () => {
        if (window.scrollX !== startScrollX || window.scrollY !== startScrollY) stop();
      },
      { signal },
    );
    for (const type of ['pagehide', 'resize', 'orientationchange']) window.addEventListener(type, stop, { signal });
    document.addEventListener('visibilitychange', stop, { signal });
    let frame;
    let index = 0;
    const start = performance.now();
    tick(start);

    function tick(now) {
      const t = reduced ? stills[index++] : Math.max(0, (now - start) / 1000);
      if (t === undefined || t >= duration) {
        stop();
        return;
      }
      const amount = reduced ? 1 : step(Math.min(t, duration - t), 0, 0.33);
      const x = mix(box.left + box.width / 2, w / 2, amount);
      const y = mix(box.top - imageTop * initial, h / 2, amount);
      const scale = mix(initial, zoom, amount) * density;
      stage.style.backgroundColor = `rgb(255 255 255 / ${amount})`;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, x * density, y * density);
      draw(ctx, icon, t);
      ctx.restore();
      frame = reduced ? setTimeout(tick, 950) : requestAnimationFrame(tick);
    }

    function stop() {
      if (reduced) clearTimeout(frame);
      else cancelAnimationFrame(frame);
      controller.abort();
      stage.close();
      canvas.width = 0;
      icon.style.removeProperty('visibility');
    }
  };
})();
