/* CNC program simulator: the deep check for the cross-hole generator.
   Generates many random cross-hole jobs, writes the program for each controller
   (FANUC, MAZAK, SINUMERIK, OKUMA) in mm and in inch, runs it in a small
   interpreter for that dialect, and checks the cycle against NOGA's procedure:
   insert stopped past the burr, start CW at the far point, N strokes, stop,
   CCW, N strokes, stop, withdraw stopped; 5 mm past the intersection on each
   side; the page's rpm and feed; coolant off; and the program's own safety
   alarms agree with the page's checks.
   Run with: node tests/cnc_sim.test.js   (N=2500 for the long run) */
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = path.join(__dirname, '..', 'src');
const load = f => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/if \(typeof module[^\n]+/g, '');
const ctx = { console, module: { exports: {} }, navigator: { language: 'en' }, location: { search: '' }, btoa, atob, escape, unescape,
  localStorage: { _: {}, getItem(k) { return this._[k] ?? null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; } } };
vm.createContext(ctx);
vm.runInContext([fs.readFileSync(path.join(SRC, 'cases_block.txt'), 'utf8'), load('engine.js'), load('sf.js'), load('msg.js'), load('nlu.js'), load('ui1.js'), load('ui4.js'), load('ui6.js'), load('cnc.js')].join('\n') +
  ';globalThis.__E={recommend,newState,cncContext,cncProgram,cncToken,cncFromLink,cncTabMat,APP,store,SF_ROW_TO_MAT,sfShankFits,CNC_PITCH};', ctx);
const E = ctx.__E;
const ROWS = [2, 7, 14, 12, 15, 22, 27, 34, 37, 38];
const ROWMAT = { 2: ['carbon', 'annealed'], 7: ['carbon', 'treated'], 14: ['stainless', 'aust'], 12: ['stainless', 'mart'], 15: ['castiron', 'grey'], 22: ['aluminum', 'wrought'], 27: ['brass', null], 34: ['hrsa', 'ni'], 37: ['titanium', null], 38: ['hardened', 'le55'] };
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)], r1 = (a, b) => +(a + rnd() * (b - a)).toFixed(rnd() < .5 ? 0 : 1);

function toJs(expr) {
  return expr.replace(/#(\d+)/g, 'Q$1Q').replace(/\bVC(\d+)/g, 'Q$1Q').replace(/\bR(\d+)/g, 'Q$1Q')
    .replace(/\[/g, '(').replace(/\]/g, ')').replace(/Q(\d+)Q/g, 'v[$1]').replace(/\bGT\b/g, '>').replace(/\bGE\b/g, '>=').replace(/\bLT\b/g, '<').replace(/\bLE\b/g, '<=')
    .replace(/\bEQ\b/g, '==').replace(/\bNE\b/g, '!=').replace(/\bAND\b/g, '&&').replace(/\bOR\b/g, '||');
}
function run(code, ctrl) {
  const v = {}, ev = e => Function('v', 'return (' + toJs(e) + ')')(v);
  const sin = ctrl === 'SINUMERIK';
  let lines = code.split('\n').map(l => (sin ? l.replace(/;.*$/, '') : l.replace(/\([^)]*\)/g, '')).trim()).filter(l => l && l !== '%');
  if (sin) {   // SINUMERIK: DEF REAL local variables, declared before any other block; mapped to numbered cells here
    const idx = {}; let n = 0, body = false;
    lines = lines.filter(l => {
      const d = l.match(/^DEF REAL (.+)$/);
      if (!d) { body = true; return true; }
      if (body) throw 'DEF after the first block: ' + l;
      d[1].split(',').map(x => x.trim()).forEach(x => { if (!/^[A-Z_][A-Z_][A-Z0-9_]{0,29}$/.test(x) || idx[x] != null) throw 'bad DEF ' + x; idx[x] = 900 + n++; });
      return false;
    }).map(l => l.replace(/\bUF_\w+/g, x => { if (idx[x] == null) throw 'not declared: ' + x; return 'R' + idx[x]; }));
    if (/\bR\d+\b/.test(lines.filter(l => !/MSG\(/.test(l)).join('\n').replace(/\bR9\d\d\b/g, ''))) throw 'R-parameter used';
  }
  const T = { z: null, x: 0, y: 0, inc: false, spin: 0, S: 0, cool: 0, moves: [], events: [], alarm: null, end: null };
  const labelAt = {}; lines.forEach((l, i) => { const m = l.match(/^N([A-Z0-9]+)\b/); if (m) labelAt[m[1]] = i; });
  const findEnd = (i, open, close) => { let d = 0; for (let j = i; j < lines.length; j++) { if (open.test(lines[j])) d++; if (close.test(lines[j])) { d--; if (d === 0) return j; } } throw 'no end ' + i; };
  const whileStack = [];
  let i = 0, guard = 0;
  // the alarm messages come from the raw lines (comments stripped above), so keep the raw ones too
  const raw = code.split('\n').map(l => l.trim()).filter(l => l && l !== '%');
  while (i < lines.length) {
    if (++guard > 5000) throw 'loop';
    let l = lines[i].replace(/^N[A-Z0-9]+\s*/, (m) => /^N\d+$/.test(m.trim()) || /^N[A-Z]/.test(m) ? '' : m);
    let m;
    if (!l) { i++; continue; }
    if (/^O\w+$/.test(l) || /^O\d+/.test(l)) { i++; continue; }
    if ((m = l.match(/^IF \[(.+)\] THEN #3000 = (\d+)$/))) { if (ev(m[1])) { T.alarm = +m[2]; break; } i++; continue; }
    if ((m = l.match(/^IF \[(.+)\] GOTO (\d+)$/))) { i = ev(m[1]) ? labelAt[m[2]] : i + 1; continue; }
    if ((m = l.match(/^IF \[(.+)\] N([A-Z0-9]+)$/))) { i = ev(m[1]) ? labelAt[m[2]] : i + 1; continue; }
    if ((m = l.match(/^GOTO N([A-Z0-9]+)$/))) { i = labelAt[m[1]]; continue; }
    if ((m = l.match(/^WHILE \[(.+)\] DO(\d)$/))) { if (ev(m[1])) { whileStack.push(i); i++; } else i = findEnd(i, new RegExp('^WHILE .* DO' + m[2] + '$'), new RegExp('^END' + m[2] + '$')) + 1; continue; }
    if (/^END\d$/.test(l)) { i = whileStack.pop(); continue; }
    if ((m = l.match(/^WHILE (.+)$/))) { if (ev(m[1])) { whileStack.push(i); i++; } else i = findEnd(i, /^WHILE/, /^ENDWHILE$/) + 1; continue; }
    if (l === 'ENDWHILE') { i = whileStack.pop(); continue; }
    if ((m = l.match(/^IF (.+)$/)) && sin) {
      if (!ev(m[1])) { i = findEnd(i, /^IF /, /^ENDIF$/) + 1; continue; }
      const msg = lines[i + 1].match(/MSG\("(.+)"\)/); if (msg) { T.alarm = msg[1]; break; }
      i++; continue;   // an IF block that sets a value: run its lines
    }
    if (l === 'ENDIF' && sin) { i++; continue; }
    if (/^M0?0\b/.test(l) && !sin) { const rl = raw.find(x => x.startsWith(lines[i].split(' ')[0]) && /M00/.test(x)); T.alarm = (rl || '').replace(/.*\(([^)]*)\).*/, '$1'); break; }
    if ((m = l.match(/^(#|R|VC)(\d+)\s*=\s*(.+)$/))) { v[+m[2]] = ev(m[3]); i++; continue; }
    if (/^(M99|RET|RTS|M02|M30)$/.test(l)) { T.end = l; break; }
    // machine words
    const w = {}; l.replace(/([A-Z])=?(-?(?:#|R|VC)\d+|-?[\d.]+)/g, (_, k, x) => { w[k] = /^-?[#RV]/.test(x) ? (x[0] === '-' ? -1 : 1) * v[+x.replace(/\D/g, '')] : parseFloat(x); });
    const words = l.match(/\b[GM]\d+/g) || [];
    for (const g of words) {
      const n = +g.slice(1), t = g[0];
      if (t === 'M' && n === 3) { T.spin = 1; T.events.push({ k: 'CW', z: T.z, x: T.x, y: T.y }); }
      if (t === 'M' && n === 4) { T.spin = -1; T.events.push({ k: 'CCW', z: T.z, x: T.x, y: T.y }); }
      if (t === 'M' && n === 5) { T.spin = 0; T.events.push({ k: 'STOP', z: T.z, x: T.x, y: T.y }); }
      if (t === 'M' && n === 8) T.cool = 1;
      if (t === 'M' && n === 9) T.cool = 0;
      if (t === 'G' && n === 4) T.events.push({ k: 'DWELL', t: w.X ?? w.F, z: T.z });
    }
    if (w.S != null) T.S = w.S;
    if (words.some(g => /^G91$/.test(g))) T.inc = true;
    if (words.some(g => /^G90$/.test(g))) T.inc = false;
    const mot = words.filter(g => /^G0?[0-3]$/.test(g)).pop();
    if (mot && (w.Z != null || w.X != null || w.Y != null)) {
      const nx = w.X == null ? T.x : T.inc ? T.x + w.X : w.X, ny = w.Y == null ? T.y : T.inc ? T.y + w.Y : w.Y, nz = w.Z == null ? T.z : T.inc ? T.z + w.Z : w.Z;
      const arc = /^G0?[23]$/.test(mot);
      if (arc && !T.inc) throw 'arc in G90';
      T.moves.push({ from: T.z, to: nz, x0: T.x, y0: T.y, x: nx, y: ny, arc: arc ? { dir: +mot.slice(1) === 2 ? 'CW' : 'CCW', cx: T.x + (w.I || 0), cy: T.y + (w.J || 0), r: Math.hypot(w.I || 0, w.J || 0) } : null, spin: T.spin, F: /^G0?0$/.test(mot) ? 'rapid' : w.F, S: T.S });
      T.x = nx; T.y = ny; T.z = nz;
    }
    i++;
  }
  return T;
}

const fails = []; let holderRuns = 0, topRuns = 0, runs = 0, alarmsOk = 0, valid = 0, boundary = 0, shortRuns = 0, sbRuns = 0, orbitRuns = 0, wholeRuns = 0;
const MAIN_CH = [3, 4, 5, 6, 7.5, 8, 9.5, 11, 12, 14, 16, 19.5], MAIN_SB = [20.5, 22, 25, 27.5, 28, 30, 33, 38, 42, 45, 50, 62, 75, 101, 120];
/* a job above Ø20: any surface brush that fits (or, rarely, one that does not), and sometimes the customer's own orbit */
function shankJob(st, R, main) {
  if (R.family !== 'shank') return R;
  const fits = E.sfShankFits(main, R.grit.grit).map(f => f.d);
  if (fits.length > 1 && rnd() < .5) { st.override = { family: 'shank', dia: pick(fits), grit: R.grit.grit }; R = E.recommend(st); }
  if (rnd() < .2) st.cnc.orbit = +(rnd() * ((main - R.dia) / 2 + 1.5)).toFixed(1);
  return R;
}
const fail = (msg, info) => { if (fails.length < 40) fails.push(msg + ' ' + JSON.stringify(info)); };
for (let n = 0; n < +(process.env.N || 700); n++) {
  const st = E.newState(); st.task = 'crosshole'; st.feature = 'cross';
  const row = pick(ROWS); [st.material, st.sub] = ROWMAT[row]; st.sfRow = row;
  const sbJob = rnd() < .45, main = pick(sbJob ? MAIN_SB : MAIN_CH); st.dims.main = main;
  const cross = rnd() < .1 ? r1(main * .7, main * 1.1) : r1(0.8, main * .75);
  const depth = rnd() < .08 ? r1(0.5, cross / 2 + 5) : r1(cross / 2 + 6, sbJob ? 150 : 110);
  const blind = rnd() < .35, shape = rnd() < .4 ? 'X' : 'T';
  // a third of the blind bores have the bottom close to the cross hole: a shortened stroke, or too close (alarm)
  const bottom = blind ? (rnd() < .33 ? +(depth + cross / 2 + r1(-1.5, 7)).toFixed(2) : +(depth + cross / 2 + r1(7, 40)).toFixed(1)) : null;
  st.cnc = { depth, cross, main, blind, bottom, shape, strokes: 1 + Math.floor(rnd() * 5) };
  // the whole main bore: blind (bottom above) or through (its length, sometimes too short)
  if (rnd() < .3) { st.cnc.zone = 'bore'; if (!blind) st.cnc.blen = +(depth + cross / 2 + (rnd() < .15 ? r1(-2, 2) : r1(2, 90))).toFixed(1); }
  if (rnd() < .12) st.cnc.rpm = pick([16000, 21000, 9000, 3000]);
  if (rnd() < .1) st.machine.maxRpm = pick([6000, 8000, 12000]);
  let R = E.recommend(st); if (!['crosshole', 'shank'].includes(R.family)) continue;
  R = shankJob(st, R, main); if (!['crosshole', 'shank'].includes(R.family)) continue;
  for (const ctrl of ['FANUC', 'MAZAK', 'SINUMERIK', 'OKUMA']) for (const units of ['mm', 'in']) {
    E.APP.units = units; E.store.set('ufg_cnc', { ctrl });
    const C = E.cncContext(R, st); if (C.need.length) continue;
    const code = E.cncProgram(C); runs++;
    let T; try { T = run(code, ctrl); } catch (e) { fail('interpreter', { ctrl, e: String(e) }); continue; }
    const k = units === 'in' ? 1 / 25.4 : 1, tol = units === 'in' ? 0.0003 : 0.002;
    const far = -C.far * k, near = -C.near * k;
    // the page's own errors that the program also checks (spindle max is the page's only)
    // (NOGA's minimum bore per surface brush is a page rule, not a program check)
    const pageErr = C.errs.filter(e => !/spindle's|NOGA uses the Ø/.test(e)).length > 0;
    if (T.alarm && !pageErr) { fail('program alarms but the page said OK', { ctrl, units, alarm: T.alarm, P: C.P, rpm: C.rpm }); continue; }
    if (pageErr && !T.alarm) {
      // allowed only at an exact boundary (the page blocks copy and download there anyway)
      const P = C.P, gaps = [P.blind ? (P.bottom - 1) - (P.depth + P.cross / 2) : 1, C.whole && !P.blind ? (P.blen - 1) - (P.depth + P.cross / 2) : 1, C.sb ? (C.L - 30) - C.far : (P.main - 1) - (C.ds + 2), (P.depth - P.cross / 2) - 2, P.main - P.cross, P.shape === 'X' ? 0.7 * P.main - P.cross : 1, C.max - C.rpm, C.sb ? P.main / 2 - C.orbit - R.dia / 2 : 1];
      if (!gaps.some(g => Math.abs(g) < 0.01)) fail('page error with no program alarm', { ctrl, units, errs: C.errs, P }); else boundary++;
      continue;
    }
    if (T.alarm) { alarmsOk++; (globalThis.AK = globalThis.AK || {})[ctrl + ':' + T.alarm] = (AK[ctrl + ':' + T.alarm] || 0) + 1; if (T.moves.length) fail('moved before alarm', { ctrl }); continue; }
    valid++; if (C.sb) sbRuns++; if (C.orbit > 0) orbitRuns++; if (C.whole) wholeRuns++;
    // the orbit: helical turns around the bore axis, never closer to the wall than the brush allows;
    // the brush is on the axis whenever it is stopped, starts or stops
    const orb = C.orbit * k, half = (C.P.main / 2 - C.R.dia / 2) * k;
    for (const mv of T.moves) {
      const rr = Math.max(Math.hypot(mv.x, mv.y), Math.hypot(mv.x0 ?? 0, mv.y0 ?? 0));
      if (!mv.spin && rr > tol) fail('moves off the axis with the brush stopped', { ctrl, mv });
      if (rr > orb + tol || (C.sb && rr > half + tol)) fail('off the axis further than the orbit', { ctrl, rr, orb, half });
      if (mv.arc) {
        if (!(C.orbit > 0)) fail('arc without an orbit', { ctrl });
        if (Math.hypot(mv.arc.cx, mv.arc.cy) > tol || Math.abs(mv.arc.r - orb) > tol || Math.abs(mv.x - mv.x0) > tol) fail('orbit not a full turn around the bore axis', { ctrl, arc: mv.arc });
        if (mv.arc.dir !== (mv.spin === 1 ? 'CW' : 'CCW')) fail('orbit direction', { ctrl, arc: mv.arc, spin: mv.spin });
        if (Math.abs(mv.to - mv.from) > E.CNC_PITCH * k + tol) fail('helix pitch', { ctrl, dz: mv.to - mv.from });
      }
    }
    for (const e of T.events) if (e.k !== 'DWELL' && Math.hypot(e.x, e.y) > tol) fail('spindle start or stop off the axis', { ctrl, e });
    if (T.end !== { FANUC: 'M99', MAZAK: 'M99', SINUMERIK: 'RET', OKUMA: 'RTS' }[ctrl]) fail('end', { ctrl, end: T.end });
    // every move with the spindle on stays between near and far, inside the bore
    for (const mv of T.moves) if (mv.spin) {
      for (const z of [mv.from, mv.to]) if (z > near + tol || z < far - tol) fail('spinning outside the stroke zone', { ctrl, units, z, near, far });
      if (near >= 0) fail('near point not inside the bore', { ctrl, near });
      if (Math.abs(mv.F - C.feed * k) > (units === 'in' ? 0.06 : 0.6)) fail('stroke feed', { ctrl, F: mv.F, want: C.feed * k });
      if (mv.S !== C.rpm) fail('rpm', { ctrl, S: mv.S, want: C.rpm });
    }
    // insert: the first move into the part goes to the far point with the brush stopped
    const ins = T.moves.find(mv => mv.to < 0);
    if (!ins || ins.spin || Math.abs(ins.to - far) > tol) fail('insert', { ctrl, ins, far });
    // spindle events: CW at far, STOP at far, CCW at far, STOP at far, each followed by a dwell
    const ev = T.events.filter(e => e.k !== 'DWELL').map(e => e.k);
    if (ev.join(',') !== 'STOP,CW,STOP,CCW,STOP') fail('spindle order', { ctrl, ev });
    for (const e of T.events.filter(e => e.k === 'CW' || e.k === 'CCW')) if (Math.abs(e.z - far) > tol) fail('starts away from far point', { ctrl, z: e.z, far });
    T.events.forEach((e, j) => { if (e.k !== 'DWELL' && j > 0 && (e.k === 'CW' || e.k === 'CCW' || (e.k === 'STOP' && j > 1))) { const d = T.events[j + 1]; if (!d || d.k !== 'DWELL' || !(d.t >= 0.5)) fail('no dwell after spindle change', { ctrl, e }); } });
    // strokes: pull-back moves per direction
    const cw = T.moves.filter(mv => mv.spin === 1 && mv.to > mv.from).length, ccw = T.moves.filter(mv => mv.spin === -1 && mv.to > mv.from).length;
    const per = C.P.strokes * (C.orbit > 0 ? C.turns : 1);
    if (cw !== per || ccw !== per) fail('stroke count', { ctrl, cw, ccw, want: per });
    // every stroke runs the whole way, near to far
    const zs = T.moves.filter(mv => mv.spin).map(mv => mv.to);
    if (Math.abs(Math.max(...zs) - near) > tol * 4 || Math.abs(Math.min(...zs) - far) > tol * 4) fail('stroke ends', { ctrl, units, top: Math.max(...zs), near, bot: Math.min(...zs), far });
    // the stroke really crosses the whole intersection: 5 mm past each side, or (a blind bore with the
    // bottom close) past the far edge and ending 1 mm above the bottom
    const crossTop = -(C.P.depth - C.P.cross / 2) * k, crossBot = -(C.P.depth + C.P.cross / 2) * k;
    // near side: 5 mm before the cross hole, or (a cross hole close to the entrance) 2 mm inside the bore, still past the near edge
    if (C.top) { topRuns++; if (!(Math.abs(near - -2 * k) <= tol && near - crossTop >= -tol)) fail('near point by the entrance', { ctrl, units, near, crossTop }); }
    else if (!(near - crossTop >= 5 * k - tol)) fail('clearance near', { ctrl, near, crossTop });
    if (near > -2 * k + tol) fail('turning tip closer than 2 mm to the entrance', { ctrl, units, near });
    if (C.whole) {
      const end = C.P.blind ? C.P.bottom : C.P.blen;
      if (Math.abs(far - -(end - 1) * k) > tol || crossBot - far < -tol) fail('whole bore far point', { ctrl, units, far, end });
      if (Math.abs(near - -Math.max(2, Math.min(C.near0, C.fib + 2)) * k) > tol) fail('whole bore near point', { ctrl, units, near, fib: C.fib });
    } else if (C.short) { shortRuns++; if (!(crossBot - far >= -tol && Math.abs(far - -(C.P.bottom - 1) * k) <= tol && crossBot - far < 5 * k)) fail('short stroke', { ctrl, units, far, crossBot, bottom: C.P.bottom }); }
    else if (!(crossBot - far >= 5 * k - tol)) fail('clearance far', { ctrl, far, crossBot });
    // withdraw stopped: every move upward past near happens with spindle off
    for (const mv of T.moves) if (mv.to > near + tol && mv.spin) fail('withdraw spinning', { ctrl, mv });
    if (T.z < 0) fail('ends inside the part', { ctrl, z: T.z });
    // limits that the page enforces
    if (C.P.blind && C.far > C.P.bottom - 1 + 1e-9) fail('hits bottom', { ctrl });
    if (C.far > C.L - 30 + (C.holder ? C.holder.entry : 0) + 1e-9) fail('reach', { ctrl });
    if (C.holder) { holderRuns++; if (C.sb || !(C.far > C.L - 30) || !(C.holder.nose >= C.ds + 2 - 1e-9) || C.holder.entry < C.far - (C.L - 30)) fail('long holder', { ctrl, h: C.holder, far: C.far, L: C.L }); }
    if (C.rpm > C.max) fail('rpm > brush max', { ctrl });
    if (T.cool && C.M.cool) fail('coolant left on', { ctrl });
  }
}
/* ---- "Send link": the link must reopen exactly the same program, on another device ---- */
let links = 0;
const CTRLS = ['FANUC', 'MAZAK', 'SINUMERIK', 'OKUMA'];
for (let n = 0; n < Math.max(100, +(process.env.N || 700) / 3); n++) {
  const st = E.newState(); st.task = 'crosshole'; st.feature = 'cross'; st.machine.type = 'mc';
  const row = pick(ROWS); E.cncTabMat(st, row, true);
  const main = pick(rnd() < .4 ? MAIN_SB : MAIN_CH); st.dims.main = main;
  const cross = r1(0.8, main * .7), depth = r1(cross / 2 + 6, 110), blind = rnd() < .4;
  st.cnc = { main, cross, depth, blind, bottom: blind ? +(depth + cross / 2 + r1(7, 40)).toFixed(2) : null, shape: rnd() < .4 ? 'X' : 'T', strokes: 1 + Math.floor(rnd() * 5) };
  if (rnd() < .3) { st.cnc.zone = 'bore'; if (!blind) st.cnc.blen = +(depth + cross / 2 + r1(2, 60)).toFixed(2); }
  if (rnd() < .3) st.cnc.rpm = pick([5000, 6500, 9000]);
  if (rnd() < .3) st.cnc.feed = pick([150, 220.5, 400]);
  if (rnd() < .2) st.machine.maxRpm = pick([6000, 8000, 12000]);
  let R = E.recommend(st); if (!['crosshole', 'shank'].includes(R.family)) continue;
  if (R.family === 'shank') R = shankJob(st, R, main);
  else if (rnd() < .3) { st.override = { family: 'crosshole', dia: R.dia, grit: pick([400, 600, 800, 1000]) }; R = E.recommend(st); if (R.family !== 'crosshole') continue; }
  // the sender's device
  const mach = { ctrl: pick(CTRLS) };
  if (rnd() < .4) mach.prog = String(1000 + Math.floor(rnd() * 8999));
  if (rnd() < .4) mach.cool = pick(['M08', 'M07', 'M51', '']);
  if (rnd() < .3) mach.dwell = pick([1, 1.5, 3]);
  if (rnd() < .3) mach.safeZ = pick([5, 20, 50]);
  if (rnd() < .3) mach.entry = pick([500, 800, 2000]);
  E.APP.cncLinkMach = null; E.APP.units = rnd() < .5 ? 'in' : 'mm'; E.store.set('ufg_cnc', mach);
  const C1 = E.cncContext(R, st); if (C1.need.length) continue;
  const prog1 = E.cncProgram(C1), tok = E.cncToken(st), units = E.APP.units;
  if (!/^c1(_[A-Za-z0-9-]*)+$/.test(tok) || tok.length > 400) { fail('link token', { tok }); continue; }
  // the visitor's device: other settings, other units
  E.store.set('ufg_cnc', { ctrl: 'FANUC', prog: '9999', cool: 'M99', dwell: 7, safeZ: 99, entry: 99 }); E.APP.units = units === 'in' ? 'mm' : 'in'; E.APP.cnc = null;
  const got = E.cncFromLink(tok); if (!got) { fail('link not read', { tok }); continue; }
  const st2 = got.st, C2 = E.cncContext(E.recommend(st2), st2), prog2 = E.cncProgram(C2);
  links++;
  if (prog2 !== prog1) { const a = prog1.split('\n'), b = prog2.split('\n'), i = a.findIndex((l, j) => l !== b[j]); fail('link opens a different program', { tok, line: i, want: a[i], got: b[i] }); }
  if (E.store.get('ufg_cnc', {}).ctrl !== 'FANUC' || E.store.get('ufg_units', null) !== null) fail('link changed the visitor\'s saved settings', { tok });
  E.APP.cncLinkMach = null;
}
// a link is data from outside: junk is refused or ignored, never thrown
for (const bad of ['', 'c1', 'c2_M8', 'c1_M8<script>', 'c1_Mabc_C-1_D1e9_Kz_Q-3c-3e', 'x'.repeat(500), 'c1_' + 'M8_'.repeat(200)]) {
  let r; try { r = E.cncFromLink(bad); } catch (e) { fail('link threw', { bad, e: String(e) }); continue; }
  if (bad === 'c1_Mabc_C-1_D1e9_Kz_Q-3c-3e' ? (r && (r.st.cnc.main || r.st.cnc.cross || r.st.cnc.depth || E.APP.cncLinkMach.cool !== undefined || E.APP.cncLinkMach.ctrl !== 'FANUC')) : (bad === 'c1' ? !r : r)) fail('bad link accepted', { bad });
}
E.APP.cncLinkMach = null;
console.log({ links });
if (!links) fail('no link round trips ran', {});
console.log({ runs, valid, alarmsOk, boundary, shortRuns, topRuns, holderRuns, sbRuns, orbitRuns, wholeRuns, fails: fails.length });
if (!shortRuns) fail('no shortened blind-bore strokes ran', {});
if (!topRuns) fail('no strokes turned back by the entrance ran', {});
if (!holderRuns) fail('no long-holder programs ran', {});
if (!sbRuns || !orbitRuns || !wholeRuns) fail('no surface-brush, orbit or whole-bore programs ran', {}); fails.forEach(f => console.log('FAIL ' + f));
// every safety alarm must be reachable in every controller (6 checks; SINUMERIK and OKUMA report them by text)
const AKk = Object.keys(globalThis.AK || {});
const perCtrl = c => AKk.filter(k => k.startsWith(c + ':')).length;
const thin = ['FANUC', 'MAZAK', 'SINUMERIK', 'OKUMA'].filter(c => perCtrl(c) < 6);
if (thin.length && +(process.env.N || 700) >= 500) { console.log('FAIL not every alarm fired in: ' + thin.join(', '), globalThis.AK); process.exitCode = 1; }
if (fails.length || !valid || !alarmsOk) process.exitCode = 1;
console.log(process.exitCode ? 'CNC simulator: FAILED' : `CNC simulator: ${runs} programs, all passed`);
