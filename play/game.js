"use strict";
const $ = id => document.getElementById(id);
const streets = [
  ["rouen", "Rouen", "FR", ["BE","DE","GB"], -90, [-70,8], [-58,6], "DXR (Daniel Vorndran) · CC BY-SA 4.0", "A cobbled street lined with half-timbered houses."],
  ["tokyo", "Tokyo", "JP", ["KR","TW","TH"], -90, [-112,6], [-100,6], "heiwa4126 · CC BY 2.0", "A residential street with overhead wires and parked bicycles."],
  ["quebec-city", "Quebec City", "CA", ["US","FI","NO"], -80, [30,3], [38,4], "Wilfredor · CC BY-SA 4.0", "Snow on the ground and parked cars by brick apartments."],
  ["simons-town", "Cape Town", "ZA", ["AU","PT","NZ"], -85, [98,-4], [104,1], "Greg Zaal · CC0 1.0", "A coastal road below scrub-covered hills."],
  ["carquin", "Caleta de Carquín", "PE", ["CL","CO","MX"], -54, [-128,5], [-112,4], "Yachaqruna · CC BY-SA 4.0", "A plaza with ornate lamp posts and a red moto-taxi."],
  ["gaithersburg", "Gaithersburg", "US", ["CA","AU","GB"], -62, [-20,4], [-8,5], "G. Edward Johnson · CC BY 4.0", "A crossroads, traffic signals and brick shopfronts."]
].map(([slug,city,cc,other,low,tall,wide,credit,alt])=>({slug,city,cc,other,low,tall,wide,credit,alt}));
const countries = {FR:"France",BE:"Belgium",DE:"Germany",GB:"United Kingdom",JP:"Japan",KR:"South Korea",TW:"Taiwan",TH:"Thailand",CA:"Canada",US:"United States",FI:"Finland",NO:"Norway",ZA:"South Africa",AU:"Australia",PT:"Portugal",NZ:"New Zealand",PE:"Peru",CL:"Chile",CO:"Colombia",MX:"Mexico"};
const picks = [...document.querySelectorAll("[data-choice]")];
const dots = [...$("dots").children];
const flag = cc => String.fromCodePoint(...Array.from(cc,c=>c.charCodeAt(0)+127397));
let player = null, viewer, deck, choices, answers, wins, phase, generation = 0, pending, best = null;
let installEvent, creating = false, requestId = 0, accountReady;
try { const x = localStorage.getItem("gs-five-best"); if (/^[0-5]$/.test(x)) best=Number(x); } catch {}

async function api(path,body) {
  const controller=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetch("/api/browser/"+path,{
      method:body ? "POST":"GET", credentials:"same-origin",cache:"no-store",redirect:"error",
      headers:{"X-GeoSwipe-Client":"web","Content-Type":"application/json"},
      body:JSON.stringify(body), signal:controller.signal
    });
    const data=await response.json();
    if (!response.ok) throw new Error(data.error || "Please try again.", {cause:response.status});
    return data;
  } catch (err) {
    if (Number.isInteger(err.cause)) throw err;
    throw new Error("Can’t connect right now. Check your connection and try again.");
  } finally { clearTimeout(deadline); }
}
function stats() {
  $("who").textContent = player ? (/^Guest /i.test(player.name) ? "Profile" : player.name) : "Log in";
  $("best").textContent = (player ? player.best : best) ?? "–";
  $("score").textContent = wins ?? 0;
}
function identity(next) {
  if (player?.id !== next?.id) { pending=null; $("reconnect").hidden=true; }
  player=next;
  stats();
}
async function refresh() {
  const id=++requestId;
  try {
    const data=await api("me");
    if (id===requestId) identity(data.player);
  } catch { /* All five streets remain playable as a guest. */ }
}
const panel=$("panel");
function open(section,title) {
  for (const s of panel.querySelectorAll("section")) s.hidden=s.id!==section;
  $("heading").textContent=title;
  if (!panel.open) panel.showModal();
  panel.scrollTop=0;
}
panel.addEventListener("close",()=>{
  $("credentials").reset();
  $("rows").replaceChildren();
  $("record").textContent="";
  $("error").textContent="";
  if (location.hash) history.replaceState(null,"",location.pathname);
});
$("dismiss").onclick=()=>panel.close();
function account(signup=false) {
  if (player) {
    $("record").textContent="Web best "+(player.best==null?"–":player.best+"/5")+"  ·  Solo rating "+player.rating;
    $("logout-error").textContent="";
    open("user",player.name);
    $("record").textContent="Logged in · "+$("record").textContent;
    return;
  }
  creating=signup;
  $("explain").textContent=signup?"Save your web best and use this login in the phone apps.":"Use the private username and password you set up in GeoSwiper. Your public player name is different.";
  $("requirements").hidden=!signup;
  const form=$("credentials");
  form.elements.password.autocomplete=signup?"new-password":"current-password";
  form.elements.password.value="";
  $("submit").textContent=signup?"Create account":"Log in";
  $("change").textContent=signup?"Already a player? Log in":"New here? Create an account";
  $("error").textContent="";
  open("auth",$("submit").textContent);
  form.elements.username.focus();
}
$("account").onclick=()=>account();
$("change").onclick=()=>account(!creating);
$("credentials").onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget;
  if ($("submit").disabled) return;
  $("submit").disabled=$("change").disabled=true;
  $("error").textContent=creating?"Creating your account…":"Signing in…";
  ++requestId;
  try {
    const result=await api(creating?"create":"sign-in", Object.fromEntries(new FormData(form)));
    identity(result.player);
    $("saved").textContent="Signed in · Web best synced";
    panel.close();
  } catch(err) {
    $("error").textContent=err.message;
    if (err.cause===409) await refresh();
  } finally { $("submit").disabled=$("change").disabled=false; }
};
$("logout").onclick=async()=>{
  $("logout").disabled=true;
  ++requestId;
  try {
    await api("logout",{});
    identity(null);
    $("saved").textContent="Signed out · Guest play";
    panel.close();
    newGame();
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
  return row;
}
$("board").onclick=async()=>{
  open("ranking","World ranks");
  const rows=$("rows");
  rows.textContent="Loading ranks…";
  try {
    const {entries,you}=await api("ranks");
    if (!panel.open || $("ranking").hidden) return;
    if (you && !entries.some(e=>e.isYou)) entries.unshift(you);
    rows.replaceChildren(...entries.map(rankRow));
    if (!entries.length) rows.textContent="No scores yet.";
  } catch(err) { rows.textContent=err.message; }
};

function frame(p) {
  const tall=matchMedia("(max-aspect-ratio:1/1)").matches;
  const [yaw,pitch]=tall?p.tall:p.wide;
  return {src:"/assets/panos/"+p.slug+(tall?"-still.webp":"-wide.webp"),w:tall?780:1680,h:tall?1690:700,
    vfov:tall?90:2*Math.atan(Math.tan(50*Math.PI/180)/2.4)*180/Math.PI,yaw,pitch,alt:p.alt};
}
function newGame() {
  const last=deck?.[answers?.length-1];
  deck=streets.slice();
  for (let i=deck.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1));
    [deck[i],deck[j]]=[deck[j],deck[i]];
  }
  if (last===deck[0]) [deck[0],deck[1]]=[deck[1],deck[0]];
  answers=[]; wins=0;
  dots.forEach(dot=>dot.className="");
  $("saved").textContent=pending?"Web best not saved yet":"Practice · No timer";
  stats(); showStreet();
}
function caption(mode,title,detail) {
  $("mode").textContent=mode;
  $("question").textContent=title;
  $("detail").textContent=detail;
}
function prompt(text,repeat=false) {
  $("waiting").hidden=false;
  $("wait-text").textContent=text;
  $("retry").hidden=!repeat;
}
async function showStreet() {
  const rev=++generation;
  phase="loading";
  const i=answers.length, street=deck[i];
  $("step").textContent="Street "+(i+1)+" of 5";
  dots[i].className="on";
  caption("Five streets","Which country?","Look for road signs, cars and buildings.");
  for (const id of ["guide","forward","finish","credit","cover"]) $(id).hidden=true;
  $("choices").hidden=false;
  picks.forEach(btn=>{btn.disabled=true;btn.querySelector(".country").textContent="…";btn.querySelector(".flag").textContent="";});
  prompt("Finding your street…");
  const img=$("cover"), view=frame(street);
  img.alt=street.alt;img.src=view.src;
  let timer;
  try {
    await Promise.race([img.decode(),new Promise((_,reject)=>{timer=setTimeout(reject,8500);})]);
    if (!img.naturalWidth) throw new Error();
  } catch {
    if (rev===generation) {
      if (deck.length>5) {deck.splice(i,1,deck.pop()); return showStreet();}
      prompt("Photo unavailable. No points lost.",true);
    }
    return;
  } finally {clearTimeout(timer);}
  if (rev!==generation) return;
  // Keep the decoded, credited still above the viewer until *this* panorama
  // has replaced the previous texture. A broken photo never counts as a miss.
  img.hidden=false;
  $("credit").textContent=street.credit;
  $("credit").hidden=false;
  $("waiting").hidden=true;
  const other=street.other[Math.floor(Math.random()*street.other.length)];
  choices=Math.random()<.5?[street.cc,other]:[other,street.cc];
  picks.forEach((btn,n)=>{
    btn.querySelector(".country").textContent=countries[choices[n]];
    btn.querySelector(".flag").textContent=flag(choices[n]);
  });
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  if (rev!==generation) return;
  phase="guess"; picks.forEach(btn=>btn.disabled=false);
  if (i<4) new Image().src=frame(deck[i+1]).src;
  if (!window.GeoPano) return;
  if (!viewer) {
    viewer=GeoPano.create($("view"),{place:street,frame,eager:true,keen:true,ongrab:()=>{$("guide").hidden=true;}});
    viewer?.hold(true);
  } else viewer.show(street,{instant:true});
  let polls=0;
  function reveal() {
    if (rev!==generation) return;
    if (viewer?.live && viewer.photo.startsWith(street.slug+"-") && $("view").querySelector(".pano-view.is-on")) {
      img.hidden=true;
      $("guide").hidden=phase!=="guess" || i>0;
      if (i<4) viewer.warm(deck[i+1]);
    } else if (++polls<130) setTimeout(reveal,100);
  }
  reveal();
}
function answer(n) {
  if (phase!=="guess" || panel.open || $("waiting").hidden===false) return;
  const index=answers.length, street=deck[index], correct=choices[n]===street.cc;
  phase="reveal";
  answers.push({street:street.slug,choice:choices[n]});
  if (correct) wins++;
  dots[index].className=correct?"yes":"no";
  stats();
  $("guide").hidden=$("choices").hidden=true;
  caption(correct?"Correct!":"Good try",street.city+", "+countries[street.cc],correct?"You found it.":"You picked "+countries[choices[n]]+".");
  $("forward").hidden=false;
  $("forward").querySelector("span").textContent=index===4?"See results":"Next street";
  $("forward").focus({preventScroll:true});
  if (answers.length===5) {
    if (!player) {
      best=Math.max(best??0,wins);stats();
      try {localStorage.setItem("gs-five-best",String(best));} catch {}
      $("saved").textContent="Guest best on this device";
    } else {
      pending={playerId:player.id,answers};
      saveGame();
    }
  }
}
async function saveGame() {
  const game=pending;
  if (!game || game.playerId!==player?.id) return;
  $("reconnect").hidden=true;
  $("saved").textContent="Saving web best…";
  try {
    const result=await api("game",game);
    if (game!==pending || player?.id!==game.playerId) return;
    player.best=result.best;
    pending=null;stats();
    $("saved").textContent="Web best saved · Unranked";
  } catch (error) {
    if (game!==pending) return;
    if (error.cause===401) {
      identity(null);$("saved").textContent="Account changed · Game not saved";
    } else {
      $("saved").textContent="Score not saved";
      $("reconnect").hidden=false;
    }
  }
}
$("retry").onclick=showStreet;
$("reconnect").onclick=saveGame;
window.addEventListener("online",()=>{if (pending) saveGame();else refresh();});
picks.forEach((btn,i)=>btn.onclick=()=>answer(i));
$("forward").onclick=()=>{
  if (phase!=="reveal") return;
  if (answers.length<5) return showStreet();
  phase="finish";$("forward").hidden=true;
  caption("Five streets",wins+" out of 5",wins===5?"Perfect game!":"Can you beat that on the next trip?");
  $("finish").hidden=false;$("again").focus({preventScroll:true});
};
$("again").onclick=newGame;
$("share").onclick=async()=>{
  const text="I got "+wins+"/5 on GeoSwiper! Can you beat me?";
  const url="https://geoswiper.com/play/";
  try {
    if(navigator.share) await navigator.share({text,url});
    else {await navigator.clipboard.writeText(text+" "+url);$("saved").textContent="Result copied";}
  } catch(e) {if(e.name!=="AbortError") $("saved").textContent="Couldn’t share this time.";}
};
document.addEventListener("keydown",e=>{
  if (panel.open || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  if (e.key==="1" || e.key==="2") answer(Number(e.key)-1);
});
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
accountReady=refresh();
newGame();
if (location.hash==="#login") {
  account();
  accountReady.then(()=>{ if (player && panel.open) account(); });
}
window.addEventListener("pageshow",e=>{ if (e.persisted) {panel.close();refresh();} });
