/* Dex Go Smart Duplicate Advisor
 * Read-only analysis of the signed-in user's current My Pokémon collection.
 * This tool never edits, removes, transfers, or saves collection records.
 */
(function(){
"use strict";
const STYLE_ID="dexGoDuplicateAdvisorStyles";
const PANEL_ID="dexGoDuplicateAdvisor";
const GREAT_LEAGUE_MAX=1500;
const ULTRA_LEAGUE_MAX=2500;

function escape(value){
  return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}
function nameFor(record){
  const id=Number(record.pokemonId||record.id);
  const data=(typeof pokemonList!=="undefined"&&Array.isArray(pokemonList)?pokemonList:[]).find(p=>Number(p.id)===id);
  return typeof window.formatPokemonName==="function"
    ? window.formatPokemonName(data?.name||record.name||("Pokémon #"+id))
    : (data?.name||record.name||("Pokémon #"+id));
}
function ivTotal(record){
  const vals=["attackIV","defenseIV","staminaIV"].map(k=>record[k]===undefined||record[k]===null||record[k]===""?NaN:Number(record[k]));
  if(vals.some(v=>!Number.isFinite(v)||v<0||v>15))return null;
  return vals.reduce((a,b)=>a+b,0);
}
function groupKey(record){
  const id=Number(record.pokemonId||record.id);
  const form=String(record.form||"Normal").trim().toLowerCase();
  const variant=String(record.variant||"Normal").trim().toLowerCase();
  return [id,form,variant].join("|");
}
function specialReasons(record){
  const reasons=[];
  const iv=ivTotal(record);
  /* High-IV Pokémon are never transfer candidates. A confirmed Hundo is
     handled as an unconditional Keep result inside analyze(). */
  if(iv!==null&&iv>=37&&iv<45)reasons.push("High IV (3-star) — protected for review");
  if(record.shiny===true)reasons.push("Shiny");
  if(record.lucky===true)reasons.push("Lucky");
  if(/shadow/i.test(String(record.variant||""))||record.shadow===true||record.isShadow===true)reasons.push("Shadow");
  if(record.purified===true||record.isPurified===true)reasons.push("Purified");
  if(String(record.costume||"").trim())reasons.push("Costume");
  if(String(record.event||"").trim())reasons.push("Event Pokémon");
  if(String(record.background||"").trim())reasons.push("Special background");
  if(record.canMegaEvolve===true)reasons.push("Mega-capable");
  if(record.favorite===true||record.isFavorite===true||record.protected===true)reasons.push("Marked as protected");
  const tags=Array.isArray(record.tags)?record.tags:(record.tags?String(record.tags).split(","):[]);
  if(tags.some(tag=>/keep|favorite|favourite|pvp|raid|trade|best buddy/i.test(String(tag))))reasons.push("Important tag");
  if(record.legacyMove===true||record.hasLegacyMove===true||record.exclusiveMove===true)reasons.push("Exclusive/legacy move");
  return [...new Set(reasons)];
}
function pvpProfile(record){
  const atk=Number(record.attackIV),def=Number(record.defenseIV),sta=Number(record.staminaIV);
  if(![atk,def,sta].every(v=>Number.isFinite(v)&&v>=0&&v<=15))return null;
  /* Lower Attack with higher Defense/HP is a useful heuristic for many
     Great/Ultra League builds; it is not a substitute for an exact PvP IV rank. */
  return ((15-atk)*2 + def + sta)/60;
}
function scoreRecord(record){
  const iv=ivTotal(record),cp=Number(record.cp);
  const reasons=[];
  let score=0,known=0;
  if(iv!==null){score+=iv/45*38;known++;}
  else reasons.push("IVs are missing or incomplete");
  if(Number.isFinite(cp)&&cp>0){score+=Math.min(cp/5000,1)*12;known++;}
  else reasons.push("CP is missing");
  const profile=pvpProfile(record);
  if(profile!==null){
    const leagueFit=profile*25;
    score+=leagueFit;known++;
    if(cp>0&&cp<=GREAT_LEAGUE_MAX)reasons.push("Great League eligible by CP");
    else if(cp>GREAT_LEAGUE_MAX&&cp<=ULTRA_LEAGUE_MAX)reasons.push("Ultra League eligible by CP");
  }else reasons.push("PvP IV profile cannot be estimated without all IVs");
  if(record.canMegaEvolve===true)score+=15;
  if(String(record.fastMove||"").trim())score+=3;
  if(String(record.chargedMove||"").trim())score+=3;
  if(known<2)return {score:null,reasons,iv,cp:Number.isFinite(cp)&&cp>0?cp:null,profile};
  if(iv!==null)reasons.unshift("IVs: "+iv+"/45");
  if(Number.isFinite(cp)&&cp>0)reasons.push("CP: "+cp);
  if(profile!==null)reasons.push("PvP IV profile: "+Math.round(profile*100)+"% (heuristic)");
  return {score,reasons,iv,cp:Number.isFinite(cp)&&cp>0?cp:null,profile};
}
function analyze(records){
  const groups=new Map();
  records.forEach(record=>{
    if(!record||typeof record!=="object"||!Number(record.pokemonId||record.id))return;
    const key=groupKey(record);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(record);
  });
  const results=[];
  groups.forEach(group=>{
    if(group.length<2)return;
    const name=nameFor(group[0]);
    const special=group.map(record=>({record,reasons:specialReasons(record),metrics:scoreRecord(record)}));
    /* A confirmed 15/15/15 Hundo must always be shown as Keep, never as a
       transfer candidate, even when another duplicate has higher CP. */
    const hundos=special.filter(item=>item.metrics.iv===45);
    const nonHundos=special.filter(item=>item.metrics.iv!==45);
    hundos.forEach(item=>results.push({
      record:item.record,name,status:"keep",
      why:"Confirmed Hundo (15/15/15, 100% IV). Always protected — do not transfer.",
      metrics:item.metrics
    }));
    const protectedItems=nonHundos.filter(item=>item.reasons.length);
    const ordinary=nonHundos.filter(item=>!item.reasons.length);
    if(protectedItems.length){
      protectedItems.forEach(item=>results.push({record:item.record,name,status:"review",why:"Protected from transfer recommendation: "+item.reasons.join(", ")+".",metrics:item.metrics}));
    }
    if(ordinary.length){
      const ranked=[...ordinary].sort((a,b)=>(b.metrics.score??-1)-(a.metrics.score??-1));
      const best=ranked[0];
      results.push({record:best.record,name,status:"keep",why:best.metrics.score===null?"Keep for now: not enough CP/IV information to compare confidently.":"Best available duplicate by the recorded IV, CP and PvP-profile signals.",metrics:best.metrics});
      ranked.slice(1).forEach(item=>{
        const confident=item.metrics.score!==null&&best.metrics.score!==null;
        results.push({record:item.record,name,status:confident?"candidate":"review",
          why:confident?"Lower recorded score than the strongest ordinary duplicate. Check moves and battle use before transferring.":"Not enough information to safely rank this duplicate.",
          metrics:item.metrics});
      });
    }
  });
  const order={keep:0,review:1,candidate:2};
  return results.sort((a,b)=>a.name.localeCompare(b.name)||order[a.status]-order[b.status]);
}
function recordLabel(record){
  const cp=Number(record.cp)>0?Number(record.cp)+" CP":"CP not entered";
  const iv=ivTotal(record);
  const stars=iv===null?"IV unknown":iv+"/45 IV";
  const form=record.form&&record.form!=="Normal"?" · "+record.form:"";
  const variant=record.variant&&record.variant!=="Normal"?" · "+record.variant:"";
  return cp+" · "+stars+form+variant;
}
function render(){
  const panel=document.getElementById(PANEL_ID);
  if(!panel)return;
  const output=panel.querySelector("[data-duplicate-results]");
  const button=panel.querySelector("[data-duplicate-run]");
  const records=typeof window.getCollection==="function"?window.getCollection():[];
  if(!Array.isArray(records)){output.textContent="Could not read My Pokémon. No changes were made.";return;}
  button.disabled=true;
  button.textContent="Analysing…";
  try{
    const results=analyze(records);
    if(!results.length){
      output.innerHTML='<div class="dga-empty">No duplicate species/forms found in My Pokémon yet.</div>';
      return;
    }
    const counts={keep:0,review:0,candidate:0};
    results.forEach(item=>counts[item.status]++);
    const summary=document.createElement("div");
    summary.className="dga-summary";
    summary.textContent=counts.keep+" Keep · "+counts.review+" Review · "+counts.candidate+" Transfer candidates";
    output.replaceChildren(summary);
    const groups=new Map();
    results.forEach(item=>{
      const key=groupKey(item.record);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(item);
    });
    groups.forEach(items=>{
      const section=document.createElement("div");
      section.className="dga-group";
      const heading=document.createElement("h4");
      heading.textContent=items[0].name+" · "+items.length+" copies";
      section.appendChild(heading);
      items.forEach(item=>{
        const row=document.createElement("div");
        row.className="dga-row";
        const status=document.createElement("span");
        status.className="dga-badge "+item.status;
        status.textContent=item.status==="candidate"?"Transfer candidate":item.status==="keep"?"Keep":"Review";
        const details=document.createElement("div");
        details.className="dga-details";
        const identity=document.createElement("div");
        identity.className="dga-identity";
        const artwork=document.createElement("img");
        artwork.className="dga-artwork";
        artwork.alt=item.name;
        artwork.loading="lazy";
        artwork.src=item.record.photo||((typeof window.getPokemonArtwork==="function")?window.getPokemonArtwork(item.record):"");
        if(typeof window.getPreferredPokemonArtwork==="function"){
          Promise.resolve(window.getPreferredPokemonArtwork(item.record)).then(url=>{
            if(url&&artwork.isConnected)artwork.src=url;
          }).catch(()=>{});
        }
        const identityText=document.createElement("div");
        identityText.className="dga-identity-text";
        const name=document.createElement("strong");
        name.textContent=item.name;
        const label=document.createElement("span");
        label.textContent=recordLabel(item.record);
        identityText.append(name,label);
        identity.append(artwork,identityText);
        const why=document.createElement("small");
        why.textContent=item.why;
        details.append(identity,why);
        row.append(status,details);
        section.appendChild(row);
      });
      output.appendChild(section);
    });
    const note=document.createElement("p");
    note.className="dga-note";
    note.textContent="Advice only. No Pokémon were changed, deleted or transferred. Special, protected and uncertain records are never labelled as transfer candidates. PvP IV profile is a heuristic, not an exact league ranking.";
    output.appendChild(note);
  }catch(error){
    console.error("Dex Go duplicate advisor error:",error);
    output.textContent="Analysis failed safely. Your collection was not changed.";
  }finally{
    button.disabled=false;
    button.textContent="🔎 Analyse duplicates";
  }
}
function install(){
  const widget=document.getElementById(PANEL_ID);
  if(!widget)return;
  const button=widget.querySelector("[data-duplicate-run]");
  if(!button)return;
  if(!document.getElementById(STYLE_ID)){
    const style=document.createElement("style");
    style.id=STYLE_ID;
    style.textContent=`
      #${PANEL_ID}{margin:14px 0 18px;padding:14px;border:1px solid var(--border,#e5e7eb);border-radius:14px;background:var(--surface-soft,#f8fafc)}
      #${PANEL_ID} p{margin:8px 0;color:var(--muted,#64748b);font-size:13px}
      #${PANEL_ID} button{border:0;border-radius:9px;padding:10px 14px;background:var(--primary,#2563eb);color:white;font-weight:700;cursor:pointer}
      #${PANEL_ID} button:disabled{opacity:.65;cursor:wait}
      .dga-summary{margin:12px 0;font-weight:700}
      .dga-group{margin-top:12px;padding:10px;border:1px solid var(--border,#e5e7eb);border-radius:11px;background:var(--surface,#fff)}
      .dga-group h4{margin:0 0 8px}
      .dga-row{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid var(--border,#e5e7eb)}
      .dga-badge{flex:0 0 118px;text-align:center;border-radius:20px;padding:5px 7px;font-size:11px;font-weight:700}
      .dga-badge.keep{background:#dcfce7;color:#166534}.dga-badge.review{background:#fef3c7;color:#92400e}.dga-badge.candidate{background:#fee2e2;color:#991b1b}
      .dga-details{min-width:0;display:grid;gap:5px;flex:1}.dga-details small{color:var(--muted,#64748b);line-height:1.4}
      .dga-identity{display:flex;align-items:center;gap:9px;min-width:0}.dga-artwork{width:54px;height:54px;object-fit:contain;flex:0 0 54px;background:var(--surface-soft,#f8fafc);border-radius:10px}.dga-identity-text{min-width:0;display:grid;gap:3px}.dga-identity-text strong{overflow-wrap:anywhere}.dga-identity-text span{font-size:12px;color:var(--muted,#64748b)}
      .dga-note,.dga-empty{padding:10px;border-radius:9px;background:var(--surface,#fff)}
      @media(max-width:480px){.dga-row{gap:7px}.dga-badge{flex-basis:104px;font-size:10px}.dga-artwork{width:46px;height:46px;flex-basis:46px}}
    `;
    document.head.appendChild(style);
  }
  button.addEventListener("click",render);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install);
else install();
window.addEventListener("dexgo:collection-changed",function(){
  const output=document.querySelector("#"+PANEL_ID+" [data-duplicate-results]");
  if(output)output.innerHTML='<div class="dga-empty">Your collection changed. Run the checker again for updated advice.</div>';
});
})();
