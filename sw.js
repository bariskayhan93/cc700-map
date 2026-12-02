// Service worker: receives GPX files shared from other apps (Web Share Target) and keeps the app usable offline.
const APP = 'cc700-app-v70';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'js/app.js', 'js/preview_guidance.js', 'js/pb.js', 'js/geo.js', 'js/osm.js', 'js/osm_filter.js', 'js/osm_pbf.js', 'js/region.js', 'js/region_worker.js', 'js/street_gap.js', 'js/navsource.js', 'js/map_style.js', 'js/device_draw.js', 'js/map_geometry.js', 'js/map_codec.js', 'js/map_labels.js', 'js/map_order.js', 'js/map_budget.js', 'js/mapsec.js', 'js/route.js', 'js/junction_candidates.js', 'js/navigation_legacy.js', 'js/names.js', 'js/wayback.js', 'js/routing_snapshot.js', 'js/recovery_transitions.js', 'js/recovery_graph.js', 'js/wayback_tree.js', 'js/wayback_format.js', 'js/screen_proof.js', 'js/wayback_grey.js', 'js/wayback_thin.js', 'js/cc27_file.js', 'js/far_map.js', 'js/elevation_section.js', 'js/elev_band.js', 'js/wayback_embed.js', 'js/native_route.js', 'js/preview.js', 'js/ble.js', 'icons/icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(APP).then(c => c.addAll(FILES.map(path => new Request(path, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const f = (await e.request.formData()).get('gpx');
      if (f) await (await caches.open('cc700-share')).put('shared.gpx', new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'shared.gpx') } }));
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(APP).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.open(APP).then(cache => cache.match(e.request))));    // network first, cache when offline
});
