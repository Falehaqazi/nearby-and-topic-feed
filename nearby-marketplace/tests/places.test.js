import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { understand } from "../understand.js";
import { buildQuery, distanceInMetres, findBusinesses, findPlace, isAllDay, radiusSteps, removeDoubles } from "../places.js";

// Everything here is made up. These tests never call the real services.
const HERE = { lat: 17.4435, lon: 78.3772 };
const CONFIG = {
  placeFinder: { url: "https://finder.test/search", secondsBetweenCalls: 0 },
  businessServers: [
    { name: "first", url: "https://first.test" },
    { name: "second", url: "https://second.test", south: -10, north: 55, west: 60, east: 150 },
  ],
};
const shops = (count) => Array.from({ length: count }, (_, i) => ({
  type: "node", id: i + 1, lat: 17.4435 + i * 0.001, lon: 78.3772, tags: { amenity: "pharmacy", name: `Test Pharmacy ${i + 1}` },
}));
const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

let calls;
function serve(answers) {
  calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body?.toString() });
    const answer = Object.entries(answers).find(([start]) => String(url).startsWith(start))[1];
    return typeof answer === "function" ? answer(calls.length) : answer;
  };
}

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  console.warn = () => {};
});

test("distance is right for a known pair (Delhi to Hyderabad is about 1,250 km)", () => {
  const metres = distanceInMetres({ lat: 28.6139, lon: 77.209 }, { lat: 17.385, lon: 78.4867 });
  assert.ok(metres > 1230000 && metres < 1280000, String(metres));
});

test("the search starts close and widens", () => {
  assert.deepEqual(radiusSteps(null), [1500, 5000]);
  assert.deepEqual(radiusSteps(500), [500]);
  assert.deepEqual(radiusSteps(10000), [1500, 5000, 10000]);
});

test("the location sent out is rounded to about 100 metres", () => {
  const query = buildQuery(understand("pharmacy"), { lat: 17.4435678, lon: 78.3772345 }, 1500);
  assert.match(query, /around:1500,17\.444,78\.377/);
});

test("quotes and pattern characters in a name can't break the query", () => {
  const query = buildQuery(understand('ab"c.d*'), HERE, 1500);
  assert.ok(query.includes('"ab\\"c\\\\.d\\\\*"'), query);
});

test("results come back nearest first, with distances", async () => {
  serve({ "https://first": () => reply({ elements: shops(12).reverse() }) });
  const answer = await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  assert.equal(answer.businesses.length, 12);
  assert.equal(answer.businesses[0].name, "Test Pharmacy 1");
  assert.equal(answer.radius, 1500);
  assert.equal(calls.length, 1);
});

test("a place whose middle is outside the distance is left out", async () => {
  const far = { type: "way", id: 99, center: { lat: HERE.lat + 0.02, lon: HERE.lon }, tags: { amenity: "pharmacy", name: "Too far" } }; // about 2.2 km
  serve({ "https://first": () => reply({ elements: [...shops(12), far] }) });
  const answer = await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  assert.equal(answer.businesses.length, 12);
});

test("a busy server is skipped, and is not asked again on the next search", async () => {
  serve({ "https://first": () => reply("slow down", 429), "https://second": () => reply({ elements: shops(12) }) });
  const answer = await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  assert.equal(answer.server, "second");
  await findBusinesses(understand("atm"), HERE, CONFIG);
  assert.equal(calls.filter((call) => call.url.startsWith("https://first")).length, 1);
});

test("an error hidden inside a 200 answer counts as a failure", async () => {
  serve({ "https://first": () => reply({ elements: [], remark: "runtime error: Query timed out" }), "https://second": () => reply({ elements: shops(12) }) });
  assert.equal((await findBusinesses(understand("pharmacy"), HERE, CONFIG)).server, "second");
});

test("an HTML error page counts as a failure", async () => {
  serve({ "https://first": () => reply("<html>blocked</html>"), "https://second": () => reply({ elements: shops(12) }) });
  assert.equal((await findBusinesses(understand("pharmacy"), HERE, CONFIG)).server, "second");
});

test("a server is not asked about an area it doesn't hold", async () => {
  serve({ "https://first": () => reply("", 504), "https://second": () => reply({ elements: shops(12) }) });
  await assert.rejects(findBusinesses(understand("pharmacy"), { lat: 51.5, lon: -0.12 }, CONFIG), /busy/);
  assert.equal(calls.length, 1);
});

test("the same search is answered from the cache", async () => {
  serve({ "https://first": () => reply({ elements: shops(12) }) });
  await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  const second = await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  assert.equal(second.fromCache, true);
  assert.equal(calls.length, 1);
});

test("a brand search and a general search don't share a cached answer", async () => {
  const mixed = [...shops(11), { type: "node", id: 99, lat: 17.444, lon: 78.377, tags: { amenity: "pharmacy", name: "Madeup Medicos" } }];
  serve({ "https://first": () => reply({ elements: mixed }) });
  assert.equal((await findBusinesses(understand("pharmacy"), HERE, CONFIG)).businesses.length, 12);
  const brand = await findBusinesses(understand("madeup pharmacy"), HERE, CONFIG);
  assert.deepEqual(brand.businesses.map((b) => b.name), ["Madeup Medicos"]);
});

test("a brand search keeps widening until the brand is found", async () => {
  const far = { type: "node", id: 99, lat: 17.47, lon: 78.377, tags: { amenity: "pharmacy", name: "Madeup Medicos" } };
  serve({ "https://first": (n) => reply({ elements: n === 1 ? shops(12) : [...shops(12), far] }) });
  const answer = await findBusinesses(understand("madeup pharmacy"), HERE, CONFIG);
  assert.equal(answer.radius, 5000);
  assert.deepEqual(answer.businesses.map((b) => b.name), ["Madeup Medicos"]);
});

test("when all servers are busy, an old answer is shown and marked as old", async () => {
  serve({ "https://first": () => reply({ elements: shops(12) }) });
  await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  serve({ "https://first": () => reply("", 429), "https://second": () => reply("", 429) });
  const answer = await findBusinesses(understand("pharmacy"), HERE, CONFIG, { fresh: true });
  assert.equal(answer.stale, true);
  assert.equal(answer.businesses.length, 12);
});

test("if only the wider search fails, the closer results are kept", async () => {
  serve({ "https://first": (n) => (n === 1 ? reply({ elements: shops(3) }) : reply("", 504)), "https://second": () => reply("", 504) });
  const answer = await findBusinesses(understand("pharmacy"), HERE, CONFIG);
  assert.equal(answer.businesses.length, 3);
  assert.equal(answer.radius, 1500);
});

test("the same shop mapped twice is shown once, keeping the fuller entry", () => {
  const twice = [{ name: "A", lat: 17, lon: 78, phone: "" }, { name: "A", lat: 17.0002, lon: 78, phone: "123" }];
  assert.deepEqual(removeDoubles(twice).map((b) => b.phone), ["123"]);
});

test("a place is looked up once and then remembered", async () => {
  serve({ "https://finder": () => reply([{ lat: "17.36", lon: "78.47", display_name: "Charminar, Hyderabad, Telangana, India" }]) });
  await findPlace("Charminar", null, CONFIG);
  const again = await findPlace("charminar", null, CONFIG);
  assert.equal(again.lat, 17.36);
  assert.equal(calls.length, 1);
});

test("an unknown place gives a helpful message", async () => {
  serve({ "https://finder": () => reply([]) });
  await assert.rejects(findPlace("Zzzz", null, CONFIG), /couldn't find "Zzzz"/);
});

const pharmacy = (id, hours) => ({ type: "node", id, lat: HERE.lat + id / 1000, lon: HERE.lon, tags: { amenity: "pharmacy", name: `Shop ${id}`, ...(hours && { opening_hours: hours }) } });

test("24 hours: only the places listed as open all day are shown when there are some", async () => {
  serve({ "https://first": () => reply({ elements: [pharmacy(1), pharmacy(2, "24/7"), pharmacy(3, "Mo-Su 09:00-21:00")] }) });
  const answer = await findBusinesses(understand("24 hour pharmacy"), HERE, CONFIG);
  assert.deepEqual(answer.businesses.map((b) => b.name), ["Shop 2"]);
  assert.equal(answer.hoursUnknown, false);
});

test("24 hours: with none listed, places without hours are shown and marked, and places that close are not", async () => {
  serve({ "https://first": () => reply({ elements: [pharmacy(1), pharmacy(3, "Mo-Su 09:00-21:00")] }) });
  const answer = await findBusinesses(understand("24 hour pharmacy within 3 km"), HERE, CONFIG);
  assert.deepEqual(answer.businesses.map((b) => b.name), ["Shop 1"]);
  assert.equal(answer.hoursUnknown, true);
  assert.equal(answer.radius, 3000);
});

test("both ways of writing 24 hours on the map are understood", () => {
  for (const hours of ["24/7", "Mo-Su 00:00-24:00", "00:00-23:59"]) assert.ok(isAllDay(hours), hours);
  for (const hours of ["", "Mo-Fr 00:00-24:00", "Mo-Su 09:00-21:00"]) assert.ok(!isAllDay(hours), hours);
});
