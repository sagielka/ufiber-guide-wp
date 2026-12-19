/* ============================================================
   UFIBER Guide — ready-to-load CNC program for the cross-hole brush
   ------------------------------------------------------------
   The same four controllers as NOGA MT's UBACK configurator:
   FANUC (Macro B), SINUMERIK 840D, OKUMA OSP, MAZAK EIA/ISO.
   The program is a parametric SUBPROGRAM: the customer's main
   program sets the work offset, the tool and its length (measured
   at the brush tip) and puts XY on the main-bore axis, then calls it.

   Cycle (NOGA cross-hole procedure, noga.com resources):
   insert stopped to 5 mm past the cross hole, start CW inside the
   bore, pull back / push forward through the intersection N times,
   stop fully, the same CCW, stop fully, withdraw stopped.
   The program checks its own limits and stops with an alarm.
   ============================================================ */

const CNC_CTRL = {
  FANUC: { name: 'FANUC', sub: 'Macro B · #vars · M99', ext: 'nc' },
  SINUMERIK: { name: 'SINUMERIK 840D', sub: 'local DEF variables · RET', ext: 'SPF' },
  OKUMA: { name: 'OKUMA OSP', sub: 'VC-vars · RTS', ext: 'SSB' },
  MAZAK: { name: 'MAZAK EIA/ISO', sub: '#vars · M99', ext: 'nc' },
};
const CNC_DEF = { ctrl: 'FANUC', prog: '8101', cool: 'M08', dwell: 2, safeZ: 10, entry: 1000 };
const CNC_CLEAR = 5;            // mm past each side of the cross hole (NOGA)
const CNC_GRIP = 30;            // mm of shank in the holder (NOGA)
const CNC_FACE = 2;             // mm: the turning tip never comes closer to the bore entrance than this
/* overall length L2 (catalogue 07-26): Ø3–Ø7 are 120 mm long in #1200 and finer */
const cncLen = (dia, grit) => (CROSS[dia] ? (grit >= 1200 && [3, 5, 7].includes(dia) ? 120 : CROSS[dia].reach) : 120);
/* where a cross-hole program applies: the cross-hole brush, or above Ø20 the surface brush on a shank
   (NOGA's method for big bores), on a machining centre or a dedicated machine */
const cncFits = (R, st) => R && ['crosshole', 'shank'].includes(R.family) && !['lathe', 'swiss', 'robot', 'hand', 'air'].includes(st?.machine?.type);
const cncSB = R => R && R.family === 'shank';
/* the surface brush on a shank: its shank (from the recommendation), overall length = fibers + shank */
const cncShankParse = (sku, code) => { const m = String(code || '').match(/UF-S-L(\d+)-DS(\d+)-C(\d+)/) || []; return { sku: sku || '', code: (String(code || '').match(/UF-S-[A-Z0-9-]+/) || [''])[0], L: +m[1] || 50, ds: +m[2] || 6, c: +m[3] || 6 }; };
function cncShankOf(R) { const h = (R.holders || []).find(x => x.role === 'Shank') || {}; return cncShankParse(h.sku, h.desc); }
/* the shank for this job: the recommended one, or the long-reach one (L120, Ø25 and Ø40) when the tip has to go deeper */
function cncShankFor(R, far) {
  const sh = cncShankOf(R), fib = SURFACE[R.dia]?.L || 75;
  if (!(far > fib + sh.L - CNC_GRIP) || typeof SF_SHANKS === 'undefined') return sh;
  const lg = (SF_SHANKS[R.dia] || []).find(x => /^long/.test(x[2]));
  return lg ? cncShankParse(lg[0], lg[1]) : sh;
}
const CNC_PITCH = 10;           // mm: at most this much stroke per orbit, so the fibers sweep every part of the wall
/* On the bore axis the fibers flare to the wall by themselves. Every tested setup we know works that way
   (extra-large cross-hole brushes: Ø15 for Ø20–25 bores, Ø20 for Ø25–30, Ø25 for Ø30–35 at 7,000 RPM on the
   axis; a Ø40 surface brush in a large ID at 2,800 RPM; a spread test where a Ø15 #2000 flares to Ø28.9 at
   the tips at 6,000 RPM; NOGA's Ø15 in a Ø19.1 bore; sources in PR #11). So: on the axis up to 5 mm of
   radial room; beyond that (a smaller brush picked for a big bore) an orbit that leaves the same 5 mm. */
const CNC_FLARE = 5;
const cncOrbitDef = (R, main) => { const clr = ((main || 0) - R.dia) / 2; return clr - CNC_FLARE >= 0.5 ? Math.floor((clr - CNC_FLARE) * 10) / 10 : 0; };

function cncMach() { return Object.assign({}, CNC_DEF, store.get('ufg_cnc', {}), APP.cncLinkMach || {}); }
function cncPart(st) {
  const d = st.dims || {};
  const c = st.cnc || (st.cnc = {});
  return {
    depth: c.depth ?? d.depth ?? null,
    main: c.main ?? d.main ?? null,
    cross: c.cross ?? d.cross ?? null,
    blind: !!c.blind, bottom: c.bottom ?? null,
    shape: c.shape || 'T',
    strokes: Math.min(9, Math.max(1, Math.round(c.strokes || 2))),
    rpm: c.rpm ?? null, feed: c.feed ?? null,
    zone: c.zone === 'bore' ? 'bore' : 'x', blen: c.blen ?? null, orbit: c.orbit ?? null,
  };
}

/* speed and feed from the Speeds & feeds calculator (the same sfCross the result uses).
   When the main bore entered here differs from the job's, the calculator is run again for it. */
function cncRec(R, st, main) {
  const p = R.params, mach = st.machine?.maxRpm || null;
  const out = { rpm: p.rpm, feed: p.feed, feedRange: p.feedRange || null, src: 'setup' };
  if (main > 0 && main !== Number(st.dims?.main) && cncSB(R) && typeof sfShank === 'function') {
    try {
      const c = sfShank({ row: sfRowOf(st), bore: main, grit: R.grit.grit, mode: TASKS[st.task]?.mode === 'polish' ? 'polish' : 'deburr', size: R.dia });
      if (c && c.rpm && c.size === R.dia) Object.assign(out, { rpm: c.rpm, feed: c.feed ?? out.feed, feedRange: c.feedRange || out.feedRange, src: 'bore' });
    } catch (e) { }
  } else if (main > 0 && main !== Number(st.dims?.main) && typeof sfCross === 'function') {
    try {
      const c = sfCross({ row: sfRowOf(st), bore: main, grit: R.grit.grit, mode: TASKS[st.task]?.mode === 'polish' ? 'polish' : 'deburr', size: R.dia });
      if (c && c.rpm && c.family === 'crosshole') Object.assign(out, { rpm: c.rpm, feed: c.feed ?? out.feed, feedRange: c.feedRange || out.feedRange, src: 'bore' });
    } catch (e) { }
  }
  if (mach && out.rpm > mach) out.rpm = mach;
  return out;
}

/* everything the generators need, in mm and mm/min, plus the checks the program will make */
function cncContext(R, st) {
  const M = cncMach(), P = cncPart(st), p = R.params;
  const wet = !/air|dry/i.test(p.coolant || '') || /wet/i.test(p.coolant || '');
  const LM = APP.cncLinkMach;   // opened from a link: its settings, not this device's
  if (LM ? LM.coolAuto : store.get('ufg_cnc', {}).cool === undefined) M.cool = wet ? 'M08' : '';
  const sb = cncSB(R), max = sb ? (SURFACE[R.dia]?.rpm[1] || 6000) : (CROSS[R.dia]?.max || 14000);
  const fib = cncFibL(R), whole = P.zone === 'bore';
  const rec = cncRec(R, st, P.main);
  const rpm = P.rpm > 0 ? P.rpm : rec.rpm, feed = P.feed > 0 ? P.feed : rec.feed;
  const own = (P.rpm > 0 && P.rpm !== rec.rpm) || (P.feed > 0 && P.feed !== rec.feed);
  const errs = [], need = [];
  if (!(P.depth > 0)) need.push('depth');
  if (!(P.cross > 0)) need.push('cross');
  if (!(P.main > 0)) need.push('main');
  if (P.blind && !(P.bottom > 0)) need.push('bottom');
  if (whole && !P.blind && !(P.blen > 0)) need.push('blen');
  const near0 = (P.depth || 0) - (P.cross || 0) / 2 - CNC_CLEAR, far0 = (P.depth || 0) + (P.cross || 0) / 2 + CNC_CLEAR;
  // A cross hole near the bottom of a blind bore (NOGA, field trial FT24): the stroke ends 1 mm above the
  // bottom instead of 5 mm past the cross hole. The tip must still pass the far edge of the cross hole.
  const short = !whole && !!(P.blind && P.bottom > 0 && far0 > P.bottom - 1);
  // The whole main bore (polish or deburr the full length): from where every fiber is inside the bore
  // (fiber length + 2 mm below the face, or the cross-hole start if that is higher) to 1 mm before the bore end.
  const end = P.blind ? P.bottom : P.blen;
  // A cross hole close to the bore entrance (mirror of the bottom rule): the stroke turns back 2 mm inside the
  // bore instead of 5 mm before the cross hole, so the turning tip never reaches the entrance.
  const near1 = whole ? Math.min(near0, fib + 2) : near0, top = near1 < CNC_FACE;
  const near = Math.max(CNC_FACE, near1);
  const far = whole ? (end || 0) - 1 : short ? P.bottom - 1 : far0;
  // the orbit (surface brush with room in the bore); 0 = strokes on the bore axis
  const orbit = sb ? (P.orbit != null && P.orbit >= 0 ? P.orbit : cncOrbitDef(R, P.main)) : 0;
  const turns = orbit > 0 ? Math.max(1, Math.ceil((far - near) / CNC_PITCH - 1e-9)) : 0;
  const shank = sb ? cncShankFor(R, far) : null, L = sb ? fib + shank.L : cncLen(R.dia, R.grit.grit);
  // A deep cross hole (deeper than the brush reaches below the 30 mm grip): a long slim holder or extension
  // follows the brush into the bore. Its nose has to be at least 1 mm under the bore and 1 mm per side over
  // the shank. The program then allows exactly that much holder in the bore.
  const ds = sb ? 0 : (CROSS[R.dia]?.ds || 3), over = far - (L - CNC_GRIP);
  const holder = !sb && !need.length && over > 0 && P.main - 1 >= ds + 2 ? { entry: Math.ceil(over), nose: P.main - 1 } : null;
  if (!need.length) {
    if (rpm > max) errs.push(`${fmtN(rpm)} RPM is above the ${fmtN(max)} RPM maximum of this brush.`);
    if (st.machine?.maxRpm && rpm > st.machine.maxRpm) errs.push(`${fmtN(rpm)} RPM is above your spindle's ${fmtN(st.machine.maxRpm)} RPM.`);
    if (P.depth - P.cross / 2 < CNC_FACE) errs.push(`The cross hole starts ${lenOut(Math.max(0, P.depth - P.cross / 2))} ${lenU()} below the bore entrance. The turning brush tip stays at least ${lenOut(CNC_FACE)} ${lenU()} inside the bore and has to pass the cross hole's near edge, so it must start at least ${lenOut(CNC_FACE)} ${lenU()} deep. Check the cross-hole depth: it is measured to its center.`);
    if (P.blind && P.bottom - 1 < P.depth + P.cross / 2) errs.push(`The bore bottom at ${lenOut(P.bottom)} ${lenU()} is too close to the cross hole. The brush tip has to pass the far edge of the cross hole (${lenOut(P.depth + P.cross / 2)} ${lenU()}) and still stop 1 mm above the bottom. Check both depths: the cross-hole depth is measured to its center.`);
    else if (whole && !P.blind && P.blen - 1 < P.depth + P.cross / 2) errs.push(`The bore is ${lenOut(P.blen)} ${lenU()} long, so it ends at or before the far edge of the cross hole (${lenOut(P.depth + P.cross / 2)} ${lenU()}). The brush tip has to pass that edge and still stay 1 mm inside the bore. Check the bore length and the cross-hole depth.`);
    if (sb) {
      const mb = typeof SF_SHANK_MINBORE === 'function' ? SF_SHANK_MINBORE(R.dia, R.grit.grit) : R.dia;
      if (R.dia > P.main) errs.push(`The Ø${lenOut(R.dia)} ${lenU()} brush is bigger than the Ø${lenOut(P.main)} ${lenU()} bore.`);
      else if (orbit + R.dia / 2 > P.main / 2 + 1e-9) errs.push(`At an orbit radius of ${lenOut(orbit)} ${lenU()} the Ø${lenOut(R.dia)} ${lenU()} brush would press into the wall of the Ø${lenOut(P.main)} ${lenU()} bore before it turns. The largest orbit is ${lenOut((P.main - R.dia) / 2)} ${lenU()}.`);
      else if (mb && P.main < mb) errs.push(`NOGA uses the Ø${R.dia} surface brush in bores from Ø${lenOut(mb)} ${lenU()} (#${R.grit.grit}). Pick a smaller brush for this bore.`);
    }
    if (far > L - CNC_GRIP && sb) errs.push(`The tip has to reach ${lenOut(far)} ${lenU()}, but the Ø${R.dia} brush on the ${shank.sku} shank (${lenOut(L)} ${lenU()} with its fibers) leaves only ${lenOut(L - CNC_GRIP)} ${lenU()} below the 30 mm grip. Ask NOGA about a longer shank.`);
    else if (far > L - CNC_GRIP && !holder) errs.push(`The tip has to reach ${lenOut(far)} ${lenU()}, but this ${lenOut(L)} ${lenU()} brush leaves only ${lenOut(L - CNC_GRIP)} ${lenU()} below the 30 mm grip, and the Ø${lenOut(P.main)} ${lenU()} bore is too narrow for a holder to follow the Ø${lenOut(ds)} ${lenU()} shank in. Ask NOGA about the long version.`);
    if (P.cross >= P.main) errs.push('The cross hole must be smaller than the main bore.');
    else if (P.shape === 'X' && P.cross > 0.7 * P.main) errs.push(`For a hole that crosses on both sides, the cross hole should be at most 70% of the main bore (Ø${lenOut(0.7 * P.main)}).`);
  }
  return { M, P, R, p, L, max, far, near, far0, near0, short, top, holder, ds, whole, end, fib, sb, shank, orbit, turns, errs, need, wet, rec, rpm, feed, own };
}

/* numbers in the program: mm, or inch when the guide is set to inches (the machine must then be in G20 / G70) */
function cncNums(C) {
  const k = isIn() ? 1 / 25.4 : 1, lp = isIn() ? 4 : 3;
  const n = (v, dp) => { const s = (+v).toFixed(dp); return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '.') : s + '.'; };
  const len = v => n(v * k, lp), feed = v => n(v * k, isIn() ? 1 : 0), int = v => String(Math.round(v));
  const t = v => String(+(v * k).toFixed(lp)), tf = v => String(+(v * k).toFixed(isIn() ? 1 : 0));   // plain numbers for comments
  const { M, P, R, p, rpm, feed: fdv, rec } = C;
  return {
    unit: isIn() ? 'INCH' : 'MM', len, feed, int,
    depth: len(P.depth), cross: len(P.cross), clear: len(CNC_CLEAR), rpm: int(rpm), fd: feed(fdv), strokes: int(P.strokes),
    entry: feed(M.entry), safe: len(M.safeZ), dwell: n(M.dwell, 1), max: int(C.max), bottom: P.blind ? len(P.bottom) : '0', L: len(C.L),
    main: len(P.main), shape: P.shape === 'X' ? '1' : '0', grip: len(CNC_GRIP), face: len(CNC_FACE), hold: len(C.holder ? C.holder.entry : 0), nose: t(C.holder ? C.holder.nose : 0), one: len(1), top: len(1),
    orbit: len(C.orbit), turns: int(C.turns), sdia: len(R.dia), fib: len(C.fib), fib2: len(2), blen: len(P.blen || 0),
    title: C.sb ? 'UFIBER CROSS-HOLE DEBURRING - SURFACE BRUSH ON SHANK' : 'UFIBER CROSS-HOLE DEBURRING',
    eps: isIn() ? '0.0003' : '0.002',   // rounding slack: the page checks the exact sizes and blocks the program first
    cool: (M.cool || '').trim().toUpperCase(),
    head: [
      C.sb ? `Brush: ${R.sku} / ${R.desc} - D${R.dia} #${R.grit.grit} surface brush, NO sleeve, on shank ${C.shank.sku} / ${C.shank.code}${C.shank.sku !== cncShankOf(R).sku ? ' (long reach)' : ''}`
        : `Brush: ${R.sku} / ${R.desc} - D${R.dia} #${R.grit.grit} cross-hole`,
      `Main bore D${t(P.main)} - cross hole D${t(P.cross)} at Z-${t(P.depth)} - ${P.shape === 'X' ? 'crosses both sides' : 'T-hole'}${P.blind ? ` - blind bore, bottom Z-${t(P.bottom)}` : C.whole ? ` - through bore ${t(P.blen)} long` : ''}`,
      ...(C.short ? ['Cross hole near the bottom - the stroke ends 1 mm above the bottom - NOGA practice'] : []),
      ...(C.top && !C.whole ? [`Cross hole near the entrance - the stroke turns back ${t(CNC_FACE)} ${isIn() ? 'in' : 'mm'} inside the bore`] : []),
      ...(C.holder ? [`LONG HOLDER NEEDED: it enters the bore up to ${t(C.holder.entry)} ${isIn() ? 'in' : 'mm'} - nose under D${t(C.holder.nose)} - check its clearance`] : []),
      ...(C.whole ? [`WHOLE MAIN BORE: tip from Z-${t(C.near)} (all fibers inside the bore) to Z-${t(C.far)} (1 mm before the bore ${P.blind ? 'bottom' : 'exit'})`] : []),
      ...(C.orbit > 0 ? [`Orbit R${t(C.orbit)} around the bore axis - ${int(C.turns)} helical turns per stroke - brush edge ${t(P.main / 2 - C.orbit - R.dia / 2)} ${isIn() ? "in" : "mm"} off the wall at rest, the fibers spread to it`] : C.sb ? ['Strokes on the bore axis - the brush fills the bore'] : []),
      `${C.own ? 'Customer values' : 'UFIBER speeds calculator'}: ${int(rpm)} RPM - F${tf(fdv)} - stroke ${t(C.far - C.near)} - ${int(P.strokes)} strokes per direction - CW then CCW`,
      ...(C.own ? [`UFIBER speeds calculator gave ${int(rec.rpm)} RPM - F${tf(rec.feed)}`] : []),
      `Coolant: ${String(p.coolant || '').replace(/[()]/g, '')}`,
      `Units ${isIn() ? 'INCH - machine in inch mode' : 'MM'} - tool length = BRUSH TIP - Z0 = face where the main bore starts`,
    ],
    safety: [
      'VERIFY all data. Dry run with the brush STOPPED first',
      'Stop at once on vibration. Brush on the bore axis - threaded bore: check the threads on the first part',
      'Burrs remain: add strokes, not stroke length - or raise RPM in 1000 steps to the max',
    ],
  };
}

function cncFanucLike(C, mazak) {
  const N = cncNums(C), o = 'O' + (C.M.prog || '8101').replace(/\D/g, '').slice(0, 5).padStart(4, '0');
  const cool = N.cool ? `${N.cool.padEnd(26)}(Coolant ON)` : '(No coolant code given - air or dry per NOGA row)';
  const orb = C.orbit > 0, sb = C.sb, P = C.P;
  // one rotation direction: N strokes on the axis, or N strokes of helical turns around it
  const dir = (m, g, first) => orb ? `${m} S#103                 (${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'})
G04 X#108${first ? '                 (Wait for full speed)' : ''}
G17 G91 G01 X#115 F#104   (Out to the orbit radius - turning)
#130 = 0
WHILE [#130 LT #105] DO1
#131 = 0
WHILE [#131 LT #116] DO2
${g} X0 Y0 Z#122 I-#115 J0 F#104  (${first ? 'Step 3 - pull back' : 'Pull back'}: one helical turn up)
#131 = #131 + 1
END2
#131 = 0
WHILE [#131 LT #116] DO2
${g} X0 Y0 Z-#122 I-#115 J0 F#104 (${first ? 'Step 4 - push forward' : 'Push forward'}: one helical turn down)
#131 = #131 + 1
END2
#130 = #130 + 1
END1
G01 X-#115 F#104          (Back to the bore axis)
G90
M05                       (${first ? 'Step 5' : 'Step 7'} - stop rotation)
G04 X#108                 (Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'})`
    : `${m} S#103                 (${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'})
G04 X#108${first ? '                 (Wait for full speed)' : ''}
#130 = 0
WHILE [#130 LT #105] DO1
G01 Z#121 F#104           (${first ? 'Step 3 - pull back through the intersection' : 'Pull back'})
G01 Z#120 F#104           (${first ? 'Step 4 - push forward through the intersection' : 'Push forward'})
#130 = #130 + 1
END1
M05                       (${first ? 'Step 5' : 'Step 7'} - stop rotation)
G04 X#108                 (Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'})`;
  return `%
${o} (${N.title} - SUBPROGRAM${mazak ? ' - MAZAK EIA' : ''})
${N.head.map(h => `(${h})`).join('\n')}
(Call from main after G90 G54 G43 H.. and XY on the bore axis: M98 P${o.slice(1)})
(${N.safety[0]}. Controller: ${mazak ? 'MAZAK EIA/ISO - EIA mode, not MAZATROL' : 'FANUC'})
${N.safety.slice(1).map(h => `(${h})`).join('\n')}

(--- PARAMETERS ---)
#100 = ${N.depth.padEnd(10)}(Z depth of the cross-hole centerline from Z0)
#101 = ${N.cross.padEnd(10)}(Cross-hole diameter)
#102 = ${N.clear.padEnd(10)}(Clearance past each side of the cross hole)
#103 = ${N.rpm.padEnd(10)}(Spindle RPM)
#104 = ${N.fd.padEnd(10)}(Stroke feed)
#105 = ${N.strokes.padEnd(10)}(Strokes per rotation direction - one = pull back + push forward)
#106 = ${N.entry.padEnd(10)}(Feed for moves inside the bore - brush STOPPED)
#107 = ${N.safe.padEnd(10)}(Safe Z above the part)
#108 = ${N.dwell.padEnd(10)}(Dwell sec - spindle start-up and full stop)
#109 = ${N.max.padEnd(10)}(Brush max RPM)
#110 = ${N.bottom.padEnd(10)}(Blind-bore bottom depth from Z0 - 0 = through bore)
#111 = ${N.L.padEnd(10)}(${sb ? 'Brush fibers + shank length' : 'Brush overall length'})
#112 = ${N.main.padEnd(10)}(Main bore diameter)
#113 = ${N.shape.padEnd(10)}(0 = T-hole / 1 = cross hole on both sides)
#114 = ${N.grip.padEnd(10)}(Minimum shank grip)
${C.holder ? `#125 = ${N.hold.padEnd(10)}(Long slim holder: how far it may enter the bore)
` : ''}${orb ? `#115 = ${N.orbit.padEnd(10)}(Orbit radius around the bore axis)
#116 = ${N.turns.padEnd(10)}(Helical turns per stroke)
` : ''}${sb ? `#117 = ${N.sdia.padEnd(10)}(Brush diameter at rest)
` : ''}${C.whole ? `#118 = 1         (1 = whole main bore / 0 = cross-hole zone only)
#119 = ${N.fib.padEnd(10)}(Fiber length - the stroke starts with all fibers inside)
${P.blind ? '' : `#124 = ${N.blen.padEnd(10)}(Through-bore length from Z0)
`}` : ''}
(--- CALCULATIONS ---)
#120 = -[#100 + #101/2 + #102]   (Far point - tip past the cross hole)
#121 = -[#100 - #101/2 - #102]   (Near point - tip before the cross hole)
IF [#110 EQ 0] GOTO 5
IF [-#120 LE [#110 - ${N.one}]] GOTO 5
#120 = -[#110 - ${N.one}]          (Blind bore: the far point stops 1 mm above the bottom)
N5
${C.whole ? `IF [#118 EQ 0] GOTO 6
#120 = -[${P.blind ? '#110' : '#124'} - ${N.one}]          (Whole bore: far point 1 mm before the bore ${P.blind ? 'bottom' : 'exit'})
IF [-#121 LE [#119 + ${N.fib2}]] GOTO 6
#121 = -[#119 + ${N.fib2}]         (Whole bore: near point with all fibers inside)
N6
` : ''}IF [-#121 GE ${N.face}] GOTO 7
#121 = -${N.face}          (Cross hole near the entrance: near point kept inside the bore)
N7

(--- SAFETY CHECKS ---)
IF [#103 GT #109] THEN #3000 = 1 (RPM ABOVE BRUSH MAXIMUM)
IF [[#100 - #101/2] LT [${N.face} - ${N.eps}]] THEN #3000 = 2 (CROSS HOLE TOO CLOSE TO THE ENTRANCE)
IF [-#120 LT [#100 + #101/2 - ${N.eps}]] THEN #3000 = 3 (BORE END TOO CLOSE TO THE CROSS HOLE)
IF [-#120 GT [#111 - #114${C.holder ? ' + #125' : ''} + ${N.eps}]] THEN #3000 = 4 (REACH LONGER THAN BRUSH - GRIP)
IF [#101 GE [#112 + ${N.eps}]] THEN #3000 = 5 (CROSS HOLE NOT SMALLER THAN MAIN BORE)
IF [#113 EQ 0] GOTO 20
IF [#101 GT [0.7 * #112 + ${N.eps}]] THEN #3000 = 6 (CROSS HOLE OVER 70 PCT OF MAIN BORE)
N20
${sb ? `IF [[${orb ? '#115 + ' : ''}#117/2] GT [#112/2 + ${N.eps}]] THEN #3000 = 7 (BRUSH${orb ? ' AT THIS ORBIT' : ''} DOES NOT FIT THE BORE)
` : ''}${orb ? `IF [#115 LE 0] THEN #3000 = 8 (ORBIT RADIUS OR TURNS NOT VALID)
IF [#116 LT 1] THEN #3000 = 8 (ORBIT RADIUS OR TURNS NOT VALID)
#122 = [#121 - #120] / #116      (Z per helical turn)
` : ''}
(--- CYCLE ---)
M05                       (Make sure the spindle is stopped)
G00 Z#107                 (Safe height on the bore axis)
${cool}
G01 Z#120 F#106           (Step 1 - insert WITHOUT rotation to the far point)

${dir('M03', 'G02', true)}

${dir('M04', 'G03', false)}

G01 Z${N.top} F#106             (Step 8 - withdraw while STOPPED)
G00 Z#107
${N.cool ? 'M09                       (Coolant OFF)\n' : ''}M99
%`;
}

function cncSinumerikR(C) {
  const N = cncNums(C), orb = C.orbit > 0, sb = C.sb, P = C.P;
  const chk = (cond, msg) => `IF ${cond}\n  MSG("${msg}")\n  M0\n  M30\nENDIF`;
  const dir = (m, g, first) => orb ? `${m} S=R103                 ; ${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'}
G4 F=R108${first ? '                 ; Wait for full speed' : ''}
G17 G91 G1 X=R115 F=R104   ; Out to the orbit radius - turning
R130 = 0
WHILE R130 < R105
  R131 = 0
  WHILE R131 < R116
    ${g} X0 Y0 Z=R122 I=-R115 J0 F=R104  ; ${first ? 'Step 3 - pull back' : 'Pull back'}: one helical turn up
    R131 = R131 + 1
  ENDWHILE
  R131 = 0
  WHILE R131 < R116
    ${g} X0 Y0 Z=-R122 I=-R115 J0 F=R104 ; ${first ? 'Step 4 - push forward' : 'Push forward'}: one helical turn down
    R131 = R131 + 1
  ENDWHILE
  R130 = R130 + 1
ENDWHILE
G1 X=-R115 F=R104          ; Back to the bore axis
G90
M5                        ; ${first ? 'Step 5' : 'Step 7'} - stop rotation
G4 F=R108                 ; Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'}`
    : `${m} S=R103                 ; ${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'}
G4 F=R108${first ? '                 ; Wait for full speed' : ''}
R130 = 0
WHILE R130 < R105
  G1 Z=R121 F=R104        ; ${first ? 'Step 3 - pull back through the intersection' : 'Pull back'}
  G1 Z=R120 F=R104        ; ${first ? 'Step 4 - push forward through the intersection' : 'Push forward'}
  R130 = R130 + 1
ENDWHILE
M5                        ; ${first ? 'Step 5' : 'Step 7'} - stop rotation
G4 F=R108                 ; Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'}`;
  return `; ${cncFileName(C)}  (${N.title} - SUBPROGRAM)
${N.head.map(h => '; ' + h).join('\n')}
; Call from main after G90 G54, tool + D offset active and XY on the bore axis:  ${cncFileName(C).replace(/\.SPF$/, '')}
; ${N.safety[0]}. Controller: SINUMERIK 840D
${N.safety.slice(1).map(h => '; ' + h).join('\n')}

; --- PARAMETERS ---
R100 = ${N.depth.padEnd(10)}; Z depth of the cross-hole centerline from Z0
R101 = ${N.cross.padEnd(10)}; Cross-hole diameter
R102 = ${N.clear.padEnd(10)}; Clearance past each side of the cross hole
R103 = ${N.rpm.padEnd(10)}; Spindle RPM
R104 = ${N.fd.padEnd(10)}; Stroke feed
R105 = ${N.strokes.padEnd(10)}; Strokes per rotation direction - one = pull back + push forward
R106 = ${N.entry.padEnd(10)}; Feed for moves inside the bore - brush STOPPED
R107 = ${N.safe.padEnd(10)}; Safe Z above the part
R108 = ${N.dwell.padEnd(10)}; Dwell sec - spindle start-up and full stop
R109 = ${N.max.padEnd(10)}; Brush max RPM
R110 = ${N.bottom.padEnd(10)}; Blind-bore bottom depth from Z0 - 0 = through bore
R111 = ${N.L.padEnd(10)}; ${sb ? 'Brush fibers + shank length' : 'Brush overall length'}
R112 = ${N.main.padEnd(10)}; Main bore diameter
R113 = ${N.shape.padEnd(10)}; 0 = T-hole / 1 = cross hole on both sides
R114 = ${N.grip.padEnd(10)}; Minimum shank grip
${C.holder ? `R125 = ${N.hold.padEnd(10)}; Long slim holder: how far it may enter the bore
` : ''}${orb ? `R115 = ${N.orbit.padEnd(10)}; Orbit radius around the bore axis
R116 = ${N.turns.padEnd(10)}; Helical turns per stroke
` : ''}${sb ? `R117 = ${N.sdia.padEnd(10)}; Brush diameter at rest
` : ''}${C.whole ? `R118 = 1         ; 1 = whole main bore / 0 = cross-hole zone only
R119 = ${N.fib.padEnd(10)}; Fiber length - the stroke starts with all fibers inside
${P.blind ? '' : `R124 = ${N.blen.padEnd(10)}; Through-bore length from Z0
`}` : ''}
; --- CALCULATIONS ---
R120 = -(R100 + R101/2 + R102)   ; Far point - tip past the cross hole
R121 = -(R100 - R101/2 - R102)   ; Near point - tip before the cross hole
IF (R110 > 0) AND (-R120 > R110 - ${N.one})
  R120 = -(R110 - ${N.one})      ; Blind bore: the far point stops 1 mm above the bottom
ENDIF
${C.whole ? `IF R118 == 1
  R120 = -(${P.blind ? 'R110' : 'R124'} - ${N.one})      ; Whole bore: far point 1 mm before the bore ${P.blind ? 'bottom' : 'exit'}
ENDIF
IF (R118 == 1) AND (-R121 > R119 + ${N.fib2})
  R121 = -(R119 + ${N.fib2})     ; Whole bore: near point with all fibers inside
ENDIF
` : ''}IF -R121 < ${N.face}
  R121 = -${N.face}      ; Cross hole near the entrance: near point kept inside the bore
ENDIF

; --- SAFETY CHECKS ---
${chk('R103 > R109', 'RPM ABOVE BRUSH MAXIMUM')}
${chk(`R100 - R101/2 < ${N.face} - ${N.eps}`, 'CROSS HOLE TOO CLOSE TO THE ENTRANCE')}
${chk(`-R120 < R100 + R101/2 - ${N.eps}`, 'BORE END TOO CLOSE TO THE CROSS HOLE')}
${chk(`-R120 > R111 - R114${C.holder ? ' + R125' : ''} + ${N.eps}`, 'REACH LONGER THAN BRUSH - GRIP')}
${chk(`R101 >= R112 + ${N.eps}`, 'CROSS HOLE NOT SMALLER THAN MAIN BORE')}
${chk(`(R113 == 1) AND (R101 > 0.7 * R112 + ${N.eps})`, 'CROSS HOLE OVER 70 PCT OF MAIN BORE')}
${sb ? chk(`${orb ? 'R115 + ' : ''}R117/2 > R112/2 + ${N.eps}`, `BRUSH${orb ? ' AT THIS ORBIT' : ''} DOES NOT FIT THE BORE`) + '\n' : ''}${orb ? chk('(R115 <= 0) OR (R116 < 1)', 'ORBIT RADIUS OR TURNS NOT VALID') + `
R122 = (R121 - R120) / R116      ; Z per helical turn
` : ''}
; --- CYCLE ---
M5                        ; Make sure the spindle is stopped
G0 Z=R107                 ; Safe height on the bore axis
${N.cool ? `${N.cool.padEnd(26)}; Coolant ON` : '; No coolant code given - air or dry per NOGA row'}
G1 Z=R120 F=R106          ; Step 1 - insert WITHOUT rotation to the far point

${dir('M3', 'G2', true)}

${dir('M4', 'G3', false)}

G1 Z${N.top} F=R106             ; Step 8 - withdraw while STOPPED
G0 Z=R107
${N.cool ? 'M9                        ; Coolant OFF\n' : ''}RET`;
}

/* SINUMERIK: named local variables (DEF REAL) instead of R-parameters. R-parameters are shared by every program in the
   channel, and the number of them depends on the machine data, so R100+ may not exist or may hold the shop's own values. */
const CNC_SIN_VARS = { 100: 'UF_DEPTH', 101: 'UF_XDIA', 102: 'UF_CLEAR', 103: 'UF_RPM', 104: 'UF_FEED', 105: 'UF_STROKES', 106: 'UF_FIN',
  107: 'UF_SAFEZ', 108: 'UF_DWELL', 109: 'UF_MAXRPM', 110: 'UF_BOTTOM', 111: 'UF_BRUSHL', 112: 'UF_BORE', 113: 'UF_BOTH', 114: 'UF_GRIP',
  115: 'UF_ORBIT', 116: 'UF_TURNS', 117: 'UF_BRUSHD', 118: 'UF_WHOLE', 119: 'UF_FIBER', 120: 'UF_FAR', 121: 'UF_NEAR', 122: 'UF_ZTURN',
  124: 'UF_BORELEN', 125: 'UF_HOLDER', 130: 'UF_I', 131: 'UF_J' };
function cncSinumerik(C) {
  const used = new Set(), name = (_, k) => (used.add(+k), CNC_SIN_VARS[k]), w = 10;
  const out = cncSinumerikR(C).split('\n').map(l => {   // only the code part of a line: comments keep their text and column
    const c = l.indexOf(';'), code = c < 0 ? l : l.slice(0, c), rest = c < 0 ? '' : l.slice(c);
    const nc = code.replace(/^R(1\d\d) = /, (_, k) => (used.add(+k), CNC_SIN_VARS[k].padEnd(w) + ' = ')).replace(/\bR(1\d\d)\b/g, name);
    if (!rest || !code.trim()) return nc + rest;
    const t = nc.trimEnd(), col = code.length + 7;
    return (t.length < col ? t.padEnd(col) : t + ' ') + rest;
  }).join('\n');
  const vars = Object.keys(CNC_SIN_VARS).filter(k => used.has(+k)).map(k => CNC_SIN_VARS[k]);
  const defs = [];
  for (let i = 0; i < vars.length; i += 7) defs.push('DEF REAL ' + vars.slice(i, i + 7).join(', '));
  return out.replace('\n; --- PARAMETERS ---\n', `\n; --- LOCAL VARIABLES (this program only - no R-parameters used) ---\n${defs.join('\n')}\n\n; --- PARAMETERS ---\n`);
}

function cncOkuma(C) {
  const N = cncNums(C), orb = C.orbit > 0, sb = C.sb, P = C.P;
  const err = (l, msg) => `${l} M00 (${msg})\nM02`;
  const k = cncFileName(C).replace(/\.SSB$/, '');
  const dir = (m, g, first, n) => orb ? `S=VC103 ${m}               (${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'})
G04 F=VC108${first ? '               (Wait for full speed)' : ''}
G17 G91 G01 X=VC115 F=VC104 (Out to the orbit radius - turning)
VC130 = 0
VC131 = 0
NLP${n} ${g} X0 Y0 Z=VC122 I=-VC115 J0 F=VC104  (${first ? 'Step 3 - pull back' : 'Pull back'}: one helical turn up)
VC131 = VC131 + 1
IF [VC131 LT VC116] NLP${n}
VC131 = 0
NLQ${n} ${g} X0 Y0 Z=-VC122 I=-VC115 J0 F=VC104 (${first ? 'Step 4 - push forward' : 'Push forward'}: one helical turn down)
VC131 = VC131 + 1
IF [VC131 LT VC116] NLQ${n}
VC131 = 0
VC130 = VC130 + 1
IF [VC130 LT VC105] NLP${n}
G01 X=-VC115 F=VC104      (Back to the bore axis)
G90
M05                       (${first ? 'Step 5' : 'Step 7'} - stop rotation)
G04 F=VC108               (Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'})`
    : `S=VC103 ${m}               (${first ? 'Step 2 - start CW only inside the bore' : 'Step 6 - the same CCW'})
G04 F=VC108${first ? '               (Wait for full speed)' : ''}
VC130 = 0
NLP${n} G01 Z=VC121 F=VC104  (${first ? 'Step 3 - pull back through the intersection' : 'Pull back'})
G01 Z=VC120 F=VC104       (${first ? 'Step 4 - push forward through the intersection' : 'Push forward'})
VC130 = VC130 + 1
IF [VC130 LT VC105] NLP${n}
M05                       (${first ? 'Step 5' : 'Step 7'} - stop rotation)
G04 F=VC108               (Wait for a FULL stop before ${first ? 'reversing' : 'withdrawing'})`;
  return `O${k} (${N.title} - SUBPROGRAM - FILE ${k}.SSB)
${N.head.map(h => `(${h})`).join('\n')}
(Call from main after G90 G15 H.., tool length active and XY on the bore axis:  CALL O${k})
(${N.safety[0]}. Controller: OKUMA OSP)
${N.safety.slice(1).map(h => `(${h})`).join('\n')}

( --- PARAMETERS --- )
VC100 = ${N.depth.padEnd(10)}(Z depth of the cross-hole centerline from Z0)
VC101 = ${N.cross.padEnd(10)}(Cross-hole diameter)
VC102 = ${N.clear.padEnd(10)}(Clearance past each side of the cross hole)
VC103 = ${N.rpm.padEnd(10)}(Spindle RPM)
VC104 = ${N.fd.padEnd(10)}(Stroke feed)
VC105 = ${N.strokes.padEnd(10)}(Strokes per rotation direction - one = pull back + push forward)
VC106 = ${N.entry.padEnd(10)}(Feed for moves inside the bore - brush STOPPED)
VC107 = ${N.safe.padEnd(10)}(Safe Z above the part)
VC108 = ${N.dwell.padEnd(10)}(Dwell sec - spindle start-up and full stop)
VC109 = ${N.max.padEnd(10)}(Brush max RPM)
VC110 = ${N.bottom.padEnd(10)}(Blind-bore bottom depth from Z0 - 0 = through bore)
VC111 = ${N.L.padEnd(10)}(${sb ? 'Brush fibers + shank length' : 'Brush overall length'})
VC112 = ${N.main.padEnd(10)}(Main bore diameter)
VC113 = ${N.shape.padEnd(10)}(0 = T-hole / 1 = cross hole on both sides)
VC114 = ${N.grip.padEnd(10)}(Minimum shank grip)
${C.holder ? `VC125 = ${N.hold.padEnd(10)}(Long slim holder: how far it may enter the bore)
` : ''}${orb ? `VC115 = ${N.orbit.padEnd(10)}(Orbit radius around the bore axis)
VC116 = ${N.turns.padEnd(10)}(Helical turns per stroke)
` : ''}${sb ? `VC117 = ${N.sdia.padEnd(10)}(Brush diameter at rest)
` : ''}${C.whole ? `VC118 = 1         (1 = whole main bore / 0 = cross-hole zone only)
VC119 = ${N.fib.padEnd(10)}(Fiber length - the stroke starts with all fibers inside)
${P.blind ? '' : `VC124 = ${N.blen.padEnd(10)}(Through-bore length from Z0)
`}` : ''}
( --- CALCULATIONS --- )
VC120 = -[VC100 + VC101/2 + VC102]   (Far point - tip past the cross hole)
VC121 = -[VC100 - VC101/2 - VC102]   (Near point - tip before the cross hole)
IF [VC110 EQ 0] NCK0
IF [-VC120 LE [VC110 - ${N.one}]] NCK0
VC120 = -[VC110 - ${N.one}]        (Blind bore: the far point stops 1 mm above the bottom)
NCK0
${C.whole ? `IF [VC118 EQ 0] NCKW
VC120 = -[${P.blind ? 'VC110' : 'VC124'} - ${N.one}]        (Whole bore: far point 1 mm before the bore ${P.blind ? 'bottom' : 'exit'})
IF [-VC121 LE [VC119 + ${N.fib2}]] NCKW
VC121 = -[VC119 + ${N.fib2}]       (Whole bore: near point with all fibers inside)
NCKW
` : ''}IF [-VC121 GE ${N.face}] NCKF
VC121 = -${N.face}        (Cross hole near the entrance: near point kept inside the bore)
NCKF

( --- SAFETY CHECKS --- )
IF [VC103 GT VC109] NER1
IF [[VC100 - VC101/2] LT [${N.face} - ${N.eps}]] NER2
IF [-VC120 LT [VC100 + VC101/2 - ${N.eps}]] NER3
IF [-VC120 GT [VC111 - VC114${C.holder ? ' + VC125' : ''} + ${N.eps}]] NER4
IF [VC101 GE [VC112 + ${N.eps}]] NER5
IF [VC113 EQ 0] NCK2
IF [VC101 GT [0.7 * VC112 + ${N.eps}]] NER6
NCK2
${sb ? `IF [[${orb ? 'VC115 + ' : ''}VC117/2] GT [VC112/2 + ${N.eps}]] NER7
` : ''}${orb ? `IF [VC115 LE 0] NER8
IF [VC116 LT 1] NER8
VC122 = [VC121 - VC120] / VC116      (Z per helical turn)
` : ''}GOTO NRUN
${err('NER1', 'RPM ABOVE BRUSH MAXIMUM')}
${err('NER2', 'CROSS HOLE TOO CLOSE TO THE ENTRANCE')}
${err('NER3', 'BORE END TOO CLOSE TO THE CROSS HOLE')}
${err('NER4', 'REACH LONGER THAN BRUSH - GRIP')}
${err('NER5', 'CROSS HOLE NOT SMALLER THAN MAIN BORE')}
${err('NER6', 'CROSS HOLE OVER 70 PCT OF MAIN BORE')}
${sb ? err('NER7', `BRUSH${orb ? ' AT THIS ORBIT' : ''} DOES NOT FIT THE BORE`) + '\n' : ''}${orb ? err('NER8', 'ORBIT RADIUS OR TURNS NOT VALID') + '\n' : ''}
( --- CYCLE --- )
NRUN M05                  (Make sure the spindle is stopped)
G00 Z=VC107               (Safe height on the bore axis)
${N.cool ? `${N.cool.padEnd(26)}(Coolant ON)` : '(No coolant code given - air or dry per NOGA row)'}
G01 Z=VC120 F=VC106       (Step 1 - insert WITHOUT rotation to the far point)

${dir('M03', 'G02', true, 1)}

${dir('M04', 'G03', false, 2)}

G01 Z${N.top} F=VC106           (Step 8 - withdraw while STOPPED)
G00 Z=VC107
${N.cool ? 'M09                       (Coolant OFF)\n' : ''}RTS`;
}

function cncProgram(C) {
  const k = C.M.ctrl;
  return k === 'SINUMERIK' ? cncSinumerik(C) : k === 'OKUMA' ? cncOkuma(C) : cncFanucLike(C, k === 'MAZAK');
}
function cncFileName(C) {
  const k = C.M.ctrl, o = (C.M.prog || '8101').replace(/\D/g, '').slice(0, 5).padStart(4, '0');
  if (C.sb) return k === 'SINUMERIK' ? 'UF_CROSSHOLE_SB.SPF' : k === 'OKUMA' ? 'UFSB.SSB' : `O${o}.nc`;
  return k === 'SINUMERIK' ? 'UF_CROSSHOLE.SPF' : k === 'OKUMA' ? 'UFCH.SSB' : `O${o}.nc`;
}

/* ---------- small sketches for the part options ---------- */
function cncSketch(k) {
  const part = 'fill="var(--line)"', hole = 'fill="var(--surface)"', burr = 'fill="var(--bad)"';
  const bore = (blind) => `<rect x="8" y="6" width="56" height="${blind ? 34 : 40}" ${part}/>${blind ? '<rect x="8" y="40" width="56" height="6" fill="var(--line)"/>' : ''}<rect x="29" y="6" width="14" height="${blind ? 28 : 40}" ${hole}/>`;
  if (k === 'T' || k === 'X') {
    const r = `<rect x="43" y="20" width="21" height="8" ${hole}/><path d="M43 20l-3 2 3 1zM43 28l-3-2 3-1z" ${burr}/>`;
    const l = `<rect x="8" y="20" width="21" height="8" ${hole}/><path d="M29 20l3 2-3 1zM29 28l3-2-3-1z" ${burr}/>`;
    return `<svg viewBox="0 0 72 48" aria-hidden="true">${bore(false)}${r}${k === 'X' ? l : ''}<path d="M36 1v4" stroke="var(--accent)" stroke-width="2"/><path d="M33 3l3 3 3-3" fill="none" stroke="var(--accent)" stroke-width="1.6"/></svg>`;
  }
  if (k === 'zx' || k === 'zb') {
    const y0 = k === 'zx' ? 14 : 9, y1 = k === 'zx' ? 34 : 43;
    return `<svg viewBox="0 0 72 48" aria-hidden="true">${bore(false)}<rect x="43" y="20" width="21" height="8" ${hole}/><path d="M43 20l-3 2 3 1zM43 28l-3-2 3-1z" ${burr}/><rect x="33" y="${y0}" width="6" height="${y1 - y0}" rx="2" fill="var(--accent)" opacity=".35"/><path d="M24 ${y0}v${y1 - y0}M21.5 ${y0 + 3}l2.5-3 2.5 3M21.5 ${y1 - 3}l2.5 3 2.5-3" fill="none" stroke="var(--accent)" stroke-width="1.6"/></svg>`;
  }
  const blind = k === 'blind';
  return `<svg viewBox="0 0 72 48" aria-hidden="true">${bore(blind)}<rect x="43" y="18" width="21" height="7" ${hole}/>${blind ? '<path d="M29 34h14" stroke="var(--ink)" stroke-width="1.6"/>' : '<path d="M36 41v6M33 44l3 3 3-3" fill="none" stroke="var(--ink-3)" stroke-width="1.4" stroke-dasharray="2 2"/>'}</svg>`;
}

/* ---------- the cycle, animated with the customer's own sizes ----------
   A section along the main bore, to scale where it can be (holes too small to see are drawn at a
   minimum size; the labels always carry the real numbers). It plays the same moves the program makes. */
function cncSimFrames(C) {
  const P = C.P, N = P.strokes, f = [], rpm = fmtN(C.rpm);
  let burr = 1; const dec = 1 / (2 * N + 1);
  const orb = C.orbit > 0, tn = orb ? `, ${C.turns} helical turn${C.turns > 1 ? 's' : ''} around the axis` : '';
  const add = (z, rot, cap, step, wide = !!rot, x = 0) => f.push({ z, rot, wide, x, burr: Math.max(0, +burr.toFixed(2)), cap, step });
  const pullT = C.whole ? 'pull back up the bore' : 'pull back through the intersection', pushT = C.whole ? 'push forward down the bore' : 'push forward through the intersection';
  add('out', '', 'Brush stopped above the part, on the bore axis', 0);
  add('far', '', `Insert with the brush STOPPED, past the burr, to ${C.whole ? `1 mm before the bore ${P.blind ? 'bottom' : 'exit'}` : C.short ? '1 mm above the bore bottom' : '5 mm beyond the cross hole'}`, 1);
  add('far', 'CW', `Start clockwise at ${rpm} RPM, only inside the bore${orb ? `, then move out to the ${lenOut(C.orbit)} ${lenU()} orbit` : ''}`, 2);
  for (let i = 1; i <= N; i++) { add('near', 'CW', `CW stroke ${i} of ${N}: ${pullT}${tn}`, 3, true, orb ? 1 : 0); burr -= dec; add('far', 'CW', `CW stroke ${i} of ${N}: ${pushT}${tn}`, 3, true, orb ? -1 : 0); }
  add('far', '', `${orb ? 'Back to the bore axis, then stop' : 'Stop'} the spindle and wait for a FULL stop`, 4);
  add('far', 'CCW', `Start counter-clockwise at ${rpm} RPM`, 5);
  for (let i = 1; i <= N; i++) { add('near', 'CCW', `CCW stroke ${i} of ${N}: pull back${tn}`, 6, true, orb ? 1 : 0); burr -= dec; if (i === N) burr = 0; add('far', 'CCW', `CCW stroke ${i} of ${N}: push forward${tn}`, 6, true, orb ? -1 : 0); }
  add('far', '', 'Stop the spindle and wait for a FULL stop', 7);
  add('out', '', 'Withdraw with the brush STOPPED. Done.', 8);
  return f;
}
let cncTwC;
function cncTextW(t, px) {
  if (typeof document === 'undefined') return null;
  try { const c = cncTwC || (cncTwC = document.createElement('canvas').getContext('2d')); if (!c) return null; c.font = `700 ${px}px Barlow, sans-serif`; return c.measureText(String(t)).width; } catch (e) { return null; }
}
/* the brush's fiber length (the L in its catalogue name), mm */
const cncFibL = R => +((String(R.desc || '').match(/-L(\d+)/) || [])[1]) || 60;
/* The drawing has two views, built for the width it is shown at (W), so the text is the size written here:
   - left, TO SCALE: the part, the brush (fibers, shank, the 30 mm held in the collet) and the holder, with the
     direction of rotation at the holder, above the part where it hides nothing;
   - right, DETAIL A: the stroke zone zoomed, with every Z written at the line it belongs to. */
function cncSimGeo(C, Wpx) {
  const P = C.P, R = C.R, far = C.far, near = C.near, U = lenU();
  const W = Math.round(Math.min(640, Math.max(300, Wpx || 470)));
  const narrow = W < 420, fs = narrow ? 13.5 : 13, k = .92;
  // text width: measured in the font the page really has (Barlow, or the fallback when it could not load);
  // outside a browser, from Barlow Bold's own advances (a little over, never under)
  const em = ch => /[mwMW]/.test(ch) ? .88 : /[A-Z]/.test(ch) ? .64 : /[.,·:;il'| ]/.test(ch) ? .28 : /[1ftrj]/.test(ch) ? .4 : .58;
  const tw = (t, kk = k) => (cncTextW(t, fs * kk) ?? [...String(t)].reduce((a, ch) => a + em(ch), 0) * fs * kk) + 4;
  const zs = z => (Math.abs(z) < 1e-9 ? 'Z0' : `Z${z > 0 ? '−' : '+'}${lenOut(Math.abs(z))}`);
  const bad = !!(P.blind && P.bottom - 1 < P.depth + P.cross / 2);
  // ---- detail A: from just above the near point to just past the far point (and the bottom when it is close)
  const zT = Math.max(0, near - 3), bottomIn = P.blind && P.bottom - far <= 12;
  const zB = Math.max(far + 4, P.depth + P.cross / 2 + 5, bottomIn ? P.bottom + 3 : 0);
  const labs = [];   // right of the bore, each at the line it names
  if (zT === 0) labs.push({ z: 0, t: ['Z0 face'], c: '--ink' });
  labs.push({ z: near, t: [`${zs(near)} near`], c: '--accent' });
  labs.push({ z: P.depth, t: [`Ø${lenOut(P.cross)} hole`, `center ${zs(P.depth)}`], c: '--ink' });
  labs.push({ z: far, t: [`${zs(far)} far`], c: bad ? '--bad' : '--accent' });
  if (P.blind) labs.push({ z: bottomIn ? P.bottom : zB, t: [`${bottomIn ? '' : '↓ '}bottom ${zs(P.bottom)}`], c: bad ? '--bad' : '--ink' });
  const rightW = Math.max(...labs.flatMap(l => l.t.map(t => tw(t, l.t.length > 1 && t === l.t[0] ? .95 : k))));
  const stroke = [`stroke`, `${lenOut(far - near)} ${U}`], leftW = Math.max(...stroke.map(t => tw(t))) + 14;
  // ---- the whole job, to scale (sized first: the detail gets the rest of the width)
  const SH = C.sb ? C.shank : null;
  const L2 = C.L, E = L2 - CNC_GRIP, Lf = Math.min(cncFibL(R), E), ds = SH ? SH.ds : (CROSS[R.dia]?.ds || 6);
  const nutD = (SH ? SH.c : ds) <= 7 ? 19 : 34, nutH = 18;   // the collet nut (ER11 / ER20 class)
  const hw = P.main / 2 + Math.max(5, P.main * .6);
  // a long slim holder: from the shank up out of the bore (15 mm above the face at the far point), the collet nut above it
  const Ls = C.holder ? C.holder.entry + 15 : 0, noseD = C.holder ? C.holder.nose : 0;
  const zTop = Math.min(near, 0) - E - Ls - nutH - 8, zBot = (P.blind ? Math.max(P.bottom, far) : Math.max(far, P.depth + P.cross / 2)) + 8;
  // the detail needs its labels, the stroke bracket and a bore of at least 30 px; the to-scale view gets the rest
  const room = W - 10 - (leftW + 12 + 30 + rightW + 4);
  const arrW = tw('CCW', 1), WoMax = Math.max(70, Math.min(room, narrow ? 96 : Math.round(Math.min(190, W * .34))));
  const yD0 = 50, Hz = Math.min(260, Math.max(200, 8 * (zB - zT))), yD1 = yD0 + Hz;
  const ow = so => { const xo = Math.max(24 + hw * so, nutD * .75 * so + 2, 28 + nutD / 2 * so); return { xo, Wo: xo + Math.max(hw * so, nutD / 2 * so + 6 + arrW) + 6 }; };
  let so = (yD1 - 4) / (zBot - zTop); while (ow(so).Wo > WoMax && so > .05) so *= .96;
  const { xo } = ow(so), Wo = Math.max(Math.min(WoMax, narrow ? 84 : 100), Math.round(ow(so).Wo));
  const xD0 = Wo + 8, xD1 = W - 2;
  const maxB = Math.max(30, Math.min(160, xD1 - xD0 - leftW - 12 - rightW - 4));
  const sz = Hz / (zB - zT);
  const sx = Math.min(maxB / P.main, sz), hb = Math.max(12, P.main * sx / 2), cx = xD0 + leftW + hb;
  const yz = z => yD0 + (z - zT) * sz;
  // spread the labels so they never touch; a short leader goes to the line when a label had to move
  const lh = fs * 1.08, xs = cx + hb + 12;
  const below = P.blind && !bottomIn ? lh + 6 : 0;   // a bottom far below the zone is written under the detail
  labs.forEach(l => { l.y = l.z > zB - 1e-9 && below ? yD1 + lh / 2 + 5 : Math.min(yD1, yz(l.z)); l.h = l.t.length * lh; l.c0 = l.y; });
  labs.sort((a, b) => a.y - b.y);
  for (let i = 0; i < labs.length; i++) { const lo = i ? labs[i - 1].c0 + labs[i - 1].h / 2 + 4 + labs[i].h / 2 : yD0 - 8; labs[i].c0 = Math.max(labs[i].c0, lo); }
  for (let i = labs.length - 1; i >= 0; i--) { const hi = i < labs.length - 1 ? labs[i + 1].c0 - labs[i + 1].h / 2 - 4 - labs[i].h / 2 : yD1 + 8 + below - labs[i].h / 2; labs[i].c0 = Math.min(labs[i].c0, hi); }
  const yo = z => yD1 - (zBot - z) * so;
  const safeOut = Math.min(Math.max(C.M.safeZ || 10, 3), 15);
  return { W, fs, k, narrow, bad, labs, stroke, xs, lh, xD0, xD1, yD0, yD1, Hz, sz, sx, hb, cx, zT, zB, bottomIn,
    yc: yz(P.depth), yNear: yz(near), yFar: yz(far), yBot: P.blind && bottomIn ? yz(P.bottom) : null, ch: Math.max(4, P.cross * sz / 2),
    Wo, so, xo, yo, hw, E, Lf, ds, nutD, nutH, zBot, Ls, noseD,
    tip: { out: yo(-safeOut), far: yo(far), near: yo(near) }, tipD: { out: yD0 - 14, far: yz(far), near: yz(near) },
    H: Math.round(yD1 + below + 10 + fs + 8) };
}
function cncSimSvg(C, g) {
  const P = C.P, R = C.R, { fs, k, W, xD0, xD1, yD0, yD1, cx, hb, yc, ch, yNear, yFar, yBot, so, xo, yo, hw, H } = g, hex = R.grit.hex;
  const both = P.shape === 'X', U = lenU();
  const txt = (x, y, t, o = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${((o.k || k) * fs).toFixed(2)}" text-anchor="${o.a || 'start'}" fill="var(${o.c || '--ink-2'})" font-family="Barlow,sans-serif"${o.w ? ` font-weight="${o.w}"` : ''}${o.halo ? ` paint-order="stroke" stroke="var(${o.halo})" stroke-width="4" stroke-linejoin="round"` : ''}>${t}</text>`;
  const brk = (x0, x1, y) => { let zz = ''; for (let x = x0 - 4, i = 0; x <= x1 + 4; x += 8, i++) zz += `${i ? 'L' : 'M'}${x} ${(y + (i % 2 ? 3 : -3)).toFixed(1)}`;
    return `<path d="${zz}" fill="none" stroke="var(--surface)" stroke-width="7"/><path d="${zz}" transform="translate(0 -4)" fill="none" stroke="var(--ink-3)" stroke-width="1"/><path d="${zz}" transform="translate(0 4)" fill="none" stroke="var(--ink-3)" stroke-width="1"/>`; };
  /* ---------- left: to scale ---------- */
  const y0 = yo(0), yPb = yo(g.zBot), bw = Math.max(3, P.main * so), cw = Math.max(2, P.cross * so), ycO = yo(P.depth);
  let ov = `<rect x="${(xo - hw * so).toFixed(1)}" y="${y0.toFixed(1)}" width="${(2 * hw * so).toFixed(1)}" height="${(yPb - y0).toFixed(1)}" fill="var(--line)"/>`;
  ov += `<rect x="${(xo - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${((P.blind ? yo(P.bottom) : yPb) - y0).toFixed(1)}" fill="var(--surface)"/>`;
  ov += `<rect x="${(xo + bw / 2).toFixed(1)}" y="${(ycO - cw / 2).toFixed(1)}" width="${(hw * so - bw / 2).toFixed(1)}" height="${cw.toFixed(1)}" fill="var(--surface)"/>`;
  if (both) ov += `<rect x="${(xo - hw * so).toFixed(1)}" y="${(ycO - cw / 2).toFixed(1)}" width="${(hw * so - bw / 2).toFixed(1)}" height="${cw.toFixed(1)}" fill="var(--surface)"/>`;
  ov += `<line x1="22" x2="${(xo + hw * so + 4).toFixed(1)}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="var(--ink)" stroke-width="1.3" class="dl"/>` + txt(20, y0 + 4.5, 'Z0', { a: 'end', w: 700, c: '--ink', k: 1 });
  const zA = yo(g.zT), zAb = yo(g.zB), xa = xo - hw * so - 3;
  ov += `<rect x="${xa.toFixed(1)}" y="${zA.toFixed(1)}" width="${(2 * hw * so + 6).toFixed(1)}" height="${(zAb - zA).toFixed(1)}" fill="none" stroke="var(--accent)" stroke-width="1.2" stroke-dasharray="3 2"/>`;
  ov += txt(xa - 3, Math.max((zA + zAb) / 2 + 4.5, y0 + fs + 8), 'A', { a: 'end', w: 700, c: '--accent', k: 1 });
  // the brush, its holder and the rotation arrow: tip at 0
  const E = g.E * so, Lf = g.Lf * so, sh = Math.max(2, g.ds * so), fd = Math.max(2, R.dia * so), fw = Math.max(fd, bw - 1), nD = g.nutD * so, nH = g.nutH * so;
  const oFib = (w0, w1) => `<path d="M${(-w0 / 2).toFixed(1)} ${(-Lf).toFixed(1)}L${(w0 / 2).toFixed(1)} ${(-Lf).toFixed(1)}L${(w1 / 2).toFixed(1)} 0L${(-w1 / 2).toFixed(1)} 0z" fill="${hex}"/>`;
  const Ls = g.Ls * so, nose = Math.max(sh + 1, Math.min(g.noseD * so, bw - 1)), Eh = E + Ls;   // Eh: from the tip to the collet nut
  const ny = -Eh - nH * .85, rx = nD / 2 + 4, ry = Math.max(3.5, nD * .12);   // high on the nut: clear of the part even when the holder comes close
  const pt = a => `${(rx * Math.cos(a * Math.PI / 180)).toFixed(1)} ${(ny + ry * Math.sin(a * Math.PI / 180)).toFixed(1)}`;
  // seen from the spindle M03 is clockwise, so from the front the near side of the brush moves to the left
  const arc = kk => `<path d="M${pt(180)} A${rx} ${ry} 0 0 1 ${pt(0)}" fill="none" stroke="var(--ink-3)" stroke-width="1.2" stroke-dasharray="2 3"/>` +
    `<path d="M${pt(kk > 0 ? 0 : 180)} A${rx} ${ry} 0 0 ${kk > 0 ? 1 : 0} ${pt(kk > 0 ? 150 : 30)}" fill="none" stroke="var(--accent)" stroke-width="2.4" marker-end="url(#cnB)"/>`;
  const oBrush = `<g id="cnoBrush" style="transform:translate(${xo.toFixed(1)}px,${g.tip.far.toFixed(1)}px);transition:transform .9s ease-in-out">
      <rect x="${(-nD * .75).toFixed(1)}" y="${(-Eh - nH - 400).toFixed(1)}" width="${(nD * 1.5).toFixed(1)}" height="400" fill="#8a939a"/>
      <rect x="${(-nD / 2).toFixed(1)}" y="${(-Eh - nH).toFixed(1)}" width="${nD.toFixed(1)}" height="${nH.toFixed(1)}" rx="2" fill="#6b747c"/>${Ls ? `
      <rect x="${(-nose / 2).toFixed(1)}" y="${(-Eh).toFixed(1)}" width="${nose.toFixed(1)}" height="${(Ls + .5).toFixed(1)}" fill="#7d868d"/>` : ''}
      <rect x="${(-sh / 2).toFixed(1)}" y="${(-E).toFixed(1)}" width="${sh.toFixed(1)}" height="${(E - Lf + .5).toFixed(1)}" fill="#9aa2a9"/>
      <g id="cnoN" style="transition:opacity .35s">${oFib(fd, fd)}</g><g id="cnoW" style="transition:opacity .35s;opacity:0">${oFib(fd, fw)}</g>
      <g id="cnArr" style="transition:opacity .35s;opacity:0" aria-hidden="true"><g id="cnArrCW">${arc(1)}</g><g id="cnArrCCW" style="display:none">${arc(-1)}</g>
        <text id="cnArrT" x="${(rx + 3).toFixed(1)}" y="${(ny + fs * .36).toFixed(1)}" font-size="${fs}" font-weight="700" fill="var(--accent)" font-family="Barlow,sans-serif" paint-order="stroke" stroke="var(--surface)" stroke-width="4" stroke-linejoin="round">CW</text></g>
    </g>`;
  /* ---------- right: detail A ---------- */
  let part = `<rect x="${xD0}" y="${yD0}" width="${xD1 - xD0}" height="${(yD1 - yD0).toFixed(1)}" fill="var(--line)"/>`;
  part += `<rect x="${(cx - hb).toFixed(1)}" y="${yD0}" width="${(hb * 2).toFixed(1)}" height="${((yBot ?? yD1) - yD0).toFixed(1)}" fill="var(--surface)"/>`;
  part += `<rect x="${(cx + hb).toFixed(1)}" y="${(yc - ch).toFixed(1)}" width="${(xD1 - cx - hb).toFixed(1)}" height="${(ch * 2).toFixed(1)}" fill="var(--surface)"/>`;
  if (both) part += `<rect x="${xD0}" y="${(yc - ch).toFixed(1)}" width="${(cx - hb - xD0).toFixed(1)}" height="${(ch * 2).toFixed(1)}" fill="var(--surface)"/>`;
  if (g.zT > 0) part += brk(xD0, xD1, yD0);
  part += brk(xD0, xD1, yD1);
  const b1 = (x, kk) => `<path d="M${x.toFixed(1)} ${(yc - ch).toFixed(1)}l${kk * 7} 3 ${-kk * 7} 3zM${x.toFixed(1)} ${(yc + ch).toFixed(1)}l${kk * 7} -3 ${-kk * 7} -3z" fill="var(--bad)"/>`;
  const burrs = b1(cx + hb, -1) + (both ? b1(cx - hb, 1) : '');
  let dim = '';
  const hl = (y, c, dash = '4 3', w = 1) => `<line x1="${(cx - hb - 6).toFixed(1)}" x2="${(cx + hb + 6).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(${c})" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''} class="dl"/>`;
  dim += hl(yc, '--ink-3', '2 3');
  if (yBot != null) dim += hl(yBot, g.bad ? '--bad' : '--ink-3', '', 1.6);
  dim += hl(yFar, g.bad ? '--bad' : '--accent') + hl(yNear, '--accent');
  // labels right of the bore (spread apart, with a leader when one had to move)
  const behind = (y0b, y1b) => (y1b > yc - ch && y0b < yc + ch) ? '--surface' : (y1b < yD0 || y0b > yD1 ? '--surface' : '--line');
  for (const l of g.labs) {
    const top = l.c0 - l.h / 2;
    l.t.forEach((t, i) => { const yb = top + (i + .78) * g.lh; dim += txt(g.xs, yb, t, { c: l.c, w: i ? 600 : 700, k: l.t.length > 1 && !i ? .95 : k, halo: behind(yb - fs * .75, yb + 2) }); });
    if (Math.abs(l.c0 - l.y) > 2) dim += `<path d="M${(cx + hb + 6).toFixed(1)} ${l.y.toFixed(1)}L${(g.xs - 3).toFixed(1)} ${l.c0.toFixed(1)}" fill="none" stroke="var(${l.c})" stroke-width="1"/>`;
  }
  // the stroke: a bracket left of the bore, its length beside it
  const xk = cx - hb - 12, ym = (yNear + yFar) / 2;
  dim += `<line x1="${xk.toFixed(1)}" x2="${xk.toFixed(1)}" y1="${(yNear + 1).toFixed(1)}" y2="${(yFar - 1).toFixed(1)}" stroke="var(--accent)" stroke-width="1.6" class="dl" marker-start="url(#cnB)" marker-end="url(#cnB)"/>`;
  dim += txt(xk - 5, ym - 3, g.stroke[0], { a: 'end', c: '--accent', w: 600, halo: both ? behind(ym - 3 - fs * .75, ym - 1) : '--line' }) + txt(xk - 5, ym + fs * .95, g.stroke[1], { a: 'end', c: '--accent', w: 700, halo: both ? behind(ym + fs * .2, ym + fs) : '--line' });
  // the brush, zoomed: only its fibers show here (straight while stopped, flared to the bore wall while turning)
  const fl = Math.min(Math.max((C.far - C.near) * g.sz * .8, 26), 110), dn = Math.max(6, Math.min(R.dia * g.sx, hb * 2 - 6)), dw = C.orbit > 0 ? Math.max(dn, Math.min(hb * 2 - 2, (P.main - 2 * C.orbit) * g.sx)) : hb * 2 - 2, LfD = g.Lf * g.sz;
  const fib = (w, w0) => { let o = ''; const n = Math.max(6, Math.round(w / 2.2)); for (let i = 0; i <= n; i++) { const x = -w / 2 + i * w / n, x0 = -w0 / 2 + i * w0 / n; o += `<path d="M${x0.toFixed(1)} ${(-LfD).toFixed(1)}L${x0.toFixed(1)} ${(-fl).toFixed(1)}L${x.toFixed(1)} 0" fill="none" stroke="${hex}" stroke-width="1.5"/>`; } return o; };
  const sh2 = Math.max(4, Math.min(g.ds * g.sx, dn));
  const brush = `<g id="cnBrush" style="transform:translateY(${g.tipD.far.toFixed(1)}px);transition:transform .9s ease-in-out">
      <rect x="${(-sh2 / 2).toFixed(1)}" y="${(-LfD - 400).toFixed(1)}" width="${sh2.toFixed(1)}" height="402" fill="#9aa2a9"/>
      <g id="cnN" style="transition:opacity .35s">${fib(dn, dn)}</g>
      <g id="cnW" style="transition:opacity .35s;opacity:0"><g class="cnc-spin">${fib(dw, dn)}</g></g>
    </g>`;
  const zoom = Math.max(1, Math.round(g.sz / so));
  const bwB = g.narrow ? 116 : 128;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="The cross-hole cycle with your sizes: the part and brush to scale, and the stroke zone zoomed">
    <defs><marker id="cnB" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--accent)"/></marker>
    <clipPath id="cnClipD"><rect x="${xD0}" y="${yD0}" width="${xD1 - xD0}" height="${yD1 - yD0}"/></clipPath></defs>
    ${ov}
    ${oBrush}
    ${part}
    <g id="cnBurr" style="transition:opacity .6s">${burrs}</g>
    <g clip-path="url(#cnClipD)"><g transform="translate(${cx.toFixed(1)} 0)">${brush}</g></g>
    ${dim}
    ${txt(xo, H - 8, 'To scale', { a: 'middle', c: '--ink-3', w: 600, k: .9 })}${txt((xD0 + xD1) / 2, H - 8, `Detail A · ${zoom}× larger`, { a: 'middle', c: '--ink-3', w: 600, k: .9 })}
    <g id="cnRot" transform="translate(${W - 8} 24)"><rect x="${-bwB}" y="-16" width="${bwB}" height="30" rx="15" fill="var(--surface-2)" stroke="var(--line)"/><circle id="cnDot" cx="${-bwB + 15}" cy="-1" r="5" fill="var(--ink-3)"/><text id="cnRotT" x="${-bwB + 26}" y="4" font-size="${fs}" font-weight="700" fill="var(--ink)" font-family="Barlow,sans-serif">STOPPED</text></g>
  </svg>`;
}
/* the width the drawing will be shown at: measured once it is on the page, a guess before that */
const cncSimWidth = () => { const b = typeof document !== 'undefined' && document.getElementById('cncSim'); return (b && b.clientWidth) || APP.cncSimW || (typeof innerWidth === 'number' && innerWidth < 560 ? innerWidth - 64 : 470); };
function cncSimBlock(C) {
  const F = cncSimFrames(C);
  const geo = cncSimGeo(C, APP.cncSimW || cncSimWidth());
  APP.cncSimC = { F, geo, rpm: C.rpm, C, k: 1 };
  return `<div class="cnc-sim" id="cncSim">
    <div class="cnc-sim-svg">${cncSimSvg(C, geo)}</div>
    <div class="cnc-sim-note"><b>Left, to scale:</b> your part and the Ø${C.R.dia} mm ${C.sb ? `surface brush on its ${lenOut(C.shank.L)} ${lenU()} shank, ${lenOut(geo.Lf)} ${lenU()} of fibers` : `brush, ${lenOut(geo.Lf)} ${lenU()} of fibers and ${lenOut(C.L)} ${lenU()} overall`}, ${lenOut(CNC_GRIP)} ${lenU()} of it in the collet${C.holder ? `, on a long slim holder (nose under Ø${lenOut(C.holder.nose)} ${lenU()}) that enters the bore up to ${lenOut(Math.ceil(C.holder.entry))} ${lenU()}` : ''}. <b>Right:</b> the stroke zone, zoomed${C.orbit > 0 ? `. The brush orbits ${lenOut(C.orbit)} ${lenU()} around the bore axis, so it shows on one side, then the other` : ''}.</div>
    <div class="cnc-sim-bar"><button type="button" class="btn small" id="cncSimPlay">${I.play} Play the cycle</button><div class="cnc-sim-cap" id="cncSimCap" aria-live="polite">${esc(F[1].cap)}</div></div>
    <div class="cnc-sim-prog" aria-hidden="true"><i id="cncSimBar" style="width:0"></i></div>
  </div>`;
}
/* redraw for the width it really has (first show, or the window changed size) */
function cncSimFit() {
  const S = APP.cncSimC, box = $('#cncSim'); if (!S || !box) return;
  const w = box.clientWidth; if (!w) return;
  APP.cncSimW = w;
  if (Math.abs(w - S.geo.W) < 4) return;
  S.geo = cncSimGeo(S.C, w);
  $('.cnc-sim-svg', box).innerHTML = cncSimSvg(S.C, S.geo);
  const svg = $('#cncSim svg'); svg.querySelectorAll('#cnBrush,#cnoBrush').forEach(el => { el.style.transition = 'none'; });
  cncSimApply(S.k ?? 1);
  requestAnimationFrame(() => svg.querySelectorAll('#cnBrush,#cnoBrush').forEach(el => { el.style.transition = ''; }));
}
function cncSimApply(k) {
  const S = APP.cncSimC, svg = $('#cncSim svg'); if (!S || !svg) return;
  const f = S.F[k], g = S.geo; S.k = k;
  $('#cnBrush', svg).style.transform = `translate(${((f.x || 0) * (S.C.orbit || 0) * g.sx).toFixed(1)}px,${g.tipD[f.z].toFixed(1)}px)`;
  $('#cnoBrush', svg).style.transform = `translate(${g.xo.toFixed(1)}px,${g.tip[f.z].toFixed(1)}px)`;
  for (const [n, w] of [['#cnN', '#cnW'], ['#cnoN', '#cnoW']]) { $(n, svg).style.opacity = f.wide ? 0 : 1; $(w, svg).style.opacity = f.wide ? 1 : 0; }
  const ar = $('#cnArr', svg);
  ar.style.opacity = f.rot ? 1 : 0;
  if (f.rot) { $('#cnArrCW', svg).style.display = f.rot === 'CW' ? '' : 'none'; $('#cnArrCCW', svg).style.display = f.rot === 'CCW' ? '' : 'none'; $('#cnArrT', svg).textContent = f.rot; }
  const sp = $('#cnW .cnc-spin', svg); if (sp) { sp.classList.toggle('on', !!f.rot); sp.classList.toggle('ccw', f.rot === 'CCW'); }
  $('#cnBurr', svg).style.opacity = f.burr;
  $('#cnRotT', svg).textContent = f.rot ? `${f.rot} ${fmtN(S.rpm)}` : 'STOPPED';
  $('#cnDot', svg).setAttribute('fill', f.rot ? 'var(--ok)' : 'var(--bad)');
  const cap = $('#cncSimCap'); if (cap) cap.textContent = f.cap;
  const bar = $('#cncSimBar'); if (bar) bar.style.width = `${Math.round(k / (S.F.length - 1) * 100)}%`;
}
function cncSimStop() { clearTimeout(APP.cncSimT); APP.cncSimT = null; }
function cncSimToggle() {
  const btn = $('#cncSimPlay');
  if (APP.cncSimT) { cncSimStop(); if (btn) btn.innerHTML = `${I.play} Play the cycle`; return; }
  const S = APP.cncSimC; if (!S) return;
  let k = 0; cncSimApply(0); if (btn) btn.innerHTML = `${I.pause} Pause`;
  const tick = () => {
    k++; if (k >= S.F.length) { APP.cncSimT = null; if (btn) btn.innerHTML = `${I.play} Replay`; return; }
    cncSimApply(k); APP.cncSimT = setTimeout(tick, S.F[k].rot && S.F[k - 1].rot === '' ? 1500 : 1150);
  };
  APP.cncSimT = setTimeout(tick, 900);
}
function cncSimInit() {
  if (!$('#cncSim')) return;
  cncSimFit();
  cncSimApply(1);   // at rest: inserted to the far point, so every size is on the drawing
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!APP.cncSimAuto && !reduce) { APP.cncSimAuto = true; cncSimToggle(); }
}

/* ---------- the panel on the result page ---------- */
function cncPanel(R, st) {
  if (!cncFits(R, st)) return '';
  return `<section class="panel cnc-panel no-print" aria-labelledby="tCnc" id="cncPanel" style="margin-top:16px">
    <div class="panel-t"><h2 id="tCnc">CNC program</h2><span class="tiny">Ready to load · verify on your machine</span></div>
    <div id="cncBody">${cncBody(R, st)}</div>
  </section>`;
}
function cncBody(R, st, tab) {
  const C = cncContext(R, st), M = C.M, P = C.P;
  const field = (id, label, val, hint, unit = lenU(), req) => `<div class="field${req ? ' need' : ''}"><label for="${id}">${label}</label><div class="inp"><input id="${id}" data-cnc="${id}" inputmode="decimal" type="number" step="any" min="0" value="${val ?? ''}" placeholder="—"/><span>${unit}</span></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  const card = (key, v, on, t, sub, svg) => `<button type="button" class="cnc-card" data-cncseg="${key}" data-v="${v}" aria-pressed="${on}">${svg}<b>${t}</b><span>${sub}</span></button>`;
  const seg = (key, opts, cur) => `<div class="seg">${opts.map(([v, t]) => `<button type="button" data-cncseg="${key}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</div>`;
  const ready = !C.need.length;
  const missing = { depth: 'the depth of the cross hole', cross: 'the cross-hole diameter', main: 'the main-bore diameter', bottom: 'the depth of the bore bottom', blen: 'the length of the through bore' };
  const clr = (P.main || 0) / 2 - R.dia / 2;
  return `<div class="cnc-grid">
    <div>
      <div class="cnc-step"><span class="cnc-n">1</span><b>Your controller</b></div>
      <div class="cnc-ctrls">${Object.entries(CNC_CTRL).map(([k, c]) => `<button type="button" class="cnc-ctrl" data-cncctrl="${k}" aria-pressed="${M.ctrl === k}"><b>${c.name}</b><span>${c.sub}</span></button>`).join('')}</div>
      <div class="field cnc-units"><label>Program units</label><div class="seg"><button type="button" data-unit="mm" aria-pressed="${!isIn()}">mm</button><button type="button" data-unit="in" aria-pressed="${isIn()}">inch</button></div><span class="hint">${isIn() ? `All sizes and the program in inches. Run it with the machine in inch mode (${M.ctrl === 'SINUMERIK' ? 'G70' : 'G20'}).` : 'All sizes and the program in mm (machine in G21 / G71).'}</span></div>

      <div class="cnc-step"><span class="cnc-n">2</span><b>Your part</b><span class="tiny">Z0 = the face where the main bore starts</span></div>
      <div class="cnc-fields">
        ${field('cncDepth', 'Cross-hole depth', lenVal(P.depth), 'From Z0 to the center of the cross hole', lenU(), !(P.depth > 0))}
        ${field('cncCross', 'Cross-hole diameter', lenVal(P.cross), '', lenU(), !(P.cross > 0))}
        ${tab ? '' : field('cncMain', 'Main-bore diameter', lenVal(P.main), '', lenU(), !(P.main > 0))}
      </div>
      <div class="cnc-opts">
        <div><label class="cnc-lbl">Cross hole opens</label><div class="cnc-cards">${card('shape', 'T', P.shape === 'T', 'One side', 'T-hole', cncSketch('T'))}${card('shape', 'X', P.shape === 'X', 'Both sides', 'goes right through', cncSketch('X'))}</div></div>
        <div><label class="cnc-lbl">Main bore</label><div class="cnc-cards">${card('blind', 0, !P.blind, 'Through', 'open bottom', cncSketch('through'))}${card('blind', 1, P.blind, 'Blind', 'closed bottom', cncSketch('blind'))}</div></div>
        <div><label class="cnc-lbl">Brush works</label><div class="cnc-cards">${card('zone', 'x', !C.whole, 'Cross hole', 'deburr the intersection', cncSketch('zx'))}${card('zone', 'bore', C.whole, 'Whole bore', 'also polish the main bore', cncSketch('zb'))}</div></div>
      </div>
      <div class="cnc-fields">
        ${P.blind ? field('cncBottom', 'Depth of the bore bottom', lenVal(P.bottom), C.whole ? 'From Z0. The stroke ends 1 mm above it' : 'From Z0', lenU(), !(P.bottom > 0)) : ''}
        ${C.whole && !P.blind ? field('cncBlen', 'Through-bore length', lenVal(P.blen), 'From Z0 to where the bore exits. The stroke ends 1 mm before it', lenU(), !(P.blen > 0)) : ''}
        ${C.sb ? field('cncOrbit', 'Orbit radius', lenVal(C.orbit), clr > CNC_FLARE ? `Circular path around the bore axis. Default ${lenOut(cncOrbitDef(R, P.main))} ${lenU()} leaves the brush ${lenOut(CNC_FLARE)} ${lenU()} from the wall, the room tested brushes fill by flaring · 0 = on the axis · max ${lenOut(clr)}` : `0 = on the bore axis: the fibers flare to the wall by themselves, as in every tested setup (up to ${lenOut(CNC_FLARE)} ${lenU()} of radial room). Max ${lenOut(Math.max(0, clr))}`).replace('placeholder="—"', `placeholder="${lenVal(cncOrbitDef(R, P.main))}"`) : ''}
        <div class="field"><label for="cncStrokes">Strokes per direction</label><div class="cnc-stepper"><button type="button" data-cncstroke="-1" aria-label="One stroke less"${P.strokes <= 1 ? ' disabled' : ''}>−</button><input id="cncStrokes" data-cnc="cncStrokes" type="number" inputmode="numeric" min="1" max="9" step="1" value="${P.strokes}"/><button type="button" data-cncstroke="1" aria-label="One stroke more"${P.strokes >= 9 ? ' disabled' : ''}>+</button></div><span class="hint">${P.strokes > 3 ? '<b>More than NOGA\'s 2–3.</b> ' : 'NOGA: 2–3 each way. '}${P.strokes * 2} strokes in all (CW + CCW)</span></div>
      </div>

      <div class="cnc-step"><span class="cnc-n">3</span><b>Speed and feed</b><span class="tiny">From the UFIBER speeds calculator · change if you need to</span></div>
      <div class="cnc-fields">
        ${field('cncRpm', 'Spindle speed', C.rpm, `Calculator: <b>${fmtN(C.rec.rpm)}</b> RPM · brush max ${fmtN(C.max)}${C.rec.src === 'bore' ? ` · for the Ø${lenOut(P.main)} bore` : ''}`, 'RPM').replace('placeholder="—"', `placeholder="${C.rec.rpm}"`)}
        ${field('cncFeed', 'Stroke feed', isIn() ? +(C.feed / 25.4).toFixed(1) : C.feed, `Calculator: <b>${feedOut(C.rec.feed)}</b>${C.rec.feedRange ? ` · NOGA ${feedOut(C.rec.feedRange[0])}–${feedOut(C.rec.feedRange[1])}` : ''} ${feedU()}`, feedU()).replace('placeholder="—"', `placeholder="${feedOut(C.rec.feed)}"`)}
      </div>
      ${C.own ? `<p class="small" style="margin:8px 0 0">${I.info.replace('<svg', '<svg width="16" height="16" style="vertical-align:-3px;color:var(--warn)"')} Your own values are in the program. <button type="button" class="btn ghost small" id="cncRecBack">Use the calculator values</button></p>` : ''}
      ${C.feed && C.rec.feedRange && (C.feed < C.rec.feedRange[0] || C.feed > C.rec.feedRange[1]) ? `<div class="callout note">${I.info}<div><b>Feed outside NOGA's range</b>NOGA's cross-hole table for this material is ${feedOut(C.rec.feedRange[0])}–${feedOut(C.rec.feedRange[1])} ${feedU()}. A feed well above it broke brushes in field trials.</div></div>` : ''}

      <details class="cnc-mach" id="cncMach"${APP.cncMachOpen ? ' open' : ''}><summary><span class="cnc-n">4</span><b>Machine settings</b><span class="tiny">${esc(M.cool || 'no coolant code')} · O${esc(M.prog)} · dwell ${M.dwell} s · safe Z ${lenOut(M.safeZ)}</span></summary>
        <div class="cnc-fields">
          <div class="field"><label for="cncCool">Coolant ON code</label><div class="inp"><input id="cncCool" data-cnc="cncCool" type="text" value="${esc(M.cool)}" placeholder="none"/></div><span class="hint">${C.wet ? 'This material runs wet.' : `NOGA: ${esc(C.p.coolant)}. Put your air-blast code, or leave it empty.`}</span></div>
          <div class="field"><label for="cncProg">Program number</label><div class="inp"><input id="cncProg" data-cnc="cncProg" type="text" inputmode="numeric" value="${esc(M.prog)}"/></div><span class="hint">FANUC and MAZAK O-number</span></div>
          ${field('cncDwell', 'Spindle start / stop wait', M.dwell, 'Until the brush has fully stopped', 's')}
          ${field('cncSafe', 'Safe Z', lenVal(M.safeZ), 'Above the part')}
          ${field('cncEntry', 'Feed in the bore, brush stopped', isIn() ? +(M.entry / 25.4).toFixed(1) : M.entry, '', feedU())}
        </div>
        <p class="tiny" style="margin:8px 0 0">Kept on this device for your next program.</p>
      </details>
    </div>
    <div class="cnc-out">
      <div class="cnc-step"><span class="cnc-n">5</span><b>Program</b>${ready ? `<span class="tiny num">${esc(cncFileName(C))} · ${esc(CNC_CTRL[M.ctrl].name)}</span>` : ''}</div>
      ${ready ? `<div class="cnc-sum"><span>${fmtN(C.rpm)} RPM</span><span>F${feedOut(C.feed)} ${feedU()}</span><span>Stroke ${lenOut(C.far - C.near)} ${lenU()}${C.whole ? ' · whole bore' : ''}</span>${C.orbit > 0 ? `<span>Orbit R${lenOut(C.orbit)} · ${C.turns} turns per stroke</span>` : ''}<span>Tip Z${C.far > 0 ? '−' : ''}${lenOut(Math.abs(C.far))} ↔ Z${C.near > 0 ? '−' : '+'}${lenOut(Math.abs(C.near))}</span><span>${P.strokes}× CW, ${P.strokes}× CCW</span></div>` : ''}
      ${ready ? cncSimBlock(C) : ''}
      ${ready && C.short && !C.errs.length ? `<div class="callout note">${I.info}<div><b>Cross hole near the bottom</b>The bore bottom is only ${lenOut(P.bottom - P.depth - P.cross / 2)} ${lenU()} below the cross hole, so the stroke ends 1 mm above the bottom (Z−${lenOut(C.far)}), ${lenOut(C.far - P.depth - P.cross / 2)} ${lenU()} past the cross hole instead of NOGA's usual 5 mm. This is NOGA's practice for a cross hole at the end of a blind bore. Check the bottom depth on the part.</div></div>` : ''}
      ${ready && C.top && !C.whole && !C.errs.length ? `<div class="callout note">${I.info}<div><b>Cross hole near the entrance</b>The cross hole starts only ${lenOut(P.depth - P.cross / 2)} ${lenU()} below the bore entrance, so the stroke turns back ${lenOut(CNC_FACE)} ${lenU()} inside the bore (Z−${lenOut(C.near)}) instead of 5 mm before the cross hole. The turning tip never reaches the entrance. Check the cross-hole depth on the part.</div></div>` : ''}
      ${ready && C.holder ? `<div class="callout warn">${I.warn}<div><b>Long holder needed</b>The brush tip has to reach Z−${lenOut(C.far)}, but the ${lenOut(C.L)} ${lenU()} brush leaves only ${lenOut(C.L - CNC_GRIP)} ${lenU()} below the 30 mm grip. The holder follows the brush up to ${lenOut(C.holder.entry)} ${lenU()} into the bore. Use a long slim holder or extension for the Ø${lenOut(C.ds)} ${lenU()} shank with a nose under Ø${lenOut(C.holder.nose)} ${lenU()} over that length, and check its clearance in a dry run. NOGA also makes a 190 mm long brush: ask NOGA if it fits your part.</div></div>` : ''}
      ${C.errs.map(e => `<div class="callout warn">${I.warn}<div><b>Fix before running</b>${esc(e)} The program stops with an alarm.</div></div>`).join('')}
      ${ready ? `<pre class="cnc-code" id="cncCode" tabindex="0" aria-label="CNC program">${esc(cncProgram(C))}</pre>
      <div class="row" style="margin-top:10px"><button class="btn primary small" id="cncCopy"${C.errs.length ? ' disabled' : ''}>${I.copy} Copy program</button><button class="btn small" id="cncSave"${C.errs.length ? ' disabled' : ''}>Download ${esc(cncFileName(C))}</button><button class="btn small" id="cncLink" title="A link that opens this program, with the same part, speed, feed and controller">${I.link} Send link</button></div>
      ${C.errs.length ? `<p class="hint" style="margin:6px 0 0">Copy and Download open once the red note is fixed. Send link works now, for example to ask NOGA about this part.</p>` : ''}`
        : `<div class="cnc-empty">${I.info}<div>Enter ${C.need.map(k => missing[k]).join(', ').replace(/, ([^,]*)$/, ' and $1')} to build the program.</div></div>`}
      <ul class="cnc-safe">
        <li>Measure the tool length at the brush tip.</li>
        <li>First run: dry, brush stopped, single block, low rapid and feed override.</li>
        <li>The program refuses to run outside NOGA's limits and stops with an alarm.</li>
      </ul>
    </div>
  </div>`;
}
/* Redraw the panel without disturbing the field the customer is typing in: the new markup is merged into
   the page node by node (same ids stay the same elements), the focused field keeps its text and caret,
   and the drawing is redrawn whole. Fields that are not focused show the value as it was understood. */
function cncMorph(box, html) {
  const act = document.activeElement, t = document.createElement('div'); t.innerHTML = html;
  const sync = (x, y) => {
    if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; return; }
    if (x.namespaceURI === 'http://www.w3.org/2000/svg') { if (x.outerHTML !== y.outerHTML) x.replaceWith(y); return; }   // icons stay (a tap on one still lands)
    for (const n of [...x.attributes]) if (!y.hasAttribute(n.name)) x.removeAttribute(n.name);
    for (const n of [...y.attributes]) if (x.getAttribute(n.name) !== n.value && !(x === act && n.name === 'value')) x.setAttribute(n.name, n.value);
    if (x.tagName === 'INPUT' || x.tagName === 'TEXTAREA') { const v = y.getAttribute('value') ?? ''; if (x !== act && x.value !== v) x.value = v; return; }
    kids(x, y);
  };
  const kids = (x, y) => {
    const sel = x.tagName === 'SELECT' ? y.value : null;
    const want = [...y.childNodes], ids = new Set(want.filter(n => n.id).map(n => n.id));
    want.forEach((n, i) => {
      const cur = x.childNodes[i] || null;
      const old = n.id ? [...x.childNodes].slice(i).find(o => o.id === n.id)
        : cur && cur.nodeType === n.nodeType && cur.nodeName === n.nodeName && !(cur.id && ids.has(cur.id)) ? cur : null;
      if (old) { if (old !== cur) x.insertBefore(old, cur); sync(old, n); } else x.insertBefore(n, cur);
    });
    while (x.childNodes.length > want.length) x.lastChild.remove();
    if (sel != null && x !== act && x.value !== sel) x.value = sel;
  };
  const had = act && box.contains(act) ? { id: act.id, v: act.value } : null;
  kids(box, t);   // the box itself keeps its own id and attributes
  // never expected, but if the focused field was rebuilt, give the focus back with what was typed
  if (had && had.id && !act.isConnected) { const n = document.getElementById(had.id); if (n) { n.value = had.v; n.focus(); } }
}
function cncRefresh() {
  const tab = APP.view === 'cnc', b = tab ? $('#cncTab') : $('#cncBody'); if (!b || (!tab && !APP.rec)) return;
  cncSimStop();
  cncMorph(b, tab ? cncTabInner() : cncBody(APP.rec, APP.ws));
  cncSimInit();
}
/* ---------- the CNC program tab (#/cnc) ----------
   The same program on its own page: material, main bore and spindle limit pick the
   brush through the Guide's own recommend(), so the brush, RPM and feed are the ones
   "Find a tool" would give for the same job. */
APP.cnc = null;
function cncTabState(seed) {
  if (APP.cnc && !seed) return APP.cnc;
  let st = seed;
  if (st) { /* from the Speeds & feeds tab */ }
  else if (APP.rec && APP.ws && cncFits(APP.rec, APP.ws)) st = JSON.parse(JSON.stringify(APP.ws));   // the job open in Find a tool
  else {
    st = newState(); st.task = 'crosshole'; st.feature = 'cross';
    const sf = APP.sf || {};
    cncTabMat(st, sf.row || 2, true);
    if (sf.fam === 'crosshole' && Number(sf.bore) > 0) st.dims.main = Number(sf.bore);
  }
  st.machine = Object.assign({}, st.machine, { type: 'mc' });
  st.cnc = st.cnc || {};
  if (st.cnc.main > 0 && st.cnc.main !== Number(st.dims.main)) { st.dims.main = st.cnc.main; st.override = {}; }
  return (APP.cnc = { st });
}
function cncTabMat(st, rowId, keep) {
  const [m, sub] = typeof SF_ROW_TO_MAT === 'function' ? SF_ROW_TO_MAT(rowId) : ['carbon', 'annealed'];
  st.material = m; st.sub = sub; st.sfRow = rowId; st.grades = null;
  if (!keep) { st.override = {}; if (st.cnc) { st.cnc.rpm = null; st.cnc.feed = null; } }
}
function cncTarget() {
  if (APP.view === 'cnc' && APP.cnc) { const st = APP.cnc.st; return { st, R: recommend(st) }; }
  return { st: APP.ws, R: APP.rec };
}
function cncView() {
  return `<h1 class="h2" style="font-size:34px">CNC program</h1>
  <p class="muted" style="margin:4px 0 14px;max-width:72ch">A ready-to-load program for deburring a cross hole on a machining center, for FANUC, SINUMERIK, OKUMA and MAZAK: the UFIBER cross-hole brush up to a Ø20 mm main bore, a surface brush on a shank above it. It can also polish the whole main bore. Speed and feed come from the UFIBER speeds calculator. Programs for the other brushes are coming.</p>
  <div id="cncTab">${cncTabInner()}</div>`;
}
function cncTabInner() {
  const { st } = cncTabState(), R = recommend(st), row = sfRowOf(st), main = Number(st.dims.main) || 0;
  const iso = row.iso, rowsIso = SF_ROWS.filter(x => x.iso === iso);
  const ISO = typeof SF_ISO !== 'undefined' ? SF_ISO : { P: 'Steel', M: 'Stainless', K: 'Cast iron', N: 'Non-ferrous & plastics', S: 'Heat-resistant & titanium', H: 'Hardened' };
  const ok = main > 0 && cncFits(R, st);
  const grits = ok ? [...new Set([R.grit.grit, ...R.alts.filter(a => a.ov && a.ov.family === R.family && a.ov.dia === R.dia && a.ov.grit).map(a => a.ov.grit)])].sort((a, b) => a - b) : [];
  // above Ø20: every surface brush that fits the bore (NOGA's method; the largest is recommended, smaller ones orbit)
  const sbFits = ok && cncSB(R) && typeof sfShankFits === 'function' ? sfShankFits(main, R.grit.grit) : [];
  const sbBest = sbFits.length ? sbFits[sbFits.length - 1].d : null, SHk = ok && cncSB(R) ? cncContext(R, st).shank : null;
  const pic = typeof HERO_IMG !== 'undefined' && HERO_IMG.p_crosshole ? `<img class="cnc-pic" src="data:image/jpeg;base64,${HERO_IMG.p_crosshole}" alt="UFIBER cross-hole brush" width="600" height="400">` : '';
  const brush = !(main > 0) ? `<div class="cnc-how">${pic}<ol>
      <li><b>Material and main bore.</b> UFIBER picks the brush size and grit.</li>
      <li><b>Cross hole, depth and strokes.</b> Straight from your drawing.</li>
      <li><b>Copy or download the program</b> for FANUC, SINUMERIK, OKUMA or MAZAK, with NOGA's speed and feed.</li></ol>
      <p class="hint" style="margin:0">Start with the main-bore diameter.</p></div>`
    : !ok ? `<div class="callout warn" style="margin:0">${I.warn}<div><b>No brush for a Ø${lenOut(main)} ${lenU()} bore</b>${R.family === 'point' || R.family === 'end' ? 'Below Ø2.5 mm NOGA uses a point brush worked in from the open side.' : 'No standard brush fits this bore.'} The CNC program covers bores from about Ø2.5 mm: the cross-hole brush up to Ø20, a surface brush on a shank above. <button type="button" class="btn ghost small" id="cncFull">See the recommendation ${I.arrow}</button></div></div>`
    : cncSB(R) ? `<div class="sf-tool"><div><div class="fam">Surface Brush on shank ${diaOut(R.dia)} · <span class="gdot" style="background:${G(R.grit.grit)?.hex}"></span>#${R.grit.grit}</div><div class="sku num">${esc(R.sku)}</div><div class="desc">${esc(R.desc)} · no sleeve</div><div class="small muted" style="margin-top:4px">Shank ${esc(SHk.sku)} ${esc(SHk.code)} · ${fmtN(R.params.rpm)} RPM · F${feedOut(R.params.feed)} ${feedU()} · ${esc(R.params.coolant || '')}</div></div></div>
      <p class="small muted" style="margin:8px 0 0">Cross-hole brushes stop at Ø20 mm. Above that NOGA uses a surface brush without its sleeve, on a shank: it spreads to the bore wall as it turns.</p>
      ${sbFits.length > 1 ? `<div class="field"><label>Brush</label><div class="seg">${sbFits.map(f => `<button type="button" data-cncdia="${f.d}" aria-pressed="${f.d === R.dia}">Ø${f.d}${f.d === sbBest ? ' <span class="tiny">recommended</span>' : ''}</button>`).join('')}</div><span class="hint">The largest brush that fits is recommended. A smaller one works on a circular path around the bore axis.</span></div>` : ''}
      ${grits.length > 1 ? `<div class="field"><label>Grit</label><div class="seg">${grits.map(g => `<button type="button" data-cncgrit="${g}" aria-pressed="${g === R.grit.grit}">#${g}</button>`).join('')}</div></div>` : ''}
      <p class="small" style="margin:10px 0 0"><button type="button" class="btn ghost small" id="cncFull">Full recommendation and setup ${I.arrow}</button></p>`
    : `<div class="sf-tool"><div><div class="fam">Cross-Hole Brush ${diaOut(R.dia)} · <span class="gdot" style="background:${G(R.grit.grit)?.hex}"></span>#${R.grit.grit}</div><div class="sku num">${esc(R.sku)}</div><div class="desc">${esc(R.desc)}</div><div class="small muted" style="margin-top:4px">Ø${CROSS[R.dia].ds} mm shank, grip at least 30 mm · ${fmtN(R.params.rpm)} RPM · F${feedOut(R.params.feed)} ${feedU()} · ${esc(R.params.coolant || '')}</div></div></div>
      ${grits.length > 1 ? `<div class="field"><label>Grit</label><div class="seg">${grits.map(g => `<button type="button" data-cncgrit="${g}" aria-pressed="${g === R.grit.grit}">#${g}</button>`).join('')}</div></div>` : ''}
      <p class="small" style="margin:10px 0 0"><button type="button" class="btn ghost small" id="cncFull">Full recommendation and setup ${I.arrow}</button></p>`;
  return `<div class="sf-grid">
    <section class="panel sf-in" aria-label="Material and bore">
      <div class="cnc-step" style="margin-top:0"><b>Material and bore</b></div>
      <div class="field" style="margin-top:0"><label>Material group</label><div class="seg">${Object.entries(ISO).map(([k, l]) => `<button type="button" data-cnciso="${k}" aria-pressed="${iso === k}" title="${l}"><b>${k}</b> <span class="small">${l}</span></button>`).join('')}</div></div>
      <div class="field"><label for="cncRow">Material and condition</label><div class="inp"><select id="cncRow">${rowsIso.map(x => `<option value="${x.id}"${x.id === row.id ? ' selected' : ''}>${esc(sfLabel(x))}</option>`).join('')}</select></div></div>
      <div class="cnc-fields">
        <div class="field${main > 0 ? '' : ' need'}"><label for="cncMain">Main-bore diameter</label><div class="inp"><input id="cncMain" data-cnc="cncMain" inputmode="decimal" type="number" step="any" min="0" value="${main > 0 ? lenVal(main) : ''}" placeholder="—"/><span>${lenU()}</span></div><span class="hint">The bore the brush enters</span></div>
        <div class="field"><label for="cncMaxRpm">Spindle max</label><div class="inp"><input id="cncMaxRpm" data-cnc="cncMaxRpm" inputmode="numeric" type="number" step="1" min="0" value="${st.machine.maxRpm || ''}" placeholder="optional"/><span>RPM</span></div><span class="hint">Leave empty if above 14,000</span></div>
      </div>
    </section>
    <section class="panel" aria-label="Brush">
      <div class="cnc-step" style="margin-top:0"><b>Brush</b><span class="tiny">Picked by the UFIBER Guide</span></div>
      ${brush}
    </section>
  </div>
  ${ok ? `<section class="panel cnc-panel" aria-labelledby="tCnc" style="margin-top:16px">
    <div class="panel-t"><h2 id="tCnc">Program</h2><span class="tiny">Ready to load · verify on your machine</span></div>
    <div id="cncBody">${cncBody(R, st, true)}</div>
  </section>` : ''}`;
}
/* ---------- "New" pop-up for the CNC tab ----------
   Shown once per device, until CNC_NEWS_UNTIL, to people who open the guide.
   Not on a shared setup link (that visitor came to see one job) and not on the CNC tab itself. */
const CNC_NEWS_UNTIL = Date.UTC(2027, 0, 16);   // one month from the 1.7.x release
function cncNews(now = Date.now()) {
  if (now >= CNC_NEWS_UNTIL || store.get('ufg_news_cnc', false)) return false;
  if (APP.view === 'cnc' || APP.parsed?.shared || APP.cncShared) return false;
  const d = document.createElement('dialog');
  d.className = 'news-pop'; d.setAttribute('aria-labelledby', 'newsT');
  const img = typeof HERO_IMG !== 'undefined' && HERO_IMG.p_crosshole;
  d.innerHTML = `${img ? `<div class="news-img"><img src="data:image/jpeg;base64,${img}" alt="UFIBER cross-hole brush" width="600" height="400"><div class="news-tag">New</div></div>` : '<div class="news-tag">New</div>'}
    <h2 id="newsT">Ready-to-load CNC programs</h2>
    <p>Deburring a cross hole? Get the program for your controller: <b>FANUC, SINUMERIK, OKUMA or MAZAK</b>. Enter the material and the bore. The UFIBER Guide picks the brush and puts NOGA's speed and feed in the program.</p>
    <pre class="news-code" aria-hidden="true">G01 Z-27. F1000   (insert, brush stopped)
S8500 M03         (start inside the bore)
... 2 strokes CW, 2 strokes CCW
M05               (stop, then withdraw)</pre>
    <div class="row" style="gap:8px;margin-top:14px"><button type="button" class="btn primary" data-news="go">Try it ${I.arrow}</button><button type="button" class="btn" data-news="close">Not now</button></div>
    <p class="tiny" style="margin:10px 0 0">Always in the menu under <b>CNC program</b>.</p>`;
  document.body.appendChild(d);
  const done = () => { store.set('ufg_news_cnc', true); try { d.close(); } catch (e) { } d.remove(); };
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-news]');
    if (b) { done(); if (b.dataset.news === 'go') go('cnc'); return; }
    if (e.target === d) done();   // click on the backdrop
  });
  d.addEventListener('cancel', done);   // Esc
  try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  return true;
}
function cncSetMach(k, v) { const m = store.get('ufg_cnc', {}); m[k] = v; store.set('ufg_cnc', m); if (APP.cncLinkMach) { delete APP.cncLinkMach[k]; if (k === 'cool') delete APP.cncLinkMach.coolAuto; } }

/* ---------- a link to this program ----------
   Everything that makes the program, in a short readable token that uses only letters, digits,
   "_" and "-" (so it passes through the WordPress page exactly like a setup link):
     c1_r14_M8_C3_D20_B30_X1_S3_P7000_F280_G800_R12000_Ks_Ui_N8102_QM51_W1p5_Z20_E800
   c1 · material row · main bore, cross hole, depth, bottom (blind only) · both sides · strokes ·
   rpm and feed when typed in · grit · spindle max · controller · inch · machine settings that differ
   from the defaults. Sizes and feed are always mm. Opening one shows the CNC tab with the same program;
   the controller and machine settings apply to that visit only and do not replace the visitor's own. */
const CNC_K = { FANUC: 'f', SINUMERIK: 's', OKUMA: 'o', MAZAK: 'm' };
function cncToken(st) {
  const P = cncPart(st), M = cncMach(), n = v => String(+Number(v).toFixed(4)).replace('.', 'p');
  const e = v => unescape(encodeURIComponent(String(v))).replace(/[^A-Za-z0-9]/g, c => '-' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  const out = ['c1', 'r' + n(sfRowOf(st).id)];
  if (P.main > 0) out.push('M' + n(P.main));
  if (P.cross > 0) out.push('C' + n(P.cross));
  if (P.depth > 0) out.push('D' + n(P.depth));
  if (P.blind && P.bottom > 0) out.push('B' + n(P.bottom));
  if (P.shape === 'X') out.push('X1');
  if (P.strokes !== 2) out.push('S' + P.strokes);
  if (P.rpm > 0) out.push('P' + Math.round(P.rpm));
  if (P.feed > 0) out.push('F' + n(P.feed));
  if (st.override?.grit) out.push('G' + st.override.grit);
  if (st.override?.family === 'shank' && st.override.dia) out.push('T' + n(st.override.dia));
  if (P.zone === 'bore') out.push('Y1');
  if (P.blen > 0) out.push('L' + n(P.blen));
  if (P.orbit != null && P.orbit >= 0) out.push('O' + n(P.orbit));
  if (st.machine?.maxRpm) out.push('R' + Math.round(st.machine.maxRpm));
  out.push('K' + (CNC_K[M.ctrl] || 'f'));
  if (isIn()) out.push('Ui');
  if (M.prog !== CNC_DEF.prog) out.push('N' + e(M.prog));
  const LM = APP.cncLinkMach;
  if (LM ? !LM.coolAuto : store.get('ufg_cnc', {}).cool !== undefined) out.push('Q' + e(M.cool));   // typed in; otherwise it follows the brush (wet or dry) on both ends
  if (+M.dwell !== CNC_DEF.dwell) out.push('W' + n(M.dwell));
  if (+M.safeZ !== CNC_DEF.safeZ) out.push('Z' + n(M.safeZ));
  if (+M.entry !== CNC_DEF.entry) out.push('E' + n(M.entry));
  return out.join('_');
}
/** Read a CNC link. Everything is checked before it reaches the engine; anything odd is left out. */
function cncFromLink(tok) {
  if (typeof tok !== 'string' || tok.length > 400 || !/^c1(_[A-Za-z0-9-]*)*$/.test(tok)) return null;
  const un = v => parseFloat(String(v).replace('p', '.')), ok = (v, lo, hi) => isFinite(v) && v >= lo && v <= hi;
  const ue = v => { try { return decodeURIComponent(escape(String(v).replace(/-([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))))); } catch (e) { return null; } };
  const st = newState(); st.task = 'crosshole'; st.feature = 'cross'; st.machine.type = 'mc';
  // a setting the link leaves out is the default (that is why the sender's link left it out), not the visitor's own
  const c = st.cnc = {}, mach = { ctrl: 'FANUC', prog: CNC_DEF.prog, dwell: CNC_DEF.dwell, safeZ: CNC_DEF.safeZ, entry: CNC_DEF.entry, coolAuto: true };
  let row = 2, grit = null, inch = false, tdia = null;
  for (const seg of tok.split('_').slice(1)) {
    const k = seg[0], v = seg.slice(1), x = un(v);
    if (k === 'r' && SF_ROWS.some(r => r.id === x)) row = x;
    else if (k === 'M' && ok(x, 0.1, 500)) c.main = st.dims.main = x;
    else if (k === 'C' && ok(x, 0.1, 500)) c.cross = x;
    else if (k === 'D' && ok(x, 0.1, 2000)) c.depth = x;
    else if (k === 'B' && ok(x, 0.1, 2000)) { c.blind = true; c.bottom = x; }
    else if (k === 'X' && v === '1') c.shape = 'X';
    else if (k === 'S' && ok(x, 1, 9)) c.strokes = Math.round(x);
    else if (k === 'P' && ok(x, 1, 200000)) c.rpm = Math.round(x);
    else if (k === 'F' && ok(x, 1, 100000)) c.feed = x;
    else if (k === 'G' && GRITS.some(g => g.grit === x)) grit = x;
    else if (k === 'T' && [6, 15, 25, 40, 60, 100].includes(x)) tdia = x;
    else if (k === 'Y' && v === '1') c.zone = 'bore';
    else if (k === 'L' && ok(x, 0.1, 5000)) c.blen = x;
    else if (k === 'O' && ok(x, 0, 500)) c.orbit = x;
    else if (k === 'R' && ok(x, 100, 200000)) st.machine.maxRpm = Math.round(x);
    else if (k === 'K') { const ct = Object.keys(CNC_K).find(q => CNC_K[q] === v); if (ct) mach.ctrl = ct; }
    else if (k === 'U') inch = v === 'i';
    else if (k === 'N') { const t = ue(v); if (t !== null && /^\d{1,5}$/.test(t)) mach.prog = t; }
    else if (k === 'Q') { const t = ue(v); if (t !== null && /^[A-Z0-9 ]{0,10}$/.test(t)) { mach.cool = t; delete mach.coolAuto; } }
    else if (k === 'W' && ok(x, 0.5, 60)) mach.dwell = x;
    else if (k === 'Z' && ok(x, 0.5, 500)) mach.safeZ = x;
    else if (k === 'E' && ok(x, 1, 50000)) mach.entry = x;
  }
  cncTabMat(st, row, true);
  if ((grit || tdia) && c.main > 0) {
    const R = recommend(st);
    if (R.family === 'crosshole' && grit) st.override = { family: 'crosshole', dia: R.dia, grit };
    else if (R.family === 'shank') st.override = { family: 'shank', dia: tdia || R.dia, grit: grit || R.grit.grit };
  }
  APP.cnc = { st }; APP.cncLinkMach = mach; APP.cncShared = true;
  APP.units = inch ? 'in' : 'mm';   // the program's units, for this visit (not saved as the visitor's choice)
  return APP.cnc;
}

if (typeof document !== 'undefined') {
let cncFitT = null;
addEventListener('resize', () => { clearTimeout(cncFitT); cncFitT = setTimeout(cncSimFit, 180); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-cncctrl],[data-cncseg],[data-cnciso],[data-cncgrit],[data-cncdia],[data-cncstroke],#cncSimPlay,#cncCopy,#cncSave,#cncLink,#cncRecBack,#cncFull'); if (!t) return;
  if (t.id === 'cncSimPlay') { cncSimToggle(); return; }
  const T = cncTarget(), st = T.st; if (!st) return;
  if (t.id === 'cncFull') { APP.ws = JSON.parse(JSON.stringify(st)); go('result'); return; }
  if (t.dataset.cnciso) { const r = SF_ROWS.find(x => x.iso === t.dataset.cnciso); if (r) cncTabMat(st, r.id); cncRefresh(); return; }
  if (t.dataset.cncgrit) { st.override = { family: T.R.family, dia: T.R.dia, grit: +t.dataset.cncgrit }; cncRefresh(); return; }
  if (t.dataset.cncdia) { st.override = { family: 'shank', dia: +t.dataset.cncdia, grit: T.R.grit.grit }; if (st.cnc) st.cnc.orbit = null; cncRefresh(); return; }
  if (t.id === 'cncRecBack') { const c = st.cnc || (st.cnc = {}); c.rpm = null; c.feed = null; cncRefresh(); return; }
  if (t.dataset.cncstroke) { const c = st.cnc || (st.cnc = {}); c.strokes = Math.min(9, Math.max(1, (cncPart(st).strokes) + +t.dataset.cncstroke)); cncRefresh(); return; }
  if (t.dataset.cncctrl) { cncSetMach('ctrl', t.dataset.cncctrl); cncRefresh(); return; }
  if (t.dataset.cncseg) {
    const c = st.cnc || (st.cnc = {}), v = t.dataset.v;
    if (t.dataset.cncseg === 'shape') c.shape = v;
    if (t.dataset.cncseg === 'blind') c.blind = v === '1';
    if (t.dataset.cncseg === 'strokes') c.strokes = +v;
    if (t.dataset.cncseg === 'zone') c.zone = v === 'bore' ? 'bore' : 'x';
    cncRefresh(); return;
  }
  if (!cncFits(T.R, st)) return;
  const C = cncContext(T.R, st); if (C.need.length) return;
  if (t.id === 'cncLink') {   // also while the page shows an error: the link is how the customer asks about the part
    const url = SHARE.link(cncToken(st)); if (!url) return;
    const label = `${I.link} Send link`, title = `UFIBER CNC program · ${CNC_CTRL[C.M.ctrl]?.name || C.M.ctrl} · ${T.R.sku}`;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title, text: title, url }).catch(e => { if (!e || e.name !== 'AbortError') copyText(url, t, label); });
    else copyText(url, t, label);
    return;
  }
  if (C.errs.length) return;
  const code = cncProgram(C);
  if (t.id === 'cncCopy') { copyText(code, t, `${I.copy} Copy program`); return; }
  if (t.id === 'cncSave') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([code.replace(/\n/g, '\r\n') + '\r\n'], { type: 'text/plain' }));
    a.download = cncFileName(C); document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'cncRow' || APP.view !== 'cnc' || !APP.cnc) return;
  cncTabMat(APP.cnc.st, +e.target.value); cncRefresh();
});
if (!/[?&]print\b/.test(location.search)) setTimeout(() => { try { cncNews(); } catch (e) { } }, 1500);
document.addEventListener('toggle', e => { if (e.target.id === 'cncMach') APP.cncMachOpen = e.target.open; }, true);
let cncT;
/* a value the customer typed, into the job (sizes in the page's units, kept in mm) */
function cncTake(st, id, v) {
  const c = st.cnc || (st.cnc = {}), tab = APP.view === 'cnc';
  if (id === 'cncDepth') { c.depth = lenIn(v); if (tab) st.dims.depth = c.depth; }
  if (id === 'cncCross') { c.cross = lenIn(v); if (tab) st.dims.cross = c.cross; }
  if (id === 'cncMain') { c.main = lenIn(v); c.orbit = null; if (tab) { st.dims.main = c.main; st.override = {}; } }
  if (id === 'cncBlen') c.blen = lenIn(v);
  if (id === 'cncOrbit') { const x = parseFloat(v); c.orbit = isFinite(x) && x >= 0 ? lenIn(v) : null; }
  if (id === 'cncStrokes') { const n = Math.round(parseFloat(v)); if (!(n >= 1)) return false; c.strokes = Math.min(9, n); }
  if (id === 'cncMaxRpm') st.machine.maxRpm = Math.round(parseFloat(v)) || null;
  if (id === 'cncBottom') c.bottom = lenIn(v);
  if (id === 'cncRpm') c.rpm = Math.round(parseFloat(v)) || null;
  if (id === 'cncFeed') c.feed = (parseFloat(v) || 0) * (isIn() ? 25.4 : 1) || null;
  if (id === 'cncCool') cncSetMach('cool', v.trim().toUpperCase());
  if (id === 'cncProg') cncSetMach('prog', v.replace(/\D/g, '').slice(0, 5));
  if (id === 'cncDwell') cncSetMach('dwell', Math.max(0.5, parseFloat(v) || CNC_DEF.dwell));
  if (id === 'cncSafe') cncSetMach('safeZ', lenIn(v) || CNC_DEF.safeZ);
  if (id === 'cncEntry') cncSetMach('entry', (parseFloat(v) || 0) * (isIn() ? 25.4 : 1) || CNC_DEF.entry);
  return true;
}
const cncJob = () => (APP.view === 'cnc' ? APP.cnc && APP.cnc.st : APP.ws);
document.addEventListener('input', e => {
  const t = e.target, id = t.dataset?.cnc; if (!id) return;
  const st = cncJob(); if (!st) return;
  if (t.validity && t.validity.badInput) return;   // half typed: wait for the rest
  cncTake(st, id, t.value);                       // at once, so moving on to the next field loses nothing
  clearTimeout(cncT); cncT = setTimeout(cncRefresh, 350);
});
// leaving a field (or Enter): redraw now, and the field shows the value as it was understood
document.addEventListener('change', e => { if (!e.target.dataset?.cnc) return; clearTimeout(cncT); cncRefresh(); });
}
