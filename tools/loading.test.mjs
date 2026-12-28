// node --test tools/loading.test.mjs
// Runs the real play/full.js against a stand-in page, street viewer, clock and
// race server. Nothing leaves this process: no network, no browser.
import {test} from "node:test";
import assert from "node:assert/strict";

const origin="http://localhost:45672";
const settle=()=>new Promise(resolve=>setImmediate(resolve));
let cases=0;

// Just enough of a page for full.js: elements remember what was set on them.
function element(tag="div"){
  const listeners={},parts=new Map();
  const el={tag,hidden:false,disabled:false,textContent:"",className:"",value:"",children:[],dataset:{},style:{},
    attributes:{},open:false,isConnected:false,
    classList:{add(){},remove(){},toggle(){},contains:()=>false},
    setAttribute(name,value){el.attributes[name]=value;},getAttribute:name=>el.attributes[name],
    addEventListener(name,listener){(listeners[name]??=[]).push(listener);},
    append(...nodes){for(const n of nodes)if(typeof n==="object"){n.parent=el;n.isConnected=true;el.children.push(n);}},
    prepend(...nodes){el.append(...nodes);},
    replaceChildren(...nodes){for(const n of el.children)n.isConnected=false;el.children=[];el.textContent="";el.append(...nodes);},
    remove(){el.isConnected=false;if(el.parent)el.parent.children=el.parent.children.filter(n=>n!==el);},
    replaceWith(next){el.isConnected=false;if(el.parent){el.parent.children=el.parent.children.map(n=>n===el?next:n);next.parent=el.parent;next.isConnected=true;}},
    querySelector(selector){if(!parts.has(selector))parts.set(selector,element());return parts.get(selector);},
    querySelectorAll:()=>[],closest:()=>element(),cloneNode:()=>element(tag),
    focus(){},reset(){},requestSubmit(){},showModal(){el.open=true;},
    close(){if(!el.open)return;el.open=false;for(const l of listeners.close??[])l({});},
    click(){return el.onclick?.({preventDefault(){}});},
    elements:new Proxy({},{get:(fields,name)=>fields[name]??=element("input")}),
    fire(name,event={}){for(const l of listeners[name]??[])l(event);}
  };
  if(tag==="iframe")el.contentWindow={posted:[],postMessage(data,target){assert.equal(target,origin);this.posted.push(data);}};
  return el;
}

// A clock the test moves by hand. performance.now() follows it.
function clockwork(){
  let now=0,id=0;
  const jobs=new Map();
  return {
    now:()=>now,
    setTimeout(run,ms=0){jobs.set(++id,{at:now+Math.max(0,ms),run});return id;},
    setInterval(run,ms){
      const key=++id;
      const again=()=>{jobs.set(key,{at:now+ms,run:again});run();};
      jobs.set(key,{at:now+ms,run:again});
      return key;
    },
    clear(key){jobs.delete(key);},
    async advance(ms){
      const end=now+ms;
      for(;;){
        let next;
        for(const [key,job] of jobs)if(job.at<=end&&(!next||job.at<next[1].at))next=[key,job];
        if(!next)break;
        now=next[1].at;jobs.delete(next[0]);next[1].run();
        await settle();
      }
      now=end;await settle();
    }
  };
}

// One loaded game page. `server.plain`: a race server from before `reload`.
async function page(t,server={}){
  const names=["document","window","location","history","navigator","localStorage","matchMedia","fetch","WebSocket","Image","Audio",
    "confirm","performance","setTimeout","setInterval","clearTimeout","clearInterval"];
  const before=names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]);
  t.after(()=>{for(const [name,was] of before){if(was)Object.defineProperty(globalThis,name,was);else delete globalThis[name];}});
  const set=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});

  const time=clockwork(),ids=new Map(),listeners={},frames=[],sockets=[],saved=[];
  const $=id=>{if(!ids.has(id))ids.set(id,element());return ids.get(id);};
  $("deck").value="worldwide";$("level").value="medium";$("series").value="single";
  const choices=["left","right"].map(side=>Object.assign(element("button"),{dataset:{choice:side}}));
  const hear=(name,listener)=>(listeners[name]??=[]).push(listener);
  const doc={hidden:false,body:element("body"),documentElement:element("html"),
    getElementById:$,addEventListener:hear,
    createElement(tag){const el=element(tag);if(tag==="iframe")frames.push(el);return el;},
    querySelector:selector=>$("query "+selector),
    querySelectorAll:selector=>selector==="[data-choice]"?choices:[]};
  set("document",doc);
  set("window",{addEventListener:hear});
  set("location",{hostname:"localhost",origin,hash:"",pathname:"/play/",reload(){}});
  set("history",{replaceState(){}});
  set("navigator",{onLine:true,userAgent:"",platform:"",clipboard:{async writeText(){}}});
  set("localStorage",{getItem:()=>null,setItem(){}});
  set("matchMedia",()=>({matches:false}));
  set("confirm",()=>true);
  set("Image",class{});
  set("Audio",class{play(){return Promise.resolve();}pause(){}});
  set("performance",{now:time.now});
  set("setTimeout",time.setTimeout);set("setInterval",time.setInterval);
  set("clearTimeout",time.clear);set("clearInterval",time.clear);

  // The website's own API, answered from memory.
  set("fetch",async(url,options)=>{
    const path=url.replace("/api/browser/","").split("?")[0];
    const body=options.body?JSON.parse(options.body):null;
    const data={me:{player:null},start:{id:"11111111-1111-4111-8111-111111111111",streak:0,daily:null},pass:{pass:"ticket"},
      rooms:{rooms:[],seriesRooms:[],series:true},friends:{inbox:[],friends:[]},active:{online:[],recent:[]},here:{},
      solo:{rating:1000,delta:0},daily:{score:0,players:1}}[path];
    if(path==="solo"||path==="daily")saved.push(body);
    return {status:data?200:404,ok:!!data,json:async()=>data??{error:"Not found"}};
  });

  // The race server, as far as one browser can tell.
  set("WebSocket",class{
    constructor(url,protocols){
      assert.equal(url,"ws://localhost:45672/api/race");
      assert.deepEqual(protocols,["geoswiper-race-v1","pass.ticket"]);
      this.readyState=1;this.sent=[];sockets.push(this);
    }
    send(text){
      const message=JSON.parse(text);
      this.sent.push(message);
      // An old server refuses a `join` with a word it does not know.
      if(server.plain&&message.type==="join"&&message.reload)queueMicrotask(()=>this.say({type:"unavailable",code:"bad_message"}));
      // A live server answers `resume` at once: the card on screen, no clock yet.
      if(message.type==="resume")queueMicrotask(()=>this.say({type:"resumed",matchId:message.matchId,seq:message.seq,n:this.card??null,leftMs:null}));
    }
    say(message){if(this.readyState===1)this.onmessage?.({data:JSON.stringify(message)});}
    close(){this.readyState=3;}
  });

  await import("../play/full.js?case="+(++cases));
  await settle();await settle();

  const view={$,time,frames,sockets,saved,choices,
    get frame(){return frames.at(-1);},
    get socket(){return sockets.at(-1);},
    // What the game last asked the viewer for.
    get asked(){return view.frame.contentWindow.posted.filter(m=>m.cmd==="load").at(-1);},
    asks:()=>frames.flatMap(f=>f.contentWindow.posted.filter(m=>m.cmd==="load")),
    // The viewer speaks: `token` defaults to the scene it was last asked for.
    viewer(type,token=view.asked?.token,frame=view.frame){
      for(const l of listeners.message??[])l({source:frame.contentWindow,origin,data:{type,token}});
    },
    action:label=>$("actions").children.find(b=>b.textContent===label),
    // The player switches to another tab, or comes back to this one.
    tab(hidden){doc.hidden=hidden;for(const l of listeners.visibilitychange??[])l({});},
    sent:type=>sockets.flatMap(s=>s.sent).filter(m=>m.type===type),
    async press(button){await button.click();await settle();await settle();},
    // Find a player and reach the first card of a race.
    async race(){
      await view.press($("find"));
      const socket=view.socket;
      socket.say({type:"hello"});await settle();
      socket.say({type:"waiting",waitMs:120000});
      socket.say({type:"found",offerId:"offer-"+sockets.length,opponent:{id:"rival",name:"Rival",platform:"ios"},confirmMs:10000});
      socket.matchId="match-"+sockets.length+"-"+socket.sent.length;
      socket.say({type:"matched",seq:1,matchId:socket.matchId,category:"worldwide",level:"medium",clocks:[20000,20000,20000],startsInMs:3000,
        opponent:{id:"rival",name:"Rival",platform:"ios"}});
      socket.seq=1;
      await settle();
      return socket;
    },
    deal(socket,panoId,extra={}){
      socket.card=1;
      socket.say({type:"card",matchId:socket.matchId,seq:++socket.seq,n:1,mode:"country",left:"France",right:"Japan",panoId,timerMs:20000,...extra});
    }
  };
  return view;
}

test("a race card that paints late is still confirmed, inside the 16 s the server waits",async t=>{
  const view=await page(t);
  const socket=await view.race();
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  assert.equal(view.asked.id,"street-a");
  const first=view.asked.token;
  await view.time.advance(11000);
  assert.equal(view.sent("ready").length,0);
  assert.equal(view.asked.token,first,"the street asked for is left to finish");
  view.viewer("painted");
  assert.deepEqual(view.sent("ready").map(m=>m.n),[1]);
  assert.equal(view.$("shade").hidden,true);
  // The clock is the server's: the answers open with it.
  socket.say({type:"clock",matchId:socket.matchId,seq:++socket.seq,n:1,leftMs:20000});
  assert.equal(view.choices[0].disabled,false);
});

test("at 12 s a race card says stuck once, asks for its street once more and keeps waiting",async t=>{
  const view=await page(t);
  const socket=await view.race();
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  const first=view.asked.token;
  await view.time.advance(11900);
  assert.equal(view.sent("stuck").length,0);
  await view.time.advance(200);
  assert.deepEqual(view.sent("stuck").slice(0,1),[{type:"stuck",matchId:socket.matchId,n:1}]);
  assert.equal(view.asked.id,"street-a");
  assert.notEqual(view.asked.token,first);
  assert.equal(view.$("message").textContent,"Street unavailable. Waiting for the server…");
  assert.equal(view.$("retry").hidden,true,"a race card is never the player's to retry or skip");
  // A picture that comes after all still counts.
  await view.time.advance(2000);
  view.viewer("painted");
  assert.deepEqual(view.sent("ready").map(m=>m.n),[1]);
  assert.equal(view.asks().filter(m=>m.id==="street-a").length,2,"one more try, not a loop");
});

test("a street the viewer gives up is reported at once and the card dealt again replaces only the picture",async t=>{
  const view=await page(t);
  const socket=await view.race();
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  assert.equal(view.sent("join")[0].reload,true);
  view.viewer("failed");
  assert.deepEqual(view.sent("stuck"),[{type:"stuck",matchId:socket.matchId,n:1}]);
  assert.equal(view.asks().filter(m=>m.id==="street-a").length,2);
  view.viewer("failed");
  assert.equal(view.asks().length,2);
  assert.equal(view.$("message").textContent,"Street unavailable. Waiting for the server…");

  view.deal(socket,"street-b",{redeal:1});
  assert.equal(view.asked.id,"street-b");
  assert.equal(view.$("message").textContent,"Finding your street…");
  assert.equal(view.$("step").textContent,"1/3");
  assert.equal(view.choices[0].querySelector(".country").textContent,"France");
  // The first street's late word is not this street's.
  const stale=view.asks().find(m=>m.id==="street-a").token;
  view.viewer("painted",stale);
  assert.equal(view.sent("ready").length,0);
  view.viewer("painted");
  assert.deepEqual(view.sent("ready").map(m=>m.n),[1]);
  // A card dealt again that crosses the `ready` changes nothing on screen.
  const shown=view.asks().length;
  view.deal(socket,"street-c",{redeal:1});
  assert.equal(view.asks().length,shown);
  assert.equal(view.$("shade").hidden,true);
});

test("a race called off for a street is looked for again once, without a tap and without a loss",async t=>{
  const view=await page(t);
  let socket=await view.race();
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  await view.time.advance(1000);
  socket.say({type:"cancelled",matchId:socket.matchId,seq:++socket.seq,reason:"imagery",byYou:false});
  await settle();await settle();
  assert.notEqual(view.socket,socket);
  view.socket.say({type:"hello"});await settle();
  assert.equal(view.sent("join").length,2,"searching again");
  assert.equal(view.$("title").textContent,"Finding a player…");
  assert.match(view.$("note").textContent,/^That street would not load\. Finding a new race\./);
  assert.equal(view.sent("quit").length+view.sent("forfeit").length,0);
  assert.deepEqual(view.saved,[]);

  // The second one in a row stays on its result: the player decides.
  socket=view.socket;
  socket.say({type:"waiting",waitMs:120000});
  socket.say({type:"found",offerId:"offer-again",opponent:{id:"rival",name:"Rival",platform:"ios"},confirmMs:10000});
  socket.matchId="match-again";socket.seq=1;
  socket.say({type:"matched",seq:1,matchId:socket.matchId,category:"worldwide",level:"medium",clocks:[20000,20000,20000],startsInMs:3000,
    opponent:{id:"rival",name:"Rival",platform:"ios"}});
  view.deal(socket,"street-d");
  socket.say({type:"cancelled",matchId:socket.matchId,seq:++socket.seq,reason:"imagery",byYou:false});
  await settle();await settle();
  assert.equal(view.sent("join").length,2);
  assert.equal(view.$("title").textContent,"Race unavailable");
  assert.equal(view.$("note").textContent,"A street didn’t load. This game doesn’t count.");
  assert.ok(view.action("Play again"));
});

test("a hidden tab does not say Ready for the player: it says so on the way back, if the offer is still open",async t=>{
  const found=offerId=>({type:"found",offerId,opponent:{id:"rival",name:"Rival",platform:"ios"},confirmMs:10000});
  const view=await page(t);
  await view.press(view.$("find"));
  let socket=view.socket;
  socket.say({type:"hello"});await settle();
  socket.say({type:"waiting",waitMs:120000});
  view.tab(true);
  socket.say(found("offer-unseen"));
  await view.time.advance(4000);
  assert.deepEqual(view.sent("confirm"),[],"nobody is looking: no street could be shown");
  assert.equal(view.sent("decline").length+view.sent("leave").length,0,"the search itself goes on");
  view.tab(false);
  assert.deepEqual(view.sent("confirm"),[{type:"confirm",offerId:"offer-unseen"}]);
  view.tab(true);view.tab(false);
  assert.equal(view.sent("confirm").length,1,"said once");

  // Nobody came back in the server's 10 s: the offer is over, and coming back later says nothing.
  const late=await page(t);
  await late.press(late.$("find"));
  socket=late.socket;
  socket.say({type:"hello"});await settle();
  socket.say({type:"waiting",waitMs:120000});
  late.tab(true);
  socket.say(found("offer-missed"));
  await late.time.advance(10000);
  socket.say({type:"offer_closed",offerId:"offer-missed",reason:"missed",requeued:false});
  await settle();
  late.tab(false);
  assert.deepEqual(late.sent("confirm"),[]);
  assert.equal(late.$("note").textContent,"The match timed out.");

  // The rival left the offer while the tab was hidden; the next one is answered when it is seen.
  const again=await page(t);
  await again.press(again.$("find"));
  socket=again.socket;
  socket.say({type:"hello"});await settle();
  socket.say({type:"waiting",waitMs:120000});
  again.tab(true);
  socket.say(found("offer-one"));
  socket.say({type:"offer_closed",offerId:"offer-one",reason:"rival_declined",requeued:true});
  socket.say({type:"waiting",waitMs:120000});
  again.tab(false);
  assert.deepEqual(again.sent("confirm"),[]);
  socket.say(found("offer-two"));
  assert.deepEqual(again.sent("confirm"),[{type:"confirm",offerId:"offer-two"}],"a tab in view answers at once, as before");
});

test("a private room's host who is in another tab when the friend joins still gets the race",async t=>{
  const view=await page(t);
  await view.press(view.$("host"));
  const socket=view.socket;
  socket.say({type:"hello"});await settle();
  socket.say({type:"waiting",waitMs:120000});
  assert.equal(view.sent("join")[0].invite.host,true);
  view.tab(true);
  socket.say({type:"found",offerId:"offer-room",opponent:{id:"friend",name:"Friend",platform:"ios"},confirmMs:10000});
  assert.deepEqual(view.sent("confirm"),[{type:"confirm",offerId:"offer-room"}],"the room's race is made without the host looking");
  view.tab(false);
  assert.equal(view.sent("confirm").length,1,"said once");
});
test("a Best of 5 game called off for a street keeps the series and never offers a way to lose it",async t=>{
  const view=await page(t);
  await view.press(view.$("find"));
  const socket=view.socket;
  socket.say({type:"hello"});await settle();
  socket.say({type:"waiting",waitMs:120000});
  socket.matchId="series-game-2";socket.seq=1;
  const series={id:"series-1",you:1,rival:0,firstTo:3,bestOf:5,game:2,games:[{n:1,result:"won",decidedBy:"score",you:3,rival:1}]};
  socket.say({type:"matched",seq:1,matchId:socket.matchId,category:"worldwide",level:"medium",clocks:[20000,20000,20000],startsInMs:3000,
    opponent:{id:"rival",name:"Rival",platform:"android"},series});
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  socket.say({type:"cancelled",matchId:socket.matchId,seq:++socket.seq,reason:"imagery",byYou:false});
  await settle();
  assert.equal(view.$("title").textContent,"That street would not load");
  assert.equal(view.action("Play again"),undefined);
  assert.equal(view.sent("leave_series").length+view.sent("forfeit_series").length,0);
  socket.say({type:"series",...series,seriesId:"series-1",status:"between",rivalConnected:true,nextInMs:15000,ready:{you:false,rival:false}});
  await settle();
  assert.equal(view.$("title").textContent,"Game 2 up next");
  assert.equal(view.$("note").textContent,"That street would not load. Game 2 is played again. Games won · 1 – 0");
  const between={type:"series",...series,seriesId:"series-1",status:"between",rivalConnected:true,nextInMs:15000};
  // Asked where the series stands, the server says the same again: nothing on the card is reset.
  const button=view.action("Ready for next game");
  socket.say({...between,ready:{you:false,rival:false}});
  assert.equal(view.action("Ready for next game"),button);
  await view.press(button);
  assert.deepEqual(view.sent("next"),[{type:"next",seriesId:"series-1"}]);
  assert.equal(button.disabled,true);
  socket.say({...between,ready:{you:true,rival:false}});
  socket.say({...between,ready:{you:true,rival:false}});
  assert.equal(view.action("Ready for next game"),undefined);
  assert.equal(view.action("Waiting for your opponent…").disabled,true);
  assert.equal(view.sent("leave_series").length+view.sent("forfeit_series").length,0);
});

test("a race server from before `reload` still gets a race, and is never told stuck",async t=>{
  const view=await page(t,{plain:true});
  const socket=await view.race();
  assert.deepEqual(view.sent("join").map(m=>m.reload),[true,undefined]);
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  view.viewer("failed");
  await view.time.advance(13000);
  assert.equal(view.sent("stuck").length,0);
  assert.equal(view.asks().filter(m=>m.id==="street-a").length,2);
  view.viewer("painted");
  assert.deepEqual(view.sent("ready").map(m=>m.n),[1]);
});

test("a search the server turns down says why",async t=>{
  for(const [code,retryAfterMs,words] of [
    ["race_cap",3*3600000,"You’ve reached the live race limit for the last 24 hours. Your next race opens in about 3 h."],
    ["race_cap",null,"You’ve reached the live race limit for the last 24 hours."],
    ["restarting",null,"Live racing is restarting. Try again shortly."],
    ["server_error",null,"Live racing can’t be reached right now. Check your connection and try again."]
  ]){
    const view=await page(t);
    await view.press(view.$("find"));
    view.socket.say({type:"hello"});await settle();
    view.socket.say({type:"unavailable",code,retryAfterMs});
    await settle();
    assert.equal(view.$("title").textContent,"Race unavailable");
    assert.equal(view.$("note").textContent,words);
  }
});

test("a race ticket the website refuses reads as the player's account, not as a dead network",async t=>{
  const view=await page(t);
  const answer=globalThis.fetch;
  globalThis.fetch=(url,options)=>url.endsWith("/pass")
    ?Promise.resolve({status:401,ok:false,json:async()=>({error:"Your player changed. Reload GeoSwiper."})}):answer(url,options);
  await view.press(view.$("find"));
  await view.time.advance(100);
  assert.equal(view.sockets.length,0);
  assert.equal(view.$("note").textContent,"Live racing couldn’t confirm your player. Reload GeoSwiper and try again.");
});

test("the viewer is opened when the race is made, before its first card",async t=>{
  const view=await page(t);
  const socket=await view.race();
  assert.equal(view.frames.length,1);
  assert.equal(view.frame.src,origin+"/play-street");
  view.viewer("sdkready",0);
  assert.equal(view.asks().length,0);
  view.deal(socket,"street-a");
  assert.equal(view.asked.id,"street-a");
  assert.equal(view.frames.length,1);
});

// A Solo card: its bundled street, and the city it stands in.
async function solo(t,kind="solo"){
  const view=await page(t);
  await view.press(view.$(kind));
  view.viewer("sdkready");
  const {id,pin}=view.asked;
  assert.ok(id,"this deck's first card has a bundled street");
  assert.ok(pin?.every(Number.isFinite));
  return view;
}

test("a Solo street that fails twice costs nothing, and Retry asks for the real street again",async t=>{
  const view=await solo(t);
  const {id,pin}=view.asked,lives=view.$("opponent").textContent;
  assert.match(lives,/^♥ \d$/);
  view.viewer("failed");
  assert.deepEqual([view.asked.id,view.asked.pin],["",pin],"another street of the same city");
  view.viewer("failed");
  assert.equal(view.$("message").textContent,"Street unavailable. The clock is paused.");
  assert.equal(view.$("retry").hidden,false);
  await view.time.advance(60000);
  assert.equal(view.$("clock").textContent,"");
  assert.equal(view.$("opponent").textContent,lives);
  assert.equal(view.choices[0].disabled,true);

  await view.press(view.$("retry"));
  assert.equal(view.frames.length,2);
  view.viewer("sdkready");
  assert.equal(view.asked.id,id);
  view.viewer("painted");
  assert.equal(view.$("shade").hidden,true);
  assert.equal(view.choices[0].disabled,false);
  assert.match(view.$("clock").textContent,/^\d+s$/);
  assert.equal(view.$("opponent").textContent,lives);
  assert.deepEqual(view.saved,[]);
});

test("a Solo card gives its street 6 s, the city 9 s more, and asks the player at 15 s",async t=>{
  const view=await solo(t);
  const {id} =view.asked;
  await view.time.advance(5900);
  assert.equal(view.asked.id,id);
  await view.time.advance(200);
  assert.equal(view.asked.id,"");
  await view.time.advance(8800);
  assert.equal(view.$("retry").hidden,true);
  await view.time.advance(200);
  assert.equal(view.$("retry").hidden,false);
  assert.equal(view.$("message").textContent,"Street unavailable. The clock is paused.");
  // The street that was on its way is not thrown away.
  view.viewer("painted");
  assert.equal(view.$("shade").hidden,true);
  assert.equal(view.choices[0].disabled,false);
});

test("a viewer that never starts is opened once more for the card, in the Daily too",async t=>{
  const view=await page(t);
  await view.press(view.$("daily"));
  assert.equal(view.frames.length,1);
  assert.equal(view.asks().length,0);
  await view.time.advance(6100);
  assert.equal(view.frames.length,2);
  await view.time.advance(9000);
  assert.equal(view.frames.length,2);
  assert.equal(view.$("retry").hidden,false);
  assert.equal(view.$("score").textContent,"Score 0");
  assert.deepEqual(view.saved,[]);
  view.viewer("sdkready");
  assert.ok(view.asked.id);
  view.viewer("painted");
  assert.equal(view.choices[0].disabled,false);
});

test("a viewer whose key is refused is opened once more, and no street is blamed for it",async t=>{
  const view=await page(t);
  const socket=await view.race();
  view.deal(socket,"street-a");
  view.viewer("sdkready");
  view.viewer("authfail");
  assert.equal(view.frames.length,2);
  assert.equal(view.$("message").textContent,"Finding your street…");
  view.viewer("sdkready");
  assert.equal(view.asked.id,"street-a");
  view.viewer("authfail");
  assert.equal(view.frames.length,2);
  assert.equal(view.$("message").textContent,"Street unavailable. Waiting for the server…");
  await view.time.advance(13000);
  assert.equal(view.sent("stuck").length,0);
});

test("a viewer that starts slowly does not use up the bundled street's own time",async t=>{
  const view=await page(t);
  await view.press(view.$("solo"));
  await view.time.advance(5000);
  view.viewer("sdkready");
  const {id}=view.asked;
  assert.ok(id);
  await view.time.advance(5900);
  assert.equal(view.asked.id,id);
  assert.equal(view.frames.length,1);
  await view.time.advance(200);
  assert.equal(view.asked.id,"");
  await view.time.advance(3800);
  assert.equal(view.$("retry").hidden,true);
  await view.time.advance(200);
  assert.equal(view.$("retry").hidden,false,"15 s from the card, however late the viewer was");
});
