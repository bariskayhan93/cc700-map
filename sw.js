// Service worker: receives GPX files shared from other apps (Web Share Target) and keeps the app usable offline.
const APP = 'cc700-app-v84';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'js/app.js', 'js/preview_guidance.js', 'js/pb.js', 'js/geo.js', 'js/osm.js', 'js/osm_filter.js', 'js/osm_pbf.js', 'js/region.js', 'js/region_worker.js', 'js/street_gap.js', 'js/navsource.js', 'js/map_style.js', 'js/device_draw.js', 'js/map_geometry.js', 'js/map_codec.js', 'js/map_labels.js', 'js/map_order.js', 'js/map_budget.js', 'js/mapsec.js', 'js/route.js', 'js/junction_candidates.js', 'js/navigation_legacy.js', 'js/names.js', 'js/wayback.js', 'js/routing_snapshot.js', 'js/recovery_transitions.js', 'js/recovery_graph.js', 'js/wayback_tree.js', 'js/wayback_format.js', 'js/screen_proof.js', 'js/wayback_grey.js', 'js/wayback_coverage.js', 'js/wayback_thin.js', 'js/cc27_file.js', 'js/far_map.js', 'js/elevation_section.js', 'js/elev_band.js', 'js/wayback_embed.js', 'js/native_route.js', 'js/preview.js', 'js/ble.js', 'icons/icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(APP).then(c => c.addAll(FILES.map(path => new Request(path, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil((async()=>{
  for(const name of await caches.keys())
    if(/^cc700-app-v\d+$/.test(name) && name!==APP)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const f = (await e.request.formData()).get('gpx');
      if (f) await (await caches.open('cc700-share')).put('shared.gpx', new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'shared.gpx') } }));
      return Response.redirect(new URL('./?shared=1',location.href), 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // A share redirects to the cached shell with a one-shot query. Keep
  // the query in the browser so app.js consumes the shared file.
  const key = e.request.mode==='navigate' && u.href===new URL('./?shared=1',location.href).href ? './' : e.request;
  e.respondWith((async()=>{
    let response;
    try { response=await fetch(e.request); }
    catch { return (await caches.open(APP)).match(key); }
    if(response.ok && !response.redirected) {
      const copy=response.clone();
      e.waitUntil(caches.open(APP).then(cache=>cache.put(key,copy)).catch(()=>{}));
    }
    return response;
  })());
});
