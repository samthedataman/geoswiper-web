// node --test tools/game.test.mjs
// Set GEOSWIPE_SERVER to a server checkout to compare its actual rescorer.
import {test} from "node:test";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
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
