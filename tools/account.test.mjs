import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const config = JSON.parse(read("vercel.json"));
const html = read("play/index.html");
const full = read("play/full.js");

test("the public password actions use the shared account service and bypass the offline cache", () => {
  const rule = config.rewrites.find(r => r.source.startsWith("/api/browser/"));
  const endpoints = rule.source.match(/\(([^)]+)\)/)[1].split("|");
  assert.equal(rule.destination, "https://geoswipe-app.onrender.com/api/browser/:action");
  for (const endpoint of ["change-password", "recovery-code", "reset-password"]) {
    assert.ok(endpoints.includes(endpoint));
    assert.ok(full.includes('"' + endpoint + '"'));
  }
  const cache = config.headers.find(r => r.source === "/api/browser/(.*)");
  assert.ok(cache.headers.some(h => h.key === "Cache-Control" && h.value.includes("no-store")));
  assert.ok(!read("play/sw.js").includes('"/api/browser/'));
});

test("phone links, recovery guidance and password-manager fields are present", () => {
  for (const entry of ["#login","#password","#reset"]) {
    assert.ok(full.includes('"' + entry + '"'));
    assert.ok(read("support/index.html").includes("/play/" + entry));
  }
  assert.match(html, /name="newPassword"[^>]+autocomplete="new-password"/);
  assert.match(html, /name="password"[^>]+autocomplete="current-password"/);
  assert.match(html, /name="code"[^>]+autocomplete="off"/);
  assert.match(html, /Forgot password\?/);
});

test("only legacy caches reopen previously unsupported password links on upgrade", async () => {
  const origin = "https://geoswiper.com";
  const routes = ["/play/", "/play/#daily", "/play/#room=12345678", "/play/#login",
    "/play/#reset", "/play/#password", "/play/#reset-extra", "/play/?challenge#reset",
    "/support/#password", "https://example.org/play/#reset"];
  for (const prior of [null, "1", "7", "8"]) {
    const actions = [], deleted = [], listeners = {};
    const clients = {
      async matchAll() {
        return routes.map(path=>({
          url: new URL(path,origin).href,
          async navigate(target) { actions.push(target); }
        }));
      },
      async claim() { actions.push("claim"); }
    };
    let current;
    const caches = {
      async keys() {
        return ["other-cache",current,...(prior ? ["geoswiper-five-"+prior] : [])];
      },
      async delete(key) { deleted.push(key); }
    };
    const self = {location:{origin}, clients, addEventListener(name,listener){ listeners[name]=listener; }};
    current=runInNewContext(read("play/sw.js")+"\ncacheName",{self,caches,URL});
    let activation;
    listeners.activate({waitUntil(work){ activation=work; }});
    await activation;
    assert.deepEqual(deleted, prior ? ["geoswiper-five-"+prior] : []);
    assert.deepEqual(actions, prior==="1"||prior==="7"
      ? ["claim",origin+"/play/?account#reset",origin+"/play/?account#password"]
      : ["claim"]);
  }
});

test("account links land outside the game cache with strict headers and same-origin recovery routes", () => {
  const rule = config.rewrites.find(r => r.source.startsWith("/api/browser/"));
  for(const path of ["email-enroll","email-request","email-status","email-verify","email-remove"]){
    assert.ok(rule.source.includes(path));
    assert.ok(read("account/account.js").includes('"'+path+'"'));
  }
  const headers=Object.fromEntries(config.headers.find(h=>h.source==="/account/(.*)").headers.map(h=>[h.key,h.value]));
  assert.match(headers["Cache-Control"], /no-store/);
  assert.equal(headers["Referrer-Policy"],"no-referrer");
  assert.match(headers["Content-Security-Policy"],/frame-ancestors 'none'/);
  assert.ok(!read("play/sw.js").includes('"/account/'));
  assert.match(read("account/account.js"),/history\.replaceState/);
  assert.doesNotMatch(read("account/account.js"),/localStorage|sessionStorage|innerHTML/);
  assert.ok(html.includes('href="/account/#setup"'));
  assert.ok(html.includes('href="/account/"'));
});

test("guest recovery keeps the guest out of the password step and binds confirmation to the original tab", async()=>{
  const page=read("account/index.html");
  assert.match(page,/href="\/account\/#guest"/);
  assert.match(page,/name="guest"[^>]*autocomplete="off"/);
  const nodes={},calls=[];
  const field=name=>({name,value:"",closest(){return this;},focus(){}});
  const elements=Object.fromEntries(["username","guest","password","digits","newPassword","confirm","email","provider"].map(k=>[k,field(k)]));
  nodes.entry={elements,querySelectorAll:()=>Object.values(elements)};
  const get=id=>nodes[id]??=(field(id));
  const sandbox={
    document:{getElementById:get},window:{addEventListener(){}},
    location:{hash:"#guest",pathname:"/account/"},history:{replaceState(){}},
    setTimeout,clearTimeout,setInterval:()=>0,clearInterval,AbortController,
    FormData:class {
      constructor(form){return Object.values(form.elements).filter(x=>!x.disabled).map(x=>[x.name,x.value]);}
    },
    fetch:async(path,options)=>{
      calls.push([path,JSON.parse(options.body)]);
      return {ok:true,json:async()=>calls.length===1?{challenge:"browser-bound"}:{code:"reset-proof"}};
    }
  };
  await runInNewContext(read("account/account.js"),sandbox);
  const submit=()=>nodes.entry.onsubmit({preventDefault(){}});
  const visible=()=>Object.keys(elements).filter(k=>!elements[k].disabled);
  assert.deepEqual(visible(),["username","guest"]);
  elements.username.value="saved_player";
  elements.guest.value="bad";
  await submit();
  assert.equal(calls.length,0);
  elements.guest.value="Guest A1C2";
  await submit();
  assert.deepEqual(calls[0],["/api/browser/phone-request",{username:"saved_player",guest:"Guest A1C2"}]);
  assert.deepEqual(visible(),["digits"]);
  assert.match(get("title").textContent,/Open GeoSwiper/);
  elements.digits.value="12345678";
  await submit();
  assert.deepEqual(calls[1],["/api/browser/phone-confirm",{username:"saved_player",challenge:"browser-bound",digits:"12345678"}]);
  assert.deepEqual(visible(),["username","newPassword","confirm"]);
});

test("Apple web and phone callbacks stay with the original guest and sign-in request", async () => {
  const playerId="11111111-1111-4111-8111-111111111111", nonce="a".repeat(64), grant="b".repeat(64);
  for (const mode of ["save","mobile","unconfigured"]) {
    const mobile=mode==="mobile", calls=[], events={}, nodes={}, loaded=[];
    const get=id=>nodes[id]??={hidden:true};
    let options, destination;
    const context={
      AbortSignal,
      document:{
        getElementById:get,createElement:()=>({}),head:{append(script){loaded.push(script.src);script.onload();}},
        addEventListener(name,handler){events[name]=handler;}
      },
      window:{addEventListener(){}},history:{replaceState(){}},
      location:{hash:(mobile?"#mobile="+nonce:"#save="+playerId)+"&provider=apple",
        pathname:"/connect/",replace(url){destination=url;}},
      AppleID:{auth:{init(config){options=config;}}},
      async fetch(url,req) {
        const name=url.split("/").pop();
        calls.push([name,req.body && JSON.parse(req.body)]);
        const body={
          providers:{apple:mode==="unconfigured"?null:"example.web", google:"test"},
          "provider-begin":{nonce},"provider-verify":{mobile,action:"save",grant},"provider-finish":{}
        }[name];
        return {ok:true,json:async()=>body};
      }
    };
    await runInNewContext(read("connect/connect.js"),context);
    if(mode==="unconfigured"){
      assert.equal(loaded.length,0);
      assert.match(get("error").textContent,/couldn’t load/i);
      continue;
    }
    assert.equal(options.redirectURI,"https://geoswiper.com/connect/");
    assert.equal(options.state,nonce);
    assert.equal(options.nonce,nonce);
    const authorize=state=>events.AppleIDSignInOnSuccess({detail:{authorization:{state,id_token:"test-only"}}});
    authorize("different-request");
    assert.equal(calls.some(([path])=>path==="provider-verify"),false);
    authorize(nonce);
    await new Promise(done=>setImmediate(done));
    assert.equal(calls.find(([path])=>path==="provider-verify")[1].provider,"apple");
    if(mobile){
      assert.deepEqual(calls.map(([name])=>name),["providers","provider-verify"]);
      assert.equal(get("return").href,"geoswipe://signin/"+grant);
      assert.equal(destination,undefined);
    }else{
      assert.deepEqual(calls[1],["provider-begin",{action:"save",playerId}]);
      assert.deepEqual(calls.at(-1),["provider-finish",{grant,confirmDelete:false}]);
      assert.equal(destination,"/play/#player-name");
    }
  }
});

test("a saved player can keep their name or retry a rejected edit on the same profile",async()=>{
  const nodes={}, $=id=>nodes[id]??={disabled:false,hidden:false};
  const calls=[],ctx={$,player:{id:"a",name:"Map Heron",rating:791},game:null,
    panel:{open:false,close(){this.open=false;}},
    open(section){assert.equal(section,"playerName");ctx.panel.open=true;},
    identity(player){ctx.player=player;},
    async api(path,body){
      calls.push({path,...body});
      if(body.name==="Taken")throw Error("Name taken");
      return {player:{...ctx.player,name:body.name}};
    }};
  assert.ok(config.rewrites[0].source.includes("display-name"));
  runInNewContext(full.slice(full.indexOf("let nameOwner="),full.indexOf("function open(section")),ctx);
  $("editPublicName").onclick();
  assert.equal($("publicName").value,"Map Heron");
  $("keepPublicName").onclick();
  assert.equal(calls.length,0);
  $("editPublicName").onclick();
  const submit=()=>$("nameForm").onsubmit({preventDefault(){}});
  $("publicName").value="Taken";$("nameConsent").checked=true;
  await submit();
  assert.equal($("nameWarning").textContent,"Name taken");
  assert.equal(ctx.panel.open,true);
  $("publicName").value=" Sky Gull ";
  await submit();
  assert.deepEqual(calls.at(-1),{path:"display-name",name:"Sky Gull",playerId:"a",agreed:true});
  assert.equal(ctx.player.name,"Sky Gull");
  assert.equal(ctx.player.rating,791);
  assert.equal(ctx.panel.open,false);
  $("editPublicName").onclick();
  ctx.player={id:"b",name:"Other"};
  await submit();
  assert.equal(calls.length,2);
});
