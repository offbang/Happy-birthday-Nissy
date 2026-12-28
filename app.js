/* ==========================================================================
   app.js — Birthday page (index.html)
   Sections: asset probing, falling lilies, confetti, music player,
             candle gate, envelopes, photo lightbox, video modal, game badge.
   ========================================================================== */

(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function rnd(min, max) { return min + Math.random() * (max - min); }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function safeStore(getter, fallback) {
    try { return getter(); } catch (err) { return fallback; }
  }

  var BEST_KEY = 'lily_bee_best_score';
  var CANDLES_KEY = 'candlesBlown';

  /* ------------------------------------------------------------------------
     Asset probing
     We ask the server (HEAD) whether a local file exists before we point an
     <img>, <video> or <audio> at it. Missing files therefore show a styled
     fallback instead of a broken icon or a console network error.
     If probing is not possible (for example on file://), we return null and
     let the element's own onerror handler take over.
     ------------------------------------------------------------------------ */

  var probeCache = new Map();

  function probeAsset(url) {
    if (probeCache.has(url)) return probeCache.get(url);

    var job = fetch(url, { method: 'HEAD', cache: 'no-store' })
      .then(function (res) {
        if (res.status === 405 || res.status === 501) {
          return fetch(url, { method: 'GET', cache: 'no-store' }).then(function (r2) { return r2.ok; });
        }
        return res.ok;
      })
      .catch(function () { return null; });

    probeCache.set(url, job);
    return job;
  }

  // Load an image into an existing <img>. Resolves true when the bitmap is ready.
  function loadImageInto(img, url) {
    return probeAsset(url).then(function (ok) {
      if (ok === false) return false;
      return new Promise(function (resolve) {
        var done = false;
        function finish(result) {
          if (done) return;
          done = true;
          img.onload = null;
          img.onerror = null;
          resolve(result);
        }
        img.onload = function () { finish(true); };
        img.onerror = function () { finish(false); };
        img.src = url;
      });
    });
  }

  /* ------------------------------------------------------------------------
     Falling lily sky overlay
     ------------------------------------------------------------------------ */

  function initFlowerSky() {
    var sky = $('#flowerSky');
    if (!sky) return;

    var sources = [
      './assets/flowers/flower1.png',
      './assets/flowers/flower2.png',
      './assets/flowers/flower3.png',
      './assets/flowers/flower4.png'
    ];

    var ready = [];        // URLs that exist and decoded fine
    var active = 0;        // live particles in the DOM
    var paused = false;    // true while document.hidden
    var mobileQuery = window.matchMedia('(max-width: 767px)');
    var cap = function () { return mobileQuery.matches ? 12 : 16; };
    var started = false;

    function spawn() {
      if (!started || paused || !ready.length) return;
      if (active >= cap()) return;

      var size = rnd(34, 70);
      var x = rnd(0, Math.max(1, window.innerWidth - size));
      var drift = rnd(-160, 160);
      var duration = rnd(9, 16);
      var opacity = rnd(0.55, 0.9);
      var scale = rnd(0.65, 1.15);
      var rot = rnd(240, 620) * (Math.random() < 0.5 ? -1 : 1);

      var el = document.createElement('div');
      el.className = 'flower';
      el.style.width = size + 'px';
      el.style.height = size + 'px';
      el.style.left = x + 'px';
      el.style.setProperty('--drift', drift.toFixed(1) + 'px');
      el.style.setProperty('--o', opacity.toFixed(2));
      el.style.setProperty('--s', scale.toFixed(2));
      el.style.setProperty('--rot', rot.toFixed(0) + 'deg');
      el.style.animationDuration = duration.toFixed(2) + 's';

      var img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;

      var removed = false;
      function drop() {
        if (removed) return;
        removed = true;
        if (el.parentNode) el.parentNode.removeChild(el);
        active = Math.max(0, active - 1);
      }

      // If a flower PNG fails to load, silently drop that particle.
      img.onerror = drop;
      img.onload = function () {
        if (removed) return;
        el.appendChild(img);
        sky.appendChild(el);
        active += 1;
        el.addEventListener('animationend', drop, { once: true });
      };
      img.src = ready[Math.floor(Math.random() * ready.length)];
    }

    // Preload the few flower PNGs that exist. Nothing is shown for missing ones.
    var loads = sources.map(function (src) {
      return probeAsset(src).then(function (ok) {
        if (ok === false) return;
        return new Promise(function (resolve) {
          var probeImg = new Image();
          probeImg.onload = function () { ready.push(src); resolve(); };
          probeImg.onerror = function () { resolve(); };
          probeImg.src = src;
        });
      });
    });

    Promise.all(loads).then(function () {
      if (!ready.length) return; // No flower files: the overlay simply stays empty.
      started = true;
      paused = document.hidden;
      sky.classList.toggle('is-paused', paused);
      for (var i = 0; i < 5; i++) spawn();
      window.setInterval(spawn, 900);
    });

    document.addEventListener('visibilitychange', function () {
      paused = document.hidden;
      sky.classList.toggle('is-paused', paused);
      if (!paused && started) {
        // Catch up a little after the tab comes back.
        for (var i = 0; i < 3; i++) spawn();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Confetti burst (lightweight canvas)
     ------------------------------------------------------------------------ */

  var confetti = (function () {
    var canvas = null;
    var ctx = null;
    var pieces = [];
    var rafId = 0;
    var endAt = 0;
    var lastTs = 0;
    var COLORS = ['#D97A93', '#6E8B74', '#FF9F1C', '#FFF3B0', '#FCEEF2', '#F4B400', '#B55A73'];

    function setup() {
      if (canvas) return true;
      canvas = $('#confetti');
      if (!canvas) return false;
      ctx = canvas.getContext('2d');
      if (!ctx) return false;
      return true;
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function frame(ts) {
      if (!lastTs) lastTs = ts;
      var dt = Math.min((ts - lastTs) / 1000, 0.04);
      lastTs = ts;

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (var i = pieces.length - 1; i >= 0; i--) {
        var p = pieces[i];
        p.vy += 900 * dt;
        p.vx *= 0.995;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= dt;

        if (p.life <= 0 || p.y > window.innerHeight + 40) {
          pieces.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = clamp(p.life / 0.6, 0, 1);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.h / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * (0.35 + 0.65 * Math.abs(Math.cos(p.rot * 1.7))));
        }
        ctx.restore();
      }

      if (pieces.length && ts < endAt + 1500) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        pieces = [];
        rafId = 0;
        lastTs = 0;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    }

    function burst(originX, originY) {
      if (!setup()) return;
      resize();

      var count = 110;
      for (var i = 0; i < count; i++) {
        var angle = rnd(-Math.PI * 0.92, -Math.PI * 0.08);
        var speed = rnd(260, 640);
        pieces.push({
          x: originX + rnd(-18, 18),
          y: originY + rnd(-10, 10),
          vx: Math.cos(angle) * speed + rnd(-60, 60),
          vy: Math.sin(angle) * speed,
          w: rnd(6, 10),
          h: rnd(9, 15),
          rot: rnd(0, Math.PI * 2),
          vr: rnd(-9, 9),
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          round: Math.random() < 0.28,
          life: rnd(1.9, 2.8)
        });
      }

      endAt = window.performance.now() + 2600;
      if (!rafId) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(frame);
      }
    }

    return { burst: burst };
  })();

  /* ------------------------------------------------------------------------
     Floating music player
     ------------------------------------------------------------------------ */

  var player = (function () {
    // Track 0 is the default first song: baby.mp3
    var playlist = [
      { title: 'Baby Girl Its your Birthday', src: './assets/music/baby.mp3' },
        { title: 'Saturn', src: './assets/music/Saturn.mp3' },
  { title: 'Bloodstream', src: './assets/music/bloodstream.mp3' },
       { title: 'Pink matter', src: './assets/music/pinkmatter.mp3' },
 { title: 'Rude', src: './assets/music/rude.mp3' }, 
 { title: 'Woman', src: './assets/music/woman.mp3' },
      { title: 'Garden', src: './assets/music/garden.mp3' },
      { title: 'Sure Thing', src: './assets/music/surething.mp3' },
      { title: 'Nights Like This', src: './assets/music/nightslikethis.mp3' },
      { title: 'Her', src: './assets/music/her.mp3' },
      { title: 'Dimension', src: './assets/music/dimension.mp3' }
    ];

    var audio = $('#audio');
    if (!audio) return { unlockAndPlay: function () {}, refresh: function () {} };

    var titleEl = $('#trackTitle');
    var badgeEl = $('#trackBadge');
    var playBtn = $('#playBtn');
    var prevBtn = $('#prevBtn');
    var nextBtn = $('#nextBtn');
    var loopBtn = $('#loopBtn');
    var icoPlay = $('.ico-play', playBtn);
    var icoPause = $('.ico-pause', playBtn);

    var index = 0;
    var loop = false;
    var token = 0;          // guards against out-of-order async track switches
    var unavailable = false;
    var unlocked = false;   // true after the first user gesture

    function setBadge(show) {
      unavailable = !!show;
      if (badgeEl) badgeEl.hidden = !show;
      if (titleEl) titleEl.setAttribute('title', show ? playlist[index].title + ' — unavailable locally' : playlist[index].title);
    }

    function setPlayingUI(playing) {
      if (icoPlay) icoPlay.hidden = playing;
      if (icoPause) icoPause.hidden = !playing;
      if (playBtn) playBtn.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    }

    audio.addEventListener('playing', function () {
      setBadge(false);
      setPlayingUI(true);
    });

    audio.addEventListener('pause', function () {
      setPlayingUI(false);
    });

    audio.addEventListener('ended', function () {
      if (loop) {
        audio.currentTime = 0;
        safePlay();
      } else {
        selectTrack(index + 1, true);
      }
    });

    audio.addEventListener('error', function () {
      // Only react when a real source was attached.
      if (!audio.getAttribute('src')) return;
      setPlayingUI(false);
      setBadge(true);
    });

    function safePlay() {
      var attempt;
      try { attempt = audio.play(); } catch (err) { attempt = null; }
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(function () {
          // Autoplay can still be blocked by the browser; the Play button works.
          setPlayingUI(false);
        });
      }
    }

    function selectTrack(nextIndex, autoplay) {
      index = ((nextIndex % playlist.length) + playlist.length) % playlist.length;
      var track = playlist[index];
      var myToken = ++token;

      if (titleEl) titleEl.textContent = track.title;
      setBadge(false);
      setPlayingUI(false);

      return probeAsset(track.src).then(function (ok) {
        if (myToken !== token) return;

        if (ok === false) {
          // Missing locally: show the non-blocking badge, do not attach a bad src.
          audio.pause();
          audio.removeAttribute('src');
          try { audio.load(); } catch (err) { /* ignore */ }
          setBadge(true);
          return;
        }

        audio.src = track.src;
        audio.loop = loop;
        try { audio.load(); } catch (err) { /* ignore */ }
        if (autoplay) safePlay();
      });
    }

    function playCurrent() {
      if (!audio.getAttribute('src') || unavailable) {
        selectTrack(index, true);
        return;
      }
      if (audio.paused) safePlay(); else audio.pause();
    }

    if (playBtn) playBtn.addEventListener('click', function () {
      unlocked = true;
      playCurrent();
    });

    if (prevBtn) prevBtn.addEventListener('click', function () {
      unlocked = true;
      selectTrack(index - 1, true);
    });

    if (nextBtn) nextBtn.addEventListener('click', function () {
      unlocked = true;
      selectTrack(index + 1, true);
    });

    if (loopBtn) loopBtn.addEventListener('click', function () {
      loop = !loop;
      audio.loop = loop;
      loopBtn.setAttribute('aria-pressed', String(loop));
      loopBtn.setAttribute('aria-label', loop ? 'Loop current track: on' : 'Loop current track: off');
    });

    // Called by the candle gate: unlocks audio and starts track 0 (baby.mp3).
    function unlockAndPlay() {
      unlocked = true;
      return selectTrack(0, true);
    }

    // Keep the UI honest if playback starts some other way.
    function refresh() {
      setBadge(unavailable);
      setPlayingUI(!audio.paused);
    }

    // A decorative touch: a soft "loading" state while the first probe runs.
    if (titleEl) titleEl.textContent = playlist[0].title;

    return { unlockAndPlay: unlockAndPlay, refresh: refresh };
  })();

  /* ------------------------------------------------------------------------
     Candle gate (hero)
     ------------------------------------------------------------------------ */

  function initCakeGate() {
    var cake = $('#cake');
    var cakeBtn = $('#cakeBtn');
    var blowBtn = $('#blowBtn');
    var status = $('#blowStatus');
    if (!cake || !blowBtn) return;

    var SVG_NS = 'http://www.w3.org/2000/svg';
    var blown = false;

    function wasBlown() {
      return safeStore(function () { return sessionStorage.getItem(CANDLES_KEY) === '1'; }, false) === true;
    }
    function rememberBlown() {
      safeStore(function () { sessionStorage.setItem(CANDLES_KEY, '1'); });
    }

    function puffSmoke() {
      var candles = $$('.candle', cake);
      candles.forEach(function (candle, ci) {
        var group = document.createElementNS(SVG_NS, 'g');
        group.setAttribute('class', 'smoke');
        var x = 0;
        for (var i = 0; i < 3; i++) {
          var circle = document.createElementNS(SVG_NS, 'circle');
          circle.setAttribute('cx', String(x + rnd(-2, 2)));
          circle.setAttribute('cy', String(78 - i * 3));
          circle.setAttribute('r', String(rnd(3.2, 5.2)));
          circle.style.animationDelay = (i * 0.12 + ci * 0.04).toFixed(2) + 's';
          circle.style.setProperty('--sx', rnd(-12, 12).toFixed(1) + 'px');
          group.appendChild(circle);
        }
        candle.appendChild(group);
        window.setTimeout(function () {
          if (group.parentNode) group.parentNode.removeChild(group);
        }, 1900);
      });
    }

    function applyBlownUI(welcomeBack) {
      blown = true;
      cake.classList.add('is-blown');
      cakeBtn.setAttribute('aria-label', 'Candles are blown out');
      blowBtn.disabled = true;
      blowBtn.textContent = 'Wish Sent ✨';
      if (status) {
        status.textContent = welcomeBack
          ? 'Your candles are already out. Scroll down — your gifts are waiting.'
          : 'Candles out! Scroll down — your gifts are waiting.';
      }
      player.refresh();
    }

    function blowOut() {
      if (blown) return;
      applyBlownUI(false);
      rememberBlown();
      puffSmoke();

      var rect = cake.getBoundingClientRect();
      confetti.burst(rect.left + rect.width / 2, rect.top + rect.height * 0.28);

      // Unlock audio and start ./assets/music/baby.mp3
      player.unlockAndPlay();

      window.setTimeout(function () {
        var target = $('#gifts');
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 950);
    }

    cakeBtn.addEventListener('click', blowOut);
    blowBtn.addEventListener('click', blowOut);

    if (wasBlown()) {
      applyBlownUI(true);
    }
  }

  /* ------------------------------------------------------------------------
     "Open When" envelopes
     ------------------------------------------------------------------------ */

  function initEnvelopes() {
    $$('[data-envelope]').forEach(function (env) {
      var toggle = $('.envelope__toggle', env);
      var drawer = $('.envelope__drawer', env);
      var hint = $('[data-hint]', env);
      if (!toggle || !drawer) return;

      // Closed drawers should not be reachable with Tab.
      drawer.inert = true;

      toggle.addEventListener('click', function () {
        var open = env.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', String(open));
        drawer.setAttribute('aria-hidden', String(!open));
        drawer.inert = !open;
        if (hint) hint.textContent = open ? 'Tap to close' : 'Tap to open';
      });
    });
  }

  /* ------------------------------------------------------------------------
     Memory gallery — photos
     ------------------------------------------------------------------------ */

  function initPhotos() {
    var modal = $('#photoModal');
    var modalImg = $('#photoModalImg');
    var modalFallback = $('#photoModalFallback');
    var modalFile = $('#photoModalFile');
    var modalTitle = $('#photoModalTitle');
    var modalCaption = $('#photoModalCaption');
    if (!modal || typeof modal.showModal !== 'function') return;

    var photos = $$('[data-photo]').map(function (card) {
      var img = $('.media-img', card);
      var fallback = $('.media-fallback', card);
      var captionEl = $('.polaroid__caption', card);
      var btn = $('.polaroid__btn', card);
      return {
        card: card,
        img: img,
        fallback: fallback,
        captionEl: captionEl,
        btn: btn,
        url: img ? img.getAttribute('data-src') : '',
        file: card.getAttribute('data-file') || '',
        loaded: false
      };
    });

    function currentCaption(item, i) {
      var text = item.captionEl ? item.captionEl.textContent.replace(/\s+/g, ' ').trim() : '';
      return text || 'Memory ' + (i + 1);
    }

    photos.forEach(function (item, i) {
      if (!item.img) return;

      loadImageInto(item.img, item.url).then(function (ok) {
        if (ok) {
          item.loaded = true;
          item.img.hidden = false;
          if (item.fallback) item.fallback.hidden = true;
          item.card.classList.add('is-loaded');
        } else {
          item.img.hidden = true;
          if (item.fallback) item.fallback.hidden = false;
          item.card.classList.add('is-missing');
        }
      });

      if (item.btn) {
        item.btn.addEventListener('click', function () {
          var caption = currentCaption(item, i);
          if (modalTitle) modalTitle.textContent = caption;
          if (modalCaption) modalCaption.textContent = caption;
          if (modalFile) modalFile.textContent = item.file;

          modalImg.hidden = true;
          modalImg.removeAttribute('src');
          modalImg.alt = caption;
          modalFallback.hidden = true;

          modal.showModal();

          if (item.loaded) {
            modalImg.src = item.url;
            modalImg.hidden = false;
            return;
          }

          loadImageInto(modalImg, item.url).then(function (ok) {
            if (!modal.open) return;
            modalImg.hidden = !ok;
            modalFallback.hidden = !!ok;
          });
        });
      }
    });

    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.close();
    });
    $$('[data-close]', modal).forEach(function (b) {
      b.addEventListener('click', function () { modal.close(); });
    });
    modal.addEventListener('close', function () {
      modalImg.hidden = true;
      modalImg.removeAttribute('src');
    });
  }

  /* ------------------------------------------------------------------------
     Memory gallery — videos
     ------------------------------------------------------------------------ */

  function initVideos() {
    var modal = $('#videoModal');
    var modalVideo = $('#modalVideo');
    var modalFallback = $('#videoModalFallback');
    var modalFile = $('#videoModalFile');
    var modalTitle = $('#videoModalTitle');
    if (!modal || !modalVideo || typeof modal.showModal !== 'function') return;

    var openToken = 0;

    var videos = $$('[data-video]').map(function (card) {
      var video = $('video', card);
      var fallback = $('.media-fallback', card);
      var btn = $('.video-card__btn', card);
      return {
        card: card,
        video: video,
        fallback: fallback,
        btn: btn,
        url: video ? video.getAttribute('data-src') : '',
        file: card.getAttribute('data-file') || '',
        title: card.getAttribute('data-title') || 'Memory clip',
        loaded: false
      };
    });

    function showCardFallback(item) {
      item.loaded = false;
      if (item.video) { item.video.hidden = true; item.video.removeAttribute('src'); }
      if (item.fallback) item.fallback.hidden = false;
      item.card.classList.add('is-missing');
    }

    videos.forEach(function (item) {
      if (!item.video) return;

      // Card videos load only metadata, never full streams.
      probeAsset(item.url).then(function (ok) {
        if (ok === false) { showCardFallback(item); return; }
        item.video.onerror = function () {
          if (!item.video.getAttribute('src')) return;
          showCardFallback(item);
        };
        item.video.src = item.url;
        item.video.hidden = false;
        if (item.fallback) item.fallback.hidden = true;
        item.loaded = true;
        try { item.video.load(); } catch (err) { /* ignore */ }
      });

      if (item.btn) {
        item.btn.addEventListener('click', function () {
          var myToken = ++openToken;

          if (modalTitle) modalTitle.textContent = item.title;
          if (modalFile) modalFile.textContent = item.file;

          try { modalVideo.pause(); } catch (err) { /* ignore */ }
          modalVideo.hidden = true;
          modalVideo.removeAttribute('src');
          modalFallback.hidden = true;

          modal.showModal();

          probeAsset(item.url).then(function (ok) {
            if (myToken !== openToken || !modal.open) return;
            if (ok === false) {
              modalFallback.hidden = false;
              return;
            }
            modalVideo.src = item.url;
            modalVideo.hidden = false;
            modalFallback.hidden = true;
            try { modalVideo.load(); } catch (err) { /* ignore */ }
            // Opened by a tap, so audio is allowed here.
            var attempt;
            try { attempt = modalVideo.play(); } catch (err) { attempt = null; }
            if (attempt && typeof attempt.catch === 'function') attempt.catch(function () {});
          });
        });
      }
    });

    modalVideo.addEventListener('error', function () {
      if (!modal.open || !modalVideo.getAttribute('src')) return;
      modalVideo.hidden = true;
      modalFallback.hidden = false;
    });

    function resetModalVideo() {
      try { modalVideo.pause(); } catch (err) { /* ignore */ }
      modalVideo.hidden = true;
      modalVideo.removeAttribute('src');
      try { modalVideo.load(); } catch (err) { /* ignore */ }
      modalFallback.hidden = true;
    }

    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.close();
    });
    $$('[data-close]', modal).forEach(function (b) {
      b.addEventListener('click', function () { modal.close(); });
    });
    modal.addEventListener('close', function () {
      openToken += 1;
      resetModalVideo();
    });
  }

  /* ------------------------------------------------------------------------
     Game entry badge (saved best score)
     ------------------------------------------------------------------------ */

  function initGameBadge() {
    var badge = $('#bestBadge');
    var value = $('#bestBadgeValue');
    if (!badge || !value) return;

    function refreshBadge() {
      var best = safeStore(function () {
        var n = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
        return isFinite(n) && n > 0 ? n : 0;
      }, 0);
      if (best > 0) {
        value.textContent = String(best);
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    }

    refreshBadge();
    window.addEventListener('pageshow', refreshBadge);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshBadge();
    });
  }

  /* ------------------------------------------------------------------------
     Editable text helpers
     ------------------------------------------------------------------------ */

  function initEditableText() {
    $$('[contenteditable="true"]').forEach(function (el) {
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.blur();
        }
      });
      el.addEventListener('paste', function (e) {
        // Keep pasted text plain.
        var text = '';
        if (e.clipboardData) text = e.clipboardData.getData('text/plain');
        if (text) {
          e.preventDefault();
          document.execCommand('insertText', false, text.replace(/\s+/g, ' '));
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  function boot() {
    initFlowerSky();
    initCakeGate();
    initEnvelopes();
    initPhotos();
    initVideos();
    initGameBadge();
    initEditableText();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Small helper kept for debugging in the console.
  window.__birthday = { probeAsset: probeAsset };
})();
