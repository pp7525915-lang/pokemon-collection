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
  if(!dexGoSupabase)return;
  const {data:{session}}=await dexGoSupabase.auth.getSession();
  const user=session?.user;
  if(!user)return;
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
    return;
  }
  dexGoCloudLastSyncedAt=payload.updated_at;
  dexGoRenderCloudSyncStatus("Cloud sync is up to date.");
}

function dexGoQueueCloudSync(collection){
  if(!dexGoIsSignedIn())return;
  dexGoCloudSyncQueued=Array.isArray(collection)?JSON.parse(JSON.stringify(collection)):[];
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

async function dexGoLoadCloudCollection(){
  if(!dexGoSupabase)return;
  const {data:{session}}=await dexGoSupabase.auth.getSession();
  const user=session?.user;
  if(!user)return;

  const {data,error}=await dexGoSupabase
    .from("user_collections")
    .select("collection,updated_at,visibility")
    .eq("user_id",user.id)
    .maybeSingle();

  if(error){
    console.error("Dex Go cloud load error:",error);
    dexGoAccountMessage("Cloud sync is not ready yet. Run the Part 31 Supabase SQL setup, then refresh.",true);
    return;
  }

  if(data){
    dexGoCollectionVisibility=data.visibility==="public"?"public":"private";
    const visibilitySelect=document.getElementById("collectionVisibility");
    if(visibilitySelect)visibilitySelect.value=dexGoCollectionVisibility;
    dexGoRenderVisibilityStatus();
    dexGoCloudLastSyncedAt=data.updated_at||null;
    dexGoRenderCloudSyncStatus("Cloud collection loaded.");

    const cloudCollection=Array.isArray(data.collection)?data.collection:[];
    const accountStorageKey="dexGoCollection_"+user.id;
    const guestRaw=localStorage.getItem("dexGoCollection_guest")||localStorage.getItem("dexGoCollection");
    const accountRaw=localStorage.getItem(accountStorageKey);
    let guestCollection=[];
    let accountLocalCollection=[];
    try{
      const parsedGuest=guestRaw?JSON.parse(guestRaw):[];
      guestCollection=Array.isArray(parsedGuest)?parsedGuest:[];
      const parsedAccount=accountRaw?JSON.parse(accountRaw):[];
      accountLocalCollection=Array.isArray(parsedAccount)?parsedAccount:[];
    }catch(error){
      console.error("Dex Go local collection migration parse error:",error);
    }

    // If the cloud snapshot is empty, do not replace a local account collection
    // or guest collection with an empty array. Recover both local sources and
    // sync the combined records to the signed-in account.
    if(cloudCollection.length===0&&(guestCollection.length>0||accountLocalCollection.length>0)){
      const merged=[];
      const seen=new Set();
      [...accountLocalCollection,...guestCollection].forEach(item=>{
        const key=JSON.stringify(item);
        if(seen.has(key))return;
        seen.add(key);
        merged.push(item);
      });
      localStorage.setItem(accountStorageKey,JSON.stringify(merged));
      await dexGoWriteCloudCollection(merged);
      if(typeof renderCollection==="function")renderCollection();
      if(typeof updateStats==="function")updateStats();
      if(typeof updatePokedex==="function")updatePokedex();
      dexGoAccountMessage("Recovered "+merged.length+" Pokémon from this device and synced them to your account.");
      return;
    }

    if(typeof saveCollection==="function"){
      saveCollection(cloudCollection,true);
      if(typeof renderCollection==="function")renderCollection();
      if(typeof updateStats==="function")updateStats();
      if(typeof updatePokedex==="function")updatePokedex();
    }else{
      const storageKey="dexGoCollection_"+user.id;
      localStorage.setItem(storageKey,JSON.stringify(cloudCollection));
    }
    return;
  }

  const localCollection=typeof getCollection==="function"?getCollection():JSON.parse(localStorage.getItem("dexGoCollection")||"[]");
  await dexGoWriteCloudCollection(localCollection);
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
    await dexGoWriteCloudCollection(typeof getCollection==="function"?getCollection():[]);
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
  if(initialUser)await dexGoLoadCloudCollection();
  await dexGoLoadPublicCollection();

  dexGoSupabase.auth.onAuthStateChange(async(_event,session)=>{
    const user=session?.user||null;
    dexGoSetAccountState(user);
    dexGoRenderCloudSyncStatus(user?"Cloud sync is ready.":"Sign in to enable cloud sync.");
    if(user){
      await dexGoLoadCloudCollection();
    }else{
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
