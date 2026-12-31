import test from "node:test";
import assert from "node:assert/strict";
import { understand } from "../understand.js";

const kinds = (sentence) => understand(sentence).kinds.map((kind) => kind.id);

test("the example from the brief", () => {
  const plan = understand("pharmacies near me");
  assert.deepEqual(plan.kinds.map((k) => k.id), ["pharmacy"]);
  assert.equal(plan.place, "");
  assert.equal(plan.nameWords, "");
});

test("everyday needs map to a kind of business", () => {
  assert.deepEqual(kinds("I have a toothache"), ["dentist"]);
  assert.deepEqual(kinds("where can I get a haircut?"), ["salon"]);
  assert.deepEqual(kinds("my car has a flat tyre, need help nearby"), ["garage"]);
  assert.deepEqual(kinds("leaking tap"), ["plumber"]);
  assert.deepEqual(kinds("fix my phone"), ["electronics"]);
  assert.deepEqual(kinds("blood bank near me"), ["blood"]);
  assert.deepEqual(kinds("restaurants and cafes"), ["restaurant", "cafe"]);
});

test("distance, place and 24 hours are read from one sentence", () => {
  const plan = understand("24 hour pharmacy within 3 km of Charminar, Hyderabad");
  assert.deepEqual(plan.kinds.map((k) => k.id), ["pharmacy"]);
  assert.equal(plan.radius, 3000);
  assert.equal(plan.allDay, true);
  assert.equal(plan.place, "charminar, hyderabad");
});

test("distance after the place", () => {
  const plan = understand("ATMs in Banjara Hills within 500 m");
  assert.equal(plan.place, "banjara hills");
  assert.equal(plan.radius, 500);
});

test("near me is not a place, even with a real place after it", () => {
  assert.equal(understand("gym near my office").place, "");
  assert.equal(understand("chemist near me in Adelaide").place, "adelaide");
});

test("very large distances are capped", () => {
  assert.equal(understand("hospital within 500 km").radius, 25000);
});

test("words the data can't answer are reported, not silently used", () => {
  const plan = understand("best cheap restaurant open now");
  assert.deepEqual(plan.kinds.map((k) => k.id), ["restaurant"]);
  assert.deepEqual(plan.ignored.sort(), ["best", "cheap", "open now"]);
});

test("a business name is kept", () => {
  assert.equal(understand("Apollo pharmacy near me").nameWords, "apollo");
  const plan = understand("Paradise");
  assert.deepEqual(plan.kinds, []);
  assert.equal(plan.nameWords, "paradise");
});

test("an empty request gives an empty plan", () => {
  const plan = understand("find something near me please");
  assert.deepEqual(plan.kinds, []);
  assert.equal(plan.nameWords, "");
});
