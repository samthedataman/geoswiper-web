// Scope is /play/ only. Account requests, results and ranks are network-only.
// The cache is named after the bytes of this file and of every file it holds,
// so a changed file always installs beside the running version. Never edit
// the name by hand: run `node tools/cache-stamp.mjs`.
const prefix="geoswiper-five-", cacheName=prefix+"de4362696927";
const streets=["rouen","tokyo","simons-town","quebec-city","carquin","gaithersburg"];
const offline=[
  "/play/","/play/full.css","/play/audio.js","/play/full.js","/play/multiplayer.js","/play/engine.mjs","/play/road.png","/play/offline.html","/play/game.css","/play/game.js","/play/manifest.webmanifest",
  "/play/fonts/NationalPark-ExtraBold.ttf","/play/fonts/NationalPark-Medium.ttf",
  "/icon-192.png","/icon-512.png","/apple-touch-icon.png","/play/android-head.png",
  "/assets/site.css","/assets/pano.js","/assets/android-offer.js","/assets/android-offer.css",
  ...streets.flatMap(id=>["still","wide","2048"].map(size=>"/assets/panos/"+id+"-"+size+".webp"))
];

// Bound concurrent requests and retry only the missing pieces. A partial
// install never replaces the last working version.
async function download(cache,url) {
  for (let attempt=0;attempt<3;attempt++) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try {
      const resource=await fetch(url,{cache:"no-cache",credentials:"omit",signal:controller.signal});
      if (!resource.ok || resource.redirected) throw new Error("Missing game file");
      await cache.put(url,resource);
      return;
    } catch(error) {
      if (attempt===2) throw error;
      await new Promise(resolve=>setTimeout(resolve,400*(attempt+1)));
    } finally {clearTimeout(timer);}
  }
}
async function preload() {
  const cache=await caches.open(cacheName);
  const queue=offline.slice();
  const worker=async()=>{while(queue.length) await download(cache,queue.shift());};
  await Promise.all(Array.from({length:4},worker));
  await self.skipWaiting();
}
self.addEventListener("install",event=>event.waitUntil(preload()));
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    const old=(await caches.keys()).filter(key=>key.startsWith(prefix) && key!==cacheName);
    // Pre-v8 pages ignored the two password links. Only reopen these exact
    // links during that upgrade. Leave current forms and game tabs intact.
    const legacy=old.length>0 && old.every(key=>/^[1-7]$/.test(key.slice(prefix.length)));
    const tabs=legacy?await self.clients.matchAll({type:"window",includeUncontrolled:true}):[];
    for(const key of old)await caches.delete(key);
    await self.clients.claim();
    for(const tab of tabs) {
      const url=new URL(tab.url);
      if(url.origin!==self.location.origin || url.pathname!=="/play/" || url.search)continue;
      if(url.hash!=="#reset" && url.hash!=="#password")continue;
      // Fetches for the new document must wait for activation to finish.
      url.search="?account";
      tab.navigate(url.href).catch(()=>{});
    }
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request, url=new URL(request.url);
  if(request.method!=="GET" || url.origin!==self.location.origin) return;
  const path=url.pathname;
  if(offline.includes(path)) {
    event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(path)) || fetch(request)));
  } else if(path.endsWith("-4096.webp") && offline.includes(path.replace("-4096.","-2048."))) {
    // Only fetch larger textures on demand. Keep drag-to-look available offline.
    event.respondWith((async()=>{
      try { const response=await fetch(request); if(response.ok) return response; } catch {}
      return (await caches.open(cacheName)).match(path.replace("-4096.","-2048."));
    })());
  }
});
