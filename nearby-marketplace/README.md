# Nearby: a live nearby marketplace

Type what you need in plain words ("24 hour pharmacy within 3 km of Charminar") and see real
businesses and services around you, nearest first, on a list and a map.

## Run it

You need Python 3. There is nothing to install and no key to set.

```
cd nearby-marketplace
python serve.py
```

Then open http://localhost:8000. On some computers the command is `py serve.py` or `python3 serve.py`.

To run the tests you need Node 20 or newer: `node --test`

## Try this

1. Click **Use my current location**, or type an area and city and press **Set**.
2. Search `pharmacies near me`.
3. Change the search to `restaurants within 1 km`. The list and map change.
4. Click another spot on the map. The same search runs again there.
5. Search `I have a toothache` or `laptop repair in Gachibowli, Hyderabad`.

## Where the data comes from

| Need | Service | Its rules, and how the app keeps to them |
|---|---|---|
| Businesses | OpenStreetMap, through two free Overpass servers: private.coffee and dresel.systems | Small searches, one at a time. Answers are kept for 6 hours. A server that says it is busy is left alone for 5 minutes and the other one is asked. |
| Place names | [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Light use only. At most one request a second for each visitor, only when someone presses a button, never while typing, and answers are kept for 30 days. |
| Map picture | OpenStreetMap's own map images, drawn with Leaflet | Light use with visible credit, which the map shows |

Addresses of all services are in `config.json`, so a service can be swapped without touching the code.

The location sent to a business server is rounded to about 100 metres. Distances are worked out on the page.

## Files

- `understand.js` turns the sentence into a plan: kind of business, distance, place
- `places.js` calls the services, handles failures and keeps answers
- `app.js` connects the page to those two
- `lib/` holds Leaflet 1.9.4, the map library (its licence is next to it)

## What it does not do yet

- No ratings, prices, photos or live opening status. OpenStreetMap doesn't have them, and the page says so when asked for "best" or "open now".
- Most listings have no opening hours. When nothing nearby is listed as open 24 hours, the page shows places with unknown hours and says they need a check.
- A business nobody has added to OpenStreetMap won't appear. Home services such as plumbers are thin in many areas.
- Plain language is English only, matched against a word list of 34 kinds of business. Anything else is searched as a business name.
- The backup server covers Asia, Oceania, Europe and North America. Elsewhere there is only one server.
- The free servers are fine for a demo, not for a public launch.
