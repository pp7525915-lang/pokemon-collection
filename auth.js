/* Dex Go Account System — Part 30A + Part 31
   Supabase browser configuration.
   The publishable key is safe for browser use; never put a secret/service-role key here.
*/
const DEX_GO_SUPABASE_URL = "https://iskjaqzegrzuqmckhutd.supabase.co";
const DEX_GO_SUPABASE_ANON_KEY = "sb_publishable_nteVgtGKXPPJhgsY65lR1Q__ys6ZGIr";

let dexGoSupabase = null;
let dexGoCloudSyncTimer = null;
let dexGoCloudSyncInFlight = false;
let dexGoCloudSyncQueued = null;
let dexGoCloudLastSyncedAt = null;
let dexGoCollectionVisibility = "private";
let dexGoCloudLoadInFlight = null;
let dexGoLastLoadedUserId = null;
let dexGoActiveAccountCollection = null;
let dexGoActiveAccountUserId = null;

function dexGoSafeParseArray(raw,fallback=[]){
  if(typeof raw!=="string"||!raw.trim())return Array.isArray(fallback)?fallback:[];
  try{
    const parsed=JSON.parse(raw);
    return Array.isArray(parsed)?parsed:(Array.isArray(fallback)?fallback:[]);
  }catch(error){
    console.error("Dex Go invalid stored JSON:",error);
    return Array.isArray(fallback)?fallback:[];
  }
}


function dexGoSafeSetStorage(key,value){
  try{
    localStorage.setItem(key,value);
    return true;
  }catch(error){
    console.error("Dex Go local storage write error:",error);
    return false;
  }
}

function dexGoEnsureCollectionRecordIds(collection){
  if(!Array.isArray(collection))return [];
  const usedIds=new Set();
  return collection.filter(item=>item&&typeof item==="object").map(item=>{
    const existingId=item.id!=null?String(item.id).trim():"";
    if(existingId&&!usedIds.has(existingId)){
      usedIds.add(existingId);
      return item;
    }
    let id=null;
    try{
      if(window.crypto&&typeof window.crypto.randomUUID==="function")id=window.crypto.randomUUID();
    }catch(error){}
    if(!id)id="dexgo-"+Date.now()+"-"+Math.random().toString(36).slice(2,10);
    while(usedIds.has(id))id="dexgo-"+Date.now()+"-"+Math.random().toString(36).slice(2,10);
    usedIds.add(id);
    return {...item,id};
  });
}

function dexGoRenderCloudSyncStatus(message,isError=false){
  const status=document.getElementById("cloudSyncStatusText");
  const last=document.getElementById("cloudSyncLastSynced");
  if(status)status.textContent=message;
  if(last){
    last.textContent=dexGoCloudLastSyncedAt
      ? "Last synced: "+new Date(dexGoCloudLastSyncedAt).toLocaleString()
      : "Cloud sync has not run yet.";
    last.style.color=isError?"#991b1b":"var(--muted)";
  }
}

function dexGoAccountMessage(message,isError=false){
  const box=document.getElementById("accountMessage");
  if(!box)return;
  box.textContent=message;
  box.style.display="block";
  box.style.background=isError?"#fef2f2":"#ecfdf5";
  box.style.color=isError?"#991b1b":"#065f46";
}

function dexGoSetAccountState(user){
  window.dexGoCurrentUserId=user?.id||null;
  const guest=document.getElementById("accountGuestView");
  const signed=document.getElementById("accountUserView");
  const status=document.getElementById("accountStatusText");
  const email=document.getElementById("accountUserEmail");
  const id=document.getElementById("accountUserId");
  const avatar=document.getElementById("accountAvatar");
  if(!guest||!signed)return;
  if(user){
    guest.style.display="none";
    signed.style.display="block";
    if(status)status.textContent="Signed in — your Dex Go account is active.";
    if(email)email.textContent=user.email||"Signed in";
    if(id)id.textContent=user.id?"User ID: "+user.id:"";
    if(avatar)avatar.textContent="✅";
  }else{
    guest.style.display="block";
    signed.style.display="none";
    if(status)status.textContent="Guest mode — your collection is stored on this device.";
    if(avatar)avatar.textContent="👤";
  }
}

function dexGoIsSignedIn(){
  return !!window.dexGoCurrentUserId;
}

async function dexGoWriteCloudCollection(collection){
  if(!dexGoSupabase)return {ok:false,error:"Supabase is not initialized."};
  const {data:{session},error:sessionError}=await dexGoSupabase.auth.getSession();
  if(sessionError)return {ok:false,error:sessionError.message||"Could not read the current session."};
  const user=session?.user;
  if(!user)return {ok:false,error:"No signed-in user."};
  const payload={
    user_id:user.id,
    collection:Array.isArray(collection)?collection:[],
    visibility:dexGoCollectionVisibility,
    updated_at:new Date().toISOString()
  };
  const {error}=await dexGoSupabase
    .from("user_collections")
    .upsert(payload,{onConflict:"user_id"});
  if(error){
    console.error("Dex Go cloud save error:",error);
    dexGoRenderCloudSyncStatus("Cloud sync failed. Your local collection is still safe.",true);
    dexGoAccountMessage("Cloud sync could not save your latest collection. Your local collection is still safe.",true);
    return {ok:false,error:error.message||"Cloud save failed."};
  }
  dexGoCloudLastSyncedAt=payload.updated_at;
  dexGoRenderCloudSyncStatus("Cloud sync is up to date.");
  return {ok:true,data:payload};
}

function dexGoQueueCloudSync(collection){
  if(!dexGoIsSignedIn())return;
  dexGoCloudSyncQueued=Array.isArray(collection)
    ? dexGoEnsureCollectionRecordIds(collection).map(item=>({...item}))
    : [];
  clearTimeout(dexGoCloudSyncTimer);
  dexGoCloudSyncTimer=setTimeout(async()=>{
    if(dexGoCloudSyncInFlight)return;
    dexGoCloudSyncInFlight=true;
    const queued=dexGoCloudSyncQueued;
    dexGoCloudSyncQueued=null;
    try{
      await dexGoWriteCloudCollection(queued||[]);
    }finally{
      dexGoCloudSyncInFlight=false;
      if(dexGoCloudSyncQueued!==null)dexGoQueueCloudSync(dexGoCloudSyncQueued);
    }
  },500);
}

function dexGoHydrateLocalCollectionForUser(userId){
  if(!userId||typeof dexGoReadRecoverySources!=="function")return 0;
  const sources=dexGoReadRecoverySources(userId);
  const account=sources.find(item=>item.key==="dexGoCollection_"+userId);
  if(!account||!Array.isArray(account.collection)||!account.collection.length)return 0;

  const normalized=dexGoEnsureCollectionRecordIds(account.collection);
  dexGoActiveAccountUserId=userId;
  dexGoActiveAccountCollection=normalized.map(item=>({...item}));
  const saved=dexGoSafeSetStorage("dexGoCollection_"+userId,JSON.stringify(normalized));
  if(!saved)return 0;

  // Only hydrate this signed-in user's account copy. Guest data must never be
  // promoted into the account during login.
  if(typeof renderCollection==="function")renderCollection();
  if(typeof updateStats==="function")updateStats();
  if(typeof updatePokedex==="function")updatePokedex();
  if(typeof populateComparisonSelectors==="function")populateComparisonSelectors();
  return normalized.length;
}

async function dexGoDirectAccountCloudHydration(user){
  if(!dexGoSupabase||!user?.id)return false;
  const accountStorageKey="dexGoCollection_"+user.id;
  try{
    const {data,error}=await dexGoSupabase
      .from("user_collections")
      .select("collection,updated_at,visibility")
      .eq("user_id",user.id)
      .maybeSingle();
    if(error){
      console.error("Dex Go direct account hydration error:",error);
      return false;
    }
    if(!data||!Array.isArray(data.collection)||data.collection.length===0)return false;
    const normalized=dexGoEnsureCollectionRecordIds(data.collection);
    dexGoActiveAccountUserId=user.id;
    dexGoActiveAccountCollection=normalized.map(item=>({...item}));
    dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalized));
    dexGoCollectionVisibility=data.visibility==="public"?"public":"private";
    dexGoCloudLastSyncedAt=data.updated_at||null;
    dexGoLastLoadedUserId=user.id;
    if(typeof renderCollection==="function")renderCollection();
    if(typeof updateStats==="function")updateStats();
    if(typeof updatePokedex==="function")updatePokedex();
    if(typeof populateComparisonSelectors==="function")populateComparisonSelectors();
    dexGoRenderCloudSyncStatus("Cloud collection loaded: "+normalized.length+" Pokémon.");
    dexGoAccountMessage("Loaded "+normalized.length+" Pokémon from your account automatically.");
    return true;
  }catch(error){
    console.error("Dex Go direct account hydration exception:",error);
    return false;
  }
}

async function dexGoLoadCloudCollectionInternal(){
  if(!dexGoSupabase)return;
  const {data:{session}}=await dexGoSupabase.auth.getSession();
  const user=session?.user;
  if(!user)return;

  const accountStorageKey="dexGoCollection_"+user.id;

  const recoveryKey="dexGoCollection_recovery_"+user.id;
  const localCollections=[];
  const seenLocalKeys=new Set();

  // Read the protected snapshot BEFORE creating/updating any new backup.
  // A bad/empty account key must never overwrite the last known-good recovery copy.
  let protectedRecovery=[];
  try{
    const recoveryRaw=localStorage.getItem(recoveryKey);
    const recoveryParsed=recoveryRaw?(()=>{try{return JSON.parse(recoveryRaw);}catch(error){return null;}})():null;
    if(Array.isArray(recoveryParsed?.collection))protectedRecovery=recoveryParsed.collection;
  }catch(error){
    console.error("Dex Go protected recovery read error:",error);
  }

  // Only use this account's local copy plus the legacy/guest migration sources.
  // Never merge another signed-in user's account key into this account.
  const allowedLocalKeys=new Set([
    accountStorageKey,
    recoveryKey
  ]);
  try{
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key||!allowedLocalKeys.has(key)||seenLocalKeys.has(key))continue;
      seenLocalKeys.add(key);
      const raw=localStorage.getItem(key);
      if(!raw)continue;
      const parsed=dexGoSafeParseArray(raw,null);
      if(Array.isArray(parsed))localCollections.push({key,collection:parsed});
    }
  }catch(error){
    console.error("Dex Go local collection recovery scan error:",error);
  }

  // Keep the larger trusted snapshot. Never replace a larger recovery copy with
  // an empty/partial account collection during sign-in.
  const currentLocal=localCollections.reduce((all,item)=>all.concat(item.collection),[]);
  const snapshotCandidate=dexGoEnsureCollectionRecordIds(
    currentLocal.length>=protectedRecovery.length?currentLocal:protectedRecovery
  );
  if(snapshotCandidate.length){
    dexGoSafeSetStorage(recoveryKey,JSON.stringify({
      savedAt:new Date().toISOString(),
      collection:snapshotCandidate
    }));
    if(protectedRecovery.length<snapshotCandidate.length)protectedRecovery=snapshotCandidate;
  }

  // Include the protected snapshot as a recovery source.
  if(protectedRecovery.length){
    localCollections.push({key:recoveryKey,collection:protectedRecovery});
  }

  const {data,error}=await dexGoSupabase
    .from("user_collections")
    .select("collection,updated_at,visibility")
    .eq("user_id",user.id)
    .maybeSingle();

  if(error){
    console.error("Dex Go cloud load error:",error);

    // Cloud read failures must never hide a collection that is already on
    // this device. RLS/session timing errors can make the cloud query fail
    // even while the signed-in user's local collection is perfectly usable.
    const localCandidates=localCollections
      .filter(item=>item.key===accountStorageKey&&Array.isArray(item.collection)&&item.collection.length>0);
    const localCollection=localCandidates.length
      ? localCandidates[0].collection
      : [];

    if(localCollection.length){
      const normalizedLocal=dexGoEnsureCollectionRecordIds(localCollection);
      const saved=dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalizedLocal));
      if(saved){
        if(typeof renderCollection==="function")renderCollection();
        if(typeof updateStats==="function")updateStats();
        if(typeof updatePokedex==="function")updatePokedex();
        if(typeof populateComparisonSelectors==="function")populateComparisonSelectors();

        // Queue a retry rather than blocking the UI on a temporary cloud/RLS
        // failure. Local records remain visible immediately.
        dexGoQueueCloudSync(normalizedLocal);
        dexGoAccountMessage("Cloud load failed, but your "+normalizedLocal.length+" local Pokémon were restored and kept safe.",true);
        dexGoRenderCloudSyncStatus("Cloud load failed. Local collection preserved.",true);
        return;
      }
    }

    dexGoAccountMessage("Cloud load failed and no local collection was available. Nothing was overwritten.",true);
    dexGoRenderCloudSyncStatus("Cloud load failed. Local data preserved.",true);
    return;
  }

  if(data){
    dexGoCollectionVisibility=data.visibility==="public"?"public":"private";
    const visibilitySelect=document.getElementById("collectionVisibility");
    if(visibilitySelect)visibilitySelect.value=dexGoCollectionVisibility;
    dexGoRenderVisibilityStatus();
    dexGoCloudLastSyncedAt=data.updated_at||null;
    dexGoRenderCloudSyncStatus("Cloud collection loaded.");

    const cloudCollection=dexGoEnsureCollectionRecordIds(Array.isArray(data.collection)?data.collection:[]);
    const merged=[];
    const seen=new Set();

    const recordKey=item=>dexGoCollectionRecordKey(item);

    [...cloudCollection,...localCollections.flatMap(item=>item.collection)].forEach(item=>{
      if(!item||typeof item!=="object")return;
      const key=recordKey(item)||("raw:"+JSON.stringify(item));
      if(seen.has(key))return;
      seen.add(key);
      merged.push(item);
    });

    // Never replace device data with an empty/older cloud snapshot.
    // Only write the merged result when it actually contains device records.
    const hasLocalRecords=localCollections.some(item=>item.collection.length>0);
    const needsMerge=merged.length!==cloudCollection.length;

    if(needsMerge){
      const normalizedMerged=dexGoEnsureCollectionRecordIds(merged);
      dexGoActiveAccountUserId=user.id;
      dexGoActiveAccountCollection=normalizedMerged.map(item=>({...item}));
      dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalizedMerged));
      const writeResult=await dexGoWriteCloudCollection(normalizedMerged);
      if(!writeResult.ok){
        dexGoAccountMessage("Recovered device data locally, but cloud sync failed. Your local collection was not discarded.",true);
        return;
      }
      if(typeof renderCollection==="function")renderCollection();
      if(typeof updateStats==="function")updateStats();
      if(typeof updatePokedex==="function")updatePokedex();
      dexGoAccountMessage("Recovered "+merged.length+" Pokémon from cloud/device data and synced the merged collection.");
      return;
    }

    const normalizedCloud=dexGoEnsureCollectionRecordIds(cloudCollection);
    dexGoActiveAccountUserId=user.id;
    dexGoActiveAccountCollection=normalizedCloud.map(item=>({...item}));
    dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalizedCloud));
    if(typeof renderCollection==="function")renderCollection();
    if(typeof updateStats==="function")updateStats();
    if(typeof updatePokedex==="function")updatePokedex();
    return;
  }

  // No readable cloud row. Do NOT blindly write an empty local collection,
  // because that can destroy a cloud snapshot when RLS/session state is wrong.
  const localCollection=localCollections.find(item=>item.key===accountStorageKey)?.collection
    ||[];

  if(localCollection.length){
    const normalizedLocal=dexGoEnsureCollectionRecordIds(localCollection);
    dexGoActiveAccountUserId=user.id;
    dexGoActiveAccountCollection=normalizedLocal.map(item=>({...item}));
    dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalizedLocal));
    const writeResult=await dexGoWriteCloudCollection(normalizedLocal);
    if(!writeResult.ok){
      dexGoAccountMessage("Recovered "+normalizedLocal.length+" Pokémon locally, but cloud sync failed. Your local collection was not discarded.",true);
      return;
    }
    if(typeof renderCollection==="function")renderCollection();
    if(typeof updateStats==="function")updateStats();
    if(typeof updatePokedex==="function")updatePokedex();
    dexGoAccountMessage("Recovered "+localCollection.length+" Pokémon from this device and synced them.");
    return;
  }

  dexGoAccountMessage("No readable cloud collection was found. Your device data was preserved; nothing was overwritten.",true);
  dexGoRenderCloudSyncStatus("No cloud collection found. Local data preserved.",true);
}
async function dexGoLoadCloudCollection(){
  if(!dexGoSupabase)return;
  const {data:{session}}=await dexGoSupabase.auth.getSession();
  const user=session?.user;
  if(!user)return;
  if(dexGoCloudLoadInFlight){
    if(dexGoCloudLoadInFlight.userId===user.id)return dexGoCloudLoadInFlight.promise;
  }
  // Do not trust the loaded-user guard if the account collection is currently
  // empty. A previous render/auth timing race can leave localStorage empty even
  // though cloud/recovery data is available; in that case force one fresh load.
  if(dexGoLastLoadedUserId===user.id){
    const currentCollection=typeof getCollection==="function"?getCollection():[];
    if(currentCollection.length>0)return;
    dexGoLastLoadedUserId=null;
  }
  const promise=dexGoLoadCloudCollectionInternal().then(result=>{
    dexGoLastLoadedUserId=user.id;
    return result;
  }).finally(()=>{
    if(dexGoCloudLoadInFlight&&dexGoCloudLoadInFlight.promise===promise)dexGoCloudLoadInFlight=null;
  });
  dexGoCloudLoadInFlight={userId:user.id,promise};
  return promise;
}

async function dexGoSyncNow(){
  if(!dexGoSupabase||!dexGoIsSignedIn()){
    dexGoAccountMessage("Sign in first to sync your collection.",true);
    return;
  }
  clearTimeout(dexGoCloudSyncTimer);
  dexGoCloudSyncQueued=null;
  const current=dexGoSafeParseArray(localStorage.getItem(dexGoCollectionStorageKey()),[]);
  const normalized=dexGoEnsureCollectionRecordIds(current);
  dexGoSafeSetStorage(dexGoCollectionStorageKey(),JSON.stringify(normalized));
  dexGoRenderCloudSyncStatus("Syncing your collection...");
  const result=await dexGoWriteCloudCollection(normalized);
  if(result.ok){
    dexGoAccountMessage("Sync complete. "+normalized.length+" Pokémon saved to your account.");
    dexGoRenderCloudSyncStatus("Cloud sync is up to date.");
  }else{
    dexGoAccountMessage("Sync failed. Your local collection is still safe.",true);
    dexGoRenderCloudSyncStatus("Cloud sync failed. Local data preserved.",true);
  }
}

async function dexGoSetCollectionVisibility(value){
  if(!dexGoIsSignedIn()){
    const select=document.getElementById("collectionVisibility");
    if(select)select.value="private";
    dexGoAccountMessage("Sign in to change collection visibility.",true);
    return;
  }
  dexGoCollectionVisibility=value==="public"?"public":"private";
  dexGoRenderVisibilityStatus();
  dexGoRenderCloudSyncStatus("Saving visibility setting...");
  try{
    const writeResult=await dexGoWriteCloudCollection(typeof getCollection==="function"?getCollection():[]);
    if(!writeResult.ok)throw new Error(writeResult.error||"Visibility save failed.");
    dexGoAccountMessage(dexGoCollectionVisibility==="public"?"Collection is now public.":"Collection is now private.");
  }catch(error){
    dexGoCollectionVisibility="private";
    const select=document.getElementById("collectionVisibility");
    if(select)select.value="private";
    dexGoRenderVisibilityStatus();
    console.error("Dex Go visibility update error:",error);
    dexGoAccountMessage("Could not update collection visibility.",true);
  }
}

function dexGoRenderVisibilityStatus(){
  const box=document.getElementById("collectionVisibilityStatus");
  if(box){
    box.textContent=dexGoCollectionVisibility==="public"
      ? "🌐 Public: your collection can be viewed from your public link."
      : "🔒 Private: your collection is not publicly readable.";
  }
}

async function dexGoCreatePublicCollectionLink(){
  if(!dexGoIsSignedIn()){
    dexGoAccountMessage("Sign in first to create a public collection link.",true);
    return;
  }
  if(dexGoCollectionVisibility!=="public"){
    await dexGoSetCollectionVisibility("public");
  }
  const link=window.location.origin+window.location.pathname+"#publicCollection="+encodeURIComponent(window.dexGoCurrentUserId);
  const message=document.getElementById("collectionShareMessage");
  try{
    await navigator.clipboard.writeText(link);
    if(message)message.textContent="Public collection link copied.";
  }catch(error){
    if(message)message.textContent=link;
  }
}

async function dexGoLoadPublicCollection(){
  const match=window.location.hash.match(/(?:^|#)publicCollection=([^&]+)/);
  if(!match||!dexGoSupabase)return;
  const userId=decodeURIComponent(match[1]);
  const {data,error}=await dexGoSupabase
    .from("user_collections")
    .select("collection,visibility,updated_at")
    .eq("user_id",userId)
    .eq("visibility","public")
    .maybeSingle();
  if(error||!data){
    dexGoAccountMessage("This collection is private or unavailable.",true);
    return;
  }
  const collection=Array.isArray(data.collection)?data.collection:[];
  const overlay=document.createElement("div");
  overlay.id="dexGoPublicCollectionOverlay";
  overlay.style.cssText="position:fixed;inset:0;z-index:9999;background:var(--bg);color:var(--text);overflow:auto;padding:18px";
  const header=document.createElement("div");
  header.style.cssText="max-width:900px;margin:0 auto 16px;display:flex;justify-content:space-between;align-items:center;gap:12px";
  const title=document.createElement("h2");
  title.textContent="🌐 Public Dex Go Collection";
  const close=document.createElement("button");
  close.className="secondary-btn";close.textContent="Close";close.type="button";
  close.onclick=()=>overlay.remove();
  header.append(title,close);
  const summary=document.createElement("p");
  const unique=new Set(collection.map(item=>String(item.pokemonId||item.name||""))).size;
  const shiny=collection.filter(item=>item.shiny).length;
  summary.textContent=collection.length+" records • "+unique+" species • "+shiny+" shiny";
  const grid=document.createElement("div");
  grid.style.cssText="max-width:900px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px";
  collection.slice(0,500).forEach(item=>{
    const card=document.createElement("div");
    card.className="panel";
    card.style.margin="0";
    const name=document.createElement("strong");
    name.textContent=String(item.name||"Unknown Pokémon");
    const details=document.createElement("div");
    details.style.cssText="font-size:12px;color:var(--muted);margin-top:6px";
    const parts=[];
    if(item.cp)parts.push("CP "+item.cp);
    if(item.ivPercent!=null)parts.push("IV "+item.ivPercent+"%");
    if(item.shiny)parts.push("✨ Shiny");
    if(item.lucky)parts.push("🍀 Lucky");
    if(item.gender&&item.gender!=="Unknown")parts.push("⚥ "+item.gender);
    details.textContent=parts.join(" • ")||"Collection record";
    card.append(name,details);
    grid.appendChild(card);
  });
  const note=document.createElement("p");
  note.style.cssText="max-width:900px;margin:16px auto;color:var(--muted);font-size:12px";
  note.textContent=collection.length>500?"Showing the first 500 records for performance.":"Read-only public collection. Your own collection is not changed.";
  overlay.append(header,summary,grid,note);
  document.body.appendChild(overlay);
}

async function dexGoInitAuth(){
  if(!DEX_GO_SUPABASE_URL||!DEX_GO_SUPABASE_ANON_KEY){
    dexGoSetAccountState(null);
    dexGoRenderCloudSyncStatus("Cloud sync is unavailable.");
    dexGoAccountMessage("Account backend is not connected yet. Add your Supabase project URL and publishable key to auth.js to enable login.",true);
    return;
  }
  if(!window.supabase||!window.supabase.createClient){
    dexGoAccountMessage("Account service could not load. Please refresh the page.",true);
    return;
  }
  dexGoSupabase=window.supabase.createClient(DEX_GO_SUPABASE_URL,DEX_GO_SUPABASE_ANON_KEY);
  const {data,error}=await dexGoSupabase.auth.getSession();
  if(error){
    dexGoAccountMessage(error.message,true);
    return;
  }
  const initialUser=data.session?.user||null;
  dexGoSetAccountState(initialUser);
  dexGoRenderCloudSyncStatus(initialUser?"Cloud sync is ready.":"Sign in to enable cloud sync.");
  if(initialUser){
    // Hydrate any already-saved device collection before waiting on Supabase.
    // This makes existing Pokémon appear immediately when the account opens.
    dexGoHydrateLocalCollectionForUser(initialUser.id);
    const hydratedFromCloud=await dexGoDirectAccountCloudHydration(initialUser);
    if(!hydratedFromCloud){
      await dexGoLoadCloudCollection();
      await dexGoAutoRecoverCollection();
    }
    // Account data must be visible immediately after opening the account.
    // If an auth/storage timing race left the collection empty, retry the
    // reconciliation without requiring the user to press a recovery button.
    setTimeout(async()=>{
      if(!dexGoIsSignedIn())return;
      const current=typeof getCollection==="function"?getCollection():[];
      if(current.length===0){
        dexGoLastLoadedUserId=null;
        await dexGoLoadCloudCollection();
        await dexGoAutoRecoverCollection();
      }
    },250);
  }
  await dexGoLoadPublicCollection();

  // Keep the auth listener synchronous. Supabase recommends avoiding async work
  // directly inside onAuthStateChange because it can deadlock other auth calls.
  // Also, TOKEN_REFRESHED happens during normal session maintenance and must not
  // reload the collection from an older cloud snapshot.
  dexGoSupabase.auth.onAuthStateChange((_event,session)=>{
    const user=session?.user||null;
    dexGoSetAccountState(user);
    if(!user){
      dexGoActiveAccountUserId=null;
      dexGoActiveAccountCollection=null;
    }
    dexGoRenderCloudSyncStatus(user?"Cloud sync is ready.":"Sign in to enable cloud sync.");

    if(user){
      // Initial session loading is already handled above. Only reload the
      // collection when the signed-in user actually changes/authenticates again.
      if(_event==="SIGNED_IN"||_event==="USER_UPDATED"){
        setTimeout(async()=>{
          // Restore the local account/device copy first, then reconcile with cloud.
          dexGoHydrateLocalCollectionForUser(user.id);
          const hydratedFromCloud=await dexGoDirectAccountCloudHydration(user);
          if(!hydratedFromCloud){
            await dexGoLoadCloudCollection();
            await dexGoAutoRecoverCollection();
          }
          const current=typeof getCollection==="function"?getCollection():[];
          if(current.length===0){
            dexGoLastLoadedUserId=null;
            await dexGoLoadCloudCollection();
            await dexGoAutoRecoverCollection();
          }
        },0);
      }
    }else{
      dexGoLastLoadedUserId=null;
      dexGoCloudLoadInFlight=null;
      clearTimeout(dexGoCloudSyncTimer);
      dexGoCloudSyncQueued=null;
      if(typeof getCollection==="function"){
        const guestCollection=getCollection();
        if(typeof renderCollection==="function")renderCollection();
        if(typeof updateStats==="function")updateStats();
      }
      if(typeof dexGoRenderActivityLog==="function")dexGoRenderActivityLog();
    }
  });
}

function dexGoCredentials(){
  const email=document.getElementById("accountEmail")?.value.trim();
  const password=document.getElementById("accountPassword")?.value||"";
  if(!email||!password){
    dexGoAccountMessage("Enter your email and password.",true);
    return null;
  }
  return {email,password};
}

async function dexGoSignUp(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
  const credentials=dexGoCredentials(); if(!credentials)return;
  const {error}=await dexGoSupabase.auth.signUp(credentials);
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoAccountMessage("Account created. Check your email if email confirmation is enabled.");
  if(typeof dexGoAddActivity==="function")dexGoAddActivity("Created a Dex Go account","👤");
}

async function dexGoSignIn(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
  const credentials=dexGoCredentials(); if(!credentials)return;
  const {error}=await dexGoSupabase.auth.signInWithPassword(credentials);
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoAccountMessage("Logged in successfully.");
  if(typeof dexGoAddActivity==="function")dexGoAddActivity("Logged in to Dex Go","🔐");
}

async function dexGoSignOut(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
  if(typeof dexGoAddActivity==="function")dexGoAddActivity("Logged out of Dex Go","🚪");
  const {error}=await dexGoSupabase.auth.signOut();
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoAccountMessage("Logged out successfully.");
}

async function dexGoResetPassword(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
  const email=document.getElementById("accountEmail")?.value.trim();
  if(!email){dexGoAccountMessage("Enter your email first, then choose Forgot password.",true);return;}
  const redirectTo=window.location.origin+window.location.pathname;
  const {error}=await dexGoSupabase.auth.resetPasswordForEmail(email,{redirectTo});
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoAccountMessage("Password reset email sent.");
}

window.addEventListener("load",dexGoInitAuth);


function dexGoCollectionRecordKey(item){
  if(!item||typeof item!=="object")return null;
  // Generated local record IDs are not portable across cloud/recovery copies.
  // Use the Pokémon record fields for reconciliation so the same catch is not
  // duplicated just because it received a different UUID on another copy.
  const pokemonId=Number(item.pokemonId);
  const name=String(item.name||"").trim().toLowerCase();
  const form=String(item.form||item.variant||"").trim().toLowerCase();
  const costume=String(item.costume||"").trim().toLowerCase();
  const caughtDate=String(item.caughtDate||"").trim();
  const cp=item.cp!=null?String(item.cp):"";
  const iv=item.ivPercent!=null?String(item.ivPercent):"";
  const shiny=item.shiny?"1":"0";
  const lucky=item.lucky?"1":"0";
  const shadow=item.shadow?"1":"0";
  const purified=item.purified?"1":"0";
  const gender=String(item.gender||"").trim().toLowerCase();
  return ["p",Number.isFinite(pokemonId)?pokemonId:name,form,costume,caughtDate,cp,iv,shiny,lucky,shadow,purified,gender].join("|");
}

function dexGoRecoveryRecordKey(item){
  return dexGoCollectionRecordKey(item);
}

function dexGoReadRecoverySources(userId){
  const keys=[
    "dexGoCollection_"+userId,
    "dexGoCollection_recovery_"+userId
  ];
  const sources=[];
  const seenKeys=new Set();
  keys.forEach(key=>{
    if(seenKeys.has(key))return;
    seenKeys.add(key);
    try{
      const raw=localStorage.getItem(key);
      const parsed=raw?(()=>{try{return JSON.parse(raw);}catch(error){return null;}})():null;
      const collection=Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.collection)?parsed.collection:[]);
      sources.push({key,count:collection.length,collection});
    }catch(error){
      sources.push({key,count:0,collection:[],error:true});
    }
  });
  return sources;
}

async function dexGoAutoRecoverCollection(){
  if(!dexGoIsSignedIn())return false;
  const userId=window.dexGoCurrentUserId;
  const recoveryKey="dexGoCollection_recovery_"+userId;
  let recovery=[];
  try{
    const raw=localStorage.getItem(recoveryKey);
    const parsed=raw?(()=>{try{return JSON.parse(raw);}catch(error){return null;}})():null;
    recovery=Array.isArray(parsed?.collection)?parsed.collection:[];
  }catch(error){
    console.error("Dex Go automatic recovery snapshot error:",error);
  }
  if(!recovery.length)return false;

  const current=typeof getCollection==="function"?getCollection():[];
  const seen=new Set();
  current.forEach(item=>{
    const key=dexGoCollectionRecordKey(item)||("raw:"+JSON.stringify(item));
    seen.add(key);
  });

  const missing=recovery.filter(item=>{
    const key=dexGoCollectionRecordKey(item)||("raw:"+JSON.stringify(item));
    return !seen.has(key);
  });
  if(!missing.length)return false;

  const normalized=dexGoEnsureCollectionRecordIds([...current,...missing]);
  dexGoSafeSetStorage("dexGoCollection_"+userId,JSON.stringify(normalized));
  const writeResult=await dexGoWriteCloudCollection(normalized);
  if(!writeResult.ok){
    dexGoAccountMessage("Recovered "+missing.length+" missing Pokémon on this device. Cloud sync will retry.",true);
  }else{
    dexGoAccountMessage("Automatically recovered "+missing.length+" missing Pokémon from your protected backup.");
  }
  if(typeof renderCollection==="function")renderCollection();
  if(typeof updateStats==="function")updateStats();
  if(typeof updatePokedex==="function")updatePokedex();
  if(typeof populateComparisonSelectors==="function")populateComparisonSelectors();
  return true;
}

async function dexGoInspectRecovery(){
  if(!dexGoIsSignedIn()||!dexGoSupabase){
    dexGoAccountMessage("Sign in is required to inspect account recovery data.",true);
    return;
  }
  const userId=window.dexGoCurrentUserId;
  const sources=dexGoReadRecoverySources(userId);
  let cloudCount=null;
  let cloudError="";
  try{
    const {data,error}=await dexGoSupabase
      .from("user_collections")
      .select("collection,updated_at")
      .eq("user_id",userId)
      .maybeSingle();
    if(error)cloudError=error.message;
    else cloudCount=Array.isArray(data?.collection)?data.collection.length:(data?0:null);
  }catch(error){
    cloudError=error?.message||"Cloud read failed";
  }

  const recovery=sources.find(item=>item.key==="dexGoCollection_recovery_"+userId);
  const account=sources.find(item=>item.key==="dexGoCollection_"+userId);
  

  const totalLocal=sources.reduce((sum,item)=>sum+item.count,0);
  const status=[
    "Recovery check for this account:",
    "• Cloud: "+(cloudCount===null?(cloudError?"unavailable":"no row"):cloudCount),
    "• Account device: "+(account?.count||0),
    "• Protected recovery snapshot: "+(recovery?.count||0),
    "• Local records across sources: "+totalLocal
  ].join("\n");

  const box=document.getElementById("accountRecoveryStatus");
  if(box){
    box.textContent=status;
    box.style.display="block";
  }

  const restoreButton=document.getElementById("accountRecoveryRestoreButton");
  if(restoreButton){
    restoreButton.disabled=!(recovery?.count||account?.count);
  }

  dexGoAccountMessage(
    recovery?.count
      ? "Found "+recovery.count+" protected recovery records for this account. You can restore them without re-adding Pokémon."
      : (cloudCount===0&&totalLocal===0
        ? "No local account recovery records were found. The account currently has no recoverable device copy."
        : "Recovery sources checked. Review the counts shown above before restoring."),
    !(recovery?.count||account?.count) && cloudCount===0
  );
}

async function dexGoRestoreRecovery(){
  if(!dexGoIsSignedIn()||!dexGoSupabase){
    dexGoAccountMessage("Sign in is required to restore recovery data.",true);
    return;
  }

  const userId=window.dexGoCurrentUserId;
  const sources=dexGoReadRecoverySources(userId);
  const recoverySources=sources.filter(item=>item.count>0);
  const merged=[];
  const seen=new Set();

  recoverySources.forEach(source=>{
    source.collection.forEach(item=>{
      if(!item||typeof item!=="object")return;
      const key=dexGoRecoveryRecordKey(item)||("raw:"+JSON.stringify(item));
      if(seen.has(key))return;
      seen.add(key);
      merged.push(item);
    });
  });

  // If the device snapshot is unavailable, try the account cloud row directly.
  // Recovery should not depend on the user pressing Check Missing Pokémon first.
  if(!merged.length){
    try{
      const {data,error}=await dexGoSupabase
        .from("user_collections")
        .select("collection")
        .eq("user_id",userId)
        .maybeSingle();
      if(!error&&Array.isArray(data?.collection)){
        data.collection.forEach(item=>{
          if(!item||typeof item!=="object")return;
          const key=dexGoRecoveryRecordKey(item)||("raw:"+JSON.stringify(item));
          if(seen.has(key))return;
          seen.add(key);
          merged.push(item);
        });
      }
    }catch(error){
      console.error("Dex Go cloud recovery read error:",error);
    }
  }

  if(!merged.length){
    dexGoAccountMessage("No recoverable Pokémon were found on this device or account. Nothing was changed.",true);
    return;
  }

  const accountStorageKey="dexGoCollection_"+userId;
  const normalized=dexGoEnsureCollectionRecordIds(merged);
  const saved=dexGoSafeSetStorage(accountStorageKey,JSON.stringify(normalized));
  if(!saved){
    dexGoAccountMessage("Recovery found "+normalized.length+" Pokémon, but the device could not save them. Your existing data was not overwritten.",true);
    return;
  }

  const writeResult=await dexGoWriteCloudCollection(normalized);

  dexGoLastLoadedUserId=userId;
  if(typeof renderCollection==="function")renderCollection();
  if(typeof updateStats==="function")updateStats();
  if(typeof updatePokedex==="function")updatePokedex();
  if(typeof populateComparisonSelectors==="function")populateComparisonSelectors();

  const box=document.getElementById("accountRecoveryStatus");
  if(box){
    box.textContent=writeResult.ok
      ? "Recovery restored "+normalized.length+" unique Pokémon records to this account and synced them to the cloud."
      : "Recovery restored "+normalized.length+" unique Pokémon records on this device, but cloud sync failed.";
    box.style.display="block";
  }
  dexGoAccountMessage(
    writeResult.ok
      ? "Recovered "+normalized.length+" Pokémon records. My Pokémon and Pokédex have been refreshed."
      : "Recovered "+normalized.length+" Pokémon records locally. Cloud sync failed, but your device collection is safe.",
    !writeResult.ok
  );
}
