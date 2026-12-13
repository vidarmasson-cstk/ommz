/*@ENGINE-START@*/
// Logn sound engine: original generative music, ambiences and key sounds, all synthesized live with Web Audio.
function createEngine(ctx, opt) {
  opt = opt || {};
  const R = opt.random || Math.random;
  const rand = (a, b) => (b === undefined ? R() * a : a + R() * (b - a));
  const pick = (a) => a[Math.floor(R() * a.length)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const gauss = () => { let u = 0; while (!u) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); };
  const pickW = (pairs) => { let s = 0; for (const p of pairs) s += p[1]; let r = R() * s; for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; } return pairs[pairs.length - 1][0]; };
  const reflect = (v, lo, hi) => { while (v < lo || v > hi) { if (v < lo) v = lo + (lo - v); if (v > hi) v = hi - (v - hi); } return v; };
  const degMidi = (root, scale, d) => { const n = scale.length, o = Math.floor(d / n), i = ((d % n) + n) % n; return root + 12 * o + scale[i]; };
  const nearestPc = (m, pcs) => { let best = m, bd = 99; for (let k = -6; k <= 6; k++) { const c = m + k; if (pcs.includes(((c % 12) + 12) % 12) && Math.abs(k) < bd) { bd = Math.abs(k); best = c; } } return best; };
  const expo = (lambda) => -Math.log(1 - R() * 0.999999) / lambda;

  // ---------- buses ----------
  const master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.28;
  master.connect(comp); comp.connect(ctx.destination);

  const musicBus = ctx.createGain(); musicBus.connect(master);
  const musicIn = ctx.createGain();
  const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 11000; warm.Q.value = 0.5;
  musicIn.connect(warm); warm.connect(musicBus);
  const analyser = ctx.createAnalyser(); analyser.fftSize = 512; musicBus.connect(analyser);

  const keysBus = ctx.createGain(); keysBus.connect(master);
  const keysIn = ctx.createGain(); keysIn.connect(keysBus);

  // ---------- buffers ----------
  function noiseBuffer(seconds, type) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = R() * 2 - 1;
        if (type === 'white') d[i] = w * 0.5;
        else if (type === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      }
      // remove drift so the loop point is seamless
      const delta = d[len - 1] - d[0];
      for (let i = 0; i < len; i++) d[i] -= delta * (i / len);
    }
    return b;
  }
  const WHITE = noiseBuffer(3, 'white');
  const PINK = noiseBuffer(6, 'pink');
  const BROWN = noiseBuffer(6, 'brown');

  function impulse(seconds, curve, bright) {
    const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    const b = ctx.createBuffer(2, len, rate);
    const pre = Math.floor(rate * 0.014), ramp = Math.floor(rate * 0.03);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const k = bright * (1 - t) * (1 - t) + 0.035;
        lp += k * ((R() * 2 - 1) - lp);
        let v = lp * Math.pow(1 - t, curve);
        if (i < pre) v = 0; else if (i < pre + ramp) v *= (i - pre) / ramp;
        d[i] = v;
      }
    }
    return b;
  }
  const verbM = ctx.createConvolver(); verbM.buffer = impulse(5.8, 2.4, 0.5);
  const verbMIn = ctx.createGain(); const verbMOut = ctx.createGain(); verbMOut.gain.value = 0.85;
  verbMIn.connect(verbM); verbM.connect(verbMOut); verbMOut.connect(musicIn);
  const verbK = ctx.createConvolver(); verbK.buffer = impulse(2.4, 3.2, 0.65);
  const keysSend = ctx.createGain(); keysSend.gain.value = 0.3;
  const verbKOut = ctx.createGain(); verbKOut.gain.value = 0.8;
  keysIn.connect(keysSend); keysSend.connect(verbK); verbK.connect(verbKOut); verbKOut.connect(keysBus);

  // ---------- helpers ----------
  function panner(p, dest) {
    let n;
    if (ctx.createStereoPanner) { n = ctx.createStereoPanner(); n.pan.value = clamp(p, -1, 1); }
    else n = ctx.createGain();
    if (dest) n.connect(dest);
    return n;
  }
  function panPool(dest, positions) { return positions.map((p) => panner(p, dest)); }
  function nearestPan(pool, positions, p) { let bi = 0, bd = 9; positions.forEach((q, i) => { const d = Math.abs(q - p); if (d < bd) { bd = d; bi = i; } }); return pool[bi]; }
  function src(buf, t, loop) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = !!loop; s.start(t, rand(0, Math.max(0, buf.duration - 0.5))); return s; }
  function cleanup(source, nodes) { source.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) {} } }; }
  function holdAndRamp(param, now, target, tau) {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else { const v = param.value; param.cancelScheduledValues(now); param.setValueAtTime(v, now); }
    param.setTargetAtTime(target, now, tau);
  }

  // short filtered noise burst
  function hit(t, dest, f, q, tau, amp, type, buf) {
    const s = ctx.createBufferSource(); s.buffer = buf || WHITE;
    const fl = ctx.createBiquadFilter(); fl.type = type || 'bandpass'; fl.frequency.value = f; fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.0012); g.gain.setTargetAtTime(0, t + 0.0012, tau);
    s.connect(fl); fl.connect(g); g.connect(dest);
    s.start(t, rand(0, 2.2)); s.stop(t + tau * 7 + 0.03);
    cleanup(s, [s, fl, g]);
  }
  // sine with a quick pitch drop: the body of a strike or a soft tock
  function thump(t, dest, f, amp, tau, drop) {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * (drop || 0.5), t + (tau || 0.03) * 1.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.001); g.gain.setTargetAtTime(0, t + 0.001, tau || 0.03);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + (tau || 0.03) * 8);
    cleanup(o, [o, g]);
  }

  // felt piano: inharmonic additive partials, two detuned strings, a soft hammer
  function piano(t, midi, vel, dest, o) {
    o = o || {};
    const f = mtof(midi);
    const out = ctx.createGain(); out.gain.value = vel * 0.2;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.35;
    const bright = o.bright == null ? 1 : o.bright;
    const c0 = Math.min(9000, f * (2.5 + vel * 9) * bright + 250);
    lp.frequency.setValueAtTime(c0, t); lp.frequency.setTargetAtTime(Math.max(f * 1.6, 380), t + 0.02, 0.6);
    out.connect(lp); lp.connect(dest);
    const tauBase = (o.sustain || 1) * 2.3 * Math.pow(261.6 / f, 0.42);
    const B = 0.00032, amps = [1, 0.5, 0.3, 0.17, 0.09];
    const n = f > 1100 ? 3 : 5;
    let last = null, end = 0;
    for (let k = 1; k <= n; k++) {
      const fk = f * k * Math.sqrt(1 + B * k * k);
      if (fk > 15000) break;
      const os = ctx.createOscillator(); os.frequency.value = fk;
      const g = ctx.createGain();
      const a = amps[k - 1] * (k === 1 ? 1 : 0.55 + vel * 0.7);
      const tau = tauBase / (1 + 0.6 * (k - 1));
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.006 + 0.006 * (1 - vel)); g.gain.setTargetAtTime(0, t + 0.012, tau);
      os.connect(g); g.connect(out); os.start(t);
      const stop = t + tau * 4.6 + 0.05; os.stop(stop);
      cleanup(os, [os, g]);
      if (stop > end) { end = stop; last = os; }
    }
    const s2 = ctx.createOscillator(); s2.frequency.value = f * 1.0011;
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(0.42, t + 0.008); g2.gain.setTargetAtTime(0, t + 0.012, tauBase * 0.85);
    s2.connect(g2); g2.connect(out); s2.start(t); s2.stop(t + tauBase * 4);
    cleanup(s2, [s2, g2]);
    hit(t, out, Math.min(f * 2.5, 2600), 1.1, 0.01, 0.35 * vel);
    if (last) { const prev = last.onended; last.onended = () => { if (prev) prev(); try { out.disconnect(); lp.disconnect(); } catch (e) {} }; }
  }

  // warm pad voice: detuned saws and a triangle through a slowly moving lowpass
  function padVoice(t, midi, dur, dest, o) {
    o = o || {};
    const f = mtof(midi), att = o.att || 5, rel = o.rel || 7, amp = o.amp || 0.03, cut = o.cut || 900;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = o.q || 0.6;
    lp.frequency.setValueAtTime(cut * 0.55, t); lp.frequency.linearRampToValueAtTime(cut * rand(0.95, 1.25), t + Math.max(1, dur * 0.55)); lp.frequency.linearRampToValueAtTime(cut * 0.6, t + dur + rel);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + att); g.gain.setValueAtTime(amp, t + Math.max(att, dur)); g.gain.linearRampToValueAtTime(0, t + dur + rel);
    const p = panner(o.pan || 0, dest);
    lp.connect(g); g.connect(p);
    const end = t + dur + rel + 0.1;
    const oscs = [];
    [['sawtooth', -6], ['sawtooth', 6], ['triangle', 0]].forEach(([type, det], i) => {
      const os = ctx.createOscillator(); os.type = type; os.frequency.value = f; os.detune.value = det + rand(-1.5, 1.5);
      const og = ctx.createGain(); og.gain.value = i === 2 ? 0.9 : 0.5;
      os.connect(og); og.connect(lp); os.start(t); os.stop(end); oscs.push(os, og);
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = rand(0.05, 0.13);
    const lg = ctx.createGain(); lg.gain.value = cut * 0.18; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(t); lfo.stop(end);
    cleanup(lfo, oscs.concat([lfo, lg, lp, g, p]));
  }

  // sustained sine pair (soft organ-like bed)
  function sineBed(t, midi, dur, dest, amp, att, rel) {
    const f = mtof(midi);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + att); g.gain.setValueAtTime(amp, t + Math.max(att, dur)); g.gain.linearRampToValueAtTime(0, t + dur + rel);
    g.connect(dest);
    const a = ctx.createOscillator(); a.frequency.value = f;
    const b = ctx.createOscillator(); b.type = 'triangle'; b.frequency.value = f * 1.002;
    const bg = ctx.createGain(); bg.gain.value = 0.35;
    a.connect(g); b.connect(bg); bg.connect(g);
    const end = t + dur + rel + 0.05; a.start(t); b.start(t); a.stop(end); b.stop(end);
    cleanup(a, [a, b, bg, g]);
  }

  // FM bell
  function bell(t, f, vel, dest, o) {
    o = o || {};
    const decay = o.decay || 3.5;
    const car = ctx.createOscillator(); car.frequency.value = f;
    const mod = ctx.createOscillator(); mod.frequency.value = f * (o.ratio || 3.5);
    const mg = ctx.createGain(); mg.gain.setValueAtTime(f * (o.index || 1.5), t); mg.gain.setTargetAtTime(0, t, decay * 0.22);
    mod.connect(mg); mg.connect(car.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, decay / 4.2);
    car.connect(g); g.connect(dest);
    const end = t + decay * 1.15;
    car.start(t); mod.start(t); car.stop(end); mod.stop(end);
    if (o.shimmer) {
      const s = ctx.createOscillator(); s.frequency.value = f * 2.76;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(vel * o.shimmer, t + 0.002); sg.gain.setTargetAtTime(0, t + 0.002, decay / 9);
      s.connect(sg); sg.connect(dest); s.start(t); s.stop(end); cleanup(s, [s, sg]);
    }
    cleanup(car, [car, mod, mg, g]);
  }

  // tuned tube chime (free-free bar partials)
  function chime(t, f, vel, dest) {
    const ratios = [1, 2.756, 5.404, 8.933], decays = [5.5, 2.6, 1.2, 0.55], amps = [1, 0.4, 0.2, 0.08];
    const g = ctx.createGain(); g.gain.value = vel; g.connect(dest);
    let last = null;
    ratios.forEach((r, i) => {
      if (f * r > 14000) return;
      const os = ctx.createOscillator(); os.frequency.value = f * r;
      const og = ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(amps[i], t + 0.0015); og.gain.setTargetAtTime(0, t + 0.0015, decays[i] / 4);
      os.connect(og); og.connect(g); os.start(t); os.stop(t + decays[i] * 1.2); cleanup(os, [os, og]);
      if (i === 0) last = os;
    });
    const b = ctx.createOscillator(); b.frequency.value = f * 1.0021;
    const bg = ctx.createGain(); bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(0.5, t + 0.002); bg.gain.setTargetAtTime(0, t + 0.002, decays[0] / 4.4);
    b.connect(bg); bg.connect(g); b.start(t); b.stop(t + decays[0] * 1.2);
    cleanup(b, [b, bg, g]);
  }

  // water bubble: a sine whose pitch rises as the cavity closes
  function bubble(t, f0, amp, dest, tau, fall) {
    tau = tau || 0.03;
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (fall ? 0.72 : 1.55), t + tau * 2.4);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.0009); g.gain.setTargetAtTime(0, t + 0.0009, tau);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + tau * 9);
    cleanup(o, [o, g]);
  }

  // mallet tone for musical keys: fundamental plus a marimba-like 4th partial and a soft attack tick
  function mallet(t, f, vel, dest, tau, o) {
    o = o || {};
    const out = ctx.createGain(); out.gain.value = 1; out.connect(dest);
    let node = out;
    if (o.muted) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = f * 1.5; lp.connect(out); node = lp; }
    const a = ctx.createOscillator(); a.frequency.value = f;
    const ag = ctx.createGain(); ag.gain.setValueAtTime(0, t); ag.gain.linearRampToValueAtTime(vel, t + 0.003); ag.gain.setTargetAtTime(0, t + 0.003, tau);
    a.connect(ag); ag.connect(node); a.start(t); a.stop(t + tau * 5 + 0.05);
    if (!o.soft) {
      const b = ctx.createOscillator(); b.frequency.value = f * 4.0;
      const bg = ctx.createGain(); bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(vel * 0.18, t + 0.002); bg.gain.setTargetAtTime(0, t + 0.002, Math.min(0.08, tau / 5));
      b.connect(bg); bg.connect(node); b.start(t); b.stop(t + 0.6); cleanup(b, [b, bg]);
      const c = ctx.createOscillator(); c.frequency.value = f * 2.0;
      const cg = ctx.createGain(); cg.gain.setValueAtTime(0, t); cg.gain.linearRampToValueAtTime(vel * 0.12, t + 0.002); cg.gain.setTargetAtTime(0, t + 0.002, tau / 3);
      c.connect(cg); cg.connect(node); c.start(t); c.stop(t + tau * 3 + 0.05); cleanup(c, [c, cg]);
    }
    hit(t, node, Math.min(f * 3, 4200), 1.4, 0.004, vel * 0.08);
    cleanup(a, [a, ag, node, out]);
  }

  // looping noise layer through a filter, for continuous beds
  function bed(I, buf, type, f, q, amp) {
    const s = src(buf, I.now, true);
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ctx.createGain(); g.gain.value = amp;
    s.connect(fl); fl.connect(g);
    I.nodes.push(s, fl, g);
    return { s, fl, g };
  }
  function lfoTo(I, param, rate, depth) {
    const o = ctx.createOscillator(); o.frequency.value = rate;
    const g = ctx.createGain(); g.gain.value = depth;
    o.connect(g); g.connect(param); o.start(I.now);
    I.nodes.push(o, g);
  }

  // ---------- beat instruments ----------
  // tempo grid: fn(t, step, stepDur) for every step, odd steps pushed late by swing (a fraction of a step)
  function clock(I, bpm, perBeat, swing, fn) {
    const sp = 60 / bpm / perBeat;
    let step = 0, next = I.now + 0.15;
    return (now, h) => {
      if (next < now) { const k = Math.ceil((now - next) / sp); step += k; next += k * sp; }
      while (next < h) { fn(next + (step % 2 ? swing * sp : 0), step, sp); step++; next += sp; }
    };
  }
  const euclid = (k, n, rot) => Array.from({ length: n }, (_, i) => ((((i + (rot || 0)) * k) % n) < k ? 1 : 0));

  function kick(t, dest, amp, o) {
    o = o || {};
    const d = o.decay || 0.32;
    const os = ctx.createOscillator(); os.frequency.setValueAtTime(o.f0 || 130, t); os.frequency.exponentialRampToValueAtTime(o.f1 || 46, t + (o.sweep || 0.08));
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.004); g.gain.setTargetAtTime(0, t + 0.02, d / 3.5);
    os.connect(g); g.connect(dest); os.start(t); os.stop(t + d * 2 + 0.05);
    cleanup(os, [os, g]);
    if (o.click) hit(t, dest, o.clickF || 2400, 0.8, 0.004, amp * o.click);
  }
  function snare(t, dest, amp, o) {
    o = o || {};
    hit(t, dest, o.f || 1800, o.q || 0.6, o.tau || 0.055, amp);
    const body = o.bodyAmt == null ? 0.6 : o.bodyAmt;
    if (body) thump(t, dest, o.body || 185, amp * body, 0.035, 0.8);
  }
  function hat(t, dest, amp, tau, f) { hit(t, dest, f || 7500, 0.6, tau || 0.012, amp, 'highpass'); }
  function clap(t, dest, amp) { [0, 0.011, 0.023].forEach((o, k) => hit(t + o, dest, 1250, 1.1, k === 2 ? 0.06 : 0.008, amp)); }
  function rim(t, dest, amp) { hit(t, dest, 1300, 6, 0.016, amp); hit(t, dest, 3900, 1, 0.004, amp * 0.35); }
  // brush stroke: filtered noise that swells and falls away
  function swish(t, dest, amp, dur) {
    const s = src(WHITE, t, true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + dur * 0.55); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bp); bp.connect(g); g.connect(dest); s.stop(t + dur + 0.02); cleanup(s, [s, bp, g]);
  }

  // electric piano: an FM tine whose bark softens as the note rings
  function epiano(t, midi, vel, dur, dest, o) {
    o = o || {};
    const f = mtof(midi), end = t + dur + 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.15, t + 0.004);
    g.gain.setTargetAtTime(vel * 0.055, t + 0.005, 0.9 * Math.pow(261.6 / f, 0.3));
    g.gain.setTargetAtTime(0, t + dur, 0.16);
    g.connect(dest);
    const car = ctx.createOscillator(); car.frequency.value = f;
    const car2 = ctx.createOscillator(); car2.frequency.value = f * 1.0016;
    const c2g = ctx.createGain(); c2g.gain.value = 0.35;
    const mod = ctx.createOscillator(); mod.frequency.value = f;
    const mg = ctx.createGain(); mg.gain.setValueAtTime(f * (0.5 + vel * 1.6) * (o.bark || 1), t); mg.gain.setTargetAtTime(f * 0.1, t, 0.16);
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); car2.connect(c2g); c2g.connect(g);
    [car, car2, mod].forEach((x) => { x.start(t); x.stop(end); });
    cleanup(car, [car, car2, c2g, mod, mg, g]);
    const tine = ctx.createOscillator(); tine.frequency.value = Math.min(f * 7, 12000);
    const tg = ctx.createGain(); tg.gain.setValueAtTime(0, t); tg.gain.linearRampToValueAtTime(vel * 0.018, t + 0.002); tg.gain.setTargetAtTime(0, t + 0.002, 0.03);
    tine.connect(tg); tg.connect(dest); tine.start(t); tine.stop(t + 0.3); cleanup(tine, [tine, tg]);
  }

  // bass: a sine or filtered wave with an optional sub, plucked or held
  function bass(t, midi, vel, dur, dest, o) {
    o = o || {};
    const f = mtof(midi), rel = o.rel || 0.06, cut = o.cut || 700;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = o.q || 0.7;
    lp.frequency.setValueAtTime(cut + (o.env || 0), t); lp.frequency.setTargetAtTime(cut, t + 0.004, o.envTau || 0.09);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + (o.att || 0.008));
    if (o.decay) g.gain.setTargetAtTime(vel * (o.floor || 0.4), t + (o.att || 0.008) + 0.002, o.decay);
    g.gain.setTargetAtTime(0, t + dur, rel);
    lp.connect(g); g.connect(dest);
    const end = t + dur + rel * 7 + 0.02;
    const os = ctx.createOscillator(); os.type = o.type || 'sine'; os.frequency.value = f; os.connect(lp); os.start(t); os.stop(end);
    const nodes = [os, lp, g];
    if (o.sub) { const s = ctx.createOscillator(); s.frequency.value = f; const sg = ctx.createGain(); sg.gain.value = o.sub; s.connect(sg); sg.connect(g); s.start(t); s.stop(end); nodes.push(s, sg); }
    cleanup(os, nodes);
  }

  // synth pluck: one or more oscillators closing quickly through a lowpass
  function pluck(t, midi, vel, dest, o) {
    o = o || {};
    const f = mtof(midi), tau = o.tau || 0.2;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = o.q || 1.5;
    lp.frequency.setValueAtTime(Math.min(14000, f * (o.bright || 8)), t); lp.frequency.setTargetAtTime(Math.max(f * 1.1, 200), t + 0.002, tau * (o.close || 0.5));
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, tau);
    lp.connect(g); g.connect(dest);
    const end = t + tau * 6 + 0.05, nodes = [lp, g];
    let first = null;
    (o.voices || [[o.type || 'sawtooth', 0]]).forEach(([type, det]) => {
      const os = ctx.createOscillator(); os.type = type; os.frequency.value = f; os.detune.value = det;
      os.connect(lp); os.start(t); os.stop(end); nodes.push(os); if (!first) first = os;
    });
    cleanup(first, nodes);
  }

  // filtered feedback delay
  function echo(I, time, fb, cut, dest) {
    const inp = ctx.createGain(), d = ctx.createDelay(4), f = ctx.createGain(), lp = ctx.createBiquadFilter();
    d.delayTime.value = time; f.gain.value = fb; lp.type = 'lowpass'; lp.frequency.value = cut;
    inp.connect(d); d.connect(lp); lp.connect(f); f.connect(d); lp.connect(dest);
    I.nodes.push(inp, d, f, lp, dest);
    return inp;
  }

  // vinyl surface: sparse ticks and the odd pop, looped
  let CRACKLE = null;
  function crackleBuffer() {
    if (CRACKLE) return CRACKLE;
    const rate = ctx.sampleRate, len = Math.floor(rate * 7);
    CRACKLE = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = CRACKLE.getChannelData(ch);
      let i = Math.floor(rand(0, 0.05) * rate);
      while (i < len) {
        const a = (R() < 0.04 ? 0.9 : 0.25) * Math.pow(R(), 2) * (R() < 0.5 ? -1 : 1), n = 6 + Math.floor(R() * 30);
        for (let k = 0; k < n && i + k < len; k++) d[i + k] += a * (R() * 2 - 1) * Math.exp(-k / (n / 3));
        i += Math.max(1, Math.floor(expo(28) * rate));
      }
    }
    return CRACKLE;
  }

  // lofi tape: gentle wow and flutter, rolled-off highs, crackle and hiss
  function tapeBus(I, o) {
    const inp = ctx.createGain();
    const d = ctx.createDelay(0.2); d.delayTime.value = 0.03;
    lfoTo(I, d.delayTime, o.wow || 0.5, 0.0011); lfoTo(I, d.delayTime, 6.1, 0.00008);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.cut || 3200; lp.Q.value = 0.5;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 40;
    inp.connect(d); d.connect(lp); lp.connect(hp); hp.connect(I.dry);
    I.nodes.push(inp, d, lp, hp);
    if (o.crackle) {
      const c = src(crackleBuffer(), I.now, true);
      const ch = ctx.createBiquadFilter(); ch.type = 'highpass'; ch.frequency.value = 1100;
      const cg = ctx.createGain(); cg.gain.value = o.crackle;
      c.connect(ch); ch.connect(cg); cg.connect(I.dry); I.nodes.push(c, ch, cg);
    }
    if (o.hiss) { const h = bed(I, PINK, 'highpass', 4500, 0.5, o.hiss); h.g.connect(I.dry); }
    return inp;
  }

  // ---------- tracks ----------
  const PENT = [0, 2, 4, 7, 9];
  const MINPENT = [0, 3, 5, 7, 10];
  const DORIAN = [0, 2, 3, 5, 7, 9, 10];

  const TRACKS = [
    {
      id: 'still-water', name: 'Still Water', mood: 'Piano', desc: 'Felt piano drifting in D major',
      verb: 0.55, gain: 1.6, keyRoot: 74, keyScale: PENT,
      build(I) {
        const POS = [-0.45, -0.2, 0, 0.2, 0.45];
        const pans = panPool(I.dry, POS);
        const prog = [[38, [2, 6, 9]], [47, [11, 2, 6]], [43, [7, 11, 2]], [45, [9, 1, 4]], [38, [2, 6, 9]], [43, [7, 11, 2]], [40, [4, 7, 11]], [45, [9, 1, 4]]];
        let ci = 0, left = 0, phrases = 0, deg = 5, next = I.now + 0.8, chord = [2, 6, 9];
        I.nodes.push(...pans);
        return {
          tick(now, h) {
            while (next < h) {
              const t = Math.max(next, now + 0.02);
              if (left <= 0) {
                if (phrases % 2 === 0) {
                  const [bass, tones] = prog[ci++ % prog.length]; chord = tones;
                  piano(t, bass, rand(0.34, 0.42), pans[2], { sustain: 1.7, bright: 0.55 });
                  tones.forEach((pc, k) => { if (R() < 0.75) piano(t + 0.11 * (k + 1) + rand(0, 0.04), 55 + ((pc - 7 + 12) % 12), rand(0.15, 0.22), pans[1 + (k % 3)], { sustain: 1.3, bright: 0.5 }); });
                }
                phrases++; left = 3 + Math.floor(rand(0, 4));
                next = t + rand(1.2, 2.2);
                continue;
              }
              deg = reflect(deg + pickW([[-2, 0.12], [-1, 0.3], [1, 0.3], [2, 0.14], [0, 0.04], [3, 0.05], [-3, 0.05]]), 0, 10);
              let m = degMidi(62, PENT, deg);
              if (left === 1) m = nearestPc(m, chord);
              const v = rand(0.24, 0.42);
              piano(t, m, v, pick(pans), { sustain: 1.2, bright: 0.8 });
              if (R() < 0.18) { const m2 = degMidi(62, PENT, deg - 2); if (m2 >= 57) piano(t + rand(0, 0.025), m2, v * 0.7, pick(pans), { sustain: 1.1, bright: 0.7 }); }
              left--;
              next = t + (left === 0 ? rand(4.5, 8.5) : pickW([[rand(0.9, 1.6), 0.55], [rand(1.6, 2.6), 0.3], [rand(0.42, 0.6), 0.15]]));
            }
          }
        };
      }
    },
    {
      id: 'long-shadows', name: 'Long Shadows', mood: 'Piano', desc: 'Slow piano over a low drone in A minor',
      verb: 0.5, gain: 1.35, keyRoot: 69, keyScale: MINPENT,
      build(I) {
        const POS = [-0.5, -0.25, 0, 0.25, 0.5];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        const prog = [[45, [9, 0, 4]], [41, [5, 9, 0]], [48, [0, 4, 7]], [43, [7, 11, 2]], [45, [9, 0, 4]], [40, [4, 7, 11]], [41, [5, 9, 0]], [40, [4, 8, 11]]];
        let ci = 0, next = I.now + 0.6;
        return {
          tick(now, h) {
            while (next < h) {
              const t = Math.max(next, now + 0.02);
              const [bass, tones] = prog[ci++ % prog.length];
              const dur = rand(10, 13);
              piano(t, bass, rand(0.36, 0.44), pans[1], { sustain: 1.9, bright: 0.5 });
              sineBed(t, bass, dur, I.dry, 0.022, 3, 5);
              sineBed(t, bass + 7, dur, I.dry, 0.012, 4, 5);
              // rising arpeggio from the bass
              const arp = []; let base = bass + 12;
              for (const pc of [tones[0], tones[2], tones[1]]) { let m = base; while (((m % 12) + 12) % 12 !== pc) m++; arp.push(m); base = m + 1; }
              arp.push(arp[0] + 12);
              arp.forEach((m, k) => piano(t + 0.45 * (k + 1) + rand(-0.04, 0.06), m, rand(0.17, 0.25), pans[(k + 1) % 5], { sustain: 1.4, bright: 0.55 }));
              const n = 1 + Math.floor(rand(0, 3));
              for (let k = 0; k < n; k++) {
                let m = degMidi(69, MINPENT, Math.floor(rand(0, 8)));
                if (R() < 0.5) m = nearestPc(m, tones);
                piano(t + rand(3, dur - 2), m, rand(0.22, 0.34), pick(pans), { sustain: 1.4, bright: 0.7 });
              }
              next = t + dur;
            }
          }
        };
      }
    },
    {
      id: 'fog-bank', name: 'Fog Bank', mood: 'Drones', desc: 'Warm chords that change every few breaths',
      verb: 0.6, gain: 1.1, keyRoot: 77, keyScale: PENT,
      build(I) {
        const V = {
          F: [41, [53, 60, 64, 67]], Dm: [38, [50, 57, 60, 64]], Bb: [46, [53, 57, 62, 64]],
          C: [48, [55, 60, 62, 67]], Am: [45, [52, 57, 60, 67]], Gm: [43, [50, 55, 58, 65]]
        };
        const G = { F: ['Dm', 'Am', 'Bb'], Dm: ['Bb', 'Gm', 'C'], Bb: ['F', 'C', 'Gm'], C: ['F', 'Am', 'Dm'], Am: ['Bb', 'F', 'Dm'], Gm: ['C', 'Bb', 'F'] };
        let cur = 'F', next = I.now + 0.1;
        const breath = bed(I, PINK, 'bandpass', 900, 0.6, 0.012); breath.g.connect(I.dry);
        lfoTo(I, breath.fl.frequency, 0.021, 350);
        return {
          tick(now, h) {
            while (next < h) {
              const t = Math.max(next, now + 0.02);
              const [bass, voices] = V[cur];
              const dur = rand(15, 21);
              voices.forEach((m, i) => padVoice(t + i * 0.4, m, dur, I.dry, { amp: 0.026, cut: rand(650, 1050), att: 6, rel: 8, pan: [-0.5, -0.17, 0.17, 0.5][i] }));
              sineBed(t, bass, dur, I.dry, 0.05, 6, 8);
              if (R() < 0.45) sineBed(t + rand(3, 8), voices[3] + 12, dur * 0.6, I.wet, 0.007, 5, 7);
              cur = pick(G[cur]);
              next = t + dur;
            }
          }
        };
      }
    },
    {
      id: 'undertow', name: 'Undertow', mood: 'Drones', desc: 'A low drone with slowly rising overtones',
      verb: 0.55, gain: 0.8, keyRoot: 72, keyScale: PENT,
      build(I) {
        const base = 65.41;
        const drone = (f, type, amp, rate, cut) => {
          const g = ctx.createGain(); g.gain.value = amp;
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut;
          [f, f * 1.0035].forEach((fr) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = fr; o.connect(lp); o.start(I.now); I.nodes.push(o); });
          lp.connect(g); g.connect(I.dry); I.nodes.push(g, lp);
          lfoTo(I, g.gain, rate, amp * 0.35);
        };
        drone(base, 'sine', 0.085, 0.041, 900);
        drone(base * 1.5, 'sine', 0.04, 0.031, 900);
        drone(base * 2, 'triangle', 0.026, 0.023, 520);
        const br = bed(I, PINK, 'bandpass', 450, 0.9, 0.018); br.g.connect(I.dry);
        lfoTo(I, br.fl.frequency, 0.017, 220);
        let next = I.now + 1.5, lastN = 0;
        const POS = [-0.5, -0.2, 0.2, 0.5];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        return {
          tick(now, h) {
            while (next < h) {
              const t = Math.max(next, now + 0.02);
              let n; do { n = pick([3, 4, 5, 6, 8, 9, 10, 12]); } while (n === lastN); lastN = n;
              const f = base * n, att = rand(5, 9), hold = rand(3, 8), rel = rand(7, 11);
              const amp = rand(0.012, 0.02) / Math.sqrt(n / 3);
              const o = ctx.createOscillator(); o.frequency.value = f;
              const vib = ctx.createOscillator(); vib.frequency.value = rand(4, 5.2);
              const vg = ctx.createGain(); vg.gain.value = f * 0.0014; vib.connect(vg); vg.connect(o.frequency);
              const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + att); g.gain.setValueAtTime(amp, t + att + hold); g.gain.linearRampToValueAtTime(0, t + att + hold + rel);
              o.connect(g); g.connect(pick(pans));
              const end = t + att + hold + rel + 0.1; o.start(t); vib.start(t); o.stop(end); vib.stop(end);
              cleanup(o, [o, vib, vg, g]);
              next = t + rand(4, 9);
            }
          }
        };
      }
    },
    {
      id: 'glass-garden', name: 'Glass Garden', mood: 'Bells', desc: 'Sparse glass bells over a soft hum',
      verb: 0.55, gain: 1.6, keyRoot: 76, keyScale: PENT,
      build(I) {
        const POS = [-0.7, -0.35, 0, 0.35, 0.7];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        const hum = (f, amp, rate) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = amp; o.connect(g); g.connect(I.dry); o.start(I.now); I.nodes.push(o, g); lfoTo(I, g.gain, rate, amp * 0.6); };
        hum(mtof(40), 0.03, 0.03); hum(mtof(47), 0.016, 0.022); hum(mtof(52) * 1.002, 0.008, 0.017);
        let next = I.now + 0.5, gong = I.now + rand(12, 20), deg = 4;
        return {
          tick(now, h) {
            while (next < h) {
              const t = Math.max(next, now + 0.02);
              const n = pickW([[1, 0.6], [2, 0.25], [3, 0.1], [4, 0.05]]), dir = R() < 0.5 ? -1 : 1;
              let tt = t;
              for (let k = 0; k < n; k++) {
                deg = reflect(deg + dir * pick([1, 1, 2]), 0, 9);
                const f = mtof(degMidi(76, PENT, deg));
                const v = rand(0.035, 0.07);
                const p = pick(pans);
                bell(tt, f, v, p, { ratio: 3.5, index: 1.3, decay: rand(3.5, 6), shimmer: 0.25 });
                bell(tt, f, v * 0.5, I.wet, { ratio: 3.5, index: 1.3, decay: rand(3.5, 6) });
                tt += rand(0.12, 0.26);
              }
              next = t + rand(1.4, 4.4);
            }
            while (gong < h) {
              const t = Math.max(gong, now + 0.02);
              bell(t, mtof(pick([52, 59, 57])), 0.05, pans[2], { ratio: 1.4, index: 2, decay: 9 });
              gong = t + rand(25, 42);
            }
          }
        };
      }
    },
    {
      id: 'wind-chimes', name: 'Wind Chimes', mood: 'Bells', desc: 'Tuned chimes stirred by a gusting wind',
      verb: 0.45, gain: 2.0, keyRoot: 74, keyScale: PENT,
      build(I) {
        const tubes = [74, 78, 81, 83, 86, 88].map((m) => mtof(m) * Math.pow(2, rand(-7, 7) / 1200));
        const POS = [-0.55, -0.3, -0.1, 0.1, 0.3, 0.55];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        const wind = bed(I, PINK, 'lowpass', 400, 0.5, 0.04); wind.g.connect(I.dry);
        const whistle = bed(I, PINK, 'bandpass', 900, 7, 0.006); whistle.g.connect(I.wet);
        let w = 0.3, mu = 0.32, cursor = I.now, lastTube = -1;
        return {
          tick(now, h) {
            const step = 0.1;
            if (cursor < now) cursor = now;
            while (cursor < h) {
              mu = clamp(mu + rand(-1, 1) * 0.012, 0.12, 0.6);
              w = clamp(w + 0.35 * (mu - w) * step + 0.24 * Math.sqrt(step) * gauss(), 0, 1);
              wind.fl.frequency.setTargetAtTime(220 + 900 * w, cursor, 0.35);
              wind.g.gain.setTargetAtTime(0.025 + 0.085 * w * w, cursor, 0.45);
              whistle.fl.frequency.setTargetAtTime(700 + 600 * w, cursor, 0.6);
              whistle.g.gain.setTargetAtTime(0.002 + 0.012 * w * w, cursor, 0.6);
              if (R() < (0.12 + 4.5 * w * w) * step) {
                let i; do { i = Math.floor(R() * tubes.length); } while (i === lastTube); lastTube = i;
                const t = cursor + rand(0, step), v = 0.03 + 0.08 * w * R();
                chime(t, tubes[i], v, pans[i]);
                if (R() < 0.25) chime(t + rand(0.04, 0.09), tubes[i], v * 0.45, pans[i]);
              }
              cursor += step;
            }
          }
        };
      }
    },
    {
      id: 'rain', name: 'Rain', mood: 'Places', desc: 'Steady rain, a gutter drip, far thunder',
      verb: 0.25, gain: 1.25, keyRoot: 69, keyScale: MINPENT,
      build(I) {
        const a = bed(I, PINK, 'highpass', 550, 0.5, 1);
        const alp = ctx.createBiquadFilter(); alp.type = 'lowpass'; alp.frequency.value = 7000;
        const ag = ctx.createGain(); ag.gain.value = 0.17; a.g.connect(alp); alp.connect(ag); ag.connect(I.dry); I.nodes.push(alp, ag);
        lfoTo(I, ag.gain, 0.05, 0.04);
        const b = bed(I, BROWN, 'lowpass', 260, 0.5, 0.16); b.g.connect(I.dry);
        const POS = [-0.8, -0.4, 0, 0.4, 0.8];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        let nDrop = I.now, nBub = I.now + 0.5, nDrip = I.now + 1.2, nThunder = I.now + rand(40, 120);
        const dripF = [1175, 1568, 1319];
        let dripI = 0;
        return {
          tick(now, h) {
            if (nDrop < now) nDrop = now;
            while (nDrop < h) { hit(nDrop, pick(pans), rand(2400, 8000), 1.2, rand(0.0018, 0.005), rand(0.025, 0.08)); nDrop += expo(16); }
            if (nBub < now) nBub = now;
            while (nBub < h) { bubble(nBub, rand(1300, 3600), rand(0.006, 0.02), pick(pans), rand(0.015, 0.03)); nBub += expo(1.4); }
            while (nDrip < h) {
              const t = Math.max(nDrip, now + 0.01);
              const f = dripF[dripI % 3] * rand(0.99, 1.01); dripI += R() < 0.7 ? 0 : 1;
              bubble(t, f, 0.05, pans[3], 0.06); hit(t, pans[3], 5000, 0.8, 0.003, 0.03, 'highpass');
              nDrip = t + pickW([[1.15, 0.4], [1.7, 0.3], [2.4, 0.2], [0.58, 0.1]]) * rand(0.92, 1.08);
            }
            while (nThunder < h) {
              const t = Math.max(nThunder, now + 0.05);
              const s = src(BROWN, t, true); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = rand(90, 140);
              const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32, t + 1.3); g.gain.setTargetAtTime(0.12, t + 1.4, 0.6); g.gain.setTargetAtTime(0, t + 3, 2.4);
              s.connect(lp); lp.connect(g); g.connect(I.dry); s.stop(t + 15); cleanup(s, [s, lp, g]);
              nThunder = t + rand(110, 220);
            }
          }
        };
      }
    },
    {
      id: 'shoreline', name: 'Shoreline', mood: 'Places', desc: 'Slow waves folding onto a stony beach',
      verb: 0.2, gain: 0.63, keyRoot: 77, keyScale: PENT,
      build(I) {
        const under = bed(I, BROWN, 'lowpass', 170, 0.5, 0.11); under.g.connect(I.dry);
        let next = I.now + 0.1;
        return {
          tick(now, h) {
            while (next < h) {
              const T = Math.max(next, now + 0.02);
              const P = rand(7, 12.5), amp = rand(0.22, 0.32), pan = rand(-0.35, 0.35);
              const p = panner(pan, I.dry);
              const body = src(PINK, T, true);
              const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4;
              lp.frequency.setValueAtTime(260, T); lp.frequency.exponentialRampToValueAtTime(rand(1500, 2400), T + 2.4); lp.frequency.exponentialRampToValueAtTime(320, T + P + 3);
              const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(amp, T + 2.4); g.gain.setTargetAtTime(0, T + 2.6, 2.3);
              body.connect(lp); lp.connect(g); g.connect(p); body.stop(T + P + 7);
              const foam = src(WHITE, T, true);
              const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = rand(2000, 2800);
              const fg = ctx.createGain(); fg.gain.setValueAtTime(0, T + 2.1); fg.gain.linearRampToValueAtTime(0.05, T + 2.8); fg.gain.setTargetAtTime(0, T + 2.9, 1.5);
              foam.connect(hp); hp.connect(fg); fg.connect(p); foam.stop(T + P + 7);
              cleanup(body, [body, lp, g]); cleanup(foam, [foam, hp, fg, p]);
              // stones dragged back by the receding water
              let tt = T + rand(4.2, 5);
              const endT = tt + rand(1.8, 2.8);
              while (tt < endT) { const k = 1 - (tt - T - 4) / 3.2; hit(tt, p, rand(1800, 5200), 2, rand(0.002, 0.005), 0.03 * Math.max(0.2, k)); tt += expo(30); }
              next = T + P;
            }
          }
        };
      }
    },
    {
      id: 'reading-room', name: 'Reading Room', mood: 'Places', desc: 'A quiet library: pages, footsteps, a chair',
      verb: 0.4, gain: 2.2, keyRoot: 67, keyScale: PENT,
      build(I) {
        const room = bed(I, BROWN, 'lowpass', 190, 0.5, 0.075); room.g.connect(I.dry);
        const air = bed(I, PINK, 'bandpass', 1100, 0.5, 0.007); air.g.connect(I.dry);
        [[100, 0.0026], [150, 0.001]].forEach(([f, a]) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = a; o.connect(g); g.connect(I.dry); o.start(I.now); I.nodes.push(o, g); });
        const POS = [-0.75, -0.35, 0, 0.35, 0.75];
        const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        const wpans = panPool(I.wet, POS); I.nodes.push(...wpans);
        const ev = { page: I.now + rand(4, 10), steps: I.now + rand(20, 40), creak: I.now + rand(25, 50), pencil: I.now + rand(8, 20), door: I.now + rand(60, 120) };
        function page(t) {
          const p = pick(pans);
          hit(t, p, 3000, 0.7, 0.03, 0.02);
          const s = src(WHITE, t + 0.08, true);
          const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
          const dur = rand(0.32, 0.55);
          bp.frequency.setValueAtTime(1700, t + 0.08); bp.frequency.exponentialRampToValueAtTime(4300, t + 0.08 + dur);
          const g = ctx.createGain(); g.gain.setValueAtTime(0, t + 0.08);
          for (let k = 0, n = Math.floor(dur / 0.018); k < n; k++) g.gain.setValueAtTime(rand(0.01, 0.05) * Math.sin(Math.PI * (k + 0.5) / n), t + 0.08 + k * 0.018);
          g.gain.setValueAtTime(0, t + 0.08 + dur);
          s.connect(bp); bp.connect(g); g.connect(p); s.stop(t + 0.15 + dur); cleanup(s, [s, bp, g]);
          hit(t + 0.1 + dur, p, 300, 0.7, 0.04, 0.05, 'lowpass');
        }
        function steps(t) {
          const n = 5 + Math.floor(rand(0, 5)), a = rand(-0.8, 0.8), b = -a, gap = rand(0.5, 0.6);
          for (let k = 0; k < n; k++) {
            const p = nearestPan(wpans, POS, a + (b - a) * (k / (n - 1)));
            const v = 0.06 * Math.sin(Math.PI * (k + 0.5) / n);
            hit(t + k * gap + rand(-0.02, 0.02), p, 170, 0.8, 0.05, v, 'lowpass');
            hit(t + k * gap + 0.012, p, 1300, 2, 0.008, v * 0.15);
          }
        }
        function creak(t) {
          const s = src(WHITE, t, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 24;
          bp.frequency.setValueAtTime(rand(250, 290), t); bp.frequency.linearRampToValueAtTime(rand(380, 460), t + 0.45);
          const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.12); g.gain.linearRampToValueAtTime(0.035, t + 0.38); g.gain.linearRampToValueAtTime(0, t + 0.5);
          s.connect(bp); bp.connect(g); g.connect(pick(wpans)); s.stop(t + 0.55); cleanup(s, [s, bp, g]);
        }
        function pencil(t) {
          const p = pick(pans); let tt = t;
          for (let k = 0, n = 6 + Math.floor(rand(0, 9)); k < n; k++) {
            const d = rand(0.06, 0.18);
            const s = src(WHITE, tt, true); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = rand(2600, 3400);
            const g = ctx.createGain(); g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(rand(0.005, 0.01), tt + d * 0.3); g.gain.linearRampToValueAtTime(0, tt + d);
            s.connect(hp); hp.connect(g); g.connect(p); s.stop(tt + d + 0.02); cleanup(s, [s, hp, g]);
            tt += d + rand(0.04, 0.16);
          }
        }
        function door(t) { const p = pick(wpans); hit(t, p, 120, 0.7, 0.12, 0.12, 'lowpass'); hit(t + 0.07, p, 2400, 3, 0.012, 0.012); }
        const rates = { page: [16, 34], steps: [45, 90], creak: [50, 100], pencil: [25, 55], door: [90, 170] };
        const fns = { page, steps, creak, pencil, door };
        return {
          tick(now, h) {
            for (const k in ev) while (ev[k] < h) { const t = Math.max(ev[k], now + 0.02); fns[k](t); ev[k] = t + rand(rates[k][0], rates[k][1]); }
          }
        };
      }
    },
    {
      id: 'moor-wind', name: 'Moor Wind', mood: 'Places', desc: 'Open wind over heath and stone',
      verb: 0.3, gain: 2.2, keyRoot: 64, keyScale: MINPENT,
      build(I) {
        const body = bed(I, PINK, 'bandpass', 450, 0.9, 0.1); body.g.connect(I.dry);
        const whistle = bed(I, PINK, 'bandpass', 900, 10, 0.01); whistle.g.connect(I.dry); whistle.g.connect(I.wet);
        const rumble = bed(I, BROWN, 'lowpass', 140, 0.5, 0.08); rumble.g.connect(I.dry);
        const POS = [-0.6, 0, 0.6]; const pans = panPool(I.dry, POS); I.nodes.push(...pans);
        let w = 0.35, mu = 0.35, cursor = I.now, ph = 0;
        return {
          tick(now, h) {
            const step = 0.12;
            if (cursor < now) cursor = now;
            while (cursor < h) {
              mu = clamp(mu + rand(-1, 1) * 0.01, 0.15, 0.7);
              w = clamp(w + 0.3 * (mu - w) * step + 0.2 * Math.sqrt(step) * gauss(), 0, 1);
              ph += step * 0.07;
              body.fl.frequency.setTargetAtTime(260 + 750 * w, cursor, 0.4);
              body.g.gain.setTargetAtTime(0.05 + 0.2 * w, cursor, 0.5);
              whistle.fl.frequency.setTargetAtTime(560 + 900 * w + 120 * Math.sin(ph), cursor, 0.7);
              whistle.g.gain.setTargetAtTime(0.004 + 0.05 * w * w, cursor, 0.6);
              rumble.g.gain.setTargetAtTime(0.04 + 0.14 * w, cursor, 0.4);
              if (w > 0.5 && R() < step * 1.5) hit(cursor + rand(0, step), pick(pans), rand(4000, 7000), 0.7, rand(0.05, 0.15), 0.012 * w, 'highpass');
              cursor += step;
            }
          }
        };
      }
    },
    {
      id: 'late-bus', name: 'Late Bus', mood: 'Lofi', desc: 'Dusty electric piano over a lazy boom-bap',
      verb: 0.16, gain: 0.27, keyRoot: 77, keyScale: PENT,
      build(I) {
        const tape = tapeBus(I, { cut: 2800, crackle: 0.06, hiss: 0.004 });
        const keys = ctx.createGain(); keys.connect(tape); I.nodes.push(keys);
        lfoTo(I, keys.gain, 3.1, 0.12);
        const kp = panPool(keys, [-0.35, -0.12, 0.12, 0.35]);
        const dr = panner(0, tape), hp = panner(0.25, tape); I.nodes.push(...kp, dr, hp);
        const prog = [[43, [58, 62, 65, 69]], [48, [58, 62, 64, 67]], [41, [57, 60, 64, 67]], [38, [53, 57, 60, 64]]];
        const KICK = [1, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.9, 0, 0, 0, 0, 0.2];
        const BO = { type: 'triangle', cut: 380, sub: 0.7 };
        let deg = 6;
        const run = clock(I, 72, 4, 0.3, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), ci = Math.floor(bar / 2) % prog.length, [root, ch] = prog[ci];
          const ht = t + rand(-0.006, 0.006), first = bar % 2 === 0;
          if (R() < KICK[st]) kick(ht, dr, 0.6, { f0: 115, f1: 45, decay: 0.42, click: 0.12 });
          if (st === 4 || st === 12) snare(ht + 0.012, dr, 0.2, { f: 1500, tau: 0.075, body: 180 });
          else if (st % 2 && R() < 0.07) snare(ht, dr, 0.04, { f: 1700, tau: 0.03, bodyAmt: 0 });
          if (st % 2 === 0) hat(ht, hp, st % 4 === 2 ? 0.05 : 0.035, 0.022); else if (R() < 0.22) hat(ht, hp, 0.018, 0.012);
          if (st === 0) ch.forEach((m, k) => epiano(t + k * 0.022 + rand(0, 0.01), m, first ? rand(0.42, 0.5) : rand(0.26, 0.32), sp * (first ? 15 : 9), kp[k]));
          if (st === 10 && !first && R() < 0.5) ch.slice(1).forEach((m, k) => epiano(t + k * 0.02, m, 0.22, sp * 5, kp[k + 1]));
          if (st === 0) bass(ht, root, 0.34, sp * 6, dr, BO);
          else if (st === 10) bass(ht, root + pick([7, 12, 0]), 0.28, sp * 3, dr, BO);
          else if (st === 14 && !first && R() < 0.5) bass(ht, prog[(ci + 1) % prog.length][0] + pick([-1, 2]), 0.24, sp * 1.5, dr, BO);
          if (bar % 4 >= 2 && st % 2 === 0 && R() < 0.16) { deg = reflect(deg + pick([-2, -1, 1, 2]), 3, 11); epiano(t, degMidi(65, PENT, deg), rand(0.28, 0.38), sp * pick([2, 3, 4]), pick(kp)); }
        });
        return { tick: run };
      }
    },
    {
      id: 'window-seat', name: 'Window Seat', mood: 'Lofi', desc: 'Soft piano, rain on the glass, a slow head-nod',
      verb: 0.2, gain: 0.51, keyRoot: 69, keyScale: MINPENT,
      build(I) {
        const tape = tapeBus(I, { cut: 2400, crackle: 0.045, hiss: 0.003, wow: 0.35 });
        const rain = bed(I, PINK, 'highpass', 1100, 0.5, 0.05);
        const rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 6000; rain.g.connect(rl); rl.connect(I.dry); I.nodes.push(rl);
        lfoTo(I, rain.g.gain, 0.04, 0.015);
        const kp = panPool(tape, [-0.4, -0.15, 0.15, 0.4]);
        const dr = panner(0, tape), rp = panner(-0.2, tape), shp = panner(0.3, tape); I.nodes.push(...kp, dr, rp, shp);
        const prog = [[45, [55, 59, 60, 64]], [41, [52, 57, 60, 64]], [40, [55, 59, 62, 64]], [38, [53, 57, 60, 64]]];
        let deg = 5;
        const run = clock(I, 66, 4, 0.26, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), [root, ch] = prog[Math.floor(bar / 2) % prog.length];
          const ht = t + rand(-0.007, 0.007), first = bar % 2 === 0;
          if (st === 0 || (st === 6 && R() < 0.7) || (st === 9 && R() < 0.6)) kick(ht, dr, st ? 0.4 : 0.5, { f0: 100, f1: 42, decay: 0.38 });
          if (st === 4 || st === 12) rim(ht + 0.01, rp, 0.16);
          if (st % 2 === 0) hit(ht, shp, 6200, 1.2, st % 4 === 2 ? 0.03 : 0.02, st % 4 === 2 ? 0.045 : 0.025);
          if (st === 0 && first) {
            piano(t, root, 0.32, kp[0], { sustain: 1.5, bright: 0.45 });
            ch.forEach((m, k) => piano(t + 0.04 + k * 0.035, m, rand(0.2, 0.26), kp[k], { sustain: 1.3, bright: 0.5 }));
          } else if (st === 8 && !first) ch.slice(2).forEach((m, k) => piano(t + k * 0.03, m, rand(0.15, 0.2), kp[k + 2], { sustain: 1.2, bright: 0.5 }));
          if (st === 0) bass(ht, root - 12, 0.32, sp * 7, dr, { cut: 260 });
          else if (st === 8 && !first) bass(ht, root - 5, 0.26, sp * 6, dr, { cut: 260 });
          if (bar % 4 !== 0 && st % 2 === 0 && R() < 0.13) { deg = reflect(deg + pick([-2, -1, 1, 1, 2]), 2, 10); piano(t, degMidi(69, MINPENT, deg), rand(0.22, 0.32), pick(kp), { sustain: 1.1, bright: 0.65 }); }
        });
        return { tick: run };
      }
    },
    {
      id: 'sunday-tape', name: 'Sunday Tape', mood: 'Lofi', desc: 'Warm chords, a bouncy beat, a little vibraphone',
      verb: 0.18, gain: 0.33, keyRoot: 75, keyScale: PENT,
      build(I) {
        const tape = tapeBus(I, { cut: 3400, crackle: 0.04, hiss: 0.003 });
        const keys = ctx.createGain(); keys.connect(tape); I.nodes.push(keys);
        lfoTo(I, keys.gain, 4.4, 0.1);
        const kp = panPool(keys, [-0.3, -0.1, 0.1, 0.3]);
        const dr = panner(0, tape), hp = panner(-0.25, tape), vib = panner(0.35, tape); I.nodes.push(...kp, dr, hp, vib);
        const prog = [[39, [55, 58, 62, 65]], [36, [51, 55, 58, 62]], [44, [56, 60, 63, 67]], [46, [56, 60, 63, 65]]];
        const STABS = [[0, 6, 10], [0, 3, 10], [0, 7, 14], [0, 10]];
        const BO = { type: 'triangle', cut: 450, sub: 0.6, decay: 0.4, floor: 0.6 };
        let pat = STABS[0], deg = 5;
        const run = clock(I, 86, 4, 0.22, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), [root, ch] = prog[bar % prog.length];
          const ht = t + rand(-0.005, 0.005);
          if (st === 0 && bar % 2 === 0) pat = pick(STABS);
          if (st === 0 || st === 8 || (st === 3 && R() < 0.3) || (st === 10 && R() < 0.6)) kick(ht, dr, 0.55, { f0: 120, f1: 46, decay: 0.34, click: 0.1 });
          if (st === 4 || st === 12) { snare(ht + 0.008, dr, 0.16, { f: 1700, tau: 0.06 }); clap(ht + 0.012, dr, 0.07); }
          hat(ht, hp, st % 4 === 2 ? 0.045 : st % 2 ? 0.016 : 0.03, st % 4 === 2 ? 0.03 : 0.012);
          if (pat.includes(st)) ch.forEach((m, k) => epiano(t + k * 0.012, m, st === 0 ? rand(0.36, 0.42) : rand(0.26, 0.32), sp * (st === 0 ? 5 : 2.5), kp[k]));
          if (st === 0) bass(ht, root, 0.32, sp * 5, dr, BO);
          else if (st === 7) bass(ht, root + 12, 0.2, sp * 1.5, dr, BO);
          else if (st === 10) bass(ht, root + 7, 0.26, sp * 4, dr, BO);
          if (st % 2 === 0 && R() < (bar % 4 >= 2 ? 0.3 : 0.08)) { deg = reflect(deg + pick([-2, -1, 1, 2]), 2, 11); mallet(t, mtof(degMidi(75, PENT, deg)), 0.13, vib, 0.8, { soft: true }); }
        });
        return { tick: run };
      }
    },
    {
      id: 'night-drive', name: 'Night Drive', mood: 'Electronic', desc: 'Synthwave: a pulsing bass, wide pads, city lights',
      verb: 0.22, gain: 0.42, keyRoot: 69, keyScale: MINPENT,
      build(I) {
        const out = ctx.createBiquadFilter(); out.type = 'lowpass'; out.frequency.value = 7500; out.connect(I.dry); I.nodes.push(out);
        const dr = panner(0, out), hp = panner(0.3, out), ap = panner(-0.25, out); I.nodes.push(dr, hp, ap);
        const arp = ctx.createGain(); arp.connect(ap); I.nodes.push(arp);
        arp.connect(echo(I, (60 / 96) * 0.75, 0.42, 2500, panner(0.45, out)));
        const prog = [[45, [57, 60, 64]], [41, [57, 60, 65]], [48, [55, 60, 64]], [43, [55, 59, 62]]];
        const ORDER = [0, 1, 2, 3, 2, 1];
        let arpOn = false;
        const run = clock(I, 96, 4, 0, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), [root, ch] = prog[Math.floor(bar / 2) % prog.length];
          if (st === 0 && bar % 2 === 0) ch.forEach((m, k) => padVoice(t, m, sp * 30, out, { amp: 0.017, cut: 1700, att: 0.6, rel: 1.6, pan: [-0.5, 0, 0.5][k] }));
          if (st === 0 && bar % 8 === 0) arpOn = bar % 16 === 8 || R() < 0.3;
          if (st % 2 === 0) bass(t, root - 12 + (st % 4 === 2 ? 12 : 0), st % 4 === 0 ? 0.22 : 0.17, sp * 1.6, dr, { type: 'sawtooth', cut: 260, env: 1400, envTau: 0.06, q: 3, sub: 0.5 });
          if (st === 0 || st === 8 || (st === 10 && R() < 0.3)) kick(t, dr, 0.6, { f0: 140, f1: 48, decay: 0.35, click: 0.15 });
          if (st === 4 || st === 12) { snare(t, dr, 0.2, { f: 2000, tau: 0.09, body: 200 }); snare(t, I.wet, 0.2, { f: 2000, tau: 0.09, bodyAmt: 0 }); }
          if (st % 4 === 2) hat(t, hp, 0.05, 0.05); else hat(t, hp, 0.015, 0.01);
          if (arpOn) { const tones = [...ch.map((m) => m + 12), ch[0] + 24]; pluck(t, tones[ORDER[s % 6]], 0.07, arp, { tau: 0.14, bright: 6, q: 3, voices: [['sawtooth', -7], ['square', 7]] }); }
        });
        return { tick: run };
      }
    },
    {
      id: 'low-orbit', name: 'Low Orbit', mood: 'Electronic', desc: 'Dub techno: soft kick, chord echoes, deep space',
      verb: 0.2, gain: 0.66, keyRoot: 72, keyScale: MINPENT,
      build(I) {
        const duck = ctx.createGain(); duck.connect(I.dry);
        const stabF = ctx.createBiquadFilter(); stabF.type = 'lowpass'; stabF.frequency.value = 1300; stabF.Q.value = 2; stabF.connect(duck);
        lfoTo(I, stabF.frequency, 0.025, 700);
        const stab = ctx.createGain(); stab.connect(stabF); I.nodes.push(duck, stabF, stab);
        const sp0 = 60 / 118 / 4;
        stab.connect(echo(I, sp0 * 3, 0.55, 1600, panner(-0.55, duck)));
        stab.connect(echo(I, sp0 * 6, 0.45, 1300, panner(0.55, duck)));
        const dr = panner(0, I.dry), hp = panner(0.2, I.dry); I.nodes.push(dr, hp);
        const atmos = bed(I, PINK, 'bandpass', 1800, 0.8, 0.01); atmos.g.connect(I.wet);
        lfoTo(I, atmos.fl.frequency, 0.03, 900);
        const chords = [[36, [51, 55, 58, 62]], [36, [51, 55, 58, 62]], [44, [51, 55, 58, 60]], [41, [51, 56, 60, 63]]];
        const PATS = [[3, 10], [2, 7, 13], [6, 14], [3, 6, 11]];
        let pat = PATS[0];
        const run = clock(I, 118, 4, 0.06, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), [root, ch] = chords[Math.floor(bar / 2) % chords.length];
          if (st === 0 && bar % 4 === 0) pat = pick(PATS);
          if (st % 4 === 0) {
            kick(t, dr, 0.55, { f0: 120, f1: 48, decay: 0.3 });
            duck.gain.setValueAtTime(0.4, t); duck.gain.setTargetAtTime(1, t + 0.02, 0.1);
          }
          if (st % 4 === 2) { hat(t, hp, 0.045, 0.045, 9000); if (R() < 0.85) bass(t, root > 40 ? root - 12 : root, 0.26, sp * 1.2, dr, { cut: 180 }); } else if (R() < 0.5) hat(t, hp, 0.012, 0.008, 9000);
          if ((st === 4 || st === 12) && bar % 8 >= 4) clap(t, I.wet, 0.05);
          if (pat.includes(st)) ch.forEach((m) => pluck(t, m, 0.05, stab, { tau: 0.12, bright: 3, q: 1, voices: [['sawtooth', -5], ['sawtooth', 5]] }));
        });
        return { tick: run };
      }
    },
    {
      id: 'circuit-garden', name: 'Circuit Garden', mood: 'Electronic', desc: 'Interlocking bleeps in shifting patterns',
      verb: 0.28, gain: 0.89, keyRoot: 74, keyScale: DORIAN,
      build(I) {
        const sp0 = 60 / 104 / 4;
        const eIn = echo(I, sp0 * 3, 0.42, 3000, panner(0.45, I.dry));
        const dr = panner(0, I.dry), hp = panner(-0.3, I.dry); I.nodes.push(dr, hp);
        const layers = [
          { len: 16, k: 5, base: 74, deg: 3, vel: 0.11, pan: -0.4, o: { voices: [['sine', 0]], tau: 0.09, bright: 12 } },
          { len: 13, k: 4, base: 62, deg: 4, vel: 0.05, pan: 0.35, o: { voices: [['square', 0]], tau: 0.05, bright: 3 } },
          { len: 11, k: 3, base: 50, deg: 2, vel: 0.15, pan: 0, o: { voices: [['sine', 0], ['triangle', 2]], tau: 0.25, bright: 6 } },
          { len: 7, k: 2, base: 86, deg: 2, vel: 0.06, pan: 0.6, o: { voices: [['triangle', 0]], tau: 0.04, bright: 10 } }
        ];
        layers.forEach((L) => {
          L.pat = euclid(L.k, L.len, Math.floor(rand(0, L.len)));
          const g = ctx.createGain(), p = panner(L.pan, I.dry); g.connect(p); I.nodes.push(g, p);
          const send = ctx.createGain(); send.gain.value = 0.5; g.connect(send); send.connect(eIn); I.nodes.push(send);
          L.out = g;
        });
        let kickPat = euclid(3, 16, 0);
        const run = clock(I, 104, 4, 0.08, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16);
          if (st === 0 && bar % 8 === 0) {
            const L = pick(layers); L.k = clamp(L.k + pick([-1, 1]), 2, Math.ceil(L.len / 2)); L.pat = euclid(L.k, L.len, Math.floor(rand(0, L.len)));
            kickPat = euclid(pick([3, 3, 4, 5]), 16, pick([0, 0, 2]));
            const dur = sp * 16 * 8;
            sineBed(t, 50, dur, I.dry, 0.022, 3, 4); sineBed(t, 57, dur, I.dry, 0.01, 4, 4);
          }
          layers.forEach((L) => {
            if (!L.pat[s % L.len]) return;
            L.deg = reflect(L.deg + pickW([[1, 0.3], [-1, 0.3], [2, 0.15], [-2, 0.15], [0, 0.1]]), 0, 9);
            pluck(t, degMidi(L.base, DORIAN, L.deg), L.vel * rand(0.7, 1), L.out, L.o);
          });
          if (kickPat[st]) kick(t, dr, 0.4, { f0: 95, f1: 45, decay: 0.25 });
          if (R() < 0.5) hat(t, hp, rand(0.008, 0.022), 0.006, 9500);
          if (R() < 0.03) for (let k = 1; k < 4; k++) hat(t + (k * sp) / 3, hp, 0.02, 0.005, 8000);
          if (st === 12 && R() < 0.5) hit(t, I.wet, 2500, 3, 0.02, 0.08);
        });
        return { tick: run };
      }
    },
    {
      id: 'polar-lights', name: 'Polar Lights', mood: 'Electronic', desc: 'A slow-sweeping sequencer under cold pads',
      verb: 0.4, gain: 0.94, keyRoot: 64, keyScale: MINPENT,
      build(I) {
        const seqF = ctx.createBiquadFilter(); seqF.type = 'lowpass'; seqF.frequency.value = 950; seqF.Q.value = 5; seqF.connect(I.dry);
        lfoTo(I, seqF.frequency, 0.018, 650); lfoTo(I, seqF.frequency, 0.071, 180);
        const seq = ctx.createGain(); seq.connect(seqF); I.nodes.push(seqF, seq);
        const sp0 = 60 / 112 / 4;
        seq.connect(echo(I, sp0 * 3, 0.45, 2200, panner(0.5, I.dry)));
        seq.connect(echo(I, sp0 * 4, 0.35, 1800, panner(-0.5, I.dry)));
        const bp = panPool(I.dry, [-0.6, 0, 0.6]); I.nodes.push(...bp);
        const pools = [[40, 47, 52, 55, 59], [36, 43, 48, 52, 55], [38, 45, 50, 54, 57], [35, 42, 47, 50, 54]];
        const ORDER = [0, 2, 1, 3, 0, 2, 4, 2, 0, 3, 1, 4, 0, 2, 3, 1];
        const run = clock(I, 112, 4, 0, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), pool = pools[Math.floor(bar / 4) % pools.length];
          pluck(t, pool[ORDER[st]], st % 4 === 0 ? 0.09 : 0.06, seq, { tau: 0.16, bright: 10, q: 1, voices: [['sawtooth', -4], ['sawtooth', 4]] });
          if (st === 0 && bar % 4 === 0) {
            const dur = sp * 64;
            pool.slice(2).forEach((m, k) => padVoice(t + k * 0.3, m + 12, dur, I.dry, { amp: 0.014, cut: 1100, att: 3, rel: 4, pan: [-0.5, 0, 0.5][k] }));
            sineBed(t, pool[0], dur, I.dry, 0.03, 2, 3);
          }
          if (st % 4 === 0 && R() < 0.06) { const f = mtof(pick(pool) + 36), p = pick(bp); bell(t, f, 0.03, p, { ratio: 3.5, index: 1, decay: 4 }); bell(t, f, 0.02, I.wet, { ratio: 3.5, index: 1, decay: 4 }); }
        });
        return { tick: run };
      }
    },
    {
      id: 'pixel-hearth', name: 'Pixel Hearth', mood: 'Electronic', desc: 'Gentle 8-bit arpeggios by a warm fire',
      verb: 0.18, gain: 0.83, keyRoot: 72, keyScale: PENT,
      build(I) {
        const out = ctx.createBiquadFilter(); out.type = 'lowpass'; out.frequency.value = 5200; out.connect(I.dry); I.nodes.push(out);
        const ap = panner(-0.3, out), lp = panner(0.3, out), dr = panner(0, out); I.nodes.push(ap, lp, dr);
        const prog = [[48, [60, 64, 67]], [45, [57, 60, 64]], [41, [57, 60, 65]], [43, [55, 59, 62]]];
        let deg = 5;
        const run = clock(I, 112, 4, 0, (t, s, sp) => {
          const st = s % 16, bar = Math.floor(s / 16), [root, ch] = prog[bar % prog.length];
          const tones = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24, ch[2] + 12, ch[1] + 12];
          pluck(t, tones[s % 6], st % 4 === 0 ? 0.04 : 0.03, ap, { voices: [['square', 0]], tau: 0.09, bright: 4, q: 0.5 });
          if (st % 2 === 0) pluck(t, root - 12 + (st % 8 === 4 ? 7 : 0), 0.22, dr, { voices: [['triangle', 0]], tau: 0.2, bright: 10, q: 0.5 });
          if (bar % 4 >= 2 && st % 2 === 0 && R() < 0.45) { deg = reflect(deg + pick([-2, -1, 1, 2]), 2, 9); pluck(t, degMidi(72, PENT, deg), 0.04, lp, { voices: [['square', 0], ['square', 8]], tau: 0.25, bright: 3, q: 0.5 }); }
          if (st === 0 || st === 8 || (st === 10 && R() < 0.5)) kick(t, dr, 0.4, { f0: 180, f1: 50, decay: 0.15 });
          if (st === 4 || st === 12) hit(t, dr, 2500, 0.5, 0.06, 0.12);
          if (st % 2 === 0) hat(t, dr, 0.025, 0.01, 9000);
        });
        return { tick: run };
      }
    },
    {
      id: 'after-hours', name: 'After Hours', mood: 'Jazz', desc: 'A brushed trio: walking bass, ride, electric piano',
      verb: 0.3, gain: 0.47, keyRoot: 70, keyScale: PENT,
      build(I) {
        const keys = ctx.createGain(); keys.connect(I.dry); I.nodes.push(keys);
        const kp = panPool(keys, [-0.35, -0.12, 0.12, 0.35]);
        const dr = panner(0.1, I.dry), rd = panner(0.4, I.dry), bp = panner(-0.08, I.dry); I.nodes.push(...kp, dr, rd, bp);
        const prog = [
          [36, [51, 55, 58, 62], [0, 2, 3, 5, 7, 9, 10]],
          [41, [51, 55, 57, 62], [0, 2, 4, 5, 7, 9, 10]],
          [34, [50, 53, 57, 60], [0, 2, 4, 5, 7, 9, 11]],
          [43, [53, 56, 59, 64], [0, 1, 4, 5, 7, 8, 10]]
        ];
        const COMP = [[0, 3], [3, 6], [1, 4], [2, 7], [0, 5], [3]];
        const fold = (m) => { while (m > 48) m -= 12; while (m < 31) m += 12; return m; };
        const pcsOf = (root, sc) => sc.map((x) => (root + x) % 12);
        let line = [36, 39, 43, 40], comp = COMP[0], phrase = 0, mel = 70, prev = 36;
        function ride(t, a) { hit(t, rd, 5200, 0.9, 0.16, a); hit(t, rd, 9500, 0.6, 0.05, a * 0.6, 'highpass'); }
        const run = clock(I, 104, 2, 0.33, (t, s, sp) => {
          const st = s % 8, bar = Math.floor(s / 8), ci = bar % prog.length, [root, ch, sc] = prog[ci];
          const pcs = pcsOf(root, sc), chordPcs = pcsOf(root, [0, 3, 4, 7, 10, 11]).filter((p) => pcs.includes(p));
          if (st === 0) {
            const a = fold(root + 12 * Math.round((prev - root) / 12)), target = fold(prog[(ci + 1) % prog.length][0]);
            const b1 = fold(nearestPc(a + pick([3, 4, 7]), chordPcs));
            const b2 = fold(nearestPc(b1 + (target > b1 ? 2 : -2), pcs));
            line = [a, b1, b2, target + pick([-1, 1])]; prev = line[3];
            comp = pick(COMP);
            if (bar % 4 === 2 && R() < 0.6) phrase = 10;
          }
          if (st % 2 === 0) bass(t, line[st / 2], 0.4, sp * 1.8, bp, { type: 'triangle', cut: 600, env: 400, decay: 0.3, floor: 0.35, sub: 0.5, rel: 0.05 });
          if (st % 2 === 0 || st === 3 || st === 7) ride(t, st === 2 || st === 6 ? 0.05 : 0.035);
          if (st === 2 || st === 6) { swish(t - 0.06, dr, 0.035, 0.16); hit(t, dr, 7000, 1.5, 0.01, 0.03); }
          if (st % 2 === 0) thump(t, dr, 60, 0.1, 0.06);
          if (comp.includes(st)) ch.forEach((m, k) => epiano(t + k * 0.008, m, rand(0.28, 0.36), sp * pick([1.2, 2.5]), kp[k], { bark: 0.7 }));
          if (phrase > 0) {
            phrase--;
            if (R() < 0.55) { mel = nearestPc(reflect(mel + pick([-2, -1, 1, 2, 3, -3]), 65, 79), pcs); epiano(t, mel, rand(0.3, 0.38), sp * 0.9, kp[3]); }
          }
        });
        return { tick: run };
      }
    },
    {
      id: 'blue-hour', name: 'Blue Hour', mood: 'Jazz', desc: 'Bossa nova: nylon chords, rim clicks and a shaker',
      verb: 0.25, gain: 0.44, keyRoot: 72, keyScale: PENT,
      build(I) {
        const gp = panPool(I.dry, [-0.35, -0.15, 0.05, 0.25]);
        const dr = panner(0, I.dry), rp = panner(-0.25, I.dry), shp = panner(0.4, I.dry), fp = panner(0.15, I.dry); I.nodes.push(...gp, dr, rp, shp, fp);
        const prog = [[38, [53, 57, 60, 64]], [43, [53, 57, 59, 64]], [36, [52, 55, 59, 62]], [45, [55, 58, 61, 64]]];
        const CLAVE = [0, 3, 6, 10, 13];
        const GUIT = [[0, 2, 3, 5, 6], [0, 2, 4, 5, 7]];
        const BASS = { 0: [0, 2.6], 3: [7, 0.9], 4: [7, 2.6], 7: [0, 0.9] };
        const NYLON = { voices: [['triangle', 0], ['sawtooth', 3]], tau: 0.45, bright: 3, q: 0.7 };
        let deg = 5, flute = false;
        const run = clock(I, 132, 2, 0.04, (t, s, sp) => {
          const st = s % 8, bar = Math.floor(s / 8), [root, ch] = prog[Math.floor(bar / 2) % prog.length];
          if (st === 0 && bar % 4 === 0) flute = bar % 8 === 4 && R() < 0.8;
          if (CLAVE.includes(s % 16)) rim(t, rp, 0.1);
          hit(t, shp, 5500, 1, 0.025, 0.035); hit(t + sp / 2, shp, 5500, 1, 0.018, 0.02);
          const b = BASS[st];
          if (b) { const m = root + (b[0] && root + 7 > 45 ? -5 : b[0]); bass(t, m, 0.34, sp * b[1], dr, { type: 'triangle', cut: 500, decay: 0.4, floor: 0.5, sub: 0.5 }); kick(t, dr, 0.22, { f0: 90, f1: 45, decay: 0.25 }); }
          if (GUIT[bar % 2].includes(st)) ch.slice().reverse().forEach((m, k) => pluck(t + k * 0.011, m, st === 0 ? 0.05 : 0.04, gp[3 - k], NYLON));
          if (flute && R() < 0.5) { deg = reflect(deg + pick([-2, -1, 1, 2]), 3, 10); const m = degMidi(72, PENT, deg), d = sp * pick([1, 2, 3]); bass(t, m, 0.05, d, fp, { type: 'triangle', cut: 2500, att: 0.06, rel: 0.15 }); bass(t, m, 0.03, d, I.wet, { type: 'triangle', cut: 2500, att: 0.06, rel: 0.15 }); }
        });
        return { tick: run };
      }
    }
  ];

  // ---------- music player ----------
  let current = null; // {def, I, ctl}
  let fileBuffer = null;
  const FILE_DEF = { id: 'file', name: 'Your file', mood: 'Yours', desc: 'Looping in your browser', verb: 0.0, gain: 1, keyRoot: 74, keyScale: PENT,
    build(I) { if (!fileBuffer) return { tick() {} }; const s = ctx.createBufferSource(); s.buffer = fileBuffer; s.loop = true; s.connect(I.dry); s.start(I.now); I.nodes.push(s); return { tick() {} }; } };

  function startTrack(def, now) {
    const fade = ctx.createGain(); fade.gain.value = 0; fade.connect(musicIn);
    const send = ctx.createGain(); send.gain.value = def.verb; fade.connect(send); send.connect(verbMIn);
    const wetFade = ctx.createGain(); wetFade.gain.value = 0; wetFade.connect(verbMIn);
    const dry = ctx.createGain(); dry.gain.value = def.gain || 1; dry.connect(fade);
    const wet = ctx.createGain(); wet.gain.value = def.gain || 1; wet.connect(wetFade);
    const I = { now, dry, wet, nodes: [], fade, wetFade, send };
    const ctl = def.build(I);
    [fade.gain, wetFade.gain].forEach((p) => { p.setValueAtTime(0, now); p.linearRampToValueAtTime(1, now + 3.5); });
    return { def, I, ctl, alive: true };
  }
  const retiring = [];
  function retire(tr, now) {
    tr.alive = false;
    holdAndRamp(tr.I.fade.gain, now, 0, 0.8);
    holdAndRamp(tr.I.wetFade.gain, now, 0, 0.8);
    tr.endAt = now + 6;
    retiring.push(tr);
  }
  function reap(now) {
    for (let i = retiring.length - 1; i >= 0; i--) {
      const tr = retiring[i];
      if (now >= tr.endAt) {
        for (const n of tr.I.nodes) { try { if (n.stop) n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} }
        [tr.I.fade, tr.I.wetFade, tr.I.send, tr.I.dry, tr.I.wet].forEach((n) => { try { n.disconnect(); } catch (e) {} });
        retiring.splice(i, 1);
      }
    }
  }

  const api = {
    ctx, analyser, tracks: TRACKS.map((t) => ({ id: t.id, name: t.name, mood: t.mood, desc: t.desc })),
    play(id, now) {
      now = now == null ? ctx.currentTime : now;
      if (current && current.def.id === id && current.alive) return;
      if (current) { retire(current, now); current = null; }
      if (!id || id === 'silence') return;
      const def = id === 'file' ? FILE_DEF : TRACKS.find((t) => t.id === id);
      if (!def) return;
      current = startTrack(def, now + 0.05);
    },
    stop(now) { now = now == null ? ctx.currentTime : now; if (current) { retire(current, now); current = null; } },
    playing() { return current ? current.def.id : null; },
    setFileBuffer(buf) { fileBuffer = buf; if (current && current.def.id === 'file') { const n = ctx.currentTime; retire(current, n); current = startTrack(FILE_DEF, n + 0.05); } },
    hasFile() { return !!fileBuffer; },
    tick(now, ahead) {
      now = now == null ? ctx.currentTime : now;
      const h = now + (ahead || 1.2);
      if (current && current.alive) { try { current.ctl.tick(now, h); } catch (e) { if (opt.onError) opt.onError(e); } }
      reap(now);
    },
    setMusicVolume(v, now) { now = now == null ? ctx.currentTime : now; musicBus.gain.setTargetAtTime(v * v * 1.0, now, 0.08); },
    setKeysVolume(v, now) { now = now == null ? ctx.currentTime : now; keysBus.gain.setTargetAtTime(v * v * 1.1, now, 0.05); },
    level() {
      const d = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(d);
      let s = 0; for (let i = 0; i < d.length; i++) { const x = (d[i] - 128) / 128; s += x * x; }
      return Math.sqrt(s / d.length);
    }
  };

  // ---------- key sounds ----------
  const KPOS = [-0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45];
  const keyTrim = ctx.createGain(); keyTrim.connect(keysIn);
  const kpans = panPool(keyTrim, KPOS);
  const kp = (p) => nearestPan(kpans, KPOS, p || 0);
  const ks = { deg: 4 };
  function harmony() { const d = current && current.alive ? current.def : null; return { root: d ? d.keyRoot : 74, scale: d ? d.keyScale : PENT }; }
  const SENDS = { notes: 0.42, typewriter: 0.1, clicks: 0.08, drops: 0.35 };
  const TRIM = { notes: 0.35, typewriter: 1.35, clicks: 2.5, drops: 1.3 };

  const KEYSETS = {
    notes(kind, t, i) {
      const { root, scale } = harmony(), N = scale.length, v = i.vel, d = kp(i.pan);
      if (kind === 'char') {
        const c = i.code || 97;
        ks.deg = reflect(ks.deg + [1, -1, 2, 0, -2, 1, -1, 1, 3, -1, -2][c % 11], 0, 2 * N);
        mallet(t, mtof(degMidi(root, scale, ks.deg)), v * 0.5, d, 0.42);
      } else if (kind === 'punct') {
        ks.deg = N;
        mallet(t, mtof(root + 12), v * 0.45, d, 0.9);
        mallet(t + 0.004, mtof(root + 19), v * 0.16, d, 0.7, { soft: true });
      } else if (kind === 'space') {
        mallet(t, mtof(degMidi(root - 12, scale, pick([0, 0, 3]))), v * 0.3, kp((i.pan || 0) * 0.5), 0.55, { soft: true });
      } else if (kind === 'enter') {
        [0, 2, 3, 5].forEach((dg, k) => mallet(t + k * 0.075, mtof(degMidi(root, scale, dg)), v * 0.42 * (1 - k * 0.1), kp(-0.3 + k * 0.2), 0.9));
        ks.deg = 0;
      } else if (kind === 'back') {
        ks.deg = reflect(ks.deg - 1, 0, 2 * N);
        mallet(t, mtof(degMidi(root, scale, ks.deg)), v * 0.3, d, 0.12, { soft: true, muted: true });
      }
    },
    typewriter(kind, t, i) {
      const v = i.vel, d = kp(i.pan), code = i.code || 0;
      if (kind === 'enter') {
        bell(t, 2350, 0.06 * v + 0.03, d, { ratio: 2.01, index: 0.5, decay: 1.5 });
        let tt = t + 0.08;
        for (let k = 0; k < 16; k++) { hit(tt, d, rand(2500, 3800), 2.5, 0.004, 0.09 * v); tt += 0.024 - k * 0.0008; }
        const s = src(WHITE, t + 0.08, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t + 0.08); g.gain.linearRampToValueAtTime(0.035 * v, t + 0.15); g.gain.linearRampToValueAtTime(0, tt);
        s.connect(bp); bp.connect(g); g.connect(d); s.stop(tt + 0.02); cleanup(s, [s, bp, g]);
        thump(tt + 0.02, d, 95, 0.45 * v, 0.04); hit(tt + 0.02, d, 1400, 1.5, 0.012, 0.22 * v);
        return;
      }
      const space = kind === 'space', back = kind === 'back';
      const f = space ? 900 : back ? 1300 : 1700 + (code % 9) * 170 + rand(-60, 60);
      hit(t, d, f, 1.1, space ? 0.016 : 0.009, (space ? 0.26 : back ? 0.24 : 0.36) * v);
      hit(t, d, 5200, 0.7, 0.0025, 0.16 * v, 'highpass');
      thump(t, d, space ? 110 : 160, (space ? 0.42 : 0.26) * v, 0.03);
      if (!space) hit(t + 0.002, d, 900 + (code % 5) * 90, 14, 0.03, 0.045 * v);
      hit(t + rand(0.018, 0.03), d, f * 1.3, 1.5, 0.004, 0.1 * v);
    },
    clicks(kind, t, i) {
      const v = i.vel, d = kp((i.pan || 0) * 0.6), code = i.code || 0;
      const f = kind === 'space' ? 430 : kind === 'back' ? 1500 : kind === 'punct' ? 1150 : 760 + (code % 7) * 110;
      hit(t, d, f, 5, 0.012, 0.42 * v);
      thump(t, d, f * 0.98, 0.16 * v, 0.022, 0.85);
      if (kind === 'enter') { hit(t + 0.09, d, 560, 5, 0.014, 0.4 * v); thump(t + 0.09, d, 540, 0.16 * v, 0.03, 0.85); }
    },
    drops(kind, t, i) {
      const { root, scale } = harmony(), v = i.vel, d = kp(i.pan), code = i.code || 97;
      const splash = (tt, a) => hit(tt, d, 6500, 0.7, 0.002, a, 'highpass');
      if (kind === 'enter') { [0, 0.09, 0.21].forEach((o, k) => { bubble(t + o, mtof(degMidi(root, scale, 7 - k * 2)), 0.32 * v * (1 - k * 0.2), d, 0.045); splash(t + o, 0.03 * v); }); return; }
      if (kind === 'space') { bubble(t, rand(480, 600), 0.34 * v, d, 0.07); splash(t, 0.025 * v); return; }
      if (kind === 'back') { bubble(t, mtof(degMidi(root, scale, 3)), 0.2 * v, d, 0.03, true); return; }
      const deg = kind === 'punct' ? scale.length : code % (scale.length * 2);
      bubble(t, mtof(degMidi(root, scale, deg)), 0.3 * v, d, 0.04);
      splash(t, 0.035 * v);
    }
  };
  let keySet = 'notes';
  api.setKeySet = (id, now) => { keySet = id; now = now == null ? ctx.currentTime : now; keysSend.gain.setTargetAtTime(SENDS[id] || 0.2, now, 0.05); keyTrim.gain.setTargetAtTime(TRIM[id] || 1, now, 0.03); };
  api.key = (kind, info, at) => {
    if (keySet === 'off' || !KEYSETS[keySet]) return;
    const t = at == null ? ctx.currentTime + 0.005 : at;
    try { KEYSETS[keySet](kind, t, info || { vel: 0.6 }); } catch (e) { if (opt.onError) opt.onError(e); }
  };
  api.demoKeys = (id) => {
    const set = KEYSETS[id]; if (!set) return;
    const text = 'logn. ', t0 = ctx.currentTime + 0.05;
    [...text].forEach((ch, k) => {
      const kind = ch === ' ' ? 'space' : ch === '.' ? 'punct' : 'char';
      set(kind, t0 + k * 0.16, { vel: 0.6, code: ch.charCodeAt(0), pan: -0.3 + k * 0.1 });
    });
    set('enter', t0 + text.length * 0.16 + 0.1, { vel: 0.6, pan: 0.2 });
  };
  api.goalChime = () => {
    const { root, scale } = harmony(), t = ctx.currentTime + 0.05;
    [0, 2, 4, 5, 7].forEach((dg, k) => mallet(t + k * 0.11, mtof(degMidi(root, scale, dg)), 0.25, kp(-0.4 + k * 0.2), 1.1));
  };
  api.setKeySet('notes', 0);
  return api;
}
/*@ENGINE-END@*/
