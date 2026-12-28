/* ==========================================================================
   game.js — Bee & Lily Escape (game.html)
   High-DPI canvas, delta-time physics, lily-stem obstacles, milestone unlocks.
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     Constants & storage
     ------------------------------------------------------------------------ */

  var BEST_KEY = 'lily_bee_best_score';
  var MILESTONE_KEY = 'lily_bee_unlocked_milestones';

  var FLOWER_SRC = [
    './assets/flowers/flower1.png',
    './assets/flowers/flower2.png',
    './assets/flowers/flower3.png',
    './assets/flowers/flower4.png'
  ];

  var MILESTONES = [
    {
      score: 3,
      id: 'Birthday Note',
      kind: 'note',
      title: 'Birthday Note Unlocked',
      text: '"3 points. You\'re officially better at this than the laptop thief was at hiding it. Keep going."'
    },
    {
      score: 7,
      id: 'coupon-vip',
      kind: 'coupon',
      title: 'VIP Coupon Unlocked',
      text: 'One free wish. Any size, any time. Redeem with anything a chapo, or a walk with Nico. No expiry.'
    },
    {
      score: 12,
      id: 'note-forever',
      kind: 'note',
      title: 'Secret Note Unlocked',
      text: '"You beat the game. Now go be a certified adventurer walks, runs, whatever. The world is waiting. And so is Nico"'
    }
  ];

  var C = {
    bee: '#F4B400',
    ink: '#2D2623',
    sage: '#6E8B74',
    sageLight: '#8FAA95',
    sageDark: '#56705C',
    sageSoft: '#E6EFE8',
    rose: '#D97A93',
    roseDark: '#B55A73',
    blush: '#FCEEF2',
    card: '#FFFDF9',
    cream: '#FAF6F0',
    flame: '#FF9F1C',
    core: '#FFF3B0',
    border: '#EADFD8'
  };

  function $(id) { return document.getElementById(id); }
  function rnd(min, max) { return min + Math.random() * (max - min); }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function readBest() {
    try {
      var n = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
      return isFinite(n) && n > 0 ? n : 0;
    } catch (err) { return 0; }
  }
  function writeBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch (err) { /* ignore */ }
  }
  function readUnlocked() {
    try {
      var raw = JSON.parse(localStorage.getItem(MILESTONE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (id) { return typeof id === 'string'; });
    } catch (err) { return []; }
  }
  function writeUnlocked(list) {
    try { localStorage.setItem(MILESTONE_KEY, JSON.stringify(list)); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------------
     DOM
     ------------------------------------------------------------------------ */

  var stage = $('gameStage');
  var canvas = $('gameCanvas');
  if (!stage || !canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var scoreEl = $('scoreValue');
  var bestEl = $('bestValue');
  var soundBtn = $('soundBtn');
  var soundLabel = $('soundLabel');
  var soundOnIcon = $('soundOnIcon');
  var soundOffIcon = $('soundOffIcon');
  var readyOverlay = $('readyOverlay');
  var overOverlay = $('overOverlay');
  var overScoreEl = $('overScore');
  var overBestEl = $('overBest');
  var overNewEl = $('overNew');
  var milestoneListEl = $('milestoneList');
  var againBtn = $('againBtn');
  var toast = $('gameToast');
  var toastKind = $('toastKind');
  var toastTitle = $('toastTitle');
  var toastText = $('toastText');

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */

  var W = 0, H = 0, dpr = 1, S = 1;
  var state = 'ready';            // 'ready' | 'playing' | 'over'
  var score = 0;
  var best = readBest();
  var bestAtStart = best;
  var unlocked = readUnlocked();
  var bee = { x: 0, y: 0, vy: 0, rot: 0, r: 18 };
  var pipes = [];
  var pipeW = 56;
  var spacing = 240;
  var gapSize = 190;
  var baseSpeed = 170;
  var gameTime = 0;
  var groundH = 16;
  var lastTs = 0;
  var pollen = [];
  var flowerImgs = [];
  var soundOn = true;
  var actx = null;
  var toastTimer = 0;
  var toastQueue = [];

  /* ------------------------------------------------------------------------
     Sound (Web Audio API, no extra files)
     ------------------------------------------------------------------------ */

  function ensureAudio() {
    if (actx) return actx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
    } catch (err) { actx = null; }
    return actx;
  }

  function beep(freq, delay, dur, type, vol, endFreq) {
    var ac = ensureAudio();
    if (!ac) return;
    var t0 = ac.currentTime + delay;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function playTone(kind) {
    if (!soundOn) return;
    var ac = ensureAudio();
    if (!ac) return;
    if (ac.state === 'suspended') {
      try { ac.resume().catch(function () {}); } catch (err) { /* ignore */ }
    }
    if (kind === 'flap') {
      beep(560, 0, 0.07, 'sine', 0.05, 760);
    } else if (kind === 'score') {
      beep(880, 0, 0.09, 'triangle', 0.08);
      beep(1174.66, 0.07, 0.13, 'triangle', 0.06);
    } else if (kind === 'milestone') {
      [659.25, 783.99, 1046.5].forEach(function (f, i) {
        beep(f, i * 0.09, 0.2, 'sine', 0.09);
      });
    } else if (kind === 'hit') {
      beep(220, 0, 0.32, 'sawtooth', 0.07, 70);
    }
  }

  function updateSoundUI() {
    if (!soundBtn) return;
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.setAttribute('aria-label', soundOn ? 'Mute game sounds' : 'Enable game sounds');
    if (soundLabel) soundLabel.textContent = soundOn ? 'Sound On' : 'Sound Off';
    if (soundOnIcon) soundOnIcon.hidden = !soundOn;
    if (soundOffIcon) soundOffIcon.hidden = soundOn;
  }

  if (soundBtn) {
    soundBtn.addEventListener('click', function () {
      soundOn = !soundOn;
      updateSoundUI();
      if (soundOn) playTone('score');
    });
  }

  /* ------------------------------------------------------------------------
     Flower caps for the lily stems (optional decoration)
     ------------------------------------------------------------------------ */

  function preloadFlowers() {
    FLOWER_SRC.forEach(function (src) {
      fetch(src, { method: 'HEAD', cache: 'no-store' })
        .then(function (res) {
          if (res.status === 405 || res.status === 501) return { ok: true };
          return res;
        })
        .catch(function () { return { ok: true }; }) // cannot probe: try a direct load
        .then(function (res) {
          if (!res || !res.ok) return;
          var img = new Image();
          img.onload = function () { flowerImgs.push(img); };
          img.onerror = function () { /* flower missing: drawn petals are used */ };
          img.src = src;
        });
    });
  }

  /* ------------------------------------------------------------------------
     Layout / resize (High-DPI aware)
     ------------------------------------------------------------------------ */

  function makePollen() {
    pollen = [];
    var count = Math.round(clamp(W * H / 14000, 10, 26));
    for (var i = 0; i < count; i++) {
      pollen.push({
        x: rnd(0, W),
        y: rnd(0, H),
        r: rnd(1.2, 3.4),
        speed: rnd(8, 26),
        alpha: rnd(0.25, 0.6),
        phase: rnd(0, Math.PI * 2),
        color: Math.random() < 0.5 ? C.core : C.card
      });
    }
  }

  function resize() {
    var rect = stage.getBoundingClientRect();
    var oldW = W;
    var oldH = H;

    W = Math.max(240, Math.floor(rect.width));
    H = Math.max(300, Math.floor(rect.height));

    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    S = clamp(H / 720, 0.72, 1.25);
    bee.r = 18 * S;
    pipeW = Math.round(58 * S);
    groundH = 16 * S;
    spacing = (W < 480 ? 235 : 270) * S;
    gapSize = clamp(H * 0.26, 150 * S, 195 * S);
    baseSpeed = 168 * S;

    // Rescale the running world when the viewport changes size.
    if (oldW > 0 && oldH > 0 && pipes.length) {
      var kx = W / oldW;
      var ky = H / oldH;
      pipes.forEach(function (p) {
        p.x *= kx;
        p.baseY *= ky;
        p.gap = Math.max(120 * S, Math.min(p.gap * ky, gapSize));
      });
      bee.y *= ky;
    }

    bee.x = Math.round(W * 0.27);

    if (state === 'ready') {
      bee.y = H * 0.46;
      bee.vy = 0;
    }
    if (bee.y > H - groundH - bee.r) bee.y = H - groundH - bee.r;

    makePollen();
  }

  /* ------------------------------------------------------------------------
     World setup
     ------------------------------------------------------------------------ */

  function currentGap() {
    return Math.max(128 * S, gapSize - Math.min(score * 1.8, 30) * S);
  }

  function currentSpeed() {
    return baseSpeed + Math.min(score * 4, 70) * S;
  }

  function makePipe(x) {
    var gap = currentGap();
    var margin = gap / 2 + 62 * S;
    var baseY = rnd(margin, Math.max(margin + 1, H - groundH - margin));
    return {
      x: x,
      baseY: baseY,
      gap: gap,
      scored: false,
      flower: flowerImgs.length ? Math.floor(Math.random() * flowerImgs.length) : -1
    };
  }

  function maybeSpawnPipe() {
    var last = pipes.length ? pipes[pipes.length - 1] : null;
    if (!last) {
      pipes.push(makePipe(W + 40));
      return;
    }
    if (last.x <= W + 40 - spacing) {
      pipes.push(makePipe(last.x + spacing));
    }
  }

  function updateScoreUI() {
    if (scoreEl) scoreEl.textContent = String(score);
    if (bestEl) bestEl.textContent = String(best);
  }

  function setReady() {
    state = 'ready';
    score = 0;
    pipes = [];
    bee.y = H * 0.46;
    bee.vy = 0;
    bee.rot = 0;
    updateScoreUI();
    if (readyOverlay) readyOverlay.hidden = false;
    if (overOverlay) overOverlay.hidden = true;
    clearToast();
  }

  function start() {
    score = 0;
    bestAtStart = best;
    pipes = [];
    bee.y = H * 0.46;
    bee.vy = -330 * S;
    bee.rot = 0;
    state = 'playing';
    updateScoreUI();
    if (readyOverlay) readyOverlay.hidden = true;
    if (overOverlay) overOverlay.hidden = true;
    clearToast();

    // Do not leave focus on an overlay button, so Space flies instead of re-clicking.
    var active = document.activeElement;
    if (active && typeof active.blur === 'function' && stage.contains(active)) active.blur();

    pipes.push(makePipe(W + 60));
  }

  function flap() {
    bee.vy = -565 * S;
    bee.rot = -0.32;
    playTone('flap');
  }

  function handleInput() {
    if (state === 'ready') {
      start();
      flap();
    } else if (state === 'playing') {
      flap();
    }
  }

  /* ------------------------------------------------------------------------
     Score, milestones, game over
     ------------------------------------------------------------------------ */

  function unlockMilestone(m) {
    if (unlocked.indexOf(m.id) !== -1) return;
    unlocked.push(m.id);
    writeUnlocked(unlocked);
    playTone('milestone');
    queueToast(m);
  }

  function addScore() {
    score += 1;
    if (score > best) {
      best = score;
      writeBest(best);
    }
    updateScoreUI();
    playTone('score');
    MILESTONES.forEach(function (m) {
      if (m.score === score) unlockMilestone(m);
    });
  }

  function queueToast(m) {
    toastQueue.push(m);
    if (!toastTimer) showNextToast();
  }

  function showNextToast() {
    var m = toastQueue.shift();
    if (!m) {
      toastTimer = 0;
      return;
    }
    if (toastKind) toastKind.textContent = m.kind === 'coupon' ? 'VIP Coupon' : 'Birthday Note';
    if (toastTitle) toastTitle.textContent = m.title;
    if (toastText) toastText.textContent = m.text;
    if (toast) toast.classList.add('is-visible');

    toastTimer = window.setTimeout(function () {
      if (toast) toast.classList.remove('is-visible');
      toastTimer = window.setTimeout(showNextToast, 380);
    }, 3000);
  }

  function clearToast() {
    toastQueue = [];
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = 0;
    }
    if (toast) toast.classList.remove('is-visible');
  }

  function renderMilestones() {
    if (!milestoneListEl) return;
    milestoneListEl.innerHTML = '';

    MILESTONES.forEach(function (m) {
      var li = document.createElement('li');
      var isUnlocked = unlocked.indexOf(m.id) !== -1;

      if (isUnlocked) {
        var kind = document.createElement('span');
        kind.className = 'm-kind' + (m.kind === 'coupon' ? ' m-kind--coupon' : '');
        kind.textContent = m.kind === 'coupon' ? 'VIP Coupon' : 'Birthday Note';

        var title = document.createElement('span');
        title.className = 'm-title';
        title.textContent = m.title;

        var text = document.createElement('span');
        text.className = 'm-text';
        text.textContent = m.text;

        li.appendChild(kind);
        li.appendChild(title);
        li.appendChild(text);
      } else {
        li.className = 'is-locked';
        li.textContent = 'Reach score ' + m.score + ' to unlock ' + (m.kind === 'coupon' ? 'a VIP coupon' : 'a birthday note') + '.';
      }

      milestoneListEl.appendChild(li);
    });
  }

  function gameOver() {
    if (state !== 'playing') return;
    state = 'over';
    playTone('hit');
    clearToast();

    var isNewBest = score > bestAtStart && score > 0;
    if (overScoreEl) overScoreEl.textContent = String(score);
    if (overBestEl) overBestEl.textContent = String(best);
    if (overNewEl) overNewEl.hidden = !isNewBest;

    renderMilestones();
    updateScoreUI();
    if (overOverlay) overOverlay.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Update
     ------------------------------------------------------------------------ */

  function circleHitsRect(cx, cy, r, rx, ry, rw, rh) {
    if (rw <= 0 || rh <= 0) return false;
    var nx = clamp(cx, rx, rx + rw);
    var ny = clamp(cy, ry, ry + rh);
    var dx = cx - nx;
    var dy = cy - ny;
    return dx * dx + dy * dy < r * r;
  }

  function update(dt) {
    gameTime += dt;

    // Drifting pollen
    for (var i = 0; i < pollen.length; i++) {
      var p = pollen[i];
      p.x -= p.speed * dt;
      p.y += Math.sin(gameTime * 0.7 + p.phase) * 7 * dt;
      if (p.x < -8) {
        p.x = W + 8;
        p.y = rnd(0, H);
      }
    }

    if (state === 'ready') {
      bee.y = H * 0.46 + Math.sin(gameTime * 2.2) * 8 * S;
      bee.rot = Math.sin(gameTime * 2.2) * 0.06;
      return;
    }

    if (state === 'over') {
      // Let the bee drop gently to the ground.
      bee.vy += 1500 * S * dt;
      bee.y += bee.vy * dt;
      bee.rot = clamp(bee.rot + dt * 2.4, -0.4, 1.2);
      var floorY = H - groundH - bee.r * 0.8;
      if (bee.y > floorY) {
        bee.y = floorY;
        bee.vy = 0;
        bee.rot = 1.1;
      }
      return;
    }

    // Playing
    var speed = currentSpeed();
    bee.vy += 1780 * S * dt;
    bee.y += bee.vy * dt;
    bee.rot = clamp(bee.vy / (720 * S), -0.42, 1.05);

    if (bee.y < bee.r * 0.9) {
      bee.y = bee.r * 0.9;
      if (bee.vy < 0) bee.vy = 0;
    }

    maybeSpawnPipe();

    for (var j = 0; j < pipes.length; j++) {
      pipes[j].x -= speed * dt;
    }
    if (pipes.length && pipes[0].x + pipeW < -30) pipes.shift();

    var hitR = bee.r * 0.72; // forgiving circular hitbox

    for (var k = 0; k < pipes.length; k++) {
      var pipe = pipes[k];

      if (!pipe.scored && pipe.x + pipeW < bee.x - hitR) {
        pipe.scored = true;
        addScore();
      }

      var topEnd = pipe.baseY - pipe.gap / 2;
      var botStart = pipe.baseY + pipe.gap / 2;

      if (circleHitsRect(bee.x, bee.y, hitR, pipe.x, 0, pipeW, topEnd)) {
        gameOver();
        return;
      }
      if (circleHitsRect(bee.x, bee.y, hitR, pipe.x, botStart, pipeW, H - botStart)) {
        gameOver();
        return;
      }
    }

    // Ground / ceiling check
    if (bee.y + hitR > H - groundH) {
      bee.y = H - groundH - hitR;
      gameOver();
    }
  }

  /* ------------------------------------------------------------------------
     Draw
     ------------------------------------------------------------------------ */

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, C.cream);
    g.addColorStop(0.55, C.blush);
    g.addColorStop(1, '#F5DEE6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Soft sun
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = C.core;
    ctx.beginPath();
    ctx.arc(W * 0.82, H * 0.14, H * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(W * 0.82, H * 0.14, H * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Distant sage hills behind the ground
    ctx.fillStyle = C.sageSoft;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H - groundH - H * 0.07);
    ctx.quadraticCurveTo(W * 0.22, H - groundH - H * 0.15, W * 0.45, H - groundH - H * 0.06);
    ctx.quadraticCurveTo(W * 0.7, H - groundH - H * 0.14, W, H - groundH - H * 0.05);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }

  function drawPollen() {
    ctx.save();
    for (var i = 0; i < pollen.length; i++) {
      var p = pollen[i];
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawGround() {
    ctx.fillStyle = C.sage;
    ctx.fillRect(0, H - groundH, W, groundH);
    ctx.fillStyle = C.sageLight;
    ctx.fillRect(0, H - groundH, W, Math.max(3, groundH * 0.28));

    // tiny blossoms along the ground
    ctx.fillStyle = C.blush;
    var step = 46 * S;
    for (var x = 14; x < W; x += step) {
      ctx.beginPath();
      ctx.arc(x, H - groundH * 0.45, 2.2 * S, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function roundRect(x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawStem(x, y, w, h, inverted) {
    if (h <= 0) return;

    // main stem
    ctx.fillStyle = C.sage;
    roundRect(x, y, w, h, 10 * S);
    ctx.fill();

    // darker edge on the gap-facing side
    ctx.save();
    roundRect(x, y, w, h, 10 * S);
    ctx.clip();
    ctx.fillStyle = C.sageDark;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x + w * 0.72, y, w * 0.28, h);
    // light highlight stripe
    ctx.fillStyle = C.sageLight;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x + w * 0.18, y, w * 0.14, h);
    // leaf nodes
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = C.sageDark;
    var nodeStep = 58 * S;
    var start = inverted ? y + h - 26 * S : y + 26 * S;
    for (var ny = start; ny > y + 8 && ny < y + h - 8; ny += nodeStep) {
      ctx.fillRect(x, ny, w, 3 * S);
    }
    ctx.restore();

    // small leaves poking out of the stem
    ctx.save();
    ctx.fillStyle = C.sageLight;
    var leafStep = 92 * S;
    var leafStart = inverted ? y + h - 44 * S : y + 44 * S;
    var side = 1;
    for (var ly = leafStart; ly > y + 16 && ly < y + h - 16; ly += leafStep) {
      ctx.save();
      ctx.translate(side > 0 ? x + w : x, ly);
      ctx.rotate(side > 0 ? -0.55 : Math.PI + 0.55);
      ctx.beginPath();
      ctx.ellipse(10 * S, 0, 12 * S, 5 * S, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      side = -side;
    }
    ctx.restore();
  }

  // Drawn petals used when the flower PNGs are not available.
  function drawDrawnFlower(cx, cy, R, hue, rot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // back petals
    ctx.fillStyle = hue;
    for (var i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((Math.PI * 2 / 6) * i);
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.58, R * 0.3, R * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // inner petals
    ctx.fillStyle = '#FBE3EA';
    for (var j = 0; j < 6; j++) {
      ctx.save();
      ctx.rotate((Math.PI * 2 / 6) * j + Math.PI / 6);
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.4, R * 0.2, R * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // centre
    ctx.fillStyle = C.flame;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.core;
    ctx.beginPath();
    ctx.arc(-R * 0.06, -R * 0.06, R * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCap(pipe, cx, cy, inverted) {
    var R = pipeW * 0.78;
    var img = pipe.flower >= 0 && pipe.flower < flowerImgs.length ? flowerImgs[pipe.flower] : null;

    // soft shadow under the flower
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.arc(cx, cy + 2 * S, R * 0.86, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((inverted ? 0 : Math.PI) + pipe.x * 0.002);
      ctx.drawImage(img, -R, -R, R * 2, R * 2);
      ctx.restore();
    } else {
      var palette = [C.rose, '#E8A2B4', C.roseDark, '#F0B6C4'];
      var hue = palette[((pipe.flower >= 0 ? pipe.flower : 0) + Math.floor(pipe.x / 200)) % palette.length];
      if (pipe.flower < 0 && Math.abs((pipe.x + 1000) % 3) < 1) hue = palette[1];
      drawDrawnFlower(cx, cy, R, hue, (inverted ? 0.3 : 0.8));
    }
  }

  function drawPipes() {
    for (var i = 0; i < pipes.length; i++) {
      var p = pipes[i];
      var x = p.x;
      var topEnd = p.baseY - p.gap / 2;
      var botStart = p.baseY + p.gap / 2;

      // stems (top inverted, bottom upright)
      drawStem(x, 0, pipeW, topEnd, true);
      drawStem(x, botStart, pipeW, H - groundH - botStart, false);

      // decorative flower caps at the gap ends
      var R = pipeW * 0.78;
      drawCap(p, x + pipeW / 2, topEnd - R * 0.38, true);
      drawCap(p, x + pipeW / 2, botStart + R * 0.38, false);
    }
  }

  function drawBee() {
    var r = bee.r;
    var flying = state === 'playing' || state === 'ready';
    var flapWave = flying ? Math.sin(gameTime * 38) : 0;

    ctx.save();
    ctx.translate(bee.x, bee.y);
    ctx.rotate(bee.rot);

    // soft ground shadow
    ctx.save();
    ctx.rotate(-bee.rot);
    ctx.globalAlpha = 0.10;
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.ellipse(2 * S, (H - groundH - bee.y) * 0.0 + r * 1.7, r * 0.95, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // wings (behind the body)
    for (var s = 0; s < 2; s++) {
      ctx.save();
      var dir = s === 0 ? -1 : 1;
      ctx.translate(r * 0.1 + dir * r * 0.18, -r * 0.62);
      ctx.rotate(dir * 0.38 - 0.28 + flapWave * 0.22 * dir);
      ctx.scale(1, 0.42 + 0.58 * Math.abs(flapWave + (s === 0 ? 0.35 : 0)));
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.52, r * 0.42, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 253, 249, 0.86)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, r * 0.09);
      ctx.strokeStyle = 'rgba(45, 38, 35, 0.55)';
      ctx.stroke();
      ctx.restore();
    }

    // stinger
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.moveTo(-r * 1.06, -r * 0.16);
    ctx.lineTo(-r * 1.5, 0);
    ctx.lineTo(-r * 1.06, r * 0.16);
    ctx.closePath();
    ctx.fill();

    // body
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.16, r * 0.88, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.bee;
    ctx.fill();

    // stripes clipped to the body
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.16, r * 0.88, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = C.ink;
    ctx.save();
    ctx.rotate(0.12);
    ctx.fillRect(-r * 0.46, -r * 1.2, r * 0.3, r * 2.4);
    ctx.fillRect(r * 0.02, -r * 1.2, r * 0.26, r * 2.4);
    ctx.restore();
    // glossy highlight
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(-r * 0.1, -r * 0.55, r * 0.62, r * 0.2, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // body outline
    ctx.lineWidth = Math.max(2, r * 0.13);
    ctx.strokeStyle = C.ink;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.16, r * 0.88, 0, 0, Math.PI * 2);
    ctx.stroke();

    // antennae
    ctx.lineWidth = Math.max(1.6, r * 0.1);
    ctx.strokeStyle = C.ink;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 0.62, -r * 0.72);
    ctx.quadraticCurveTo(r * 0.86, -r * 1.12, r * 1.06, -r * 1.14);
    ctx.moveTo(r * 0.84, -r * 0.5);
    ctx.quadraticCurveTo(r * 1.12, -r * 0.82, r * 1.32, -r * 0.78);
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.arc(r * 1.08, -r * 1.14, r * 0.1, 0, Math.PI * 2);
    ctx.arc(r * 1.34, -r * 0.77, r * 0.1, 0, Math.PI * 2);
    ctx.fill();

    // cheek
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = C.rose;
    ctx.beginPath();
    ctx.arc(r * 0.5, r * 0.3, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // eye
    ctx.fillStyle = C.card;
    ctx.beginPath();
    ctx.arc(r * 0.62, -r * 0.14, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, r * 0.07);
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.arc(r * 0.69, -r * 0.12, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(r * 0.73, -r * 0.17, r * 0.04, 0, Math.PI * 2);
    ctx.fill();

    // smile
    ctx.lineWidth = Math.max(1.6, r * 0.09);
    ctx.strokeStyle = C.ink;
    ctx.beginPath();
    ctx.arc(r * 0.66, r * 0.12, r * 0.24, Math.PI * 0.2, Math.PI * 0.78);
    ctx.stroke();

    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    drawPollen();
    drawPipes();
    drawGround();
    drawBee();
  }

  /* ------------------------------------------------------------------------
     Main loop (delta-time driven)
     ------------------------------------------------------------------------ */

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;

    update(dt);
    draw();
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------------
     Input
     ------------------------------------------------------------------------ */

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      handleInput();
    });
  } else {
    canvas.addEventListener('touchstart', function (e) {
      e.preventDefault();
      handleInput();
    }, { passive: false });
    canvas.addEventListener('mousedown', function (e) {
      e.preventDefault();
      handleInput();
    });
  }

  // Stop long-press context menus on the game surface.
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    var k = e.key;
    var isFlapKey = k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'w' || k === 'W';
    if (!isFlapKey) return;

    var target = e.target;
    var onControl = target && (target.tagName === 'BUTTON' || target.tagName === 'A' || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

    // Let a focused button or link keep its normal Space / Enter behaviour.
    if (onControl && (k === ' ' || k === 'Spacebar')) return;

    e.preventDefault();
    handleInput();
  });

  if (againBtn) {
    againBtn.addEventListener('click', function () {
      start();
    });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () {
    window.setTimeout(resize, 120);
  });

  best = readBest();
  updateSoundUI();
  preloadFlowers();
  resize();
  setReady();
  updateScoreUI();
  window.requestAnimationFrame(frame);
})();
