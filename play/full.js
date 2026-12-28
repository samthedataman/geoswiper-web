import {music,effect} from "./audio.js";
import * as E from "./engine.mjs";
import { raceLink, setupVersus } from "./multiplayer.js";
const $ = id => document.getElementById(id);
let savingGuest=null;
let player=null,installEvent,accountMode="sign-in",requestId=0,accountReady,profile;
async function api(path,body) {
  const controller=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetch("/api/browser/"+path,{
      method:body ? "POST":"GET", credentials:"same-origin",cache:"no-store",redirect:"error",
      headers:{"X-GeoSwipe-Client":"web","Content-Type":"application/json"},
      body:JSON.stringify(body), signal:controller.signal
    });
    const data=response.status===204?{}:await response.json();
    if (!response.ok) throw new Error(data.error || "Please try again.", {cause:response.status});
    return data;
  } catch (err) {
    if (Number.isInteger(err.cause)) throw err;
    throw new Error("Can’t connect right now. Check your connection and try again.");
  } finally { clearTimeout(deadline); }
}
function identity(next) {
  player=next;
  $("who").textContent=player ? player.name : "Log in";
}
async function refresh() {
  const id=++requestId;
  try {
    const data=await api("me");
    if (id===requestId) identity(data.player);
  } catch { /* All five streets remain playable as a guest. */ }
}
const panel=$("panel");
let nameOwner=null;
function editPublicName(){
  if(!player||game)return;
  nameOwner=player.id;
  $("publicName").value=/^Guest /i.test(player.name)?"":player.name;
  $("keepPublicName").textContent="Keep "+player.name;
  $("nameConsent").checked=false;
  $("nameWarning").textContent="";
  open("playerName","Pick your player name");
}
$("editPublicName").onclick=editPublicName;
$("keepPublicName").onclick=()=>panel.close();
$("nameForm").onsubmit=async e=>{
  e.preventDefault();
  const owner=nameOwner,save=$("savePublicName");
  if(save.disabled||!owner||owner!==player?.id)return;
  save.disabled=true;
  try{
    const {player:updated}=await api("display-name",{playerId:owner,name:$("publicName").value.trim(),agreed:$("nameConsent").checked});
    if(updated?.id!==owner||player?.id!==owner)return;
    identity(updated);
    $("saved").textContent="Signed in · "+updated.name;
    if(panel.open&&!$("playerName").hidden&&nameOwner===owner)panel.close();
  }catch(err){
    if(owner===nameOwner)$("nameWarning").textContent=err.message;
  }finally{save.disabled=false;}
};
function open(section,title) {
  for (const s of panel.querySelectorAll("section")) s.hidden=s.id!==section;
  $("heading").textContent=title;
  if (!panel.open) panel.showModal();
  panel.scrollTop=0;
}
panel.addEventListener("close",()=>{
  nameOwner=null;
  signupChallenge=null;
  $("credentials").reset();
  $("backupCode").textContent="";
  $("copyStatus").textContent="";
  $("rows").replaceChildren();
  $("record").textContent="";
  $("error").textContent="";
  if (location.hash) history.replaceState(null,"",location.pathname);
});
$("dismiss").onclick=()=>panel.close();
const modes={
  "sign-in":["Log in","Already have a GeoSwiper login? Use it below. You can connect Google or Apple in Profile when available.","Log in"],
  "create":["Save your player","Keep this guest’s scores and friends. If your scores are on a phone, save that guest in Profile on the phone first.","Email me a code"],
  "change-password":["Change password","Enter your private login and current password. You’ll sign in again on all devices.","Change password"],
  "reset-password":["Reset password","Enter your private login and the recovery code you saved. This signs you out on all devices.","Reset password"],
  "recovery-code":["Get a recovery code","Confirm your password. A new code replaces any earlier one.","Generate code"]
};
const form=$("credentials");
let providerLoaded=false,appleReady=false;
function providerOptions(){
  if(providerLoaded)return;
  providerLoaded=true;
  api("providers").then(({apple})=>{
    if(apple){
      appleReady=true;
      $("providerApple").hidden=$("providerLogin").hidden;
      $("connectLogin").textContent="Connect Apple or Google";
    }
  }).catch(()=>{providerLoaded=false;});
}
let signupChallenge=null;
function signupStep(challenge) {
  signupChallenge=challenge;
  const sent=Boolean(challenge);
  const input=form.elements.digits;
  input.disabled=input.closest("label").hidden=$("resendSignup").hidden=!sent;
  input.value="";
  $("submit").textContent=sent?"Verify and save":"Email me a code";
  $("explain").textContent=sent?"Check your inbox. Enter the eight digits within 10 minutes to save this guest.":modes.create[1];
  if(sent)input.focus();
}
for(const input of [form.elements.username,form.elements.email]){
  input.oninput=()=>{if(signupChallenge)signupStep(null);};
}
$("resendSignup").onclick=()=>{signupStep(null); form.requestSubmit();};
async function emailOption(control) {
  const button=$(control);
  button.hidden=true;
  try {
    const {enabled,verified}=await api("email-status");
    if(control==="emailReset"&&accountMode!=="reset-password")return;
    if(control==="emailSetup"){
      $("protect").hidden=verified||!enabled;
      button.textContent="Manage recovery email";
      button.hidden=!verified;
      return;
    }
    if(control==="backupEmail"&&verified)return;
    button.hidden=!(enabled||(control==="emailSetup"&&verified));
  } catch { /* Code recovery stays available offline or during a rollout. */ }
}
function account(mode="sign-in") {
  providerOptions();
  const showProvider=!player && !!profile?.id && (mode==="sign-in"||mode==="create");
  const intent=mode==="create"||read(dailyKey(profile?.id,today()))?.answers?.length?"save":"continue";
  $("providerLogin").hidden=!showProvider;
  $("providerApple").hidden=!showProvider||!appleReady;
  for(const [button,service] of [["providerLogin","google"],["providerApple","apple"]]){
    $(button).href=showProvider?"/connect/#"+intent+"="+profile.id+"&provider="+service:"/connect/";
  }
  if (player && mode==="sign-in") {
    $("record").textContent="Logged in · Five Streets best "+(player.best==null?"–":player.best+"/5")+"  ·  Solo rating "+player.rating;
    if(player.connectedProviders?.length){
      $("record").textContent+=" · Connected to "+player.connectedProviders.map(p=>p==="apple"?"Apple":"Google").join(" + ");
    }
    $("logout-error").textContent="";
    $("passwordOptions").hidden=!!player.providerOnly;
    $("protect").hidden=true;
    $("deleteProvider").hidden=!player.providerOnly;
    $("deleteProvider").href="/connect/#delete="+player.id;
    if(!player.providerOnly)emailOption("emailSetup");
    open("user",player.name);
    return;
  }
  signupChallenge=null;
  $("resendSignup").hidden=true;
  accountMode=mode;
  savingGuest=mode==="create"?profile?.id:null;
  const signup=mode==="create",reset=mode==="reset-password",password=mode==="change-password",login=mode==="sign-in";
  const [title,copy,submit]=modes[mode];
  $("explain").textContent=copy;
  $("requirements").hidden=!(signup||password||reset);
  $("requirements").textContent=signup
    ?"Use 3–32 letters, numbers or underscores for your username and at least 15 characters for your password."
    :"Use at least 15 characters for your new password.";
  $("lostCode").hidden=!reset;
  $("phoneReset").hidden=!reset;
  $("emailReset").hidden=true;
  if(reset)emailOption("emailReset");
  for(const [name,visible] of Object.entries({email:signup,digits:false,password:!reset,code:reset,newPassword:password||reset,confirm:signup||password||reset})) {
    const field=form.elements[name];
    field.closest("label").hidden=field.disabled=!visible;
    field.value="";
  }
  $("passwordLabel").textContent=signup?"Choose a password":login?"Password":"Current password";
  form.elements.password.autocomplete=signup?"new-password":"current-password";
  $("submit").textContent=submit;
  $("forgot").hidden=!(login||password);
  $("change").textContent=login?"Save your player":player?"Back to profile":"Back to log in";
  $("error").textContent="";
  open("auth",title);
  if(!showProvider)form.elements.username.focus({preventScroll:true});
}
$("account").onclick=async()=>{await accountReady;account();};
$("change").onclick=()=>account(accountMode==="sign-in"?"create":"sign-in");
$("forgot").onclick=()=>account("reset-password");
$("managePassword").onclick=()=>account("change-password");
$("getCode").onclick=()=>account("recovery-code");
function showBackup(code,updated) {
  form.reset();
  $("backupCode").textContent=code;
  $("backupStatus").textContent=updated?"Password updated. Sign in again with your new password.":"Your recovery code is ready.";
  $("copyStatus").textContent="";
  $("finishCode").textContent=updated?"Back to log in":"Done";
  $("finishCode").onclick=()=>{
    $("backupCode").textContent="";
    if(updated)account();else panel.close();
  };
  emailOption("backupEmail");
  open("backup","Save your code");
}
$("copyCode").onclick=async()=>{
  try {
    await navigator.clipboard.writeText($("backupCode").textContent);
    $("copyStatus").textContent="Copied. Save it somewhere private.";
  } catch { $("copyStatus").textContent="Select the code to copy it manually."; }
};
panel.addEventListener("cancel",e=>{if($("submit").disabled)e.preventDefault();});
form.onsubmit=async event=>{
  event.preventDefault();
  if ($("submit").disabled) return;
  const mode=accountMode,fields=Object.fromEntries(new FormData(form));
  if (fields.confirm!==undefined && fields.confirm!==(fields.newPassword??fields.password)) {
    $("error").textContent="The passwords don’t match.";
    form.elements.confirm.focus();
    return;
  }
  delete fields.confirm;
  const busy=value=>{for(const id of ["submit","change","forgot","dismiss","resendSignup"])$(id).disabled=value;};
  busy(true);
  $("error").textContent="";
  ++requestId;
  try {
    await accountReady;
    if(mode==="create"){
      if(!savingGuest || savingGuest!==profile?.id || player){
        throw new Error("Reconnect to your original guest, then open Save your player again.");
      }
      fields.expectedGuest=savingGuest;
      if(!signupChallenge){
        const original=fields.email;
        const sent=await api("signup-code",{username:fields.username,email:original,expectedGuest:savingGuest});
        if(panel.open&&form.elements.email.value===original&&form.elements.username.value===fields.username)signupStep(sent.challenge);
        return;
      }
      fields.challenge=signupChallenge;
    }
    const result=await api(mode,fields);
    if(result.player)identity(result.player);
    if(result.signedOut)identity(null);
    const updated=mode==="change-password"||mode==="reset-password";
    if(result.recoveryCode)showBackup(result.recoveryCode,updated);
    else panel.close();
    if(result.player||result.signedOut)await reload();
  } catch(err) {
    if(mode==="create"&&err.cause===409)signupStep(null);
    $("error").textContent=err.message;
    if(err.cause===409)await refresh();
  } finally { busy(false); }
};
$("logout").onclick=async()=>{
  $("logout").disabled=true;
  ++requestId;
  try {
    await api("logout",{});
    identity(null);
    $("saved").textContent="Signed out · Guest play";
    panel.close();
    await reload();
  } catch(err) { $("logout-error").textContent=err.message; }
  finally { $("logout").disabled=false; }
};
function badge(platform) {
  if (platform==="android") {
    const img=new Image();img.src="/play/android-head.png";img.alt="Android";return img;
  }
  const icon=document.querySelector("#account svg").cloneNode(true);
  icon.setAttribute("aria-label",platform==="web"?"Computer":"iPhone");
  icon.querySelector("use").setAttribute("href",platform==="web"?"#screen":"#mobile");
  return icon;
}
function rankRow(entry) {
  const row=document.createElement("div");
  row.className="row"+(entry.isYou?" you":"");
  const name=document.createElement("span");
  name.className="person";
  name.textContent=entry.name+(entry.isYou?" (you)":"");
  if (entry.platform) name.append(badge(entry.platform));
  const percent=document.createElement("small");
  if (entry.percentRight!=null) percent.textContent=entry.percentRight+"%";
  const score=document.createElement("b");
  score.textContent=entry.elo;
  row.append("#"+entry.rank,name,percent,score);
  if(!entry.isYou && entry.playerId){
    const raceButton=document.createElement("button");
    raceButton.textContent="View";raceButton.className="rankRace";
    raceButton.setAttribute("aria-label","Add, chat or challenge "+entry.name);
    raceButton.onclick=()=>people.profile(entry);
    row.append(raceButton);
  }
  return row;
}
$("board").onclick=async()=>{
  open("ranking","World ranks");
  const rows=$("rows");
  rows.textContent="Loading ranks…";
  try {
    const {entries,you}=await api("ranks?social=1");
    if (!panel.open || $("ranking").hidden) return;
    if (you && !entries.some(e=>e.isYou)) entries.unshift(you);
    rows.replaceChildren(...entries.map(rankRow));
    if (!entries.length) rows.textContent="No scores yet.";
  } catch(err) { rows.textContent=err.message; }
};

window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installEvent=e;});
window.addEventListener("appinstalled",()=>{$("install").hidden=true;installEvent=null;});
$("install").hidden=matchMedia("(display-mode: standalone)").matches || !!navigator.standalone;
$("install").onclick=async()=>{
  if (installEvent) {
    const event=installEvent;installEvent=null;
    await event.prompt();return;
  }
  open("instructions","Install GeoSwiper");
  $("how").textContent=/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1)
    ?"Open in Safari, tap Share, then choose Add to Home Screen."
    :/Android/.test(navigator.userAgent)?"From Chrome’s menu, choose Add to Home screen or Install app."
    :"Choose Install GeoSwiper in your browser’s address bar or menu. In Safari on Mac, choose File → Add to Dock.";
};
if ("serviceWorker" in navigator) {
  const sw=navigator.serviceWorker;
  const ready=()=>{ $("available").hidden=!sw.controller; };
  sw.addEventListener("controllerchange",ready);
  sw.register("/play/sw.js").then(ready).catch(()=>{});
  ready();
}

const render=["127.0.0.1","localhost"].includes(location.hostname)?location.origin:"https://geoswipe-app.onrender.com";
const picks=[...document.querySelectorAll("[data-choice]")];
const today=()=>E.dailyKey(new Date());
const challenges=new URLSearchParams(location.hash.slice(1));
const target=challenges.get("beat");
const targetDay=challenges.get("day");
const targetValid=()=>targetDay===today() && /^(10|[0-9])$/.test(target??"");
const dailyKey=(id,day)=>"gs10:"+id+":"+day;
function read(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
try{E.loadSceneMemory(read("gs-scenes"));}catch{}
E.onSceneMemoryChange(()=>store("gs-scenes",E.snapshotSceneMemory()));
let game=null,frame,sdk=false,serial=0,loading,tick,next,sampler,round,visible=false,accept=false,deadline,scene;
const text=(id,value)=>{$(id).textContent=value;};
function show(page){
  for(const id of ["arena","lobby","outro"]) $(id).hidden=id!==page;
  document.querySelector(".top").hidden=page!=="lobby";
  document.documentElement.scrollTop=0;
}
function dayCard(){
  const score=profile?.daily?.score;
  const draft=read(dailyKey(profile?.id,today()));
  text("date",new Date().toLocaleDateString("en",{weekday:"long",month:"long",day:"numeric"}));
  $("streak").hidden=!profile?.streak;
  text("streak",profile?.streak+" day streak");
  text("daily",score!=null?"See result · "+score+"/10":draft?.answers?.length?"Resume Daily 10":"Play Daily 10");
  text("teaser",score!=null?"You scored "+score+"/10. Can your friends beat it?":targetValid()?
    "Your friend scored "+target+"/10. Can you beat it?":targetDay && targetDay!==today()?
    "That day has ended. Try today’s ten streets.":"Ten streets. The same challenge for everyone.");
}
async function reload(){
  const day=today();
  profile=null;
  try {
    const expectedGuest=player?null:read("geoswiper-guest");
    const next=await api("start",{day,expectedGuest});
    if(expectedGuest&&next.id!==expectedGuest)throw new Error("Reconnect your original guest to keep playing.");
    profile={...next,day};
    store("geoswiper-guest",player?null:profile.id);
    text("saved",player?"Signed in · "+player.name:"");
  }
  catch(err){text("saved",navigator.onLine?err.message:"Offline · Try Five Streets");}
  dayCard();
}
async function online(){
  await accountReady;
  if(!profile||profile.day!==today()) await reload();
  if(!profile||!navigator.onLine){text("saved","Reconnect or play Five Streets offline.");return false;}
  return true;
}
function action(label,fn,main=false){
  const b=document.createElement("button");
  b.textContent=label;b.className=main?"primary":"ghost";b.onclick=fn;
  $("actions").append(b);
  return b;
}
function card(tag,title,note){
  clearScene();show("outro");
  $("actions").replaceChildren();
  text("grid","");text("tag",tag);text("title",title);text("note",note);text("status","");
}
async function share(message,hash){
  const url=location.origin+"/play/"+hash;
  const where=$("outro").hidden?"saved":"status";
  try{
    if(navigator.share) await navigator.share({text:message,url});
    else {await navigator.clipboard.writeText(message+"\n"+url);text(where,"Copied · Paste it into your group chat");}
  }catch(e){if(e.name!=="AbortError") text(where,url);}
}
function shareDay(){
  const day=game?.plan?.dailyDay||profile?.day||today();
  const score=game?.final??profile?.daily?.score;
  const record=read(dailyKey(profile?.id,day));
  const grid=score!=null&&record?.score===score?record.grid:"";
  const streak=profile?.streak>1?" · "+profile.streak+" day streak":"";
  const copy=score==null?"Play today’s GeoSwiper Daily 10 with me!":
    "GeoSwiper Daily 10 · "+day+" · "+score+"/10"+streak+"\n"+(grid?grid+"\n":"")+(score===10?"Can you match my perfect run?":"Can you beat me?");
  return share(copy,"#daily&day="+day+(score!=null?"&beat="+score:""));
}
function goHome(){
  if(game?.racing && !confirm("Forfeit this race and return to the lobby?")) return;
  game?.co?.stop(true);
  game=null;clearScene();show("lobby");dayCard();
  if(location.hash)history.replaceState(null,"",location.pathname);
  accountReady=refresh().then(reload);
}
$("exit").onclick=$("back").onclick=goHome;
$("sendDay").onclick=shareDay;
$("daily").onclick=()=>solo("daily");
$("solo").onclick=()=>solo("solo");
$("casual").onclick=()=>solo("casual");
text("catalog","Solo · "+E.catalog.countries+" countries + US states");
function clearScene(){
  music(null);clearTimeout(next);clearInterval(tick);clearTimeout(loading);clearInterval(sampler);
  serial++;scene=null;visible=accept=sdk=false;frame?.remove();frame=null;
}
function post(cmd,extra={}){
  frame?.contentWindow?.postMessage({cmd,token:serial,...extra},render);
}
function controls(enabled){
  music(enabled?"explore":null);accept=enabled;picks.forEach(b=>b.disabled=!enabled);
}
function draw(r,watch=false){
  round=r;clearTimeout(next);clearInterval(tick);clearInterval(sampler);
  controls(false);show("arena");text("clock","");$("clock").className="";
  const g=game, race=!!g.co;
  const step=r.n??r.roundNumber;
  text("step",(watch?"Watching · ":"")+step+"/"+(race?g.match.clocks.length:g.daily?10:25));
  text("mode",watch?"Spectating":race?g.match.series?"Best of 5 · Game "+g.match.series.game:"Versus":g.daily?"Daily 10":g.casual?"Casual":"Solo");
  text("score",race?"You "+g.points:"Score "+g.state.score);
  text("opponent",race?g.match.opponent.name+" · "+g.rival:g.daily?"":"♥ "+g.state.lives);
  if(race && g.match.opponent.platform) $("opponent").append(badge(g.match.opponent.platform));
  text("question","Which "+({country:"country",city:"city",continent:"continent",usState:"state"}[r.mode]||"place")+"?");
  text("detail",watch?"Following your rival’s view":"Drag to look around · Tap a street arrow to move");
  for(const b of picks){
    const side=b.dataset.choice, name=r[side+"Option"]??r[side];
    b.className="";
    b.querySelector(".country").textContent=name;
    const iso=E.flags[r.mode==="city"?r[side+"Country"]:name];
    b.querySelector(".flag").textContent=r.mode==="usState"?E.states[name]||"":iso?.length===2?
      String.fromCodePoint(...[...iso].map(x=>x.charCodeAt(0)+127397)):"";
  }
  // A bundled street known to be gone is shown as another of the same city.
  scene={id:race?r.panoId:E.shownPanoId(r.sceneCityKey,r.sceneVariant??0)||"",pin:r.cityCoordinates,watch};
  load();
}
// A street gets 12 s on a race card (the server waits 16 s from its latest
// deal) and 15 s in Solo, Casual and the Daily. No clock runs before it shows,
// and one that shows late is still played.
const firstTry=6000,raceCap=12000,soloCap=15000;
const capLeft=()=>(game.co?raceCap:soloCap)-(performance.now()-scene.began);
function warm(){
  if(frame)return;
  frame=document.createElement("iframe");
  frame.referrerPolicy="strict-origin";frame.title="Street View · Drag to explore";
  frame.src=render+"/play-street";$("scene").prepend(frame);
}
function ask(reopen=false){
  if(reopen){frame?.remove();frame=null;sdk=false;}
  serial++;warm();
  if(sdk)post("load",scene);
}
function load(){
  music(null);visible=false;controls(false);
  $("shade").hidden=false;$("retry").hidden=true;
  text("message","Finding your street…");
  Object.assign(scene,{began:performance.now(),first:scene.id,again:false,reopened:false});
  ask();
  clearTimeout(loading);loading=setTimeout(failure,firstTry);
}
// `reported`: the viewer said this street failed. Otherwise time has passed.
function failure(reported=false){
  if(!scene||visible)return;
  clearTimeout(loading);
  const race=!!game.co,left=capLeft();
  const over=left<=0||reported&&(!sdk?scene.reopened:race?scene.again:!(scene.id&&scene.pin));
  if(!sdk){
    // The viewer itself never started, or its key was refused: that is no
    // street's fault. Open it once more for this card.
    if(!scene.reopened){scene.reopened=true;ask(true);}
  }else if(race){
    // Only the server calls a race off, and then nobody loses it. Told that
    // this street failed, it can deal the card again on another one.
    if(reported||over){
      game.co.stuck?.(round.n);
      if(!scene.again){scene.again=true;ask();}
    }
  }else if(!over&&scene.id&&scene.pin){scene.id="";ask();}
  if(!over){loading=setTimeout(failure,left);return;}
  text("message",race?"Street unavailable. Waiting for the server…":"Street unavailable. The clock is paused.");
  $("retry").hidden=race;
}
$("retry").onclick=()=>{scene.id=scene.first;frame?.remove();frame=null;sdk=false;load();};
window.addEventListener("message",event=>{
  if(!frame||event.source!==frame.contentWindow||event.origin!==render)return;
  const m=event.data;
  if(m?.type==="sdkready"){
    sdk=true;
    if(!scene)return;
    post("load",scene);
    // The street is only now asked for: its first try starts here, inside the same cap.
    if(!visible&&capLeft()>0){clearTimeout(loading);loading=setTimeout(failure,Math.min(firstTry,capLeft()));}
    return;
  }
  if(!scene)return;
  if(m?.type==="authfail"){sdk=false;failure(true);return;}
  if(m?.type==="key"){key(m.key);return;}
  if(m?.token!==serial)return;
  if(m.type==="failed"){failure(true);return;}
  if(m.type==="camera"&&game.rivalOut&&visible&&!scene.watch)game.co.camera(round.n,m.camera);
  if(m.type!=="painted"||visible)return;
  clearTimeout(loading);visible=true;$("shade").hidden=true;
  if(scene.watch){if(game.camera)post("follow",{view:game.camera});return;}
  if(game.co){
    game.co.ready(round.n);
    if(game.clock?.n===round.n)raceClock();
    sampler=setInterval(()=>{if(game.rivalOut&&accept)post("sample");},450);
  }else{
    if(!game.daily) E.recordRoundShown(round);
    controls(true);
    if(!game.casual)startTimer(round.timerSeconds*1000);
  }
});
function startTimer(ms){
  clearInterval(tick);deadline=performance.now()+ms;
  const run=()=>{
    const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
    text("clock",left+"s");$("clock").classList.toggle("late",left<=5);
    if(left>0&&left<=5&&accept)music("sprint");
    if(!left){clearInterval(tick);answer(null);}
  };
  tick=setInterval(run,125);run();
}
function key(k){if(k==="1"||k==="2")answer(k==="1"?"left":"right");}
document.addEventListener("keydown",e=>{if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!panel.open)key(e.key);});
picks.forEach(b=>b.onclick=()=>answer(b.dataset.choice));
function reveal(side,result,location){
  effect(result);
  for(const b of picks) b.className=b.dataset.choice===side?"right":b.dataset.choice===game.choice?"wrong":"";
  text("question",result==="correct"?"Correct!":result==="timeout"?"Time’s up":"It was "+(round[side+"Option"]??round[side]));
  text("detail",location);
}
function record(g,r,side,left){
  const correct=side===r.correctDirection;
  const result=correct?"correct":!side?"timeout":"wrong";
  g.state=E.applyTryEvent(g.state,result);
  g.answers.push({roundNumber:r.roundNumber,choice:side||"timeout"});
  g.outcomes.push({roundId:r.id,roundNumber:r.roundNumber,selectedAnswer:side?r[side+"Option"]:null,
    correct,timedOut:!side,timeRemainingSec:left,eloDelta:0,eloAfter:1000,streakAfter:g.state.streak});
  return result;
}
function answer(side){
  const g=game;
  if(!g||!visible||!accept)return;
  controls(false);clearInterval(tick);
  const left=g.casual?0:Math.max(0,Math.ceil((deadline-performance.now())/1000));
  if(!left&&!g.casual)side=null;
  if(side&&!g.playSignal&&profile?.id){
    g.playSignal=true;
    api("here",{me:profile.id,playing:true}).catch(()=>{});
  }
  g.choice=side;
  if(g.co){g.answered=round.n;g.co.answer(round.n,side);return;}
  const result=record(g,round,side,left);
  if(g.daily)store(g.key,{attemptId:g.id,answers:g.answers});
  reveal(round.correctDirection,result,E.funFact(round)||round.location.label);
  text("score","Score "+g.state.score);
  if(!g.daily)text("opponent","♥ "+g.state.lives);
  next=setTimeout(()=>g.state.endReason?finish(g):draw(g.plan.rounds[g.state.current-1]),1250);
}
async function solo(kind){
  if(!(await online())||game)return;
  const daily=kind==="daily";
  const plan=daily?E.dailyPlan(new Date()):E.createGameSession(new Date(),$("deck").value,undefined,{level:$("level").value});
  const g=game={daily,kind,plan,casual:kind==="casual",owner:profile.id,id:crypto.randomUUID(),
    state:E.createTryState(0,daily?10:undefined),answers:[],outcomes:[]};
  if(daily){
    g.key=dailyKey(g.owner,plan.dailyDay);
    const draft=read(g.key);
    if(profile.daily){g.final=profile.daily.score;return dailyResult(g,profile.daily);}
    if(draft?.answers?.length && draft.answers.length<=10 && draft.answers.every(a=>["left","right","timeout"].includes(a.choice))){
      g.id=draft.attemptId;
      draft.answers.forEach((a,i)=>record(g,plan.rounds[i],a.choice==="timeout"?null:a.choice,0));
    }
  }
  if(g.state.endReason)return finish(g);
  draw(g.plan.rounds[g.state.current-1]);
}
function soloBody(g){
  const {format,deckVersion,category,startedAtIso,packId,seed,rounds}=g.plan;
  const {score,misses,timeouts,endReason}=g.state;
  return {playerId:g.owner,format,deckVersion,category,mode:"solo",startedAtIso,completedAtIso:new Date().toISOString(),
    endReason,bestBefore:null,panoObjects:1,sittingId:g.id,resumed:false,
    session:{packId,seed,rounds:rounds.slice(0,g.outcomes.length).map(
      ({id,roundNumber,mode,difficulty,modifier,leftOption,rightOption,correctAnswer,mediaCountry})=>
      ({id,roundNumber,mode,difficulty,modifier,leftOption,rightOption,correctAnswer,mediaCountry}))},
    warmup:[],outcomes:g.outcomes,summary:{score,misses,timeouts,playedRounds:g.outcomes.length}};
}
function dailyResult(g,data){
  const score=g.final=data.score;
  const comparison=targetValid()?(score>+target?"You beat your friend! ":score===+target?"It’s a tie! ":"Your friend won this one. "):"";
  const percentile=data.distribution?.percentile;
  const standing=percentile!=null?" · "+"Percentile "+percentile:"";
  const audience=data.players>1?"World average "+Number(data.average).toFixed(1)+" across "+data.players+" players"+standing+".":"Come back tomorrow for ten new streets.";
  card("Daily 10 · "+g.plan.dailyDay,score+" / 10",comparison+(profile.streak?profile.streak+" day streak. ":"")+audience);
  const saved=read(g.key);
  if(saved?.score===score) text("grid",saved.grid||"");
  action("Share my result",shareDay,true);
  action("Start a private race",()=>{game=null;race({invite:{host:true,code:newCode()}});});
  action("Back to play",goHome);
}
async function finish(g){
  const local=g.casual||g.plan.category==="usStates"&&!g.daily;
  card(g.daily?"Daily 10":g.casual?"Casual":"Solo",g.state.score+" / "+g.outcomes.length,local?"Practice complete · Unranked":"Saving your result…");
  if(!local){
    g.body??=g.daily?{playerId:g.owner,day:g.plan.dailyDay,attemptId:g.id,cards:10,answers:g.answers,endReason:"cap"}:soloBody(g);
    try{
      const data=await api(g.daily?"daily":"solo",g.body);
      if(g!==game)return;
      if(g.daily){
        const cells=g.outcomes.map(o=>o.correct?"🟩":"⬛");
        const grid=cells.slice(0,5).join("")+"\n"+cells.slice(5).join("");
        if(data.score===g.state.score)store(g.key,{score:data.score,grid});
        if(!profile.daily)profile.streak=(profile.streak??0)+1;
        profile.daily=data;
        if(data.score===10)effect("newbest");
        return dailyResult(g,data);
      }
      text("note",g.plan.deckVersion.endsWith("-easy")?"Easy · Unranked":"Solo rating "+data.rating+" · "+(data.delta>0?"+":"")+data.delta+" this game");
    }catch(e){
      if(g!==game)return;
      text("note",e.message);action("Retry save",()=>finish(g),true);action("Back to play",goHome);return;
    }
  }
  action("Play again",()=>{game=null;solo(g.kind);},true);
  action("Share score",()=>share("I got "+g.state.score+" of "+g.outcomes.length+" streets on GeoSwiper. Your turn!",""));
  action("Back to play",goHome);
}

const newCode=()=>crypto.randomUUID().slice(0,8).toUpperCase();
function raceClock(){
  if(!visible||scene.watch||game.answered===round.n)return;
  if(!accept)controls(true);
  startTimer(game.clock.end-performance.now());
}
// Local practice only. The coordinator stays connected and owns the handoff.
function queueWarmup(g){
  const streets=[["rouen","France"],["tokyo","Japan"],["gaithersburg","USA"],["carquin","Peru"],["quebec-city","Canada"],["simons-town","South Africa"]];
  const box=document.createElement("section");
  box.id="queueWarmup";
  const status=document.createElement("strong"),photo=new Image(),credits=document.createElement("a");
  status.setAttribute("aria-live","polite");
  credits.textContent="Photo credits";credits.href="/credits/";credits.target="_blank";credits.rel="noopener";
  photo.alt="Which country is this street in?";
  const buttons=[0,1].map(()=>document.createElement("button"));
  let index=Math.floor(Math.random()*streets.length),correct=0,total=0;
  const active=()=>g===game&&box.isConnected;
  function deal(){
    if(!active())return;
    const [key,answer]=streets[index];
    const other=streets[(index+1+Math.floor(Math.random()*(streets.length-1)))%streets.length][1];
    const options=Math.random()<.5?[answer,other]:[other,answer];
    status.textContent="Solo warm-up · "+correct+"/"+total+" · Still searching…";
    buttons.forEach((b,i)=>{
      b.disabled=true;b.className="primary";b.textContent=options[i];
      b.onclick=()=>{
        if(!active()||b.disabled)return;
        buttons.forEach(btn=>btn.disabled=true);
        const win=options[i]===answer;
        total++;if(win)correct++;
        status.textContent=(win?"Correct! ":"It’s "+answer+" · ")+correct+"/"+total;
        index=(index+1)%streets.length;
        setTimeout(deal,850);
      };
    });
    photo.onload=()=>{if(active())buttons.forEach(b=>b.disabled=false);};
    photo.onerror=()=>{
      if(!active())return;
      status.textContent="Photo unavailable · No score lost";
      buttons[0].textContent="Skip photo";buttons[0].disabled=false;
      buttons[0].onclick=()=>{index=(index+1)%streets.length;deal();};
    };
    photo.src="/assets/panos/"+key+"-wide.webp";
  }
  const start=action("Play solo while you wait",()=>{
    if(g!==game||!start.isConnected)return;
    start.replaceWith(box);
    box.append(status,photo,...buttons,credits);
    deal();
  },true);
  start.id="startWarmup";
  start.title="Unranked · Your race starts automatically";
}
async function race(options={},streetFailed=false){
  if(!await online()||game)return;
  panel.close();
  const {invite,series=false,category="worldwide",level="medium"}=options;
  const co=E.createRaceCoordinator(raceLink(api,render,profile.id));
  const g=game={co,options,points:0,rival:0,streetFailed};
  card(series?"Best of 5":"Versus",invite?invite.code:"Finding a player…",
    (streetFailed?"That street would not load. Finding a new race. ":"")+
    (invite?.host?"Waiting for a friend. Share this link or give them the code to enter in Versus.":
    invite?"Joining your friend…":category+" · "+level+" · Web, iPhone and Android"));
  if(invite?.host)action("Share room link",()=>share("Race me in GeoSwiper! Enter "+invite.code+" in Versus or join here.","#room="+invite.code+(series?"&series=5":"")),true);
  queueWarmup(g);
  action("Cancel",goHome);
  co.onUpdate=u=>{if(g===game)raceUpdate(g,u);};
  co.search(invite?"worldwide":category,invite?"easy":level,false,invite,{on:true,bestOf5:series});
}
// "about 3 h", "about 20 min": until the oldest race of the last 24 hours no longer counts.
function capWait(ms){
  const minutes=Math.max(1,Math.ceil(ms/60000));
  return "about "+(minutes>=90?Math.round(minutes/60)+" h":minutes+" min");
}
function raceUpdate(g,u){
  const co=g.co;
  switch(u.type){
    case "offer":
      card("Versus","Player found!","Connecting to your opponent…");
      // Ready is said only for a player who is looking: a hidden tab can show no
      // street, and the race would be called off for the other player. It is
      // said on the way back if the offer is still open (visibilitychange). A
      // private room is the exception: its host shares the link from another
      // tab, and both players asked for this race, so it is made at once.
      if(document.hidden&&!g.options.invite)g.offer=u.offer.offerId;else co.confirm(u.offer.offerId);
      break;
    case "offerClosed":case "rivalLeftBeforeStart":
      g.offer=null;g.racing=false;card("Versus","Finding a player…","Your opponent left. Looking again.");queueWarmup(g);action("Cancel",goHome);break;
    case "matched":
      Object.assign(g,{offer:null,match:u.match,racing:true,rivalOut:false,points:0,rival:0,clock:null,answered:null,out:false,playedAgain:false,seriesShown:null});
      card("Versus","You vs "+u.match.opponent.name,"Get ready · The race starts automatically.");
      // The viewer starts during the countdown, not on the first card's time.
      warm();break;
    case "card":
      if(u.card.redeal&&scene&&!scene.watch&&round?.n===u.card.n){
        // The card on screen, dealt again on another street: only the picture changes.
        if(!visible){round=u.card;scene.id=u.card.panoId;load();}
        break;
      }
      g.clock=null;g.choice=null;draw(u.card);break;
    case "clock":
      g.clock={n:u.n,end:performance.now()+u.leftMs};
      if(round?.n===u.n&&scene)raceClock();
      break;
    case "verdict":{
      const v=u.verdict;
      controls(false);clearInterval(tick);
      if(v.n!==round?.n)break;
      g.answered=v.n;
      g.points+=v.points??(v.result==="correct"?1:0);
      text("score","You "+g.points);reveal(v.answer,v.result,v.place.label);
      if(v.out){g.out=true;text("mode","Your run is over");}
      break;
    }
    case "rival":
      g.rivalOut=u.update.out;g.rival=u.update.score??g.rival;
      text("opponent",g.match.opponent.name+" · "+g.rival);
      if(g.match.opponent.platform)$("opponent").append(badge(g.match.opponent.platform));
      break;
    case "spectate":
      g.camera=u.camera;
      if(!scene?.watch||round?.n!==u.card.n)draw(u.card,true);
      else if(visible&&u.camera)post("follow",{view:u.camera});
      break;
    case "connection":case "rivalConnection":
      text($("arena").hidden?"status":"detail",u.connected?"Connected":u.type==="connection"?"Reconnecting…":"Opponent reconnecting…");break;
    case "noRace":case "seriesLost":case "ended":{
      g.offer=null;g.seriesShown=null;
      const imagery=u.ending?.kind==="cancelled"&&u.ending.reason==="imagery";
      if(imagery&&g.match.series){
        // The server says next whether this game is played again. Until then
        // nothing here leaves the series.
        g.playedAgain=true;
        card("Best of 5 · "+g.match.opponent.name,"That street would not load","This game doesn’t count. Waiting for the server…");
        action("Back to play",goHome);break;
      }
      g.racing=false;
      const result=u.ending?.result;
      if(result){
        const rating=result.rating;
        if(result.result==="won"&&!g.match.series)effect("newbest");
        card("Versus · "+g.match.opponent.name,({won:"You won!",lost:"Close one!",tie:"It’s a tie"})[result.result],
          result.you.score+" – "+result.rival.score+(rating?" · Rating "+rating.after+" ("+(rating.delta>=0?"+":"")+rating.delta+")":" · Unranked"));
        if(g.match.series)break;
        if(g.match.opponent.id)action("Player options",()=>opponentActions(g));
        action("Share result",()=>share("GeoSwiper Versus · "+result.you.score+" – "+result.rival.score+". Can you beat me?",""));
      }else{
        const reason=u.reason?.kind??u.ending?.reason;
        card("Versus","Race unavailable",({noPlayer:"Nobody joined this time.",tooMany:"You’ve reached the race limit. Try later.",
          paused:"Racing is paused. Try again shortly.",imagery:"A street didn’t load. This game doesn’t count.",
          stillRacing:"You’re already racing on another device.",seriesOff:"Best of 5 is unavailable. Try a single game.",
          unreachable:"Live racing can’t be reached right now. Check your connection and try again.",
          restarting:"Live racing is restarting. Try again shortly.",missedStart:"The match timed out.",
          refused:"Live racing couldn’t confirm your player. Reload GeoSwiper and try again.",
          raceCap:"You’ve reached the live race limit for the last 24 hours."+(u.reason?.retryAfterMs==null?"":
            " Your next race opens in "+capWait(u.reason.retryAfterMs)+".")})[reason]||"The race couldn’t continue. Try again in a moment.");
      }
      action("Play again",()=>{co.stop();game=null;race(g.options.invite?{invite:{host:true,code:newCode()},series:g.options.series}:g.options);},true);
      action("Back to play",goHome);
      // A street that would not load is nobody's race to lose: the same race is
      // looked for again, once, for a player who was still in it and is looking.
      if(imagery&&!g.streetFailed&&!g.out&&!document.hidden){co.stop();game=null;race(g.options,true);}
      break;
    }
    case "series":{
      const s=u.series,done=s.status==="over";
      g.racing=!done;
      // The server repeats where the series stands whenever it is asked. The
      // same word leaves the card and a button already pressed as they are.
      const sent=!!(done?s.rematch?.you:s.ready?.you);
      const shown=[s.id,s.status,s.game,s.you,s.rival,s.result,sent].join();
      if(g.seriesShown===shown)break;
      g.seriesShown=shown;
      if(done&&s.result==="won"&&g.celebrated!==s.id){effect("serieswin");g.celebrated=s.id;}
      card("Best of 5 · "+g.match.opponent.name,done?({won:"Series won!",lost:"Series lost",tie:"Series tied",cancelled:"Series ended"})[s.result]:"Game "+s.game+" up next",
        (g.playedAgain&&!done?"That street would not load. Game "+s.game+" is played again. ":"")+"Games won · "+s.you+" – "+s.rival);
      const b=action(sent?"Waiting for your opponent…":done?"Rematch":"Ready for next game",()=>{b.disabled=true;b.textContent="Waiting for your opponent…";done?co.rematch():co.nextGame();},true);
      b.disabled=sent;
      if(done){
        if(g.match.opponent.id)action("Player options",()=>opponentActions(g));
        action("Back to play",goHome);
      }
      break;
    }
  }
}
function opponentActions(g){
  if(game!==g||g.racing)return;
  const {id:playerId,name,platform}=g.match.opponent;
  goHome();
  void people.profile({playerId,name,platform});
}
const people=setupVersus({$,api,badge,online,open,me:()=>profile?.id,race,newCode});
let bestOfFive=false;
for(const id of ["single","bestOf"])$(id).onclick=()=>{
  bestOfFive=id==="bestOf";
  $("single").setAttribute("aria-pressed",String(!bestOfFive));
  $("bestOf").setAttribute("aria-pressed",String(bestOfFive));
  $("series").value=bestOfFive?"five":"single";
};
$("find").onclick=async()=>{
  if(!await online()||game)return;
  $("find").disabled=true;
  const series=bestOfFive;
  try{
    // Join a waiting public player when possible. Private codes never appear here.
    const rooms=await api("rooms");
    const first=(series?rooms.seriesRooms:rooms.rooms)[0];
    if(!game&&!panel.open)await race({...first,series});
  }catch(err){text("saved",err.message);}
  finally{$("find").disabled=false;}
};
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)return;
  // An offer that came while the tab was hidden. The engine drops a Ready for one that has closed.
  if(game?.offer){game.co.confirm(game.offer);game.offer=null;}
  if(game?.co)game.co.probe();
  else if(!game&&!panel.open&&profile?.day!==today())accountReady=refresh().then(reload);
});
window.addEventListener("online",()=>{if(!game)accountReady=refresh().then(reload);});
window.addEventListener("pageshow",e=>{if(e.persisted&&!game)accountReady=refresh().then(reload);});
accountReady=refresh().then(reload);
dayCard();
// Only the login link needs to decide between sign-in and an existing profile.
// A password link can open while the lobby is still loading.
if(location.hash==="#reset")account("reset-password");
if(location.hash==="#password")account("change-password");
if(location.hash==="#login")accountReady.then(()=>account());
if(location.hash==="#player-name")accountReady.then(()=>{if(player&&!panel.open)editPublicName();});
if(/^[A-F0-9]{8}$/.test(challenges.get("room")||"")){
  const code=challenges.get("room");
  accountReady.then(()=>{
    card("Private race",code,"Your friend invited you to play Worldwide on Easy.");
    action("Join race",()=>race({invite:{host:false,code},series:challenges.get("series")==="5"}),true);
    action("Back to play",goHome);
  });
}
// Installed PWAs can receive an invite in an already-open window. A new
// fragment never interrupts an active game.
window.addEventListener("hashchange",()=>{
  if(!game && /^#(room=|daily(?:&|$)|login$|password$|reset$)/.test(location.hash))location.reload();
});
// index.html dims the lobby until every handler above is attached.
document.body.classList.remove("starting");
