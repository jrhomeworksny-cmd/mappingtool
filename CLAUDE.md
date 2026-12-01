# Comp Map: notes for Claude

## What this is
A browser tool for real-estate appraisers. It plots the subject property and comparables (improved
sales, land sales, rent comps) on a map and exports the map as a PNG sized for an appraisal report
(Word or PowerPoint). The owner is new to coding: explain changes in plain language, without jargon.

## Files and deploy
- `index.html` is the entire app: HTML, CSS and JavaScript in one file. There's no build step, no
  package.json and no framework. The only outside library is SheetJS (`xlsx` 0.18.5 from cdnjs),
  used to import Excel files.
- Netlify deploys the `main` branch automatically to https://mappingdemo1130.netlify.app/.
  Leave the build command and publish directory empty. A push to `main` goes live within a minute
  or two, so check every change before pushing.
- Keep it as one self-contained file unless the owner asks otherwise.

## Code map (inside the single `<script>` block)
- **Google API key** (`BUILTIN_GOOGLE_KEY`, at the top of the script). It's visible to anyone who
  opens the site. That's unavoidable for a browser key and safe only because the key is restricted
  in Google Cloud to this site's address and to the Map Tiles, Maps JavaScript and Geocoding APIs.
  Don't remove it or move it without asking. A key typed into Settings overrides it for that browser.
- **Constants:** `TYPES` holds the property types and their default colours (subject red, improved
  blue, land green, rent amber, other grey). People can pick other colours from `PALETTE` (12) in
  Settings; choices are global, stored in `settings.colors` (only types changed from the defaults),
  and `applyColors()` writes them into `TYPES` (with `inkFor` choosing dark or white text). `PRESETS` holds the export sizes and DPI. `TEMPLATES` holds the
  default map tabs. `FREE` holds the free tile sources (Esri, OSM, CARTO, USGS).
- **Data model:** `newProject` / `newMap`. A project has `props` (each with `type`, `num`,
  `address`, optional `desc` for properties with no street address, `lat`/`lng`, `status`
  (`pending`, `ok`, `failed`, or `unplaced` = no address yet to be placed on the map), `fields`), custom `fields` names, a `provider` ('google' or
  'free') and `maps` (tabs, each with its own types, exclusions, basemap, view and export
  settings `exp`).
- **Storage:** `localStorage` keys `cm.projects`, `cm.settings` and `cm.last`, read and written
  through the `LS` helper (wrapped in try/catch). "Save file" downloads a project file as a backup.
  Don't rename these keys or change the saved data's shape without migrating old data, or users
  lose their saved projects.
- **Edits:** make every change to a project through `commit(fn)`. It records undo (60 steps),
  saves and re-renders.
- **Map drawing:** a canvas with Web Mercator helpers (`wx`/`wy`), tile drawing (`tile`,
  `drawLayer`), Google tile sessions (`createSession`), pin labels that avoid overlapping
  (`layoutLabels`, `declutter`, `drawLeaders`), and the legend, north arrow and scale bar
  (`drawDecor`). The main loop is `draw()`.
- **Pins:** `drawPin` draws a teardrop; the subject has a star, comps show their short code (I3, L2,
  R1), and legend pins show the letter only. `zoomPinF` scales pins with the map's width in miles
  (about 35-40% per zoom step: normal at about 2 miles, 0.4× at 15+ miles, up to 1.8× at half a mile),
  identically on screen and in exports. Labels follow more gently (`labelF`) so text stays readable;
  `layoutLabels` takes the label size and the pin size separately. The legend, scale and north arrow
  use the unscaled size. Pins are moved with
  "Adjust pins" and placed by tapping with `startPlacing` (both save lat/lng, precision `manual`).
- **Export:** `renderExport`, `exportOne` and `exportAll`. `withDpi` writes the DPI into the PNG
  (it uses `crc32`). On iPhone/iPad, `deliverImages` uses the share sheet.
- **Geocoding:** `runGeocoder` works through properties with `status:'pending'` one at a time.
  The free route tries the US Census geocoder (JSONP) and then Nominatim (throttled to one request
  per second). The Google route uses the Maps JS Geocoder.
- **Older aerial photos (Esri Wayback):** a map's optional `wayback` field (`{rel, release, taken}`,
  null or missing = current photos) swaps the aerial layer for Esri's archive, even in Google
  projects (see `layersFor`, `wbLayer`). `waybackDlg` (the "Photo date…" toolbar button, aerial and
  hybrid maps only) lists versions that changed at the map centre by walking the archive's
  `tilemap` endpoint newest to oldest (`wbVersionsAt`), then looks up each photo's capture date from
  its metadata layer (`wbTakenAt`). The release list comes from `waybackconfig.json` on S3. All of
  these hosts send CORS headers, so exports still work.
- **Street View:** `streetViewUrl` / `openStreetView` open Google Maps Street View at a pin in a new
  tab (a plain link, no API key or cost). It's on each property row and in the edit dialog.
- **Import / download:** `parseCSV`, `rowsToObjects`, `guessCol`, `typeFromText`, `importDlg`, and
  `downloadTemplate`. "Download data" (`dataDlg`, `dataRows`, `downloadData`) saves the project's
  properties as Excel or CSV in the template's columns (ID, Type, Full Address, Description, the
  detail fields, Latitude, Longitude), so a download imports back in; a re-imported row with the same
  address and coordinates keeps its location status. Keep the template, download and import in step.
  File names go through `safeName`, which keeps them to plain characters.
- **UI:** `renderAll` → `renderTop` / `renderSide` / `renderTabs` / `renderToolbar`. Dialogs go
  through `openModal`. Elements are built with the `h(tag, attrs, ...kids)` helper.
- **Startup:** if nothing is saved, the app loads `sampleProject()` (Goshen, NY comps).
  `window.__cm` exposes internals for testing.

## Conventions
- Colours are CSS variables on `:root` using `light-dark()`, with a fallback block for older iOS
  Safari. Support light and dark themes, and layouts that stack below 900px for phones.
- Wording in the app is plain and appraiser-facing. Keep that tone.
- Test changes in headless Chromium (Playwright is preinstalled) before pushing. Load the page,
  check the console for errors, and try the flow you changed. Map tiles and geocoders need network
  access, which may be blocked in the test environment.
