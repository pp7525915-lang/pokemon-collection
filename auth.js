/* Dex Go Account System — Part 30A
   Supabase browser configuration.
   The publishable key is safe for browser use; never put a secret/service-role key here.
*/
const DEX_GO_SUPABASE_URL = "https://iskjaqzegrzuqmckhutd.supabase.co";
const DEX_GO_SUPABASE_ANON_KEY = "sb_publishable_nteVgtGKXPPJhgsY65lR1Q__ys6ZGIr";

let dexGoSupabase = null;

function dexGoAccountMessage(message,isError=false){
  const box=document.getElementById("accountMessage");
  if(!box)return;
  box.textContent=message;
  box.style.display="block";
  box.style.background=isError?"#fef2f2":"#ecfdf5";
  box.style.color=isError?"#991b1b":"#065f46";
}

function dexGoSetAccountState(user){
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

async function dexGoInitAuth(){
  if(!DEX_GO_SUPABASE_URL||!DEX_GO_SUPABASE_ANON_KEY){
    dexGoSetAccountState(null);
    dexGoAccountMessage("Account backend is not connected yet. Add your Supabase project URL and publishable key to auth.js to enable login.",true);
    return;
  }
  if(!window.supabase||!window.supabase.createClient){
    dexGoAccountMessage("Account service could not load. Please refresh the page.",true);
    return;
  }
  dexGoSupabase=window.supabase.createClient(DEX_GO_SUPABASE_URL,DEX_GO_SUPABASE_ANON_KEY);
  const {data,error}=await dexGoSupabase.auth.getSession();
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoSetAccountState(data.session?.user||null);
  dexGoSupabase.auth.onAuthStateChange((_event,session)=>{
    dexGoSetAccountState(session?.user||null);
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
}

async function dexGoSignIn(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
  const credentials=dexGoCredentials(); if(!credentials)return;
  const {error}=await dexGoSupabase.auth.signInWithPassword(credentials);
  if(error){dexGoAccountMessage(error.message,true);return;}
  dexGoAccountMessage("Logged in successfully.");
}

async function dexGoSignOut(){
  if(!dexGoSupabase){dexGoAccountMessage("Account backend is not connected yet. Configure auth.js first.",true);return;}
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
