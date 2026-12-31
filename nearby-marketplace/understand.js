// Turns what the person typed into a search plan.
// No AI model and no network call: just a word list and a few patterns,
// so the same sentence always gives the same plan and it is easy to test.

// Each kind of business: the label we show, the words people use for it,
// and the OpenStreetMap tags that mark it on the map.
export const KINDS = [
  { id: "pharmacy", label: "Pharmacy", words: ["pharmacy", "pharmacies", "chemist", "medical store", "medical shop", "medicine", "drugstore"], tags: ['["amenity"="pharmacy"]', '["shop"="chemist"]'] },
  { id: "hospital", label: "Hospital", words: ["hospital", "emergency room", "accident"], tags: ['["amenity"="hospital"]'] },
  { id: "doctor", label: "Doctor or clinic", words: ["doctor", "clinic", "fever", "physician", "paediatrician", "pediatrician"], tags: ['["amenity"~"^(clinic|doctors)$"]'] },
  { id: "dentist", label: "Dentist", words: ["dentist", "dental", "toothache", "tooth pain", "root canal"], tags: ['["amenity"="dentist"]', '["healthcare"="dentist"]'] },
  { id: "lab", label: "Diagnostic lab", words: ["blood test", "diagnostic", "pathology", "medical lab"], tags: ['["healthcare"="laboratory"]'] },
  { id: "blood", label: "Blood bank", words: ["blood bank", "donate blood"], tags: ['["healthcare"~"^(blood_bank|blood_donation)$"]', '["amenity"="blood_bank"]'] },
  { id: "optician", label: "Optician", words: ["optician", "spectacles", "eyeglasses", "glasses"], tags: ['["shop"="optician"]'] },
  { id: "vet", label: "Vet", words: ["vet", "veterinary", "animal hospital", "sick dog", "sick cat"], tags: ['["amenity"="veterinary"]'] },
  { id: "restaurant", label: "Restaurant", words: ["restaurant", "food", "lunch", "dinner", "eat", "hungry", "biryani", "fast food"], tags: ['["amenity"~"^(restaurant|fast_food)$"]'] },
  { id: "cafe", label: "Cafe", words: ["cafe", "coffee", "tea shop"], tags: ['["amenity"="cafe"]'] },
  { id: "bakery", label: "Bakery", words: ["bakery", "bakeries", "birthday cake", "cake", "bread"], tags: ['["shop"~"^(bakery|pastry)$"]'] },
  { id: "grocery", label: "Groceries", words: ["grocery", "groceries", "supermarket", "kirana", "vegetables", "milk"], tags: ['["shop"~"^(supermarket|convenience|greengrocer|dairy)$"]'] },
  { id: "atm", label: "ATM", words: ["atm", "cash", "withdraw money"], tags: ['["amenity"="atm"]', '["amenity"="bank"]["atm"="yes"]'] },
  { id: "bank", label: "Bank", words: ["bank"], tags: ['["amenity"="bank"]'] },
  { id: "fuel", label: "Petrol pump", words: ["petrol", "petrol pump", "fuel", "diesel", "gas station", "cng"], tags: ['["amenity"="fuel"]'] },
  { id: "charging", label: "EV charging", words: ["ev charging", "charging station", "ev charger", "charge my car"], tags: ['["amenity"="charging_station"]'] },
  { id: "garage", label: "Car or bike repair", words: ["car repair", "bike repair", "mechanic", "garage", "puncture", "flat tyre", "flat tire", "tyre", "car service"], tags: ['["shop"~"^(car_repair|motorcycle_repair|tyres)$"]'] },
  { id: "parking", label: "Parking", words: ["parking", "park my car"], tags: ['["amenity"="parking"]'] },
  { id: "hotel", label: "Hotel", words: ["hotel", "guest house", "hostel", "place to stay", "lodge"], tags: ['["tourism"~"^(hotel|guest_house|hostel|motel)$"]'] },
  { id: "salon", label: "Salon", words: ["salon", "haircut", "barber", "hairdresser", "beauty parlour", "parlour", "parlor"], tags: ['["shop"~"^(hairdresser|beauty)$"]'] },
  { id: "gym", label: "Gym", words: ["gym", "fitness", "workout"], tags: ['["leisure"="fitness_centre"]'] },
  { id: "laundry", label: "Laundry", words: ["laundry", "dry cleaning", "dry cleaner", "wash clothes"], tags: ['["shop"~"^(laundry|dry_cleaning)$"]'] },
  { id: "hardware", label: "Hardware and building materials", words: ["hardware", "building material", "cement", "paint", "sanitary ware", "tiles", "tools"], tags: ['["shop"~"^(hardware|doityourself|building_materials|paint|tiles|trade|bathroom_furnishing)$"]'] },
  { id: "plumber", label: "Plumber", words: ["plumber", "leaking tap", "leaking pipe", "blocked drain"], tags: ['["craft"="plumber"]'] },
  { id: "electrician", label: "Electrician", words: ["electrician", "wiring", "electrical shop", "electrical"], tags: ['["craft"="electrician"]', '["shop"="electrical"]'] },
  { id: "carpenter", label: "Carpenter", words: ["carpenter", "furniture repair"], tags: ['["craft"="carpenter"]'] },
  { id: "electronics", label: "Phones, computers and repair", words: ["phone repair", "mobile repair", "laptop repair", "computer repair", "fix my phone", "fix my laptop", "mobile shop", "electronics", "laptop", "computer"], tags: ['["shop"~"^(mobile_phone|electronics|computer)$"]', '["craft"="electronics_repair"]'] },
  { id: "tailor", label: "Tailor", words: ["tailor", "alteration", "stitching"], tags: ['["shop"="tailor"]', '["craft"="tailor"]'] },
  { id: "clothes", label: "Clothes", words: ["clothes", "clothing", "garments", "boutique"], tags: ['["shop"~"^(clothes|boutique)$"]'] },
  { id: "books", label: "Books and stationery", words: ["book shop", "bookshop", "bookstore", "books", "stationery"], tags: ['["shop"~"^(books|stationery)$"]'] },
  { id: "coworking", label: "Coworking space", words: ["coworking", "co-working", "office space"], tags: ['["amenity"="coworking_space"]', '["office"="coworking"]'] },
  { id: "post", label: "Post or courier", words: ["post office", "courier", "send a parcel"], tags: ['["amenity"="post_office"]', '["office"="courier"]'] },
  { id: "police", label: "Police", words: ["police"], tags: ['["amenity"="police"]'] },
  { id: "school", label: "School", words: ["school"], tags: ['["amenity"="school"]'] },
];

// We have no ratings, prices or live opening status, so we say so instead of pretending.
const CANNOT_JUDGE = ["open now", "top rated", "best", "cheapest", "cheap", "affordable", "top", "good", "rated", "nice"];

const FILLER = new Set(("a an and any are can could do find for from get give help i im i'm is it looking me my need near nearby nearest " +
  "closest of on or our place places please search service services shop shops show some someone somewhere store stores that the there to " +
  "today urgently want we where which who with you around here buy fix now open repair something anything have has had got be was so very " +
  "really just kindly also with near help hurts broken new take see show list all").split(" "));

const MAX_RADIUS_M = 25000;

// Looks for a whole word or phrase, allowing a plural "s" or "es".
function wordPattern(phrase) {
  return new RegExp(`(^|[^a-z0-9])${phrase}(?:e?s)?(?=$|[^a-z0-9])`, "i");
}

// Longest phrases first, so "phone repair" wins over "repair" and "petrol pump" over "petrol".
const ALL_WORDS = KINDS
  .flatMap((kind) => kind.words.map((word) => ({ kind, word, pattern: wordPattern(word) })))
  .sort((a, b) => b.word.length - a.word.length);

export function understand(sentence) {
  let text = ` ${sentence.toLowerCase().replace(/[?!.,;]+(?=\s|$)/g, (m) => (m.includes(",") ? "," : " ")).replace(/\s+/g, " ")} `;
  const plan = { kinds: [], nameWords: "", place: "", radius: null, allDay: false, ignored: [] };

  // 1. "24 hours", "24x7", "24/7"
  text = text.replace(/\b(open )?(24 ?(x|\/) ?7|24[ -]?(hours?|hrs?)|all night)\b/, () => { plan.allDay = true; return " "; });

  // 2. "within 2 km", "500 m", "3 km of Charminar"
  text = text.replace(/\b(?:within|under|upto|up to|in)?\s*(\d+(?:\.\d+)?)\s*(kms?|kilomet(?:er|re)s?|miles?|mi|m|met(?:er|re)s?)\b(\s+(?:of|from))?/, (all, amount, unit, of) => {
    const metres = unit.startsWith("k") ? 1000 : unit.startsWith("mi") ? 1609 : 1;
    plan.radius = Math.min(Math.max(Math.round(amount * metres), 100), MAX_RADIUS_M);
    return of ? " near " : " ";
  });

  // 3. Words we can't honour with this data
  for (const phrase of CANNOT_JUDGE) {
    text = text.replace(new RegExp(`\\b${phrase}\\b`), () => { plan.ignored.push(phrase); return " "; });
  }

  // 4. "near me" means the current location, so it is not a place name
  text = text.replace(/\b(near|around|close to|next to)\s+(me|here|my (location|house|home|office|place))\b|\bnearby\b/g, " ");

  // 5. "in Banjara Hills, Hyderabad"
  const place = text.match(/\b(?:in|near|around|at|close to|next to)\s+(?:the\s+)?([^\s].*)$/);
  if (place) {
    plan.place = place[1].replace(/[\s,]+$/, "").trim();
    text = text.slice(0, place.index);
  }

  // 6. What kind of business
  for (const { kind, word, pattern } of ALL_WORDS) {
    if (plan.kinds.length < 3 && pattern.test(text)) {
      if (!plan.kinds.includes(kind)) plan.kinds.push(kind);
      text = text.replace(pattern, " ");
    }
  }

  // 7. Whatever is left may be a business name, like "apollo" in "apollo pharmacy"
  plan.nameWords = text.replace(/,/g, " ").split(/\s+/).filter((word) => word && !FILLER.has(word)).join(" ");
  return plan;
}
