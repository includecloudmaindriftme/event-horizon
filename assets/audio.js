/* 事件视界 — 声音引擎
   全部由 Web Audio 实时合成，无任何音频文件。
   四层结构：环境层（常驻）/ 事件层（交互）/ 叙事层（随状态）/ 混响总线 */

(function () {
  'use strict';

  var ACX = window.AudioContext || window.webkitAudioContext;
  if (!ACX) return;

  var LS_KEY = 'eh.sound';
  var MASTER = 0.35;

  // 环境基频与拍频比。基频取得比人声低很多、拍频周期约 14 秒，
  // 这样听到的是"缓慢起伏的空间"，而不是有节律的马达声。
  var AMB_F = 43.65;
  var BEAT_R = 1.0016;
  var AMB_LVL = 0.135;

  // 失真音的间隔（毫秒）。想更疏就调大：24000 + Math.random() * 34000 是原定的稀疏节奏
  var DIST_GAP = 15000;

  var ctx = null;
  var built = false;
  var on = false;
  var page = 'index';
  var ambBase = 0.9;

  var master, comp, rev, fxBus, fxRev, distBus, distLP;
  var ambPre, ambLP, ambGain, ambWet, noiseBP;
  var layerGain, layerNodes = [];
  var chirpOut;
  var drone = [];
  var noiseOnlyBuf = null;

  var clickLock = -1;
  var dTimer = null;
  var sTimer = null;
  var wantDilation = 0;
  var wantLayer = null;
  var subMode = false;
  var lastDilAt = 0;
  var dilTimer = null;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function now() { return ctx ? ctx.currentTime : 0; }

  /* ---------------------------------------------------------- 素材生成 */

  function noiseBuffer(sec) {
    var len = Math.floor(ctx.sampleRate * sec);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (var i = 0; i < len; i++) {
      var w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }

  function impulse(sec, decay) {
    var len = Math.floor(ctx.sampleRate * sec);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < len; i++) {
        var t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  // 正负半周不对称的软削波：负半周压得少一点，波形因此失去对称，
  // 才会长出偶次谐波——听感从"过载"变成"破"。零输入恒为零，不引入直流。
  function driveCurve(drive) {
    var n = 4096, curve = new Float32Array(n), peak = 0, i, x, y;
    for (i = 0; i < n; i++) {
      x = (i * 2) / n - 1;
      y = x >= 0 ? Math.tanh(x * drive) : Math.tanh(x * drive * 0.55);
      curve[i] = y;
      if (Math.abs(y) > peak) peak = Math.abs(y);
    }
    for (i = 0; i < n; i++) curve[i] = curve[i] / (peak || 1);
    return curve;
  }

  // 幅度量化：数字味的那层颗粒
  function crushCurve(levels) {
    var n = 2048, curve = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      curve[i] = Math.round(x * levels) / levels;
    }
    return curve;
  }

  /* ---------------------------------------------------------- 建图 */

  function build() {
    if (built) return;
    ctx = new ACX();
    built = true;
    noiseOnlyBuf = noiseBuffer(4);

    master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.25;
    comp.connect(master);

    rev = ctx.createConvolver();
    rev.buffer = impulse(5.5, 3.2);
    rev.connect(comp);

    fxBus = ctx.createGain();
    fxBus.gain.value = 1;
    fxBus.connect(comp);
    fxRev = ctx.createGain();
    fxRev.gain.value = 0.32;
    fxBus.connect(fxRev);
    fxRev.connect(rev);

    distLP = ctx.createBiquadFilter();
    distLP.type = 'lowpass';
    distLP.frequency.value = 4200;
    distLP.Q.value = 0.7;
    distLP.connect(comp);
    distBus = ctx.createGain();
    distBus.gain.value = 0.9;
    distBus.connect(distLP);

    // 短回声 + 反馈：失真的刺耳被拖成尾巴，才像电音而不是一声"嘟"
    var dl = ctx.createDelay(1.5);
    dl.delayTime.value = 0.19;
    var dlFB = ctx.createGain();
    dlFB.gain.value = 0.18;
    var dlLP = ctx.createBiquadFilter();
    dlLP.type = 'lowpass';
    dlLP.frequency.value = 1600;
    var dlWet = ctx.createGain();
    dlWet.gain.value = 0.4;
    distBus.connect(dl);
    dl.connect(dlLP);
    dlLP.connect(dlFB);
    dlFB.connect(dl);
    dlLP.connect(dlWet);
    dlWet.connect(distLP);

    chirpOut = ctx.createGain();
    chirpOut.gain.value = 0.55;
    chirpOut.connect(ctx.destination);

    ambPre = ctx.createGain();
    ambPre.gain.value = 1;
    ambLP = ctx.createBiquadFilter();
    ambLP.type = 'lowpass';
    ambLP.frequency.value = 4000;
    ambLP.Q.value = 0.7;
    ambGain = ctx.createGain();
    ambGain.gain.value = 0.9;
    ambWet = ctx.createGain();
    ambWet.gain.value = 0.32;

    ambPre.connect(ambLP);
    ambLP.connect(ambGain);
    ambGain.connect(comp);
    ambGain.connect(ambWet);
    ambWet.connect(rev);

    function sine(freq, level) {
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      var g = ctx.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(ambPre);
      o.start();
      return { o: o, g: g };
    }

    drone.push(sine(AMB_F, AMB_LVL), sine(AMB_F * BEAT_R, AMB_LVL), sine(AMB_F * 2, 0.018));

    // 极慢的随机音高漂移：让低频永远不落在某个固定的"转速"上
    [[0, 0.011, 0.26], [1, 0.017, 0.21]].forEach(function (c) {
      var l = ctx.createOscillator();
      l.type = 'sine';
      l.frequency.value = c[1];
      var lg = ctx.createGain();
      lg.gain.value = c[2];
      l.connect(lg);
      lg.connect(drone[c[0]].o.frequency);
      l.start();
    });

    var src = ctx.createBufferSource();
    src.buffer = noiseOnlyBuf;
    src.loop = true;
    noiseBP = ctx.createBiquadFilter();
    noiseBP.type = 'bandpass';
    noiseBP.frequency.value = 900;
    noiseBP.Q.value = 0.55;
    var ng = ctx.createGain();
    ng.gain.value = 0.11;
    src.connect(noiseBP);
    noiseBP.connect(ng);
    src.start();

    // 极缓慢的左右漂移：车厢是窄的，宇宙是宽的
    function pan(node, rate, depth, invert) {
      if (!ctx.createStereoPanner) {
        node.connect(ambPre);
        return;
      }
      var p = ctx.createStereoPanner();
      p.pan.value = invert ? -depth : depth;
      var pl = ctx.createOscillator();
      pl.type = 'sine';
      pl.frequency.value = rate;
      var pg = ctx.createGain();
      pg.gain.value = depth;
      pl.connect(pg);
      pg.connect(p.pan);
      pl.start();
      node.connect(p);
      p.connect(ambPre);
    }

    pan(ng, 0.0058, 0.55, true);

    var lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.031;
    var lg2 = ctx.createGain();
    lg2.gain.value = 380;
    lfo.connect(lg2);
    lg2.connect(noiseBP.frequency);
    lfo.start();

    // 一层极轻的高频空气声：没有它，低频会闷在"车厢里"
    var air = ctx.createBufferSource();
    air.buffer = noiseOnlyBuf;
    air.loop = true;
    var airBP = ctx.createBiquadFilter();
    airBP.type = 'bandpass';
    airBP.frequency.value = 3100;
    airBP.Q.value = 0.45;
    var airG = ctx.createGain();
    airG.gain.value = 0.062;
    air.connect(airBP);
    airBP.connect(airG);
    pan(airG, 0.0071, 0.7, false);
    air.start();

    var airL = ctx.createOscillator();
    airL.type = 'sine';
    airL.frequency.value = 0.019;
    var airLG = ctx.createGain();
    airLG.gain.value = 1150;
    airL.connect(airLG);
    airLG.connect(airBP.frequency);
    airL.start();

    // 整体约 55 秒一次的呼吸，幅度很小，只负责"活着"
    var br = ctx.createOscillator();
    br.type = 'sine';
    br.frequency.value = 0.018;
    var brG = ctx.createGain();
    brG.gain.value = 0.07;
    br.connect(brG);
    brG.connect(ambGain.gain);
    br.start();

    layerGain = ctx.createGain();
    layerGain.gain.value = 0.0001;
    layerGain.connect(ambPre);
  }

  /* ---------------------------------------------------------- 开关 */

  function updateUI() {
    var btn = document.getElementById('soundToggle');
    if (!btn) return;
    btn.setAttribute('data-on', on ? 'true' : 'false');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 4200);
  }

  function start(quiet) {
    if (!built) build();
    if (ctx.state === 'suspended') ctx.resume();
    on = true;
    try { localStorage.setItem(LS_KEY, 'on'); } catch (e) {}
    master.gain.cancelScheduledValues(now());
    master.gain.setTargetAtTime(MASTER, now(), 0.9);
    updateUI();
    if (!quiet) toast('声音已开启 · 按 M 静音');
    applyPending();
    scheduleDist();
    scheduleShimmer();
  }

  function applyPending() {
    if (!ctx) return;
    applyDilation(wantDilation);
    applyLayer(wantLayer);
  }

  function mute() {
    on = false;
    try { localStorage.setItem(LS_KEY, 'off'); } catch (e) {}
    if (ctx) {
      master.gain.cancelScheduledValues(now());
      master.gain.setTargetAtTime(0.0001, now(), 0.18);
    }
    updateUI();
    toast('声音已关闭 · 按 M 重新开启');
    if (dTimer) clearTimeout(dTimer);
    if (sTimer) clearTimeout(sTimer);
  }

  function toggle() {
    if (on) { mute(); } else { start(); }
  }

  /* ---------------------------------------------------------- 环境层调度 */

  function scheduleDist() {
    if (dTimer) clearTimeout(dTimer);
    var gap = page === 'frontier'
      ? DIST_GAP * 0.7
      : DIST_GAP;
    dTimer = setTimeout(function () {
      if (on && !document.hidden) playDist();
      scheduleDist();
    }, gap);
  }

  function scheduleShimmer() {
    if (sTimer) clearTimeout(sTimer);
    sTimer = setTimeout(function () {
      if (on && !document.hidden) playShimmer();
      scheduleShimmer();
    }, 25000 + Math.random() * 25000);
  }

  function playDist() {
    if (!ctx || subMode) return;
    var t = now() + 0.02;
    var dirty = page === 'frontier' ? 1 : 0;
    var dur = 0.85 + Math.random() * (dirty ? 1.35 : 0.85);

    var base = [82.41, 92.5, 98, 110, 123.47][Math.floor(Math.random() * 5)];
    var ratio = [1.0595, 1.1892, 1.4142, 1.4983][Math.floor(Math.random() * 4)];

    var drive = ctx.createWaveShaper();
    drive.curve = driveCurve(5 + dirty * 4);
    drive.oversample = '4x';

    var pre = ctx.createGain();
    pre.gain.value = 0.45;

    var crush = ctx.createWaveShaper();
    crush.curve = crushCurve(dirty ? 5 : 9);
    crush.oversample = 'none';

    // 谐振低通扫频：从闷到尖再收回去，这一下才是电音的骨架
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6.5 + dirty * 2;
    lp.frequency.setValueAtTime(260, t);
    lp.frequency.exponentialRampToValueAtTime(1800 + dirty * 1100, t + 0.13);
    lp.frequency.exponentialRampToValueAtTime(420, t + dur);

    var vca = ctx.createGain();
    vca.gain.setValueAtTime(0.0001, t);
    vca.gain.exponentialRampToValueAtTime(0.13, t + 0.003);
    vca.gain.setValueAtTime(0.13, t + 0.004);      // 平顶：不留衰减
    vca.gain.setValueAtTime(0.0001, t + dur);      // 硬切：结尾不做淡出

    pre.connect(drive);
    drive.connect(lp);
    lp.connect(crush);
    crush.connect(vca);

    // 音量锯齿：每一拍线性爬升、然后瞬时掉回谷底。
    // 拍数固定 2 或 3，频率由时长反推——整数拍，收尾正好切在锯口上。
    var trem = ctx.createGain();
    trem.gain.value = 0.56;
    var cycles = Math.random() < 0.5 ? 2 : 3;   // 每次固定 2 或 3 拍，不跟着时长跑
    var saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = cycles / dur;
    var sawDepth = ctx.createGain();
    // 固定向上推：线性爬满后瞬时掉回谷底。取负值则整个反过来（砸下来再爬）
    sawDepth.gain.value = 0.44;                                // 谷底 0.12，不落到底
    saw.connect(sawDepth);
    sawDepth.connect(trem.gain);
    saw.start(t);
    saw.stop(t + dur + 0.02);
    vca.connect(trem);

    if (ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = (Math.random() * 2 - 1) * 0.55;
      trem.connect(p);
      p.connect(distBus);
    } else {
      trem.connect(distBus);
    }

    [[base, 'sawtooth', 0.5], [base * ratio * 1.004, 'sawtooth', 0.32], [base * 0.5, 'square', 0.3]]
      .forEach(function (v) {
        var o = ctx.createOscillator();
        o.type = v[1];
        o.frequency.setValueAtTime(v[0] * 1.05, t);
        o.frequency.exponentialRampToValueAtTime(v[0], t + 0.09);
        var og = ctx.createGain();
        og.gain.value = v[2];
        o.connect(og);
        og.connect(pre);
        o.start(t);
        o.stop(t + dur + 0.06);
      });
  }

  function playShimmer() {
    if (!ctx || subMode) return;
    var t = now() + 0.02;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 900 + Math.random() * 700;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.010, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    o.connect(g);
    g.connect(fxBus);
    o.start(t);
    o.stop(t + 2.7);
  }

  /* ---------------------------------------------------------- 事件层 */

  function duck(amount, dur) {
    if (!ctx) return;
    var g = ambGain.gain;
    g.cancelScheduledValues(now());
    g.setTargetAtTime(ambBase * (1 - amount), now(), 0.05);
    g.setTargetAtTime(ambBase, now() + dur, 0.45);
  }

  /* 进入奇点的触感：一下闷到底的撞击，不是"嘀" */
  function subThud() {
    var t = now() + 0.01;

    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(24, t + 1.05);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.24, t + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
    o.connect(g);
    g.connect(fxBus);
    o.start(t);
    o.stop(t + 1.5);

    var src = ctx.createBufferSource();
    src.buffer = noiseOnlyBuf;
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.3);
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.13, t + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(fxBus);
    src.start(t);
    src.stop(t + 0.5);
  }

  function click() {
    if (!ctx || !on) return;
    var t = now();
    if (t - clickLock < 0.08) return;
    clickLock = t;

    if (wantLayer === 'singularity') { subThud(); return; }

    var src = ctx.createBufferSource();
    src.buffer = noiseOnlyBuf;
    var hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.30, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    src.connect(hp);
    hp.connect(g);
    g.connect(fxBus);
    src.start(t);
    src.stop(t + 0.05);

    var f0 = 1200 * Math.pow(2, (Math.random() * 4 - 2) / 12);
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.33, t + 0.09);
    var g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(0.085, t + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(g2);
    g2.connect(fxBus);
    o.start(t);
    o.stop(t + 0.13);
  }

  function transition(dir) {
    if (!ctx || !on) return;
    var t = now() + 0.01;
    var len = 0.5;
    duck(0.45, 0.55);

    var src = ctx.createBufferSource();
    src.buffer = noiseOnlyBuf;
    src.loop = true;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(dir > 0 ? 280 : 3200, t);
    bp.frequency.exponentialRampToValueAtTime(dir > 0 ? 3200 : 280, t + len);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.15, t + len * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(bp);
    bp.connect(g);
    g.connect(fxBus);
    src.start(t);
    src.stop(t + len + 0.05);

    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(dir > 0 ? 90 : 40, t);
    o.frequency.exponentialRampToValueAtTime(dir > 0 ? 40 : 90, t + len);
    var og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.13, t + 0.06);
    og.gain.exponentialRampToValueAtTime(0.0001, t + len * 1.5);
    o.connect(og);
    og.connect(fxBus);
    o.start(t);
    o.stop(t + len * 1.6);
  }

  /* ---------------------------------------------------------- 越过视界 · 过场音
     前段（enter）三选项共用：低频下沉 + 泛音上收 + 噪声收紧。
     后段（exit）按立场分叉：销毁 / 全息 / 逃逸。 */

  function gateTick(i) {
    if (!ctx || !on) return;
    var t = now() + 0.005;
    var f = 176 * Math.pow(1.2, i);
    var o = ctx.createOscillator();
    o.type = i % 2 ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 0.11);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.055, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g);
    g.connect(fxBus);
    var send = ctx.createGain();
    send.gain.value = 0.4;
    g.connect(send);
    send.connect(fxRev);
    o.start(t);
    o.stop(t + 0.16);
  }

  function gateNoise(f0, f1, dur, level, q) {
    var t = now() + 0.005;
    var src = ctx.createBufferSource();
    src.buffer = noiseOnlyBuf;
    src.loop = true;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q || 1.2;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + dur * 0.25);
    g.gain.setValueAtTime(level, t + dur * 0.82);
    g.gain.setValueAtTime(0.0001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(fxBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function gateTone(type, f0, f1, dur, level, lp) {
    var t = now() + 0.005;
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.09, dur * 0.2));
    g.gain.setValueAtTime(level, t + dur * 0.78);
    g.gain.setValueAtTime(0.0001, t + dur);
    var node = o;
    if (lp) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(lp, t);
      f.frequency.exponentialRampToValueAtTime(Math.min(lp * 9, 9000), t + dur);
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(fxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function gate(stage, pick) {
    if (!ctx || !on) return;
    duck(0.6, 1.1);

    if (stage === 'enter') {
      gateTone('sine', 25, 68, 1.12, 0.17);
      gateTone('triangle', 50, 136, 0.98, 0.05);
      gateNoise(2800, 720, 1.0, 0.085, 1.6);
      [1, 1.5, 2.25, 3.375].forEach(function (m, i) {
        var t = now() + 0.005 + i * 0.1;
        var o = ctx.createOscillator();
        o.type = i % 2 ? 'triangle' : 'sine';
        o.frequency.setValueAtTime(138 * m, t);
        o.frequency.exponentialRampToValueAtTime(470 * m, t + 0.9);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.028 / (i * 0.6 + 1), t + 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
        o.connect(g);
        g.connect(fxBus);
        var send = ctx.createGain();
        send.gain.value = 0.5;
        g.connect(send);
        send.connect(fxRev);
        o.start(t);
        o.stop(t + 1.05);
      });
      return;
    }

    if (pick === 'lost') {
      gateNoise(2600, 180, 0.52, 0.24, 0.9);
      gateTone('sawtooth', 280, 28, 0.55, 0.13, 900);
      gateTone('square', 96, 24, 0.62, 0.06);
    } else if (pick === 'hologram') {
      gateNoise(3200, 420, 0.68, 0.13, 1.5);
      [220, 277.18, 329.63].forEach(function (f, i) {
        var t = now() + 0.005 + i * 0.012;
        var o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * 1.0007;
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.045, t + 0.04);
        g.gain.setValueAtTime(0.045, t + 0.5);
        g.gain.setValueAtTime(0.0001, t + 0.54);
        o.connect(g);
        g.connect(fxBus);
        o.start(t);
        o.stop(t + 0.56);
      });
      gateTone('sine', 1760, 2350, 0.42, 0.028);
    } else {
      // 逃逸：一层持续变亮的噪声把它推出去，像辐射扫过整片空间
      gateNoise(280, 6800, 1.05, 0.05, 0.85);
      gateTone('sawtooth', 82, 760, 0.62, 0.1, 480);
      gateTone('sine', 900, 1800, 0.38, 0.05);
      [1568, 2093, 2637].forEach(function (f, i) {
        var t = now() + 0.005 + 0.3 + i * 0.05;
        var o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.35);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.022 / (i + 1), t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
        o.connect(g);
        g.connect(fxBus);
        o.start(t);
        o.stop(t + 0.4);
      });
    }
  }

  function chirp() {
    if (!built) build();
    if (ctx.state === 'suspended') ctx.resume();
    duck(0.5, 0.9);
    var t = now() + 0.03;
    [1, 2.01].forEach(function (m, i) {
      var o = ctx.createOscillator();
      o.type = i ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(35 * m, t);
      o.frequency.exponentialRampToValueAtTime(250 * m, t + 0.2);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(i ? 0.09 : 0.30, t + 0.17);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
      o.connect(g);
      g.connect(chirpOut);
      o.start(t);
      o.stop(t + 0.32);
    });
  }

  /* ---------------------------------------------------------- 叙事层 */

  function setDilation(c) {
    wantDilation = Math.max(0, Math.min(1, c));
    var t = (window.performance && performance.now()) || Date.now();
    if (t - lastDilAt < 45) {
      if (!dilTimer) {
        dilTimer = setTimeout(function () {
          dilTimer = null;
          lastDilAt = (window.performance && performance.now()) || Date.now();
          applyDilation(wantDilation);
        }, 45);
      }
      return;
    }
    lastDilAt = t;
    applyDilation(wantDilation);
  }

  function applyDilation(c) {
    if (!ctx || subMode) return;
    c = Math.max(0, Math.min(1, c));
    var f = AMB_F * (1 - 0.32 * c);
    drone[0].o.frequency.setTargetAtTime(f, now(), 0.15);
    drone[1].o.frequency.setTargetAtTime(f * BEAT_R, now(), 0.15);
    drone[2].o.frequency.setTargetAtTime(f * 2, now(), 0.15);
    ambLP.frequency.setTargetAtTime(4000 * Math.pow(0.1, c), now(), 0.15);
    ambWet.gain.setTargetAtTime(0.30 + 0.4 * c, now(), 0.2);
  }

  /* 奇点：把整片环境沉到 27 Hz 附近，高频全部削掉。
     不是"变安静"，而是"变重"——同样的能量压在听不见的地方。 */

  function setSub(onSub) {
    subMode = !!onSub;
    if (!ctx) return;
    var t = now();
    if (onSub) {
      drone[0].o.frequency.setTargetAtTime(27.5, t, 1.6);
      drone[1].o.frequency.setTargetAtTime(27.55, t, 1.6);
      drone[2].o.frequency.setTargetAtTime(55, t, 1.6);
      drone[0].g.gain.setTargetAtTime(0.19, t, 1.4);
      drone[1].g.gain.setTargetAtTime(0.19, t, 1.4);
      drone[2].g.gain.setTargetAtTime(0.05, t, 1.4);
      ambLP.frequency.setTargetAtTime(170, t, 1.3);
      ambWet.gain.setTargetAtTime(0.62, t, 1.5);
    } else {
      drone[0].o.frequency.setTargetAtTime(AMB_F, t, 1.2);
      drone[1].o.frequency.setTargetAtTime(AMB_F * BEAT_R, t, 1.2);
      drone[2].o.frequency.setTargetAtTime(AMB_F * 2, t, 1.2);
      drone[0].g.gain.setTargetAtTime(AMB_LVL, t, 1.0);
      drone[1].g.gain.setTargetAtTime(AMB_LVL, t, 1.0);
      drone[2].g.gain.setTargetAtTime(0.018, t, 1.0);
      ambLP.frequency.setTargetAtTime(4000, t, 1.0);
      ambWet.gain.setTargetAtTime(0.32, t, 1.2);
    }
  }

  function clearLayer() {
    layerNodes.forEach(function (n) {
      try { if (n.stop) n.stop(); } catch (e) {}
      try { n.disconnect(); } catch (e) {}
    });
    layerNodes = [];
  }

  function setLayer(name) {
    wantLayer = name;
    applyLayer(name);
  }

  function applyLayer(name) {
    if (!ctx) return;
    clearLayer();
    var t = now();
    var g = layerGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.0001, t, 0.12);

    if (!name) {
      ambBase = 0.9;
      ambGain.gain.setTargetAtTime(0.9, t, 0.4);
      setSub(false);
      return;
    }

    if (name === 'singularity') {
      ambBase = 0.85;
      ambGain.gain.setTargetAtTime(0.85, t, 0.8);
      setSub(true);
      return;
    }

    ambBase = 0.9;
    ambGain.gain.setTargetAtTime(0.9, t, 0.35);
    setSub(false);
    g.setTargetAtTime(1, t + 0.05, 0.25);

    function tone(node, level) {
      var gg = ctx.createGain();
      gg.gain.value = level;
      node.connect(gg);
      gg.connect(layerGain);
      if (node.start) node.start();
      layerNodes.push(gg);
      return node;
    }

    function osc(type, freq) {
      var o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      layerNodes.push(o);
      return o;
    }

    function noise() {
      var s = ctx.createBufferSource();
      s.buffer = noiseOnlyBuf;
      s.loop = true;
      layerNodes.push(s);
      return s;
    }

    if (name === 'jet') {
      var n = noise();
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 0.9;
      n.connect(bp);
      tone(bp, 0.22);
      var l = ctx.createOscillator();
      l.type = 'sine';
      l.frequency.value = 0.12;
      var lg = ctx.createGain();
      lg.gain.value = 900;
      l.connect(lg);
      lg.connect(bp.frequency);
      l.start();
      layerNodes.push(l);
    } else if (name === 'disk') {
      var n2 = noise();
      var bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.value = 620;
      bp2.Q.value = 1.8;
      n2.connect(bp2);
      tone(bp2, 0.26);
      tone(osc('triangle', 165), 0.05);
    } else if (name === 'photon') {
      tone(osc('sine', 220), 0.05);
      tone(osc('sine', 330), 0.045);
    } else if (name === 'isco') {
      var o3 = osc('sine', 196);
      var v = ctx.createOscillator();
      v.type = 'sine';
      v.frequency.value = 5;
      var vg = ctx.createGain();
      vg.gain.value = 4;
      v.connect(vg);
      vg.connect(o3.frequency);
      v.start();
      layerNodes.push(v);
      tone(o3, 0.07);
    } else if (name === 'horizon') {
      tone(osc('sine', 48), 0.16);
      tone(osc('sine', 96), 0.035);
    }
  }

  function setPage(p) {
    page = p || 'index';
    if (on) scheduleDist();
  }

  /* ---------------------------------------------------------- 首次手势 */

  function arm() {
    if (reduce) return;
    try { if (localStorage.getItem(LS_KEY) === 'off') return; } catch (e) {}

    var fired = false;
    function detach() {
      window.removeEventListener('pointerdown', fire, true);
      window.removeEventListener('keydown', fire, true);
      window.removeEventListener('touchstart', fire, true);
    }
    function fire(ev) {
      if (fired) return;
      fired = true;
      detach();
      if (ev && ev.target && ev.target.closest && ev.target.closest('#soundToggle')) return;
      if (ev && ev.type === 'keydown' && (ev.key === 'm' || ev.key === 'M')) return;
      start();
    }
    window.addEventListener('pointerdown', fire, true);
    window.addEventListener('keydown', fire, true);
    window.addEventListener('touchstart', fire, true);
  }

  /* ---------------------------------------------------------- 对外接口 */

  window.EHAudio = {
    start: start,
    mute: mute,
    toggle: toggle,
    click: click,
    transition: transition,
    gate: gate,
    gateTick: gateTick,
    chirp: chirp,
    dist: playDist,
    shimmer: playShimmer,
    duck: duck,
    setPage: setPage,
    setDilation: setDilation,
    setLayer: setLayer,
    isOn: function () { return on; },
    ready: function () { return built; }
  };

  function boot() {
    updateUI();
    var btn = document.getElementById('soundToggle');
    if (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        toggle();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'm' || e.key === 'M') toggle();
    });
    arm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
