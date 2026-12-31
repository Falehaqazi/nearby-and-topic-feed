// Connects the page to understand.js (what was asked) and places.js (the live data).

import { understand } from "./understand.js";
import { findPlace, findBusinesses, distanceInMetres, isAllDay } from "./places.js";

const $ = (id) => document.getElementById(id);
const QUICK = ["Pharmacy", "Hospital", "Groceries", "Restaurant", "ATM", "Petrol", "Mechanic", "Hardware"];
const MY_LOCATION = "My current location";
const MOVED_ENOUGH_M = 300; // search again once a person on the move is this far from the last search

const config = await (await fetch("config.json", { cache: "no-cache" })).json();
let here = null;       // { lat, lon, label }
let running = null;    // lets us cancel a search when a newer one starts
let watching = null;   // the browser's GPS watch, when it is on

// ---------- the main step: read the boxes, search, show ----------

async function search({ fresh = false, radius = null } = {}) {
  const sentence = $("search").value.trim();
  if (!sentence) return say(here ? "Now tell me what you need." : "Set your location, then search.");

  running?.abort();
  const mine = (running = new AbortController());
  const plan = understand(sentence);
  if (radius) Object.assign(plan, { radius, widened: true }); // the "Try 15 km" button
  explain(plan);
  if (!plan.kinds.length && !plan.nameWords) {
    show([]);
    return say("I couldn't tell what you need. Try one thing, like \"dentist\" or \"laptop repair\".");
  }

  try {
    if (plan.place) {
      say(`Finding ${plan.place}…`);
      const place = await findPlace(plan.place, here, config, mine.signal);
      stopGps();
      moveTo(place);
    }
    if (!here) {
      say("Asking your browser where you are…");
      await useGps();
    }
    if (mine.signal.aborted) return;
    say("Searching…");
    const answer = await findBusinesses(plan, here, config, { signal: mine.signal, fresh });
    if (mine.signal.aborted) return;
    show(answer.businesses);
    summarise(answer, plan);
    saveInAddressBar(sentence);
  } catch (error) {
    if (mine.signal.aborted) return; // a newer search has taken over
    show([]);
    say(error.message, error.allBusy ? { label: "Try again", run: () => search({ fresh: true }) } : null, true);
  }
}

// Tell the person how the sentence was read, so a wrong guess is easy to spot.
function explain(plan) {
  const parts = [];
  if (plan.kinds.length) parts.push(plan.kinds.map((kind) => kind.label).join(" or "));
  if (!plan.kinds.length && plan.nameWords) parts.push(`businesses with "${plan.nameWords}" in the name`);
  if (plan.allDay) parts.push("open 24 hours");
  if (plan.radius) parts.push(`within ${metres(plan.radius)}`);
  let text = parts.length ? `Looking for: ${parts.join(", ")}.` : "";
  if (plan.ignored.length) text += ` This data has no ratings, prices or live opening status, so I left out "${plan.ignored.join('", "')}".`;
  $("understood").textContent = text;
}

function summarise(answer, plan) {
  const count = answer.businesses.length;
  const time = new Date(answer.at).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });
  const again = { label: "Refresh", run: () => search({ fresh: true }) };
  if (!count) {
    const wider = Math.min(answer.radius * 3, 25000);
    const canWiden = wider > answer.radius;
    return say(`Nothing ${plan.allDay ? "listed as open 24 hours" : "on the map"} within ${metres(answer.radius)}. It may exist but not be listed yet.`,
      canWiden ? { label: `Try ${metres(wider)}`, run: () => search({ radius: wider }) } : again);
  }
  let text = "";
  if (answer.hoursUnknown) text += "None of these is listed as open 24 hours. Their hours aren't on the map, so call or check before you go. ";
  text += `${answer.capped ? "At least " : ""}${count} within ${metres(answer.radius)}, nearest first. `;
  if (answer.nameMatched) text += `Only those with "${plan.nameWords}" in the name. `;
  else if (plan.kinds.length && plan.nameWords) text += `None has "${plan.nameWords}" in the name. `;
  text += answer.stale ? `The map servers are busy, so this is a saved answer from ${time}.` : `OpenStreetMap, fetched ${time}.`;
  if (answer.capped) text += " There may be closer ones, so try a smaller distance.";
  say(text, again);
}

// ---------- location ----------

function moveTo(place) {
  here = place;
  $("location").value = place.label;
  drawHere();
}

function useGps() {
  return new Promise((resolve, reject) => {
    const refused = () => reject(new Error("Your browser didn't share a location. Type your area above, or click the map."));
    if (!navigator.geolocation) return refused();
    let first = true;
    stopGps();
    watching = navigator.geolocation.watchPosition((position) => {
      const now = { lat: position.coords.latitude, lon: position.coords.longitude, label: MY_LOCATION };
      if (first) {
        first = false;
        moveTo(now);
        resolve();
      } else if (distanceInMetres(here, now) > MOVED_ENOUGH_M) {
        moveTo(now);
        search(); // the person has moved, so the list is refreshed for them
      }
    }, () => { if (first) { stopGps(); refused(); } }, { timeout: 10000, maximumAge: 60000 });
  });
}

function stopGps() {
  if (watching !== null) navigator.geolocation.clearWatch(watching);
  watching = null;
}

// ---------- drawing ----------

function say(text, action, isError = false) {
  const status = $("status");
  status.textContent = text;
  status.classList.toggle("error", isError);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link";
    button.textContent = action.label;
    button.onclick = action.run;
    status.append(" ", button);
  }
}

function metres(value) {
  return value < 1000 ? `${value} m` : `${Number((value / 1000).toFixed(1))} km`;
}

// textContent is used everywhere below. Map entries are written by strangers,
// so they must never be able to add HTML or scripts to this page.
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(text, href) {
  const node = element("a", text);
  node.href = href;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
  return node;
}

function show(businesses) {
  $("results").replaceChildren(...businesses.slice(0, 50).map((b) => {
    const item = element("li");
    item.append(element("h2", b.name), element("p", `${metres(b.distance)} away · ${b.type}`, "kind"));
    if (b.address) item.append(element("p", b.address));
    if (b.hours) item.append(element("p", isAllDay(b.hours) ? "Open 24 hours, says the map" : `Hours on the map: ${b.hours}`));
    const actions = element("p", "", "actions");
    if (b.phone) actions.append(link(`Call ${b.phone}`, `tel:${b.phone.replace(/[^\d+]/g, "")}`));
    if (/^https?:\/\//i.test(b.website)) actions.append(link("Website", b.website));
    actions.append(link("Directions", `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lon}`));
    actions.append(link("Fix this listing", `https://www.openstreetmap.org/${b.id}`));
    item.append(actions);
    item.onmouseenter = () => highlight(b);
    return item;
  }));
  drawPins(businesses.slice(0, 50));
}

// ---------- map ----------
// The list works without the map, so a map failure must not stop the search.

let map = null, hereDot = null, pins = [];
try {
  map = L.map("map").setView([22, 79], 4);
  L.tileLayer(config.mapTiles, {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, place search by Nominatim',
  }).addTo(map);
  map.on("click", ({ latlng }) => {
    stopGps();
    moveTo({ lat: latlng.lat, lon: latlng.lng, label: `Point on the map (${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)})` });
    dropPlaceFromSearch();
    search();
  });
} catch (error) {
  console.warn("The map could not start:", error.message);
  $("map").textContent = "The map can't be shown in this browser, but the list still works.";
}

function dot(place, color, size) {
  return L.circleMarker([place.lat, place.lon], { radius: size, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1, bubblingMouseEvents: false });
}

function drawHere() {
  if (!map) return;
  hereDot?.remove();
  hereDot = dot(here, "#1d4ed8", 10).bindPopup(element("span", "You are searching from here")).addTo(map);
  map.setView([here.lat, here.lon], Math.max(map.getZoom(), 14));
}

function drawPins(businesses) {
  if (!map) return;
  pins.forEach((pin) => pin.marker.remove());
  pins = businesses.map((b) => {
    // A popup given plain text would read it as HTML, so it gets an element instead.
    const marker = dot(b, "#0f766e", 8).bindPopup(element("span", `${b.name}, ${metres(b.distance)} away`)).addTo(map);
    return { id: b.id, marker };
  });
  if (businesses.length && here) {
    map.fitBounds([[here.lat, here.lon], ...businesses.map((b) => [b.lat, b.lon])], { padding: [40, 40], maxZoom: 16 });
  }
}

function highlight(business) {
  pins.forEach((pin) => pin.marker.setStyle({ fillColor: pin.id === business.id ? "#d97706" : "#0f766e" }));
}

// ---------- page events ----------

// Once the location is changed by hand, an older "in Hyderabad" in the search box must not win.
function dropPlaceFromSearch() {
  const place = understand($("search").value).place;
  if (!place) return;
  const escaped = place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const phrase = new RegExp(`\\s*\\b(in|near|around|at|of|from|close to|next to)\\s+(the\\s+)?${escaped}`, "i");
  $("search").value = $("search").value.replace(phrase, "").trim();
}

function saveInAddressBar(sentence) {
  const params = new URLSearchParams({ q: sentence, lat: here.lat.toFixed(4), lon: here.lon.toFixed(4) });
  if (here.label !== MY_LOCATION) params.set("place", here.label);
  history.replaceState(null, "", `?${params}`);
}

$("search-form").onsubmit = (event) => { event.preventDefault(); search(); };

$("location-form").onsubmit = async (event) => {
  event.preventDefault();
  const name = $("location").value.trim();
  if (!name) return say("Type your area and city first.");
  say(`Finding ${name}…`);
  try {
    stopGps();
    moveTo(await findPlace(name, here, config));
    dropPlaceFromSearch();
    search();
  } catch (error) { say(error.message, null, true); }
};

$("use-gps").onclick = async () => {
  say("Asking your browser where you are…");
  try {
    await useGps();
    dropPlaceFromSearch();
    search();
  } catch (error) { say(error.message, null, true); }
};

$("chips").append(...QUICK.map((name) => {
  const chip = element("button", name);
  chip.type = "button";
  chip.onclick = () => { $("search").value = name; search(); };
  return chip;
}));

// Open a shared link with the same search.
const shared = new URLSearchParams(location.search);
if (shared.get("lat") && shared.get("lon") && Number.isFinite(shared.get("lat") * shared.get("lon"))) {
  moveTo({ lat: Number(shared.get("lat")), lon: Number(shared.get("lon")), label: shared.get("place") || "Shared location" });
}
if (shared.get("q")) { $("search").value = shared.get("q"); search(); }
