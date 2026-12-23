// Scope is /play/ only. Account requests, results and ranks are network-only.
const cacheName="geoswiper-five-1";
const streets=["rouen","tokyo","simons-town","quebec-city","carquin","gaithersburg"];
const offline=[
  "/play/","/play/game.css","/play/game.js","/play/manifest.webmanifest",
  "/play/fonts/NationalPark-ExtraBold.ttf","/play/fonts/NationalPark-Medium.ttf",
  "/icon-192.png","/icon-512.png","/apple-touch-icon.png","/play/android-head.png",
  "/assets/site.css","/assets/pano.js",
  ...streets.flatMap(id=>["still","wide","2048","4096"].map(size=>"/assets/panos/"+id+"-"+size+".webp"))
];
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(offline.map(url=>new Request(url,{cache:"reload",credentials:"omit"})))));
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()) {
      if(key.startsWith("geoswiper-five-") && key!==cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request, url=new URL(request.url);
  if (request.method!=="GET" || url.origin!==self.location.origin || !offline.includes(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(url.pathname)) || fetch(request)));
});
