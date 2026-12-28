// node --test tools/game.test.mjs
// Set GEOSWIPE_SERVER to a server checkout to compare its actual rescorer.
import {test} from "node:test";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import * as engine from "../play/engine.mjs";

test("all five decks and four levels use full mobile rounds",()=>{
  assert.deepEqual(engine.catalog,{world:1635,us:399,countries:151});
  for(const category of ["worldwide","countries","continents","cities","usStates"]){
    for(const level of ["easy","medium","hard","extraHard"]){
      const plan=engine.createGameSession(new Date(),category,undefined,{level});
      assert.equal(plan.category,category);
      assert.equal(plan.rounds.length,25);
      assert.equal(plan.deckVersion,level==="medium"?"s2.2":"s2.2-"+level);
      for(const r of plan.rounds){
        assert.ok(r.timerSeconds>0);
        assert.equal(r[r.correctDirection+"Option"],r.correctAnswer);
        assert.notEqual(r.leftOption,r.rightOption);
        const id=engine.bundledPanoIds(r.sceneCityKey)?.[r.sceneVariant??0];
        assert.ok(id||r.cityCoordinates?.every(Number.isFinite));
      }
    }
  }
});
test("the Daily is local-date based, repeatable and lets every player try all ten streets",()=>{
  const date=new Date(2026,11,31,23,59);
  assert.equal(engine.dailyKey(date),"2026-12-31");
  const plan=engine.dailyPlan(date);
  assert.equal(plan.rounds.length,10);
  assert.deepEqual(plan.rounds.map(r=>r.sceneCityKey),engine.dailyPlan(new Date(2026,11,31,0,1)).rounds.map(r=>r.sceneCityKey));
  let state=engine.createTryState(0,10);
  for(let n=1;n<=10;n++){
    assert.equal(state.current,n);assert.equal(state.endReason,null);
    state=engine.applyTryEvent(state,n%2?"wrong":"timeout");
  }
  assert.equal(state.endReason,"cap");
  assert.equal(state.score,0);
});
test("the shared server awards 10 for all ten generated Daily answers across 60 dates",
  {skip:!process.env.GEOSWIPE_SERVER},async()=>{
  const {dailyResult}=await import(pathToFileURL(resolve(process.env.GEOSWIPE_SERVER,"server/daily.js")));
  for(let n=0;n<60;n++){
    const date=new Date(2026,11,1+n,12);
    const plan=engine.dailyPlan(date);
    const answers=plan.rounds.map(r=>({roundNumber:r.roundNumber,choice:r.correctDirection}));
    const data={cards:10,answers,endReason:"cap",attemptId:crypto.randomUUID()};
    assert.equal(dailyResult(plan.dailyDay,data,+date).score,10);
  }
});

test("the race engine says reload and stuck, and reads a card dealt again",()=>{
  assert.equal(engine.encodeRaceCommand({type:"join",category:"worldwide",level:"medium",phrases:false}),
    '{"category":"worldwide","level":"medium","phrases":false,"reload":true,"type":"join","v":3}');
  // Only for a server that refused the word: the search goes on as the released apps ask.
  assert.equal(engine.encodeRaceCommand({type:"join",category:"worldwide",level:"medium",phrases:false,reload:false}),
    '{"category":"worldwide","level":"medium","phrases":false,"type":"join","v":3}');
  assert.equal(engine.encodeRaceCommand({type:"stuck",matchId:"m",n:2}),'{"matchId":"m","n":2,"type":"stuck"}');
  const card={type:"card",matchId:"m",seq:3,n:2,mode:"country",left:"France",right:"Japan",panoId:"p",timerMs:20000};
  assert.equal("redeal" in engine.decodeRaceEvent(JSON.stringify(card)).body.card,false);
  assert.equal(engine.decodeRaceEvent(JSON.stringify({...card,redeal:1})).body.card.redeal,true);
  assert.deepEqual(engine.decodeRaceEvent('{"type":"offer_closed","offerId":"o","reason":"rival_declined","requeued":true}'),
    {type:"offer_closed",offerId:"o",reason:"rival_declined",requeued:true});
});

test("a refused upgrade retries once with a fresh pass, cancellation stops the retry",async t=>{
  const {raceLink}=await import("../play/multiplayer.js");
  const previous=globalThis.WebSocket;
  t.after(()=>{globalThis.WebSocket=previous;});
  const opened=[];
  globalThis.WebSocket=class {
    constructor(url,protocols){opened.push(protocols[1]);queueMicrotask(()=>this.onerror());}
    close(){}
  };
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let count=0;
  const link=raceLink(async()=>({pass:String(++count)}),"https://example.test","guest");
  const events=[];
  link.onSignal=s=>events.push(s.kind);
  await link.connect();
  await wait(520);
  assert.deepEqual(opened,["pass.1","pass.2"]);
  assert.deepEqual(events,["disconnected"]);
  await link.connect();
  await wait(5);
  link.close();
  await wait(470);
  assert.deepEqual(opened,["pass.1","pass.2","pass.3"]);
  assert.deepEqual(events,["disconnected"]);
});

test("a challenge tray rechecks owner, peer, invitation and expiry and prioritizes ready hosts", async()=>{
  const {currentInvitation}=await import("../play/multiplayer.js");
  const now=Date.now();
  function row(id,host=false){
    return {id,kind:"challenge",player:{playerId:"friend"},
      challenge:{id,host,code:"ABC12345",at:new Date(now).toISOString(),expiresAt:new Date(now+60000).toISOString()}};
  }
  const one=row("1"),two=row("2",true);
  const list={me:{playerId:"me"},inbox:[one,two]};
  assert.equal(currentInvitation(list,"me"),two);
  assert.equal(currentInvitation(list,"me",null,new Set(["2"])),one);
  assert.equal(currentInvitation(list,"me",one),one);
  assert.equal(currentInvitation(list,"other",one),undefined);
  assert.equal(currentInvitation(list,"me",row("old")),undefined);
  assert.equal(currentInvitation(list,"me",{...one,player:{playerId:"other"}}),undefined);
  assert.equal(currentInvitation(list,"me",one,new Set(),now+60000),undefined);
  assert.equal(currentInvitation({...list,inbox:[{...one,challenge:{...one.challenge,code:"invalid"}}]},"me"),undefined);
});

test("only suggest other current human players, respect dismissals",async()=>{
  const {onlineSuggestion}=await import("../play/multiplayer.js");
  const people={online:[{playerId:"self"},{playerId:"bot",test:true},{playerId:"a"},{playerId:"b"}],recent:[{playerId:"c"}]};
  const hidden=new Set(["online:a"]);
  assert.equal(onlineSuggestion(people,"self",hidden).playerId,"b");
  hidden.add("online:b");
  assert.equal(onlineSuggestion(people,"self",hidden),undefined);
  assert.equal(onlineSuggestion(people,null,new Set()),undefined);
});
test("a street known to be gone is never asked for while its city has another",()=>{
  const dead=new Set(JSON.parse(readFileSync(new URL("./dead-streets.json",import.meta.url),"utf8")).dead);
  assert.ok(dead.size>500);
  let swapped=0, kept=0;
  for(const category of ["worldwide","countries","cities","continents","usStates"]){
    const plan=engine.createGameSession(new Date(2026,11,28),category,undefined,{level:"medium"});
    for(const r of plan.rounds){
      const all=engine.bundledPanoIds(r.sceneCityKey)||[], own=all[r.sceneVariant??0];
      const shown=engine.shownPanoId(r.sceneCityKey,r.sceneVariant??0);
      if(own===undefined){assert.equal(shown,null);continue;}
      assert.ok(all.includes(shown));
      if(!dead.has(own)){assert.equal(shown,own);kept++;}
      else if(all.some(id=>!dead.has(id))){assert.ok(!dead.has(shown));swapped++;}
      else assert.equal(shown,own);
    }
  }
  assert.ok(kept>0);
  for(const id of dead) assert.equal(typeof id,"string");
});
