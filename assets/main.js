/* 事件视界 — 交互脚本
   轻交互：无第三方库、无外部资源、尊重 prefers-reduced-motion
   页面切换在 http(s) 下走"软导航"，声音与状态不中断；file:// 下自动降级为普通跳转 */

(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ORDER = ['index', 'anatomy', 'gravity', 'evidence', 'frontier'];
  var cleanups = [];

  function A() { return window.EHAudio; }

  function keyOf(href) {
    if (!href) return 'index';
    var s = href.split('#')[0].split('?')[0].split('/').pop().replace(/\.html$/i, '');
    return s === '' ? 'index' : s;
  }

  function currentPage() {
    return document.body.getAttribute('data-page') || 'index';
  }

  function directionTo(href) {
    var to = keyOf(href), from = currentPage();
    var a = ORDER.indexOf(from), b = ORDER.indexOf(to);
    if (a < 0 || b < 0) return 1;
    return b >= a ? 1 : -1;
  }

  function runCleanups() {
    cleanups.forEach(function (fn) {
      try { fn(); } catch (e) {}
    });
    cleanups = [];
  }

  /* ------------------------------------------------ 滚动进度 */

  var bar = document.getElementById('progressBar');
  function onScroll() {
    if (!bar) return;
    var h = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = (h > 0 ? (window.scrollY / h) * 100 : 0) + '%';
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  /* ------------------------------------------------ 星空（常驻，只建一次） */

  (function stars() {
    var c = document.getElementById('stars');
    if (!c) return;
    var ctx = c.getContext('2d');
    var w = 0, h = 0, dpr = 1, pts = [];

    function build() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round((w * h) / 12000);
      n = Math.max(60, Math.min(n, 220));
      pts = [];
      for (var i = 0; i < n; i++) {
        pts.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 1.15 + 0.25,
          a: Math.random() * 0.55 + 0.12,
          v: Math.random() * 0.06 + 0.015,
          p: Math.random() * Math.PI * 2
        });
      }
    }

    function draw(t) {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < pts.length; i++) {
        var s = pts[i];
        var tw = 0.72 + 0.28 * Math.sin(t * 0.0006 + s.p);
        ctx.globalAlpha = s.a * tw;
        ctx.fillStyle = i % 9 === 0 ? '#ffcf9a' : '#ffffff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function loop(t) {
      for (var i = 0; i < pts.length; i++) {
        pts[i].y -= pts[i].v;
        if (pts[i].y < -4) {
          pts[i].y = h + 4;
          pts[i].x = Math.random() * w;
        }
      }
      draw(t);
      requestAnimationFrame(loop);
    }

    build();
    window.addEventListener('resize', function () {
      build();
      if (reduceMotion) draw(0);
    });

    if (reduceMotion) { draw(0); } else { requestAnimationFrame(loop); }
  })();

  /* ------------------------------------------------ 分页初始化 */

  function initReveal() {
    var els = document.querySelectorAll('[data-reveal]');
    if (!els.length) return;
    if (!('IntersectionObserver' in window)) {
      Array.prototype.forEach.call(els, function (el) { el.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
    Array.prototype.forEach.call(els, function (el) { io.observe(el); });
    cleanups.push(function () { io.disconnect(); });
  }

  function initAnatomy() {
    var btns = document.querySelectorAll('.layer-list button');
    if (!btns.length) return;
    var layers = document.querySelectorAll('.layer');
    var infos = document.querySelectorAll('.layer-info article');

    function activate(key) {
      Array.prototype.forEach.call(btns, function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-layer') === key);
      });
      Array.prototype.forEach.call(layers, function (l) {
        l.classList.toggle('is-active', l.getAttribute('data-layer') === key);
      });
      Array.prototype.forEach.call(infos, function (a) {
        a.classList.toggle('is-open', a.getAttribute('data-info') === key);
      });
      if (A()) A().setLayer(key);
    }

    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () {
        activate(b.getAttribute('data-layer'));
        if (A()) A().click();
      });
    });
    Array.prototype.forEach.call(layers, function (l) {
      l.addEventListener('click', function () {
        activate(l.getAttribute('data-layer'));
        if (A()) A().click();
      });
    });
  }

  function initGrid() {
    var c = document.getElementById('grid');
    if (!c) return;
    var ctx = c.getContext('2d');
    var w = 0, h = 0, dpr = 1, depth = 0.55, target = 0.55, raf = null;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var r = c.getBoundingClientRect();
      w = Math.max(r.width, 320);
      h = Math.max(r.height, 240);
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function project(u, v, cx, cy, s) {
      var d = Math.sqrt(u * u + v * v);
      var k = 1 - (s * 0.86) / (d / 170 + 1);
      return [cx + u * k, cy + v * k];
    }

    function render() {
      ctx.clearRect(0, 0, w, h);
      var cx = w / 2, cy = h / 2;
      var span = Math.max(w, h) * 0.95;
      var step = 44;
      var grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, span * 0.8);
      grad.addColorStop(0, 'rgba(255,180,84,0.42)');
      grad.addColorStop(0.28, 'rgba(233,230,224,0.16)');
      grad.addColorStop(1, 'rgba(233,230,224,0.05)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1;

      var n = Math.ceil(span / step);
      var i, j, p, line;

      for (i = -n; i <= n; i++) {
        line = [];
        for (j = -n; j <= n; j++) {
          p = project(i * step, j * step, cx, cy, depth);
          line.push(p);
        }
        ctx.beginPath();
        ctx.moveTo(line[0][0], line[0][1]);
        for (j = 1; j < line.length; j++) ctx.lineTo(line[j][0], line[j][1]);
        ctx.stroke();

        line = [];
        for (j = -n; j <= n; j++) {
          p = project(j * step, i * step, cx, cy, depth);
          line.push(p);
        }
        ctx.beginPath();
        ctx.moveTo(line[0][0], line[0][1]);
        for (j = 1; j < line.length; j++) ctx.lineTo(line[j][0], line[j][1]);
        ctx.stroke();
      }

      var R = 24 + depth * 30;
      var g2 = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 2.6);
      g2.addColorStop(0, 'rgba(255,180,84,0.22)');
      g2.addColorStop(1, 'rgba(255,180,84,0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 2.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#04050a';
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,180,84,0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    function tick() {
      depth += (target - depth) * 0.08;
      render();
      if (Math.abs(target - depth) > 0.002) {
        raf = requestAnimationFrame(tick);
      } else {
        depth = target;
        render();
        raf = null;
      }
    }

    resize();
    render();
    var onResize = function () { resize(); render(); };
    window.addEventListener('resize', onResize);
    cleanups.push(function () {
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
    });

    var slider = document.getElementById('massSlider');
    if (slider) {
      var sync = function () {
        var pct = ((slider.value - slider.min) / (slider.max - slider.min)) * 100;
        slider.style.setProperty('--p', pct + '%');
        target = parseFloat(slider.value);
        var out = document.getElementById('massOut');
        if (out) out.textContent = target.toFixed(2) + ' × 10⁹ M☉';
        if (reduceMotion) { depth = target; render(); return; }
        if (!raf) raf = requestAnimationFrame(tick);
      };
      slider.addEventListener('input', sync);
      sync();
    }
  }

  function initDilation() {
    var s = document.getElementById('distSlider');
    if (!s) return;
    var outT = document.getElementById('outTime');
    var outD = document.getElementById('outDist');
    var outV = document.getElementById('outV');
    var outR = document.getElementById('distOut');
    var Rs = 1.27e7;
    var lo = parseFloat(s.min);
    var hi = parseFloat(s.max);

    function update() {
      var r = parseFloat(s.value);
      var pct = ((r - lo) / (hi - lo)) * 100;
      s.style.setProperty('--p', pct + '%');

      var shrink = Math.sqrt(Math.max(1 - 1 / r, 1e-9));
      var ratio = 1 / shrink;

      if (outT) outT.textContent = ratio > 999 ? '> 999' : ratio.toFixed(ratio < 10 ? 2 : 0);
      if (outD) {
        var km = r * Rs;
        outD.textContent = km >= 1e8 ? (km / 1e8).toFixed(1) + ' 亿 km'
          : (km / 1e4).toFixed(0) + ' 万 km';
      }
      if (outV) outV.textContent = Math.sqrt(1 / (2 * r)).toFixed(3) + ' c';
      if (outR) outR.textContent = r.toFixed(2) + ' Rs';

      if (A()) A().setDilation(1 - (r - lo) / (hi - lo));
    }

    s.addEventListener('input', update);
    s.addEventListener('change', function () {
      if (A()) A().click();
    });
    update();
  }

  function initChirp() {
    var btn = document.getElementById('chirpBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (A()) A().chirp();
      btn.classList.add('is-playing');
      setTimeout(function () { btn.classList.remove('is-playing'); }, 340);
    });
  }

  function initChoices() {
    var items = document.querySelectorAll('.choice');
    if (!items.length) return;

    function sync() {
      Array.prototype.forEach.call(items, function (o) {
        o.setAttribute('aria-expanded', o.classList.contains('is-active') ? 'true' : 'false');
      });
    }

    Array.prototype.forEach.call(items, function (el) {
      el.addEventListener('click', function () {
        var wasActive = el.classList.contains('is-active');
        Array.prototype.forEach.call(items, function (o) { o.classList.remove('is-active'); });
        if (!wasActive) el.classList.add('is-active');   // 三选一：同时只开一张，再点自己则收起
        sync();
        if (A()) A().click();
      });
    });
    sync();
  }

  function initHeroParallax() {
    var stage = document.querySelector('.hero__stage');
    if (!stage || reduceMotion) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    var tx = 0, ty = 0, cx = 0, cy = 0, raf = null;

    function paint() {
      stage.style.setProperty('--mx', cx.toFixed(4));
      stage.style.setProperty('--my', cy.toFixed(4));
    }

    function frame() {
      cx += (tx - cx) * 0.07;
      cy += (ty - cy) * 0.07;
      if (Math.abs(tx - cx) < 0.0015 && Math.abs(ty - cy) < 0.0015) {
        cx = tx;
        cy = ty;
        paint();
        raf = null;
        return;
      }
      paint();
      raf = requestAnimationFrame(frame);
    }

    function move(e) {
      var nx = (e.clientX - window.innerWidth / 2) / (window.innerWidth / 2);
      var ny = (e.clientY - window.innerHeight / 2) / (window.innerHeight / 2);
      tx = -Math.max(-1, Math.min(1, nx));   // 反向：像镜头在动，而不是贴纸在飘
      ty = -Math.max(-1, Math.min(1, ny));
      if (!raf) raf = requestAnimationFrame(frame);
    }

    window.addEventListener('pointermove', move, { passive: true });
    cleanups.push(function () {
      window.removeEventListener('pointermove', move);
      if (raf) cancelAnimationFrame(raf);
      stage.style.removeProperty('--mx');
      stage.style.removeProperty('--my');
    });
  }

  /* 坠落页 · 潮汐力对比：视界处的差动加速度只取决于黑洞密度 */

  function initTidal() {
    var body = document.getElementById('tidalBody');
    var up = document.getElementById('tidalUp');
    var low = document.getElementById('tidalLow');
    var out = document.getElementById('tidalOut');
    var verdict = document.getElementById('tidalVerdict');
    var btns = document.querySelectorAll('.picks button');
    if (!body || !btns.length) return;

    var G = 6.6743e-11, C = 299792458, LEN = 2, G0 = 9.80665, MS = 1.98892e30;
    var TEAR = 100;                       // 跨越体长的差动加速度达到此量级即解体
    var SUP = {
      '-': '\u207b', '0': '\u2070', '1': '\u00b9', '2': '\u00b2', '3': '\u00b3',
      '4': '\u2074', '5': '\u2075', '6': '\u2076', '7': '\u2077', '8': '\u2078', '9': '\u2079'
    };

    function sup(n) {
      return String(n).split('').map(function (c) { return SUP[c] || c; }).join('');
    }

    function fmtG(v) {
      if (v >= 1e4 || v < 1e-2) {
        var e = Math.floor(Math.log(v) / Math.LN10);
        return (v / Math.pow(10, e)).toFixed(1) + ' \u00d7 10' + sup(e) + ' g';
      }
      if (v >= 100) return v.toFixed(0) + ' g';
      return String(Number(v.toPrecision(2))) + ' g';
    }

    function apply(M) {
      var m = M * MS;
      // 视界处跨越长度 LEN 的潮汐加速度：a = L·c⁶ / (4 G² M²)
      var a = (LEN * Math.pow(C, 6)) / (4 * G * G * m * m) / G0;

      var s = (Math.log(a) / Math.LN10 + 10.3) / 19.6;
      s = Math.max(0, Math.min(1, s));
      var ky = 1 + s * 1.15;

      body.style.transform = 'scale(' + (1 / ky).toFixed(3) + ',' + ky.toFixed(3) + ')';

      if (a > TEAR) {
        var gap = Math.min(12, 3.2 * Math.log(a / TEAR) / Math.LN10);
        up.style.transform = 'translateY(' + (-gap).toFixed(1) + 'px)';
        low.style.transform = 'translateY(' + gap.toFixed(1) + 'px)';
        body.classList.add('is-torn');
      } else {
        up.style.transform = 'translateY(0)';
        low.style.transform = 'translateY(0)';
        body.classList.remove('is-torn');
      }

      if (out) out.textContent = fmtG(a);

      // 潮汐加速度按 1/r³ 增长，由此反推解体半径
      var ratio = Math.pow(a / TEAR, 1 / 3);
      if (verdict) {
        if (ratio >= 1) {
          verdict.textContent = '解体点在视界之外：约 ' + Math.round(ratio) + ' Rs，距中心 ' +
            Math.round(ratio * 2.953 * M).toLocaleString('en-US') + ' km。';
        } else if (ratio < 1e-3) {
          verdict.textContent = '完好穿过视界；解体点在视界以内，已接近奇点。';
        } else {
          verdict.textContent = '完好穿过视界；解体点在视界以内，约 ' + ratio.toFixed(3) + ' Rs 处。';
        }
      }
    }

    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(btns, function (o) {
          var on = o === b;
          o.classList.toggle('is-active', on);
          o.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        apply(parseFloat(b.getAttribute('data-mass')));
        if (A()) A().click();
      });
    });

    var first = document.querySelector('.picks button.is-active') || btns[btns.length - 1];
    apply(parseFloat(first.getAttribute('data-mass')));
  }

  /* 未知页 · 越过视界：按所选立场决定回到主页时的状态
     lost → 信息被销毁；hologram → 信息被写在视界上；escape → 信息逃出
     按下先走一段共用的几何收缩，再按立场分叉，结束后整页替换 */

  function initCrossing() {
    var btn = document.getElementById('crossBtn');
    var sec = document.getElementById('crossing');
    if (!btn || !sec) return;

    var note = document.getElementById('crossNote');
    var noteText = note ? note.textContent : '';
    var noteTimer = null;
    var raf = 0;
    var locked = false;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var ENTER = reduce ? 420 : 1040;
    var EXIT = reduce ? 400 : 980;
    var TAIL = reduce ? 60 : 140;      // 让尾音与白闪走完再换页

    function say(msg) {
      if (!note) return;
      note.textContent = msg;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(function () { note.textContent = noteText; }, 2000);
    }

    /* 全屏过场画布 */
    var gate = (function () {
      var el = document.getElementById('gate');
      if (!el) {
        el = document.createElement('div');
        el.className = 'gate';
        el.id = 'gate';
        el.setAttribute('aria-hidden', 'true');
        document.body.appendChild(el);
      }
      var cv = el.querySelector('canvas');
      if (!cv) {
        cv = document.createElement('canvas');
        el.appendChild(cv);
      }
      return { el: el, cv: cv, ctx: cv.getContext('2d'), w: 0, h: 0, dpr: 0 };
    })();

    function fit() {
      var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      var w = window.innerWidth;
      var h = window.innerHeight;
      if (gate.w === w && gate.h === h && gate.dpr === dpr) return;
      gate.w = w;
      gate.h = h;
      gate.dpr = dpr;
      gate.cv.width = Math.round(w * dpr);
      gate.cv.height = Math.round(h * dpr);
      gate.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    var RAD = null;   // 逃逸射线的固定粒子场，只生成一次

    function shape(c, cx, cy, r, sides, rot, sx, sy, warp, time) {
      c.beginPath();
      for (var k = 0; k <= sides; k++) {
        var a = rot + (k / sides) * Math.PI * 2;
        var rr = r * (warp ? 1 + Math.sin(k * 2.3 + time * 0.005 + sides) * 0.055 * warp : 1);
        var x = cx + Math.cos(a) * rr * sx;
        var y = cy + Math.sin(a) * rr * sy;
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    }

    function draw(p, phase, pick, time) {
      fit();
      var c = gate.ctx;
      var w = gate.w;
      var h = gate.h;
      var cx = w / 2;
      var cy = h / 2;
      var S = Math.min(w, h) * 0.5;
      var mode = phase === 'enter' ? 'enter' : pick;
      var ease = phase === 'enter' ? 1 - Math.pow(1 - p, 3) : p;
      var col = mode === 'enter' ? '255,178,84'
        : mode === 'lost' ? '208,230,248'
        : mode === 'hologram' ? '127,211,230'
        : '255,228,196';
      var i, k;

      c.setTransform(gate.dpr, 0, 0, gate.dpr, 0, 0);
      c.fillStyle = '#05060a';
      c.fillRect(0, 0, w, h);

      // 中心极淡的光，逃生时随着膨胀散开
      var glowR = S * (mode === 'escape' ? 1.0 + 2.4 * p * p : 1.4);
      var glowA = mode === 'enter' ? 0.12 * p
        : mode === 'escape' ? 0.1 + 0.34 * p * p
        : 0.12 * (1 - p * 0.55);
      var gd = c.createRadialGradient(cx, cy, 0, cx, cy, glowR);
      gd.addColorStop(0, 'rgba(' + col + ',' + glowA.toFixed(3) + ')');
      gd.addColorStop(1, 'rgba(5,6,10,0)');
      c.fillStyle = gd;
      c.fillRect(0, 0, w, h);

      var N = 8;
      for (i = 0; i < N; i++) {
        var sides = 3 + i;
        var base = S * (0.17 + i * 0.088);
        var rot = i * 0.46;
        var scale;
        var alpha;
        var sx = 1;
        var sy = 1;
        var warp = 0;

        if (mode === 'enter') {
          scale = 1.9 - 0.9 * ease;
          alpha = 0.06 + 0.5 * ease;
          rot += ease * (i % 2 ? -1.15 : 1.15);
        } else if (mode === 'lost') {
          scale = 1 - 0.22 * p;
          alpha = 0.58 * (1 - p * p);
          warp = p * 1.6;
          rot += p * 0.35;
          sy = 1 + Math.sin(i * 1.9 + p * 7) * 0.06 * p;
        } else if (mode === 'hologram') {
          scale = 1 + 0.5 * p;
          alpha = 0.6 * (1 - p * 0.82);
          sx = 1 + 0.4 * p;
          sy = 1 - 0.9 * p;
          rot += p * 0.2;
        } else {
          scale = 1 + 4.4 * p * p;
          alpha = 0.6 * Math.pow(1 - p, 2.2);
          rot += p * 2.1;
        }

        c.lineWidth = 1 + (1 - p) * 0.7;
        c.strokeStyle = 'rgba(' + col + ',' + alpha.toFixed(3) + ')';
        shape(c, cx, cy, base * scale, sides, rot, sx, sy, warp, time);
        c.stroke();

        if (mode === 'enter' || mode === 'escape') {
          c.fillStyle = 'rgba(' + col + ',' + (alpha * 0.85).toFixed(3) + ')';
          for (k = 0; k < sides; k++) {
            var a = rot + (k / sides) * Math.PI * 2;
            var rr = base * scale;
            c.beginPath();
            c.arc(cx + Math.cos(a) * rr * sx, cy + Math.sin(a) * rr * sy, 1.3 + i * 0.12, 0, Math.PI * 2);
            c.fill();
          }
        }
      }

      // 全息：层被压成平面，横向网格把它摊开
      if (mode === 'hologram' && p > 0.12) {
        var q = (p - 0.12) / 0.88;
        c.strokeStyle = 'rgba(' + col + ',' + (0.3 * (1 - q * 0.55)).toFixed(3) + ')';
        c.lineWidth = 1;
        for (k = 0; k < 17; k++) {
          var yy = cy + (k - 8) * S * 0.095 * (1 - 0.12 * q);
          c.beginPath();
          c.moveTo(cx - S * 1.25, yy);
          c.lineTo(cx + S * 1.25, yy);
          c.stroke();
        }
      }

      // 销毁：信号被横向切开
      if (mode === 'lost' && p > 0.3) {
        var tq = (p - 0.3) / 0.7;
        for (k = 0; k < 9; k++) {
          var yy2 = h * (0.06 + ((k * 0.117 + 0.05) % 0.88));
          var bh = (2 + (k % 3) * 5) * (0.4 + tq);
          c.fillStyle = 'rgba(5,6,10,' + (0.32 + 0.5 * tq).toFixed(3) + ')';
          c.fillRect(0, yy2, w, bh);
        }
      }

      // 逃逸：光从中心铺开，边缘始终比中央暗；最后一刻回落到半亮，
      // 换页时不是从一片死白里掉进黑屏
      if (mode === 'escape' && p > 0.6) {
        var bq = (p - 0.6) / 0.4;
        var diag = Math.sqrt(w * w + h * h) * 0.5;
        var B = diag * (0.28 + 0.64 * bq);
        var kk = Math.pow(bq, 0.55);

        var bg = c.createRadialGradient(cx, cy, 0, cx, cy, B);
        bg.addColorStop(0, 'rgba(255,250,240,' + (0.92 * kk).toFixed(3) + ')');
        bg.addColorStop(0.3, 'rgba(255,236,201,' + (0.62 * kk).toFixed(3) + ')');
        bg.addColorStop(0.62, 'rgba(255,212,155,' + (0.26 * kk).toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(255,170,88,0)');
        c.fillStyle = bg;
        c.fillRect(0, 0, w, h);
      }

      // 逃逸：结构被推出画面，随后是射线与冲击环
      if (mode === 'escape') {
        if (!RAD) {
          RAD = [];
          var sd = 20261211;
          var rnd = function () {
            sd = (sd * 1103515245 + 12345) % 2147483648;
            return sd / 2147483648;
          };
          for (k = 0; k < 126; k++) {
            RAD.push({
              a: rnd() * Math.PI * 2,
              wv: k % 3,                        // 三波错峰出发，后半段一直有新射线
              dl: rnd(),                        // 同波内的微差，只错开一点点
              sp: 0.8 + rnd() * 0.46,           // 速度差收窄，头部才排得成一圈
              len: 0.8 + rnd() * 1.3,
              wd: 0.5 + rnd() * 1.2
            });
          }
        }

        // 冲击环：四圈依次追出去
        for (k = 0; k < 4; k++) {
          var rq = (p - k * 0.085) / 0.72;
          if (rq <= 0 || rq >= 1) continue;
          c.beginPath();
          c.arc(cx, cy, S * (0.05 + rq * 2.7), 0, Math.PI * 2);
          c.strokeStyle = 'rgba(' + col + ',' + (0.3 * Math.pow(1 - rq, 2.6)).toFixed(3) + ')';
          c.lineWidth = 0.6 + 2.6 * (1 - rq);
          c.stroke();
        }

        // 射线：粒子沿各自方向加速离开，尾巴分三段收细，像被甩出去的尾迹
        var rs = S * 0.06;
        for (i = 0; i < RAD.length; i++) {
          var pt = RAD[i];
          /* 三波分别在 p≈0.16 / 0.40 / 0.64 起跑，一波追一波 */
          var tp = (p - 0.16 - pt.wv * 0.24 - pt.dl * 0.07) / 0.54;
          if (tp <= 0) continue;
          if (tp > 1) tp = 1;

          var head = rs + (S * 2.9 * pt.sp - rs) * (0.14 * tp + 0.86 * tp * tp);
          var tail = S * 0.21 * pt.len * (0.6 + tp);
          var ca = Math.cos(pt.a);
          var sa = Math.sin(pt.a);
          var al = 0.52 * Math.pow(1 - tp, 0.95) + 0.035;

          for (k = 0; k < 3; k++) {
            var u0 = k / 3;
            var u1 = (k + 1) / 3;
            var d0 = head - tail * (1 - u0);
            var d1 = head - tail * (1 - u1);
            c.strokeStyle = 'rgba(255,251,240,' + (al * (0.22 + 0.78 * u1)).toFixed(3) + ')';
            c.lineWidth = pt.wd * (0.3 + 1.0 * u1);
            c.beginPath();
            c.moveTo(cx + ca * d0, cy + sa * d0);
            c.lineTo(cx + ca * d1, cy + sa * d1);
            c.stroke();
          }

          if (tp < 0.94) {
            c.fillStyle = 'rgba(255,252,244,' + (0.55 * Math.pow(1 - tp, 0.8)).toFixed(3) + ')';
            c.beginPath();
            c.arc(cx + ca * head, cy + sa * head, pt.wd * 0.72, 0, Math.PI * 2);
            c.fill();
          }
        }
      }

      // 中心核
      var core = mode === 'escape'
        ? S * 0.1 * (1 + 2.6 * p)
        : mode === 'enter'
          ? S * 0.1 * (1.25 - 0.25 * ease)
          : S * 0.1 * (1 - 0.7 * p);
      c.beginPath();
      c.arc(cx, cy, Math.max(0.6, core), 0, Math.PI * 2);
      var coreA = mode === 'enter' ? 0.5
        : mode === 'escape' ? 0.6 * Math.pow(1 - p, 1.4)
        : 0.7 * (1 - p * 0.5);
      c.strokeStyle = 'rgba(' + col + ',' + coreA.toFixed(3) + ')';
      c.lineWidth = 1.2;
      c.stroke();

      // 收尾：销毁与全息是硬切白场
      if (mode === 'lost' || mode === 'hologram') {
        if (p > 0.84) {
          var f = (p - 0.84) / 0.16;
          c.fillStyle = 'rgba(' + (mode === 'lost' ? '212,232,246' : '150,225,240') + ',' + (0.85 * f).toFixed(3) + ')';
          c.fillRect(0, 0, w, h);
        }
      }
    }

    function jump(pick) {
      var state = pick === 'escape' ? 'escaped' : pick === 'hologram' ? 'hologram' : 'broken';
      try { sessionStorage.setItem('eh.state', state); } catch (e) {}
      location.replace('index.html#' + state);
    }

    function begin(pick) {
      if (locked) return;
      locked = true;
      sec.classList.add('is-armed');
      document.documentElement.classList.add('is-crossing');
      fit();
      gate.el.classList.add('is-on');
      if (A()) A().gate('enter');

      /* 逃逸要等射线一层层追出去，后段比另外两种略长 */
      var exitDur = pick === 'escape' ? (reduce ? 420 : 1140) : EXIT;

      var t0 = performance.now();
      var lastTick = -1;
      var exitCued = false;

      function frame(now) {
        var el = now - t0;

        if (el < ENTER) {
          draw(el / ENTER, 'enter', pick, now);
          var ti = Math.floor((el / ENTER) * 8);
          if (ti > lastTick && ti < 8) {
            lastTick = ti;
            if (A() && A().gateTick) A().gateTick(ti);
          }
        } else {
          var p = Math.min(1, (el - ENTER) / exitDur);
          if (!exitCued) {
            exitCued = true;
            if (A()) A().gate('exit', pick);
          }
          draw(p, 'exit', pick, now);
        }

        if (el >= ENTER + exitDur + TAIL) {
          jump(pick);
          return;
        }
        raf = requestAnimationFrame(frame);
      }

      raf = requestAnimationFrame(frame);
    }

    btn.addEventListener('click', function () {
      if (locked) return;

      var picked = document.querySelector('.choice.is-active');
      if (!picked) {
        sec.classList.remove('is-denied');
        void sec.offsetWidth;
        sec.classList.add('is-denied');
        if (A()) A().click();
        say('先在上方选一个立场。');
        return;
      }

      var pick = picked.getAttribute('data-pick') || 'lost';
      document.dispatchEvent(new CustomEvent('eh:cross', { detail: { pick: pick } }));
      begin(pick);
    });

    cleanups.push(function () {
      clearTimeout(noteTimer);
      if (raf) cancelAnimationFrame(raf);
      document.documentElement.classList.remove('is-crossing');
      gate.el.classList.remove('is-on');
    });
  }

  /* 主页的三种结局：?state=broken / hologram / escaped（也接受 #hash） */

  function initState() {
    var root = document.documentElement;

    if (currentPage() !== 'index') return;

    var broken = root.classList.contains('is-broken');
    var ended = broken || root.classList.contains('is-hologram') ||
                root.classList.contains('is-escaped');

    // 三种结局都是终点：首页不再有任何通往子页面的出口，键盘也走不掉
    if (ended) {
      document.body.classList.add('is-ended');
      Array.prototype.forEach.call(document.querySelectorAll('a'), function (a) {
        a.removeAttribute('href');
        a.setAttribute('tabindex', '-1');
        a.setAttribute('aria-disabled', 'true');
        a.classList.add('is-dead');
      });
    }

    if (broken) {
      document.title = '信息已损毁';

      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      var nodes = [];
      while (walker.nextNode()) {
        var n = walker.currentNode;
        if (!n.nodeValue || !n.nodeValue.trim()) continue;
        var p = n.parentNode;
        if (!p) continue;
        if (p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE' || p.nodeName === 'NOSCRIPT') continue;
        if (p.closest && (p.closest('svg') || p.closest('.v-dead') || p.closest('.ending'))) continue;
        nodes.push(n);
      }

      nodes.forEach(function (n) {
        n.nodeValue = n.nodeValue.replace(/[^\s]/g, '口');   // 保留空白，版式不塌
        n.parentNode.classList.add('corrupt');
        var host = n.parentNode;
        host.style.setProperty('--gl', (Math.random() * 9).toFixed(2) + 's');
        host.style.setProperty('--gd', (8 + Math.random() * 6).toFixed(2) + 's');
      });
      return;
    }

    if (root.classList.contains('is-escaped')) {
      document.title = '“你”以信息态逃出 · 事件视界';
    }

    if (root.classList.contains('is-hologram')) {
      document.title = '“你”被写在了视界上 · 事件视界';
    }
  }

  /* 看见页 · 干涉台：六站点任选两点构成一条基线，条纹间距 λ/B；
     叠加全部基线得到合成波束，旁瓣来自 uv 采样的空缺 */

  function initVLBI() {
    var svg = document.getElementById('vlbiMap');
    var cv = document.getElementById('vlbiCanvas');
    if (!svg || !cv) return;

    var NS = 'http://www.w3.org/2000/svg';
    var CX = 200, CY = 200, RADIUS = 150, LON0 = -45;
    var LAM = 1.3e-3;                  // 波长，米
    var FOV = 120e-6;                  // 视场直径，角秒
    var FOVR = FOV / 206264.806;       // 转弧度
    var DEG = Math.PI / 180, TAU = Math.PI * 2;
    var EARTH = 6371;                  // km

    // 2017 年 EHT 的八台望远镜、六座站点：ALMA 与 APEX 同址，JCMT 与 SMA 同址
    var SITES = [
      { name: 'SPT',  note: '南极望远镜',     lat: -89.99, lon: -90,     lx: 0,   ly: 24, anchor: 'middle' },
      { name: 'ALMA', note: 'ALMA 与 APEX',   lat: -23.03, lon: -67.75,  lx: 0,   ly: -14, anchor: 'middle' },
      { name: 'LMT',  note: '大毫米波望远镜',  lat: 18.98,  lon: -97.31,  lx: -13, ly: -3, anchor: 'end' },
      { name: 'SMT',  note: '亚毫米波望远镜',  lat: 31.96,  lon: -109.89, lx: -13, ly: 12, anchor: 'end' },
      { name: 'JCMT', note: 'JCMT 与 SMA',    lat: 19.82,  lon: -155.47, lx: 4,   ly: 21, anchor: 'start' },
      { name: 'IRAM', note: 'IRAM 30 米',     lat: 37.07,  lon: -3.39,   lx: 13,  ly: 4,  anchor: 'start' }
    ];

    function make(tag, attrs, cls) {
      var el = document.createElementNS(NS, tag);
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) el.setAttribute(k, attrs[k]);
      }
      if (cls) el.setAttribute('class', cls);
      return el;
    }

    // 以南极为中心的等距方位投影：方位角等于经度差，半径正比于余纬
    function proj(lat, lon) {
      var rho = RADIUS * (90 + lat) / 180;
      var th = (lon - LON0) * DEG;
      return [CX + rho * Math.sin(th), CY - rho * Math.cos(th)];
    }

    var pos = SITES.map(function (s) { return proj(s.lat, s.lon); });

    /* ------------------------------------------------ 底图 */

    (function base() {
      var defs = make('defs', {});
      var grad = make('radialGradient', { id: 'vlbiFill', cx: '50%', cy: '50%', r: '50%' });
      grad.appendChild(make('stop', { offset: '0%', 'stop-color': '#ffb454', 'stop-opacity': '0.09' }));
      grad.appendChild(make('stop', { offset: '55%', 'stop-color': '#ffb454', 'stop-opacity': '0.035' }));
      grad.appendChild(make('stop', { offset: '100%', 'stop-color': '#ffb454', 'stop-opacity': '0' }));
      defs.appendChild(grad);
      svg.appendChild(defs);

      // 球面底纹先铺，网格线压在上面
      svg.appendChild(make('circle', { cx: CX, cy: CY, r: RADIUS }, 'vlbi__globe'));

      [55, 30, 0, -30, -60].forEach(function (lat) {
        var rho = RADIUS * (90 + lat) / 180;
        svg.appendChild(make('circle', { cx: CX, cy: CY, r: rho }, 'vlbi__lat'));
      });

      for (var a = 0; a < 360; a += 45) {
        var t = a * DEG;
        svg.appendChild(make('line', {
          x1: CX, y1: CY,
          x2: CX + RADIUS * Math.sin(t), y2: CY - RADIUS * Math.cos(t)
        }, 'vlbi__lon'));
      }
    })();

    /* ------------------------------------------------ 基线与站点 */

    var linkG = make('g', {});
    var dotG = make('g', {});
    svg.appendChild(linkG);
    svg.appendChild(dotG);

    var pairs = [];
    var siteGs = [];

    (function build() {
      for (var i = 0; i < SITES.length; i++) {
        for (var j = i + 1; j < SITES.length; j++) {
          var a = SITES[i], b = SITES[j];
          var pa = a.lat * DEG, pb = b.lat * DEG;
          var cosd = Math.sin(pa) * Math.sin(pb) +
            Math.cos(pa) * Math.cos(pb) * Math.cos((b.lon - a.lon) * DEG);
          var ang = Math.acos(Math.max(-1, Math.min(1, cosd)));
          var km = 2 * EARTH * Math.sin(ang / 2);

          var dx = pos[j][0] - pos[i][0];
          var dy = pos[j][1] - pos[i][1];
          var d = Math.sqrt(dx * dx + dy * dy) || 1;

          var ln = make('line', {
            x1: pos[i][0].toFixed(1), y1: pos[i][1].toFixed(1),
            x2: pos[j][0].toFixed(1), y2: pos[j][1].toFixed(1)
          }, 'vlbi__link');
          linkG.appendChild(ln);

          pairs.push({
            a: i, b: j, km: km, el: ln,
            k: FOVR * km * 1000 / LAM,     // 视场内的条纹周期数
            ux: dx / d, uy: dy / d          // 条纹方向垂直于这条连线
          });
        }
      }

      SITES.forEach(function (s, i) {
        var p = pos[i];
        var g = make('g', {
          tabindex: '0',
          role: 'button',
          'aria-label': s.name + '，' + s.note + '：选为基线端点'
        }, 'vlbi__site');
        g.appendChild(make('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: '10' }, 'halo'));
        g.appendChild(make('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: '3.4' }, 'dot'));
        var lbl = make('text', {
          x: (p[0] + s.lx).toFixed(1),
          y: (p[1] + s.ly).toFixed(1),
          dy: '0.35em',
          'text-anchor': s.anchor
        }, 'lbl');
        lbl.textContent = s.name;
        g.appendChild(lbl);

        g.addEventListener('click', function () { pick(i); });
        g.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            pick(i);
          }
        });

        dotG.appendChild(g);
        siteGs.push(g);
      });
    })();

    /* ------------------------------------------------ 条纹画布 */

    var N = 280, half = N / 2, total = N * N;
    cv.width = N;
    cv.height = N;
    var cctx = cv.getContext('2d');
    var img = cctx.createImageData(N, N);
    var px = img.data;
    var bufRe = new Float32Array(total);
    var bufIm = new Float32Array(total);
    var EDGE = new Float32Array(total);

    (function prep() {
      for (var y = 0; y < N; y++) {
        var ny = (y + 0.5) / half - 1;
        for (var x = 0; x < N; x++) {
          var nx = (x + 0.5) / half - 1;
          var rr = Math.sqrt(nx * nx + ny * ny);
          EDGE[y * N + x] = rr > 0.88 ? Math.max(0, 1 - (rr - 0.88) / 0.12) : 1;
        }
      }
    })();

    function tint(q, t, alpha) {
      var r, g, b;
      if (t < 0.50) {
        var u = t / 0.50;
        r = 4 + 116 * u * u; g = 6 + 44 * u * u; b = 12 - 8 * u;
      } else if (t < 0.82) {
        var u2 = (t - 0.50) / 0.32;
        r = 120 + 135 * u2; g = 50 + 118 * u2 * u2; b = 4 + 66 * u2;
      } else {
        var u3 = (t - 0.82) / 0.18;
        r = 255; g = 168 + 78 * u3; b = 70 + 160 * u3;
      }
      px[q] = r; px[q + 1] = g; px[q + 2] = b; px[q + 3] = alpha;
    }

    function flush() {
      cctx.putImageData(img, 0, 0);
      cctx.beginPath();
      cctx.arc(half, half, half - 0.6, 0, TAU);
      cctx.strokeStyle = 'rgba(233,230,224,0.16)';
      cctx.lineWidth = 1;
      cctx.stroke();
    }

    function blank() {
      px.fill(0);
      flush();
    }

    function paintPair(p) {
      var k = p.k, ux = p.ux, uy = p.uy;
      for (var y = 0; y < N; y++) {
        var ny = (y + 0.5) / half - 1;
        for (var x = 0; x < N; x++) {
          var i = y * N + x, q = i << 2, e = EDGE[i];
          if (e <= 0) { px[q + 3] = 0; continue; }
          var nx = (x + 0.5) / half - 1;
          var v = 0.5 + 0.5 * Math.cos(Math.PI * k * (nx * ux + ny * uy));
          tint(q, Math.pow(v, 0.85), (e * 255) | 0);
        }
      }
      flush();
    }

    function accumPair(p) {
      var k = p.k, ux = p.ux, uy = p.uy;
      for (var y = 0; y < N; y++) {
        var ny = (y + 0.5) / half - 1;
        for (var x = 0; x < N; x++) {
          var i = y * N + x;
          if (EDGE[i] <= 0) continue;
          var nx = (x + 0.5) / half - 1;
          var ph = Math.PI * k * (nx * ux + ny * uy);
          bufRe[i] += Math.cos(ph);
          bufIm[i] += Math.sin(ph);
        }
      }
    }

    function paintAccum() {
      var i, re, im, m2, max = 0;
      for (i = 0; i < total; i++) {
        re = bufRe[i]; im = bufIm[i];
        m2 = re * re + im * im;
        if (m2 > max) max = m2;
      }
      if (max <= 0) max = 1;
      for (i = 0; i < total; i++) {
        var q = i << 2, e = EDGE[i];
        if (e <= 0) { px[q + 3] = 0; continue; }
        re = bufRe[i]; im = bufIm[i];
        tint(q, Math.pow((re * re + im * im) / max, 0.9), (e * 255) | 0);
      }
      flush();
    }

    /* ------------------------------------------------ 状态 */

    var sel = [];
    var mode = 'idle';
    var timer = null;

    var baseEl = document.getElementById('vlbiBase');
    var resEl = document.getElementById('vlbiRes');
    var cntEl = document.getElementById('vlbiCount');
    var noteEl = document.getElementById('vlbiNote');
    var viewCap = document.getElementById('vlbiViewCap');
    var allBtn = document.getElementById('vlbiAll');
    var resetBtn = document.getElementById('vlbiReset');

    function fmtKm(km) { return Math.round(km).toLocaleString('en-US') + ' km'; }

    function fmtRes(km) {
      var uas = LAM / (km * 1000) * 206264.806 * 1e6;
      return uas.toFixed(uas >= 100 ? 0 : 1) + ' μas';
    }

    function findPair(a, b) {
      for (var i = 0; i < pairs.length; i++) {
        if ((pairs[i].a === a && pairs[i].b === b) || (pairs[i].a === b && pairs[i].b === a)) return pairs[i];
      }
      return pairs[0];
    }

    function render() {
      siteGs.forEach(function (g, i) {
        g.classList.toggle('is-on', sel.indexOf(i) >= 0);
      });
      pairs.forEach(function (p) {
        var on = mode === 'all';
        if (!on && sel.length === 2) {
          on = (p.a === sel[0] && p.b === sel[1]) || (p.a === sel[1] && p.b === sel[0]);
        }
        p.el.classList.toggle('is-on', on);
        p.el.classList.toggle('is-ghost', mode === 'all');
      });
      if (allBtn) allBtn.classList.toggle('is-active', mode === 'all');
    }

    function idle() {
      blank();
      baseEl.textContent = '—';
      resEl.textContent = '—';
      cntEl.textContent = '0 / 15';
      viewCap.textContent = '视场 120 μas';
      cv.setAttribute('aria-label', '尚未选择基线');
      noteEl.textContent = sel.length === 1
        ? '已选 ' + SITES[sel[0]].name + '，再选一个站点。'
        : '点击两个站点，构成一条基线。';
    }

    function update() {
      render();
      if (sel.length === 2) {
        var p = findPair(sel[0], sel[1]);
        paintPair(p);
        baseEl.textContent = fmtKm(p.km);
        resEl.textContent = fmtRes(p.km);
        cntEl.textContent = '1 / 15';
        viewCap.textContent = '视场 120 μas · ' + p.k.toFixed(1) + ' 个周期';
        noteEl.textContent = '基线 ' + SITES[sel[0]].name + ' — ' + SITES[sel[1]].name +
          '：条纹间距 ' + fmtRes(p.km) + '，方向垂直于这条基线。';
        cv.setAttribute('aria-label', '间距 ' + fmtRes(p.km) + ' 的平行干涉条纹');
      } else {
        idle();
      }
    }

    function pick(i) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (mode === 'all') { mode = 'idle'; sel = []; }
      var at = sel.indexOf(i);
      if (at >= 0) {
        sel.splice(at, 1);
      } else {
        if (sel.length >= 2) sel = [];
        sel.push(i);
      }
      update();
      if (A()) A().click();
    }

    function playAll() {
      if (timer) { clearTimeout(timer); timer = null; }
      mode = 'all';
      sel = [];
      render();
      bufRe.fill(0);
      bufIm.fill(0);

      var maxKm = 0;
      pairs.forEach(function (p) { if (p.km > maxKm) maxKm = p.km; });

      var i = 0;

      function step() {
        if (i >= pairs.length) {
          baseEl.textContent = fmtKm(maxKm);
          resEl.textContent = fmtRes(maxKm);
          cntEl.textContent = '15 / 15';
          viewCap.textContent = '合成波束 · 主瓣 ' + fmtRes(maxKm);
          cv.setAttribute('aria-label', '十五条基线叠加后的合成波束，中心为一段弧形主瓣');
          noteEl.textContent = '十五条基线同时叠加。亮斑收窄成一个主瓣，外围的旁瓣来自采样空缺——真实的图像重建要处理的，正是这些旁瓣。';
          if (A()) A().click();
          timer = null;
          return;
        }
        accumPair(pairs[i++]);
        if (i > 1) paintAccum();
        baseEl.textContent = fmtKm(pairs[i - 1].km);
        resEl.textContent = fmtRes(pairs[i - 1].km);
        cntEl.textContent = i + ' / 15';
        timer = setTimeout(step, reduceMotion ? 0 : 68);
      }

      if (reduceMotion) {
        for (var n = 0; n < pairs.length; n++) accumPair(pairs[n]);
        paintAccum();
        i = pairs.length;
        step();
      } else {
        blank();
        step();
      }
    }

    function reset() {
      if (timer) { clearTimeout(timer); timer = null; }
      mode = 'idle';
      sel = [];
      bufRe.fill(0);
      bufIm.fill(0);
      update();
      if (A()) A().click();
    }

    if (allBtn) allBtn.addEventListener('click', playAll);
    if (resetBtn) resetBtn.addEventListener('click', reset);

    update();

    cleanups.push(function () {
      if (timer) clearTimeout(timer);
      timer = null;
    });
  }

  function initPage() {
    runCleanups();
    var page = currentPage();
    var a = A();
    if (a) {
      a.setPage(page);
      if (page !== 'gravity') a.setDilation(0);
      a.setLayer(page === 'anatomy' ? 'horizon' : null);
    }
    initReveal();
    initHeroParallax();
    initAnatomy();
    initGrid();
    initDilation();
    initChirp();
    initChoices();
    initTidal();
    initCrossing();
    initVLBI();
    initState();
    onScroll();
  }

  /* ------------------------------------------------ 软导航 */

  function isInternalLink(a) {
    var href = a.getAttribute('href');
    if (!href) return false;
    if (a.target === '_blank' || a.hasAttribute('download')) return false;
    if (/^(https?:|\/\/|mailto:|tel:|#)/i.test(href)) return false;
    return /\.html(#.*)?$/i.test(href);
  }

  function initRouter() {
    if (location.protocol === 'file:') {
      document.addEventListener('click', function (e) {
        var a = e.target.closest ? e.target.closest('a') : null;
        if (!a || !isInternalLink(a)) return;
        if (A() && A().isOn()) A().transition(directionTo(a.getAttribute('href')));
      });
      return;
    }

    var cover = document.createElement('div');
    cover.className = 'nav-cover';
    document.body.appendChild(cover);

    function load(target, replace) {
      fetch(target, { credentials: 'same-origin' })
        .then(function (r) {
          if (!r.ok) throw new Error('http');
          return r.text();
        })
        .then(function (html) {
          var doc = new DOMParser().parseFromString(html, 'text/html');
          var nm = doc.querySelector('main');
          var cur = document.querySelector('main');
          if (!nm || !cur) throw new Error('dom');
          var p = doc.body.getAttribute('data-page') || keyOf(target);

          document.title = doc.title;
          document.body.setAttribute('data-page', p);
          cur.replaceWith(nm);

          Array.prototype.forEach.call(document.querySelectorAll('.nav a'), function (x) {
            x.classList.toggle('is-current', keyOf(x.getAttribute('href')) === p);
          });

          if (replace) history.replaceState({ p: p }, '', target);
          else history.pushState({ p: p }, '', target);

          window.scrollTo(0, 0);
          initPage();
          requestAnimationFrame(function () { cover.classList.remove('is-on'); });
        })
        .catch(function () {
          location.href = target;
        });
    }

    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a') : null;
      if (!a || !isInternalLink(a)) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();

      var href = a.getAttribute('href');
      if (keyOf(href) === currentPage()) { e.preventDefault(); return; }
      if (A() && A().isOn()) A().transition(directionTo(href));

      cover.classList.add('is-on');
      var target = href.split('#')[0];
      setTimeout(function () { load(target, false); }, 240);
    });

    window.addEventListener('popstate', function () {
      if (A() && A().isOn()) A().transition(directionTo(location.pathname));
      cover.classList.add('is-on');
      setTimeout(function () {
        load(location.pathname + location.search, true);
      }, 200);
    });
  }

  /* ------------------------------------------------ 启动 */

  initRouter();
  initPage();

})();
