// Builds index.html from items.json (run: node build.mjs). Open index.html straight from Finder.
import fs from 'node:fs';
const items = JSON.parse(fs.readFileSync(new URL('./items.json', import.meta.url)));
const NOTES = {
  'explainer|hallucination': 'Your 11-27 note: this analogy assumed viewers already knew how it works and lost them.',
};
for (const i of items) i.note = NOTES[`${i.type}|${i.title.toLowerCase()}`] ?? '';
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Evergreen Content Review</title>
<style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1d1d1b;--mute:#6b6a66;--line:#e3e1dc;--keep:#1f8a4c;--drop:#c2410c;--rev:#b7791f;--chip:#efede8}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1e1e1c;--ink:#f1efe9;--mute:#a19f98;--line:#33322f;--chip:#2a2926}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Inter",sans-serif}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:14px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
h1{font-size:18px;margin:0 12px 0 0}.tabs button,.act button,.tool{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 12px;font:inherit;cursor:pointer}
.tabs button.on{background:var(--ink);color:var(--bg)}.stat{color:var(--mute);font-size:13px}.spacer{flex:1}
main{padding:20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
.card.keep{outline:3px solid var(--keep)}.card.drop{outline:3px solid var(--drop);opacity:.6}.card.revise{outline:3px solid var(--rev)}
video{width:100%;aspect-ratio:9/16;max-height:560px;background:#000;display:block}
.body{padding:12px 14px;display:flex;flex-direction:column;gap:8px}.t{font-weight:650;font-size:16px}
.meta{display:flex;flex-wrap:wrap;gap:6px}.chip{background:var(--chip);border-radius:6px;padding:2px 7px;font-size:12px;color:var(--mute)}
.note{background:#fff4e5;color:#7a4b00;border-radius:8px;padding:6px 9px;font-size:13px}@media (prefers-color-scheme:dark){.note{background:#3a2a10;color:#f3c77a}}
details{font-size:13px;color:var(--mute)}details pre{white-space:pre-wrap;font:12.5px/1.45 inherit;color:var(--ink);margin:6px 0 0}
.act{display:flex;gap:6px}.act button{flex:1}.act .k.on{background:var(--keep);color:#fff;border-color:var(--keep)}.act .d.on{background:var(--drop);color:#fff;border-color:var(--drop)}.act .r.on{background:var(--rev);color:#fff;border-color:var(--rev)}
textarea{width:100%;min-height:64px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit;padding:8px;display:none}.card.revise textarea{display:block}
.intro{grid-column:1/-1;color:var(--mute);font-size:14px;max-width:900px}
@media (max-width:420px){main{padding:16px;grid-template-columns:1fr}header{padding:12px 16px}}
</style></head><body>
<header><h1>Evergreen content review</h1>
<div class="tabs"><button data-f="explainer" class="on">Explainers</button><button data-f="drama-current">AI Drama</button><button data-f="drama-older">AI Drama, older system</button></div>
<span class="stat" id="stat"></span><span class="spacer"></span>
<button class="tool" id="copy">Copy decisions</button><button class="tool" id="save">Save decisions.json</button></header>
<main id="grid"></main>
<script>
const ITEMS=${JSON.stringify(items)};
const KEY='helios-evergreen-review-2026-11-29';let S={};try{S=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){};stat()};
let F='explainer';
const inTab=i=>F==='explainer'?i.type==='explainer':F==='drama-current'?(i.type==='drama'&&i.era==='current'):(i.type==='drama'&&i.era!=='current');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function stat(){const v=ITEMS.filter(inTab);const n=k=>v.filter(i=>S[i.id]?.d===k).length;
document.getElementById('stat').textContent=v.length+' reels · '+n('keep')+' keep · '+n('revise')+' revise · '+n('drop')+' drop · '+(v.length-n('keep')-n('revise')-n('drop'))+' open'}
function render(){const g=document.getElementById('grid');
const intro=F==='drama-older'?'Made Oct 28 to Nov 8, before Iteration 12. Shown for completeness; most likely fall below the current bar.':
'Latest render of each idea. Keep puts the reel back in its pool as ready content, Drop frees the idea or story, Revise lets you say what to fix first. Choices save in this browser as you go.';
g.innerHTML='<p class="intro">'+intro+'</p>'+ITEMS.filter(inTab).map(i=>{const s=S[i.id]||{};
return '<article class="card '+(s.d||'')+'" data-id="'+i.id+'"><video controls preload="metadata" src="'+i.video+'"></video><div class="body">'+
'<div class="t">'+esc(i.title)+'</div><div class="meta"><span class="chip">'+(i.db==='prod'?'Prod':'Local render')+'</span><span class="chip">'+String(i.finished_at).slice(0,10)+'</span>'+
(i.spend_usd!=null?'<span class="chip">$'+i.spend_usd.toFixed(2)+'</span>':'')+(i.older.length?'<span class="chip">'+i.older.length+' older render'+(i.older.length>1?'s':'')+'</span>':'')+'</div>'+
(i.note?'<div class="note">'+esc(i.note)+'</div>':'')+
(i.scope?'<details><summary>'+(i.type==='explainer'?'Idea scope':'Logline')+'</summary><pre>'+esc(i.scope)+'</pre></details>':'')+
'<details><summary>Post caption</summary><pre>'+esc(i.caption)+'</pre></details>'+
'<div class="act"><button class="k'+(s.d==='keep'?' on':'')+'" data-d="keep">Keep</button><button class="r'+(s.d==='revise'?' on':'')+'" data-d="revise">Revise</button><button class="d'+(s.d==='drop'?' on':'')+'" data-d="drop">Drop</button></div>'+
'<textarea placeholder="What should change?">'+esc(s.n||'')+'</textarea></div></article>'}).join('');stat()}
document.querySelector('.tabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;F=b.dataset.f;document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));render()};
document.getElementById('grid').addEventListener('click',e=>{const b=e.target.closest('.act button');if(!b)return;const c=b.closest('.card'),id=c.dataset.id;
S[id]=S[id]||{};S[id].d=S[id].d===b.dataset.d?undefined:b.dataset.d;save();c.className='card '+(S[id].d||'');c.querySelectorAll('.act button').forEach(x=>x.classList.toggle('on',x.dataset.d===S[id].d))});
document.getElementById('grid').addEventListener('input',e=>{if(e.target.tagName!=='TEXTAREA')return;const id=e.target.closest('.card').dataset.id;S[id]=S[id]||{};S[id].n=e.target.value;save()});
const out=()=>JSON.stringify(ITEMS.filter(i=>S[i.id]?.d).map(i=>({id:i.id,type:i.type,db:i.db,job_id:i.job_id,idea_id:i.idea_id,title:i.title,decision:S[i.id].d,note:S[i.id].n||''})),null,1);
document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.writeText(out());alert('Copied. Paste it into the chat.')}catch(e){prompt('Copy this:',out())}};
document.getElementById('save').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([out()],{type:'application/json'}));a.download='decisions.json';a.click()};
render();
</script></body></html>`;
fs.writeFileSync(new URL('./index.html', import.meta.url), html);
console.log('index.html', items.length, 'items');
