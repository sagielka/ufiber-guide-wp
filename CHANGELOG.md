# Changelog

## 1.10.8 – 2026-12-24
- On a phone, inside the page on noga.com, Find and Speeds & feeds were wider
  than the screen and cut off at the side (744 and 970 px of content in a
  360–390 px frame). The guide now keeps every section inside its frame. A
  browser check covers all seven sections at phone widths.

## 1.10.7 – 2026-12-24
- On noga.com the section strip showed the word "undefined" beside CNC: it asked
  for an icon that was never defined. CNC now has its icon. A browser check
  covers every section in the strip, so a missing icon fails the build.

## 1.10.6 – 2026-12-23
- New tested application (NOGA field trial, Dec-2026): burrs on the top edges of
  2.4 mm OD grooves on a case-hardened shaft (58–63 HRC), on a CNC lathe without
  live tooling. The 45° End brush UF6150 was clamped stationary in the turret and
  the shaft turned at 1,200 RPM; a radial plunge of 0.07 mm/rev to 0.7 mm left no
  burr, six grooves in about 23 s. Brush life was not measured.
- CNC lathe without live tooling: the guide no longer says "This needs a rotating
  tool" for Surface and End brushes. NOGA lists both for lathes without milling,
  and the trial above confirms it: the brush is clamped still and the part does
  the turning. The setup says so, gives the steps for a stationary brush, states
  that the table RPM and feed are for a rotating brush, and lowers the confidence
  (one field trial, no NOGA table). Cross-hole, point and disc tools keep the
  rotating-tool warning.
- Narrow groove (under 5 mm), deburring: on a lathe without live tooling the guide
  gives the 45° End brush across the groove, whose 90° tip sits on both top edges
  at once. On other machines the point brush stays the first choice and the 45°
  End brush across the groove is offered as an alternative for the top edges.

## 1.10.5 – 2026-12-20
- Search engines: the guide's own file
  (/wp-content/plugins/noga-ufiber-guide/assets/app/ufiber-guide.html) is the
  page inside the iframe, not a page of the site, but Google could index it on
  its own (WhiteWeb found it, 20 Dec). It now carries `noindex, follow`, so that
  address drops out of search results, every URL variant included. For Google
  it also carries `indexifembedded`, so the guide can still count as content of
  the noga.com page that embeds it. robots.txt stays as it is: Google has to
  fetch the file to see the noindex.
- The "Issues found in the source data" section is removed from Speeds & feeds.
  It was NOGA's internal review of its own catalogue and web pages, shown to
  every visitor.
- The plugin zip no longer ships `src/` and `tests/`. Nothing on the site used
  them, and everything in the plugin folder is public: the test .php files would
  run if someone opened their address.

## 1.10.4 – 2026-12-19
- Cross-hole speeds: the starting RPM is interpolated across the catalogue
  pilot-hole range of the chosen brush and grit (Ø3 5–7, Ø5 7–9 / #1200+ 8–10,
  Ø7 9–14 / #1200+ 10–20 mm), the same table the noga.com cross-hole page shows.
  NOGA's RPM calculator 1.7.0 now picks the brush by the same ranges, so the
  guide and the calculator give the same brush and RPM for every bore and grit
  (checked on 1,660 combinations).
- The note "NOGA's RPM Advisor would pick a different brush" is gone: the two
  no longer differ.

## 1.10.3 – 2026-12-19
- Surface brush on a shank, checked against the real tests: it strokes on the
  bore axis by default, because the fibers flare to the wall by themselves.
  Every tested setup works that way: extra-large cross-hole brushes on the
  market (Ø15 for Ø20–25 bores, Ø20 for Ø25–30, Ø25 for Ø30–35, 7,000 RPM,
  300 mm/min), a Ø40 surface brush in a large ID (2,800 RPM), a spread test
  (Ø15 #2000 flares to Ø28.9 at the tips at 6,000 RPM) and NOGA's Ø15 in a Ø19.1
  bore. 1.10.0 orbited as soon as there was 1 mm of room, so with the flare
  the fibers would have pressed several mm into the wall (Ø15 in Ø25: 4 mm
  orbit).
- An orbit is now added only with more than 5 mm of radial room (a smaller
  brush picked for a big bore), and leaves the brush those 5 mm from the wall.
  The customer can still set any orbit.
- The same rule in the Find-a-tool notes and the speeds calculator ("circular
  toolpath" only above 5 mm of radial room).

## 1.10.2 – 2026-12-19
- CNC program: a cross hole close to the bore entrance. The stroke used to need
  5 mm before the cross hole, so a cross hole less than 5 mm below the entrance
  was refused, and one just past 5 mm let the turning tip come up to 0.1 mm from
  the entrance. Now the turning tip always stays at least 2 mm inside the bore:
  when the cross hole is closer, the stroke turns back at 2 mm (the same rule as
  1 mm above the bottom of a blind bore). Refused only if the cross hole starts
  less than 2 mm below the entrance. The page shows a note, the program header
  says so, and all four controllers check it (alarm 2, "CROSS HOLE TOO CLOSE TO
  THE ENTRANCE"). Found by running real cross-hole cases (NOGA field trials
  and published case studies) through the program.
- Cross-hole speeds: the starting RPM of the cross-hole brushes is raised to
  the range real jobs run at (Ø1.5 9000–11000, Ø3 8000–10000, Ø5 8500–10000,
  Ø7 7500–9000, Ø11 6500–8000). The material and grit corrections are the same.
- CNC program: deep cross holes. When the brush is too short for the depth,
  the page no longer refuses the job if the main bore leaves room for a holder
  to follow the shank in: it warns "Long holder needed" (how far the holder
  enters the bore, and its nose diameter), the program header says so, the
  reach check in all four controllers allows for it, and the drawing shows the
  slim holder in the bore. The job is refused only when the bore is too narrow
  for a holder.
- SINUMERIK: the program now uses its own local variables (DEF REAL UF_DEPTH,
  UF_RPM, ...) instead of R100–R131. R-parameters are shared by every program on
  the machine and some machines have fewer than 100 of them, so the program
  could overwrite the shop's values or stop with an alarm.
- The safety line in every program no longer says "not for threaded bores"
  (UFIBER deburrs threaded ports): it says to keep the brush on the bore axis
  and to check the threads on the first part.
- The "New" pop-up's code sample uses FANUC syntax and the current speed.

## 1.10.1 – 2026-12-19
- CNC program: the controller can be changed again on noga.com. On the site
  the guide runs in a sandboxed frame where the browser does not let it save
  anything, and the choice was read back from that empty storage, so FANUC
  stayed selected whatever was clicked. Saved choices are now also kept in
  memory for the visit, so the controller and the machine settings (coolant
  code, program number, dwell, safe Z) follow every click on the site too.

## 1.10.0 – 2026-12-19
- CNC program for main bores above Ø20 mm. Cross-hole brushes stop at Ø20, so
  NOGA uses a surface brush without its sleeve, on a shank (the same method the
  speeds calculator recommends). The CNC tab used to say "No cross-hole brush"
  here; it now builds the program, for FANUC, SINUMERIK, OKUMA and MAZAK.
  - Every surface brush that fits the bore can be picked (Ø15, Ø25, and Ø40,
    Ø60, Ø100 in larger bores). The largest one is marked as recommended.
    Speed and feed come from the calculator, the max RPM from the brush.
  - When the brush leaves 1 mm or more of radial room, the strokes become
    helical turns around the bore axis (G02 with CW rotation, G03 with CCW),
    at most 10 mm of stroke per turn. The default orbit keeps the brush 1 mm
    off the wall at rest, so the fibers spread the rest of the way; the
    customer can change it (0 = strokes on the axis). The brush is on the
    axis whenever it is stopped, starts or stops.
  - The shank is in the program header. The long-reach shank (L120) is
    used automatically when the tip has to go deeper than the standard one
    reaches.
  - New program alarms: brush (at this orbit) does not fit the bore, and
    orbit radius or turns not valid. "Bore bottom too close" is now "bore end
    too close", because it also covers a through bore's exit.
- "Brush works: Cross hole / Whole bore". The whole-bore option polishes or
  deburrs the full main bore: the stroke runs from where all fibers are inside
  the bore (or the cross-hole start, if that is higher) to 1 mm before the
  bottom of a blind bore or the exit of a through bore (new field: bore
  length). Works with both the cross-hole brush and the surface brush.
- Send link carries the brush, orbit, whole-bore choice and bore length.
- Tests: the CNC simulator now also runs surface-brush, orbit and whole-bore
  programs in all four dialects (helical arcs, G90/G91, nested loops) and
  checks the orbit never comes closer to the wall than the brush allows.

## 1.9.3 – 2026-12-16
- CNC cycle drawing, redrawn in two views:
  - Left, to scale: the part, the brush and the holder in true proportion.
    It shows the fibers, the shank and the collet nut (30 mm of the shank in
    the collet), using the catalogue fiber length and overall length. A line
    under the drawing gives the sizes (e.g. Ø1.5 mm brush, 50 mm of fibers,
    120 mm overall).
  - The CW / CCW arrow now curves around the collet nut, above the part,
    where it hides nothing. It used to sit under the brush tip, over the
    labels.
  - Right, "Detail A": the stroke zone zoomed (the factor is written under
    it). Every Z is written at its own line: Z0 face, near, the cross hole
    (Ø and center), far and the blind bottom. Labels never touch; one that
    has to move gets a short leader.
  - The drawing is made for the width it is shown at, so its text is real
    13 px on every screen, and it redraws when the window changes size. Label
    widths are measured in the font the page really has, also when the web
    font cannot load.
- CNC fields: typing is never undone. The panel used to rebuild 0.4 s after
  each keystroke. After "2." it reset the field to "2" with the caret in
  front, so 2.64 became 642. A value typed just before moving to the next
  field was lost too. Now the value is taken at once. The panel is updated
  around the field being typed in, never through it, and a field shows its
  value as understood once you leave it.
- Send link stays available when the page shows an error, so the customer can
  send the part to NOGA. Copy and Download stay locked until the error is
  fixed, and a note under the buttons says so. A tap right after typing now
  always lands (buttons are no longer rebuilt under the finger).
- Cross hole near the bottom of a blind bore (NOGA's practice from field
  trial FT24): when the bottom is less than 5 mm past the cross hole, the
  stroke ends 1 mm above the bottom instead of 5 mm past the hole, and the
  page says so. Before, such parts were blocked. It is refused only when the
  tip cannot pass the far edge of the cross hole and stop 1 mm above the
  bottom. All four controllers compute the same thing (alarm 3 is now "BORE
  BOTTOM TOO CLOSE TO THE CROSS HOLE").
- Tests:
  - The simulator now also runs shortened blind-bore strokes, and checks they
    pass the cross hole and stop 1 mm above the bottom.
  - New browser tests: typing with a pause after the dot; typing fast across
    fields and then Send link; the shortened stroke; Send link while Copy is
    locked.
  - The drawing test checks that the brush is to scale, and that no label
    covers another label, a dimension line or the rotation arrow, in every
    frame of 14 parts, in mm and inch, at wide and phone widths.

## 1.9.2 – 2026-12-16
- New: "Send link" next to Copy program and Download. The link opens the CNC
  tab with the same program: material, bore, cross hole, depth, blind
  bottom, both sides, strokes, grit, speed and feed, controller, units and
  machine settings. On phones it opens the share sheet; elsewhere it copies
  the link. The controller, units and settings in a link apply to that visit
  only and do not replace the visitor's own. Works on noga.com the same way
  as a setup link (#ufiber=...). No "New" pop-up over a shared program.
  tests/cnc_sim.test.js checks that hundreds of random links reopen exactly
  the same program on a device with other settings, and that bad links are
  ignored.
- Cycle drawing: the fibers are straight (a rectangle) while the brush is
  stopped and flare out only while it turns. An arrow under the brush shows
  the direction of rotation, with CW or CCW (seen from the spindle, so the
  near side moves left for CW).
- "Your part": the cross-hole diameter box lines up with the depth box (a
  field next to one with a hint sat lower), and the four option cards are
  the same height ("Through: open bottom").

## 1.9.1 – 2026-12-16
- Fix: in inch mode, a part right at a limit (cross hole 1 mm above a blind
  bore's bottom, or at the brush's full reach) made the program stop with
  its safety alarm although the page said OK, because inch values are
  rounded to 4 decimals. The program's checks now allow for that rounding
  (0.002 mm / 0.0003 in); the page still checks the exact sizes and keeps
  copy and download blocked past a limit.
- New test: tests/cnc_sim.test.js writes the program for random cross-hole
  jobs on all four controllers, in mm and inch, runs each one in a small
  interpreter for its dialect and checks NOGA's cycle (insert stopped past
  the burr, start inside the bore, strokes, stop, reverse, stop, withdraw
  stopped), the 5 mm clearance, speed and feed, and that the program's
  alarms agree with the page. 20,000 programs pass with N=2500.
- The cycle drawing: larger and easier to read on phones; labels no longer
  overlap on small or deep holes (cross-hole size outside the part, near and
  far points beside the bore, bottom on the other side); the brush is no
  longer cut off.
- The "New" pop-up shows the UFIBER cross-hole brush, and its code sample
  fits a phone screen.
- CNC tab: before a bore is entered, the brush card shows the brush and the
  three steps to a program.
- "Cross-hole depth" label, with the hint "From Z0 to the center of the
  cross hole".
- Inputs show a focus ring when tabbing with the keyboard.
- The second column on the CNC and Speeds & feeds pages lines up with the
  first (it sat 16 px lower).

## 1.9.0 – 2026-12-16
- CNC program: an animated drawing of the cycle with the customer's own
  sizes (Z0, cross-hole depth and diameter, main bore, near and far points,
  stroke length, blind-bore bottom). It plays the same moves as the program:
  insert stopped past the burr, start CW, the strokes, full stop, CCW, the
  strokes, full stop, withdraw stopped, with the spindle state and a caption
  for each move. Plays once on its own; "Play the cycle" replays it.
- Strokes per direction is now a number (1 to 9) with − / +, default 2. Above
  3 it says that NOGA recommends 2 to 3, and it shows the total for both
  directions.
- "Cross hole opens: one side / both sides" and "Main bore: through / blind"
  are now cards with a small sketch of each.
- CNC program: a "Program units" mm / inch switch right under the controller
  choice. It is the same setting as the mm / inch switch in the header: all
  sizes, the feed and the program change together, and the hint says which
  machine mode to run it in (G20, or G70 on SINUMERIK).

## 1.8.0 – 2026-12-16
- New: "CNC program" has its own tab in the top menu (in "More" on phones).
  Pick the material and enter the main-bore diameter; the guide picks the
  cross-hole brush with the same engine as "Find a tool" (grit can be
  changed), then builds the same FANUC / SINUMERIK / OKUMA / MAZAK program
  with speed and feed from the speeds calculator. A cross-hole job already
  open in "Find a tool" carries over. Bores outside the cross-hole brush
  range say which brush NOGA uses instead. "Speeds & feeds" has a
  "CNC program" button for cross-hole brushes.
- New: a one-time "New: ready-to-load CNC programs" pop-up for visitors,
  shown once per device until 15 January 2027, not on shared setup links.

## 1.7.0 – 2026-12-16
- New: a ready-to-load CNC program for the cross-hole brush. Under a cross-hole
  setup on a machining centre, "CNC program" builds a subprogram for FANUC
  (Macro B), SINUMERIK 840D, OKUMA OSP or MAZAK EIA/ISO, the same four
  controllers as NOGA MT's UBACK configurator. It runs NOGA's cycle: insert
  the brush stopped to 5 mm past the cross hole, start clockwise inside the
  bore, pull back and push forward through the intersection 2 or 3 times,
  stop fully, the same counter-clockwise, stop fully, withdraw stopped.
- The customer only adds what the setup does not know: the depth of the cross
  hole from the face, through or blind bore, and whether the cross hole opens
  on one side or both. Bore sizes come from the job. Speed and feed come from
  the speeds calculator and can be changed; the program then marks them as the
  customer's values and keeps the calculator's. Machine settings (coolant
  code, program number, dwell, safe Z) are kept on the device.
- The page and the program both refuse to run above the brush or spindle
  maximum RPM, with a stroke that would start outside the bore, into the
  bottom of a blind bore, beyond the brush's reach less 30 mm of grip, or with
  a cross hole too large for the main bore. Copy and download are blocked
  until it is fixed, and the program itself stops with an alarm.

## 1.6.42 – 2026-12-15
- A chamfer is now its own feature, "Chamfer or countersink", and gets the
  End brush with the 45° tip. Its 90° point seats in a 45° chamfer. The steps
  say to run it along the centreline of a narrow pocket or slot, so the tip
  works both sides at once, and to measure the chamfer afterwards. Before,
  "line marks on a 0.17x45 chamfer" around an 8.9 × 2.54 mm pocket in SS316 was
  read as a groove and got a Ø6 surface brush. The 45° End brush is what did
  the job at the customer.
- "Line marks" is read as a tool-mark job. A "chamfer cutter" or a burr "after
  chamfering" does not make the job a chamfer job.
- New tested application: SS316 pocket chamfer 0.17 × 45°, UF6750 (#1200, 45°
  tip), 9,500 RPM, 600 mm/min, engagement 0.05 mm, wet. Line marks from the
  chamfer cutters removed and the finish accepted (NOGA field trial, Dec 2026).
  It is listed first under "Similar applications" for this job.

## 1.6.41 – 2026-11-18
- A depth is no longer read as a hole size. "Cross hole is 1.625" deep" came
  out of the reading twice: as the 41.3 mm depth and again, unconverted, as a
  Ø1.625 mm cross hole. The setup then gave an 11.63 mm stroke and warned that
  the Ø12.7 bore was "more than three times the cross hole". A diameter that is
  just the depth in inches is now dropped, so the stroke reads "cross hole + 10
  mm" until the real size is known; Claude's reading is told the same; links
  made before this open without the false cross hole; and the same numbers
  typed in by hand get a "Check the cross-hole size" warning. Found on a 15-5 PH
  cross hole from MSC (Houston).
- The quick reading on the device also got that email wrong, three ways:
  ".500" hole" was 500 inches (a 12.7 m bore), "1.625" was dropped as the grade
  number 625, and the same "1.625" made the part Inconel 625. Inch sizes
  written with a leading dot are read as inches, decimals are never grade
  numbers, and a number said to be deep or a depth goes to the depth only.
  Material numbers such as 1.4301 still count.
- Five tested-application titles had broken characters, e.g. "Pipesï¼ˆSUS)".
  They now read "Pipes (SUS)", "Mold (Cooling hole)", "Cylinder head (Oil
  gallery)" and so on.

## 1.6.40 – 2026-11-16
- "Ask about this setup" on the website answers again. It came back with
  "Claude sent back an empty answer" every time: Claude Haiku 5.5 thinks before
  it answers, the thinking counts against the output limit, and the chat sent
  no limit, so the site used its 256-token floor. Claude spent all of it
  thinking and never wrote the answer. The chat now asks for 2,000 tokens, the
  site never allows fewer than 1,024 (most 4,000), and a reply cut off before
  any text says so instead of reading as empty.

## 1.6.39 – 2026-11-16
- "Ask about this setup" on the website no longer answers every failure with
  a bare "Something went wrong — try again". It now says what happened: a page
  that has expired asks to be reloaded, a request blocked by the site's
  firewall names the HTTP status, a refused API key says so, and anything else
  shows its code, e.g. "(upstream_400)". Found when the chat failed twice on a
  42CrMo4 face polishing setup with no hint why.

## 1.6.38 – 2026-11-16
- A face wider than about 67 mm no longer says it is "wider than one Ø100
  pass can cover" when Ø100 covers it, and a smaller brush no longer asks for
  a 105–140 mm brush that does not exist. Ø100 on a 70 mm face now says it
  covers the face in one path but reaches about 15 mm past each edge, so check
  for steps or teeth there, and that a ring-shaped face (flange, washer,
  sprocket) is often better with a smaller brush following the ring. The step
  list says "one path" instead of parallel passes when the brush covers the
  area. Found on a 42CrMo4 sprocket face (Ø70, Ra 0.08).
- Reading an email or drawing: a ring-shaped face with a large centre bore is
  sized by its radial band, (outer Ø − bore Ø) / 2, not its outer diameter.
- Surface brush coolant now comes from the NOGA row for the material. 42CrMo4
  / 4140 quenched and tempered showed "Air or wet"; NOGA's row says "Wet
  preferred".
- "Similar applications" no longer says tested jobs used other grits "not
  #400" when one of the listed cases (SCM440, UF1325) used #400.
- Polishing setups no longer talk about burrs: the speed band, "why these
  parameters", the rotation note, the grit alternatives, the chat answer on
  depth and the diagram now speak of the previous marks and the finish.
- A target of Ra 0.1 µm or finer adds a note: the brush follows the surface,
  so start from a fine finishing pass, run the whole grit sequence and measure
  after each grit.

## 1.6.37 – 2026-11-15
- A surface brush size set in the link (for example Ø25 for a 28 mm wide
  band) now says it was chosen for the job and that the area is covered in
  overlapping passes. Before, it showed the width rule ("28 mm × 1.5 rounds up
  to Ø25"), which did not add up.

## 1.6.36 – 2026-11-09
- Nickel-based alloys (Inconel, Waspaloy, Hastelloy, Incoloy): a surface brush
  on a face or edge now starts at NOGA's cutting speed for the material, not
  the brush's catalogue window (NOGA, Sagi). A Waspaloy 40 HRC shield on a Ø40
  #400 brush was 2,900 RPM (about 364 m/min); NOGA's table gives 25–55 m/min,
  so it is now 200 RPM with a 200–440 RPM range. The setup says why, and the
  AI chat no longer quotes the window speed for these alloys.
- A low spindle limit no longer pushes a nickel-alloy job to a larger brush.
- Unchanged on purpose: cobalt-chrome, cast iron, stainless, titanium and the
  other materials keep the catalogue window, where trials worked (case 89
  CoCrMo at 170–190 m/min, FT09 grey cast iron at 275 m/min). A surface brush
  on a shank inside a bore keeps the window too, because the fibers must
  spread to the wall.

## 1.6.35 – 2026-11-05
- Share links stay short when the setup has a material grade, a replaced
  competitor code, a chosen NOGA row or a changed grit, size or family. These
  used to fall back to the ~200-character base64 form; they are now written as
  extra short parts (`2_ch_cr_ti_m_M4p6A0p4_mc_gTi6Al4V`). Old long links still
  open, and are re-shared in the short form.

## 1.6.34 – 2026-11-05
- Titanium, refined (NOGA, Sagi): the "#400 first, #200 as the second
  option" rule is for medium and heavy burrs. Heavy burrs in titanium now start
  at #400 too (they were #150). Light burrs stay at #400 without the
  "Second option" label.

## 1.6.33 – 2026-11-05
- Titanium with a medium burr now starts at #400; #200 is the second option,
  shown as "Second option — #200" when #400 leaves the burr (NOGA, Sagi).
  Light burrs stay at #400 and heavy burrs at #150. A Ti6Al4V cross hole in a
  Ø4.6 bore is now UF2315 (UF-CH-V-D015-L50), with UF2215 as the second option.
- Better reading of tube and pin drawings. The main bore is the long bore
  along the part's axis; a diameter with a count in front ("6 x Ø3.6") is the
  cross hole, never the main bore; a width with a fit and no Ø ("2.5 H8") is a
  slot, not a hole; holes at different angles around the axis are not one
  hole through both walls. A Ti6Al4V pin (bore Ø4.6, 6 × Ø3.6 cross holes,
  2/2.5 H8 slots) was read as bore Ø3.6 with a Ø2.5 cross hole through both
  walls.

## 1.6.32 – 2026-11-05
- Every chip under "Here's what I understood" can now be tapped and changed,
  as the heading promises. Burr, Machine, Ra and Hole were plain labels, so a
  wrong reading (a cross-hole job read as "Hand tool / E-Pack", burr
  "medium") could only be fixed in the step-by-step view.
- When the machine is not given, a chip says which one is assumed
  ("Machine: not given, CNC machining center assumed"), like the burr chip.

## 1.6.31 – 2026-11-05
- Claude no longer guesses the burr size. It sets it only when the email, a
  photo or the drawing describes or sizes the burr, and otherwise asks. A
  Ti6Al4V cross-hole e-mail with no burr size was read as "medium", which
  moved the grit from #400 to #200.
- When the burr size is not given, the "understood" chips now say so
  ("Burr: not given, light assumed"), because the burr size sets the grit.

## 1.6.30 – 2026-11-05
- A cross-hole job marked "by hand" no longer turns into an End brush. The
  burr sits inside the bore, where no hand-held brush reaches it, and the
  E-Pack takes only End and Point brushes, discs and stones. The guide now
  keeps the cross-hole brush that fits the bore, sets it up for a machining
  centre, and says why. A Point brush on the E-Pack stays one tap away for a
  burr that can be seen at the bore entrance. (A Ti6Al4V pin with a Ø4.6 bore
  was given a Ø5 End brush by hand, which cannot even enter the bore; it now
  gets UF2215 Ø1.5 #200.)
- Claude no longer guesses the machine. It fills it in only when the job says
  where the work will run, and is told that signatures, banners ("less manual
  work"), logos and pictures of tools say nothing about the customer's
  machine. A distributor's e-mail that never mentioned hand work was read
  as hand work.
- The cross-hole diagram no longer shows a made-up cross-hole size when none
  was given ("Cross hole Ø2.3" for a Ø4.6 bore); it says "Cross hole".

## 1.6.29 – 2026-11-03
- A second shared link opened in the same browser tab now shows its own
  setup. Links to the same page differ only after the #, and changing that part
  does not reload the page, so the guide kept showing the first setup (Case 1
  stayed on screen when the Case 2 link was clicked). The page now watches for
  it and reloads the guide with the new setup.

## 1.6.28 – 2026-11-03
- Replies on top of a multi-case email read right. "Case 1: approximate burr
  thickness at the root?" in the answers is a question about a case, not a new
  case; only a line of its own ("Case 1.", "Case 2 – Housing") starts one. Each
  case now takes the reply's answers that are about it, plus the answers about
  no case in particular, so Case 1 of the MCAM reply reads as PP, cross hole,
  0.3 mm (heavy) burr instead of "edge, material not found, width 0.3 mm".
- A burr range written on the line under its question still counts.
- A groove job without the groove width gets a "Groove width needed" warning
  and a "Groove width: not found" chip to tap, instead of quietly showing a Ø6
  surface brush. A 0.3 mm "width" is no longer taken for the groove.
- Claude is told to read or work out the groove width from the drawing.

## 1.6.27 – 2026-11-03
- A width under 1.5 mm no longer sizes a surface brush. It is nearly always a
  burr height or a tolerance in the wrong field (a 0.3 mm burr made a face job
  a Ø6 brush). It is left out with a note, the setup drops to Medium, and the
  brush size is assumed until the real width is entered.
- Claude is told how to size a ring of holes: the radial band the holes
  occupy, because the brush follows the ring; and that a burr, tolerance or
  chamfer size is never a width.

## 1.6.26 – 2026-11-03
- Shorter share links. A typical setup is now written as a few readable codes
  instead of base64 JSON, about 40 characters instead of 200:
  `#ufiber=2_ch_cr_pl_h0p3_M3p96C3p05_mcR10000B4`. Setups with grades,
  overrides or a replaced competitor code keep the long form; old links keep
  working.
- A burr given as a range ("approximately 0.1–0.3 mm") counts by its upper
  value, so 0.3 mm reads as a heavy burr. It used to be missed, and the 0.3 was
  taken as a width.

## 1.6.25 – 2026-10-31
- Corrected (NOGA): the Ø15 brush in the spread test was #2000 (UF1815),
  not #1000. The maker's colour letter M is #2000, the same as UFIBER's.
  CB31M-01550 now converts to UF1815.
- The Ø15 surface brush on a shank fits from a Ø19 bore only in #2000 and
  finer. #1000 and #1200 go back to Ø20 until they are tested. For Ø19
  bores the "Surface brush on a shank" alternative is offered in #2000; from
  Ø20 it stays #1200. The measured-spread note names UF1815 #2000.

## 1.6.24 – 2026-10-31
- Replace page: CB-codes added. They use the same colour letters as UFIBER
  (G #150 … W #1000 … A #6000), so size and grit carry over directly:
  cup brushes CB31#-DDDLL (CB31W-02575 → UF1625), cross-hole
  CB31#-M-DDDLL (CB31A-M-05050 → UF2050), point CB31#-S-DDDLLL
  (CB31G-S-010020 → UF3110), and end brushes CBR#-0520-3 / -A45 (flat /
  angled). Sizes UFIBER doesn't have (e.g. Ø8 cup) go to the nearest size
  that is not larger, marked close.
- These codes are also found in a customer's text or email, and the "Pick
  it" panel has them as a third code type (all ten grits).

## 1.6.23 – 2026-10-31
- Same app as 1.6.22, released again from the cleaned repository history,
  so the latest release no longer depends on the old history.

## 1.6.22 – 2026-10-31
- A cross-hole job that comes back without its two diameters, though drawings
  were sent, gets one more look: Claude is asked only for the two hole sizes at
  the burr, with that job's pictures at the full size budget. What it finds
  fills the job (marked as estimated where it was not read directly) and the
  size question goes away. It counts as a retry, not a new reading.
- A size range written for the burr area ("hole diameter approximately
  Ø3–4 mm") is used — main ≈ the upper value, cross ≈ the lower, both marked
  as estimates — instead of leaving the sizes empty.

## 1.6.21 – 2026-10-31
- No competitor brand or maker name appears anywhere in the app any more:
  not on screen, in notes, in the copied list, in the quote email, in the
  page source or in what the AI writes. Results are labelled "Your item",
  and the "Pick it" panel chooses by code type ("Codes like A21-CB25M" or
  "Codes like CN-CB25MS"). The AI is told never to name a competitor brand,
  even when the customer does.
- A code typed with a brand word in front of it still converts.
- Questions such as "what is your equivalent?" or "convert competitor
  brush codes" now open the Replace page from the offline model.
- A test checks that the shipped page contains no competitor or maker name.

## 1.6.20 – 2026-10-31
- "Don't know the code? Pick it" on the Replace page covers both code
  types: surface brush + sleeve, cross-hole (Ø1.5–11, including Ø9),
  micro-hole (Ø1–3) and side brushes for CN- codes. End-brush choices list
  only sizes that exist (Ø3 and Ø5). Every picker combination (80) is tested.

## 1.6.19 – 2026-10-31
- Wheel and side brushes (W-A11-50/75, SD-…M) now map to the UFIBER radial
  ceramic fiber disc (Ø13–30 × 0.8 mm, UF7…), per NOGA: the nearest disc
  that is not larger, shank UF7030, 6,000–8,000 RPM, never above 9,000.
- "Open full UFIBER setup" keeps the converted disc size, and the program
  check uses the disc speed range.

## 1.6.18 – 2026-10-31
- CN- code grades map the same way as A- codes (NOGA): A12 / pink → #1200,
  A33 / blue → #800. CN-A33-5M and CH-A33-5M both give UF2550.

## 1.6.17 – 2026-10-30
- Competitor cross-reference re-checked against the makers' own data.
- Fixed: the blue Ø7 cross-hole brush (CH-A33-7) covers bores Ø10–14, not
  Ø10–20. Only the red Ø7 (CH-A12-7) goes to Ø20.
- Long (L) cross-hole brushes flag a shank change (Ø4/6/8/12) and the right
  length per colour (170 / 180 mm).
- New: extra-large cross-hole CH-A34-15/20/25 (bores Ø20–35) becomes a
  UFIBER surface brush on a shank; CH-SH-6/8 shanks, CH-P… stones and TM-SH
  lathe holders are recognised.
- New: CN- codes — surface sets CN-CB…MS/HS, cross-hole CN-A12/A33 Ø1.5–11
  (Ø9 → Ø7 or Ø11), micro-hole CB31R/B-S Ø1–3, oil-stone heads
  CN-PB/PO/PM, and the PD, CPD and BD lines. CB31M-01550 → UF1615.
- Competitor codes in what a customer types or drops in (ask box, email,
  drawing text) are found and converted under "Here's what I understood".
  The AI gets those conversions and a convert_competitor_codes lookup.

## 1.6.16 – 2026-10-30
- A Ø15 surface brush on a shank now fits from a Ø19 bore (#1000 and finer),
  instead of Ø20. Source: a spread test of the UF1615 brush (Ø15 #1000). Spinning free at 6,000 RPM without its sleeve, it flared to Ø20
  at mid-length and Ø28.9 at the tips, and it deburred a Ø19 cross hole.
  Coarser grits keep Ø20.
- The setup for a Ø15 brush on a shank shows those measured figures. Between
  Ø19 and Ø28.9 it is no longer marked as an estimate. If the speed is more
  than 10% below 6,000 RPM, the setup says the fibers spread less.
- "Surface brush on a shank" is offered as an alternative from Ø19 only. It
  used to appear from Ø14, where there is no data.

## 1.6.15 – 2026-10-30
- When a face, seal or polishing job states no width, Claude now works it out
  from the drawing's other dimensions instead of leaving it empty: for a round
  seal or face around a port, hole Ø + 2 × each land and groove dimensioned
  "all around" (Ø.250 hole, .060 land, .115 groove → about Ø15 mm). The brush
  is sized from that, as from a stated width. On the MCAM membrane this gives
  Ø25 instead of the Ø40 default.
- An estimated size is shown as one: "Width (est. from drawing) ≈15 mm" on the
  chip, a note on the setup, and Medium confidence until someone confirms it.
- Size chips can be edited in place: tap Bore, Cross hole or Width, type the
  size, OK. A typed size replaces an estimate. A face job with no width shows
  "Width: not found" to tap, instead of quietly assuming Ø40.

## 1.6.14 – 2026-10-30
- The AI allowance per visitor is a setting: Settings → UFIBER Guide →
  "Readings per visitor per hour" (default 20, 5–500).
- Only the first request of a reading counts. Its retries (a lighter picture
  set, a firmer question) have their own, looser allowance, so one difficult
  email no longer uses up three or four readings.
- The hour is a fixed window. Every request used to restart it, so someone
  who kept trying stayed locked out.
- When the site's allowance is used up, the message says so, with the limit
  and how many minutes are left, instead of "Too many requests". Claude being
  overloaded (529) is reported as such.

## 1.6.13 – 2026-10-30
- The setup page has a way out. "← Back to the email" returns to the reading
  with the attachments and the case buttons still there; "+ New application"
  forgets the job and starts clean (the machine and units are kept), the same
  as Clear on the first page.
- A setup made from a multi-case email says which case it is for, with a
  button to set up the next one straight from the setup page.

## 1.6.12 – 2026-10-30
- Claude is told where cross-hole sizes come from: the two holes that meet at
  the burr. Entry counterbores, port and fitting bores, threads, outside
  diameters and flanges are not the main bore, and a size stated in words for
  the burr area outranks a number picked off the drawing. On the MCAM adapter
  it had taken the Ø.685" flare port (Ø17.4) as the main bore.
- A main bore more than three times the cross hole gets a warning ("Check the
  main bore size"), drops to Medium confidence, and the reading asks whether it
  is really the bore at the intersection.

## 1.6.11 – 2026-10-30
- A reading that came back as not-quite-JSON ("bad_json") is read anyway when
  it can be: the first complete object is taken, past a code fence, a
  sentence around it, a trailing comma, or one object per case.
- If it still can't be read, or was cut off by the length limit, Claude is
  asked once more, with the same pictures, for exactly one short object for
  the job being set up. Readings may use up to 2,000 tokens.
- Case names in a multi-case email are cut at a word, not mid-size.

## 1.6.10 – 2026-10-30
- The competitor page is now called "Replace competitor": the menu, the
  mobile tab bar, the home tile ("Switching from a competitor?"), the page
  heading, the Elementor widget and the settings screen.

## 1.6.9 – 2026-10-30
- The pictures sent with a reading now share one size budget (about 1.1 MB
  together, about 1.5 MB as sent). Many hosts drop any request over 2 MB
  without a word (PHP post_max_size); the endpoint then saw an empty request
  and the reading came back "empty".
- The endpoint now says "too_large" when a request was dropped for its size,
  instead of "empty".
- If the pictures together are still refused, the guide tries again with the
  job's first picture alone before falling back to the text, and says so.
- Settings → UFIBER Guide shows the server's request limit (post_max_size),
  with a note to raise it to 8M if readings with pictures fail.
- No stray full stop under the case name in a multi-case email.

## 1.6.8 – 2026-10-30
- An email with several jobs ("Case 1 … Case 2 …") now offers each one. The
  guide starts with Case 1 and shows a button per remaining case, named by
  its part and material ("Set up Case 2 — Membrane family, PET-P"). One tap
  puts that case's text in the box, with the notes that apply to every case
  ("all parts are plastics, BT40 machines") and without the signature, and
  reads it with Claude.
- Pictures pasted into an Outlook email are matched to their case from where
  they sit in the email body. The case being set up sends its own pictures
  to Claude first.

## 1.6.7 – 2026-10-30
- Pictures are shrunk to what Claude actually reads (1568 px on the long edge,
  under 0.9 MB) before they are sent. Three full-size drawings in one request
  made the site's AI endpoint fail with "unreachable".
- If a reading with pictures still fails on the way, the email text is read on
  its own and the page says the drawings were not seen, instead of showing
  only an error.
- The error says what actually happened: no connection, a timeout, a web-server
  status (e.g. 413 too large) or the endpoint's own reason, instead of
  "unreachable" for all of them.
- The site endpoint allows the PHP request to run past the host's default 30 s
  while it waits up to 45 s for Claude.

## 1.6.6 – 2026-10-30
- Pictures from an Outlook email keep the email's order. They were sorted by
  file size, so with four pictures and room for three, the first job's drawing
  could be the one left out.
- Whole pictures go to Claude before the title-block zooms. Each large picture
  used to bring its own zoom, so three slots held one drawing and its zoom plus
  one more picture.
- An email with several jobs ("Case 1 … Case 2 …") asks Claude for the first
  job only, from its own text and pictures, so Case 2's material or drawing
  can't fill in Case 1.
- Inch sizes written the American way read correctly: "Ø.156" is 0.156 in
  (3.96 mm), in typed text and in what Claude is told to look for on drawings.

## 1.6.5 – 2026-10-30
- Outlook .msg files now give up their pictures. A drawing pasted into the
  email body is stored as an attachment inside the .msg; it is read out and
  passed on like a dropped image or PDF. Pictures under 12 kB (signature logos)
  are left out and the four largest are kept. The status line says how many
  drawings were found instead of asking for the file to be dropped again.
- A labelled material wins. "Material : NPP" and "all part materials are
  engineering plastics" set the material, even when the email also mentions
  stainless or ceramic in passing.
- "We need fine grits type ceramic" is the brush, not the part. It used to make
  a plastic part "Carbide / ceramic / glass".
- Plastics read: PP, NPP, PET / PET-P, PVDF, PFA, PPS, PEI, PAI, UHMW, PVC,
  polypropylene, Ertalyte, Ketron, Techtron and plural "plastics".
- Sizes have to look like sizes. With no diameters in the email, the offline
  model filled a cross-hole job with any two numbers — "BT40" and the part number
  "15-430509-00" became a Ø40 bore and a Ø15 cross hole. Now only numbers it
  places as a size, or that carry Ø, dia, mm or ", count.
- An email describing several jobs ("Case 1 … Case 2 …") gets a note that the
  guide sets up the first and how to set up the next.
- When reading with Claude fails, the message says why instead of only
  "Something went wrong".

## 1.6.4 – 2026-10-19
- Workpiece grades are read and kept. "AW5083, AW7075" shows as
  "Aluminum (Wrought) · AW-5083 + AW-7075" on the chip, in the setup summary,
  in shared links and in the text sent to the AI chat.
- The grade picks NOGA's row. Wrought aluminium is two rows: 5083 (and other
  1xxx/3xxx/5xxx grades) now runs on the not-hardenable row, 7075 (2xxx/6xxx/
  7xxx) on the hardenable one. A mix stays on the slower hardenable row and
  says so, with the speed overlap taken from the table (Vc 165–320 m/min for
  5083 + 7075 polishing).
- A second material in the same job is no longer dropped. "AW5083, AW7075 and
  stainless 1.4301" sets up the aluminium and keeps the stainless as "Also in
  this job". One tap sets it up next, and the aluminium waits its turn.
- The AI reading picks the material the customer said to start with, quoted
  replies included, and no longer asks whether another material shares the
  setup. A question about a material that already has its own setup is dropped.
- Offline reading: the Czech "Předmět:" (Subject) header read as EDM and made
  the job "Hard / EDM"; "CNC milling center" now reads as a machining centre;
  a bare 2024 is a year unless it carries a temper or an AW.
- A link to a polishing setup no longer carries a burr level.

## 1.6.3 – 2026-10-16
- Cross-hole jobs on a lathe or Swiss-type machine get their own setup. The
  steps stop and lock the main spindle, put the brush in an axial live tool on
  the bore axis and program the feed in mm/min (G98), instead of "position
  above the bore".
- The live-tool speed is checked. With no maximum entered, a brush that needs
  more than 6,000 RPM is flagged, with makers' figures (Citizen L20 front tool
  7,500, Star SR-20R IV 8,000, Tornos Swiss GT 13 6,000). Within 15% of the
  target it can be trialled; further below, the guide asks for a speed
  increaser and drops confidence to Low. Shank set-ups get the same check;
  other brushes get a note.
- The cross-hole drawing follows the part: a bar lying on its side with the
  brush coming in from the end on a lathe, openings on both walls for a hole
  drilled through, and the slot drawn and labelled next to the cross hole.
- New inputs: "goes through both walls" and a slot that opens into the bore
  (width and length). They are read from an email ("on the diameter", "both
  sides", "1.016 slot with length of 1.5 mm"), shown as chips, kept in shared
  links and used for the stroke.
- A through cross hole over 70% of the bore is now a warning, not a note.
- Below the Ø3.5 range the Ø1.5 brush no longer says the bore is "inside this
  brush's working range"; it says the choice rests on NOGA's Ø2.6 mm case. The
  failed field trial in a Ø3.1 L605 bore is passed on in the warning.
- Reading: "a hole … opens in the reamed hole" is a cross-hole job, a repeated
  bore size no longer becomes the cross hole as well, and L605, Haynes 25 and
  MP35N read as cobalt alloys.

## 1.6.2 – 2026-10-16
- A stated burr height is now read as the burr. "Burr height: approx. 1 mm" in
  a customer email used to become "Width 1 mm" with the burr left as light, so
  a burr five times what fiber is built for got no warning at all.
- The measured height sets the burr size (over 0.2 mm is heavy), shows on the
  Burr chip ("heavy · 1 mm"), travels in a shared link, and on the setup gives
  a named warning with how far over it is, and Low confidence.
- The offline model could write into the sizes the keyword reading had found;
  it now works on a copy, so a burr height it mistakes for a width is removed.
- Picking a burr size by hand replaces a measured one.

## 1.6.1 – 2026-10-16
- One main button on Find a tool. It reads the description or the attached
  email, then turns into "Show my setup" once nothing is missing. The separate
  "Read with Claude" and "Show my setup" buttons are gone.
- Once the job is read, the button and Clear move under "Here's what I
  understood", next to the chips they act on. Clear is now a real button
  instead of faint text.
- No more "Claude is reading…" or "Read by Claude" lines; the button shows
  "Reading…" while it works.
- A Share link button at the top of "Your starting setup": it copies a link to
  the exact setup, or opens the share menu on a phone.
- "Cross hole Ø10 into Ø16.5 bore" read the bore as Ø10: the offline model
  overwrote the sizes the keyword reading had right. The keyword sizes now win.
  The app's own first example had the same fault.

## 1.6.0 – 2026-10-09
- Settings now shows what the AI has cost: requests this month, split between
  document readings and chat replies, the exact token counts Anthropic reported,
  and an estimated cost at published list prices.
- A month-by-month table appears once there is more than one month, and the last
  thirteen are kept.
- The tokens are exact; the money is an estimate and says so, with a link to the
  console, which is the only place that knows what was actually billed. A model
  whose rate is not known still has its tokens counted but is never given an
  invented price.

## 1.5.1 – 2026-10-08
- The AI now sees all 67 tested applications, not only the few the matcher put
  on screen, so it can answer from a real result in a material the tables alone
  would only reason about.
- It is told plainly that a measured result outranks the tables, and to name the
  case when the two disagree.

## 1.5.0 – 2026-10-08
- The AI now works from the product data itself. Every diameter, grit, speed
  window, limit and accessory it is allowed to state is generated from the same
  tables the recommendation uses, so the two cannot disagree. Written out by
  hand, a figure quietly survives the table that produced it being changed.
- Speed ceilings for the point brush, end brush, disc, diamond stone and E-Pack
  are named once and read from there by both the engine and the AI.

## 1.4.0 – 2026-10-08
- A Clear button on Find a tool. Until now the only way to start a different job
  was to reload the page, and anything read from the last one quietly stayed.
- It empties the box and forgets the job, the attachments and the AI reading,
  but keeps the machine and the unit setting: those describe the shop, not the
  job in front of you.

## 1.3.8 – 2026-10-08
- Removing the saved API key is a checkbox now, instead of typing __clear__ into
  the key box. Typing a magic word was never a reasonable way to ask for that.

## 1.3.7 – 2026-10-08
- The tool a customer names is no longer read as their part. "a 3/8 inch hone
  with ceramic abrasive fiber" was setting the workpiece material to carbide and
  the bore to 203 mm, because 3/8 was read as 8 inches and the brush's ceramic
  as the part's material. Both now stay empty and are asked about instead.
- Fractions are no longer split: the denominator of 3/8 is not a measurement.
- The AI is told the same thing: a named brush, hone or stone describes the
  tool, and its size and material never belong to the part.

## 1.3.6 – 2026-10-08
- The key box checks one thing again: that a key starting sk-ant- is present,
  which is what Anthropic's documentation states. 1.3.4 removed every check
  after two releases had refused valid keys, and the result was that the error
  message displayed above the box could itself be saved as the key.
- The rejection message no longer reads like something to paste back in.

## 1.3.5 – 2026-10-08
- A rejected key now reports how long the key it sent was, and its first and
  last characters, so it can be compared with the console. A key that arrived
  incomplete looks identical to one that is simply wrong, until you can see it.
- Added an optional Workspace ID, which Anthropic requires for a key that spans
  more than one workspace.
- The test request and the live one now build their headers the same way, so a
  passing test means the real calls will work too.

## 1.3.4 – 2026-10-08
- The key box no longer judges what a key should look like. Two releases spent
  refusing valid keys on the strength of a guessed format; the format is not
  ours to guess. The paste is cleaned and kept.
- A "Test the API key" button sends one tiny request and reports exactly what
  Anthropic answers — key rejected, wrong model name, out of credit, or working.
  That is the only check that means anything.

## 1.3.3 – 2026-10-08
- Fixed properly: a single byte that is not valid UTF-8 anywhere in the pasted
  text made the key search return nothing, so a perfectly good key was refused.
  The search is now byte-wise, ignores line breaks, and the error says how many
  characters actually arrived — 0 means the box was empty when you saved.
- The key box now asks browsers not to autofill it with a saved password.

## 1.3.2 – 2026-10-08
- Fixed: a pasted API key was rejected when it carried an invisible character,
  a smart quote, or the whole define(...) line from the instructions. The key is
  now taken out of whatever was pasted, and a key already saved survives a bad
  paste instead of being wiped.

## 1.3.1 – 2026-10-08
- The API key can now be entered on the settings screen, for sites where
  wp-config.php cannot be edited. It is stored encrypted with this site's own
  salts, so a stolen database alone cannot read it, and it is never shown back
  in the page — only the last four characters.
- wp-config.php still wins where it is set, and is still the safer place.

## 1.3.0 – 2026-10-08
- The guide's AI features now work on your own site. Until now the summary, the
  follow-up questions and reading a customer e-mail or drawing only ran inside
  the claude.ai preview; on a real site that code returned immediately and
  visitors saw none of it. A new endpoint in the plugin is that missing bridge.
- Switch it on under Settings -> UFIBER Guide, once an API key is set in
  wp-config.php. The key is never read from the database.
- Without a key, over the hourly cap, or with the network down, the guide falls
  back to its offline model and the visitor sees no error.
- The model reads language and explains. Speeds, feeds and item numbers still
  come from the guide's own tables, and it is given no way to change them.
- The app source is now in the repository under src/, with a build that
  reproduces the shipped file byte for byte.

## 1.2.1 – 2026-10-05
- Usage rows are deleted automatically after one year, by a daily scheduled job. The admin screen says so, so export anything worth keeping.
- The write endpoints now require a token this site issues for its own embedded guide, and are rate limited per visitor: 120 usage events and 10 shared applications an hour.

## 1.2.0 – 2026-10-05
- Usage data, stored in your own site and nowhere else. Settings → UFIBER usage.
- Structured usage events (task, material, tool family, item number) are written only when you switch collection on. They never contain anything a visitor typed.
- A "Send this application to NOGA" button lets someone share a description deliberately: the exact text is shown first and can be edited, and nothing is sent until they press Send.
- The standalone and offline copies send nothing at all.

## 1.1.35 – 2026-10-05
- The stroke figure now says where it comes from: the cross hole plus 5 mm clear on each side.

## 1.1.34 – 2026-10-05
- Clarifying questions now follow the language of the job description. A Czech e-mail signature under an English request was switching the questions to Czech while the rest stayed English.
- A cross-hole reading no longer shows a third diameter chip that just repeats the cross hole.

## 1.1.32 – 2026-10-05
- Outlook .msg files are now parsed properly. They were read as raw bytes, which produced bore diameters that were not in the message at all.
- Phone numbers, e-mail addresses and web domains in a signature no longer count as job details: +420 was being read as 420 stainless, and a cncbastards.cz address as a CNC machine.
- The model no longer supplies a material or machine unless the text actually mentions one. An empty chip you can tap beats a wrong value that changes every speed.

## 1.1.30 – 2026-10-05
- The grit chart is now presented as a starting point, and a result proven on a part takes precedence over it.
- When a tested application in the same material used a different grit from the recommendation, the result says so.

## 1.1.29 – 2026-10-05
- Added the UF2670 aluminum cross-hole application: Ø7 #1000 through a Ø12.4 mm bore, 68 mm deep, at 6,000 RPM and 480 mm/min.

## 1.1.28 – 2026-10-05
- Reverts 1.1.27. The app content is identical to 1.1.26; the case-study additions have been removed.

## 1.1.27 – 2026-10-04
- Case matches now show the grit one step coarser and one step finer, with the parameter change each needs, from the NOGA test records.

## 1.1.26 – 2026-10-04
- Learn gained a section on reducing burr size at source: cutter condition, edge angle, cutter style, rotation direction, order of operations, and the effect of feed and depth.

## 1.1.25 – 2026-10-04
- Learn gained a technique section: sizing the brush to the surface, why more passes beat a slower feed, which way to rotate, and working a heavy burr down in stages.
- Surface jobs now say when the chosen brush is narrower than the face.
- Cross-hole advice is specific: take the speed to maximum first, then add passes, and the two stroke directions are explained.

## 1.1.24 – 2026-10-04
- Corrected the finish advice: a faster feed does not give a finer finish. NOGA's polishing feed is below the deburring feed in every material row.
- Learn gained the four ways to turn the process up or down, with the limits that cap each one.

## 1.1.23 – 2026-10-04
- Fixed: the "Right / Too deep" captions on the engagement diagram ran past the edge and were cut off. They now sit above each illustration and fit.

## 1.1.22 – 2026-10-04
- Ceramic fiber disc: the safety and maintenance guidance from NOGA MT is now carried in the app — guarding, inspection before use, run-out check, dust extraction to protect guideways, and dressing only with a diamond dressing tool. Learn gained a disc section.

## 1.1.19 – 2026-10-04
- On the Products page the photo now shows the fibers in the colour of the grit you pick, so the picture matches the item number.

## 1.1.18 – 2026-10-04
- Ceramic fiber disc photo restored to its upright orientation; the sleeve is presented at a gentler angle.

## 1.1.17 – 2026-10-04
- Grit swatches now use the real fiber colors rather than the catalogue colour names, so #800 reads teal, #1000 cream and #2000 khaki as the product actually looks.
- Products page shows the official grit progression graphic, and the sleeve and disc photos are angled to match the other product shots.

## 1.1.16 – 2026-10-04
- Photos added for the face sleeve and the BT-type floating damper. Every card on the Products page now shows a real NOGA MT product photo.

## 1.1.15 – 2026-10-04
- Official NOGA MT photos for the 90° angled end brush, ceramic fiber disc, ceramic diamond stone and the Portable E-Pack. Every product card now shows a real photo.

## 1.1.14 – 2026-10-04
- The item decoder now recognises sleeves, shanks, disc clamping shanks, floating dampers and the E-Pack, and no longer reads a disc shank (UF7030) as a disc. Codes outside the disc grit range are rejected.

## 1.1.13 – 2026-10-04
- Products page now shows the correct isolated product photo for each family, with nothing cropped; the two end-brush cards no longer share one picture. Grit scale caption no longer clipped.

## 1.1.12 – 2026-10-04
- Fixed: the ceramic fiber disc could be offered in grits finer than #1000, which NOGA does not make. It now stays within #150–#1000.

## 1.1.11 – 2026-10-04
- The offline cache name is stamped with the release version again, so an installed copy no longer keeps serving an older build.

## 1.1.10 – 2026-10-04
- Fixed: the offline cache name was not being updated on release, so an installed copy could keep serving the previous build.

## 1.1.9 – 2026-10-04
- Releases can now be published from the Actions tab with nothing to edit or upload.

## 1.1.8 – 2026-10-04
- Products page now shows the NOGA MT application photos and the catalogue grit scale.
- "Copy link to this setup" shares a recommendation; the link reopens it, on the site or standalone.
- The guide can be installed and used with no connection when opened as its own page.

## 1.1.7 – 2026-10-04
- Pressing "Read my application" with an empty box now says what to type instead of doing nothing.
- Added a skip-to-content link and keyboard focus handling, so the guide can be used without a mouse.

## 1.1.6 – 2026-10-04
- The settings screen now installs an available update directly, instead of only linking to the Plugins screen.

## 1.1.5 – 2026-10-04
- Fixed: a release could stay invisible to sites if the version in the repository was not bumped before tagging. The release builder now stamps the version into the source, and the update check falls back to the release tag.

## 1.1.4 – 2026-10-04
- Home page now shows the four NOGA MT application photos from the UFIBER catalogue instead of drawn tools, and they also appear on phones.

## 1.1.3 – 2026-10-04
- Update check no longer reports a failure when a release was found but a side request to GitHub failed.

## 1.1.2 – 2026-10-04
- Version and build date shown in a footer, on screen and on printed setup sheets.

## 1.1.1 – 2026-10-04
- Cross-hole animation: the counter-clockwise phase now runs both strokes, matching the clockwise phase.

## 1.1.0 – 2026-10-04
- Built-in offline UFIBER model: reads a job description in 13 languages and answers questions about the setup on the device, with no API.

## 1.0.0 – 2026-10-04
- First release.
