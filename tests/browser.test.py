"""Browser tests for the built guide.

These exercise the page as a person meets it: the offline reading, the Clear
button, the tabs, and the AI path with the site endpoint mocked. Run through
tests/run.py, or directly:

    python3 tests/browser.test.py
"""

import asyncio
import http.server
import json
import pathlib
import socketserver
import sys
import threading

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / 'assets' / 'app' / 'ufiber-guide.html'
PORT = 8123

results = {'pass': 0, 'fail': 0}


def ok(name, cond, detail=''):
    if cond:
        results['pass'] += 1
        print('PASS ' + name)
    else:
        results['fail'] += 1
        print('FAIL ' + name + ('  → ' + str(detail)[:140] if detail else ''))


def serve(directory):
    handler = lambda *a, **k: http.server.SimpleHTTPRequestHandler(*a, directory=str(directory), **k)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


async def main():
    if not APP.exists():
        sys.exit('build it first: python3 src/build.py')
    from playwright.async_api import async_playwright

    httpd = serve(APP.parent)
    url = f'http://127.0.0.1:{PORT}/{APP.name}'
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 1000})
            # the one-time 'New: CNC programs' pop-up (until Jan 2027) would cover the page: mark it seen
            await ctx.add_init_script("try { localStorage.setItem('ufg_news_cnc', 'true') } catch (e) {}")
            await ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort())

            sent = []

            async def ai(route):
                sent.append(json.loads(route.request.post_data or '{}'))
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({
                    'ok': True,
                    'text': json.dumps({'task': 'crosshole', 'summary': 'Deburr the intersection.', 'questions': []}),
                }))

            await ctx.route('**/nufg/v1/ai', ai)
            await ctx.route('**/nufg/v1/usage', lambda r: r.fulfill(
                status=200, content_type='application/json', body='{"ok":true}'))

            page = await ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)[:120]))

            # --- the page on its own: no network, no AI, nothing sent ---
            await page.goto(url)
            await page.wait_for_timeout(1600)
            ok('the guide loads with no AI configured', await page.locator('#askT').count() == 1)
            ok('nothing is sent when nothing is configured', not sent)
            ok('no AI object without an endpoint', await page.evaluate("() => !APP.sample"))

            await page.fill('#askT', 'deburr cross holes in 316L stainless, 20 mm bore, 8 mm cross hole')
            await page.click('#askGo')
            await page.wait_for_timeout(800)
            state = await page.evaluate("() => JSON.stringify({m: APP.ws.material, t: APP.ws.task, d: APP.ws.dims})")
            ok('the offline model reads a job', '"m":"stainless"' in state and '"t":"crosshole"' in state, state)

            # --- one main button (1.6.1): it reads, then it becomes "Show my setup" under the chips ---
            label = (await page.locator('#askGo').inner_text()).strip()
            ok('after reading, the one button offers the setup', label.startswith('Show my setup'), label)
            ok('the button sits under what was understood',
               await page.evaluate("() => !!document.querySelector('#understood #askGo')"))
            ok('there is no second setup button', await page.locator('#goRes').count() == 0)
            await page.type('#askT', ' x')
            label = (await page.locator('#askGo').inner_text()).strip()
            ok('editing the text asks for a new reading', label.startswith('Read my application'), label)
            await page.click('#askGo')
            await page.wait_for_timeout(500)

            await page.click('#askGo')
            await page.wait_for_timeout(900)
            sku = (await page.locator('.sku').first.inner_text()).strip()
            ok('a recommendation is produced', sku.startswith('UF'), sku)
            ok('the setup can be shared from the top', await page.locator('#shareTop').count() == 1)

            # --- sizes (1.6.1): the offline model must not overwrite what the keywords read ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(400)
            dims = await page.evaluate(
                "() => { doAsk('Light burrs on cross hole Ø10 into Ø16.5 bore, 4140 steel', {ai:false});"
                " return JSON.stringify(APP.ws.dims); }")
            ok('cross hole Ø10 into a Ø16.5 bore keeps the bore', '"main":16.5' in dims and '"cross":10' in dims, dims)
            st = await page.evaluate(
                "() => { doAsk('Main hole diameter: Ø16.5 mm\\nCross hole diameter: Ø10 mm\\nBurr height: Approx. 1 mm\\nWorkpiece material: S45C', {ai:false});"
                " return JSON.stringify({d: APP.ws.dims, b: APP.ws.burr, h: APP.ws.burrMm}); }")
            ok('a stated burr height is the burr, not a width (1.6.2)', '"width"' not in st and '"h":1' in st and '"b":"heavy"' in st, st)

            # --- Clear (1.4.0) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(400)
            await page.evaluate("() => doAsk('deburr cross holes in 316L, 20 mm bore, 8 mm cross hole', {ai:false})")
            await page.evaluate("() => { APP.ws.machine.type = 'lathe'; APP.ws.machine.maxRpm = 8000; }")
            await page.click('#understood .ask-clear')
            await page.wait_for_timeout(500)
            after = await page.evaluate(
                "() => JSON.stringify({m: APP.ws.material, d: APP.ws.dims,"
                " box: document.getElementById('askT').value, mach: APP.ws.machine.type, rpm: APP.ws.machine.maxRpm})")
            ok('Clear forgets the job', '"m":null' in after and '"d":{}' in after, after)
            ok('Clear empties the box', '"box":""' in after, after)
            ok('Clear keeps the machine', '"mach":"lathe"' in after and '"rpm":8000' in after, after)

            # --- two aluminium grades and a stainless in one email (1.6.4) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(400)
            await page.evaluate("() => doAsk('Our customer needs to polish the surface of plates\\nAW5083\\nAW7075\\nStainless steel 1.4301', {ai:false})")
            chip = await page.locator('#understood [data-edit=material]').inner_text()
            ok('the material chip names both grades', 'AW-5083 + AW-7075' in chip, chip)
            also = await page.locator('#understood').inner_text()
            ok('the stainless is shown as its own setup, not dropped', 'Also in this job' in also and '1.4301' in also, also[:200])
            # the AI reading of the same email: grades kept, and no question about the stainless
            q = await page.evaluate("""() => {
                APP.doc = { files: [{ name: 'Re_ Offer.msg', kind: 'msg', status: '' }], images: [], text: 'x' };
                applyAi({ task: 'polish', feature: 'face', material: 'aluminum', sub: 'wrought', grades: ['AW5083', 'AW7075'],
                  later: [{ material: 'stainless', sub: 'aust', grades: ['1.4301'] }], summary: 'Polish plates.',
                  callouts: [], questions: ['Will the stainless 1.4301 plates also be polished with this setup?'] });
                return JSON.stringify({ q: APP.doc.ai.questions, g: APP.ws.grades, l: APP.ws.later }); }""")
            ok('the AI grades are written one way', '"g":["AW-5083","AW-7075"]' in q, q)
            ok('no question about a material that already has its own setup', '"q":[]' in q, q)
            await page.evaluate("() => { APP.doc = null; renderAttach(); go('result'); }")
            await page.wait_for_timeout(700)
            res = await page.locator('#view').inner_text()
            ok('the setup says which plates it is for', 'aluminum AW-5083 + AW-7075' in res, res[:160])
            ok('the setup notes the two NOGA rows', "two rows in NOGA's table" in res)
            await page.click('[data-later="0"]')
            await page.wait_for_timeout(700)
            sw = await page.evaluate("() => JSON.stringify({ m: APP.ws.material, s: APP.ws.sub, g: APP.ws.grades, l: APP.ws.later.map(x => x.material) })")
            ok('one tap sets up the stainless, and the aluminium waits its turn',
               '"m":"stainless"' in sw and '"g":["1.4301"]' in sw and '"l":["aluminum"]' in sw, sw)
            ok('the stainless setup is on screen', 'stainless steel 1.4301' in (await page.locator('#view').inner_text()).lower())

            # --- a two-job email with four pictures (1.6.6): whole pictures, in email order, before zooms ---
            pic = await page.evaluate("""async () => {
                const mk = (n) => new Blob([new Uint8Array(n)], { type: 'image/png' });
                let got = null; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { got = { prompt, sizes: (opt.images || []).map(b => b.size) }; return { summary: 'x' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [], text: 'Case 1.\\nMaterial : NPP\\nCase 2\\nMaterial : PET-P', images: [mk(101), mk(102), mk(103), mk(104)], crops: [mk(901)], cases: 2 };
                await aiRead();
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify({ sizes: got.sizes, first: /Extract ONLY job 1/.test(got.prompt), inch: /leading dot/.test(got.prompt) }); }""")
            ok('the first three pictures go to Claude in email order, zooms last', '"sizes":[101,102,103]' in pic, pic)
            ok('a two-job email asks Claude for the first job only', '"first":true' in pic, pic)
            ok('Claude is told how American drawings write inches', '"inch":true' in pic, pic)

            # --- a failed request with pictures falls back to the text (1.6.7) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(400)
            fb = await page.evaluate("""async () => {
                const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
                const x = c.getContext('2d'); for (let i = 0; i < 4000; i++) { x.fillStyle = `rgb(${i % 255},${(i * 7) % 255},${(i * 13) % 255})`; x.fillRect((i * 37) % 3000, (i * 53) % 2000, 40, 40); }
                const big = await new Promise(r => c.toBlob(r, 'image/jpeg', .95));
                const calls = []; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => {
                    const sizes = []; for (const b of (opt.images || [])) { const bm = await createImageBitmap(b); sizes.push([bm.width, b.size]); }
                    calls.push(sizes);
                    if (sizes.length) { const e = new Error('unreachable'); e.code = 'unreachable'; throw e; }
                    return { summary: 'text only' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text: 'Material : PP, cross hole', images: [big], crops: [], cases: 0 };
                await aiRead();
                const out = { calls, imgFail: APP.doc.imgFail, summary: APP.doc.ai && APP.doc.ai.summary, err: APP.doc.aiErr,
                  note: document.querySelector('#attach') ? document.querySelector('#attach').innerText : '' };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            fbj = json.loads(fb)
            ok('pictures are shrunk to what Claude reads before sending', fbj['calls'] and fbj['calls'][0] and fbj['calls'][0][0][0] <= 1568 and fbj['calls'][0][0][1] <= 900000, fb[:200])
            ok('when every request with pictures fails, one picture is tried, then the text alone', len(fbj['calls']) == 3 and len(fbj['calls'][1]) == 1 and fbj['calls'][2] == [] and fbj['summary'] == 'text only' and not fbj['err'], fb[:200])
            ok('and the page says the drawings were not seen', 'Only the email text was read' in fbj['note'], fbj['note'][:200])

            # --- three big pictures stay under the site's request budget; one picture is the next try (1.6.9) ---
            bud = await page.evaluate("""async () => {
                const mkBig = async (seed) => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
                  const x = c.getContext('2d'); for (let i = 0; i < 6000; i++) { x.fillStyle = `rgb(${(i * seed) % 255},${(i * 7) % 255},${(i * 13) % 255})`; x.fillRect((i * 37) % 3000, (i * 53) % 2000, 30, 30); }
                  return new Promise(r => c.toBlob(r, 'image/jpeg', .95)); };
                const calls = []; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { const im = opt.images || []; calls.push(im.map(b => b.size));
                    if (im.length > 1) { const e = new Error('too_large'); e.code = 'too_large'; throw e; } return { summary: 'one' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text: 'Material : PP, cross hole', images: [await mkBig(3), await mkBig(5), await mkBig(11)], crops: [], cases: 0 };
                await aiRead();
                const out = { calls, imgFail: APP.doc.imgFail, note: document.querySelector('#attach') ? document.querySelector('#attach').innerText : '' };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            budj = json.loads(bud)
            ok('three big pictures together stay under about 1.1 MB', budj['calls'] and sum(budj['calls'][0]) <= 1100000, budj['calls'][:1])
            ok('if the set is refused, the first picture alone is read', len(budj['calls']) == 2 and len(budj['calls'][1]) == 1 and budj['imgFail'] == 'part' and 'Read with one picture' in budj['note'], bud[:200])

            # --- an answer that isn't clean JSON is asked for once more, shorter (1.6.11) ---
            bj = await page.evaluate("""async () => {
                const calls = []; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { calls.push({ firm: /exactly ONE JSON object/.test(prompt), n: (opt.images || []).length, mt: opt.max_tokens });
                    if (calls.length === 1) { const e = new Error('bad_json'); e.code = 'bad_json'; throw e; } return { summary: 'second try' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text: 'Material : PP, cross hole', images: [new Blob([new Uint8Array(500)], { type: 'image/png' })], crops: [], cases: 0 };
                await aiRead();
                const out = { calls, summary: APP.doc.ai && APP.doc.ai.summary, err: APP.doc.aiErr };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            bjj = json.loads(bj)
            ok('a reply that is not clean JSON is asked again, firmer, with the same pictures', len(bjj['calls']) == 2 and bjj['calls'][1]['firm'] and bjj['calls'][1]['n'] == 1 and bjj['summary'] == 'second try' and not bjj['err'], bj[:200])

            # --- only the first request of a reading counts; the hourly limit is named (1.6.14) ---
            rl = await page.evaluate("""async () => {
                const calls = []; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { calls.push(!!opt.retry);
                    if (calls.length === 1) { const e = new Error('bad_json'); e.code = 'bad_json'; throw e; } return { summary: 'ok' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text: 'Material : PP, cross hole', images: [], crops: [], cases: 0 };
                await aiRead();
                APP.sample = { json: async () => { const e = new Error('visitor_limit'); e.code = 'visitor_limit'; e.limit = 20; e.wait = 37; throw e; } };
                await aiRead();
                const out = { calls, err: APP.doc.aiErr };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            rlj = json.loads(rl)
            ok('the first request is a new reading, the retry is marked as a retry', rlj['calls'] == [False, True], rl)
            ok('the hourly limit says how many and how long to wait', '20 readings an hour' in rlj['err'] and '37 minutes' in rlj['err'], rlj['err'])

            # --- a width worked out from the drawing shows as an estimate until it is confirmed (1.6.15) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(300)
            es = await page.evaluate("""async () => {
                const wait = (ms) => new Promise(r => setTimeout(r, ms));
                doAsk('Membrane, PET-P, lay pattern and roughness on the O-ring sealing faces', { ai: false });
                applyExtraction({ task: 'marks', feature: 'face', material: 'plastic', dims: { width: 15 }, estimated: ['width'], summary: 'x', questions: [] }, null);
                renderUnderstood(); await wait(100);
                const before = document.querySelector('#understood').innerText;
                document.querySelector('[data-edit="width"]').click(); await wait(100);
                document.querySelector('#chipNum').value = '16'; document.querySelector('[data-setdim="width"]').click(); await wait(100);
                const after = document.querySelector('#understood').innerText;
                return JSON.stringify({ before, after, est: APP.ws.est, w: APP.ws.dims.width }); }""")
            esj = json.loads(es)
            ok('an estimated width is shown as one', 'est. from drawing' in esj['before'] and '≈15' in esj['before'], esj['before'][:200])
            ok('typing the width replaces the estimate', esj['w'] == 16 and not esj['est'] and 'est. from drawing' not in esj['after'], es[:300])

            # --- every chip can be changed: burr, machine and Ra were plain labels (1.6.32) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(300)
            ch = await page.evaluate("""async () => {
                const wait = (ms) => new Promise(r => setTimeout(r, ms));
                doAsk('Cross-hole deburring, Ti6Al4V medical pin', { ai: false });
                applyExtraction({ task: 'crosshole', material: 'titanium', burr: 'medium', dims: { main: 4.6, ra: 0.4 }, machine: { type: 'hand' }, summary: 'x', questions: [] }, null);
                renderUnderstood(); await wait(100);
                const out = {};
                out.edits = [...document.querySelectorAll('#understood .u-chip')].map(c => c.dataset.edit || null);
                document.querySelector('[data-edit="burr"]').click(); await wait(100);
                document.querySelector('[data-setburr="light"]').click(); await wait(100);
                document.querySelector('[data-edit="machine"]').click(); await wait(100);
                document.querySelector('[data-setmach="mc"]').click(); await wait(100);
                document.querySelector('[data-edit="ra"]').click(); await wait(100);
                document.querySelector('#chipRa').value = '0.8'; document.querySelector('[data-setra="1"]').click(); await wait(100);
                out.burr = APP.ws.burr; out.mach = APP.ws.machine.type; out.ra = APP.ws.dims.ra;
                out.text = document.querySelector('#understood').innerText;
                clearAsk(); await wait(100);
                return JSON.stringify(out); }""")
            chj = json.loads(ch)
            ok('every chip in "what I understood" can be tapped', all(chj['edits']), chj['edits'])
            ok('burr, machine and Ra are changed from their chips', chj['burr'] == 'light' and chj['mach'] == 'mc' and chj['ra'] == 0.8, ch[:300])
            ok('the chips show the new values', 'light' in chj['text'] and 'CNC machining center' in chj['text'] and '0.8' in chj['text'], chj['text'][:300])

            # --- a cross-hole reading without its sizes asks once more, about the sizes only (1.6.16) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(300)
            sp = await page.evaluate("""async () => {
                const calls = []; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { calls.push({ size: /read the diameters of the TWO holes/.test(prompt), n: (opt.images || []).length, retry: !!opt.retry });
                    return calls.length === 1 ? { task: 'crosshole', material: 'plastic', dims: {}, summary: 'burr at cross hole', callouts: [], questions: ['What is the main bore diameter?'] }
                                              : { main: 3.96, cross: 3.05, estimated: [], how: 'section A-A, Ø.156 and Ø.120' }; } };
                APP.sampleImages = { maxCount: 3 };
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text: 'Material : NPP, burr inside at cross hole', images: [new Blob([new Uint8Array(500)], { type: 'image/png' })], crops: [], cases: 0 };
                await aiRead();
                const out = { calls, dims: APP.ws.dims, qs: APP.doc.ai.questions, co: APP.doc.ai.callouts };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            spj = json.loads(sp)
            ok('missing cross-hole sizes get one focused pass with the drawing, counted as a retry', len(spj['calls']) == 2 and spj['calls'][1]['size'] and spj['calls'][1]['n'] == 1 and spj['calls'][1]['retry'], sp[:200])
            ok('the sizes it reads fill the job and the size question goes', spj['dims'].get('main') == 3.96 and spj['dims'].get('cross') == 3.05 and not spj['qs'] and 'Hole sizes: section A-A' in spj['co'][0], sp[:300])

            # --- a two-job email: Case 2 gets its own setup and its own pictures (1.6.8) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(400)
            jb = await page.evaluate("""async () => {
                const mk = (n, job) => { const b = new Blob([new Uint8Array(n)], { type: 'image/png' }); b.job = job; return b; };
                const html = '<p>Case 1.</p><p>Material : NPP</p><img src="cid:image001.png@01DC"><p>Case 2</p><p>Material : PET-P</p><img src="cid:image003.png@01DC">';
                const map = picJobs(html, ['image001.png@01DC', 'image003.png@01DC', '']);
                let got = null; const keep = APP.sample, keepI = APP.sampleImages;
                APP.sample = { json: async (prompt, opt) => { got = { prompt, sizes: (opt.images || []).map(b => b.size) }; return { summary: 'case 2' }; } };
                APP.sampleImages = { maxCount: 3 };
                const text = 'Case 1.\\nPart Name : Adapter\\nMaterial : NPP\\nBurr inside at cross hole.\\n\\nCase 2\\nPart Name : Membrane family\\nMaterial : PET-P\\nLay pattern and roughness\\n\\nNotes:\\nBT40 machines\\n\\nRgds';
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text, images: [mk(101, 1), mk(102, 1), mk(201, 2), mk(202, 2)], crops: [], cases: 2 };
                APP.doc.jobs = splitJobs(text); APP.doc.job = 1; renderAttach();
                const btn = document.querySelector('[data-job="2"]'); const label = btn ? btn.innerText : '';
                btn.click(); await new Promise(r => setTimeout(r, 300));
                const out = { map, label, box: document.querySelector('#askT').value, sizes: got && got.sizes, only2: got && /Extract ONLY job 2/.test(got.prompt),
                  now: /Now:\\s*Case 2/.test(document.querySelector('#attach').innerText), mat: APP.ws && APP.ws.material };
                APP.sample = keep; APP.sampleImages = keepI; APP.doc = null; renderAttach();
                return JSON.stringify(out); }""")
            jbj = json.loads(jb)
            ok('pasted pictures are matched to their case from the email body', jbj['map'] == [1, 2, None], jb[:160])
            ok('a button offers Case 2 by name', 'Set up Case 2' in jbj['label'] and 'PET-P' in jbj['label'], jbj['label'])
            ok('Case 2 puts its own text in the box, with the shared notes', 'PET-P' in jbj['box'] and 'NPP' not in jbj['box'] and 'BT40' in jbj['box'], jbj['box'][:160])
            ok('Case 2 sends its own pictures to Claude first', jbj['sizes'] == [201, 202, 101], jbj['sizes'])
            ok('Claude is asked for job 2 only', jbj['only2'] and jbj['now'], {k: jbj[k] for k in ('only2', 'now')})
            ok('Case 2 is set up as plastic', jbj['mat'] == 'plastic', jbj['mat'])

            # --- from a setup: back to the email keeps it, New application forgets it (1.6.13) ---
            await page.evaluate("() => go('')")
            await page.wait_for_timeout(300)
            nav = await page.evaluate("""async () => {
                const wait = (ms) => new Promise(r => setTimeout(r, ms));
                const text = 'Case 1.\\nMaterial : NPP\\ncross hole main bore 3.96 mm cross hole 3.05 mm\\n\\nCase 2\\nPart Name : Membrane family\\nMaterial : PET-P\\n\\nNotes:\\nBT40';
                APP.doc = { files: [{ name: 'job.msg', kind: 'msg', status: 'Email read' }], text, images: [], crops: [], cases: 2 };
                APP.doc.jobs = splitJobs(text); APP.doc.job = 1;
                doAsk(jobText(APP.doc.jobs, 1), { ai: false }); go('result'); await wait(400);
                const res = document.querySelector('#view').innerText;
                const out = { back: !!document.querySelector('[data-nav="home"]'), next: /Set up Case 2/.test(res), newBtn: !!document.querySelector('#newApp') };
                document.querySelector('[data-nav="home"]').click(); await wait(400);
                out.backKeeps = APP.view === '' && !!APP.doc && /Set up Case 2/.test(document.querySelector('#attach').innerText);
                go('result'); await wait(400);
                document.querySelector('#newApp').click(); await wait(400);
                out.cleared = APP.view === '' && !APP.doc && !document.querySelector('#askT').value && APP.ws.machine.iface === 'BT40';
                return JSON.stringify(out); }""")
            navj = json.loads(nav)
            ok('the setup has Back, New application and the next case', navj['back'] and navj['newBtn'] and navj['next'], nav)
            ok('Back returns to the email with its cases', navj['backKeeps'], nav)
            ok('New application forgets the job but keeps the machine', navj['cleared'], nav)

            # --- every tab renders ---
            for tab in ['speeds', 'fix', 'replace', 'learn', 'products']:
                await page.evaluate(f"() => go('{tab}')")
                await page.wait_for_timeout(350)
                ok(f'the {tab} tab renders', len(await page.locator('#view').inner_html()) > 1500)

            # --- the item decoder (1.1.14) ---
            await page.evaluate("() => go('products')")
            await page.wait_for_timeout(400)
            for code, expect in [('uf7030', 'shank'), ('uf1625', 'Surface'), ('uf9999', 'E-Pack')]:
                await page.fill('#decIn', code)
                await page.click('#decGo')
                await page.wait_for_timeout(300)
                text = await page.locator('#decOut').inner_text()
                ok(f'{code} decodes to a {expect}', expect.lower() in text.lower(), text[:70])
            await page.fill('#decIn', 'uf7722')
            await page.click('#decGo')
            await page.wait_for_timeout(300)
            ok('a code that does not exist is refused',
               'not a recognised' in (await page.locator('#decOut').inner_text()).lower())

            # --- the AI path, with the site endpoint mocked (1.3.0) ---
            page2 = await ctx.new_page()
            page2.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page2.goto(url + '?api=https%3A%2F%2Fexample.com%2Fwp-json%2Fnufg%2Fv1%2F&ai=1&k=TESTTOKEN')
            await page2.wait_for_timeout(1700)
            ok('the AI object appears when the site offers one', await page2.evaluate("() => !!APP.sample"))
            got = await page2.evaluate("""async () => {
                try { return { ok: true, j: await APP.sample.json('extract this job') }; }
                catch (e) { return { ok: false, code: e.code }; }
            }""")
            ok('a reading goes through the site endpoint', got.get('ok') and got['j'].get('task') == 'crosshole', got)
            ok('the request carries the site token', sent and sent[-1].get('k') == 'TESTTOKEN', sent[-1] if sent else None)

            # --- a polishing setup: no burr wording, no false "not #400" line (1.6.38) ---
            page3 = await ctx.new_page()
            page3.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page3.goto(url + '#/&setup=2_po_fa_cs-t__W70A0p08D70_la_g42CrMo4')
            await page3.wait_for_timeout(1600)
            body = await page3.locator('body').inner_text()
            ok('the 42CrMo4 face setup opens', 'UF1300' in body, body[:200])
            ok('a #400 case is listed, so the guide does not say tested jobs avoided #400',
               'SCM440' in body and 'not #400' not in body, body[body.find('Similar applications'):][:300])
            ok('the speed band talks about marks, not burrs, when polishing',
               'top if the previous marks remain' in body and 'top if burrs remain' not in body)
            ok('the polishing diagram has no burr', await page3.locator('#dgWrap text', has_text='burr').count() == 0)

            # --- a chat answer that fails says why, not just "something went wrong" (1.6.39); the chat asks for room to think (1.6.40) ---
            page4 = await ctx.new_page()
            page4.on('pageerror', lambda e: errors.append(str(e)[:120]))
            replies = [(200, '{"ok":false,"reason":"rejected"}'), (403, '<html>Forbidden</html>'), (200, '{"ok":false,"reason":"upstream_400"}')]
            last_body = {}
            async def ai_fail(route):
                last_body.update(json.loads(route.request.post_data or '{}'))
                st, body = replies.pop(0)
                await route.fulfill(status=st, content_type='application/json' if body.startswith('{') else 'text/html', body=body)
            await page4.route('**/nufg/v1/ai', ai_fail)
            await page4.goto(url + '?api=https%3A%2F%2Fexample.com%2Fwp-json%2Fnufg%2Fv1%2F&ai=1&k=OLDTOKEN#/&setup=2_po_fa_cs-t__W70A0p08D70_la_g42CrMo4')
            await page4.wait_for_timeout(1600)
            errs = await page4.evaluate("""async () => {
                const out = [];
                for (let i = 0; i < 3; i++) { await askClaude('The burr is still there - what should I change first?'); out.push(APP.chat.turns[APP.chat.turns.length - 1].err || ''); }
                return out;
            }""")
            ok('a stale page token asks for a reload', 'reload the page' in errs[0], errs)
            ok('a firewall refusal names the HTTP status', 'http_403' in errs[1] and 'firewall' in errs[1], errs)
            ok('an unexpected failure shows its code', '(upstream_400)' in errs[2], errs)
            ok('the chat asks the site for room to think and answer', last_body.get('max_tokens', 0) >= 1024, last_body.get('max_tokens'))
            ok('the chat stays usable after failures', await page4.evaluate("() => !!APP.sample && !APP.chat.busy"))

            # --- CNC "Send link": the link reopens the same program on another device (1.9.2) ---
            page5 = await ctx.new_page()
            page5.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page5.goto(url + '#/cnc')
            await page5.wait_for_timeout(600)
            await page5.click('[data-cnciso="M"]')
            await page5.fill('#cncMain', '8'); await page5.wait_for_timeout(700)
            await page5.fill('[data-cnc="cncDepth"]', '20'); await page5.wait_for_timeout(600)
            await page5.fill('[data-cnc="cncCross"]', '3'); await page5.wait_for_timeout(600)
            await page5.click('[data-cncseg="blind"][data-v="1"]'); await page5.wait_for_timeout(300)
            await page5.fill('[data-cnc="cncBottom"]', '35'); await page5.wait_for_timeout(600)
            await page5.click('[data-cncstroke="1"]'); await page5.wait_for_timeout(300)
            await page5.click('[data-cncctrl="SINUMERIK"]'); await page5.wait_for_timeout(300)
            await page5.click('.cnc-units [data-unit="in"]'); await page5.wait_for_timeout(500)
            sent_code = await page5.locator('#cncCode').inner_text()
            await page5.evaluate("() => { const o = copyText; copyText = (t, ...a) => { window.__copied = t; return o(t, ...a); }; }")
            await page5.click('#cncLink'); await page5.wait_for_timeout(300)
            link = await page5.evaluate("() => window.__copied || ''")
            ok('"Send link" copies a link to the program', '#setup=c1_' in link and 'Ks' in link and 'Ui' in link, link)
            ctx2 = await browser.new_context(viewport={'width': 1280, 'height': 1000})
            await ctx2.route('https://fonts.googleapis.com/**', lambda r: r.abort())
            page6 = await ctx2.new_page()
            page6.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page6.goto(link)
            await page6.wait_for_timeout(1900)
            got_code = await page6.locator('#cncCode').inner_text() if await page6.locator('#cncCode').count() else ''
            ok('the link opens the CNC tab with the same program, on a device with other settings', got_code == sent_code and 'UF_XDIA' in got_code, got_code[:200])
            ok('no "New" pop-up over a shared program', await page6.locator('.news-pop').count() == 0)
            ok('opening a link does not change the visitor\'s saved controller or units',
               await page6.evaluate("() => localStorage.getItem('ufg_cnc') === null && localStorage.getItem('ufg_units') === null"))
            await ctx2.close()

            # --- CNC above Ø20 (Sagi, 19-Dec-2026): a surface brush on a shank, its own orbit, the whole bore ---
            page9 = await ctx.new_page()
            page9.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page9.goto(url + '#/cnc')
            await page9.wait_for_timeout(600)
            await page9.evaluate("() => { localStorage.removeItem('ufg_cnc'); localStorage.removeItem('ufg_units'); }")
            await page9.reload(); await page9.wait_for_timeout(600)
            await page9.fill('#cncMain', '30'); await page9.wait_for_timeout(700)
            await page9.fill('[data-cnc="cncDepth"]', '30'); await page9.wait_for_timeout(600)
            await page9.fill('[data-cnc="cncCross"]', '10'); await page9.wait_for_timeout(600)
            code = await page9.locator('#cncCode').inner_text() if await page9.locator('#cncCode').count() else ''
            ok('Ø30 bore: a program for the Ø25 surface brush on a shank', 'SURFACE BRUSH ON SHANK' in code and 'UF1725' in code, code[:160])
            await page9.click('[data-cncdia="15"]'); await page9.wait_for_timeout(500)
            code = await page9.locator('#cncCode').inner_text()
            orbit = await page9.locator('[data-cnc="cncOrbit"]').input_value()
            ok('picking the Ø15 brush: orbit 2.5 mm (5 mm left for the flare) and helical turns in the program', orbit == '2.5' and 'G02 X0 Y0' in code and 'UF1715' in code, orbit)
            await page9.click('[data-cncseg="zone"][data-v="bore"]'); await page9.wait_for_timeout(400)
            await page9.fill('[data-cnc="cncBlen"]', '60'); await page9.wait_for_timeout(700)
            code = await page9.locator('#cncCode').inner_text() if await page9.locator('#cncCode').count() else ''
            ok('whole bore: the stroke runs to 1 mm before the exit', 'WHOLE MAIN BORE' in code and 'Z-59' in code, code[:400])
            await page9.evaluate("() => { const o = copyText; copyText = (t, ...a) => { window.__copied = t; return o(t, ...a); }; }")
            await page9.click('#cncLink'); await page9.wait_for_timeout(300)
            link9 = await page9.evaluate("() => window.__copied || ''")
            ctx3 = await browser.new_context(viewport={'width': 1280, 'height': 1000})
            await ctx3.route('https://fonts.googleapis.com/**', lambda r: r.abort())
            page10 = await ctx3.new_page()
            page10.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page10.goto(link9); await page10.wait_for_timeout(1900)
            got9 = await page10.locator('#cncCode').inner_text() if await page10.locator('#cncCode').count() else ''
            ok('the link reopens the same surface-brush program (brush, orbit, whole bore)', got9 == code and 'T15' in link9 and 'Y1' in link9, link9)
            await ctx3.close(); await page9.close()

            # --- CNC fields: typing is never undone by a redraw (1.9.3). Sagi typed 2.64 and got 642: the panel was
            #     rebuilt 0.4 s after "2.", which reset the field to "2" with the caret in front. ---
            page8 = await ctx.new_page()
            page8.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page8.goto(url + '#/cnc')
            await page8.wait_for_timeout(500)
            await page8.click('.unit [data-unit="in"]'); await page8.wait_for_timeout(300)
            await page8.click('#cncMain'); await page8.keyboard.type('0.156', delay=40); await page8.wait_for_timeout(700)
            await page8.click('[data-cnc="cncDepth"]'); await page8.keyboard.type('2.', delay=60); await page8.wait_for_timeout(800)
            await page8.keyboard.type('64', delay=60); await page8.wait_for_timeout(700)
            typed = await page8.evaluate("() => [document.querySelector('[data-cnc=cncDepth]').value, +(APP.cnc.st.cnc.depth / 25.4).toFixed(4), document.activeElement.dataset.cnc]")
            ok('a pause after "2." does not turn 2.64 into 642; the caret stays in the field', typed == ['2.64', 2.64, 'cncDepth'], typed)
            # quick, one field after another, then Send link at once: nothing typed is lost and the tap lands
            await page8.click('[data-cnc="cncCross"]'); await page8.keyboard.type('0.12', delay=25)
            await page8.click('[data-cncseg="blind"][data-v="1"]'); await page8.wait_for_timeout(60)
            await page8.click('[data-cnc="cncBottom"]'); await page8.keyboard.type('2.787', delay=25)
            await page8.evaluate("() => { const o = copyText; copyText = (t, ...a) => { window.__copied = t; return o(t, ...a); }; }")
            await page8.click('#cncLink'); await page8.wait_for_timeout(300)
            fast = await page8.evaluate("() => { const c = APP.cnc.st.cnc; return [+(c.cross / 25.4).toFixed(4), c.blind, +(c.bottom / 25.4).toFixed(4), /#setup=c1_/.test(window.__copied || '')]; }")
            ok('typing fast across fields keeps every value, and Send link works right after', fast == [0.12, True, 2.787, True], fast)
            # the cross hole near the blind bottom (field trial FT24): the stroke ends 1 mm above the bottom
            short = await page8.evaluate("() => [document.querySelector('.cnc-sum').textContent.includes('Z−2.748'), /near the bottom/.test(document.querySelector('#cncTab').textContent), !document.querySelector('#cncCopy').disabled]")
            ok('a blind bottom close to the cross hole shortens the stroke and still gives a program', short == [True, True, True], short)
            # an error locks Copy and Download, but the link still goes (to ask NOGA about the part)
            await page8.fill('[data-cnc="cncBottom"]', '2.66'); await page8.dispatch_event('[data-cnc="cncBottom"]', 'change'); await page8.wait_for_timeout(300)
            lock = await page8.evaluate("() => [document.querySelector('#cncCopy').disabled, document.querySelector('#cncSave').disabled, document.querySelector('#cncLink').disabled, /too close to the cross hole/.test(document.querySelector('#cncTab').textContent)]")
            ok('with an error, Copy and Download are locked but Send link is not', lock == [True, True, False, True], lock)
            await page8.close()

            # --- CNC cycle drawing: no label covers another label or a dimension line, nothing leaves the drawing,
            #     and the text is drawn at the size it is shown (1.9.3: deep, small, blind and both-sides holes) ---
            page7 = await ctx.new_page()
            page7.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page7.goto(url + '#/cnc')
            await page7.wait_for_timeout(500)
            await page7.fill('#cncMain', '8'); await page7.wait_for_timeout(700)
            await page7.add_style_tag(content='#cnArr,#cnBrush,#cnN,#cnW,#cnoBrush,#cnoN,#cnoW,#cnBurr{transition:none!important} .cnc-spin.on{animation:none!important}')
            clash = await page7.evaluate("""() => {
                const parts = [[3.96, 3.05, 68.58, 'T', 76.2], [3.96, 3.05, 68.58, 'T', 67.06], [3.96, 3.05, 67.06, 'T', 70.79], [3.96, 3.05, 63.5, 'T', 67.06], [3, 1, 6], [12, 8, 90, 'X'], [8, 5, 9, 'X', 20],
                  [16, 2, 8, 'T', 15], [5, 0.8, 100], [19.5, 13, 12, 'X'], [8, 3, 20, 'T', 27.5], [4, 2.5, 5, 'X', 12], [19.5, 13, 110, 'X', 200], [6, 4, 7, 'T', 300], [10, 5, 160]];
                const hit = (a, c, m = 1) => a.left < c.right - m && c.left < a.right - m && a.top < c.bottom - m && c.top < a.bottom - m;
                const out = new Set();
                for (const [main, cross, depth, shape = 'T', bottom] of parts) for (const units of ['mm', 'in']) for (const w of [560, 324]) {
                  APP.units = units; const st = APP.cnc.st; st.dims.main = main; st.override = {};
                  st.cnc = { main, cross, depth, shape, blind: !!bottom, bottom: bottom || null, strokes: 2 };
                  APP.cncSimW = w; cncRefresh(); if (APP.cncSimT) cncSimToggle();
                  const box = document.getElementById('cncSim'); if (!box) { out.add(`${main}/${cross}/${depth}: no drawing`); continue; }
                  box.style.width = w + 'px'; cncSimFit();
                  const svg = box.querySelector('svg'), sb = svg.getBoundingClientRect(), tag = `${main}/${cross}/${depth}${shape === 'X' ? ' X' : ''}${bottom ? ' blind ' + bottom : ''} ${units} ${w}px`;
                  if (Math.abs(sb.width / +svg.getAttribute('width') - 1) > .02) out.add(`${tag}: scaled`);
                  // left view to scale: fibers against the brush length out of the collet, as in the catalogue
                  const C = APP.cncSimC.C, g = APP.cncSimC.geo, shank = svg.querySelector('#cnoBrush rect[fill="#9aa2a9"]').getBBox(), fib = svg.querySelector('#cnoN path').getBBox();
                  const want = Math.min(cncFibL(C.R), C.L - 30) / (C.L - 30), got = fib.height / -shank.y;
                  if (C.holder && !svg.querySelector('#cnoBrush rect[fill="#7d868d"]')) out.add(`${tag}: long holder not drawn`);
                  if (Math.abs(got / want - 1) > .02) out.add(`${tag}: brush not to scale (${got.toFixed(3)} for ${want.toFixed(3)})`);
                  const dl = +svg.querySelector('clipPath#cnClipD rect').getAttribute('x');
                  APP.cncSimC.F.forEach((f, k) => {
                    cncSimApply(k);
                    const reach = C.far > C.L - 30;   // the holder would really enter the part: drawn so
                    const arr = svg.querySelector('#cnArr');
                    if (getComputedStyle(arr).opacity !== '0') { const ar = [...arr.querySelectorAll('g')].find(x => x.style.display !== 'none').getBoundingClientRect(); [...svg.querySelectorAll('text')].forEach(t => { if (!reach && !/^CC?W$/.test(t.textContent) && t.getBoundingClientRect().width && hit(ar, t.getBoundingClientRect())) out.add(`${tag}: rotation arrow on "${t.textContent}"`); }); }
                    [...svg.querySelectorAll('#cnoBrush rect, #cnoBrush path')].forEach(el => { const r = el.getBoundingClientRect(); if (r.width && r.right > sb.left + dl - 2) out.add(`${tag}: to-scale view runs into the detail`); });
                    const ts = [...svg.querySelectorAll('text')].filter(t => getComputedStyle(t.closest('#cnArr') || t).opacity !== '0' && t.getBoundingClientRect().width).map(t => ({ t: t.textContent, r: t.getBoundingClientRect() }));
                    const ls = [...svg.querySelectorAll('.dl')].map(l => l.getBoundingClientRect());
                    ts.forEach((a, i) => {
                      if (a.r.left < sb.left - 1 || a.r.right > sb.right + 1 || a.r.bottom > sb.bottom + 1) out.add(`${tag}: "${a.t}" outside`);
                      ts.slice(i + 1).forEach(c => { if (hit(a.r, c.r)) out.add(`${tag}: "${a.t}" / "${c.t}"`); });
                      ls.forEach(L => { if (!(reach && /^CC?W$/.test(a.t)) && hit(a.r, { left: L.left - .5, right: L.right + .5, top: L.top - .5, bottom: L.bottom + .5 })) out.add(`${tag}: "${a.t}" on a line`); });
                      if (a.r.left < sb.left + dl && a.r.right > sb.left + dl) out.add(`${tag}: "${a.t}" across the two views`);
                    });
                  });
                }
                APP.units = 'mm'; return [...out];
            }""")
            ok('CNC drawing: brush to scale; no label covers another, a dimension line or the rotation arrow; none leaves the drawing (15 parts, one on a long holder, mm and inch, wide and phone, every frame)', not clash, clash[:4])

            # --- on noga.com the guide runs in a sandboxed iframe with no storage (localStorage throws) ---
            page9 = await ctx.new_page()
            page9.on('pageerror', lambda e: errors.append(str(e)[:120]))
            await page9.set_content(f'<iframe id="f" src="{url}?embed=1#/cnc" style="width:1280px;height:1400px" '
                                    'sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"></iframe>')
            await page9.wait_for_timeout(2500)
            fr = page9.frame_locator('#f')
            await page9.keyboard.press('Escape')   # the 'New' pop-up: nothing can mark it seen in there
            await fr.locator('#cncMain').fill('10'); await fr.locator('#cncMain').press('Tab'); await page9.wait_for_timeout(700)
            picked = []
            for k in ('SINUMERIK', 'OKUMA', 'MAZAK', 'FANUC'):
                await fr.locator(f'[data-cncctrl="{k}"]').click(force=True); await page9.wait_for_timeout(250)
                on = await fr.locator('.cnc-ctrl[aria-pressed="true"]').get_attribute('data-cncctrl')
                used = await page9.frames[1].evaluate("cncMach().ctrl")
                picked.append((k, on, used))
            ok('sandboxed iframe (as on noga.com): every controller can be picked and the program uses it',
               all(k == on == used for k, on, used in picked), picked)
            await page9.close()

            # --- the embedded guide builds its own section strip; a missing icon printed the word "undefined" next to CNC ---
            page10 = await ctx.new_page()
            await page10.set_viewport_size({'width': 390, 'height': 844})
            await page10.goto(url + '?embed=1&fit=1')
            await page10.wait_for_timeout(1200)
            tabs = await page10.evaluate("""() => [...document.querySelectorAll('#tabbar a')].map(a => ({
                key: a.dataset.navk, text: a.textContent.trim(), label: a.querySelector('span').textContent, icon: !!a.querySelector('svg') }))""")
            ok('embedded guide: every section in the strip has an icon and only its own label',
               len(tabs) == 7 and all(t['icon'] and t['text'] == t['label'] for t in tabs),
               [t for t in tabs if not t['icon'] or t['text'] != t['label']] or len(tabs))
            await page10.close()

            # --- the embedded guide on a phone: no section may be wider than its frame (Find and Speeds were cut off at the side) ---
            page11 = await ctx.new_page()
            wide = []
            for w in (360, 390, 700):
                await page11.set_viewport_size({'width': w, 'height': 844})
                for r in ('#/', '#/speeds', '#/cnc', '#/fix', '#/replace', '#/learn', '#/products'):
                    await page11.goto('about:blank')
                    await page11.goto(url + '?embed=1&fit=1' + r)
                    await page11.wait_for_timeout(500)
                    sw = await page11.evaluate('document.documentElement.scrollWidth')
                    if sw > w + 1:
                        wide.append((w, r, sw))
            ok('embedded guide on a phone: every section fits the width of its frame', not wide, wide[:4])
            await page11.close()

            ok('no page errors anywhere', not errors, errors[:2])
            await browser.close()
    finally:
        httpd.shutdown()

    print(f"\n{results['pass']} passed, {results['fail']} failed")
    sys.exit(1 if results['fail'] else 0)


asyncio.run(main())
