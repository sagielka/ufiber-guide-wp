/* Engine and reading tests.
   Every case here is a bug that actually reached a user, or a behaviour that
   broke while fixing one. Run with: node tests/engine.test.js
*/
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const load = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/if \(typeof module[^\n]+/g, '');

const ctx = { console, module: { exports: {} }, navigator: { language: 'en' }, location: { search: '' }, btoa, atob, escape, unescape };
vm.createContext(ctx);
vm.runInContext(
  [fs.readFileSync(path.join(SRC, 'cases_block.txt'), 'utf8'),
   load('engine.js'), load('sf.js'), load('msg.js'), load('nlu.js'), load('ui1.js'), load('ui4.js'), load('cnc.js'), load('ui7.js'), load('share.js')].join('\n') +
  '\n;globalThis.__F = typeof AI_FACTS === "function" ? AI_FACTS : null;\n;globalThis.__C = typeof AI_CASES === "function" ? AI_CASES : null;\n;globalThis.__CASES = typeof CASES !== "undefined" ? CASES : [];' +
  '\n;globalThis.__E = { parseText, recommend, gradesIn, gradeInfo, cleanGrades, SHARE, scrubContact, scrubToolWords, dedupeDims, msgRead, caseCount, splitJobs, jobText, NLU,' +
  ' cncContext, cncProgram, cncFits, cncTabState, cncTabInner, cncSimFrames, APP, CNC_NEWS_UNTIL, xParse, xConvert, xFind, xCompact, skuSurface, skuCross, skuPoint, skuDisc, DISC_GRITS, ACCESSORIES, MAX_RPM, SURFACE, SURFACE_LIMITS, GRITS,' +
  ' newState: () => ({ task: null, feature: null, material: null, sub: null, burr: "light", dims: {},' +
  ' machine: { type: "mc", maxRpm: null, iface: null, coolant: true, uneven: false }, override: {} }) };',
  ctx
);
const E = ctx.__E;

let pass = 0, fail = 0;
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail === undefined ? '' : '  → ' + JSON.stringify(detail))); }
};
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

/* ---- a Swiss-type cross-hole job: lathe steps, live-tool speed, through hole and slot (1.6.3) ---- */
{
  const mail = `Machine : Swiss type lathe
Holding : Live tool
Entry dia : 3.1
Material : L-605 Cobalt alloy.
There is a hole of dia 2.3 on the diameter and a milled slot ( both sides ) as per below details which opens in the dia 3.1mm reamed hole.
he also has a 1.016 slot with length of 1.5mm.`;
  const p = E.parseText(mail);
  eq('a hole "on the diameter" that "opens in the reamed hole" is a cross-hole job', p.task, 'crosshole');
  ok('the bore and cross hole are two different sizes', p.dims && p.dims.main === 3.1 && p.dims.cross === 2.3, p.dims);
  ok('the slot is read as a slot', p.dims && p.dims.slotW === 1.016 && p.dims.slotL === 1.5, p.dims);
  eq('"on the diameter" / "both sides" means through both walls', p.through, true);
  eq('L-605 is a cobalt alloy', [p.material, p.sub], ['hrsa', 'co']);
  eq('the machine is a Swiss type', p.machine && p.machine.type, 'swiss');
  const st = Object.assign(E.newState(), { task: p.task, feature: p.feature, material: p.material, sub: p.sub, dims: p.dims, through: p.through });
  st.machine.type = 'swiss';
  const R = E.recommend(st);
  ok('lathe steps: spindle stopped, axial live tool', /C-axis/.test(R.steps[0]) && /axial live tool/.test(R.steps[0]), R.steps[0]);
  ok('lathe feed is programmed in mm/min', /G98/.test(R.steps[2]), R.steps[2]);
  ok('an unknown live-tool speed is flagged', R.warnings.some(w => /Check the live-tool speed/.test(w.t)), R.warnings.map(w => w.t));
  ok('a through cross hole over 70% is a warning, not a note', R.warnings.some(w => /Through cross hole is 74%/.test(w.t)), R.warnings.map(w => w.t));
  ok('the below-range bore is not called "inside the range"', !R.why.some(w => /inside this brush's working range/.test(w.d)), R.why.map(w => w.d));
  ok('the failed L605 field trial is passed on', R.warnings.some(w => /L605/.test(w.d)));
  ok('the slot is mentioned', R.notes.some(n => /slot/.test(n)), R.notes);
  st.machine.maxRpm = 6000;
  const R6 = E.recommend(st);
  ok('a 6,000 RPM live tool is too slow for 7,700', R6.warnings.some(w => /too slow/.test(w.t)) && R6.params.rpm === 6000, R6.warnings.map(w => w.t));
  eq('and drops the confidence to low', R6.conf.level, 'low');
  st.machine.maxRpm = 7000;
  ok('7,000 RPM is close enough to trial', E.recommend(st).warnings.some(w => /slightly below/.test(w.t)));
  st.machine.maxRpm = 10000;
  ok('a fast live tool raises no speed warning', !E.recommend(st).warnings.some(w => /live.tool/i.test(w.t)));
  const mc = Object.assign(E.newState(), { task: 'crosshole', feature: 'cross', material: 'carbon', dims: { main: 16.5, cross: 10 } });
  const Rm = E.recommend(mc);
  ok('a machining centre keeps the "position above" step', /Position above/.test(Rm.steps[0]), Rm.steps[0]);
  ok('and gets no live-tool warning', !Rm.warnings.some(w => /live.tool/i.test(w.t)));
}

/* ---- a stated burr height is the burr, not a width, and a big one is flagged (1.6.2) ---- */
{
  const mail = `Machining conditions:
* Main hole diameter: Ø16.5 mm
* Cross hole diameter: Ø10 mm
* Burr height: Approx. 1 mm
* Workpiece material: S45C
Proposed tooling: Brush: UF1315 (Ø15 #400), Shank: UF5001`;
  const p = E.parseText(mail);
  eq('the burr height is read', p.burrMm, 1);
  eq('a 1 mm burr is heavy', p.burr, 'heavy');
  ok('the burr height is not a width', !(p.dims && p.dims.width), p.dims);
  ok('the bore and cross hole are kept', p.dims && p.dims.main === 16.5 && p.dims.cross === 10, p.dims);
  const st = Object.assign(E.newState(), { task: p.task, feature: p.feature, material: p.material, burr: p.burr, burrMm: p.burrMm, dims: p.dims });
  const R = E.recommend(st);
  ok('a 1 mm burr gets a warning', R.warnings.some(w => /1 mm burr is too large/.test(w.t)), R.warnings.map(w => w.t));
  eq('and lowers the confidence', R.conf.level, 'low');
  eq('0.05 mm is a light burr', E.parseText('burr height 0.05 mm on a 6 mm hole edge').burr, 'light');
  eq('a "0.3 mm burr" is heavy', E.parseText('there is a 0.3 mm burr on the Ø8 hole').burr, 'heavy');
}

/* ---- the tool a customer names is not their part (1.3.7) ---- */
{
  const p = E.parseText('Deburr the inside diameter of a part along a slot using a 3/8" hone/brush with ceramic abrasive fiber.');
  ok('a ceramic fiber brush does not set the part material', !p.material, p.material);
  eq('a 3/8 inch tool gives no part dimension', p.dims, undefined);
  ok('a diamond stone does not set the material', !E.parseText('deburr a slot with a diamond stone').material);
  ok('a carbide burr does not set the material', !E.parseText('we use a carbide burr today').material);
}
{
  const p = E.parseText('deburr a slot in 316L stainless with a ceramic fiber brush, 20 mm bore');
  ok('a real material still reads through a tool mention', p.material === 'stainless', p.material);
  ok('a real size still reads through a tool mention', JSON.stringify(p.dims).includes('20'), p.dims);
}
eq('inches still convert when they describe the part',
  E.parseText('deburr a 2" bore in 6061 aluminium').dims.hole, 50.8);

/* ---- signatures are not job details (1.1.32) ---- */
{
  const sig = 'Deburr cross holes, 25 mm bore, 6 mm cross hole.\n\nJan Novak\n+420 777 868 697\nwww.cncbastards.cz\njan@example.com';
  const p = E.parseText(sig);
  ok('a +420 phone number is not 420 stainless', !p.material, p.material);
  eq('the real sizes survive the signature', p.dims, { main: 25, cross: 6 });
  ok('a cnc domain is not a machine', !p.machine || !p.machine.type, p.machine);
}

/* ---- a cross hole is two diameters, not three (1.1.34) ---- */
{
  const st = E.newState();
  st.task = 'crosshole'; st.dims = { main: 25, cross: 6, hole: 6 };
  E.dedupeDims(st);
  eq('a third chip repeating the cross hole is dropped', st.dims, { main: 25, cross: 6 });
}

/* ---- Outlook .msg is a container, not text (1.1.32) ---- */
ok('a .msg that is not an OLE file is refused rather than guessed at',
  E.msgRead(new TextEncoder().encode('just some text, not a compound file').buffer) === null);

/* ---- the disc exists in six grits only (1.1.12) ---- */
{
  eq('the disc grit list is the six real ones', E.DISC_GRITS, [150, 200, 400, 600, 800, 1000]);
  const fine = E.skuDisc(22, 1200);
  ok('a finer grit snaps to the finest disc that exists', fine.sku === 'UF7622', fine);
}

/* ---- item numbers match the catalogue ---- */
{
  eq('Ø25 #1000 surface brush', E.skuSurface(25, 1000), { sku: 'UF1625', desc: 'UF-FB-W-D025-L75' });
  eq('Ø7 #1000 cross-hole brush', E.skuCross(7, 1000), { sku: 'UF2670', desc: 'UF-CH-W-D070-L60' });
  ok('the disc clamping shank is a shank, not a disc', !!E.ACCESSORIES.UF7030 && /DA-016/.test(E.ACCESSORIES.UF7030[1]), E.ACCESSORIES.UF7030);
  ok('the Ø2.35 clamping shank is known', !!E.ACCESSORIES.UF7023);
  ok('a face sleeve is known', !!E.ACCESSORIES.UF5525);
  ok('a floating damper is known', !!E.ACCESSORIES.UF8858);
}

/* ---- a recommendation still comes out whole ---- */
{
  const st = E.newState();
  st.task = 'crosshole'; st.material = 'stainless'; st.sub = 'aust'; st.dims = { main: 20, cross: 8 };
  const R = E.recommend(st);
  ok('a cross-hole job returns an item number', /^UF\d{4}$/.test(R.sku), R.sku);
  ok('it carries a speed', R.params && R.params.rpm > 0, R.params && R.params.rpm);
  ok('it carries a feed', R.params && R.params.feed > 0, R.params && R.params.feed);
  ok('the stroke says where it comes from', /cross hole plus 5 mm/.test(R.params.engage.note), R.params.engage.note);
  eq('the stroke is the cross hole plus 5 mm each side', R.params.engage.value, 18);
}
{
  const st = E.newState();
  st.task = 'deburr_mill'; st.feature = 'face'; st.material = 'aluminum'; st.sub = 'wrought'; st.dims = { width: 40 };
  const R = E.recommend(st);
  ok('a surface job returns an item number', /^UF\d{4}$/.test(R.sku), R.sku);
  ok('depth of cut never exceeds 1.2 mm', !R.params.engage || R.params.engage.value <= 1.2, R.params.engage);
}

/* ---- the model fills gaps but never invents ---- */
{
  const st = E.newState();
  E.NLU.load && ok('the model is optional, and absent here', true);
  const p = E.parseText('something about a part with no material named at all');
  ok('no material is guessed from a sentence that names none', !p.material, p.material);
}

/* ---- three plate materials in one email: two aluminium grades and a stainless (1.6.4) ---- */
{
  // AFI / Dominika, Oct 2026: answered "aluminium, please"; the app showed one
  // "Aluminum (Wrought)" chip, used the 7075 row for 5083, dropped the 1.4301,
  // and asked whether the stainless shared the setup. The Czech "Předmět:"
  // header also read as EDM, so offline the job became "Hard / EDM".
  const mail = `Hello,
Which plate material should we start with: aluminium or stainless? -> aluminium, please
What machine will do the polishing? -> CNC milling center
Dominika Antlová
mobil: +420 722 924 747
Od: Sagi Elkayam <sagi@noga.com>
Předmět: RE: Offer
Our customer needs to polish the surface of plates
AW5083
AW7075
Stainless steel 1.4301
Can you suggest any tools and conditions for this?`;
  const p = E.parseText(mail);
  eq('a Czech "Předmět:" header is not EDM', p.task, 'polish');
  eq('a "CNC milling center" is a machining centre', p.machine && p.machine.type, 'mc');
  eq('the plates listed first are set up first', [p.material, p.sub], ['aluminum', 'wrought']);
  eq('both aluminium grades are kept', p.grades, ['AW-5083', 'AW-7075']);
  eq('the stainless is kept for its own setup', p.also, [{ material: 'stainless', sub: 'aust', grades: ['1.4301'] }]);
  const st = Object.assign(E.newState(), { task: 'polish', feature: 'face', material: p.material, sub: p.sub, grades: p.grades });
  const R = E.recommend(st);
  ok('a 5083 + 7075 mix says one setup covers both, with the overlap from the table',
    R.notes.some(n => /two rows in NOGA's table/.test(n) && /Vc 165–320 m\/min/.test(n)), R.notes);
  eq('the mix runs on the hardenable (slower) row', R.sfRow, 22);
  eq('5083 alone runs on the not-hardenable row', E.recommend(Object.assign({}, st, { grades: ['AW-5083'] })).sfRow, 21);
  eq('7075 alone runs on the hardenable row', E.recommend(Object.assign({}, st, { grades: ['EN AW-7075'] })).sfRow, 22);
  ok('one grade gives no two-row note', !E.recommend(Object.assign({}, st, { grades: ['AW-5083'] })).notes.some(n => /two rows/.test(n)));
}

/* ---- grades are read carefully ---- */
{
  eq('EN AW-6082-T6 is wrought aluminium', E.gradesIn('EN AW-6082-T6 bracket').map(g => g.g), ['AW-6082']);
  eq('a year is not a 2024 alloy', E.parseText('drawing rev October 2024, AW-6082 part').grades, ['AW-6082']);
  eq('1,4404 with a comma is a stainless grade', E.parseText('housing in 1,4404, deburr the ports').grades, ['1.4404']);
  eq('a +420 phone number is still not a grade', E.parseText('aluminium plate\nmobil: +420 722 924 747').grades, undefined);
  eq('grades the AI writes are cleaned and written one way', E.cleanGrades(['AW7075', 'EN AW-7075', '<b>', '1.4301']), ['AW-7075', '1.4301']);
}

/* ---- a shared link keeps the grades and leaves out what does not apply ---- */
{
  const st = Object.assign(E.newState(), { task: 'polish', feature: 'face', material: 'aluminum', sub: 'wrought', grades: ['AW-5083', 'AW-7075'], burr: 'light' });
  const back = E.SHARE.decode(E.SHARE.encode(st));
  eq('grades travel in a shared link', back.grades, ['AW-5083', 'AW-7075']);
  ok('a polishing link carries no burr level', E.SHARE.encode(st).split('_')[4] === '', E.SHARE.encode(st));
}

/* ---- the facts handed to the AI are read from the tables, not written out ---- */
{
  const facts = ctx.__F ? ctx.__F() : null;
  if (facts) {
    ok('the facts quote the real Ø25 speed window',
      facts.includes(`${E.SURFACE[25].rpm[0].toLocaleString('en-US')}\u2013${E.SURFACE[25].rpm[1].toLocaleString('en-US')}`), facts.slice(0, 80));
    ok('the facts quote the real disc grits', facts.includes('#' + E.DISC_GRITS.join(', #')));
    ok('the facts quote the real depth limit', facts.includes(String(E.SURFACE_LIMITS.docMax)));
    ok('the facts name every accessory', E.ACCESSORIES && facts.includes('UF9999') && facts.includes('UF7023'));
    ok('a brush with no shank says so rather than trailing off', !/shanks ;/.test(facts));
    ok('the point and end ceilings come from one constant', facts.includes(E.MAX_RPM.point.toLocaleString('en-US')));
  }
}

/* ---- the tested library reaches the model whole ---- */
{
  const cases = ctx.__C ? ctx.__C() : null;
  const all = ctx.__CASES || [];
  if (cases && all.length) {
    ok('every tested application is listed', cases.split('\n').length - 1 === all.length, { lines: cases.split('\n').length - 1, cases: all.length });
    const withRpm = all.filter(c => c.rpm)[0];
    ok('a case keeps its measured speed', cases.includes(withRpm.rpm.toLocaleString('en-US') + ' rpm'), withRpm.rpm);
    ok('the model is told a tested result outranks the tables', /prefer the tested figure/.test(cases));
    ok('the index stays small enough to send every turn', cases.length < 20000, cases.length);
  }
}


/* ---- PTSC / MCAM email, 1.6.5: plastics, part numbers, pasted drawings ---- */
{
  const mail = `Subject: PTSC-MCAM_ First NogaMT Trials_ Information support Ceramic Brush solution to Improve Deburring and Surface Finish_

Customer is interested and request trials before purchase. Now customer is trying a competitor brush.

Case 1.
Part Name : 15-430509-00 Adapter, APT, Chemical, 1/4" Port (Fitting)
Material : NPP
Problem is : Burr inside at cross hole.
Target : Break and Deburr all sharp corner and edges.

Case 2
Part Name : Membrane family
Material : PET-P
Problem is : Lay pattern direction and Roughness

Notes:
All part materials are engineering plastics. We will need fine grits type ceramic. (Customer informed that they use Sand papers to polish the surface finish of stainless steel and plastic materials, for these engineering plastic materials, they have to use a very fine sand paper to get required surface)
Customer will be using our ceramic brushes on BT40 spindle machines (So, pls select BT40 arbor if you recommend using our floatting arbor with our ceramic brush)`;
  const p = E.parseText(mail);
  ok('"fine grits type ceramic" is the brush, not a carbide part', p.material !== 'carbide', p.material);
  ok('"Material : NPP" reads as plastic, ahead of stainless named in passing', p.material === 'plastic', p.material);
  ok('PET-P, PP, PVDF and plurals read as plastic', ['Material: PET-P', 'material is PP', 'PVDF body', 'engineering plastics'].every(x => E.parseText(x).material === 'plastic'));
  ok('a ceramic part is still read as ceramic', E.parseText('alumina ceramic insulator, material: ceramic').material === 'carbide');
  ok('the job is the cross hole on a BT40 machining centre', p.task === 'crosshole' && p.machine?.type === 'mc' && p.machine?.iface === 'BT40', p);
  ok('neither BT40 nor the part number becomes a size', !p.dims || (!Object.values(p.dims).includes(40) && !Object.values(p.dims).includes(15)), p.dims);
  ok('two cases in one email are counted', E.caseCount(mail) === 2, E.caseCount(mail));
  ok('"Part Name" is not a case', E.caseCount('Part Name : X\nPart number 12') === 0);
  // the offline model must not invent the sizes either
  if (fs.existsSync(path.join(SRC, 'model_block.txt'))) {
    vm.runInContext(fs.readFileSync(path.join(SRC, 'model_block.txt'), 'utf8') + '\n;globalThis.__M = NLU_MODEL;', ctx);
    E.NLU.load(ctx.__M);
    const st = E.newState(); Object.assign(st, { task: p.task, feature: p.feature, material: p.material });
    if (p.machine) Object.assign(st.machine, p.machine);
    E.NLU.toState(mail, st);
    ok('the offline model does not turn BT40 and 15-430509 into Ø40 / Ø15', st.dims.main !== 40 && st.dims.cross !== 15, st.dims);
    const st2 = E.newState(); st2.task = 'crosshole'; st2.feature = 'cross';
    E.NLU.toState('cross hole deburring, main bore Ø3.96 mm, cross hole Ø3.05 mm', st2);
    ok('real marked sizes still fill a cross-hole job', st2.dims.main === 3.96 && st2.dims.cross === 3.05, st2.dims);
  }
}

/* ---- each job in a multi-case email gets its own text (1.6.8) ---- */
{
  const mail = `Dear Sagi\n\nCustomer picked 2 cases to test as below;\n\nCase 1.\nPart Name : 15-430509-00 Adapter\nMaterial : NPP\nProblem is : Burr inside at cross hole.\n\nCase 2\nPart Name : Membrane family\nMaterial : PET-P\nProblem is : Lay pattern direction and Roughness\n\nNotes:\nAll part materials are engineering plastics.\nCustomer will be using our ceramic brushes on BT40 spindle machines\n\nRgds\nNonGG`;
  const sp = E.splitJobs(mail);
  ok('two jobs are split out', sp && sp.jobs.length === 2 && sp.jobs[1].n === 2, sp && sp.jobs.map(j => j.n));
  ok('each job is labelled by its part and material', sp.jobs[1].label === 'Membrane family, PET-P', sp.jobs[1].label);
  ok('job 1 does not carry job 2', !/PET-P/.test(sp.jobs[0].text) && /NPP/.test(sp.jobs[0].text));
  ok('the closing notes go with every job, the signature with none', /BT40/.test(E.jobText(sp, 1)) && /BT40/.test(E.jobText(sp, 2)) && !/NonGG/.test(E.jobText(sp, 2)));
  const p2 = E.parseText(E.jobText(sp, 2));
  ok('job 2 reads as a plastic surface job, not a cross hole', p2.material === 'plastic' && p2.task !== 'crosshole', p2);
  ok('a single job is not split', E.splitJobs('Material : PP, cross hole burr') === null);
}

/* ---- a .msg carries its pictures as attachments (1.6.5) ---- */
{
  // a minimal compound file: root -> subject, body, two attachment storages
  const enc16 = (str) => { const b = new Uint8Array(str.length * 2); for (let i = 0; i < str.length; i++) { b[2 * i] = str.charCodeAt(i) & 255; b[2 * i + 1] = str.charCodeAt(i) >> 8; } return b; };
  const NOS = 0xffffffff, END = 0xfffffffe;
  const ents = [{ name: 'Root Entry', type: 5, kids: [] }];
  const add = (parent, name, type, data) => { const e = { name, type, data, kids: [] }; ents.push(e); ents[parent].kids.push(ents.length - 1); return ents.length - 1; };
  add(0, '__substg1.0_0037001F', 2, enc16('Drawing for the cross hole'));
  add(0, '__substg1.0_1000001F', 2, enc16('Material : PP\nPlease see the picture.'));
  const big = new Uint8Array(30000).map((_, i) => (i * 7) & 255), logo = new Uint8Array(3000).fill(9);
  const a0 = add(0, '__attach_version1.0_#00000000', 1);
  add(a0, '__substg1.0_37010102', 2, big); add(a0, '__substg1.0_3707001F', 2, enc16('image001.png')); add(a0, '__substg1.0_370E001F', 2, enc16('image/png'));
  const a1 = add(0, '__attach_version1.0_#00000001', 1);
  add(a1, '__substg1.0_37010102', 2, logo); add(a1, '__substg1.0_3707001F', 2, enc16('logo.jpg')); add(a1, '__substg1.0_370E001F', 2, enc16('image/jpeg'));
  // an attachment's own subject must not replace the message's
  add(a1, '__substg1.0_0037001F', 2, enc16('WRONG subject'));
  const S = 512, secs = [], fat = [];
  for (const e of ents) if (e.data) { e.start = secs.length; const n = Math.ceil(e.data.length / S); for (let i = 0; i < n; i++) { secs.push(e.data.subarray(i * S, i * S + S)); fat.push(i < n - 1 ? secs.length : END); } }
  const dirStart = secs.length, nDir = Math.ceil(ents.length / 4);
  const dir = new Uint8Array(nDir * S), dv = new DataView(dir.buffer);
  ents.forEach((e, i) => {
    const o = i * 128, nm = enc16(e.name); dir.set(nm, o); dv.setUint16(o + 0x40, nm.length + 2, true); dv.setUint8(o + 0x42, e.type); dv.setUint8(o + 0x43, 1);
    dv.setUint32(o + 0x44, NOS, true); dv.setUint32(o + 0x48, NOS, true);
    // children as a right-leaning chain: valid, and it exercises the sibling walk
    dv.setUint32(o + 0x4c, e.kids.length ? e.kids[0] : NOS, true);
    const parent = ents.find(x => x.kids.includes(i)); if (parent) { const k = parent.kids, j = k.indexOf(i); if (j + 1 < k.length) dv.setUint32(o + 0x48, k[j + 1], true); }
    dv.setUint32(o + 0x74, e.data ? e.start : END, true); dv.setUint32(o + 0x78, e.data ? e.data.length : 0, true);
  });
  for (let i = ents.length; i < nDir * 4; i++) { dv.setUint32(i * 128 + 0x44, NOS, true); dv.setUint32(i * 128 + 0x48, NOS, true); dv.setUint32(i * 128 + 0x4c, NOS, true); }
  for (let i = 0; i < nDir; i++) { secs.push(dir.subarray(i * S, i * S + S)); fat.push(i < nDir - 1 ? secs.length : END); }
  let nFat = 1; while (Math.ceil((secs.length + nFat) / 128) > nFat) nFat++;
  const fatStart = secs.length; for (let i = 0; i < nFat; i++) fat.push(0xfffffffd);
  while (fat.length < nFat * 128) fat.push(NOS);
  const out = new Uint8Array(S * (1 + secs.length + nFat)), hv = new DataView(out.buffer);
  out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  hv.setUint16(0x18, 0x3e, true); hv.setUint16(0x1a, 3, true); hv.setUint16(0x1c, 0xfffe, true); hv.setUint16(0x1e, 9, true); hv.setUint16(0x20, 6, true);
  hv.setUint32(0x2c, nFat, true); hv.setUint32(0x30, dirStart, true); hv.setUint32(0x38, 1, true); hv.setUint32(0x3c, END, true); hv.setUint32(0x44, END, true);
  for (let i = 0; i < 109; i++) hv.setUint32(0x4c + i * 4, i < nFat ? fatStart + i : NOS, true);
  secs.forEach((b, i) => out.set(b, S * (1 + i)));
  fat.forEach((v, i) => hv.setUint32(S * (1 + fatStart) + i * 4, v, true));
  const m = E.msgRead(out.buffer);
  ok('a .msg still gives its subject and body', m && m.subject === 'Drawing for the cross hole' && /Material : PP/.test(m.body), m && m.subject);
  ok('a picture pasted into a .msg is read out byte for byte', m && m.files.length === 2 && m.files[0].name === 'image001.png' && m.files[0].mime === 'image/png'
    && m.files[0].bytes.length === big.length && m.files[0].bytes.every((v, i) => v === big[i]), m && m.files.map(f => [f.name, f.size]));
}


/* ---- American drawings: Ø.156 is inches (1.6.6) ---- */
{
  const p = E.parseText('cross hole Ø.120 into main bore Ø.156');
  ok('Ø.156 / Ø.120 read as inches', p.dims && Math.abs(p.dims.main - 3.962) < 0.01 && Math.abs(p.dims.cross - 3.048) < 0.01, p.dims);
  const q = E.parseText('cross hole Ø3.05 mm into a Ø3.96 mm bore. Done.');
  ok('ordinary decimals are left alone', q.dims && q.dims.main === 3.96 && q.dims.cross === 3.05, q.dims);
}


/* ---- an answer that is almost one JSON object still reads (1.6.11) ---- */
{
  const { AISERVER_JSON: J } = require(path.join(SRC, 'aiserver.js'));
  ok('one object per case: the first is taken', J('{"task":"crosshole","summary":"Case 1"}\n{"task":"polish","summary":"Case 2"}')?.summary === 'Case 1');
  ok('a code fence and a sentence around it', J('Here is the JSON:\n```json\n{"a":1,"b":"x } y"}\n```\nHope this helps.')?.b === 'x } y');
  ok('a trailing comma', J('{"a":[1,2,],"b":2,}')?.b === 2);
  ok('nothing usable gives null', J('{"a": 1, "b": ') === null);
}


/* ---- a port read as the main bore is questioned (1.6.12) ---- */
{
  const mk = (main, cross) => { const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'plastic', burr: 'heavy', dims: { main, cross } }); return E.recommend(st); };
  const bad = mk(17.4, 3.96), good = mk(3.96, 3.05);
  ok('a Ø17.4 "bore" over a Ø3.96 cross hole is flagged and not High confidence', bad.warnings.some(w => /main bore size/.test(w.t)) && bad.conf.level !== 'high', bad.conf);
  ok('the real Ø3.96 / Ø3.05 pair is not flagged and picks the Ø1.5 brush', !good.warnings.some(w => /main bore size/.test(w.t)) && good.sku === 'UF2815', good.sku);
}


/* ---- a width estimated from the drawing sizes the brush, and says so (1.6.15) ---- */
{
  const st = E.newState(); Object.assign(st, { task: 'marks', feature: 'face', material: 'plastic', dims: { width: 15 }, est: ['width'] });
  const R = E.recommend(st);
  ok('an estimated 15 mm seal band gives the Ø25 brush', R.dia === 25 && R.sku === 'UF1925', R.sku);
  ok('and the setup says the width was estimated, at Medium confidence', R.notes.some(n => /Estimated from the drawing: working width ≈ 15/.test(n)) && R.conf.level !== 'high', R.conf);
  const st2 = E.newState(); Object.assign(st2, { task: 'marks', feature: 'face', material: 'plastic', dims: { width: 15 } });
  ok('a stated width is not called an estimate', !E.recommend(st2).notes.some(n => /Estimated from the drawing/.test(n)));
}

/* ---- Ø15 surface brush on a shank from Ø19, from spread test (1.6.16) ---- */
{
  const job = (main, ov) => { const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'aluminum', sub: 'wrought', dims: { main, cross: 8 }, override: ov || {} }); return E.recommend(st); };
  const r19 = job(19);
  ok('a Ø19 bore still gets a cross-hole brush first', r19.family !== 'shank', r19.family);
  ok('and offers the Ø15 surface brush on a shank', r19.alts.some(a => /Surface brush on a shank/.test(a.label)), r19.alts.map(a => a.label));
  ok('a Ø16 bore does not offer it (no data below Ø19)', !job(16).alts.some(a => /Surface brush on a shank/.test(a.label)));
  const s19 = job(19, { family: 'shank', dia: 15, grit: 2000 });
  ok('the Ø15 #2000 on a shank is UF1815', s19.sku === 'UF1815', s19.sku);
  ok('it cites the measured spread', s19.why.some(w => /Ø28\.9 at the tips/.test(w.d) && /Ø19 cross hole/.test(w.d)), s19.why.map(w => w.t));
  ok('a #2000 Ø15 surface brush fits a Ø19 bore; #1000 and #1200 need Ø20 (not tested)', vm.runInContext('sfShankFits(19, 2000).some(f => f.d === 15) && !sfShankFits(19, 1000).length && !sfShankFits(19, 1200).length && sfShankFits(20, 1000).some(f => f.d === 15)', ctx));
}


/* ---- competitor cross-reference, checked row by row against the catalogues (1.6.17) ----
   Sources: NOGA's internal cross-reference document. */
{
  const X = (c) => E.xConvert(E.xParse(c));
  const sku = (c) => X(c).uf?.sku;
  // A-code surface: colour → grit (pink #2000, red #1200, white #1000, blue #800), every size
  const surf = { A13: [6, 15], A11: [6, 15, 25, 40, 60, 100], A21: [6, 15, 25, 40, 60, 100], A31: [6, 15, 25, 40, 60, 100], A32: [6, 15, 25, 40, 60, 100] };
  const g = { A13: 2000, A11: 1200, A21: 1000, A31: 800, A32: 800 };
  let bad = [];
  for (const [c, ds] of Object.entries(surf)) for (const d of ds) { const code = `${c}-CB${String(d).padStart(2, '0')}M`; const want = E.skuSurface(d, g[c]).sku; if (sku(code) !== want) bad.push([code, sku(code), want]); }
  ok('every A-code surface brush maps to the same size and its colour grit', !bad.length, bad);
  ok('A32-CB100M is UF1500 (confirmed by NOGA)', sku('A32-CB100M') === 'UF1500', sku('A32-CB100M'));
  // A-code crosshole: bore ranges per colour; blue Ø7 is 10–14, red Ø7 is 10–20
  ok('red Ø7 crosshole → UF2770 #1200, same Ø10–20 range', sku('CH-A12-7M') === 'UF2770' && X('CH-A12-7M').notes.some(n => /Same bore range.*10–20/.test(n)), X('CH-A12-7M').notes);
  ok('blue Ø7 crosshole is A-code Ø10–14, not 10–20', sku('CH-A33-7M') === 'UF2570' && X('CH-A33-7M').notes.some(n => /your Ø7 brush covers Ø10–14/.test(n)), X('CH-A33-7M').notes);
  ok('-TL suffix and Ø1.5 read', sku('CH-A12-5M-TL') === 'UF2750' && sku('CH-A12-1.5M') === 'UF2715');
  ok('A-code L brush: length and shank change are flagged', X('CH-A33-7L').status === 'close' && X('CH-A33-7L').notes.some(n => /180 mm/.test(n)) && X('CH-A33-7L').notes.some(n => /Ø8 shank/.test(n)), X('CH-A33-7L').notes);
  ok('red Ø11 crosshole → #1000 (Ø11 has no #1200)', sku('CH-A12-11M') === 'UF2611');
  // A-code Extra-Large A34: surface brush on a shank
  ok('CH-A34-15 (bores 20–25) → Ø15 surface brush on shank UF5001', X('CH-A34-15').uf?.dia === 15 && X('CH-A34-15').holders.some(h => h.sku === 'UF5001'), X('CH-A34-15'));
  ok('CH-A34-25 (bores 30–35) → Ø25 on shank UF5003', X('CH-A34-25').uf?.dia === 25 && X('CH-A34-25').holders.some(h => h.sku === 'UF5003'));
  ok('CH-SH-6 shank is understood', X('CH-SH-6').uf?.sku === 'UF5001');
  // A-code end, sleeves
  ok('A21-EB06M → flat end brush #1000, A13-EB03M → Ø3 point #2000', sku('A21-EB06M') === 'UF4650' && sku('A13-EB03M') === 'UF3830', [sku('A21-EB06M'), sku('A13-EB03M')]);
  ok('S25M sleeve → UF5525 with a collet change (Ø8 → Ø10)', sku('S25M') === 'UF5525' && X('S25M').notes.some(n => /Ø8 to Ø10/.test(n)));
  // CN-code surface sets: graded like A-code (pink A12 → #1200, blue → #800); sleeve shanks Ø6/6/8/10/12/14
  const vs = [[6, 6], [15, 6], [25, 8], [40, 10], [60, 12], [100, 14]];
  bad = [];
  for (const [d, ds] of vs) { const code = `CN-CB${String(d).padStart(2, '0')}MS`; if (sku(code) !== E.skuSurface(d, 1200).sku) bad.push([code, sku(code)]); const o = X(code); const S = E.SURFACE[d]; if (ds !== S.ds && !o.notes.some(n => new RegExp(`Ø${ds} shank`).test(n))) bad.push([code, 'shank note']); }
  ok('every CN-code pink surface set maps to the same size #1200, with shank changes noted', !bad.length, bad);
  ok('CN-code blue (H) surface brush → #800, like A-code blue', sku('CN-CB15HS') === 'UF1515' && sku('CN-06H') === 'UF1506', [sku('CN-CB15HS'), sku('CN-06H')]);
  // CN-code cross-hole: pink A12 ≈ P1200 (not A-code red A12 by name only), Ø9 has no UFIBER size
  ok('CN-code CN-A12-7M (pink) → UF2770 #1200', sku('CN-A12-7M') === 'UF2770');
  ok('CN-code CN-A12-1.5M → UF2715, Ø3–5 vs Ø3.5–5 flagged', sku('CN-A12-1.5M') === 'UF2715' && X('CN-A12-1.5M').notes.some(n => /Ø3–5/.test(n)));
  ok('CN-code Ø9 pink → UFIBER Ø7 #1200 (covers Ø10–20)', sku('CN-A12-9M') === 'UF2770' && X('CN-A12-9M').status === 'close');
  ok('CN-code Ø9 blue → Ø7 #800 plus Ø11 #800 for Ø14–18', sku('CN-A33-9M') === 'UF2570' && X('CN-A33-9M').alts.some(a => a.sku === 'UF2511'), X('CN-A33-9M').alts);
  ok('CN-code blue Ø11 → Ø11 #800, a direct match', sku('CN-A33-11M') === 'UF2511' && X('CN-A33-11M').status === 'direct', [sku('CN-A33-11M'), X('CN-A33-11M').status]);
  ok('CN-code blue cross-hole is the same as A-code blue: UF2550, direct', sku('CN-A33-5M') === 'UF2550' && sku('CN-A33-5M') === sku('CH-A33-5M') && X('CN-A33-5M').status === 'direct');
  ok('CN-code pink A12 is the same as A-code A12', sku('CN-A12-5M') === sku('CH-A12-5M'));
  // CN-code micro-hole, stones, others
  ok('CB31R-S1.5 → Ø1.5 point #1200, CB31B-S2.5 → Ø2.5 point #800', sku('CB31R-S1.5') === 'UF3715' && sku('CB31B-S2.5') === 'UF3525', [sku('CB31R-S1.5'), sku('CB31B-S2.5')]);
  ok('CN-code oil stones → UFIBER Ø3 diamond stone by grit (#800, #400, #220→#200)', sku('CN-PB-3B') === 'UF9430' && sku('CN-PO-3B') === 'UF9230' && sku('CN-PM-3B') === 'UF9130', [sku('CN-PB-3B'), sku('CN-PO-3B'), sku('CN-PM-3B')]);
  ok('CN-code ball hone has no UFIBER equivalent', X('BD-10M').status === 'none');
  ok('CB31M-01550 → UF1815 (M = #2000)', sku('CB31M-01550') === 'UF1815' && X('CB31M-01550').status === 'direct');
  ok('unknown code is reported, not guessed', X('ZZ-123').status === 'unknown' && !X('ZZ-123').uf);
  // finding codes in a customer's text
  const found = E.xFind('Hi, we use A21-CB25M and CH-A33-7M on 4140, also CN-A12-5M. A floating holder and a stone are on the bench. Ø25 brush, S25M sleeve.');
  ok('codes in an email are found, words are not', JSON.stringify(found) === JSON.stringify(['A21-CB25M', 'CH-A33-7M', 'CN-A12-5M', 'S25M']), found);
  ok('a plain size or grade is not taken for a code', E.xFind('Ø25 brush, 1.4301, #1000, 6000 rpm, M6x1').length === 0);
  ok('the compact form carries the SKU for the AI', E.xCompact(X('CN-CB25MS')).ufiber_sku === 'UF1725');
}


/* ---- wheel and side brushes → UFIBER radial ceramic fiber disc (NOGA, 31-Oct-2026) (1.6.19) ---- */
{
  const X = (c) => E.xConvert(E.xParse(c));
  const w = X('W-A11-50');
  ok('A-code wheel W-A11-50 → Ø30 radial disc, red → nearest disc grit #1000 (UF7630)', w.uf?.sku === 'UF7630' && w.uf.family === 'disc' && w.status === 'close', w.uf);
  ok('and it comes with the UF7030 clamping shank and the 9,000 RPM limit', w.holders.some(h => h.sku === 'UF7030') && w.notes.some(n => /never above 9,000/.test(n)));
  ok('CN-code side brush SD-25M → Ø25 disc #400 (UF7325), #200 offered', X('SD-25M').uf?.sku === 'UF7325' && X('SD-25M').alts.some(a => a.sku === 'UF7225'), X('SD-25M'));
  ok('SD-20M → Ø19 (nearest disc not larger)', X('SD-20M').uf?.sku === 'UF7319', X('SD-20M').uf?.sku);
  ok('SD-60M → Ø30, flagged as smaller reach', X('SD-60M').uf?.dia === 30 && X('SD-60M').notes.some(n => /reaches less far/.test(n)));
  ok('side-brush codes are found in an email, a CN-code PI number is not', JSON.stringify(E.xFind('We run SD-30M on the threads. Ref PI SD025-04213A.')) === JSON.stringify(['SD-30M']), E.xFind('We run SD-30M on the threads. Ref PI SD025-04213A.'));
  const st = E.newState(); Object.assign(st, { task: 'deburr_mill', feature: 'groove', material: 'steel', override: { family: 'disc', grit: 400, dia: 25 } });
  ok('the full setup keeps the converted disc size', E.recommend(st).sku === 'UF7325', E.recommend(st).sku);
}


/* ---- the "Pick it" panel: every combination it offers builds a real code that converts (1.6.20) ---- */
{
  const res = vm.runInContext(`(() => { const out = [];
    for (const [brand, B] of Object.entries(XPICK)) for (const [kind] of B.kinds) for (const dia of B.dias[kind]) for (const color of (B.cols[kind].length ? B.cols[kind] : [null])) {
      const code = xCodeFromPick({ brand, kind, dia, color }); const o = xConvert(xParse(code));
      out.push({ code, brand: o.p.brand, kind: o.p.kind, sku: o.uf && o.uf.sku, status: o.status }); }
    return out; })()`, ctx);
  const bad = res.filter(r => !r.sku || r.status === 'unknown' || r.kind === 'unknown');
  ok(`all ${res.length} picker combinations convert to a UFIBER item`, !bad.length, bad);
  const by = Object.fromEntries(res.map(r => [r.code, r]));
  ok('CN-code picks build CN-code codes', by['CN-CB25MS']?.sku === 'UF1725' && by['CN-A33-5M']?.sku === 'UF2550' && by['CB31R-S1.5']?.sku === 'UF3715' && by['SD-25M']?.sku === 'UF7325', ['CN-CB25MS', 'CN-A33-5M', 'CB31R-S1.5', 'SD-25M'].map(c => by[c]));
  ok('micro-hole Ø1 is written as S1.0, as on the CN-code label', !!by['CB31B-S1.0']);
}


/* ---- no competitor brand or maker name anywhere in the shipped app (NOGA, 31-Oct-2026) (1.6.21) ---- */
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app', 'ufiber-guide.html'), 'utf8');
  // names kept encoded so that this repository does not spell them out either
  const names = ['WEVCRUM=', 'VkVZRVI=', 'U09XQQ==', 'TUlTVU1J', 'S0VNRVQ=', 'VkVZRVJUT09M'].map(x => Buffer.from(x, 'base64').toString());
  const hits = names.filter(n => new RegExp(n, 'i').test(html));
  ok('the shipped app names no competitor or maker', !hits.length, hits);
  const o = E.xConvert(E.xParse(names[0] + ' A21-CB25M'));
  ok('a code typed with a brand in front still converts', o.uf?.sku === 'UF1625', o.uf);
  ok('and nothing in the result names a brand', !names.some(n => new RegExp(n, 'i').test(JSON.stringify(E.xCompact(o)))));
}


/* ---- CB-codes: same brushes as UFIBER, same colour letters (maker's price list, 18-May-2026) (1.6.24) ---- */
{
  const sku = (c) => E.xConvert(E.xParse(c))?.uf?.sku;
  const X = (c) => E.xConvert(E.xParse(c));
  const want = { 'CB31A-01550': 'UF1015', 'CB31A-00630': 'UF1006', 'CB31W-02575': 'UF1625', 'CB31B-04075': 'UF1540', 'CB31G-06075': 'UF1160', 'CB31R-10075': 'UF1700',
    'CB31A-M-07050': 'UF2070', 'CB31A-M-05050': 'UF2050', 'CB31A-M-03050': 'UF2030', 'CB31A-M-01550': 'UF2015', 'CB31P-M-07050': 'UF2270',
    'CBRA-0520-3': 'UF4050', 'CBRA-0520-3-A45': 'UF6050', 'CB31G-S-010020': 'UF3110' };
  const bad = Object.entries(want).filter(([c, w]) => sku(c) !== w).map(([c, w]) => [c, sku(c), w]);
  ok('every price-list code maps to the same UFIBER size and grit', !bad.length, bad);
  ok('and they are direct replacements', Object.keys(want).every(c => X(c).status === 'direct'), Object.keys(want).map(c => [c, X(c).status]));
  ok('an Ø8 cup brush has no UFIBER size: Ø6, marked close', sku('CB31W-00830') === 'UF1606' && X('CB31W-00830').status === 'close');
  ok('a #6000 Ø11 cross-hole is flagged (Ø11 only #600–#1000)', sku('CB31A-M-11050') === 'UF2611' && X('CB31A-M-11050').status === 'close');
  ok('price-list codes are found in an email', JSON.stringify(E.xFind('Please quote CB31W-02575 x10, CB31A-M-05050 x5 and CBRA-0520-3-A45.')) === JSON.stringify(['CB31W-02575', 'CB31A-M-05050', 'CBRA-0520-3-A45']), E.xFind('Please quote CB31W-02575 x10, CB31A-M-05050 x5 and CBRA-0520-3-A45.'));
  ok('the micro-hole CN-style code is not mistaken for a CB point brush', E.xParse('CB31R-S1.5').brand === 'cn');
}


/* ---- short share links (1.6.26) ---- */
{
  const ch = Object.assign(E.newState(), { task: 'crosshole', feature: 'cross', material: 'plastic', burr: 'heavy', burrMm: 0.3, dims: { main: 3.96, cross: 3.05 } });
  ch.machine = Object.assign(ch.machine, { type: 'mc', maxRpm: 10000, iface: 'BT40' });
  const tok = E.SHARE.encode(ch);
  ok('a cross-hole setup becomes a short readable token', tok === '2_ch_cr_pl_h0p3_M3p96C3p05_mcR10000B4', tok);
  const back = E.SHARE.decode(tok);
  ok('and opens the same setup', back.task === 'crosshole' && back.material === 'plastic' && back.burr === 'heavy' && back.burrMm === 0.3 && back.dims.main === 3.96 && back.dims.cross === 3.05 && back.machine.maxRpm === 10000 && back.machine.iface === 'BT40' && back.machine.coolant === true, back);
  ok('the short token gives the same tool', E.recommend(back).sku === E.recommend(ch).sku);
  const al = Object.assign(E.newState(), { task: 'marks', feature: 'groove', material: 'aluminum', sub: 'cast', dims: { groove: 2.9, ra: 0.29 } });
  al.machine.uneven = true; al.machine.coolant = false;
  const b2 = E.SHARE.decode(E.SHARE.encode(al));
  ok('sub-type, groove, Ra and machine flags survive', b2.sub === 'cast' && b2.dims.groove === 2.9 && b2.dims.ra === 0.29 && b2.machine.uneven && b2.machine.coolant === false && b2.burr === 'light', [E.SHARE.encode(al), b2]);
  ok('only link-safe characters', /^[A-Za-z0-9\-_]+$/.test(E.SHARE.encode(al)));
  const old = 'eyJ0IjoiY3Jvc3Nob2xlIiwiZiI6ImNyb3NzIiwibSI6InBsYXN0aWMiLCJiIjoibWVkaXVtIiwiZCI6eyJ3aWR0aCI6MC4zLCJtYWluIjozLjk2LCJjcm9zcyI6My4wNX0sImMiOnsidHlwZSI6Im1jIiwibWF4UnBtIjoxMDAwMCwiaWZhY2UiOiJCVDQwIiwiY29vbGFudCI6dHJ1ZSwidW5ldmVuIjpmYWxzZX0sInciOmZhbHNlfQ';
  ok('old long links still open', E.SHARE.decode(old)?.dims?.main === 3.96);
  // grades, a competitor code and overrides used to force the 200-character base64 form (1.6.35)
  const ti = Object.assign(E.newState(), { task: 'crosshole', feature: 'cross', material: 'titanium', burr: 'medium', grades: ['Ti6Al4V'], dims: { main: 4.6, ra: 0.4 } });
  const tt = E.SHARE.encode(ti);
  ok('a setup with a grade stays a short link', tt === '2_ch_cr_ti_m_M4p6A0p4_mc_gTi6Al4V', tt);
  eq('and the grade comes back', E.SHARE.decode(tt).grades, ['Ti6Al4V']);
  const ov = Object.assign(E.newState(), { task: 'crosshole', feature: 'cross', material: 'aluminum', sub: 'wrought', grades: ['AW-5083', 'EN AW-7075'], fromX: 'A11-CB_05M', sfRow: 22, override: { grit: 200, dia: 1.5, family: 'crosshole' }, dims: { main: 4.6 } });
  const ot = E.SHARE.encode(ov), ob = E.SHARE.decode(ot);
  ok('grades with dashes and spaces, a competitor code, a NOGA row and overrides stay short and link-safe', /^2_/.test(ot) && ot.length < 110 && /^[A-Za-z0-9\-_]+$/.test(ot), ot);
  ok('they all come back unchanged', JSON.stringify(ob.grades) === JSON.stringify(E.cleanGrades(['AW-5083', 'EN AW-7075'])) && ob.fromX === 'A11-CB_05M' && ob.sfRow === 22 && ob.override.grit === 200 && ob.override.dia === 1.5 && ob.override.family === 'crosshole', ob);
  ok('the short link gives the same tool as the setup', E.recommend(ob).sku === E.recommend(ov).sku);
  const userLink = 'eyJ0IjoiY3Jvc3Nob2xlIiwiZiI6ImNyb3NzIiwibSI6InRpdGFuaXVtIiwiYiI6Im1lZGl1bSIsImQiOnsicmEiOjAuNCwibWFpbiI6NC42fSwiYyI6eyJ0eXBlIjoiaGFuZCIsIm1heFJwbSI6bnVsbCwiaWZhY2UiOm51bGwsImNvb2xhbnQiOnRydWUsInVuZXZlbiI6ZmFsc2V9LCJnIjpbIlRpNkFsNFYiXX0';
  const ul = E.SHARE.decode(userLink), ut = E.SHARE.encode(ul);
  ok('the long Ti6Al4V link from 5-Nov still opens and is re-shared short', ul.dims.main === 4.6 && /^2_ch_cr_ti_m_/.test(ut) && ut.length < 40 && E.SHARE.decode(ut).grades[0] === 'Ti6Al4V', ut);
  ok('a burr range counts by its upper value', E.parseText('Case 1: approximate burr thickness at the root? Estimated to be approximately 0.1–0.3 mm.').burrMm === 0.3);
}


/* ---- a burr-sized "width" does not size a surface brush (1.6.27) ---- */
{
  const st = E.SHARE.decode('2_dm_ed_pl_l_W0p3_mc');
  const R = E.recommend(st);
  ok('a 0.3 mm width is ignored, not turned into a Ø6 brush', R.dia !== 6 && R.notes.some(n => /width of 0.3 mm was ignored/.test(n)) && R.conf.level !== 'high', [R.dia, R.conf]);
  const R2 = E.recommend(E.SHARE.decode('2_dd_ho_pl_l_W28H6p76_mcR8000B4'));
  ok('a 28 mm band of holes still gives Ø60', R2.dia === 60, R2.dia);
}


/* ---- a reply on top of a multi-case email (1.6.28) ---- */
{
  const mail = `Subject: Re: PTSC-MCAM trials\n\nDear Sagi\n\nPls find below answers in Green from customer.\n\n1.\t\n\tIs "NPP" natural polypropylene?\n\n*\t\n\tYes, Natural Polypropylene\n\n2.\t\n\tMachine maximum spindle speed (rpm)?\n\n*\t\n\t10,000 RPM maximum.\n\n3.\t\n\tCase 1: approximate burr thickness at the root?\n\n*\t\n\tNo profile measurement has been performed. Estimated to be approximately 0.1–0.3 mm.\n\n4.\t\n\tCase 2: which surface needs the lay (groove bottom, groove walls or the face around it), and the current Ra?\n\n*\t\n\tBottom groove, current about Ra.29\n\nRgds\nNonGG\n________________________________\n\nFrom: Sagi Elkayam\nSubject: RE: PTSC-MCAM\n\n1.\tIs "NPP" natural polypropylene?\n\nFrom: NonGG\n\nCase 1.\n\nPart Name : 15-430509-00 Adapter, APT, Chemical, 1/4" Port (Fitting)\n\nMaterial : NPP\n\nProblem is : Burr inside at cross hole.\n\nCase 2\n\nPart Name : Membrane family\n\nMaterial : PET-P\n\nProblem is : Lay pattern direction and Roughness\n\nNotes:\nCustomer will be using our ceramic brushes on BT40 spindle machines\n\nRgds\nNonGG`;
  const sp = E.splitJobs(mail);
  ok('questions about a case in the reply are not new cases', sp && sp.jobs.length === 2 && /Adapter/.test(sp.jobs[0].label) && /Membrane/.test(sp.jobs[1].label), sp && sp.jobs.map(j => j.label));
  const j1 = E.jobText(sp, 1), j2 = E.jobText(sp, 2);
  ok('each case takes its own answers from the reply', /0\.1–0\.3 mm/.test(j1) && !/Bottom groove/.test(j1) && /Bottom groove/.test(j2) && !/0\.1–0\.3/.test(j2), [j1.length, j2.length]);
  ok('answers about no case go to both', /10,000 RPM/.test(j1) && /10,000 RPM/.test(j2) && /BT40/.test(j1));
  const p1 = E.parseText(j1);
  ok('Case 1 from the reply: PP cross hole with a 0.3 mm (heavy) burr', p1.material === 'plastic' && p1.task === 'crosshole' && p1.burrMm === 0.3 && p1.burr === 'heavy', p1);
  const g = E.newState(); Object.assign(g, { task: 'marks', feature: 'groove', material: 'plastic', dims: { width: 0.3 } });
  const R = E.recommend(g);
  ok('a groove without its width says so, and a 0.3 "width" is not taken for it', R.warnings.some(w => /Groove width needed/.test(w.t)) && R.family !== 'disc', [R.family, R.warnings.map(w => w.t)]);
}

/* ---- a cross-hole job marked "by hand" keeps the brush that fits the bore (1.6.30) ---- */
{
  const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'titanium', burr: 'medium', dims: { main: 4.6, ra: 0.4 } });
  st.machine.type = 'hand';
  const R = E.recommend(st);
  ok('a Ø4.6 bore by hand still gets the Ø1.5 cross-hole brush, not a Ø5 end brush', R.family === 'crosshole' && R.dia === 1.5, [R.family, R.dia]);
  ok('it says cross-hole brushes run on a machine', R.warnings.some(w => /run on a machine, not by hand/.test(w.t)), R.warnings.map(w => w.t));
  ok('no E-Pack is offered as the drive for a cross-hole brush', !R.holders.some(h => h.sku === 'UF9999'), R.holders);
  ok('the setup is not high confidence', R.conf.level !== 'high', R.conf);
  ok('a hand-held point brush is offered as the alternative', R.alts.some(a => a.ov && a.ov.family === 'point'), R.alts.map(a => a.label));
  st.override = { family: 'point' };
  const P = E.recommend(st);
  ok('choosing that alternative gives a point brush on the E-Pack', P.family === 'point' && P.holders.some(h => h.sku === 'UF9999'), [P.family, P.holders]);
  st.override = {}; st.machine.type = 'mc';
  const M = E.recommend(st);
  ok('on a machining centre: UF2315 Ø1.5 #400 for Ti6Al4V with a medium burr', M.sku === 'UF2315' && !M.warnings.some(w => /not by hand/.test(w.t)), [M.sku, M.warnings.map(w => w.t)]);
}

/* ---- a signature banner is not the customer's machine (1.6.30) ---- */
{
  const spec = vm.runInContext('typeof extractionSpec === "function" ? extractionSpec() : ""', ctx);
  ok('Claude is told not to take the machine from signatures, banners or tool pictures', /MACHINE:/.test(spec) && /signatures and banners/.test(spec) && /never guess/.test(spec), spec.length);
  ok('Claude is told not to guess the burr size', /never guess "medium"/.test(spec), spec.length);
  ok('Claude is told a counted diameter ("6 x Ø3.6") is the cross hole, not the main bore', /a count in front of a diameter marks the cross holes, never the main bore/.test(spec));
  ok('Claude is told an H8 width is a slot, not a hole', /"2 H8"/.test(spec) && /slotW/.test(spec));
  const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'titanium', dims: { main: 4.6 } });
  const R = E.recommend(st);
  ok('a titanium cross hole with no burr size given starts at #400 (UF2315)', R.grit.grit === 400 && R.sku === 'UF2315', [R.grit.grit, R.sku]);
  st.burr = 'medium';
  const Rm = E.recommend(st);
  ok('titanium with a medium burr starts at #400, not #200 (Sagi, 1.6.33)', Rm.grit.grit === 400 && Rm.sku === 'UF2315', [Rm.grit.grit, Rm.sku]);
  ok('#200 is offered as the second option', Rm.alts.some(a => /Second option — #200/.test(a.label) && a.ov && a.ov.grit === 200), Rm.alts.map(a => a.label));
  st.burr = 'heavy';
  const Rh = E.recommend(st);
  ok('a heavy burr in titanium also starts at #400 with #200 second (Sagi, 1.6.34)', Rh.grit.grit === 400 && Rh.alts.some(a => /Second option — #200/.test(a.label)), [Rh.grit.grit, Rh.alts.map(a => a.label)]);
  st.burr = 'light';
  const Rl = E.recommend(st);
  ok('a light burr in titanium is #400 without the "second option" rule', Rl.grit.grit === 400 && !Rl.alts.some(a => /Second option/.test(a.label)), Rl.alts.map(a => a.label));
}

/* ---- nickel alloys run a surface brush at NOGA's cutting speed, not the catalogue window (Sagi, 1.6.36) ----
   Titan Waspaloy shield, Ø40 #400 on a VMC: the guide said 2,900 RPM (~364 m/min) against NOGA's
   25–55 m/min for hardened Ni alloys. CoCr and stainless keep the window; trials worked there. */
{
  const job = (t, extra = {}) => { const st = Object.assign(E.newState(), E.parseText(t), extra); return E.recommend(st); };
  const Rw = job('Deburr the face of a Waspaloy 40 HRC shield ring on a VMC');
  eq('Waspaloy face: Ø40 #400 surface brush', [Rw.sku, Rw.dia], ['UF1340', 40]);
  eq('Waspaloy face: speed from NOGA\'s cutting speed', [Rw.params.rpm, Rw.params.rpmLo, Rw.params.rpmHi], [200, 200, 440]);
  ok('Waspaloy face: the catalogue maximum stays the ceiling', Rw.params.rpmMax === 3600, Rw.params.rpmMax);
  ok('Waspaloy face: the reason is shown, not filtered out', Rw.dataChecks.some(c => /Nickel-based alloy/.test(c)), Rw.dataChecks);
  ok('Waspaloy face: "why" names the cutting speed', Rw.why.some(w => /25–55 m\/min/.test(w.d)), Rw.why.map(w => w.d));
  const Ri = job('Deburr the face of an Inconel 718 part on a VMC', { machine: { type: 'mc', maxRpm: 2000, iface: null, coolant: true, uneven: false } });
  ok('Inconel: a 2,000 RPM spindle does not push the brush to a bigger size', Ri.dia === 40 && !Ri.notes.some(n => /Switched to/.test(n)), [Ri.dia, Ri.notes]);
  const Rc = job('Deburr the face of a CoCr part on a VMC');
  eq('CoCr keeps the catalogue window (case 89)', [Rc.params.rpmLo, Rc.params.rpmHi], [2700, 3600]);
  const Rs = job('Deburr the face of a 304 stainless plate on a VMC');
  eq('stainless keeps the catalogue window', [Rs.params.rpmLo, Rs.params.rpmHi], [2700, 3600]);
}

/* ---- a surface brush size picked in the link explains itself (1.6.37) ---- */
{
  const R = E.recommend(E.SHARE.decode('2_dd_ho_pl_l_W28H6p76_mcR8000B4_D25_G2000'));
  const why = R.why.find(w => w.t === 'Why Ø25');
  ok('picked Ø25 says it was chosen, not the width rule', why && /chosen for this job/.test(why.d) && /overlapping passes/.test(why.d) && !/rounds up/.test(why.d), why);
  const R2 = E.recommend(E.SHARE.decode('2_dd_ho_pl_l_W28H6p76_mcR8000B4'));
  ok('rule-picked size keeps the width rule text', R2.why.some(w => /× 1\.5 rounds up/.test(w.d)), R2.why.map(w => w.d));
}

/* ---- a 42CrMo4 sprocket face, Ø70, Ra 0.08 (NOGA B.V., Nov-2026) (1.6.38) ---- */
{
  const R = E.recommend(E.SHARE.decode('2_po_fa_cs-t__W70A0p08D70_la_g42CrMo4'));
  ok('a 70 mm face never says it is wider than one Ø100 pass', !R.notes.some(n => /wider than one Ø100/.test(n)), R.notes);
  ok('Ø100 on a 70 mm face does not ask for a 105–140 mm brush', !R.notes.some(n => /105.140 mm wide/.test(n)), R.notes);
  ok('Ø100 on a 70 mm face warns that the fibers reach past the edge', R.dia === 100 && R.notes.some(n => /reach about 15 mm past each edge/.test(n)), [R.dia, R.notes]);
  eq('42CrMo4 (Q&T low-alloy row) is "Wet preferred", not "Air or wet"', R.params.coolant, 'Wet preferred');
  ok('Ra 0.08 gets the starting-surface note with the whole sequence', R.notes.some(n => /Ra 0\.08 µm is a fine target/.test(n) && /#400 → #800 → #1200/.test(n)), R.notes);
  ok('a polishing job does not say "if burrs remain" in "why"', !R.why.some(w => /burrs remain|burrs lying/.test(w.d)), R.why.map(w => w.d));
  ok('a polishing job\'s grit alternatives do not talk about burrs', !R.alts.some(a => /burr/i.test(a.note || '')), R.alts.map(a => a.note));
  const R25 = E.recommend(E.SHARE.decode('2_po_fa_cs-t__W70A0p08D70_la_g42CrMo4_D25'));
  ok('Ø25 on a 70 mm face: Ø100 would cover it in one path, so no 105–140 mm ask', R25.notes.some(n => /Ø100 would cover a 70 mm area in one path/.test(n)) && !R25.notes.some(n => /105.140/.test(n)), R25.notes);
  eq('Ø25 keeps the catalogue window for 42CrMo4', [R25.params.rpmLo, R25.params.rpmHi, R25.sku], [5000, 6000, 'UF1325']);
  const Rw = E.recommend(E.SHARE.decode('2_po_fa_cs-t__W150A0p08_la_g42CrMo4'));
  ok('a 150 mm face: no brush covers it in one path', Rw.notes.some(n => /No surface brush covers a 150 mm area in one path/.test(n)), Rw.notes);
  ok('Ø100 on a 70 mm face: one path, not parallel passes', R.steps.some(t => /one path covers it/.test(t)) && !R.steps.some(t => /parallel passes/.test(t)), R.steps);
  const Rs = E.recommend(E.SHARE.decode('2_dd_ho_pl_l_W28H6p76_mcR8000B4'));
  ok('an ordinary hole-band job gets no overhang note', !Rs.notes.some(n => /past each edge/.test(n)), Rs.notes);
}

/* ---- 15-5 PH cross hole, MSC (Nov-2026) (1.6.41): ".500" hole", "Cross hole is 1.625" deep" ---- */
{
  const mail = `I have a customer with an application to use on of your products.

Material 15-5 Ph

Deburring a cross hole

.500" hole

Cross hole is 1.625" deep

Steven W. Smith II
Metal Working Specialist, Houston
Direct:  346-224-3238`;
  const p = E.parseText(mail);
  eq('15-5 PH is martensitic stainless, not Inconel 625 out of "1.625"', [p.material, p.sub], ['stainless', 'mart']);
  ok('.500" is a 12.7 mm bore, not a 12.7 m one', p.dims && p.dims.main === 12.7, p.dims);
  ok('1.625" deep is the depth, not a hole size', p.dims && Math.abs(p.dims.depth - 41.275) < 0.01 && p.dims.cross == null, p.dims);
  eq('a decimal is not a grade: 2.718 in is not Inconel 718', E.parseText('cross hole 0.25" in 2.718" bore, 17-4 PH').material, 'stainless');
  eq('a material number still counts: 1.4301', E.parseText('cross hole in 1.4301, Ø6 bore').material, 'stainless');
  eq('Inconel 625 named in words is still Inconel', E.parseText('cross hole in Inconel 625, Ø6 bore').material, 'hrsa');
  // the AI reading put the depth in twice: 41.3 as the depth and 1.625 (inches, unconverted) as the cross hole
  const run = (code) => vm.runInContext(code, ctx);
  run('APP.ws = null; APP.smart = APP.smart || {}; APP.parsed = null;');
  run(`applyExtraction({ task: 'crosshole', material: 'stainless', sub: 'mart', grades: ['15-5 PH'], dims: { main: 12.7, cross: 1.625, depth: 41.3 }, machine: { type: 'mc' } }, null)`);
  const d = run('APP.ws.dims');
  ok('an AI reading that echoes the depth as the cross hole keeps only the depth', d.main === 12.7 && d.depth === 41.3 && d.cross == null, d);
  const old = E.SHARE.decode('2_ch_cr_ss-m_l_C1p625M12p7D41p3_mc_g15-2d5-20PH');
  ok('an old link with the echoed depth opens without the Ø1.625 cross hole', old.dims.cross == null && old.dims.main === 12.7 && old.dims.depth === 41.3, old.dims);
  const R = E.recommend(old);
  eq('it still recommends the Ø7 #400 cross-hole brush', R.sku, 'UF2370');
  ok('no "main bore is three times the cross hole" warning from a depth', !R.warnings.some(w => /Check the main bore size/.test(w.t)), R.warnings.map(w => w.t));
  ok('the stroke waits for the real cross-hole size', R.params.engage.value === 'Ø + 10', R.params.engage);
  const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'stainless', sub: 'mart', dims: { main: 12.7, cross: 1.625, depth: 41.275 } });
  const Rm = E.recommend(st);
  ok('typed in by hand, the same echo is flagged, not used quietly', Rm.warnings.some(w => w.t === 'Check the cross-hole size') && !Rm.warnings.some(w => /Check the main bore size/.test(w.t)), Rm.warnings.map(w => w.t));
  const ok2 = E.SHARE.decode('2_ch_cr_ss-m_l_C3M12p7D41p3_mc');
  ok('a real cross-hole size next to a depth is kept', ok2.dims.cross === 3, ok2.dims);
  const bad = (ctx.__CASES || []).map(c => c.part).filter(t => /ï¼|Ï†|Ã|â€/.test(t));
  ok('case titles have no broken characters ("Pipesï¼ˆSUS)")', (ctx.__CASES || []).length > 50 && !bad.length, bad);
}

/* ---- SS316 pocket chamfer 0.17x45°, line marks from chamfer cutters (Dec-2026) (1.6.42):
   the guide said "groove" and gave a Ø6 surface brush; the 45° End brush did the job (NOGA-FT29) ---- */
{
  const mail = `150-200 HV, Required finish on chamfer area, Material: Stainless Steel 316
Length 8.9 mm, width inside cavity 2.54 mm
Now we are using 2 chamfer cutter roughing as well as finishing Dia2.3
We are facing horizontal and vertical line mark on chamfer of 0.17 x45.`;
  const st = E.newState(); Object.assign(st, E.parseText(mail));
  eq('line marks on a chamfer are a tool-mark job on a chamfer', [st.task, st.feature, st.material], ['marks', 'chamfer', 'stainless']);
  const R = E.recommend(st);
  eq('a chamfer gets the 45° End brush, #800 to start (NOGA stainless polish)', [R.family, R.sku], ['endAngled', 'UF6550']);
  ok('polishing speeds from NOGA\'s End Brush row, wet', R.params.rpm === 9500 && R.params.feed === 600 && /wet/i.test(R.params.coolant), R.params);
  ok('the steps run the tip along the pocket centreline', R.steps.some(s => /centreline/.test(s)), R.steps);
  const m = vm.runInContext('matchCases', ctx)(R, st, ctx.__CASES).map(c => c.id);
  ok('the tested SS316 chamfer case is listed first', m[0] === 'NOGA-FT29', m);
  eq('"after chamfering" and "chamfer cutter" are not the feature', [E.parseText('burr at hole edge after chamfering, EN4A rod').feature, E.parseText('burr on the edge left by the chamfer cutter').feature], ['hole', 'edge']);
  const link = E.SHARE.encode ? E.SHARE.encode(st) : null;
  if (link) ok('a chamfer setup survives a share link', E.SHARE.decode(link)?.feature === 'chamfer', link);
}

/* ---- Hardened shaft, burrs on the edges of 2.4 mm OD grooves, CNC lathe without live tooling (Dec-2026) (1.10.6):
   the guide said "This needs a rotating tool" and gave a point brush for inside the groove. NOGA's field trial
   ran the 45° End brush stationary in the turret, the shaft turning, and left no burr (NOGA-FT30) ---- */
{
  const st = E.newState();
  Object.assign(st, { task: 'deburr_mill', feature: 'groove', material: 'hardened', sub: 'gt55', dims: { groove: 2.4 } });
  st.machine.type = 'lathe0';
  const R = E.recommend(st);
  ok('narrow groove edges on a lathe without live tooling get the 45° End brush', R.family === 'endAngled' && /^UF6\d50$/.test(R.sku) && /EB45/.test(R.desc), [R.family, R.sku, R.desc]);
  ok('it no longer says a rotating tool is needed', !R.warnings.some(w => /needs a rotating tool/i.test(w.t)), R.warnings.map(w => w.t));
  ok('it says the brush is stationary and the table speeds do not apply', R.warnings.some(w => /Stationary brush/.test(w.t) && /do not apply/.test(w.d) && /1,200 RPM/.test(w.d)), R.warnings);
  ok('the holder is a fixed block on the turret, not a collet in a spindle', /turret/.test(R.holders[0].desc) && /not driven/.test(R.holders[0].desc), R.holders);
  ok('the steps clamp the brush in the turret and plunge on the groove', /turret/.test(R.steps[0]) && R.steps.some(s => /both edges/.test(s)), R.steps);
  ok('confidence is lowered: one field trial, no NOGA table', R.conf.level !== 'high' && R.conf.reasons.some(r => /field trial/.test(r)), R.conf);
  const m = vm.runInContext('matchCases', ctx)(R, st, ctx.__CASES).map(c => c.id);
  ok('the tested hardened-shaft groove case is listed first', m[0] === 'NOGA-FT30', m);
  // a point brush has to spin: picking it on this lathe keeps the old warning
  const P = E.recommend(Object.assign(E.newState(), st, { machine: st.machine, override: { family: 'point' } }));
  ok('a point brush on the same lathe still needs a rotating tool', P.family === 'point' && P.warnings.some(w => /needs a rotating tool/i.test(w.t)), P.warnings.map(w => w.t));
  // a cross-hole brush too
  const X = E.recommend(Object.assign(E.newState(), { task: 'crosshole', material: 'carbon', dims: { main: 8, cross: 4 }, machine: { type: 'lathe0', maxRpm: null, iface: null, coolant: true, uneven: false } }));
  ok('a cross-hole brush on a lathe without live tooling still needs a rotating tool', X.warnings.some(w => /needs a rotating tool/i.test(w.t)), [X.family, X.warnings.map(w => w.t)]);
  // on a machining centre the same groove keeps the point brush and offers the End brush for the edges
  const M = E.recommend(Object.assign(E.newState(), { task: 'deburr_mill', feature: 'groove', material: 'hardened', sub: 'gt55', dims: { groove: 2.4 } }));
  ok('on a machining centre the groove keeps its point brush', M.family === 'point' && !M.warnings.some(w => /Stationary/.test(w.t)), [M.family, M.warnings.map(w => w.t)]);
  ok('and offers the 45° End brush across the groove for the top edges', M.alts.some(a => /45° End brush across the groove/.test(a.label) && a.ov.family === 'endAngled'), M.alts.map(a => a.label));
  const A = E.recommend(Object.assign(E.newState(), { task: 'deburr_mill', feature: 'groove', material: 'hardened', sub: 'gt55', dims: { groove: 2.4 }, override: { family: 'endAngled' } }));
  ok('picking it runs the tip along the middle of the groove', A.family === 'endAngled' && A.steps.some(s => /middle of the groove/.test(s)), A.steps);
  // a stationary surface brush on the lathe is also allowed (NOGA lists lathes without milling)
  const S = E.recommend(Object.assign(E.newState(), { task: 'deburr_mill', feature: 'edge', material: 'carbon', machine: { type: 'lathe0', maxRpm: null, iface: null, coolant: true, uneven: false } }));
  ok('a surface brush on a lathe without live tooling is a stationary set-up, not a blocker', S.family === 'surface' && S.warnings.some(w => /Stationary brush/.test(w.t)), [S.family, S.warnings.map(w => w.t)]);
}

/* ---- the cross-hole CNC program: same cycle in all four dialects, limits checked before download (1.7.0) ---- */
{
  const job = (dims, cnc, machine) => { const st = E.newState(); Object.assign(st, { task: 'crosshole', feature: 'cross', material: 'stainless', sub: 'aust', dims, cnc: cnc || {} }); if (machine) st.machine.type = machine; return [E.recommend(st), st]; };
  const [R, st] = job({ main: 8, cross: 4, depth: 20 });
  ok('a cross-hole job on a machining centre gets a program', E.cncFits(R, st));
  ok('no program for a Swiss-type lathe yet', !E.cncFits(...job({ main: 8, cross: 4 }, {}, 'swiss')));
  const C = E.cncContext(R, st);
  eq('tip goes 5 mm past each side of the cross hole', [C.far, C.near], [27, 13]);
  eq('nothing missing and nothing wrong for a normal job', [C.need, C.errs], [[], []]);
  eq('overall length of the Ø5 #800 brush', C.L, 130);
  const prog = k => { C.M.ctrl = k; return E.cncProgram(C); };
  const f = prog('FANUC'), s = prog('SINUMERIK'), o = prog('OKUMA'), m = prog('MAZAK');
  ok('FANUC: inserts stopped, CW then CCW, stops before leaving, M99', /G01 Z#120 F#106[\s\S]*M03 S#103[\s\S]*M05[\s\S]*M04 S#103[\s\S]*M05[\s\S]*G01 Z1\. F#106[\s\S]*M99/.test(f));
  ok('SINUMERIK: local DEF variables (no R-parameters), WHILE loops and RET', /UF_STROKES = 2 /.test(s) && (s.match(/WHILE UF_I < UF_STROKES/g) || []).length === 2 && /RET$/.test(s)
    && /^DEF REAL UF_DEPTH, /m.test(s) && !/^[^;]*\bR\d+\b/m.test(s.split('\n').filter(l => !/MSG\(/.test(l)).join('\n')));
  ok('SINUMERIK: every DEF comes before the first block', (() => { const L = s.split('\n').map(l => l.replace(/;.*/, '').trim()).filter(Boolean); const d = L.findIndex(l => !/^DEF /.test(l)); return d > 0 && L.slice(d).every(l => !/^DEF /.test(l)); })());
  ok('OKUMA: VC-vars, label loops and RTS', /IF \[VC130 LT VC105\] NLP1/.test(o) && /IF \[VC130 LT VC105\] NLP2/.test(o) && /RTS$/.test(o));
  ok('MAZAK says EIA mode', /EIA mode, not MAZATROL/.test(m));
  ok('no comment in any dialect nests brackets', [f, m, o].every(t => t.split('\n').every(l => !/\([^)]*\(/.test(l))));
  ok('the program carries the RPM and feed of the setup', f.includes(`#103 = ${R.params.rpm} `) && f.includes(`#104 = ${R.params.feed}.`));
  eq('a missing depth asks for it instead of guessing', E.cncContext(...job({ main: 8, cross: 4 })).need, ['depth']);
  { const C = E.cncContext(...job({ main: 8, cross: 4, depth: 5 }));
    ok('a cross hole 3 mm below the entrance: the stroke turns back 2 mm inside the bore', C.top && C.near === 2 && C.far === 12 && !C.errs.length, [C.near, C.errs]);
    ok('the program says so', /stroke turns back 2 mm inside the bore/.test(E.cncProgram(C))); }
  { const C = E.cncContext(...job({ main: 10, cross: 5, depth: 160 }));
    ok('a cross hole deeper than the brush reaches: a long-holder warning, not a refusal', C.holder && C.holder.entry === Math.ceil(C.far - (C.L - 30)) && C.holder.nose === 9 && !C.errs.length, [C.holder, C.errs]);
    const f = E.cncProgram(C); ok('the program allows exactly that much holder in the bore, and says so', /#125 = /.test(f) && /#111 - #114 \+ #125/.test(f) && /LONG HOLDER NEEDED/.test(f)); }
  ok('too narrow for a holder to follow the shank: refused', E.cncContext(...job({ main: 4, cross: 2, depth: 150 })).errs.some(e => /too narrow for a holder/.test(e)));
  ok('a cross hole that starts less than 2 mm below the entrance is refused', E.cncContext(...job({ main: 8, cross: 4, depth: 3.5 })).errs.some(e => /below the bore entrance/.test(e)));
  ok('a cross hole as big as the main bore is refused', E.cncContext(...job({ main: 8, cross: 8, depth: 20 })).errs.some(e => /smaller than the main bore/.test(e)));
  ok('a blind bore with the bottom at the cross hole is refused', E.cncContext(...job({ main: 8, cross: 4, depth: 20 }, { blind: true, bottom: 22.5 })).errs.some(e => /bore bottom/.test(e)));
  { const C = E.cncContext(...job({ main: 8, cross: 4, depth: 20 }, { blind: true, bottom: 26 }));
    ok('a blind bottom close to the cross hole: the stroke ends 1 mm above it (NOGA, FT24)', C.short && C.far === 25 && !C.errs.length && C.near === 13);
    ok('the program says so', /stroke ends 1 mm above the bottom/.test(E.cncProgram(C))); }
  {
    const [R2, st2] = job({ main: 8, cross: 4, depth: 20 });
    const c0 = E.cncContext(R2, st2);
    eq('speed and feed come from the speeds calculator', [c0.rpm, c0.feed, c0.own], [R2.params.rpm, R2.params.feed, false]);
    st2.cnc.main = 9; const c1 = E.cncContext(R2, st2);
    ok('a different main bore re-runs the calculator for that bore', c1.rec.src === 'bore' && c1.rpm > 0, c1.rec);
    st2.cnc.main = 8; st2.cnc.rpm = 6000; st2.cnc.feed = 280; const c2 = E.cncContext(R2, st2), f2 = E.cncProgram(c2);
    ok('the customer can override speed and feed, and the program says so', c2.own && f2.includes('#103 = 6000 ') && f2.includes('#104 = 280.') && /Customer values: 6000 RPM[\s\S]*calculator gave 9300 RPM/.test(f2), f2.slice(0, 600));
    st2.cnc.rpm = 15000; ok('an override above the brush maximum is refused', E.cncContext(R2, st2).errs.some(e => /maximum of this brush/.test(e)));
  }
  ok('a hole beyond the brush reach is refused', E.cncContext(...job({ main: 8, cross: 4, depth: 98 })).errs.some(e => /grip/.test(e)));
}

/* ---- the CNC program tab (1.8.0): the brush and numbers are the Guide's own ---- */
{
  E.APP.view = 'cnc'; E.APP.cnc = null; E.APP.rec = null; E.APP.ws = null;
  const T = E.cncTabState(); const st = T.st;
  eq('CNC tab: starts as a cross-hole job on a machining center', [st.task, st.machine.type], ['crosshole', 'mc']);
  ok('CNC tab: no bore yet → asks for it, no program', /Start with the main-bore diameter/.test(E.cncTabInner()) && /cnc-how/.test(E.cncTabInner()) && !/cncCode/.test(E.cncTabInner()));
  st.material = 'stainless'; st.sub = 'aust'; st.sfRow = 14; st.dims.main = 8; st.cnc.main = 8; st.cnc.cross = 3; st.cnc.depth = 20;
  const h = E.cncTabInner(), R = E.recommend(st);
  ok('CNC tab: Ø8 stainless → UF2550 and a program', /UF2550/.test(h) && /id="cncCode"/.test(h), R.sku);
  ok('CNC tab: program carries the Guide speed and feed (9300 / F250: Ø8 is mid-range of the Ø5 catalogue 7–9 mm)', /#103 = 9300/.test(h) && /#104 = 250\./.test(h));
  st.dims.main = 25; st.cnc.main = 25;
  // above Ø20 (Sagi, 19-Dec-2026): the surface brush on a shank, as the app recommends, with an orbit when it leaves room
  { const h25 = E.cncTabInner(), C = E.cncContext(E.recommend(st), st);
    ok('CNC tab: Ø25 bore → Ø15 surface brush on the UF5001 shank and a program', /UF1715/.test(h25) && /UF5001/.test(h25) && /id="cncCode"/.test(h25), C.R.sku);
    // checked against the real tests (Sagi, 19-Dec): XEBEC's CH-A34-15 runs Ø15 in Ø20–25 bores on the axis
    eq('CNC tab: Ø15 in Ø25 strokes on the axis, like XEBEC CH-A34-15 (Ø20–25 bores)', [C.orbit, /G02/.test(h25)], [0, false]); }
  st.cnc.orbit = 3;
  { const C = E.cncContext(E.recommend(st), st), code = E.cncProgram(C);
    eq('CNC: a customer orbit of 3 mm → 2 helical turns per 13 mm stroke', [C.orbit, C.turns, C.far - C.near], [3, 2, 13]);
    ok('CNC program: the orbit is a helical G02 (CW) / G03 (CCW) around the axis', /G02 X0 Y0 Z#122 I-#115/.test(code) && /G03 X0 Y0 Z-#122 I-#115/.test(code)); }
  st.cnc.orbit = null;
  st.dims.main = 30; st.cnc.main = 30; st.override = {};
  { const h30 = E.cncTabInner(), C = E.cncContext(E.recommend(st), st);
    ok('CNC tab: Ø30 bore → Ø25 recommended, Ø15 offered', /data-cncdia="25"[^>]*aria-pressed="true"/.test(h30) && /data-cncdia="15"/.test(h30), C.R.dia);
    eq('CNC tab: Ø25 in Ø30 → on the axis (XEBEC CH-A34-25 covers Ø30–35)', C.orbit, 0);
    st.dims.main = 40; st.cnc.main = 40; st.override = { family: 'shank', dia: 15, grit: 1200 };
    eq('CNC tab: a Ø15 picked for a Ø40 bore orbits 7.5 mm, leaving the tested 5 mm for the flare', E.cncContext(E.recommend(st), st).orbit, 7.5);
    st.dims.main = 30; st.cnc.main = 30; st.override = {};
    st.cnc.orbit = 0; ok('CNC program: orbit 0 → strokes on the axis', !/G02/.test(E.cncProgram(E.cncContext(E.recommend(st), st)))); st.cnc.orbit = null; }
  st.dims.main = 27.5; st.cnc.main = 27.5; st.override = { family: 'shank', dia: 25, grit: 1200 };
  ok('CNC tab: Ø25 #1200 in a Ø27.5 bore is below NOGA\'s Ø28 → page error', E.cncContext(E.recommend(st), st).errs.some(e => /from Ø28/.test(e)));
  st.override = {}; st.dims.main = 25; st.cnc.main = 25;
  // the whole main bore (Sagi, 19-Dec-2026): from all fibers inside to 1 mm before the bore end
  st.cnc.zone = 'bore';
  ok('CNC whole bore, through: asks for the bore length', E.cncContext(E.recommend(st), st).need.includes('blen'));
  st.cnc.blen = 60;
  { const C = E.cncContext(E.recommend(st), st); eq('CNC whole bore: Ø15 L50 brush → tip from Z-13.5 (cross-hole start) to Z-59', [C.near, C.far], [13.5, 59]); }
  st.cnc.depth = 70; st.cnc.blen = 100;
  { const C = E.cncContext(E.recommend(st), st); eq('CNC whole bore: deep cross hole → near point 52 (fibers + 2), long reach error for the L45 shank', [C.near, C.errs.some(e => /longer shank/.test(e))], [52, true]); }
  st.cnc.zone = 'x'; st.cnc.depth = 20; st.cnc.blen = null;
  st.dims.main = 8; st.cnc.main = 8; st.cnc.strokes = 3;
  { const C = E.cncContext(E.recommend(st), st), F = E.cncSimFrames(C);
    eq('CNC cycle animation: 3 strokes → 2×3×2 stroke moves + 7 others', F.length, 19);
    ok('CNC cycle animation: inserts stopped to the far point, then starts CW there', F[1].z === 'far' && !F[1].rot && F[2].z === 'far' && F[2].rot === 'CW');
    ok('CNC cycle animation: full stop between CW and CCW, withdraws stopped', F.some((f, i) => !f.rot && F[i - 1]?.rot === 'CW' && F[i + 1]?.rot === 'CCW') && F[F.length - 1].z === 'out' && !F[F.length - 1].rot);
    ok('CNC program: 3 strokes per direction reach the program', /#105 = 3 /.test(E.cncProgram(C))); }
  st.cnc.strokes = 40; eq('CNC strokes are capped at 9', E.cncContext(E.recommend(st), st).P.strokes, 9);
  st.cnc.strokes = 2;
  ok('CNC news pop-up ends mid-January 2027', E.CNC_NEWS_UNTIL === Date.UTC(2027, 0, 16));
  E.APP.view = ''; E.APP.cnc = null;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
