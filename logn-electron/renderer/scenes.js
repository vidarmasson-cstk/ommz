/*@SCENES-START@*/
// Logn scenes: procedural backdrops. Each scene draws a static base, and optionally an animated
// low-resolution layer (fog, aurora, colour fields) and a full-resolution particle layer (snow, stars).
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SceneKit = (() => {
  const TAU = Math.PI * 2;
  function vignette(g, w, h, inner, outer, color) {
    const rg = g.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * inner, w * 0.5, h * 0.5, Math.max(w, h) * outer);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, color);
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  }
  function vgrad(g, y0, y1, stops) { const lg = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => lg.addColorStop(o, c)); return lg; }
  function ridgeY(x, w, y0, amp, ph) { const u = x / w; return y0 + amp * (Math.sin(u * 5.1 + ph[0]) * 0.55 + Math.sin(u * 11.3 + ph[1]) * 0.3 + Math.sin(u * 23.7 + ph[2]) * 0.15); }
  function ridge(g, w, h, y0, amp, fill, ph) {
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += Math.max(2, w / 300)) g.lineTo(x, ridgeY(x, w, y0, amp, ph));
    g.lineTo(w, h); g.closePath(); g.fillStyle = fill; g.fill();
  }
  // a bare winter tree, drawn by recursive branching
  function tree(g, x, y, hgt, color, r, s) {
    g.strokeStyle = color; g.lineCap = 'round';
    function branch(x0, y0, ang, len, wid, depth) {
      if (depth <= 0 || len < 1.2 * s) return;
      const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
      const mx = (x0 + x1) / 2 + (r() - 0.5) * len * 0.12, my = (y0 + y1) / 2 + (r() - 0.5) * len * 0.12;
      g.lineWidth = Math.max(0.35 * s, wid); g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();
      const n = depth > 3 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const t = 0.45 + r() * 0.5;
        const bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t;
        const spread = (0.28 + r() * 0.45) * (i % 2 ? 1 : -1);
        branch(bx, by, ang + spread, len * (0.5 + r() * 0.22), wid * 0.62, depth - 1);
      }
      branch(x1, y1, ang + (r() - 0.5) * 0.3, len * (0.66 + r() * 0.12), wid * 0.7, depth - 1);
    }
    branch(x, y, -Math.PI / 2 + (r() - 0.5) * 0.12, hgt * 0.38, Math.max(0.8 * s, hgt * 0.022), 7);
  }
  function stars(g, w, h, r, count, maxY, s) {
    for (let i = 0; i < count; i++) {
      const x = r() * w, y = Math.pow(r(), 1.3) * maxY, a = 0.18 + r() * 0.7, rad = (0.25 + Math.pow(r(), 3) * 1.1) * s;
      const tint = r(); g.fillStyle = tint < 0.15 ? `rgba(255,226,190,${a})` : tint < 0.35 ? `rgba(190,210,255,${a})` : `rgba(240,244,255,${a})`;
      g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    }
  }
  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (p, sh) => (p >> sh) & 255;
    const m = (sh) => Math.round(ch(pa, sh) + (ch(pb, sh) - ch(pa, sh)) * t);
    return [m(16), m(8), m(0)];
  }
  // slowly drifting colour fields, a nod to chromatherapy-style backdrops
  function chroma(ground, pal, alpha) {
    const blobs = pal.map((_, i) => ({ w1: TAU / (70 + i * 23), w2: TAU / (95 + i * 17), w3: TAU / (60 + i * 29), p1: i * 1.7, p2: i * 2.3 + 1, p3: i * 0.9 }));
    return function (g, w, h, t) {
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = ground; g.fillRect(0, 0, w, h);
      const n = pal.length, step = t / 80, k = Math.floor(step), f = step - k, sm = f * f * (3 - 2 * f);
      blobs.forEach((b, i) => {
        const x = w * (0.5 + 0.45 * Math.sin(t * b.w1 + b.p1)), y = h * (0.5 + 0.42 * Math.sin(t * b.w2 + b.p2));
        const rad = Math.max(w, h) * (0.5 + 0.16 * Math.sin(t * b.w3 + b.p3));
        const [cr, cg, cb] = mixHex(pal[(i + k) % n], pal[(i + k + 1) % n], sm);
        const rg = g.createRadialGradient(x, y, 0, x, y, rad);
        rg.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha})`); rg.addColorStop(0.55, `rgba(${cr},${cg},${cb},${alpha * 0.45})`); rg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        g.fillStyle = rg; g.fillRect(0, 0, w, h);
      });
    };
  }

  const LIGHT = { glass: 'rgba(250,251,252,.74)', edge: 'rgba(30,40,50,.10)', ui: '#24303a', uiSoft: 'rgba(36,48,58,.62)', uiFaint: 'rgba(36,48,58,.12)', shadow: '0 24px 60px -28px rgba(18,28,38,.45)' };
  const DARK = { glass: 'rgba(16,20,28,.66)', edge: 'rgba(230,236,244,.12)', ui: '#e8edf3', uiSoft: 'rgba(232,237,243,.64)', uiFaint: 'rgba(232,237,243,.14)', shadow: '0 24px 60px -28px rgba(0,0,0,.7)' };

  const list = [
    {
      id: 'paper', name: 'Paper', kind: 'still', tone: 'light',
      vars: { ground: '#f3f2ee', ink: '#25231f', caret: '#7d6a55', accent: '#6f6255', sel: 'rgba(125,106,85,.18)' },
      base(g, w, h, r) {
        g.fillStyle = '#f3f2ee'; g.fillRect(0, 0, w, h);
        const s = Math.max(w, h) / 1400;
        const lg = g.createRadialGradient(w * 0.42, h * 0.32, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
        lg.addColorStop(0, 'rgba(255,255,255,.6)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = lg; g.fillRect(0, 0, w, h);
        g.lineCap = 'round';
        const n = Math.floor((w * h) / 2400);
        for (let i = 0; i < n; i++) {
          const x = r() * w, y = r() * h, a = r() * Math.PI, l = (4 + r() * 18) * s;
          g.strokeStyle = r() < 0.55 ? `rgba(110,100,88,${0.03 + r() * 0.06})` : `rgba(255,255,255,${0.2 + r() * 0.3})`;
          g.lineWidth = (0.35 + r() * 0.6) * s;
          g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 4 * s, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 4 * s, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
        }
        vignette(g, w, h, 0.25, 0.85, 'rgba(90,80,66,.10)');
      }
    },
    {
      id: 'linen', name: 'Linen', kind: 'still', tone: 'light',
      vars: { ground: '#d7d1c5', ink: '#1c1a17', caret: '#6c5a45', accent: '#66584a', sel: 'rgba(108,90,69,.2)' },
      base(g, w, h, r) {
        g.fillStyle = '#d7d1c5'; g.fillRect(0, 0, w, h);
        const s = Math.max(1, Math.round(Math.max(w, h) / 1300)), pitch = 2 * s;
        for (let x = 0; x < w; x += pitch) { const v = r(); g.fillStyle = v < 0.5 ? `rgba(255,255,255,${0.04 + v * 0.14})` : `rgba(80,68,54,${0.02 + (v - 0.5) * 0.12})`; g.fillRect(x, 0, s, h); }
        for (let y = 0; y < h; y += pitch) { const v = r(); g.fillStyle = v < 0.5 ? `rgba(255,255,255,${0.03 + v * 0.12})` : `rgba(80,68,54,${0.02 + (v - 0.5) * 0.11})`; g.fillRect(0, y, w, s); }
        for (let i = 0; i < (w * h) / 7000; i++) {
          const x = r() * w, y = r() * h, l = (16 + r() * 90) * s;
          g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${0.06 + r() * 0.1})` : `rgba(70,58,46,${0.05 + r() * 0.08})`;
          if (r() < 0.5) g.fillRect(x, y, l, s * 1.3); else g.fillRect(x, y, s * 1.3, l);
        }
        vignette(g, w, h, 0.2, 0.8, 'rgba(60,50,38,.16)');
      }
    },
    {
      id: 'snowfield', name: 'Snowfield', kind: 'still', tone: 'light', motion: 'Snowfall',
      vars: { ground: '#e7ecef', ink: '#1f2c37', caret: '#4f7b9a', accent: '#4a7391', sel: 'rgba(79,123,154,.2)' },
      base(g, w, h, r) {
        const s = Math.max(w, h) / 1400, hz = h * 0.66;
        g.fillStyle = vgrad(g, 0, h, [[0, '#c9d3db'], [0.5, '#dfe5ea'], [0.66, '#e9edf0'], [1, '#f4f6f7']]); g.fillRect(0, 0, w, h);
        const sun = g.createRadialGradient(w * 0.74, h * 0.26, 0, w * 0.74, h * 0.26, h * 0.32);
        sun.addColorStop(0, 'rgba(255,255,255,.55)'); sun.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sun; g.fillRect(0, 0, w, h);
        const ph = () => [r() * 6, r() * 6, r() * 6];
        const p1 = ph(), p2 = ph(), p3 = ph();
        ridge(g, w, h, hz - h * 0.07, h * 0.04, 'rgba(176,190,202,.75)', p1);
        // distant trees along the far ridge
        for (let x = 0; x < w; x += (6 + r() * 26) * s) {
          const u = x / w; if (u > 0.26 && u < 0.74 && r() < 0.85) continue;
          tree(g, x, ridgeY(x, w, hz - h * 0.07, h * 0.04, p1) + 2 * s, (18 + r() * 26) * s, 'rgba(120,134,148,.35)', r, s * 0.6);
        }
        ridge(g, w, h, hz, h * 0.028, '#dde4e9', p2);
        ridge(g, w, h, hz + h * 0.08, h * 0.035, vgrad(g, hz, h, [[0, '#f5f7f8'], [1, '#e8edf1']]), p3);
        // blue shadow pools in the near drifts
        for (let i = 0; i < 5; i++) { const x = r() * w, y = hz + h * (0.12 + r() * 0.2); const rg = g.createRadialGradient(x, y, 0, x, y, w * 0.25); rg.addColorStop(0, 'rgba(150,172,195,.16)'); rg.addColorStop(1, 'rgba(150,172,195,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h); }
        // near trees, kept to the edges so the writing column stays clear
        const near = [[0.05, 1], [0.12, 0.8], [0.18, 0.62], [0.84, 0.72], [0.93, 1.05]];
        near.forEach(([u, k]) => { const x = w * (u + (r() - 0.5) * 0.03); const y = ridgeY(x, w, hz + h * 0.08, h * 0.035, p3) + 4 * s; tree(g, x, y, h * 0.42 * k, `rgba(70,82,94,${0.55 + k * 0.2})`, r, s); });
      },
      fx: {
        init(w, h, r) { const n = Math.round(Math.min(280, Math.max(70, (w * h) / 9000))); return { f: Array.from({ length: n }, () => ({ x: r() * w, y: r() * h, z: 0.15 + Math.pow(r(), 2) * 0.85, p: r() * 6.28 })), wind: 0 }; },
        draw(g, w, h, t, dt, st, k) {
          g.clearRect(0, 0, w, h);
          st.wind = 6 * Math.sin(t * 0.07) + 3 * Math.sin(t * 0.19);
          for (const f of st.f) {
            f.y += (10 + 46 * f.z) * dt * k; f.x += (Math.sin(t * 0.7 + f.p) * 10 * f.z + st.wind * f.z) * dt * k;
            if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; } if (f.x > w + 4) f.x = -4; if (f.x < -4) f.x = w + 4;
            g.fillStyle = `rgba(255,255,255,${0.5 + 0.45 * f.z})`;
            g.beginPath(); g.arc(f.x, f.y, (0.5 + 2.1 * f.z) * k, 0, TAU); g.fill();
          }
        }
      }
    },
    {
      id: 'mist', name: 'Lake Mist', kind: 'still', tone: 'light', motion: 'Drifting fog',
      vars: { ground: '#dedbd6', ink: '#232a30', caret: '#6c7f8f', accent: '#5f7383', sel: 'rgba(108,127,143,.2)' },
      base(g, w, h, r) {
        const s = Math.max(w, h) / 1400, hz = h * 0.58;
        g.fillStyle = vgrad(g, 0, hz, [[0, '#c3cad2'], [0.6, '#ddd8d3'], [1, '#ebe3da']]); g.fillRect(0, 0, w, hz);
        g.fillStyle = vgrad(g, hz, h, [[0, '#e1ddd7'], [0.35, '#cfd1d2'], [1, '#b6bfc7']]); g.fillRect(0, hz, w, h - hz);
        const shore = (yb, col, hmin, hmax, flip) => {
          g.fillStyle = col; g.beginPath(); g.moveTo(0, yb);
          let x = 0;
          while (x <= w) { const th = (hmin + r() * (hmax - hmin)) * s; const bw = (2 + r() * 4) * s; g.lineTo(x, yb); g.lineTo(x + bw, yb + (flip ? th : -th)); g.lineTo(x + bw * 2, yb); x += bw * 2 + r() * 3 * s; }
          g.lineTo(w, yb); g.closePath(); g.fill();
        };
        g.fillStyle = 'rgba(160,170,178,.35)'; g.fillRect(0, hz - 3 * s, w, 3 * s);
        shore(hz - 2 * s, 'rgba(165,174,182,.45)', 4, 14, false);
        shore(hz, 'rgba(128,140,150,.55)', 3, 10, false);
        shore(hz, 'rgba(128,140,150,.16)', 3, 10, true);
        for (let i = 0; i < 260; i++) {
          const y = hz + Math.pow(r(), 1.6) * (h - hz), len = (20 + r() * 160) * s * (1 + (y - hz) / h);
          g.fillStyle = r() < 0.6 ? `rgba(255,255,255,${0.08 + r() * 0.12})` : `rgba(110,120,130,${0.04 + r() * 0.06})`;
          g.fillRect(r() * w, y, len, Math.max(0.6, s * (0.5 + (y - hz) / h * 1.5)));
        }
      },
      low(g, w, h, t) {
        g.clearRect(0, 0, w, h);
        const bands = [[0.5, 0.06, 0.34, 9], [0.6, 0.05, 0.3, -7], [0.66, 0.08, 0.28, 5], [0.44, 0.07, 0.2, -4]];
        bands.forEach(([yc, ry, a, v], i) => {
          for (let k = 0; k < 3; k++) {
            const span = w * 1.8, x = ((t * v * 0.004 * w + k * span / 3 + i * 97) % span + span) % span - w * 0.4;
            const y = h * (yc + 0.015 * Math.sin(t * 0.05 + i + k));
            g.save(); g.translate(x, y); g.scale(1, ry * h / (w * 0.35));
            const rg = g.createRadialGradient(0, 0, 0, 0, 0, w * 0.35);
            rg.addColorStop(0, `rgba(250,248,245,${a})`); rg.addColorStop(1, 'rgba(250,248,245,0)');
            g.fillStyle = rg; g.fillRect(-w * 0.35, -w * 0.35, w * 0.7, w * 0.7); g.restore();
          }
        });
      }
    },
    {
      id: 'night', name: 'Northern Night', kind: 'moving', tone: 'dark', motion: 'Aurora and stars',
      vars: { ground: '#0a0f1a', ink: '#dde5ee', caret: '#86e0bf', accent: '#86e0bf', sel: 'rgba(134,224,191,.2)' },
      base(g, w, h, r) {
        const s = Math.max(w, h) / 1400;
        g.fillStyle = vgrad(g, 0, h, [[0, '#050912'], [0.7, '#0d1727'], [1, '#111c2c']]); g.fillRect(0, 0, w, h);
        stars(g, w, h, r, Math.floor((w * h) / 2200), h * 0.82, s);
        g.save(); g.translate(w * 0.5, h * 0.35); g.rotate(-0.5);
        const band = g.createLinearGradient(0, -h * 0.12, 0, h * 0.12);
        band.addColorStop(0, 'rgba(150,170,215,0)'); band.addColorStop(0.5, 'rgba(150,170,215,.05)'); band.addColorStop(1, 'rgba(150,170,215,0)');
        g.fillStyle = band; g.fillRect(-w, -h * 0.12, w * 2, h * 0.24); g.restore();
        const jag = (y0, amp, col) => {
          const pts = [[0, y0], [w, y0 - amp * 0.3]];
          for (let it = 0; it < 7; it++) { const nx = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; nx.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (r() - 0.5) * amp / Math.pow(1.7, it)]); } nx.push(pts[pts.length - 1]); pts.splice(0, pts.length, ...nx); }
          g.beginPath(); g.moveTo(0, h); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(w, h); g.closePath(); g.fillStyle = col; g.fill();
        };
        jag(h * 0.8, h * 0.22, '#0b1320');
        jag(h * 0.88, h * 0.14, '#05080e');
      },
      low(g, w, h, t, st) {
        g.clearRect(0, 0, w, h);
        if (!st.strip) {
          const c = document.createElement('canvas'); c.width = 1; c.height = 64; const x = c.getContext('2d');
          const lg = x.createLinearGradient(0, 0, 0, 64);
          lg.addColorStop(0, 'rgba(150,110,220,0)'); lg.addColorStop(0.35, 'rgba(150,110,220,.35)'); lg.addColorStop(0.75, 'rgba(110,235,180,.85)'); lg.addColorStop(1, 'rgba(110,235,180,0)');
          x.fillStyle = lg; x.fillRect(0, 0, 1, 64); st.strip = c;
        }
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          for (let x = 0; x < w; x++) {
            const u = x / w;
            const yc = h * (0.3 + 0.07 * Math.sin(u * 7 + t * 0.045 + i * 2.1) + 0.03 * Math.sin(u * 17 - t * 0.08 + i));
            const ht = h * (0.16 + 0.09 * Math.sin(u * 9 - t * 0.06 + i * 1.3));
            const it = Math.max(0, 0.5 + 0.5 * Math.sin(u * 5 + t * 0.03 + i * 1.7)) * (0.16 - i * 0.03);
            if (it < 0.01) continue;
            g.globalAlpha = it; g.drawImage(st.strip, x, yc - ht, 1.4, ht);
          }
        }
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      },
      fx: {
        init(w, h, r) { return { s: Array.from({ length: 34 }, () => ({ x: r() * w, y: Math.pow(r(), 1.4) * h * 0.7, p: r() * 6.28, sp: 0.4 + r() * 1.4, z: 0.6 + r() * 0.9 })) }; },
        draw(g, w, h, t, dt, st, k) {
          g.clearRect(0, 0, w, h);
          for (const s of st.s) { const a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * s.sp + s.p)); g.fillStyle = `rgba(240,246,255,${a})`; g.beginPath(); g.arc(s.x, s.y, s.z * k, 0, TAU); g.fill(); }
        }
      }
    },
    {
      id: 'bloom', name: 'Bloom', kind: 'moving', tone: 'light', motion: 'Shifting colour',
      vars: { ground: '#f4e2da', ink: '#3a2430', caret: '#b45a5e', accent: '#a5525a', sel: 'rgba(180,90,94,.18)' },
      low: chroma('#f4e2da', ['#f3c6b6', '#f6d8a8', '#e9bfd4', '#f8e3cf', '#efb3a4', '#e7cde6'], 0.75)
    },
    {
      id: 'tide', name: 'Tide', kind: 'moving', tone: 'light', motion: 'Shifting colour',
      vars: { ground: '#cfe6e3', ink: '#0f2c36', caret: '#277a83', accent: '#21707a', sel: 'rgba(39,122,131,.2)' },
      low: chroma('#cfe6e3', ['#a6d8d4', '#bde3c8', '#9fc4e0', '#d9efe7', '#8fcbd2', '#c4d9ef'], 0.75)
    },
    {
      id: 'ember', name: 'Ember', kind: 'moving', tone: 'dark', motion: 'Shifting colour',
      vars: { ground: '#160a0e', ink: '#f2e3d3', caret: '#ff9d5c', accent: '#f39a62', sel: 'rgba(255,157,92,.2)' },
      low: chroma('#160a0e', ['#5c1a18', '#7a3313', '#3c1638', '#2b0f14', '#6a2422', '#4a1c2f'], 0.7)
    },
    {
      id: 'image', name: 'Your image', kind: 'custom', tone: 'light',
      vars: { ground: '#d9d9d9', ink: '#1d1d1d', caret: '#555', accent: '#555', sel: 'rgba(80,80,80,.2)' },
      base(g, w, h, r, img) {
        g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, w, h);
        if (!img) return;
        const sc = Math.max(w / img.width, h / img.height), iw = img.width * sc, ih = img.height * sc;
        g.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
      }
    }
  ];
  return { list, LIGHT, DARK, mulberry32 };
})();
/*@SCENES-END@*/
