// The OpenStreetMap data the page uses, in one place (2 Dec): the two Overpass queries of a cell (js/osm.js) and the
// region converter (js/osm_pbf.js) take their tags from here, so both give the same elements.
// The cell grid of the map data (degrees) and the context around a map cell (~400 m).
export const DLAT = 0.05, DLON = 0.08, MARGIN = 0.004;
export const HIGHWAY = 'motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|road|service|track|cycleway|path|footway|pedestrian|bridleway';
export const WATER_LU = 'reservoir|basin';   // water areas tagged as land use (1 Dec)
export const BUILT = 'residential|commercial|retail|industrial|garages|railway|construction';
export const GREEN_LU = 'forest|grass|meadow|recreation_ground|village_green|allotments|cemetery|orchard|vineyard|greenfield', GREEN_LEI = 'park|garden|playground|pitch|golf_course|nature_reserve', GREEN_NAT = 'wood|scrub|grassland|heath|wetland';
export const WATERWAY = 'dock|riverbank|river|canal|stream', RAILWAY = 'rail|tram|light_rail';
// POIs of the node cells: [tag, value, type]. The type is a key of LANDMARK_TEXT (the three landmark types of cc27) or of
// SUPPLY_TEXT (the conveniences of a ride, 28 Nov) in js/map_labels.js. Churches: christian, as cc27.
export const POIS = [['amenity', 'drinking_water', 'water'], ['shop', 'supermarket', 'supermarket'],
  ['amenity', 'pharmacy', 'pharmacy'], ['shop', 'bakery', 'bakery'], ['shop', 'bicycle', 'bike'], ['amenity', 'bicycle_repair_station', 'repair'],
  ['amenity', 'toilets', 'wc'], ['amenity', 'atm', 'atm'], ['railway', 'station', 'station'], ['tourism', 'viewpoint', 'view'],
  ['amenity', 'fuel', 'fuel'], ['amenity', 'hospital', 'hospital']];
export const ACCESS_KEY = k => /^(barrier|access|vehicle|bicycle)$/.test(k) || /^(access|vehicle|bicycle):/.test(k) || k.includes('conditional') || /^(day|hour|date)_(on|off)$/.test(k);
export const ACCESS_KEY_RE = '^(barrier|access|vehicle|bicycle)$|^(access|vehicle|bicycle):|conditional|^(day|hour|date)_(on|off)$';

// The same selections as predicates on a tag object (Overpass: case-sensitive, the whole value).
const is = (s, tail = '') => { const re = new RegExp('^(' + s + ')' + tail + '$'); return v => v !== undefined && re.test(v); };
const highway = is(HIGHWAY, '(_link)?'), built = is(BUILT), waterLu = is(WATER_LU),
  greenLu = is(GREEN_LU), greenLei = is(GREEN_LEI), greenNat = is(GREEN_NAT), waterway = is(WATERWAY), railway = is(RAILWAY);
const area = t => built(t.landuse) || t.natural === 'water' || waterLu(t.landuse) || greenLu(t.landuse) || greenLei(t.leisure) || greenNat(t.natural);
export const mapWay = t => highway(t.highway) || area(t) || waterway(t.waterway) || railway(t.railway);   // way[...] of the map query
export const mapRel = area;                                                                                  // rel[...] of the map query
export const poi = t => (t.amenity === 'place_of_worship' && t.religion === 'christian') || POIS.some(([k, v]) => t[k] === v);   // nwr[...]
export const nodeOnly = t => t.highway === 'traffic_signals' || t.railway === 'tram_stop' || (t.public_transport === 'stop_position' && t.tram === 'yes') ||
  Object.keys(t).some(ACCESS_KEY);                                                                           // node[...] of the nodes query
export const steps = t => t.highway === 'steps';
