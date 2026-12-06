/* Dex Go A-tier PvP team recommendations.
 * Uses the user's saved collection only. PvPoke supplies format rankings;
 * PoGoAPI supplies the currently obtainable move pools and Elite-TM pools.
 */
const DEX_GO_PVP_RANKING_URLS = {
  "1500": [
    "https://pvpoke.com/data/rankings/all/overall/rankings-1500.json",
    "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json"
  ],
  "2500": [
    "https://pvpoke.com/data/rankings/all/overall/rankings-2500.json",
    "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-2500.json"
  ],
  "10000": [
    "https://pvpoke.com/data/rankings/all/overall/rankings-10000.json",
    "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-10000.json"
  ]
};
const dexGoTeamRankingCache = {};
const dexGoTeamPokemonCache = {};
let dexGoTeamBuildRequest = 0;

function getTeamBuilderLeagueCap(){
  return Number(document.getElementById("teamBuilderLeague")?.value || 1500);
}
function getTeamBuilderOwnedRecords(){
  const names = new Map((Array.isArray(pokemonList) ? pokemonList : []).map(p => [Number(p.id), p.name]));
  return getCollection().filter(item => item && item.id !== undefined && Number(item.pokemonId) > 0)
    .map(item => ({...item, pokemonName: names.get(Number(item.pokemonId)) || item.name || ("pokemon-" + item.pokemonId)}));
}
function getTeamBuilderRecordLabel(item){
  const cp = Number(item.cp || 0);
  const variant = item.variant && item.variant !== "Normal" ? " · " + item.variant : "";
  const form = item.form && item.form !== "Normal" ? " · " + item.form : "";
  return "#" + String(item.pokemonId).padStart(3,"0") + " " + formatPokemonName(item.pokemonName) +
    (cp ? " · " + cp + " CP" : " · CP not entered") + variant + form;
}
function populateTeamBuilderSelectors(){
  const selects = ["teamBuilderPokemonA","teamBuilderPokemonB","teamBuilderPokemonC"].map(id => document.getElementById(id));
  if(selects.some(el => !el)) return;
  const cpCap = getTeamBuilderLeagueCap();
  const records = getTeamBuilderOwnedRecords().filter(item => cpCap === 10000 || (Number(item.cp) > 0 && Number(item.cp) <= cpCap));
  if(!records.length){
    selects.forEach(el => {el.innerHTML = '<option value="">No Pokémon in My Pokémon</option>'; el.disabled = true;});
    const result = document.getElementById("teamBuilderResult");
    if(result) result.innerHTML = '<div class="team-builder-empty">Add Pokémon to My Pokémon before building a team.</div>';
    return;
  }
  const options = records.map(item => '<option value="' + escapeHtml(String(item.id)) + '">' + escapeHtml(getTeamBuilderRecordLabel(item)) + '</option>').join("");
  selects.forEach((el,index) => {
    const previous = el.value;
    el.innerHTML = options;
    el.disabled = false;
    const record = records.find(item => String(item.id) === previous);
    const preferred = record || records[Math.min(index, records.length - 1)];
    el.value = String(preferred.id);
  });
  if(records.length < 3){
    const result = document.getElementById("teamBuilderResult");
    if(result) result.innerHTML = '<div class="team-builder-empty">Add at least three different Pokémon species to build a full GBL team.</div>';
  } else {
    renderTeamBuilder();
    /* Opening the Team Builder (or refreshing it after a collection change)
       automatically recalculates the best team from the current owned records. */
    if(document.getElementById("teamBuilder")?.classList.contains("active")){
      Promise.resolve().then(()=>autoBuildTeam());
    }
  }
}
async function loadDexGoPvPRankings(cp){
  const key = String(cp);
  if(dexGoTeamRankingCache[key]) return dexGoTeamRankingCache[key];
  const urls = DEX_GO_PVP_RANKING_URLS[key];
  if(!urls) throw new Error("Unsupported GBL format");
  let lastError = null;
  for(const url of urls){
    try{
      const response = await fetch(url, {cache:"no-store"});
      if(!response.ok) throw new Error("Ranking source returned HTTP " + response.status);
      const data = await response.json();
      if(!Array.isArray(data) || !data.length) throw new Error("Ranking source returned empty data");
      dexGoTeamRankingCache[key] = data;
      return data;
    }catch(error){
      lastError = error;
      console.warn("Dex Go PvP ranking source failed; trying backup:", url, error);
    }
  }
  throw new Error("PvP rankings could not be downloaded from either source. Check your internet connection or try again later. " + (lastError?.message || ""));
}
function dexGoRankSpeciesIds(record){
  const base = String(record.pokemonName || record.name || "").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");
  const ids = [];
  const variant = String(record.variant || "Normal");
  if(variant === "Mega X") ids.push(base + "_mega_x");
  else if(variant === "Mega Y") ids.push(base + "_mega_y");
  else if(variant === "Mega") ids.push(base + "_mega");
  else if(variant === "Shadow") ids.push(base + "_shadow");
  if(record.form && record.form !== "Normal"){
    const form = String(record.form).toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");
    ids.push(base + "_" + form);
  }
  ids.push(base);
  return [...new Set(ids)];
}
function dexGoFindRank(record, rankings){
  const byId = new Map(rankings.map(item => [String(item.speciesId || "").toLowerCase(), item]));
  const ids = dexGoRankSpeciesIds(record);
  const isMega = /^Mega/.test(String(record.variant || ""));
  /* Never treat a Mega record as its ordinary base species in a league ranking. */
  for(const id of (isMega ? ids.slice(0,1) : ids)){
    if(byId.has(id)) return byId.get(id);
  }
  return null;
}
async function fetchTeamBuilderPokemon(record){
  const key = String(record.pokemonId) + "|" + String(record.variant || "Normal") + "|" + String(record.form || "Normal");
  if(dexGoTeamPokemonCache[key]) return dexGoTeamPokemonCache[key];
  let slug = String(record.pokemonName || record.name || "").toLowerCase();
  if(record.variant === "Mega") slug += "-mega";
  else if(record.variant === "Mega X") slug += "-mega-x";
  else if(record.variant === "Mega Y") slug += "-mega-y";
  const url = "https://pokeapi.co/api/v2/pokemon/" + encodeURIComponent(slug || String(record.pokemonId));
  try{
    const response = await fetch(url);
    if(!response.ok) throw new Error("Form lookup failed");
    const data = await response.json();
    const types = (data.types || []).sort((a,b) => a.slot - b.slot).map(item => formatPokemonName(item.type.name));
    const result = {id:Number(record.pokemonId),name:formatPokemonName(record.pokemonName || record.name || "Pokémon"),types,
      artwork:data.sprites?.other?.["official-artwork"]?.front_default || getPokemonArtwork(record)};
    dexGoTeamPokemonCache[key] = result;
    return result;
  }catch(error){
    const fallbackTypes = String(record.type || "").split(",").map(value => value.trim()).filter(Boolean);
    const result = {id:Number(record.pokemonId),name:formatPokemonName(record.pokemonName || record.name || "Pokémon"),
      types:fallbackTypes,artwork:getPokemonArtwork(record)};
    dexGoTeamPokemonCache[key] = result;
    return result;
  }
}
function dexGoNormalizeMove(value){
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");
}
function dexGoGetMoveRows(record, data){
  const rows = data.filter(item => Number(item.pokemon_id) === Number(record.pokemonId));
  if(!rows.length) return [];
  let wanted = String(record.variant || "Normal");
  if(wanted === "Mega X") wanted = "Mega_X";
  if(wanted === "Mega Y") wanted = "Mega_Y";
  if(wanted === "Dynamax" || wanted === "Gigantamax") wanted = "Normal";
  if(wanted === "Normal" && record.form && record.form !== "Normal") wanted = String(record.form);
  const normalized = dexGoNormalizeMove(wanted);
  const exact = rows.filter(item => dexGoNormalizeMove(item.form || "Normal") === normalized);
  return exact.length ? exact : rows.filter(item => dexGoNormalizeMove(item.form || "Normal") === "normal");
}
function dexGoGetRecommendedMoves(record, rank, moveData){
  if(!rank || !Array.isArray(rank.moveset) || rank.moveset.length < 3) return [];
  const rows = dexGoGetMoveRows(record, moveData);
  const normal = new Set();
  const elite = new Set();
  rows.forEach(row => {
    (row.fast_moves || []).concat(row.charged_moves || []).forEach(move => normal.add(dexGoNormalizeMove(move)));
    (row.elite_fast_moves || []).concat(row.elite_charged_moves || []).forEach(move => elite.add(dexGoNormalizeMove(move)));
  });
  return rank.moveset.slice(0,3).map((moveId,index) => {
    const key = dexGoNormalizeMove(moveId);
    const known = rows.flatMap(row => (row.fast_moves || []).concat(row.charged_moves || [], row.elite_fast_moves || [], row.elite_charged_moves || []))
      .find(name => dexGoNormalizeMove(name) === key);
    let availability = "Not in the current move pool";
    if(normal.has(key)) availability = "Currently TM-available";
    else if(elite.has(key)) availability = "Elite TM";
    return {name:known || String(moveId).replace(/_/g," ").toLowerCase().replace(/\b[a-z]/g,letter=>letter.toUpperCase()),
      kind:index===0?"Fast Move":"Charged Move",availability};
  });
}
function dexGoTypeWeaknesses(types){
  const weaknesses = new Set();
  (types || []).forEach(type => {
    const chart = typeChart[type];
    if(chart) (chart.weaknesses || []).forEach(value => weaknesses.add(value));
  });
  return weaknesses;
}
function dexGoEvaluateTeam(team){
  const weaknessCounts = {};
  const attackTypes = new Set();
  team.forEach(item => {
    (item.details.types || []).forEach(type => attackTypes.add(type));
    dexGoTypeWeaknesses(item.details.types).forEach(type => weaknessCounts[type] = (weaknessCounts[type] || 0) + 1);
  });
  const repeatedWeaknesses = Object.values(weaknessCounts).reduce((sum,count) => sum + (count > 1 ? (count - 1) : 0),0);
  const rankAverage = team.reduce((sum,item) => sum + Number(item.rank.score || 0),0) / team.length;
  return rankAverage + attackTypes.size * 1.4 - repeatedWeaknesses * 6;
}
async function renderTeamBuilder(){
  const result = document.getElementById("teamBuilderResult");
  const selects = ["teamBuilderPokemonA","teamBuilderPokemonB","teamBuilderPokemonC"].map(id => document.getElementById(id));
  if(!result || selects.some(el => !el)) return;
  const records = getTeamBuilderOwnedRecords();
  const selected = selects.map(el => records.find(item => String(item.id) === String(el.value))).filter(Boolean);
  if(selected.length !== 3){
    result.innerHTML = '<div class="team-builder-empty">Choose three Pokémon from My Pokémon.</div>';
    return;
  }
  if(new Set(selected.map(item => Number(item.pokemonId))).size !== 3){
    result.innerHTML = '<div class="team-builder-empty">Choose three different Pokémon species for a GBL team.</div>';
    return;
  }
  const request = ++dexGoTeamBuildRequest;
  result.innerHTML = '<div class="team-builder-empty">Loading PvP rankings, move availability and team analysis…</div>';
  try{
    const cp = getTeamBuilderLeagueCap();
    const [rankings, moveData, teamDetails] = await Promise.all([
      loadDexGoPvPRankings(cp), loadPokemonGoMovesData(), Promise.all(selected.map(fetchTeamBuilderPokemon))
    ]);
    if(request !== dexGoTeamBuildRequest) return;
    const team = selected.map((record,index) => ({record,details:teamDetails[index],rank:dexGoFindRank(record,rankings)}));
    const shared = {};
    team.forEach(item => dexGoTypeWeaknesses(item.details.types).forEach(type => shared[type] = (shared[type] || 0) + 1));
    const sharedWeaknesses = Object.keys(shared).filter(type => shared[type] > 1).sort((a,b) => shared[b] - shared[a]);
    const coverage = [...new Set(team.flatMap(item => item.details.types || []))];
    const cards = team.map((item,index) => {
      const moves = dexGoGetRecommendedMoves(item.record,item.rank,moveData);
      const score = item.rank ? Number(item.rank.score || 0).toFixed(1) : "—";
      const moveHtml = moves.length ? moves.map(move => '<div class="team-builder-move"><strong>' + escapeHtml(move.kind) + ':</strong> ' + escapeHtml(move.name) + ' <span class="team-builder-move-status">' + escapeHtml(move.availability) + '</span></div>').join("") :
        '<div class="team-builder-move-status">No ranked moveset found for this form in the selected format.</div>';
      return '<div class="team-builder-card"><div class="team-builder-pokemon"><img src="' + escapeHtml(item.details.artwork || getPokemonArtwork(item.record)) + '" alt="' + escapeHtml(item.details.name) + '"><div><strong>' + ["Lead","Safe Swap","Closer"][index] + '</strong><div>' + escapeHtml(item.details.name) + (item.record.variant && item.record.variant !== "Normal" ? " · " + escapeHtml(item.record.variant) : "") + '</div><div class="team-builder-types">' + escapeHtml((item.details.types || []).join(" / ")) + ' · CP ' + escapeHtml(item.record.cp || "—") + '</div><div class="team-builder-types">PvPoke score: ' + score + '</div></div></div><div class="team-builder-moves">' + moveHtml + '</div></div>';
    }).join("");
    result.innerHTML = '<div class="team-builder-summary">' + cards +
      '<div class="team-builder-card"><h3>⚠️ Shared Weaknesses</h3>' + (sharedWeaknesses.length ? sharedWeaknesses.map(type => '<span class="team-builder-chip team-builder-threat">' + escapeHtml(type) + ' × ' + shared[type] + '</span>').join("") : '<span class="team-builder-safe">No repeated type weaknesses found.</span>') + '</div>' +
      '<div class="team-builder-card"><h3>🎯 Type Coverage</h3>' + (coverage.length ? coverage.map(type => '<span class="team-builder-chip">' + escapeHtml(type) + '</span>').join("") : "Type data unavailable.") + '</div></div>' +
      '<div class="team-builder-card" style="margin-top:10px"><h3>ℹ️ Recommendation sources</h3><div style="font-size:12px;color:var(--muted)">Team members are selected only from My Pokémon. PvPoke supplies format rankings and suggested movesets; PoGoAPI checks whether each move is in the current TM or Elite TM pool. A move missing from the current pool is flagged, not presented as normally obtainable. Mega forms are not inserted into ordinary league teams unless ranking data explicitly contains that form.</div></div>';
  }catch(error){
    console.error("Dex Go AI team builder error:",error);
    if(request === dexGoTeamBuildRequest) result.innerHTML = '<div class="team-builder-empty">Battle data could not be loaded right now. Your collection is unchanged. Please try again later.</div>';
  }
}
async function autoBuildTeam(){
  const button = document.getElementById("teamBuilderAutoBuildBtn");
  const result = document.getElementById("teamBuilderResult");
  const selects = ["teamBuilderPokemonA","teamBuilderPokemonB","teamBuilderPokemonC"].map(id => document.getElementById(id));
  if(!result || selects.some(el => !el)) return;
  const cp = getTeamBuilderLeagueCap();
  const cap = cp === 10000 ? Infinity : cp;
  const eligible = getTeamBuilderOwnedRecords().filter(item => cp === 10000 || (Number(item.cp) > 0 && Number(item.cp) <= cap));
  const uniqueSpecies = new Set(eligible.map(item => Number(item.pokemonId)));
  if(uniqueSpecies.size < 3){
    result.innerHTML = '<div class="team-builder-empty">You need at least three different Pokémon in My Pokémon with CP recorded and eligible for this league. No collection data was changed.</div>';
    return;
  }
  if(button){button.disabled=true;button.textContent="Building team…";}
  result.innerHTML = '<div class="team-builder-empty">Checking your owned Pokémon against current ' + (cp===1500?"Great":cp===2500?"Ultra":"Master") + ' League rankings…</div>';
  try{
    const rankings = await loadDexGoPvPRankings(cp);
    const candidates = eligible.map(record => ({record,rank:dexGoFindRank(record,rankings)}))
      .filter(item => item.rank && Number.isFinite(Number(item.rank.score)))
      .sort((a,b) => Number(b.rank.score) - Number(a.rank.score));
    const bestBySpecies = new Map();
    candidates.forEach(item => {
      const key = Number(item.record.pokemonId);
      const previous = bestBySpecies.get(key);
      const iv = Number(item.record.defenseIV || 0) + Number(item.record.staminaIV || 0) - Number(item.record.attackIV || 0) * 0.35;
      const previousIV = previous ? Number(previous.record.defenseIV || 0) + Number(previous.record.staminaIV || 0) - Number(previous.record.attackIV || 0) * 0.35 : -Infinity;
      if(!previous || Number(item.rank.score) > Number(previous.rank.score) || (Number(item.rank.score) === Number(previous.rank.score) && iv > previousIV)) bestBySpecies.set(key,item);
    });
    const pool = [...bestBySpecies.values()].slice(0,32);
    if(pool.length < 3) throw new Error("Not enough owned Pokémon have rankings for this format.");
    const detailList = await Promise.all(pool.map(item => fetchTeamBuilderPokemon(item.record)));
    pool.forEach((item,index) => item.details = detailList[index]);
    let best = null;
    for(let i=0;i<pool.length-2;i++){
      for(let j=i+1;j<pool.length-1;j++){
        for(let k=j+1;k<pool.length;k++){
          const combo = [pool[i],pool[j],pool[k]];
          const score = dexGoEvaluateTeam(combo);
          if(!best || score > best.score) best = {team:combo,score};
        }
      }
    }
    if(!best) throw new Error("No valid three-Pokémon team found.");
    best.team.forEach((item,index) => {selects[index].value=String(item.record.id);});
    await renderTeamBuilder();
    const note = document.createElement("div");
    note.className = "team-builder-empty";
    note.textContent = "Best team found from " + pool.length + " eligible Pokémon in My Pokémon. Team score balances PvPoke ranking scores with repeated weaknesses and type coverage.";
    result.prepend(note);
  }catch(error){
    console.error("Dex Go automatic team selection error:",error);
    result.innerHTML = '<div class="team-builder-empty">Could not build a team: ' + escapeHtml(error.message || "Battle data unavailable") + '. Your collection was not changed.</div>';
  }finally{
    if(button){button.disabled=false;button.textContent="✨ Build Best Team";}
  }
}
let dexGoTeamBuilderCollectionChangeTimer = null;
window.addEventListener("dexgo:collection-changed",function(){
  /* Do not rebuild while the user is elsewhere; the next Team Builder open
     always reads the latest collection and recalculates automatically. */
  if(!document.getElementById("teamBuilder")?.classList.contains("active")) return;
  if(dexGoTeamBuilderCollectionChangeTimer) clearTimeout(dexGoTeamBuilderCollectionChangeTimer);
  dexGoTeamBuilderCollectionChangeTimer=setTimeout(function(){
    dexGoTeamBuilderCollectionChangeTimer=null;
    populateTeamBuilderSelectors();
  },180);
});
document.getElementById("teamBuilderLeague")?.addEventListener("change",function(){
  populateTeamBuilderSelectors();
});
populateTeamBuilderSelectors();
