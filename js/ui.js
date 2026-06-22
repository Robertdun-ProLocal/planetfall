// ============================================================================
//  UI layer — HUD, info panel & orders, base screen, tech tree, lists, modals.
// ============================================================================
(function (global) {
  const D = global.DATA;
  const $ = (id) => document.getElementById(id);
  let sel = null;          // selected unit
  let selTile = null;      // {x,y} inspected tile (no unit)
  let baseIdx = 0;         // base screen cursor

  // ---------------- toasts ----------------
  function toast(msg, kind) {
    const log = $('log'); if (!log) return;
    const d = document.createElement('div'); d.className = 'toast ' + (kind || '');
    d.textContent = msg; log.appendChild(d);
    setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .5s'; setTimeout(() => d.remove(), 500); }, 3600);
    while (log.children.length > 6) log.firstChild.remove();
  }

  // ---------------- selection ----------------
  function selectUnit(u) { sel = u; selTile = null; renderInfo(); }
  function inspectTile(x, y) { sel = null; selTile = { x, y }; renderInfo(); }
  function clearSel() { sel = null; selTile = null; renderInfo(); }
  function selectedUnit() { return sel && global.G && global.G.units.includes(sel) ? sel : null; }

  function nextActiveUnit() {
    const G = global.G; if (!G) return null;
    const mine = G.units.filter(u => u.faction === G.pIndex && u.movesLeft > 0 && !u.order && !u.formerJob);
    if (!mine.length) return null;
    let i = sel ? mine.indexOf(sel) : -1;
    const u = mine[(i + 1) % mine.length];
    selectUnit(u); global.Render.centerOn(u.x, u.y); return u;
  }

  // ---------------- info panel ----------------
  function renderInfo() {
    const G = global.G, p = $('infopanel');
    if (!G) { p.classList.add('hidden'); return; }
    if (sel && G.units.includes(sel)) renderUnitInfo(sel, p);
    else if (selTile) renderTileInfo(selTile.x, selTile.y, p);
    else p.classList.add('hidden');
  }

  function btn(label, fn, cls) { const b = document.createElement('button'); b.className = 'obtn ' + (cls||''); b.textContent = label; b.onclick = (e)=>{e.stopPropagation(); fn();}; return b; }

  function renderUnitInfo(u, p) {
    const G = global.G, def = D.UNIT[u.type], fac = G.factions[u.faction];
    p.classList.remove('hidden'); p.innerHTML = '';
    const h = document.createElement('h3'); h.innerHTML = `<span style="color:${fac.color}">${def.glyph}</span> ${def.name}`; p.appendChild(h);
    const rows = [
      ['Faction', fac.name],
      ['Attack / Defense', `${def.atk} / ${def.def}`],
      ['Moves', `${(Math.round(u.movesLeft*10)/10)} / ${def.moves}`],
      ['Status', u.formerJob ? `working: ${D.TERRAFORM[u.formerJob.kind].name} (${u.formerJob.left})` : (u.fortified ? 'fortified' : (u.order||'active'))],
    ];
    rows.forEach(([k,v]) => { const r=document.createElement('div'); r.className='row'; r.innerHTML=`<span>${k}</span><b>${v}</b>`; p.appendChild(r); });
    // hp bar
    const hp = document.createElement('div'); hp.className='hpbar'; hp.innerHTML=`<i style="width:${u.hp/u.maxhp*100}%"></i>`; p.appendChild(hp);

    if (u.faction !== G.pIndex) return;     // can't order enemies
    const o = document.createElement('div'); o.className='orders'; p.appendChild(o);
    const t = Game().tile(u.x, u.y);

    if (def.role === 'colony' && t.type==='land' && t.baseId<0) o.appendChild(btn('⌂ FOUND BASE', ()=>{ Game().foundBase(u); clearSel(); refreshHUD(); }));
    if (def.role === 'former') addFormerOrders(u, t, o);

    o.appendChild(btn('MOVE ▸', ()=> toast('Click a highlighted tile to move','')));
    if (def.def >= 2) o.appendChild(btn('FORTIFY', ()=>{ u.fortified=true; u.order='fortify'; u.movesLeft=0; nextActiveUnit()||clearSel(); }));
    o.appendChild(btn('SENTRY', ()=>{ u.order='sentry'; nextActiveUnit()||clearSel(); }));
    o.appendChild(btn('SKIP', ()=>{ u.movesLeft=0; nextActiveUnit()||clearSel(); }));
    o.appendChild(btn('DISBAND', ()=>{ if(confirm('Disband this unit?')){ Game().removeUnit(u); clearSel(); } }, 'warn'));
  }

  function addFormerOrders(u, t, o) {
    const fac = global.G.factions[u.faction];
    const can = (k) => { const tf=D.TERRAFORM[k]; if(!tf) return false; if(tf.tech && !fac.techs.has(tf.tech)) return false; if(tf.land && t.type!=='land') return false; return true; };
    const start = (k) => { u.formerJob = { kind:k, left: D.TERRAFORM[k].work }; u.order='work'; u.movesLeft=0; toast('Terraforming: '+D.TERRAFORM[k].name,''); nextActiveUnit()||clearSel(); };
    const opts = [];
    if (t.type==='land') {
      if (t.fungus) opts.push('clear');
      if (!t.farm) opts.push('farm');
      if (!t.mine) opts.push('mine');
      if (!t.solar) opts.push('solar');
      if (!t.forest) opts.push('forest');
      if (can('bore')) opts.push('bore');
      if (can('cond')) opts.push('cond');
    }
    if (!t.road) opts.push('road');
    if (!t.sensor) opts.push('sensor');
    opts.filter(can).forEach(k => o.appendChild(btn(D.TERRAFORM[k].glyph+' '+D.TERRAFORM[k].name.replace('Build ',''), ()=>start(k))));
  }

  function renderTileInfo(x, y, p) {
    const G = global.G, t = Game().tile(x,y), fac = G.factions[G.pIndex];
    if (t.baseId>=0) { const b=G.bases.find(bb=>bb.id===t.baseId); if (b && b.faction===G.pIndex){ openBase(G.bases.indexOf(b)); return; } }
    p.classList.remove('hidden'); p.innerHTML='';
    const terr = t.type==='deep'?'Deep Ocean':(t.type==='sea'?'Ocean Shelf':((['Flat','Rolling','Rocky'][t.rocky])+' '+(['Arid','Moist','Rainy'][t.moist])));
    const h=document.createElement('h3'); h.textContent = terr + (t.fungus?' · Fungus':''); p.appendChild(h);
    const y2 = Game().tileYield(t, fac, false);
    const rows = [['Yield', `🌾${y2.n}  ⛏${y2.m}  ⚡${y2.e}`], ['Elevation', Math.round(t.elev*3000)+' m'], ['Owner', t.owner>=0?G.factions[t.owner].name:'unclaimed']];
    if (t.bonus) rows.push(['Resource', t.bonus==='n'?'Nutrient special':(t.bonus==='m'?'Mineral special':'Energy special')]);
    const imp=[]; ['road','farm','mine','solar','forest','sensor','bore','cond'].forEach(k=>{if(t[k])imp.push(k);}); if(t.river)imp.push('river');
    if (imp.length) rows.push(['Improvements', imp.join(', ')]);
    rows.forEach(([k,v])=>{const r=document.createElement('div'); r.className='row'; r.innerHTML=`<span>${k}</span><b>${v}</b>`; p.appendChild(r);});
  }

  // ---------------- HUD ----------------
  function refreshHUD() {
    const G = global.G; if (!G) return;
    const f = G.factions[G.pIndex];
    $('st-turn').textContent = 'YEAR ' + (2101 + G.turn);
    $('st-faction').innerHTML = `<b style="color:${f.color}">${f.name}</b>`;
    $('st-credits').textContent = '⚡ ' + f.credits;
    const bases = G.bases.filter(b=>b.faction===G.pIndex).length;
    const research = G.bases.filter(b=>b.faction===G.pIndex).reduce((s,b)=>s+b.research,0);
    $('st-research').textContent = '🔬 ' + Math.round(research) + '/t  ·  ⌂ ' + bases;
    // research bar
    if (f.researching) {
      const tech = D.TECH[f.researching], cost = tech.cost * G.researchScale;
      $('researchfill').style.width = Math.min(100, f.rp/cost*100) + '%';
      const eta = research>0 ? Math.ceil((cost-f.rp)/research) : '∞';
      $('researchlabel').textContent = `RESEARCHING ${tech.name} — ${Math.round(f.rp)}/${Math.round(cost)} (${eta}t)`;
    } else { $('researchfill').style.width='0%'; $('researchlabel').textContent='SELECT RESEARCH'; }
    // end-turn alert
    const pending = G.units.filter(u=>u.faction===G.pIndex && u.movesLeft>0 && !u.order && !u.formerJob).length;
    const et = $('endturn'); et.classList.toggle('alert', pending>0);
    $('endturn-sub').textContent = pending>0 ? pending+' need orders' : '▶▶';
  }

  // ---------------- base screen ----------------
  function openBase(i) {
    const G = global.G; const list = G.bases.filter(b=>b.faction===G.pIndex);
    if (!list.length) return;
    baseIdx = (i + list.length) % list.length;
    renderBase(); $('basescreen').classList.remove('hidden');
  }
  function renderBase() {
    const G = global.G; const list = G.bases.filter(b=>b.faction===G.pIndex); const b = list[baseIdx]; if(!b){closeOverlays();return;}
    Game().recalcBase(b);
    const cap = Game().habCap(b), box = Game().growthBox(b);
    const fac = G.factions[G.pIndex];
    const sc = $('basescreen');
    const cur = b.producing, curName = cur ? (cur.kind==='unit'?D.UNIT[cur.id].name:D.FACIL[cur.id].name) : '—';
    const cost = cur?Game().prodCost(cur):0, left = Math.max(0, cost - b.mineralStored), eta = b.min>0?Math.ceil(left/b.min):'∞';

    // buildable lists
    const units = D.UNITS.filter(u => !u.tech || fac.techs.has(u.tech));
    const facils = D.FACILITIES.filter(fl => (!fl.tech || fac.techs.has(fl.tech)) && !b.facilities.has(fl.id));

    const prow = (item) => {
      const isCur = cur && cur.kind===item.kind && cur.id===item.id;
      const c = item.kind==='unit'?D.UNIT[item.id].cost:D.FACIL[item.id].cost;
      const ico = item.kind==='unit'?D.UNIT[item.id].glyph:'▣';
      const name = item.kind==='unit'?D.UNIT[item.id].name:D.FACIL[item.id].name;
      const desc = item.kind==='unit'?D.UNIT[item.id].desc:D.FACIL[item.id].desc;
      return `<div class="prow ${isCur?'cur':''}" data-kind="${item.kind}" data-id="${item.id}">
        <span class="pico">${ico}</span><span class="pn">${name}<div style="font-size:10px;color:var(--txt-dim)">${desc||''}</div></span><span class="pc">⛏${c}</span></div>`;
    };
    const prodHtml = `
      <div class="prow cur" style="cursor:default;border-style:dashed">
        <span class="pico">▶</span><span class="pn">${curName} <span style="color:var(--txt-dim);font-size:11px">— ${b.mineralStored|0}/${cost} (${eta}t)</span></span>
        <button class="nav-btn" id="rush">RUSH ⚡${left*4}</button>
      </div>
      <div style="margin:8px 0 4px;color:var(--txt-dim);font-size:10px;letter-spacing:.16em">UNITS</div>
      ${units.map(u=>prow({kind:'unit',id:u.id})).join('')}
      <div style="margin:10px 0 4px;color:var(--txt-dim);font-size:10px;letter-spacing:.16em">FACILITIES</div>
      ${facils.length?facils.map(f=>prow({kind:'facility',id:f.id})).join(''):'<div style="color:var(--txt-dim);font-size:11px;padding:4px">All available facilities built or pending tech.</div>'}
    `;

    // worked tiles 5x5
    let work = '';
    for (let dy=-2; dy<=2; dy++) for (let dx=-2; dx<=2; dx++) {
      const x=b.x+dx, y=b.y+dy; const inb=Game().inB(x,y); const center=dx===0&&dy===0;
      const worked = b.worked.some(w=>w[0]===x&&w[1]===y);
      let lbl=''; if(inb){ const tt=Game().tile(x,y); const yy=Game().tileYield(tt,fac,center); if(worked) lbl=`${yy.n}·${yy.m}·${yy.e}`; }
      work += `<div class="wt ${worked?'worked':''} ${center?'center':''}">${center?'⌂':(worked?lbl:'')}</div>`;
    }

    const facChips = [...b.facilities].map(fid=>`<span class="fchip">${D.FACIL[fid].name}</span>`).join('') || '<span style="color:var(--txt-dim);font-size:11px">none yet</span>';

    sc.innerHTML = `<div class="sheet">
      <h2><span style="color:${fac.color}">⌂</span> ${b.name} · SIZE ${b.pop}
        <button class="nav-btn" id="bprev">◀</button><button class="nav-btn" id="bnext">▶</button>
        <span class="x" id="bx">×</span></h2>
      <div class="body">
        <div class="resbig">
          <div class="r n"><div class="v">${b.nut}</div><div class="l">NUTRIENTS</div></div>
          <div class="r m"><div class="v">${b.min}</div><div class="l">MINERALS</div></div>
          <div class="r e"><div class="v">${b.enr}</div><div class="l">ENERGY</div></div>
          <div class="r"><div class="v" style="color:var(--teal)">${Math.round(b.research)}</div><div class="l">RESEARCH</div></div>
          <div class="r"><div class="v" style="color:var(--gold)">${Math.round(b.credits-b.maint)}</div><div class="l">CREDITS/T</div></div>
        </div>
        <div class="row" style="display:flex;justify-content:space-between;color:var(--txt-dim);margin-bottom:12px">
          <span>Growth: ${b.foodStored|0}/${box} ${b.pop>=cap?'(at hab limit '+cap+')':''}</span>
          <span>Hab limit: ${cap}</span>
        </div>
        <div class="base-grid">
          <div class="bsec"><h4>PRODUCTION</h4><div class="prod-list">${prodHtml}</div></div>
          <div>
            <div class="bsec" style="margin-bottom:14px"><h4>WORKED TILES (yield n·m·e)</h4><div class="workmap">${work}</div></div>
            <div class="bsec"><h4>FACILITIES</h4><div class="flist">${facChips}</div></div>
          </div>
        </div>
      </div></div>`;

    $('bx').onclick = closeOverlays;
    $('bprev').onclick = ()=>openBase(baseIdx-1);
    $('bnext').onclick = ()=>openBase(baseIdx+1);
    $('rush').onclick = ()=>{ const need=left*4; if(fac.credits>=need && left>0){ fac.credits-=need; b.mineralStored=cost; toast('Rushed '+curName,'good'); renderBase(); refreshHUD(); } else toast('Not enough energy credits','bad'); };
    sc.querySelectorAll('.prow[data-id]').forEach(el => el.onclick = ()=>{ b.producing={kind:el.dataset.kind,id:el.dataset.id}; renderBase(); });
  }

  // ---------------- tech tree ----------------
  function openTech() {
    const G = global.G, fac = G.factions[G.pIndex], sc = $('techscreen');
    const tiers = {}; D.TECHS.forEach(t=>{ (tiers[t.tier]=tiers[t.tier]||[]).push(t); });
    let cols = '';
    Object.keys(tiers).sort().forEach(tier => {
      cols += `<div class="tech-tier"><div class="tier-h">TIER ${tier}</div>`;
      tiers[tier].forEach(t => {
        const have = fac.techs.has(t.id), avail = Game().techAvailable(fac, t.id), cur = fac.researching===t.id;
        const locked = !have && !avail;
        const cls = have?'have':(cur?'current':(avail?'avail':'locked'));
        cols += `<div class="tnode ${cls}" data-id="${t.id}">
          <span class="tn-cost">${Math.round(t.cost*G.researchScale)}</span>
          <div class="tn-name">${t.name}</div>
          <div class="tn-unlocks">${have?'✓ researched':(cur?'▶ researching':(t.prereqs.length?'needs: '+t.prereqs.map(p=>D.TECH[p].name).join(', '):'available'))}</div>
          <div class="tn-unlocks" style="color:var(--txt-dim)">${(t.unlocks||[]).join(' · ')}</div>
        </div>`;
      });
      cols += `</div>`;
    });
    sc.innerHTML = `<div class="sheet"><h2>RESEARCH — TECH TREE <span class="x" id="tx">×</span></h2>
      <div class="body" style="overflow:auto"><div class="tech-cols">${cols}</div></div></div>`;
    $('tx').onclick = closeOverlays;
    sc.querySelectorAll('.tnode.avail, .tnode.current').forEach(el => el.onclick = ()=>{ Game().setResearch(fac, el.dataset.id); toast('Now researching '+D.TECH[el.dataset.id].name,''); openTech(); refreshHUD(); });
    sc.classList.remove('hidden');
  }

  // ---------------- bases list ----------------
  function openBasesList() {
    const G = global.G, sc = $('baseslist');
    const list = G.bases.filter(b=>b.faction===G.pIndex);
    if (!list.length) { toast('No bases yet — found one with a colony pod','warn'); return; }
    let rows = list.map((b,i)=>{ Game().recalcBase(b); const cur=b.producing; const cn=cur?(cur.kind==='unit'?D.UNIT[cur.id].name:D.FACIL[cur.id].name):'—';
      return `<div class="list-row" data-i="${i}">
        <span style="color:${G.factions[G.pIndex].color}">⌂</span>
        <b style="flex:1">${b.name}</b>
        <span style="color:var(--txt-dim)">size ${b.pop}</span>
        <span style="color:var(--green)">🌾${b.nut}</span><span style="color:var(--amber)">⛏${b.min}</span><span style="color:var(--teal)">⚡${b.enr}</span>
        <span style="color:var(--txt-dim)">▶ ${cn}</span></div>`; }).join('');
    sc.innerHTML = `<div class="sheet"><h2>BASES (${list.length}) <span class="x" id="blx">×</span></h2><div class="body">${rows}</div></div>`;
    $('blx').onclick = closeOverlays;
    sc.querySelectorAll('.list-row').forEach(el=>el.onclick=()=>{ closeOverlays(); openBase(parseInt(el.dataset.i)); });
    sc.classList.remove('hidden');
  }

  // ---------------- modal (menu / help / gameover) ----------------
  function modal(html) { const m=$('modal'); m.innerHTML=`<div class="sheet" style="max-width:520px"><div class="body">${html}</div></div>`; m.classList.remove('hidden'); return m; }
  function openMenu() {
    const m = modal(`<h2 style="border:0;padding:0 0 14px;position:static">MENU</h2>
      <div style="display:flex;flex-direction:column;gap:9px">
        <button class="nav-btn" id="m-resume">▶ RESUME</button>
        <button class="nav-btn" id="m-save">💾 SAVE TO FILE</button>
        <button class="nav-btn" id="m-load">📂 LOAD FROM FILE</button>
        <button class="nav-btn" id="m-quick">⚡ QUICK SAVE (browser)</button>
        <button class="nav-btn" id="m-new">✦ NEW GAME</button>
      </div>
      <p style="color:var(--txt-dim);font-size:11px;margin-top:14px">Seed: ${global.G?global.G.seedStr:''}</p>`);
    $('m-resume').onclick = closeOverlays;
    $('m-save').onclick = ()=>{ global.Main.saveToFile(); };
    $('m-load').onclick = ()=>{ document.getElementById('file-load').click(); };
    $('m-quick').onclick = ()=>{ global.Main.quickSave(); closeOverlays(); };
    $('m-new').onclick = ()=>{ if(confirm('Abandon this game and start a new one?')){ closeOverlays(); document.getElementById('game').classList.add('hidden'); document.getElementById('setup').style.display='flex'; } };
  }
  function openHelp() {
    modal(`<h2 style="border:0;padding:0 0 12px;position:static">HOW TO PLAY</h2>
      <div style="font-size:12px;line-height:1.7;color:var(--txt)">
      <b style="color:var(--teal)">Goal:</b> Expand across Planet and outlast every rival (or research all tech).<br><br>
      <b style="color:var(--teal)">Controls:</b><br>
      • <b>Left-click</b> a unit to select; click a highlighted neighbour tile to move/attack.<br>
      • <b>Right-drag</b> or arrow keys to pan; <b>scroll</b> to zoom.<br>
      • <b>Spacebar</b> = next unit needing orders. <b>Enter</b> = end turn.<br>
      • Click your <b>base</b> to manage production; <b>T</b> tech tree; <b>B</b> bases list.<br><br>
      <b style="color:var(--teal)">First moves:</b> select your Colony Pod → <b>FOUND BASE</b>. Build a Scout/Garrison, then Colony Pods to expand. Use Terraformers to add farms (food), mines (production) and solar (energy/research). Pick research in the tech tree.<br><br>
      <span style="color:var(--txt-dim)">Resources: 🌾 nutrients grow population · ⛏ minerals build things · ⚡ energy splits into research + credits.</span>
      </div><div style="margin-top:14px"><button class="nav-btn" id="h-ok">GOT IT</button></div>`);
    $('h-ok').onclick = closeOverlays;
  }
  function gameOver(go) {
    modal(`<h2 style="border:0;padding:0 0 10px;position:static;color:${go.win?'var(--green)':'var(--red)'}">${go.win?'VICTORY':'DEFEAT'}</h2>
      <p style="font-size:13px">${go.reason}</p>
      <div style="margin-top:14px;display:flex;gap:9px"><button class="nav-btn" id="go-new">NEW GAME</button></div>`);
    $('go-new').onclick = ()=>{ location.reload(); };
  }

  function closeOverlays() { ['basescreen','techscreen','baseslist','modal'].forEach(id=>$(id).classList.add('hidden')); }
  function anyOverlayOpen() { return ['basescreen','techscreen','baseslist','modal'].some(id=>!$(id).classList.contains('hidden')); }

  function Game() { return global.Game; }

  global.UI = {
    toast, selectUnit, inspectTile, clearSel, selectedUnit, nextActiveUnit,
    refreshHUD, renderInfo, openBase, openTech, openBasesList, openMenu, openHelp, gameOver,
    closeOverlays, anyOverlayOpen,
  };
})(window);
