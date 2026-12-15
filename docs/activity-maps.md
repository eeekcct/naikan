# Activity records and local maps

These are optional display conventions for existing datasets. No manifest changes or new protocol features are required. Ordinary tables, geographic views and aggregate views remain available. For a working example, open Activity in the synthetic sample and choose List, Chart or Map.

## One record per run

An explicit map or route view for the dataset takes precedence over automatic run detection. Otherwise, an existing rollup chart can use the activity display when its time field is a datetime and the following columns are present.

- A numeric `distance`, `distance_km` or `distance_m` with a declared unit of `km` or `m`.
- At least one of `duration_s`, `route` or `laps`.

Use an ISO timestamp with an offset. Periods and dates use UTC. Weeks start on Monday. A sum of distance is the recommended default aggregate. A sum chart also offers numeric duration and ascent when present. Declare their units as seconds and metres respectively.

Optional fields are `name`, `memo`, `duration_s`, `avg_heart_rate` (bpm), `elevation_gain_m`, `laps` and `route`. The reader derives average pace from duration and nonzero distance. Missing measurements remain blank in CSV. A record without coordinates still contributes to totals and can be opened.

Encode `laps` and `route` as JSON in CSV string cells, with CSV quoting and doubled embedded quotes. For example, the decoded value of a laps cell can be

```json
[{"distance_km":1,"duration_s":323},{"distance_km":0.5,"duration_s":160}]
```

A route cell can contain a GeoJSON LineString for an untimed route, or an array of samples such as

```json
[
  {"time":"2026-01-01T09:00:00Z","latitude":35.0,"longitude":135.0,"distance_km":0,"pulse":125,"elevation":16,"pace":327},
  {"time":"2026-01-01T09:01:00Z","latitude":35.001,"longitude":135.001,"distance_km":0.18,"pulse":131,"elevation":17,"pace":335}
]
```

Pace is seconds per kilometre. For linked charts every point must have a valid time with an offset. Invalid coordinates break the line. The overview shows up to 20 records per page with simplified routes. Each cell is limited to 16 KiB and inline routes to 2,000 points. Keep long tracks in a separate dataset with one sample per row and a route view. The reader does not join unrelated files or infer a route from prose.

## Import an optional background

In More → Maps and offline, choose Import GeoJSON. Select a local file with longitude/latitude coordinates in degrees. Set the name, attribution and west, south, east and north bounds. Check the preview and size before saving. Use a file whose terms permit offline use and include the required attribution. The reader draws lines and polygon outlines and discards feature properties, styles and extra coordinates. Segments spanning over 180° of longitude are skipped. Split those features at the antimeridian before import.

Input is limited to 1 MiB and 24,000 points per area. Saved data is limited to 12 areas and 2 MiB in total. Up to 1,000 imported line segments are drawn per map. No map provider, API key, GPS permission or tile requests are involved. If there is no matching area the route still displays. Backgrounds are shared between Brains in app storage and persist after sign-out. Do not import personal tracks as backgrounds. Remove individual areas from the same settings screen.

## Android checks

- Open the sample, switch periods and views, select a second route, and change the series while keeping the selected point. Check January, which has no GPS.
- Import a small local background, restart the app, verify the credit in the route view, then remove the area. Repeat with the file picker cancelled and a malformed file.
- Check Japanese reading at enlarged text sizes, direction changes, chapter search, Home drag handles and Android Back. Check a refresh cancelled during authorization and a lost repository permission with synthetic data. Confirm no prior document is visible.
- Measure time to open and memory on a real device with a bounded 20,000-object index. Automated tests use synthetic data and mock transport.
