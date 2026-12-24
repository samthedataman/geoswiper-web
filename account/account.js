"use strict";
const $=id=>document.getElementById(id);
const form=$("entry");
// Capture once, in memory only. Do not pass a token in a request URL or on a redirect.
const fragment=location.hash;
if(fragment)history.replaceState(null,"",location.pathname);
let proof=/^#(verify-email|email-reset)=([0-9A-F]{32})$/.exec(fragment);
const linking=/^#connect=(google|apple)-([a-f0-9]{64})$/.exec(fragment);
let challenge, cooldown;
const onOpen=fragment==="#guest";
let mode=linking?"provider-finish":fragment==="#disconnect"?"provider-remove":proof ? (proof[1]==="verify-email"?"email-verify":"reset-password")
  : (fragment==="#phone"||onOpen)?"phone-request":fragment==="#setup"?"email-enroll":fragment==="#remove"?"email-remove":"email-request";
const screens={
  "provider-finish":["Connect "+(linking?.[1]==="apple"?"Apple":"Google")+"?","Confirm the login and password for your current player. Only continue if you picked this provider yourself.","Connect sign-in",["username","password"]],
  "provider-remove":["Disconnect a sign-in","Confirm your password to remove a provider from this player. Your GeoSwiper login, scores and friends will stay.","Disconnect",["provider","username","password"]],
  "phone-request":["Use your original phone","For older logins without a recovery email. Enter the login you saved. Keep your original iPhone or Android phone nearby and check that GeoSwiper notifications are on.","Send a code to my phone",["username"]],
  "phone-confirm":["Check your phone","Check your original phone for a GeoSwiper notification. Enter the eight digits on this page within 10 minutes. If you only see a guest in the app, use the guest option below. Never share your code.","Verify code",["digits"]],
  "email-request":["Forgot your password?","Played before email recovery was available? Try your original phone. Or enter your login below to get a link at your verified email.","Email me a reset link",["username"]],
  "email-enroll":["Set up recovery email","Confirm your current login and add an email you control. We’ll send a link to verify it. This address is private and only used for account recovery.","Send verification link",["username","password","email"]],
  "email-verify":["Verify your email","Enter the email address that received this link. Only continue if you requested this in GeoSwiper.","Verify recovery email",["email"]],
  "email-remove":["Remove recovery email","Confirm your login. You’ll need a saved recovery code if you forget your password.","Remove email",["username","password"]],
  "reset-password":["Choose a new password","Your player, scores and friends stay the same. You’ll need to sign in again on your devices.","Reset password",["username","newPassword","confirm"]]
};
if(onOpen){
  screens["phone-request"]=["Back on a guest profile?",
    "Use the phone you played on before. Enter your saved login first, then the guest name now showing on that phone. You won’t need to play a game.",
    "Get a code when I open the app",["username","guest"]];
  screens["phone-confirm"]=["Open GeoSwiper now",
    "Keep this tab open. On your original phone, switch back to GeoSwiper within 10 minutes. Stay on the guest screen. If the phone matches, look for a GeoSwiper notification, then enter its eight digits here. Never share them.",
    "Verify code",["digits"]];
}
function show(title,message){
  $("title").textContent=title;$("copy").textContent=message;$("error").textContent="";
  $("title").focus({preventScroll:true});
}
function finish(title,message,login=true){
  proof=challenge=null;clearInterval(cooldown);form.reset();form.hidden=true;
  for(const id of ["remove","saved","resend","other","phone","guestHelp"])$(id).hidden=true;
  $("continue").hidden=!login;$("back").hidden=login;
  show(title,message);
}
async function api(action,body) {
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),13000);
  try{
    const res=await fetch("/api/browser/"+action,{method:body?"POST":"GET",credentials:"same-origin",redirect:"error",cache:"no-store",
      headers:{"X-GeoSwipe-Client":"web","Content-Type":"application/json"},body:JSON.stringify(body),signal:ctrl.signal});
    const data=await res.json();
    if(!res.ok)throw new Error(data.error||"Please try again.",{cause:res.status});
    return data;
  }catch(e){
    if(Number.isInteger(e.cause))throw e;
    throw new Error("Couldn’t reach GeoSwiper. Check your connection and try again.");
  }finally{clearTimeout(timer);}
}
async function setup(){
  if(fragment&&!proof&&!linking&&!["#disconnect","#setup","#remove","#phone","#guest"].includes(fragment)){
    finish("Link not recognized","Open the complete link from your latest email.",false);
    $("retry").hidden=false;return;
  }
  $("phone").hidden=mode!=="email-request";
  $("other").hidden=!mode.startsWith("phone-");
  if(!proof&&!mode.startsWith("phone-")&&!mode.startsWith("provider-")){
    try{
      const status=await api("email-status");
      if(!status.enabled&&mode!=="email-remove"){
        show("Email is unavailable","You can still reset your password with a recovery code you saved earlier.");return;
      }
      if(mode==="email-remove"&&!status.verified){finish("Sign in first","Open your profile on the web to remove your recovery email.");return;}
      $("remove").hidden=!(mode==="email-enroll"&&status.verified);
    }catch(e){show("Couldn’t load recovery",e.message);return;}
  }
  render();
}
function render(){
  const [title,copy,label,visible]=screens[mode];
  show(title,copy);$("submit").textContent=label;
  $("saved").hidden=mode!=="email-request";
  $("guestHelp").hidden=onOpen||!["email-request","phone-request","phone-confirm"].includes(mode);
  for(const field of form.querySelectorAll("input,select"))field.closest("label").hidden=field.disabled=!visible.includes(field.name);
  form.hidden=false;
}
form.onsubmit=async event=>{
  event.preventDefault();
  if($("submit").disabled)return;
  const fields=Object.fromEntries(new FormData(form));
  if(onOpen&&mode==="phone-request"){
    if(!/^(?:guest ?)?[0-9a-z]{4}$/i.test(fields.guest.trim())){
      $("error").textContent="Use the four letters or numbers after Guest, for example ABCD.";
      form.elements.guest.focus();
      return;
    }
    if(fields.username.trim().toLowerCase()===fields.guest.trim().toLowerCase()&&fields.guest.trim().length>4){
      $("error").textContent="Enter your original saved login in the first field.";
      form.elements.username.focus();
      return;
    }
  }
  if(fields.confirm!==undefined&&fields.confirm!==fields.newPassword){
    $("error").textContent="The passwords don’t match.";form.elements.confirm.focus();return;
  }
  delete fields.confirm;
  if(mode==="phone-confirm")Object.assign(fields,{challenge,username:form.elements.username.value});
  if(linking)fields.grant=linking[2];
  if(proof)fields[mode==="reset-password"?"code":"token"]=proof[2];
  $("submit").disabled=true;$("error").textContent="";
  try{
    const result=await api(mode,fields);
    if(mode==="provider-finish")finish("Sign-in connected","Use this provider next time to sign in to your existing player.",false);
    if(mode==="provider-remove")finish(result.removed?"Sign-in disconnected":"No connection found","Your password still works. Your scores are unchanged.",false);
    if(mode==="phone-request"){
      challenge=result.challenge;
      mode="phone-confirm";render();
      form.elements.digits.value="";
      if(!onOpen)form.elements.digits.focus();
      const start=Date.now();
      const tick=()=>{
        const seconds=Math.ceil(65-(Date.now()-start)/1000);
        $("resend").disabled=seconds>0;
        if(!onOpen)$("guestHelp").hidden=seconds>0;
        $("resend").textContent=seconds>0?"Resend in "+seconds+"s":"Send a new code";
        if(seconds<=0)clearInterval(cooldown);
      };
      clearInterval(cooldown);tick();cooldown=setInterval(tick,1000);
      $("resend").hidden=false;return;
    }
    if(mode==="phone-confirm"){
      challenge=null;clearInterval(cooldown);$("resend").hidden=true;
      form.elements.digits.value="";proof=["","email-reset",result.code];mode="reset-password";render();
      $("copy").textContent="Your phone is verified. Choose a new password in the next five minutes. Your scores and friends stay with your player.";
      form.elements.newPassword.focus();return;
    }
    if(mode==="email-request")finish("Check your inbox","If this login has a verified recovery email, a reset link is on its way. Check spam, too. The link expires in 15 minutes.",false);
    if(mode==="email-enroll")finish("Check your inbox","Open the verification link within 15 minutes. Your recovery email won’t change until you confirm it.",false);
    if(mode==="email-verify")finish("Email verified","Your recovery email is ready for iPhone, Android and web.");
    if(mode==="email-remove")finish("Email removed","You can still use your saved recovery code.");
    if(mode==="reset-password"){
      finish("Password updated","Save this replacement recovery code in your password manager. Your previous code has expired. Sign back in with your new password.");
      $("secure").hidden=false;
      $("code").textContent=result.recoveryCode;$("backup").hidden=false;
    }
  }catch(e){
    if(mode==="phone-request")render();
    $("error").textContent=e.message;
    if(proof&&[400,401].includes(e.cause)){
      $("retry").href=mode==="email-verify"?"/account/#setup":"/account/";
      $("retry").hidden=false;
    }
  }finally{$("submit").disabled=false;}
};
$("resend").onclick=()=>{
  if($("submit").disabled||$("resend").disabled||mode!=="phone-confirm")return;
  $("resend").hidden=true;mode="phone-request";render();form.requestSubmit();
};
$("copyCode").onclick=async()=>{
  try{await navigator.clipboard.writeText($("code").textContent);$("copied").textContent="Copied. Save it somewhere private.";}
  catch{$("copied").textContent="Select the code to copy it.";}
};
window.addEventListener("pagehide",()=>{proof=challenge=null;clearInterval(cooldown);form.reset();$("code").textContent="";});
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
window.addEventListener("hashchange",()=>location.reload());
setup();
