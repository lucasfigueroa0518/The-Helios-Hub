// Build the blind rating page from results/*.json: every candidate from both writers, shuffled per topic, no writer,
// truth or chooser shown. Lucas marks the best and any he'd accept; picks save to the artifact's db (ratings/<key>).
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = process.argv[2];
const RES = process.argv[3] ?? 'results';
const FRESH = RES !== 'results';
const files = fs.readdirSync(path.join(DIR, RES)).filter((f) => f.endsWith('.json'));
const order = JSON.parse(fs.readFileSync(path.join(DIR, 'topics.json'), 'utf8')).map((t) => t.term);
// Stable shuffle per topic (seeded by the term), so the order never hints at the writer.
const seeded = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const topics = files
  .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, RES, f), 'utf8')))
  .sort((a, b) => order.indexOf(a.topic.term) - order.indexOf(b.topic.term))
  .map((r) => {
    const rnd = seeded(r.topic.term);
    const cands = r.candidates.map((c) => ({ id: c.id, name: c.name, explanation: c.explanation, mapping: c.mapping ?? [], breaks: c.breaks, turn: c.turn }));
    for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    return { key: r.topic.term.replace(/\W+/g, '-'), term: r.topic.term, payload: r.topic.payload, candidates: cands };
  });
const data = JSON.stringify(topics).replace(/</g, '\\u003c');

const html = `<title>${RES === "results-r14" ? "Scene Lab Round 14" : RES === "results-r9" || RES === "results-r8" ? "Scene Lab Round 8" : RES === "results-heldout-r7" ? "Analogy Lab Held-out" : RES === "results-r6" ? "Analogy Lab Round 6" : RES === "results-r5" ? "Analogy Lab Round 5" : RES === "results-r4" ? "Analogy Lab Round 4" : RES === "results-r3" ? "Analogy Lab Round 3" : FRESH ? "Analogy Lab Round 2" : "Analogy Rating Lab"}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
/* Layout: one column of topic sheets; each candidate is a row with two controls on the right (best, acceptable). */
:root {
  --bg: #f3f5f2; --sheet: #ffffff; --ink: #18211c; --muted: #5d6b63; --rule: #d9e0db;
  --best: #d9560b; --bestbg: #fff1e8; --ok: #1f7a4a; --okbg: #eaf6ef; --focus: #d9560b;
  --display: "Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif;
  --body: "Source Serif 4", Georgia, "Times New Roman", serif;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #111613; --sheet: #182019; --ink: #e6ece8; --muted: #9aa8a0; --rule: #2b362f;
  --best: #ff8a4c; --bestbg: #33221a; --ok: #5cc98d; --okbg: #17301f; --focus: #ff8a4c; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #111613; --sheet: #182019; --ink: #e6ece8; --muted: #9aa8a0; --rule: #2b362f;
  --best: #ff8a4c; --bestbg: #33221a; --ok: #5cc98d; --okbg: #17301f; --focus: #ff8a4c; color-scheme: dark }
body { background: var(--bg); color: var(--ink); font-family: var(--body); font-size: 16px; line-height: 1.5; }
body::before { content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 10; background: var(--bg); }
.wrap { max-width: 780px; margin: 0 auto; padding-block: 28px 64px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 24px; }
.eyebrow { font-family: var(--mono); font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 0; }
h1 { font-family: var(--display); font-size: clamp(28px, 6vw, 40px); line-height: 1.1; margin: 6px 0 8px; text-wrap: balance; }
.lede { margin: 0; color: var(--muted); max-width: 65ch; }
.bar { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: var(--bg); padding-block: 10px; border-bottom: 1px solid var(--rule); display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; font-family: var(--mono); font-size: 13px; }
.bar .status { color: var(--muted); margin-left: auto; }
.bar a { color: var(--ink); }
.topic { background: var(--sheet); border: 1px solid var(--rule); border-radius: 6px; padding: 20px; display: grid; gap: 14px; min-width: 0; scroll-margin-top: 60px; }
.topic h2 { font-family: var(--display); font-size: 24px; margin: 0; display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
.topic h2 .done { font-family: var(--mono); font-size: 12px; color: var(--ok); }
.lesson { margin: 0; color: var(--muted); border-left: 2px solid var(--rule); padding-left: 12px; }
.cands { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.cand { display: grid; grid-template-columns: 1fr auto; gap: 10px; border: 1px solid var(--rule); border-radius: 6px; padding: 12px; }
.cand.is-best { border-color: var(--best); background: var(--bestbg); }
.cand.is-ok:not(.is-best) { border-color: var(--ok); background: var(--okbg); }
.cand .txt { min-width: 0; }
.cand .nm { font-family: var(--display); font-weight: 600; font-size: 17px; }
.cand .ex { margin: 2px 0 4px; }
.cand details summary { cursor: pointer; font-family: var(--mono); font-size: 12px; color: var(--muted); }
.cand details ul { margin: 6px 0 0; padding-left: 18px; font-size: 14px; color: var(--muted); }
.cand details p { margin: 6px 0 0; font-size: 14px; color: var(--muted); }
.ctl { display: flex; flex-direction: column; gap: 6px; }
.ctl button { font-family: var(--mono); font-size: 12px; padding: 6px 10px; border-radius: 999px; border: 1px solid var(--rule); background: var(--sheet); color: var(--ink); cursor: pointer; min-width: 84px; }
.ctl button[aria-pressed="true"].b-best { background: var(--best); border-color: var(--best); color: var(--sheet); }
.ctl button[aria-pressed="true"].b-ok { background: var(--ok); border-color: var(--ok); color: var(--sheet); }
.ctl button:focus-visible, textarea:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
textarea { width: 100%; box-sizing: border-box; min-height: 56px; font: inherit; font-size: 15px; color: var(--ink); background: var(--sheet); border: 1px solid var(--rule); border-radius: 6px; padding: 8px 10px; }
.note label { font-family: var(--mono); font-size: 12px; color: var(--muted); display: block; margin-bottom: 4px; }
.warn { font-family: var(--mono); font-size: 13px; color: var(--best); }
@media (max-width: 480px) { .topic { padding: 14px; } .cand { grid-template-columns: 1fr; } .ctl { flex-direction: row; } }
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto; } }
</style>
<main class="wrap">
  <header>
    <p class="eyebrow">Explainers · analogy lab · ${FRESH ? "fresh topics · " : ""}blind</p>
    <h1>Pick the analogy you'd ship</h1>
    <p class="lede">For each topic, ${RES === "results-r14" ? "three analogies and up to three real scenes (the concept itself at work in everyday life)," : RES === "results-r9" || RES === "results-r8" ? "three analogies, three real scenes (the concept itself at work in everyday life) and the cards you marked last time," : RES === "results-r3" || RES === "results-r4" || RES === "results-r5" || RES === "results-r6" ? "every candidate, with near-duplicates merged into one card," : FRESH ? "five candidates from one writer" : "every candidate from both writers"} in a shuffled order, with nothing to say which writer or system it came from. Mark the one you'd ship as Best, and mark every other one you'd accept as OK. Leave the rest. A note is optional. Your marks save as you go, and Claude reads them to score each system.</p>
  </header>
  <div class="bar" role="status"><span id="count">0 of ${topics.length} topics have a best pick</span><span class="status" id="save">Connecting…</span></div>
  <div id="topics"></div>
</main>
<script type="application/json" id="lab-data">${data}</script>
<script>
(() => {
  const topics = JSON.parse(document.getElementById('lab-data').textContent);
  const state = {};
  for (const t of topics) state[t.key] = { best: null, ok: [], note: '' };
  let db = null;
  const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const saveEl = document.getElementById('save');
  const countEl = document.getElementById('count');
  const root = document.getElementById('topics');
  const views = {};

  for (const t of topics) {
    const card = $('section', 'topic'); card.id = 't-' + t.key;
    const h = $('h2', null, t.term); const done = $('span', 'done', ''); h.append(done); card.append(h);
    card.append($('p', 'lesson', 'Lesson: ' + t.payload));
    const list = $('ol', 'cands'); const rows = {};
    t.candidates.forEach((c) => {
      const li = $('li', 'cand');
      const txt = $('div', 'txt');
      txt.append($('div', 'nm', c.name), $('p', 'ex', c.explanation));
      const d = $('details'); d.append($('summary', null, c.turn ? 'What it shows' : 'What it stands for')); if (c.turn) d.append($('p', null, 'The turn: ' + c.turn));
      const ul = $('ul'); if (c.mapping.length) d.append(ul); for (const m of c.mapping) ul.append($('li', null, m.analogy + ' → ' + m.concept));
      if (c.breaks) d.append($('p', null, 'Where it stops matching: ' + c.breaks));
      txt.append(d);
      const ctl = $('div', 'ctl');
      const bBest = $('button', 'b-best', 'Best'); bBest.type = 'button'; bBest.setAttribute('aria-pressed', 'false');
      const bOk = $('button', 'b-ok', 'OK'); bOk.type = 'button'; bOk.setAttribute('aria-pressed', 'false');
      bBest.addEventListener('click', () => { const s = state[t.key]; s.best = s.best === c.id ? null : c.id; if (s.best) s.ok = s.ok.filter((x) => x !== c.id); commit(t.key); });
      bOk.addEventListener('click', () => { const s = state[t.key]; if (s.ok.includes(c.id)) s.ok = s.ok.filter((x) => x !== c.id); else { s.ok = [...s.ok, c.id]; if (s.best === c.id) s.best = null; } commit(t.key); });
      ctl.append(bBest, bOk); li.append(txt, ctl); list.append(li);
      rows[c.id] = { li, bBest, bOk };
    });
    card.append(list);
    const note = $('div', 'note'); const lab = $('label', null, 'Note (optional)'); const ta = $('textarea'); ta.id = 'note-' + t.key; lab.htmlFor = ta.id;
    let timer = null; ta.addEventListener('input', () => { state[t.key].note = ta.value; clearTimeout(timer); timer = setTimeout(() => commit(t.key, true), 800); });
    note.append(lab, ta); card.append(note);
    root.append(card);
    views[t.key] = { rows, done, ta };
  }

  function paint(key) {
    const s = state[key]; const v = views[key];
    for (const [id, r] of Object.entries(v.rows)) {
      const best = s.best === id, ok = s.ok.includes(id);
      r.li.classList.toggle('is-best', best); r.li.classList.toggle('is-ok', ok);
      r.bBest.setAttribute('aria-pressed', String(best)); r.bOk.setAttribute('aria-pressed', String(ok));
    }
    v.done.textContent = s.best ? 'picked' : '';
    if (document.activeElement !== v.ta) v.ta.value = s.note || '';
    countEl.textContent = Object.values(state).filter((x) => x.best).length + ' of ' + topics.length + ' topics have a best pick';
  }
  const writing = {};
  async function commit(key, quiet) {
    paint(key);
    if (!db) { saveEl.textContent = 'Not saving: open this page signed in to claude.ai'; return; }
    if (writing[key]) { writing[key] = 'again'; return; }
    writing[key] = true; saveEl.textContent = 'Saving…';
    try {
      do {
        if (writing[key] === 'again') writing[key] = true;
        const s = state[key];
        await db.doc('ratings/' + key).set({ term: topics.find((t) => t.key === key).term, best: s.best, ok: s.ok, note: s.note || '', at: new Date().toISOString() });
      } while (writing[key] === 'again');
      saveEl.textContent = 'Saved';
    } catch (e) { saveEl.textContent = 'Could not save (' + (e && e.code || 'error') + ')'; }
    writing[key] = false;
  }
  topics.forEach((t) => paint(t.key));

  (async () => {
    const timeout = setTimeout(() => { if (!db) saveEl.textContent = 'Not saving: the store did not answer'; }, 10000);
    try { db = window.claude && window.claude.use ? await window.claude.use('db') : null; } catch (e) { db = null; }
    clearTimeout(timeout);
    if (!db) { saveEl.textContent = 'Not saving: open this page signed in to claude.ai'; return; }
    saveEl.textContent = 'Ready';
    db.collection('ratings').onSnapshot((snap) => {
      for (const d of snap.docs) { const b = d.data(); if (!b || !state[d.id]) continue; if (writing[d.id]) continue; state[d.id] = { best: b.best ?? null, ok: Array.isArray(b.ok) ? b.ok : [], note: b.note || '' }; paint(d.id); }
    }, (e) => { saveEl.textContent = 'Could not load saved picks (' + (e && e.code || 'error') + ')'; });
  })();
})();
</script>`;
fs.writeFileSync(OUT, html);
console.log(`wrote ${OUT}: ${topics.length} topics, ${topics.reduce((n, t) => n + t.candidates.length, 0)} candidates`);
