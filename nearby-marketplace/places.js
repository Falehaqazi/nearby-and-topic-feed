// Talks to the outside services: Nominatim (place name to coordinates) and
// Overpass (businesses around a point). Both use OpenStreetMap data.

const RESULT_LIMIT = 400;               // most rows we ask a server for
const CACHE_HOURS = 6;                  // the map data itself changes about once a day
const REST_AFTER_BUSY_MS = 5 * 60000;   // leave a server alone after it says it is busy
const REST_AFTER_ERROR_MS = 30000;      // shorter rest after a timeout or a network error
const TIMEOUT_MS = 20000;

// ---------- small helpers ----------

export function distanceInMetres(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

function remember(key, value) {
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), value })); } catch { /* storage is full or off: carry on without a cache */ }
}

function recall(key, maxAgeMs) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return saved && Date.now() - saved.at < maxAgeMs ? saved : null;
  } catch { return null; }
}

// fetch() with a time limit. "signal" lets the page cancel an old search.
async function fetchWithLimit(url, options, signal) {
  const signals = [AbortSignal.timeout(TIMEOUT_MS)];
  if (signal) signals.push(signal);
  return fetch(url, { ...options, signal: AbortSignal.any(signals) });
}

// ---------- place name to coordinates ----------

let lastPlaceCall = 0;

export async function findPlace(name, near, config, signal) {
  const key = `place:${name.toLowerCase()}`;
  const saved = recall(key, 30 * 24 * 3600000);
  if (saved) return saved.value;

  // Nominatim allows at most one request a second.
  const wait = lastPlaceCall + config.placeFinder.secondsBetweenCalls * 1000 - Date.now();
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastPlaceCall = Date.now();

  const params = new URLSearchParams({ q: name, format: "jsonv2", limit: "1", "accept-language": "en" });
  // Prefer a match near where the person already is, so "MG Road" means the one in their city.
  if (near) params.set("viewbox", [near.lon - 0.5, near.lat + 0.5, near.lon + 0.5, near.lat - 0.5].join(","));

  let response;
  try {
    response = await fetchWithLimit(`${config.placeFinder.url}?${params}`, {}, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("The place finder did not answer. Click the map to set your location instead.");
  }
  if (!response.ok) throw new Error("The place finder is refusing requests right now. Click the map to set your location instead.");
  const [match] = await response.json();
  if (!match) throw new Error(`I couldn't find "${name}". Try adding the city, or click the map.`);

  const place = { lat: Number(match.lat), lon: Number(match.lon), label: shortLabel(match.display_name) };
  remember(key, place);
  return place;
}

// "Hitech City, Kondapur, Ward 116, ..., India" is too long for a small screen.
function shortLabel(displayName) {
  const parts = displayName.split(", ").filter((part) => !/^[\d -]+$/.test(part)); // drop postcodes
  return parts.length <= 4 ? parts.join(", ") : [...parts.slice(0, 2), ...parts.slice(-2)].join(", ");
}

// ---------- businesses around a point ----------

// Overpass wants the name as a pattern, so special characters must be escaped.
function escapeForPattern(text) {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

// What counts as a business or service on the map.
const BUSINESS_TAGS = ["amenity", "shop", "office", "craft", "healthcare", "leisure", "tourism"];

export function buildQuery(plan, center, radius) {
  // Three decimals is about 100 metres: close enough to search with, and the
  // server never learns exactly where the person is standing.
  const around = `(around:${radius},${center.lat.toFixed(3)},${center.lon.toFixed(3)})`;
  const collect = (filters) => filters.map((filter) => `nwr${around}${filter};`).join("");
  const start = "[out:json][timeout:15];", end = `out center ${RESULT_LIMIT};`;

  if (plan.kinds.length) return `${start}(${collect(plan.kinds.flatMap((kind) => kind.tags))});${end}`;

  // No known kind of business, so look for the words in the name. Order matters:
  // asking for the name first made the server time out. Collecting the businesses
  // in the area first (set "a") and then checking their names takes a few seconds.
  const businesses = collect(BUSINESS_TAGS.map((tag) => `["${tag}"]`));
  return `${start}(${businesses})->.a;nwr.a["name"~"${escapeForPattern(plan.nameWords)}",i];${end}`;
}

function covers(server, center) {
  return server.south === undefined ||
    (center.lat >= server.south && center.lat <= server.north && center.lon >= server.west && center.lon <= server.east);
}

async function askServer(server, query, signal) {
  const response = await fetchWithLimit(server.url, { method: "POST", body: new URLSearchParams({ data: query }) }, signal);
  if (!response.ok) throw Object.assign(new Error(`${server.name} answered ${response.status}`), { busy: true });
  let data;
  try { data = await response.json(); } catch { throw Object.assign(new Error(`${server.name} sent an error page`), { busy: true }); }
  // Overpass can say "200 OK" and still have failed half way. The only sign is this remark.
  if (data.remark && /error/i.test(data.remark)) throw Object.assign(new Error(data.remark), { busy: true });
  return data.elements;
}

// Try each server that covers the area, once. A server that fails is left alone for a while,
// because the free servers block people who keep asking straight after a refusal.
export async function askAnyServer(query, center, config, signal) {
  const usable = config.businessServers.filter((server) => covers(server, center));
  for (const server of usable) {
    const rest = recall(`rest:${server.name}`, REST_AFTER_BUSY_MS);
    if (rest && Date.now() < rest.value) continue;
    try {
      return { elements: await askServer(server, query, signal), server: server.name };
    } catch (error) {
      if (signal?.aborted) throw error;
      console.warn("Map server skipped:", error.message);
      remember(`rest:${server.name}`, Date.now() + (error.busy ? REST_AFTER_BUSY_MS : REST_AFTER_ERROR_MS));
    }
  }
  throw Object.assign(new Error("The free map servers are busy right now."), { allBusy: true });
}

// One raw map entry to the few fields the page shows.
export function toBusiness(element, plan) {
  const tags = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (lat === undefined) return null;
  const type = (tags.shop || tags.craft || tags.healthcare || tags.amenity || tags.office || tags.tourism || tags.leisure || "place").replace(/_/g, " ");
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return {
    id: `${element.type}/${element.id}`,
    name: tags["name:en"] || tags.name || tags.brand || tags.operator || `${plan.kinds[0]?.label || type} (no name on the map)`,
    type,
    lat, lon,
    address: tags["addr:full"] || [street, tags["addr:suburb"], tags["addr:city"], tags["addr:postcode"]].filter(Boolean).join(", "),
    phone: (tags.phone || tags["contact:phone"] || tags["contact:mobile"] || "").split(";")[0].trim(),
    website: tags.website || tags["contact:website"] || "",
    hours: tags.opening_hours || "",
  };
}

// The same shop is sometimes on the map twice: as a point and as a building.
export function removeDoubles(list) {
  const details = (b) => [b.address, b.phone, b.website, b.hours].filter(Boolean).length;
  const kept = [];
  for (const item of list) {
    const twin = kept.findIndex((other) => other.name === item.name && distanceInMetres(other, item) < 60);
    if (twin === -1) kept.push(item);
    else if (details(item) > details(kept[twin])) kept[twin] = item;
  }
  return kept;
}

// Start close and widen only when there is little to show. This keeps each request small.
export function radiusSteps(asked) {
  const largest = asked || 5000;
  return [1500, 5000].filter((step) => step < largest).concat(largest);
}

export async function findBusinesses(plan, center, config, { signal, fresh = false } = {}) {
  const key = `search:${plan.nameWords}:${plan.allDay}:${plan.radius}:${buildQuery(plan, center, 0)}`;
  let answer = !fresh && recall(key, CACHE_HOURS * 3600000);
  const fromCache = Boolean(answer);
  let stale = false;

  if (!answer) {
    try {
      const value = await searchOutwards(plan, center, config, signal);
      remember(key, value);
      answer = { at: Date.now(), value };
    } catch (error) {
      // Everything is busy: an older answer to the same search is better than nothing, if we say how old it is.
      answer = error.allBusy && recall(key, 30 * 24 * 3600000);
      if (!answer) throw error;
      stale = true;
    }
  }

  // Distances are worked out here, on the page, from the exact position.
  const businesses = answer.value.businesses
    .map((b) => ({ ...b, distance: distanceInMetres(center, b) }))
    .filter((b) => b.distance <= answer.value.radius) // a large building can touch the circle with its middle outside
    .sort((a, b) => a.distance - b.distance);
  return { ...answer.value, businesses, at: answer.at, fromCache, stale };
}

// "24/7" is the usual way to write it on the map, and "00:00-24:00" means the same.
export const isAllDay = (hours) => /^(24\/7|(mo-su,? ?)?00:00-(24:00|23:59))$/i.test(hours.trim());

async function searchOutwards(plan, center, config, signal) {
  const named = (list) => list.filter((b) => b.name.toLowerCase().includes(plan.nameWords));
  const wantsName = plan.kinds.length > 0 && plan.nameWords !== "";
  let elements = [], businesses = [], server = "", radius = 0;

  for (const step of plan.widened ? [plan.radius] : radiusSteps(plan.radius)) {
    try {
      ({ elements, server } = await askAnyServer(buildQuery(plan, center, step), center, config, signal));
      radius = step;
    } catch (error) {
      if (error.allBusy && elements.length) break; // the closer search worked, so show that
      throw error;
    }
    businesses = removeDoubles(elements.map((element) => toBusiness(element, plan)).filter(Boolean))
      .filter((b) => distanceInMetres(center, b) <= step);
    const wanted = wantsName ? named(businesses) : businesses;
    if (plan.allDay ? wanted.some((b) => isAllDay(b.hours)) : wanted.length >= (wantsName ? 1 : 10)) break; // enough to show
  }

  // "apollo pharmacy": if any pharmacy nearby is called Apollo, show those only.
  const nameMatched = wantsName && named(businesses).length > 0;
  if (nameMatched) businesses = named(businesses);

  // "24 hour pharmacy": most places have no hours on the map. If none is listed as open 24 hours,
  // show the ones with no hours, and the page says they still need a check.
  let hoursUnknown = false;
  if (plan.allDay) {
    const open = businesses.filter((b) => isAllDay(b.hours));
    hoursUnknown = open.length === 0;
    businesses = hoursUnknown ? businesses.filter((b) => !b.hours) : open;
  }
  return { businesses, radius, server, nameMatched, hoursUnknown, capped: elements.length >= RESULT_LIMIT };
}
