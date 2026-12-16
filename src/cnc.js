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
  SINUMERIK: { name: 'SINUMERIK 840D', sub: 'R-params · RET', ext: 'SPF' },
  OKUMA: { name: 'OKUMA OSP', sub: 'VC-vars · RTS', ext: 'SSB' },
  MAZAK: { name: 'MAZAK EIA/ISO', sub: '#vars · M99', ext: 'nc' },
};
const CNC_DEF = { ctrl: 'FANUC', prog: '8101', cool: 'M08', dwell: 2, safeZ: 10, entry: 1000 };
const CNC_CLEAR = 5;            // mm past each side of the cross hole (NOGA)
const CNC_GRIP = 30;            // mm of shank in the holder (NOGA)
/* overall length L2 (catalogue 07-26): Ø3–Ø7 are 120 mm long in #1200 and finer */
const cncLen = (dia, grit) => (CROSS[dia] ? (grit >= 1200 && [3, 5, 7].includes(dia) ? 120 : CROSS[dia].reach) : 120);
/* where a cross-hole program applies: the cross-hole brush on a machining centre or a dedicated machine */
const cncFits = (R, st) => R && R.family === 'crosshole' && !['lathe', 'swiss', 'robot', 'hand', 'air'].includes(st?.machine?.type);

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
  };
}

/* speed and feed from the Speeds & feeds calculator (the same sfCross the result uses).
   When the main bore entered here differs from the job's, the calculator is run again for it. */
function cncRec(R, st, main) {
  const p = R.params, mach = st.machine?.maxRpm || null;
  const out = { rpm: p.rpm, feed: p.feed, feedRange: p.feedRange || null, src: 'setup' };
  if (main > 0 && main !== Number(st.dims?.main) && typeof sfCross === 'function') {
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
  const L = cncLen(R.dia, R.grit.grit), max = CROSS[R.dia]?.max || 14000;
  const rec = cncRec(R, st, P.main);
  const rpm = P.rpm > 0 ? P.rpm : rec.rpm, feed = P.feed > 0 ? P.feed : rec.feed;
  const own = (P.rpm > 0 && P.rpm !== rec.rpm) || (P.feed > 0 && P.feed !== rec.feed);
  const errs = [], need = [];
  if (!(P.depth > 0)) need.push('depth');
  if (!(P.cross > 0)) need.push('cross');
  if (!(P.main > 0)) need.push('main');
  if (P.blind && !(P.bottom > 0)) need.push('bottom');
  const far = (P.depth || 0) + (P.cross || 0) / 2 + CNC_CLEAR, near = (P.depth || 0) - (P.cross || 0) / 2 - CNC_CLEAR;
  if (!need.length) {
    if (rpm > max) errs.push(`${fmtN(rpm)} RPM is above the ${fmtN(max)} RPM maximum of this brush.`);
    if (st.machine?.maxRpm && rpm > st.machine.maxRpm) errs.push(`${fmtN(rpm)} RPM is above your spindle's ${fmtN(st.machine.maxRpm)} RPM.`);
    if (near <= 0) errs.push(`The stroke would start ${lenOut(-near)} ${lenU()} outside the bore. The cross hole must be at least ${lenOut(P.cross / 2 + CNC_CLEAR)} ${lenU()} deep (its radius + 5 mm), because the brush may only turn inside the bore.`);
    if (P.blind && far > P.bottom - 1) errs.push(`The brush tip would reach ${lenOut(far)} ${lenU()}, closer than 1 mm to the bore bottom at ${lenOut(P.bottom)} ${lenU()}.`);
    if (far > L - CNC_GRIP) errs.push(`The tip has to reach ${lenOut(far)} ${lenU()}, but this ${lenOut(L)} ${lenU()} brush leaves only ${lenOut(L - CNC_GRIP)} ${lenU()} below the 30 mm grip. Ask NOGA about the long version.`);
    if (P.cross >= P.main) errs.push('The cross hole must be smaller than the main bore.');
    else if (P.shape === 'X' && P.cross > 0.7 * P.main) errs.push(`For a hole that crosses on both sides, the cross hole should be at most 70% of the main bore (Ø${lenOut(0.7 * P.main)}).`);
  }
  return { M, P, R, p, L, max, far, near, errs, need, wet, rec, rpm, feed, own };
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
    main: len(P.main), shape: P.shape === 'X' ? '1' : '0', grip: len(CNC_GRIP), one: len(1), top: len(1),
    eps: isIn() ? '0.0003' : '0.002',   // rounding slack: the page checks the exact sizes and blocks the program first
    cool: (M.cool || '').trim().toUpperCase(),
    head: [
      `Brush: ${R.sku} / ${R.desc} - D${R.dia} #${R.grit.grit} cross-hole`,
      `Main bore D${t(P.main)} - cross hole D${t(P.cross)} at Z-${t(P.depth)} - ${P.shape === 'X' ? 'crosses both sides' : 'T-hole'}${P.blind ? ' - blind bore' : ''}`,
      `${C.own ? 'Customer values' : 'UFIBER speeds calculator'}: ${int(rpm)} RPM - F${tf(fdv)} - stroke ${t(P.cross + 2 * CNC_CLEAR)} - ${int(P.strokes)} strokes per direction - CW then CCW`,
      ...(C.own ? [`UFIBER speeds calculator gave ${int(rec.rpm)} RPM - F${tf(rec.feed)}`] : []),
      `Coolant: ${String(p.coolant || '').replace(/[()]/g, '')}`,
      `Units ${isIn() ? 'INCH - machine in inch mode' : 'MM'} - tool length = BRUSH TIP - Z0 = face where the main bore starts`,
    ],
    safety: [
      'VERIFY all data. Dry run with the brush STOPPED first',
      'Stop at once on vibration. Not for threaded or off-center bores',
      'Burrs remain: add strokes, not stroke length - or raise RPM in 1000 steps to the max',
    ],
  };
}

function cncFanucLike(C, mazak) {
  const N = cncNums(C), o = 'O' + (C.M.prog || '8101').replace(/\D/g, '').slice(0, 5).padStart(4, '0');
  const cool = N.cool ? `${N.cool.padEnd(26)}(Coolant ON)` : '(No coolant code given - air or dry per NOGA row)';
  return `%
${o} (UFIBER CROSS-HOLE DEBURRING - SUBPROGRAM${mazak ? ' - MAZAK EIA' : ''})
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
#111 = ${N.L.padEnd(10)}(Brush overall length)
#112 = ${N.main.padEnd(10)}(Main bore diameter)
#113 = ${N.shape.padEnd(10)}(0 = T-hole / 1 = cross hole on both sides)
#114 = ${N.grip.padEnd(10)}(Minimum shank grip)

(--- CALCULATIONS ---)
#120 = -[#100 + #101/2 + #102]   (Far point - tip past the cross hole)
#121 = -[#100 - #101/2 - #102]   (Near point - tip before the cross hole)

(--- SAFETY CHECKS ---)
IF [#103 GT #109] THEN #3000 = 1 (RPM ABOVE BRUSH MAXIMUM)
IF [#121 GT ${N.eps}] THEN #3000 = 2 (STROKE STARTS OUTSIDE THE BORE)
IF [#110 EQ 0] GOTO 10
IF [-#120 GT [#110 - ${N.one} + ${N.eps}]] THEN #3000 = 3 (FAR POINT HITS THE BORE BOTTOM)
N10
IF [-#120 GT [#111 - #114 + ${N.eps}]] THEN #3000 = 4 (REACH LONGER THAN BRUSH - GRIP)
IF [#101 GE [#112 + ${N.eps}]] THEN #3000 = 5 (CROSS HOLE NOT SMALLER THAN MAIN BORE)
IF [#113 EQ 0] GOTO 20
IF [#101 GT [0.7 * #112 + ${N.eps}]] THEN #3000 = 6 (CROSS HOLE OVER 70 PCT OF MAIN BORE)
N20

(--- CYCLE ---)
M05                       (Make sure the spindle is stopped)
G00 Z#107                 (Safe height on the bore axis)
${cool}
G01 Z#120 F#106           (Step 1 - insert WITHOUT rotation to the far point)

M03 S#103                 (Step 2 - start CW only inside the bore)
G04 X#108                 (Wait for full speed)
#130 = 0
WHILE [#130 LT #105] DO1
G01 Z#121 F#104           (Step 3 - pull back through the intersection)
G01 Z#120 F#104           (Step 4 - push forward through the intersection)
#130 = #130 + 1
END1
M05                       (Step 5 - stop rotation)
G04 X#108                 (Wait for a FULL stop before reversing)

M04 S#103                 (Step 6 - the same CCW)
G04 X#108
#130 = 0
WHILE [#130 LT #105] DO1
G01 Z#121 F#104           (Pull back)
G01 Z#120 F#104           (Push forward)
#130 = #130 + 1
END1
M05                       (Step 7 - stop rotation)
G04 X#108                 (Wait for a FULL stop before withdrawing)

G01 Z${N.top} F#106             (Step 8 - withdraw while STOPPED)
G00 Z#107
${N.cool ? 'M09                       (Coolant OFF)\n' : ''}M99
%`;
}

function cncSinumerik(C) {
  const N = cncNums(C);
  const chk = (cond, msg) => `IF ${cond}\n  MSG("${msg}")\n  M0\n  M30\nENDIF`;
  return `; UF_CROSSHOLE.SPF  (UFIBER CROSS-HOLE DEBURRING - SUBPROGRAM)
${N.head.map(h => '; ' + h).join('\n')}
; Call from main after G90 G54, tool + D offset active and XY on the bore axis:  UF_CROSSHOLE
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
R111 = ${N.L.padEnd(10)}; Brush overall length
R112 = ${N.main.padEnd(10)}; Main bore diameter
R113 = ${N.shape.padEnd(10)}; 0 = T-hole / 1 = cross hole on both sides
R114 = ${N.grip.padEnd(10)}; Minimum shank grip

; --- CALCULATIONS ---
R120 = -(R100 + R101/2 + R102)   ; Far point - tip past the cross hole
R121 = -(R100 - R101/2 - R102)   ; Near point - tip before the cross hole

; --- SAFETY CHECKS ---
${chk('R103 > R109', 'RPM ABOVE BRUSH MAXIMUM')}
${chk(`R121 > ${N.eps}`, 'STROKE STARTS OUTSIDE THE BORE')}
${chk(`(R110 > 0) AND (-R120 > R110 - ${N.one} + ${N.eps})`, 'FAR POINT HITS THE BORE BOTTOM')}
${chk(`-R120 > R111 - R114 + ${N.eps}`, 'REACH LONGER THAN BRUSH - GRIP')}
${chk(`R101 >= R112 + ${N.eps}`, 'CROSS HOLE NOT SMALLER THAN MAIN BORE')}
${chk(`(R113 == 1) AND (R101 > 0.7 * R112 + ${N.eps})`, 'CROSS HOLE OVER 70 PCT OF MAIN BORE')}

; --- CYCLE ---
M5                        ; Make sure the spindle is stopped
G0 Z=R107                 ; Safe height on the bore axis
${N.cool ? `${N.cool.padEnd(26)}; Coolant ON` : '; No coolant code given - air or dry per NOGA row'}
G1 Z=R120 F=R106          ; Step 1 - insert WITHOUT rotation to the far point

M3 S=R103                 ; Step 2 - start CW only inside the bore
G4 F=R108                 ; Wait for full speed
R130 = 0
WHILE R130 < R105
  G1 Z=R121 F=R104        ; Step 3 - pull back through the intersection
  G1 Z=R120 F=R104        ; Step 4 - push forward through the intersection
  R130 = R130 + 1
ENDWHILE
M5                        ; Step 5 - stop rotation
G4 F=R108                 ; Wait for a FULL stop before reversing

M4 S=R103                 ; Step 6 - the same CCW
G4 F=R108
R130 = 0
WHILE R130 < R105
  G1 Z=R121 F=R104        ; Pull back
  G1 Z=R120 F=R104        ; Push forward
  R130 = R130 + 1
ENDWHILE
M5                        ; Step 7 - stop rotation
G4 F=R108                 ; Wait for a FULL stop before withdrawing

G1 Z${N.top} F=R106             ; Step 8 - withdraw while STOPPED
G0 Z=R107
${N.cool ? 'M9                        ; Coolant OFF\n' : ''}RET`;
}

function cncOkuma(C) {
  const N = cncNums(C);
  const err = (l, msg) => `${l} M00 (${msg})\nM02`;
  return `OUFCH (UFIBER CROSS-HOLE DEBURRING - SUBPROGRAM - FILE UFCH.SSB)
${N.head.map(h => `(${h})`).join('\n')}
(Call from main after G90 G15 H.., tool length active and XY on the bore axis:  CALL OUFCH)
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
VC111 = ${N.L.padEnd(10)}(Brush overall length)
VC112 = ${N.main.padEnd(10)}(Main bore diameter)
VC113 = ${N.shape.padEnd(10)}(0 = T-hole / 1 = cross hole on both sides)
VC114 = ${N.grip.padEnd(10)}(Minimum shank grip)

( --- CALCULATIONS --- )
VC120 = -[VC100 + VC101/2 + VC102]   (Far point - tip past the cross hole)
VC121 = -[VC100 - VC101/2 - VC102]   (Near point - tip before the cross hole)

( --- SAFETY CHECKS --- )
IF [VC103 GT VC109] NER1
IF [VC121 GT ${N.eps}] NER2
IF [VC110 EQ 0] NCK1
IF [-VC120 GT [VC110 - ${N.one} + ${N.eps}]] NER3
NCK1
IF [-VC120 GT [VC111 - VC114 + ${N.eps}]] NER4
IF [VC101 GE [VC112 + ${N.eps}]] NER5
IF [VC113 EQ 0] NCK2
IF [VC101 GT [0.7 * VC112 + ${N.eps}]] NER6
NCK2
GOTO NRUN
${err('NER1', 'RPM ABOVE BRUSH MAXIMUM')}
${err('NER2', 'STROKE STARTS OUTSIDE THE BORE')}
${err('NER3', 'FAR POINT HITS THE BORE BOTTOM')}
${err('NER4', 'REACH LONGER THAN BRUSH - GRIP')}
${err('NER5', 'CROSS HOLE NOT SMALLER THAN MAIN BORE')}
${err('NER6', 'CROSS HOLE OVER 70 PCT OF MAIN BORE')}

( --- CYCLE --- )
NRUN M05                  (Make sure the spindle is stopped)
G00 Z=VC107               (Safe height on the bore axis)
${N.cool ? `${N.cool.padEnd(26)}(Coolant ON)` : '(No coolant code given - air or dry per NOGA row)'}
G01 Z=VC120 F=VC106       (Step 1 - insert WITHOUT rotation to the far point)

S=VC103 M03               (Step 2 - start CW only inside the bore)
G04 F=VC108               (Wait for full speed)
VC130 = 0
NLP1 G01 Z=VC121 F=VC104  (Step 3 - pull back through the intersection)
G01 Z=VC120 F=VC104       (Step 4 - push forward through the intersection)
VC130 = VC130 + 1
IF [VC130 LT VC105] NLP1
M05                       (Step 5 - stop rotation)
G04 F=VC108               (Wait for a FULL stop before reversing)

S=VC103 M04               (Step 6 - the same CCW)
G04 F=VC108
VC130 = 0
NLP2 G01 Z=VC121 F=VC104  (Pull back)
G01 Z=VC120 F=VC104       (Push forward)
VC130 = VC130 + 1
IF [VC130 LT VC105] NLP2
M05                       (Step 7 - stop rotation)
G04 F=VC108               (Wait for a FULL stop before withdrawing)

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
  const blind = k === 'blind';
  return `<svg viewBox="0 0 72 48" aria-hidden="true">${bore(blind)}<rect x="43" y="18" width="21" height="7" ${hole}/>${blind ? '<path d="M29 34h14" stroke="var(--ink)" stroke-width="1.6"/>' : '<path d="M36 41v6M33 44l3 3 3-3" fill="none" stroke="var(--ink-3)" stroke-width="1.4" stroke-dasharray="2 2"/>'}</svg>`;
}

/* ---------- the cycle, animated with the customer's own sizes ----------
   A section along the main bore, to scale where it can be (holes too small to see are drawn at a
   minimum size; the labels always carry the real numbers). It plays the same moves the program makes. */
function cncSimFrames(C) {
  const P = C.P, N = P.strokes, f = [], rpm = fmtN(C.rpm);
  let burr = 1; const dec = 1 / (2 * N + 1);
  const add = (z, rot, cap, step, wide = !!rot) => f.push({ z, rot, wide, burr: Math.max(0, +burr.toFixed(2)), cap, step });
  add('out', '', 'Brush stopped above the part, on the bore axis', 0);
  add('far', '', 'Insert with the brush STOPPED, past the burr, to 5 mm beyond the cross hole', 1);
  add('far', 'CW', `Start clockwise at ${rpm} RPM, only inside the bore`, 2);
  for (let i = 1; i <= N; i++) { add('near', 'CW', `CW stroke ${i} of ${N}: pull back through the intersection`, 3); burr -= dec; add('far', 'CW', `CW stroke ${i} of ${N}: push forward through the intersection`, 3); }
  add('far', '', 'Stop the spindle and wait for a FULL stop', 4);
  add('far', 'CCW', `Start counter-clockwise at ${rpm} RPM`, 5);
  for (let i = 1; i <= N; i++) { add('near', 'CCW', `CCW stroke ${i} of ${N}: pull back`, 6); burr -= dec; if (i === N) burr = 0; add('far', 'CCW', `CCW stroke ${i} of ${N}: push forward`, 6); }
  add('far', '', 'Stop the spindle and wait for a FULL stop', 7);
  add('out', '', 'Withdraw with the brush STOPPED. Done.', 8);
  return f;
}
/* Layout of the drawing, in real pixels: the SVG is built for the width it is shown at (W), so the text
   is the size written here on every screen. The part of the bore where the work happens (from just above
   the near point to just below the far point) gets most of the height. A deep hole is drawn broken (the
   long stretch from Z0 down is shortened, with break lines); the numbers always carry the real sizes. */
function cncSimGeo(C, Wpx) {
  const P = C.P, far = C.far, near = C.near;
  const W = Math.round(Math.min(640, Math.max(300, Wpx || 470)));
  const narrow = W < 420, fs = narrow ? 13.5 : 13;
  const X0 = narrow ? 34 : 48, left = narrow ? 92 : 104, X1 = W - (narrow ? 58 : 62);
  // the bore is as wide as the labels on both sides of it allow (never wider than to scale)
  const maxB = Math.max(28, Math.min(150, X1 - X0 - left - 8 - (narrow ? 86 : 96)));
  const zT = Math.max(0, near - 3);
  const bottomNear = P.blind && P.bottom - far <= 12;
  const zB = Math.max(far + 5, P.depth + P.cross / 2 + 6, bottomNear ? P.bottom + 3 : 0);
  const Hz = Math.min(260, Math.max(200, 8 * (zB - zT))), sz = Hz / (zB - zT);
  const sx = Math.min(maxB / P.main, sz, 30);
  const hb = Math.max(14, P.main * sx / 2), cx = X0 + left + hb;
  const y0 = 58, up = zT * sz > 70 ? 54 : null, yT = y0 + (up ?? zT * sz), yBz = yT + Hz;
  const low = P.blind && !bottomNear ? { z1: P.bottom + 4, h: 44 } : null;
  const yz = z => z <= zT ? y0 + (zT ? z * (up ?? zT * sz) / zT : 0)
    : z <= zB ? yT + (z - zT) * sz
    : low ? yBz + Math.min(1, (z - zB) / (low.z1 - zB)) * low.h : yBz + (z - zB) * sz;
  return { W, fs, narrow, X0, X1, cx, hb, sx, sz, y0, s: sz,
    ch: Math.max(5, P.cross * sz / 2), yc: yz(P.depth), yNear: yz(near), yFar: yz(far), yBot: P.blind ? yz(P.bottom) : null,
    yb: low ? yBz + low.h : yBz, brk: [up ? y0 + up / 2 : null, low ? yBz + 20 : null].filter(Boolean), safe: y0 - 40 };
}
function cncSimSvg(C, g) {
  const P = C.P, R = C.R, { y0, hb, ch, cx, yc, yb, yFar, yNear, yBot, X0, X1, W, fs, sz } = g, hex = R.grit.hex;
  const both = P.shape === 'X', U = lenU(), dimLines = P.blind ? 2 : 1;
  const H = Math.round(yb + 22 + fs * (dimLines + .4) + 8);
  // text over the grey part gets a halo in the part's colour, text that can cross a hole gets one in white
  const txt = (x, y, t, o = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${(o.k || 1) * fs}" text-anchor="${o.a || 'start'}" fill="var(${o.c || '--ink-2'})" font-family="Barlow,sans-serif"${o.w ? ` font-weight="${o.w}"` : ''}${o.halo ? ` paint-order="stroke" stroke="var(${o.halo})" stroke-width="4" stroke-linejoin="round"` : ''}>${t}</text>`;
  // part, bore, cross hole(s)
  let part = `<rect x="${X0}" y="${y0}" width="${X1 - X0}" height="${yb - y0}" fill="var(--line)"/>`;
  part += `<rect x="${cx - hb}" y="${y0}" width="${hb * 2}" height="${(P.blind ? yBot : yb) - y0}" fill="var(--surface)"/>`;
  if (P.blind) part += `<line x1="${cx - hb}" x2="${cx + hb}" y1="${yBot}" y2="${yBot}" stroke="var(--ink-3)" stroke-width="1.5"/>`;
  part += `<rect x="${cx + hb}" y="${yc - ch}" width="${X1 - cx - hb}" height="${ch * 2}" fill="var(--surface)"/>`;
  if (both) part += `<rect x="${X0}" y="${yc - ch}" width="${cx - hb - X0}" height="${ch * 2}" fill="var(--surface)"/>`;
  // break lines where a long stretch is drawn shorter
  for (const yk of g.brk) {
    let zz = ''; for (let x = X0 - 6, i = 0; x <= X1 + 6; x += 8, i++) zz += `${i ? 'L' : 'M'}${x} ${yk + (i % 2 ? 3 : -3)}`;
    part += `<path d="${zz}" fill="none" stroke="var(--surface)" stroke-width="7"/><path d="${zz}" transform="translate(0 -4)" fill="none" stroke="var(--ink-3)" stroke-width="1"/><path d="${zz}" transform="translate(0 4)" fill="none" stroke="var(--ink-3)" stroke-width="1"/>`;
  }
  const b1 = (x, k) => `<path d="M${x} ${yc - ch}l${k * 7} 3 ${-k * 7} 3zM${x} ${yc + ch}l${k * 7} -3 ${-k * 7} -3z" fill="var(--bad)"/>`;
  const burrs = b1(cx + hb, -1) + (both ? b1(cx - hb, 1) : '');
  const arrow = 'marker-start="url(#cnA)" marker-end="url(#cnA)"';
  let dim = '';
  // Z0, and the depth of the cross hole (left of the bore)
  dim += `<line x1="${X0 - 6}" x2="${cx - hb - 2}" y1="${y0}" y2="${y0}" stroke="var(--ink)" stroke-width="1.4" class="dl"/>` + txt(X0 - 8, y0 + 4.5, 'Z0', { a: 'end', w: 700, c: '--ink' });
  const xd = cx - hb - 14;
  dim += `<line x1="${xd}" x2="${xd}" y1="${y0 + 2}" y2="${yc - 2}" stroke="var(--ink)" class="dl" ${arrow}/><line x1="${xd - 4}" x2="${cx - hb}" y1="${yc}" y2="${yc}" stroke="var(--ink-3)" stroke-dasharray="2 3"/>`;
  const xk = xd - 16, roomAbove = yNear - y0 >= fs + 16;
  dim += roomAbove ? txt(xd - 5, Math.max(y0 + fs + 4, Math.min((y0 + yc) / 2 + fs * .35, yNear - 8)), lenOut(P.depth), { a: 'end', w: 700, c: '--ink', halo: '--line' })
    : txt(xk - 6, y0 + fs + 3, lenOut(P.depth), { a: 'end', w: 700, c: '--ink', halo: '--line' });
  // the cross-hole diameter: outside the part on the right
  const xc = X1 - 10;
  dim += `<line x1="${xc}" x2="${xc}" y1="${yc - ch - 14}" y2="${yc - ch}" stroke="var(--ink)" marker-end="url(#cnA)"/><line x1="${xc}" x2="${xc}" y1="${yc + ch + 14}" y2="${yc + ch}" stroke="var(--ink)" marker-end="url(#cnA)"/>`;
  dim += txt(X1 + 4, yc + fs * .35, `Ø${lenOut(P.cross)}`, { w: 700, c: '--ink', k: .95 });
  // main bore, through or blind and its bottom: under the part, where nothing else is drawn
  const yd = yb + 14;
  dim += `<line x1="${cx - hb + 2}" x2="${cx + hb - 2}" y1="${yd}" y2="${yd}" stroke="var(--ink)" ${arrow}/><line x1="${cx - hb}" x2="${cx - hb}" y1="${yb - 4}" y2="${yd + 6}" stroke="var(--ink-3)"/><line x1="${cx + hb}" x2="${cx + hb}" y1="${yb - 4}" y2="${yd + 6}" stroke="var(--ink-3)"/>`;
  const dx = Math.min(Math.max(cx, X0 + 70), W - 80);
  dim += txt(dx, yd + 4 + fs, `Ø${lenOut(P.main)} main bore${P.blind ? ', blind' : ', through'}`, { a: 'middle', w: 700, c: '--ink' });
  if (P.blind) dim += txt(dx, yd + 4 + fs * 2.25, `bottom at ${lenOut(P.bottom)} ${U} from Z0`, { a: 'middle', k: .92 });
  // near and far points: right of the bore, near above its line and far below its line
  dim += `<line x1="${cx - hb - 6}" x2="${cx + hb + 6}" y1="${yFar}" y2="${yFar}" stroke="var(--accent)" stroke-dasharray="4 3" class="dl"/><line x1="${cx - hb - 6}" x2="${cx + hb + 6}" y1="${yNear}" y2="${yNear}" stroke="var(--accent)" stroke-dasharray="4 3" class="dl"/>`;
  const xs = cx + hb + 8;
  const yN = yNear - 5 - fs < y0 + 2 ? yNear + fs + 1 : yNear - 5, behind = y => (y > yc - ch && y - fs < yc + ch) ? '--surface' : '--line';
  dim += txt(xs, yN, `Z−${lenOut(C.near)} near`, { c: '--accent', w: 600, k: .92, halo: behind(yN) }) + txt(xs, yFar + fs, `Z−${lenOut(C.far)} far`, { c: '--accent', w: 600, k: .92, halo: behind(yFar + fs) });
  // the stroke: a bracket left of the depth line, its length beside it
  const ym = (yNear + yFar) / 2;
  dim += `<line x1="${xk}" x2="${xk}" y1="${yNear + 1}" y2="${yFar - 1}" stroke="var(--accent)" stroke-width="1.6" class="dl" marker-start="url(#cnB)" marker-end="url(#cnB)"/>`;
  dim += txt(xk - 5, ym - 3, 'stroke', { a: 'end', c: '--accent', w: 600, k: .92, halo: both ? behind(ym - 3) : '--line' }) + txt(xk - 5, ym + fs * .95, `${lenOut(P.cross + 2 * CNC_CLEAR)} ${U}`, { a: 'end', c: '--accent', w: 600, k: .92, halo: both ? behind(ym + fs * .95) : '--line' });
  // the brush: tip at 0, fibers above it, shank to the top
  const fl = Math.min(Math.max((P.cross + 2 * CNC_CLEAR) * sz * .8, 26), 110), dn = Math.max(6, Math.min(R.dia * g.sx, hb * 2 - 6)), dw = hb * 2 - 2, sh = Math.max(4, Math.min((CROSS[R.dia]?.ds || 6) * g.sx, dn));
  // fibers: straight and parallel (a rectangle) while the brush is stopped; flared out to the bore wall while it turns
  const fib = (w, top) => { let o = ''; const n = Math.max(6, Math.round(w / 2.2)); for (let i = 0; i <= n; i++) { const x = -w / 2 + i * w / n; o += `<path d="M${(x * top).toFixed(1)} ${-fl} L${x.toFixed(1)} 0" stroke="${hex}" stroke-width="1.5"/>`; } return o; };
  const brush = `<g id="cnBrush" style="transform:translateY(${g.safe}px);transition:transform .9s ease-in-out">
      <rect x="${-sh / 2}" y="-620" width="${sh}" height="${620 - fl + 2}" fill="#9aa2a9"/>
      <g id="cnN" style="transition:opacity .35s">${fib(dn, 1)}</g>
      <g id="cnW" style="transition:opacity .35s;opacity:0"><g class="cnc-spin">${fib(dw, .35)}</g></g>
    </g>`;
  // direction of rotation, under the brush tip (moves with the brush; shown only while it turns).
  // Seen from the spindle M03 is clockwise, so from the front the near side of the brush moves to the left.
  const rx = Math.max(10, hb - 3), ry = 5, ty = ry + 6;
  const pt = a => `${(rx * Math.cos(a * Math.PI / 180)).toFixed(1)} ${(ty + ry * Math.sin(a * Math.PI / 180)).toFixed(1)}`;
  const arc = (k) => `<path d="M${pt(180)} A${rx} ${ry} 0 0 1 ${pt(0)}" fill="none" stroke="var(--ink-3)" stroke-width="1.2" stroke-dasharray="2 3"/>` +
    `<path d="M${pt(k > 0 ? 0 : 180)} A${rx} ${ry} 0 0 ${k > 0 ? 1 : 0} ${pt(k > 0 ? 148 : 32)}" fill="none" stroke="var(--accent)" stroke-width="2.2" marker-end="url(#cnB)"/>`;
  const rotA = `<g id="cnArr" style="transform:translateY(${g.safe}px);transition:transform .9s ease-in-out,opacity .35s;opacity:0" aria-hidden="true">
      <g id="cnArrCW">${arc(1)}</g><g id="cnArrCCW" style="display:none">${arc(-1)}</g>
      <text id="cnArrT" x="0" y="${ty + ry + fs}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="var(--accent)" font-family="Barlow,sans-serif" paint-order="stroke" stroke="var(--surface)" stroke-width="4" stroke-linejoin="round">CW</text>
    </g>`;
  const bw = g.narrow ? 116 : 128;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="The cross-hole cycle with your sizes">
    <defs><marker id="cnA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--ink)"/></marker>
    <marker id="cnB" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--accent)"/></marker>
    <clipPath id="cnClip"><rect x="${-cx}" y="0" width="${W}" height="${(P.blind ? yBot : yb + 30)}"/></clipPath></defs>
    ${part}
    <g id="cnBurr" style="transition:opacity .6s">${burrs}</g>
    ${dim}
    <g transform="translate(${cx} 0)" clip-path="url(#cnClip)">${brush}</g>
    <g transform="translate(${cx} 0)">${rotA}</g>
    <g id="cnRot" transform="translate(${W - 10} 24)"><rect x="${-bw}" y="-16" width="${bw}" height="30" rx="15" fill="var(--surface-2)" stroke="var(--line)"/><circle id="cnDot" cx="${-bw + 15}" cy="-1" r="5" fill="var(--ink-3)"/><text id="cnRotT" x="${-bw + 26}" y="4" font-size="${fs}" font-weight="700" fill="var(--ink)" font-family="Barlow,sans-serif">STOPPED</text></g>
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
  const svg = $('#cncSim svg'); svg.querySelectorAll('#cnBrush,#cnArr').forEach(el => { el.style.transition = 'none'; });
  cncSimApply(S.k ?? 1);
  requestAnimationFrame(() => svg.querySelectorAll('#cnBrush,#cnArr').forEach(el => { el.style.transition = ''; }));
}
function cncSimApply(k) {
  const S = APP.cncSimC, svg = $('#cncSim svg'); if (!S || !svg) return;
  const f = S.F[k], g = S.geo; S.k = k;
  const y = f.z === 'out' ? g.safe : f.z === 'far' ? g.yFar : g.yNear;
  $('#cnBrush', svg).style.transform = `translateY(${y}px)`;
  $('#cnN', svg).style.opacity = f.wide ? 0 : 1; $('#cnW', svg).style.opacity = f.wide ? 1 : 0;
  const ar = $('#cnArr', svg);
  if (ar) {
    ar.style.transform = `translateY(${y}px)`; ar.style.opacity = f.rot ? 1 : 0;
    if (f.rot) { $('#cnArrCW', svg).style.display = f.rot === 'CW' ? '' : 'none'; $('#cnArrCCW', svg).style.display = f.rot === 'CCW' ? '' : 'none'; $('#cnArrT', svg).textContent = f.rot; }
  }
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
  const missing = { depth: 'the depth of the cross hole', cross: 'the cross-hole diameter', main: 'the main-bore diameter', bottom: 'the depth of the bore bottom' };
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
      </div>
      <div class="cnc-fields">
        ${P.blind ? field('cncBottom', 'Depth of the bore bottom', lenVal(P.bottom), 'From Z0', lenU(), !(P.bottom > 0)) : ''}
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
      ${ready ? `<div class="cnc-sum"><span>${fmtN(C.rpm)} RPM</span><span>F${feedOut(C.feed)} ${feedU()}</span><span>Stroke ${lenOut(P.cross + 2 * CNC_CLEAR)} ${lenU()}</span><span>Tip Z${C.far > 0 ? '−' : ''}${lenOut(Math.abs(C.far))} ↔ Z${C.near > 0 ? '−' : '+'}${lenOut(Math.abs(C.near))}</span><span>${P.strokes}× CW, ${P.strokes}× CCW</span></div>` : ''}
      ${ready ? cncSimBlock(C) : ''}
      ${C.errs.map(e => `<div class="callout warn">${I.warn}<div><b>Fix before running</b>${esc(e)} The program stops with an alarm.</div></div>`).join('')}
      ${ready ? `<pre class="cnc-code" id="cncCode" tabindex="0" aria-label="CNC program">${esc(cncProgram(C))}</pre>
      <div class="row" style="margin-top:10px"><button class="btn primary small" id="cncCopy"${C.errs.length ? ' disabled' : ''}>${I.copy} Copy program</button><button class="btn small" id="cncSave"${C.errs.length ? ' disabled' : ''}>Download ${esc(cncFileName(C))}</button><button class="btn small" id="cncLink"${C.errs.length ? ' disabled' : ''} title="A link that opens this program, with the same part, speed, feed and controller">${I.link} Send link</button></div>`
        : `<div class="cnc-empty">${I.info}<div>Enter ${C.need.map(k => missing[k]).join(', ').replace(/, ([^,]*)$/, ' and $1')} to build the program.</div></div>`}
      <ul class="cnc-safe">
        <li>Measure the tool length at the brush tip.</li>
        <li>First run: dry, brush stopped, single block, low rapid and feed override.</li>
        <li>The program refuses to run outside NOGA's limits and stops with an alarm.</li>
      </ul>
    </div>
  </div>`;
}
function cncRefresh(focusId) {
  const tab = APP.view === 'cnc', b = tab ? $('#cncTab') : $('#cncBody'); if (!b || (!tab && !APP.rec)) return;
  const el = focusId && $('#' + focusId), pos = el && el.selectionStart;
  cncSimStop();
  b.innerHTML = tab ? cncTabInner() : cncBody(APP.rec, APP.ws);
  cncSimInit();
  if (focusId) { const n = $('#' + focusId); if (n) { n.focus(); try { if (pos != null) n.setSelectionRange(pos, pos); } catch (e) { } } }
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
  <p class="muted" style="margin:4px 0 14px;max-width:72ch">A ready-to-load deburring program for the UFIBER cross-hole brush on a machining center, for FANUC, SINUMERIK, OKUMA and MAZAK. Speed and feed come from the UFIBER speeds calculator. Programs for the other brushes are coming.</p>
  <div id="cncTab">${cncTabInner()}</div>`;
}
function cncTabInner() {
  const { st } = cncTabState(), R = recommend(st), row = sfRowOf(st), main = Number(st.dims.main) || 0;
  const iso = row.iso, rowsIso = SF_ROWS.filter(x => x.iso === iso);
  const ISO = typeof SF_ISO !== 'undefined' ? SF_ISO : { P: 'Steel', M: 'Stainless', K: 'Cast iron', N: 'Non-ferrous & plastics', S: 'Heat-resistant & titanium', H: 'Hardened' };
  const ok = main > 0 && cncFits(R, st);
  const grits = ok ? [...new Set([R.grit.grit, ...R.alts.filter(a => a.ov && a.ov.family === 'crosshole' && a.ov.dia === R.dia).map(a => a.ov.grit)])].sort((a, b) => a - b) : [];
  const pic = typeof HERO_IMG !== 'undefined' && HERO_IMG.p_crosshole ? `<img class="cnc-pic" src="data:image/jpeg;base64,${HERO_IMG.p_crosshole}" alt="UFIBER cross-hole brush" width="600" height="400">` : '';
  const brush = !(main > 0) ? `<div class="cnc-how">${pic}<ol>
      <li><b>Material and main bore.</b> UFIBER picks the brush size and grit.</li>
      <li><b>Cross hole, depth and strokes.</b> Straight from your drawing.</li>
      <li><b>Copy or download the program</b> for FANUC, SINUMERIK, OKUMA or MAZAK, with NOGA's speed and feed.</li></ol>
      <p class="hint" style="margin:0">Start with the main-bore diameter.</p></div>`
    : !ok ? `<div class="callout warn" style="margin:0">${I.warn}<div><b>No cross-hole brush for a Ø${lenOut(main)} ${lenU()} bore</b>${R.family === 'shank' ? 'Above Ø20 mm NOGA uses a surface brush on a shank.' : R.family === 'point' || R.family === 'end' ? 'Below Ø2.5 mm NOGA uses a point brush worked in from the open side.' : 'No standard cross-hole brush fits this bore.'} The CNC program covers the cross-hole brush (bores about Ø2.5–20 mm) for now. <button type="button" class="btn ghost small" id="cncFull">See the recommendation ${I.arrow}</button></div></div>`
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
    <pre class="news-code" aria-hidden="true">G01 Z=-27. F1000  (insert, brush stopped)
S7500 M03         (start inside the bore)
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
  let row = 2, grit = null, inch = false;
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
  if (grit && c.main > 0) { const R = recommend(st); if (R.family === 'crosshole') st.override = { family: 'crosshole', dia: R.dia, grit }; }
  APP.cnc = { st }; APP.cncLinkMach = mach; APP.cncShared = true;
  APP.units = inch ? 'in' : 'mm';   // the program's units, for this visit (not saved as the visitor's choice)
  return APP.cnc;
}

if (typeof document !== 'undefined') {
let cncFitT = null;
addEventListener('resize', () => { clearTimeout(cncFitT); cncFitT = setTimeout(cncSimFit, 180); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-cncctrl],[data-cncseg],[data-cnciso],[data-cncgrit],[data-cncstroke],#cncSimPlay,#cncCopy,#cncSave,#cncLink,#cncRecBack,#cncFull'); if (!t) return;
  if (t.id === 'cncSimPlay') { cncSimToggle(); return; }
  const T = cncTarget(), st = T.st; if (!st) return;
  if (t.id === 'cncFull') { APP.ws = JSON.parse(JSON.stringify(st)); go('result'); return; }
  if (t.dataset.cnciso) { const r = SF_ROWS.find(x => x.iso === t.dataset.cnciso); if (r) cncTabMat(st, r.id); cncRefresh(); return; }
  if (t.dataset.cncgrit) { st.override = { family: 'crosshole', dia: T.R.dia, grit: +t.dataset.cncgrit }; cncRefresh(); return; }
  if (t.id === 'cncRecBack') { const c = st.cnc || (st.cnc = {}); c.rpm = null; c.feed = null; cncRefresh(); return; }
  if (t.dataset.cncstroke) { const c = st.cnc || (st.cnc = {}); c.strokes = Math.min(9, Math.max(1, (cncPart(st).strokes) + +t.dataset.cncstroke)); cncRefresh(); return; }
  if (t.dataset.cncctrl) { cncSetMach('ctrl', t.dataset.cncctrl); cncRefresh(); return; }
  if (t.dataset.cncseg) {
    const c = st.cnc || (st.cnc = {}), v = t.dataset.v;
    if (t.dataset.cncseg === 'shape') c.shape = v;
    if (t.dataset.cncseg === 'blind') c.blind = v === '1';
    if (t.dataset.cncseg === 'strokes') c.strokes = +v;
    cncRefresh(); return;
  }
  if (!cncFits(T.R, st)) return;
  const C = cncContext(T.R, st); if (C.need.length || C.errs.length) return;
  const code = cncProgram(C);
  if (t.id === 'cncCopy') { copyText(code, t, `${I.copy} Copy program`); return; }
  if (t.id === 'cncLink') {
    const url = SHARE.link(cncToken(st)); if (!url) return;
    const label = `${I.link} Send link`, title = `UFIBER CNC program · ${CNC_CTRL[C.M.ctrl]?.name || C.M.ctrl} · ${T.R.sku}`;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title, text: title, url }).catch(e => { if (!e || e.name !== 'AbortError') copyText(url, t, label); });
    else copyText(url, t, label);
    return;
  }
  if (t.id === 'cncSave') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([code.replace(/\n/g, '\r\n') + '\r\n'], { type: 'text/plain' }));
    a.download = cncFileName(C); document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'cncRow' || APP.view !== 'cnc' || !APP.cnc) return;
  cncTabMat(APP.cnc.st, +e.target.value); cncRefresh('cncRow');
});
if (!/[?&]print\b/.test(location.search)) setTimeout(() => { try { cncNews(); } catch (e) { } }, 1500);
document.addEventListener('toggle', e => { if (e.target.id === 'cncMach') APP.cncMachOpen = e.target.open; }, true);
let cncT;
document.addEventListener('input', e => {
  const id = e.target.dataset?.cnc; if (!id) return;
  const st = cncTarget().st; if (!st) return;
  clearTimeout(cncT);
  cncT = setTimeout(() => {
    const v = e.target.value, c = st.cnc || (st.cnc = {}), tab = APP.view === 'cnc';
    if (id === 'cncDepth') { c.depth = lenIn(v); if (tab) st.dims.depth = c.depth; }
    if (id === 'cncCross') { c.cross = lenIn(v); if (tab) st.dims.cross = c.cross; }
    if (id === 'cncMain') { c.main = lenIn(v); if (tab) { st.dims.main = c.main; st.override = {}; } }
    if (id === 'cncStrokes') { const n = Math.round(parseFloat(v)); if (!(n >= 1)) return; c.strokes = Math.min(9, n); }
    if (id === 'cncMaxRpm') st.machine.maxRpm = Math.round(parseFloat(v)) || null;
    if (id === 'cncBottom') c.bottom = lenIn(v);
    if (id === 'cncRpm') c.rpm = Math.round(parseFloat(v)) || null;
    if (id === 'cncFeed') c.feed = (parseFloat(v) || 0) * (isIn() ? 25.4 : 1) || null;
    if (id === 'cncCool') cncSetMach('cool', v.trim().toUpperCase());
    if (id === 'cncProg') cncSetMach('prog', v.replace(/\D/g, '').slice(0, 5));
    if (id === 'cncDwell') cncSetMach('dwell', Math.max(0.5, parseFloat(v) || CNC_DEF.dwell));
    if (id === 'cncSafe') cncSetMach('safeZ', lenIn(v) || CNC_DEF.safeZ);
    if (id === 'cncEntry') cncSetMach('entry', (parseFloat(v) || 0) * (isIn() ? 25.4 : 1) || CNC_DEF.entry);
    cncRefresh(e.target.id);
  }, 400);
});
}
