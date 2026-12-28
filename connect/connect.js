"use strict";
const el=id=>document.getElementById(id);
const fragment=location.hash;
if(fragment)history.replaceState(null,"",location.pathname);
const fromApp=/^#mobile=([a-f0-9]{64})(?:&provider=(apple|google|any))?$/.exec(fragment);
const guest=/^#(save|continue|delete)=([a-f0-9-]{36})(?:&provider=(apple|google))?$/.exec(fragment);
const choice=fromApp?.[2]||guest?.[3]||"any";
const link=fragment==="#link";
let nonce,working=false;
async function api(action,data){
  const res=await fetch("/api/browser/"+action,{
    method:data?"POST":"GET",body:data?JSON.stringify(data):undefined,credentials:"same-origin",
    headers:{"X-GeoSwipe-Client":"web","Content-Type":"application/json"},
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)
  });
  const body=await res.json();
  if(!res.ok)throw new Error(body.error||"Please sign in again.");
  return body;
}
function load(url){
  return new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src=url;script.async=true;script.onload=resolve;script.onerror=reject;
    document.head.append(script);
  });
}
function failed(e){
  el("progress").textContent="";
  el("error").textContent=e?.message||"Sign-in is unavailable. Try your GeoSwiper login.";
  el("choices").hidden=true;
}
async function prove(provider,credential){
  if(working)return;
  working=true;el("progress").textContent="Confirming your sign-in…";
  try{
    const {grant,mobile,action}=await api("provider-verify",{provider,credential,nonce});
    if(Boolean(fromApp)!==mobile||!/^[a-f0-9]{64}$/.test(grant))throw new Error("Please start again.");
    el("choices").hidden=true;
    if(mobile){
      el("title").textContent="Finish in the app";
      el("description").textContent="Go back to the phone that started this sign-in. Your confirmation expires in three minutes.";
      el("progress").textContent="";
      el("return").href="geoswipe://signin/"+grant;
      el("return").hidden=false;
      return;
    }
    if(action==="link"){
      location.replace("/account/#connect="+provider+"-"+grant);
      return;
    }
    if(action==="delete" && (guest?.[1]!=="delete" || !confirm("Permanently erase this player, all scores, friends and messages? This cannot be undone."))){
      location.replace("/play/#login");
      return;
    }
    await api("provider-finish",{grant,confirmDelete:action==="delete"});
    location.replace(action==="delete"?"/play/":"/play/#player-name");
  }catch(e){failed(e);}
}

async function setup(){
  if(fragment&&!link&&!fromApp&&!guest)throw new Error("Start sign-in from your profile again.");
  if(guest||fromApp){
    const deleting=guest?.[1]==="delete";
    el("title").textContent=deleting?"Delete your player":"Continue to GeoSwiper";
    el("description").textContent=deleting?"Confirm your original sign-in. You’ll be asked before your scores are erased.":guest?.[1]==="save"?
      "Save this guest and keep your scores and friends.":"Choose your sign-in. If you’ve used it before, use the same account.";
  }
  if(link){
    el("title").textContent="Connect a sign-in";
    el("description").textContent="Choose your provider, then confirm your GeoSwiper password. Your current player and progress stay together.";
    el("password").textContent="Back to Profile";
  }
  const options=await api("providers");
  nonce=fromApp?.[1]??(await api("provider-begin",{action:link?"link":guest?.[1]||"sign-in",playerId:guest?.[2]})).nonce;
  const providers=[];
  if(options.google&&choice!=="apple")providers.push(load("https://accounts.google.com/gsi/client?hl=en").then(()=>{
    google.accounts.id.initialize({client_id:options.google,nonce,auto_select:false,
      callback:result=>prove("google",result.credential)});
    google.accounts.id.renderButton(el("google"),{type:"standard",theme:"outline",size:"large",width:248,text:"continue_with",locale:document.documentElement.lang});
  }));
  if(options.apple&&choice!=="google")providers.push(load("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js").then(()=>{
    el("appleid-signin").hidden=false;
    AppleID.auth.init({clientId:options.apple,redirectURI:"https://geoswiper.com/connect/",state:nonce,nonce,usePopup:true});
    document.addEventListener("AppleIDSignInOnSuccess",e=>{
      if(e.detail.authorization.state===nonce)prove("apple",e.detail.authorization.id_token);
    });
    document.addEventListener("AppleIDSignInOnFailure",()=>{el("progress").textContent="Apple sign-in cancelled. You can try again.";});
  }));
  await Promise.any(providers).catch(()=>{throw new Error("Couldn’t load a sign-in provider. Use your GeoSwiper login.");});
  el("progress").textContent="";
}
window.addEventListener("pagehide",()=>{el("return").removeAttribute("href");nonce=null;});
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
setup().catch(failed);
