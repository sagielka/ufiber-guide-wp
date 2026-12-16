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
  ';globalThis.__E={recommend,newState,cncContext,cncProgram,cncToken,cncFromLink,cncTabMat,APP,store,SF_ROW_TO_MAT};', ctx);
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
  const lines = code.split('\n').map(l => (sin ? l.replace(/;.*$/, '') : l.replace(/\([^)]*\)/g, '')).trim()).filter(l => l && l !== '%');
  const T = { z: null, spin: 0, S: 0, cool: 0, moves: [], events: [], alarm: null, end: null };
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
    if ((m = l.match(/^WHILE \[(.+)\] DO1$/))) { if (ev(m[1])) { whileStack.push(i); i++; } else i = findEnd(i, /^WHILE/, /^END1$/) + 1; continue; }
    if (l === 'END1') { i = whileStack.pop(); continue; }
    if ((m = l.match(/^WHILE (.+)$/))) { if (ev(m[1])) { whileStack.push(i); i++; } else i = findEnd(i, /^WHILE/, /^ENDWHILE$/) + 1; continue; }
    if (l === 'ENDWHILE') { i = whileStack.pop(); continue; }
    if ((m = l.match(/^IF (.+)$/)) && sin) {
      if (!ev(m[1])) { i = findEnd(i, /^IF /, /^ENDIF$/) + 1; continue; }
      const msg = lines[i + 1].match(/MSG\("(.+)"\)/); if (msg) { T.alarm = msg[1]; break; }
      i++; continue;   // an IF block that sets a value: run its lines
    }
    if (l === 'ENDIF' && sin) { i++; continue; }
    if (/^M0?0\b/.test(l) && !sin) { const rl = raw.find(x => x.startsWith(lines[i].split(' ')[0]) && /M00/.test(x)); T.alarm = (rl || '').replace(/.*\(([^)]*)\).*/, '$1'); break; }
    if ((m = l.match(/^(#|R|VC)(\d+) = (.+)$/))) { v[+m[2]] = ev(m[3]); i++; continue; }
    if (/^(M99|RET|RTS|M02|M30)$/.test(l)) { T.end = l; break; }
    // machine words
    const w = {}; l.replace(/([A-Z])=?((?:#|R|VC)\d+|-?[\d.]+)/g, (_, k, x) => { w[k] = /^[#RV]/.test(x) ? v[+x.replace(/\D/g, '')] : parseFloat(x); });
    const words = l.match(/\b[GM]\d+/g) || [];
    for (const g of words) {
      const n = +g.slice(1), t = g[0];
      if (t === 'M' && n === 3) { T.spin = 1; T.events.push({ k: 'CW', z: T.z }); }
      if (t === 'M' && n === 4) { T.spin = -1; T.events.push({ k: 'CCW', z: T.z }); }
      if (t === 'M' && n === 5) { T.spin = 0; T.events.push({ k: 'STOP', z: T.z }); }
      if (t === 'M' && n === 8) T.cool = 1;
      if (t === 'M' && n === 9) T.cool = 0;
      if (t === 'G' && n === 4) T.events.push({ k: 'DWELL', t: w.X ?? w.F, z: T.z });
    }
    if (w.S != null) T.S = w.S;
    if (w.Z != null && words.some(g => /^G0?[01]$/.test(g))) { T.moves.push({ from: T.z, to: w.Z, spin: T.spin, F: words.includes('G00') || words.includes('G0') ? 'rapid' : w.F, S: T.S }); T.z = w.Z; }
    i++;
  }
  return T;
}

const fails = []; let runs = 0, alarmsOk = 0, valid = 0, boundary = 0, shortRuns = 0;
const fail = (msg, info) => { if (fails.length < 40) fails.push(msg + ' ' + JSON.stringify(info)); };
for (let n = 0; n < +(process.env.N || 700); n++) {
  const st = E.newState(); st.task = 'crosshole'; st.feature = 'cross';
  const row = pick(ROWS); [st.material, st.sub] = ROWMAT[row]; st.sfRow = row;
  const main = pick([3, 4, 5, 6, 7.5, 8, 9.5, 11, 12, 14, 16, 19.5]); st.dims.main = main;
  const cross = rnd() < .1 ? r1(main * .7, main * 1.1) : r1(0.8, main * .75);
  const depth = rnd() < .08 ? r1(0.5, cross / 2 + 5) : r1(cross / 2 + 6, 110);
  const blind = rnd() < .35, shape = rnd() < .4 ? 'X' : 'T';
  // a third of the blind bores have the bottom close to the cross hole: a shortened stroke, or too close (alarm)
  const bottom = blind ? (rnd() < .33 ? +(depth + cross / 2 + r1(-1.5, 7)).toFixed(2) : +(depth + cross / 2 + r1(7, 40)).toFixed(1)) : null;
  st.cnc = { depth, cross, main, blind, bottom, shape, strokes: 1 + Math.floor(rnd() * 5) };
  if (rnd() < .12) st.cnc.rpm = pick([16000, 21000, 9000]);
  if (rnd() < .1) st.machine.maxRpm = pick([6000, 8000, 12000]);
  const R = E.recommend(st); if (R.family !== 'crosshole') continue;
  for (const ctrl of ['FANUC', 'MAZAK', 'SINUMERIK', 'OKUMA']) for (const units of ['mm', 'in']) {
    E.APP.units = units; E.store.set('ufg_cnc', { ctrl });
    const C = E.cncContext(R, st); if (C.need.length) continue;
    const code = E.cncProgram(C); runs++;
    let T; try { T = run(code, ctrl); } catch (e) { fail('interpreter', { ctrl, e: String(e) }); continue; }
    const k = units === 'in' ? 1 / 25.4 : 1, tol = units === 'in' ? 0.0003 : 0.002;
    const far = -C.far * k, near = -C.near * k;
    // the page's own errors that the program also checks (spindle max is the page's only)
    const pageErr = C.errs.filter(e => !/spindle's/.test(e)).length > 0;
    if (T.alarm && !pageErr) { fail('program alarms but the page said OK', { ctrl, units, alarm: T.alarm, P: C.P, rpm: C.rpm }); continue; }
    if (pageErr && !T.alarm) {
      // allowed only at an exact boundary (the page blocks copy and download there anyway)
      const P = C.P, gaps = [P.blind ? (P.bottom - 1) - (P.depth + P.cross / 2) : 1, (C.L - 30) - C.far, C.near, P.main - P.cross, P.shape === 'X' ? 0.7 * P.main - P.cross : 1, C.max - C.rpm];
      if (!gaps.some(g => Math.abs(g) < 0.01)) fail('page error with no program alarm', { ctrl, units, errs: C.errs, P }); else boundary++;
      continue;
    }
    if (T.alarm) { alarmsOk++; (globalThis.AK = globalThis.AK || {})[ctrl + ':' + T.alarm] = (AK[ctrl + ':' + T.alarm] || 0) + 1; if (T.moves.length) fail('moved before alarm', { ctrl }); continue; }
    valid++;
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
    if (cw !== C.P.strokes || ccw !== C.P.strokes) fail('stroke count', { ctrl, cw, ccw, want: C.P.strokes });
    // the stroke really crosses the whole intersection: 5 mm past each side, or (a blind bore with the
    // bottom close) past the far edge and ending 1 mm above the bottom
    const crossTop = -(C.P.depth - C.P.cross / 2) * k, crossBot = -(C.P.depth + C.P.cross / 2) * k;
    if (!(near - crossTop >= 5 * k - tol)) fail('clearance near', { ctrl, near, crossTop });
    if (C.short) { shortRuns++; if (!(crossBot - far >= -tol && Math.abs(far - -(C.P.bottom - 1) * k) <= tol && crossBot - far < 5 * k)) fail('short stroke', { ctrl, units, far, crossBot, bottom: C.P.bottom }); }
    else if (!(crossBot - far >= 5 * k - tol)) fail('clearance far', { ctrl, far, crossBot });
    // withdraw stopped: every move upward past near happens with spindle off
    for (const mv of T.moves) if (mv.to > near + tol && mv.spin) fail('withdraw spinning', { ctrl, mv });
    if (T.z < 0) fail('ends inside the part', { ctrl, z: T.z });
    // limits that the page enforces
    if (C.P.blind && C.far > C.P.bottom - 1 + 1e-9) fail('hits bottom', { ctrl });
    if (C.far > C.L - 30 + 1e-9) fail('reach', { ctrl });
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
  const main = pick([3, 4, 5, 6, 7.5, 8, 9.5, 11, 12, 14, 16, 19.5]); st.dims.main = main;
  const cross = r1(0.8, main * .7), depth = r1(cross / 2 + 6, 110), blind = rnd() < .4;
  st.cnc = { main, cross, depth, blind, bottom: blind ? +(depth + cross / 2 + r1(7, 40)).toFixed(2) : null, shape: rnd() < .4 ? 'X' : 'T', strokes: 1 + Math.floor(rnd() * 5) };
  if (rnd() < .3) st.cnc.rpm = pick([5000, 6500, 9000]);
  if (rnd() < .3) st.cnc.feed = pick([150, 220.5, 400]);
  if (rnd() < .2) st.machine.maxRpm = pick([6000, 8000, 12000]);
  let R = E.recommend(st); if (R.family !== 'crosshole') continue;
  if (rnd() < .3) { st.override = { family: 'crosshole', dia: R.dia, grit: pick([400, 600, 800, 1000]) }; R = E.recommend(st); if (R.family !== 'crosshole') continue; }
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
console.log({ runs, valid, alarmsOk, boundary, shortRuns, fails: fails.length });
if (!shortRuns) fail('no shortened blind-bore strokes ran', {}); fails.forEach(f => console.log('FAIL ' + f));
// every safety alarm must be reachable in every controller (6 checks; SINUMERIK and OKUMA report them by text)
const AKk = Object.keys(globalThis.AK || {});
const perCtrl = c => AKk.filter(k => k.startsWith(c + ':')).length;
const thin = ['FANUC', 'MAZAK', 'SINUMERIK', 'OKUMA'].filter(c => perCtrl(c) < 6);
if (thin.length && +(process.env.N || 700) >= 500) { console.log('FAIL not every alarm fired in: ' + thin.join(', '), globalThis.AK); process.exitCode = 1; }
if (fails.length || !valid || !alarmsOk) process.exitCode = 1;
console.log(process.exitCode ? 'CNC simulator: FAILED' : `CNC simulator: ${runs} programs, all passed`);
