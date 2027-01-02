# TinyMakerWiFi LAN API (DRAFT v0 - 0-11)

> Status: **draft for review** - generated from the endpoint registrations in
> `src/Network.ino`; the contract rides `FIRMWARE_VERSION` (see Versioning policy
> below), so this doc is not pinned to a single release. Promised in
> [Issue #12](https://github.com/slibbinas/TinyMakerWifi/issues/12) as the
> versioned contract the Connect offload spec builds on.

## Transport & conventions

- Base URL: `http://tinymaker.local` (mDNS) or the printer's IP. Plain HTTP,
  LAN only - the printer never listens on the internet.
- JSON responses carry `"ok":true`; the dashboard treats a 200 **without** it
  as a truncated body. Errors answer `{"error":"..."}` with an HTTP code.
- **Busy gate**: while printing, every SD-touching endpoint answers
  `409 {"error":"printer busy"}` (the SD bus feeds the print). Status and
  print-control endpoints keep working.
- **Web control gate**: with *Web control* off (printer → System → Advanced →
  Network), state-changing endpoints answer `403`; viewing (status, files
  list, previews) keeps working. Slicer upload and MQTT are not gated.
- **Update gate**: web firmware flashing works while idle with Web control on,
  or whenever the printer sits on its Update screen (`otaWebAllowed()`); the
  dev espota path additionally requires the Update screen to be open.
- **CSRF gate (#95)**: on every endpoint behind the Web control gate, a
  non-GET request must also prove it comes from the printer's own page -
  either a browser `Origin` header matching `Host`, or the `X-TinyMaker: 1`
  header for scripts and tools (`curl -H "X-TinyMaker: 1" …`). A request with
  a foreign `Origin` is refused even with the header. GETs are open as before,
  and the ungated paths (PrusaSlicer upload, MQTT) stay ungated.

## Versioning policy

The contract rides the firmware's SemVer (`FIRMWARE_VERSION`). Additive
changes (new fields, new endpoints) bump minor and are safe to ignore.
Renames/removals are breaking and only land with a major bump, called out in
the changelog. Consumers (Connect bridge, dashboards) should ignore unknown
JSON fields.

## Discovery & status

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/version` | GET | OctoPrint-compatible identity - lets PrusaSlicer's "Send to printer" test pass |
| `/api/status` | GET | The heartbeat: everything the dashboard shows, one poll |
| `/api/screen` | GET | The text on the printer's own UI screen right now (1.1): `{"screen":N,"blanked":bool,"lines":[{"x","y","color":"#F800","text"}]}` (colour is RGB565 hex), top to bottom. Text only - icons, pictures and button colours are not reported. For tests that need to read the printer screen without a person |
| `/api/wifi` | GET | Saved WiFi networks (1.1): `{"ownWifi":bool,"ownWifiName":"TinyMaker-XXXX" (only in Own WiFi mode),"max":3,"networks":[{"slot":1,"ssid","current":bool}]}`. SSIDs only - passwords never leave the printer |
| `/api/wifi/forget?slot=N` | POST | Forget saved network N (1-based, as the printer's boot menu numbers them); answers with the new list. Web control + own-dashboard gate like every write. The link in use stays up; the network is just not joined again |

Key `/api/status` fields (additive; ignore unknowns):

| Field | Meaning |
|---|---|
| `firmwareVersion`, `firmwareBuild`, `buildDate` | SemVer, git rev, compile moment |
| `dashEtag` | content hash of the dashboard page this firmware serves (0.17). The firmware version does not identify the page - a web-only change ships a new dashboard under an unchanged version - so a bug report needs both |
| `busy`, `paused`, `pausing`, `resuming`, `stopping` | print lifecycle booleans |
| `state`, `stateCode` | human text + numeric state. `9` / `"Waiting"` = the resin's wait before exposure: the plate has settled, the UV is still off (1.0.8). The countdown covers the wait, then restarts for `1` / `"Curing"` |
| `canPause`, `canResume`, `canStop` | which controls are valid right now |
| `refillPending` | `true` while a low-resin pause (`stateCode` 10) is waiting for the VAT to be refilled. Resume is refused with `409 {"error":"only Stop available, please refill"}` until `POST /api/vat/refilled`, which marks a **full** refill (it sets the level to the VAT size; it does not measure what was poured). `/api/vat/weight` cannot be used here - it refuses a busy printer, a pause included. `canResume` stays `true` so clients can still show the paused controls (0.17) |
| `phaseTotalMs`, `phaseElapsedMs` | live phase countdown (0 = unknown) |
| `waitStage` | which *wait* the countdown belongs to, `""` for an ordinary layer phase (0.17). A stop or a pause is two waits, not one: `stopTail` (finishing the move that was in flight) then `stopLift` (the final platform lift), or `pauseWork` (finishing the layer) then `pauseLift`; plus `homingBack` (stop during homing) and `resume`. Clients that show a countdown should restart it when this value changes, and keep one message whose text follows the stage |
| `receiving`, `receivingName` | someone is uploading a model right now (0.17). While bytes arrive the printer mostly cannot answer at all, so a second device could not tell a transfer from a dead printer and flickered its "not answering" line on and off. `receiving` goes false ~5 s after the last chunk, which also covers a connection that died mid-transfer. It locks nothing - `busy` keeps its meaning, and the unpack that follows sets that itself |
| `layerHeight`, `dryRun` | active settings snapshot |
| `resinSet` | `false` when no resin profile is selected - `/api/print/start` refuses with 409 until one is picked, so a client should disable its Start controls. Lives here rather than in `/api/config` on purpose: this is polled, so a second open dashboard learns about a deleted profile within one poll (0-16) |
| `wifiRssi`, `wifiText`, `ip` | connectivity |
| `sdReady`, `sdText` | SD card state (`Locked` while printing) |
| `lifetimePrintSecs/Time`, `uvLedSecs/Time` | lifetime counters |
| `printsOk`, `thanksSeen` | how many prints ran to the end with the UV on, and whether the one-time thank-you note has already been shown on this printer (K8, 0.17.5). A dry run, an early Stop or a failed homing does not count |
| `lastPrint{name,result,at}` | the last real print (dry runs do not count) and how it ended: `result` = `printing`, `finished`, `stopped`, `power` (still running at boot - power cut or crash), `resin` (stopped while waiting for a refill), `error` (homing found no endstop). `at` = epoch seconds of the end (start while `printing`), `0` when the printer had no clock; `null` when none on record (SD-last) |
| `bootReason`, `lastCrash{reason,layer,epoch}` | reset-reason telemetry (0-30); `lastCrash` null when none recorded |
| `model`, `currentLayer`, `totalLayers`, `layerText` | running print identity/progress |
| `previewCached` | the active model's preview PNG is held in RAM and fetchable mid-print (0-19) |
| `resinUsedMl`, `resinText`, `runSecs/Time`, `remainingSecs/Time` | consumption + timing |
| `vatRemainingMl`, `vatText`, `vatLow` | resin-in-VAT estimate + low flag |
| `vatGrams` | the same estimate in grams, using the configured resin density (R-cal, 0.17). `vatText` deliberately stays ml-only so older clients render unchanged |
| `webControl`, `askRefill` | runtime toggles |
| `evenLight` | even light is on: bright places of the screen go dark earlier within a layer (needs a calibration, see `/api/evenlight`) |
| `importFail` | the last import that failed since boot: `{"n":<counter>,"name":"<model>"}`, `null` when none. `/upload` answers `queued` before the unpack starts, so this is the only place a client learns that it failed: remember `n` before the upload, a higher one means this import (1.1.1) |
| `sdJob`, `sdJobName`, `sdJobDone`, `sdJobTotal` | what the SD job is doing right now - `import` (unpacking an upload), `delete` (the printer's own menu delete) or `empty` (emptying the trash, `sdJobName` "trash") - the model it concerns, and how far it is (`0/0` = this job has no count). Lets every open dashboard show "Unpacking X 60/826" instead of the presser knowing and the observers guessing (1-32, SD-prog, 0.17) |
| `slicerOn` | the browser slicer module is switched on (SL-mod, 0.17). Also in `/api/config`; polled here so a second dashboard notices the switch within one poll |
| `liveN`, `liveCaptured` | the live 3D stack (P-live, 0.17): how many silhouette slots the running print has, and how many are captured so far - both `0` when idle. A client with no local slices fetches `/api/live/slices?since=<captured>` whenever `liveCaptured` grows |
| `resumePending` | `null`, or an object naming the interrupted `model` while the boot resume prompt is on the printer's screen (0-33) - the only window in which `/api/resume/*` is accepted |
| `sdRev` | SD content revision - bumps on any out-of-band SD change (upload/delete/boot-anim); a client reloads its file list when this changes (0-28) |
| `sdLostAt` | uptime in ms when the SD card last stopped answering and was mounted again, `0` = not since boot. A new value means a new loss: worth telling the user, since a loose card loses files when it happens during a write |
| `freeHeap`, `minFreeHeap`, `maxAllocHeap`, `uptimeSecs` | runtime diagnostics (heap + uptime) |

## Models & SD

| Endpoint | Method | Purpose / arguments |
|---|---|---|
| `/api/files/model/slices` | GET/POST | `name=<model>` - the packed 36-slice silhouette set the dashboard's 3D view needs, cached next to the model (~21 KB; re-fetching the 36 layer PNGs would take ~37 s). GET hands it back, POST stores what the browser computed. Idle-only, like every SD read |
| `/api/live/slices` | GET | `since=<k>` - the live 3D stack (P-live, 0.17): 1-bit silhouettes of the layers exposed so far, slots `[since, captured)`. RAM-only, so it answers **mid-print** - the one model endpoint that does; a full fetch also carries the not-yet-printed slots, which the browser draws as a ghost |
| `/api/files` | GET | SD inventory (models + archives) with sizes and free space. Also `hiddenCount` + `hidden[{name,dir,reason}]` (first 8): what the list leaves out and why - `no-layer1` (folder without `1.png`), `not-model` (other file), `printer` (the printer's own: `.tm_*`, `resin/`, `lib/`, `bootanim/`, `links.json`, the resume and backup files), `system` (`System Volume Information`, dot-names from Windows/macOS), `list-full` (past the 64 rows), `bad-name`. And `trashCount`, `trashBytes`, `trash[{id,name,dir,bytes}]` (first 8; folder size from `model.json`, foreign folders count 0). Sent chunked (SD-hidden, SD-trash) |
| `/api/files/model` | GET | one model's details; `name=`, optional `estimate=1` for the resin estimate |
| `/api/files/model/metadata` | POST | update model metadata (`model.json`) |
| `/api/files/model/preview` | GET/POST | fetch / store the cached preview PNG; `name=`, `type=05|1`. While printing, the **active** model's preview is served from a RAM snapshot taken at print start (`type` ignored); other names, or a snapshot that did not fit in heap, answer `409` (0-19) |
| `/api/files/layer` | GET | a single layer PNG (browser-side slicing/preview). `source=1` (what the dashboard always sends) makes `i` the file number; without it `i` is a PRINT layer and 0.10 mm maps it to every other file |
| `/api/files/delete` | POST | move an SD item to the trash; `name=`. Models, archives and the `hidden` entries with reason `no-layer1` / `not-model`; the printer's own files answer `400`. One rename (`/.tm_trash_<k>_<name>`), so it is instant and answers `{"deleted":true,"trash":true}`; on a full card a folder rename can fail (SdFat needs a free cluster), and the folder is then deleted for good as a deferred `sdJob` `delete`: `{"queued":true,"trash":false}` (SD-trash; before: a deferred `sdJob` `delete`) |
| `/api/trash/restore` | POST | `id=<trash id>` - put it back under its own name; `409` when that name is on the card again |
| `/api/trash/empty` | POST | delete the trash for good. Queued like an import: answers `{"queued":true}` (or `false` when empty) and runs as `sdJob` `empty` (`state` "Emptying trash"), `sdJobDone`/`sdJobTotal` count the files of the item being deleted |
| `/upload` | POST | multipart model upload (`.sl1`/`.zip`); fields: `file`, `action=replace|rename` on a 409 name conflict, `source`, optional Connect credits fields |
| `/api/files/local` | POST | the same upload path with the OctoPrint shape - PrusaSlicer "Send to printer" |

Upload answers only after the on-printer unpack finishes (minutes for big
models); a name conflict returns `409` with a `conflict` body and the client
retries with `action`.

A layer PNG may be cached for a day by its URL. A model can be replaced under the
same name, so add something that changes with the upload - the dashboard sends
`&v=<importSeq>` from `/api/files`.

## Print control

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/print/start` | POST | start a model (`name=`); a low-resin state answers `{"warning":"low_resin",...}` first - confirm and retry with `force=1`. Refuses with `409 {"error":"no resin selected - pick a resin before printing"}` when no resin profile is set (see `resinSet` below): without one the printer does not know which exposure to use |
| `/api/print/pause` / `resume` / `stop` | POST | lifecycle controls (guarded by `can*` flags). All three answer with `etaMs` (milliseconds left in the wait that was just started, 0 = unknown) and `stage` (the same vocabulary as `waitStage`), so a client can start counting before the next status poll. `etaMs` is a *remainder*, so pressing Stop twice does not rewind it |
| `/api/resume/accept` / `lift` / `discard` | POST | answer the boot power-loss prompt remotely; valid only while `/api/status` reports a non-null `resumePending` (any button press at the printer consumes the prompt and these answer 409). `accept` resumes the print, `lift` raises the plate off the stuck print (up only) and discards, `discard` just clears the checkpoint. All three queue the action for the printer's main loop and return `{"ok":true,"queued":true}` |
| `/api/vat/refilled` | POST | restart the resin estimate from a full VAT |
| `/api/thanks/seen` | POST | mark the one-time thank-you note as shown (K8, 0.17.5). Kept on the printer, so a second device does not ask again; nothing about a payment is sent or stored. Answers `{"thanksSeen":true,"first":true\|false}` - `first` is `false` if another client got there first. Web-control and busy guards apply |
| `/api/resin/calibrate` | POST | R-cal (0.17): teach the printer what a print really costs. `slot=1\|2&raw=<ml>&grams=<g>` writes ONE named sample (`clear=1` empties it); `grams=` alone records against the last finished print; `density=<g/ml>` alone stores a measured density and re-fits both samples; `reset=1` clears everything but the density. Idle-only (409 while printing), 400 when the numbers cannot match the estimate. Returns `{factor, fixedMl, twoPoint, ...}` |

### Resin calibration model (0.17)

The pixel estimate misses two independent things, so the firmware keeps two numbers:

```
used_ml = raw_geometric_ml * resinCalFactor + resinFixedMl
```

`resinCalFactor` scales with the model (pixel area, layer height, over-cure); `resinFixedMl`
is the per-print film left on the plate, which does not scale. A single weighed print cannot
separate a slope from an offset, so `/api/resin/calibrate` keeps up to two samples of clearly
different size and solves the line through them (`twoPoint:true`). With one sample only the
slope is fitted and the offset is left as it is.

`model.json` caches the **raw** geometric estimate, never the calibrated one - re-calibrating
therefore refreshes already-scanned models without re-decoding a single PNG.

`/api/config` exposes `resinCalFactor`, `resinFixedMl`, `resinDensity`, `lastPrintRawMl`
(-1 = no finished print yet), `calTwoPoint` (whether a real two-point fit is in force) and
`calSamples[] = [{slot, raw, grams, ml}]` - samples are stored in **grams** (what the scale
showed); `ml` is derived with the current density, so changing the density re-fits both.
Backups carry `calUnit:1` to mark the grams era; older files restore safely.

`/api/status` additionally reports `endstop` (the raw optical Z sensor reading) - added for
homing diagnostics.

It also reports where the plate is: `zSteps` (raw step counter), `zMm` (height above the
**home** position, not above the LCD - the physical zero is wherever the plate was
levelled) and `zKnown`. Treat `zSteps`/`zMm` as meaningless while `zKnown` is `false`:
the counter starts at 0 wherever the carriage happens to stand, so an unhomed printer
would otherwise claim "at home" for a plate parked up top. `zKnown` turns true only
when a homing run reaches the endstop, and false again the moment the next one starts;
a power-loss resume restores a checkpointed, deliberately down-biased count - an
estimate, not a measurement - and so leaves it false, as does a manual jog aimed above
the build height (nothing stops that move at the top, so the counter can outrun the
carriage). The value is only as fresh as the
poll that fetched it: during a print the printer can go seconds without answering.
Nothing here detects lost steps - the motor has no feedback.

## Settings, backup, restore

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/config` | GET/POST | full settings read / form-encoded save. Two of the fields belong to the resin profile and travel with it (1.0.8): `greyThreshold` / `grey_threshold` (0-255, default 144: darker anti-aliased pixels are drawn black) and `preExposureWait` / `pre_exposure_wait` (seconds, 0-10, step 0.5, default 0). In a profile file they are `grey_threshold` and `pre_exposure_wait` |
| `/api/config/defaults` | POST | factory print/web settings, and with them the resin: the active profile returns to `slow`, its overlay is deleted from the card and the resin calibration is cleared. The printer's own "Back to Default" does the same and then reboots (the device flags only take effect at boot) |
| `/api/config/mqtt/defaults`, `/api/config/connect/defaults` | POST | reset one integration |
| `/api/config/backup` | GET | JSON backup download (includes secrets - handle with care) |
| `/api/config/backup/sd` | POST | write the backup to the SD card |
| `/api/config/restore`, `/api/config/restore/sd` | POST | restore from an uploaded JSON / from the SD copy |
| `/api/config/dry-run` | POST | `enabled=0|1` - the banner's quick toggle |

Dry run is a **mode, not a setting**: it is switched only by `/api/config/dry-run`.
A `POST /api/config` therefore leaves it alone unless the body actually carries a
`dry_run` field - unlike every other switch in that form, where a full post without
the field means “off”. Until 0.17 it followed the common rule, so every “Save config”
silently cleared dry run and the next print fired the UV LEDs (found 2026-09-01).
Values `0`, `false`, `off` and an empty value all mean off; anything else means on.

### Live gateway fields (after 1.0.0)

`/api/config` carries `gatewayEnabled`, `gatewayBaseUrl`, `gatewayKeySet` and
`gatewayLastStatus`; the POST form accepts `gateway_enabled`,
`gateway_base_url` and `gateway_key`. The device key follows the same rule as
the MQTT password and the Telegram token — it is never read back, and a blank
field keeps the stored one.

There is no inbound gateway endpoint on the printer: it is always the client.
The outbound contract (beat payload, signing, command set) lives in
[gateway-spec.md](gateway-spec.md).

## Firmware update

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/update` | GET | installed vs latest (printer-side check of the signed manifest on GitHub Pages), `hasUpdate`, `allowed` |
| `/api/update/install` | POST | self-update; no arg = latest, `version=X.Y.Z` = that release (strict SemVer validation, 400 on anything else) |
| `/update` | GET/POST | human fallback page / multipart `firmware.bin` flash |

Since 0.18 every self-update is authenticated by **our own signature**, not by
GitHub's TLS certificate. The printer fetches a signed manifest - `update.json`
for the latest stable, `firmware-X.Y.Z.json` for a picked version - holding the
version and the SHA-256 of that `firmware.bin`, verifies its ECDSA-P256 signature
against the public key compiled into the firmware (`src/update_pubkey.h`), and
activates the download only if the hash matches. It fails closed: a manifest
that does not verify means no update - the latest check then reports a failed
version check (`state` 4), and a picked version is refused on the printer's
screen (*Update refused - bad signature*).
The automatic channel is the stable one; betas are reachable only with
`version=X.Y.Z`. A file uploaded through `/update` is the owner's explicit choice
and is not signature-checked.

## Browser modules on the SD card

The dashboard needs two things it does not carry in flash: the 3D library and
the slicer. Both are fetched once from our GitHub Pages and then kept on the SD
card, so a printer with no internet still shows models and still slices. The
card is always tried first; a miss falls back to gh-pages, and a miss there
falls back to the plain canvas renderer (3D) or to no slicer at all.

| Endpoint | Method | Purpose |
|---|---|---|
| `/lib/three.js` | GET | the 3D library out of the card (stored gzipped, served with `Content-Encoding: gzip`); 404 when not cached |
| `/api/lib/three` | POST | store the gzipped library the browser just fetched. Verified against a SHA-256 **compiled into the firmware** - only our own published bytes are accepted |
| `/lib/<name>` | GET | one slicer file out of the card. Stored as `<name>.gz`, served under the plain name because the module resolves its satellites by relative name. `.wasm` is served as `application/wasm` |
| `/api/lib/slicer` | GET | which slicer version the card holds, read off the filenames: `{"version":"3.6.2","files":5}`. Needs no internet; 409 while printing |
| `/api/lib/slicer/check` | POST | `ver=X.Y.Z` - the printer fetches `lib/slicer-X.Y.Z.sha256` and its signature `lib/slicer-X.Y.Z.sha256.sig` from gh-pages, verifies **our signature** over the list (since 1.0.6), keeps the sums in RAM and answers with the file list and which of them are already on the card. Idle-only. 502 `manifest is not signed` / `manifest signature did not verify` when the signature is missing or wrong |
| `/api/lib/slicer` | POST | multipart upload of ONE file the check above authorised. The filename must be in the RAM list and the bytes must match its sum, or the file is deleted again |
| `/api/lib/lab`, `/api/lib/lab/check` | GET, POST | the same three calls for TinyMakerLab, the resin test wizard: one file, `lab-X.Y.Z.js.gz`, listed in `lib/lab-X.Y.Z.sha256`. Its signature has its own prefix, so a slicer list never passes for a lab list. Not affected by `slicer_on` |

**The manifest is signed, like the firmware update.** What it authorises is code
the dashboard later executes on its own origin, and the copy happens
automatically rather than on a button press. So the printer checks an
ECDSA-P256 signature over the list (`scripts/sign_slicer.py`, the same keys as
the self-update: `src/update_pubkey.h`, primary or backup) and no longer trusts
the transport. Until 1.0.5 it pinned GitHub's TLS certificate instead, which
stops working the day GitHub Pages changes issuer and needed a synced clock.

**Why the slicer verifies differently from three.js.** The three.js sum is a
constant in the firmware, which is fine for a library that moves once a year.
The slicer module is published far more often, and pinning it the same way
would mean a firmware release and a reflash for every version - so the printer
fetches the expected sums itself, signed, from the same host it already
uses for self-update. Only ~400 bytes of manifest cross the internet from the
printer; the 3.6 MB payload travels browser to printer over the LAN. A LAN
device can still POST bytes, but they will not match a sum that came from our
host, so they never stay on the card.

Every write here is idle-only, needs Web control on, and needs the dashboard's
own `X-TinyMaker` header. `POST /api/lib/slicer/check` additionally refuses
while the slicer module is switched off (`slicer_on`).

The two **reads** - `GET /lib/<name>` and `GET /api/lib/slicer` - are open like
any other GET: they only hand back a file the printer wrote itself, after its
checksum matched. They are still idle-only, because the card belongs to the
print.

## TinyMakerLab records

The resin test wizard (`web/lab/`) runs in the browser; the printer only keeps its
answers and photos in `/tmlab` on the SD card, so any device can open them. The
firmware does not read them. Names are `[a-z0-9-]{1,48}` plus `.json` (64 KB at
most) or `.jpg` (900 KB at most); anything else is refused.

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/lab/files` | GET | `{"files":[{"name":"r-x1.json","bytes":812}]}` - the `.json` files, up to 64. `community.json` (the dashboard's own: which profiles were installed from whom, the key and state of this printer's shares) is not listed |
| `/api/lab/file?name=` | GET | one file, as stored |
| `/api/lab/file` | POST | multipart, the filename is the name. Written beside the old copy and swapped in only when whole |
| `/api/lab/delete` | POST | `name=` - delete one file; `deleted:false` when it was not there |

All four are idle-only (409 while printing). The writes need Web control on and the
dashboard's own `X-TinyMaker` header.

## Integrations

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/telegram/test`, `/api/whatsapp/test`, `/api/discord/test` | POST | send a test notification with the saved credentials |
| `/api/connect/test`, `/register`, `/recovery-code`, `/backup` (GET/POST), `/restore` | POST/GET | TinyMaker Connect pairing + settings backup |
| `/api/boot-anim` (+ `/file`, `/select`, `/delete`, `/preview`, `/install`) | GET/POST | boot-animation management; `/install` pulls a `.tmb` only from allowlisted hosts (gh-pages library, configured Connect server) - other sources go onto the SD card by hand |
| `/api/resin-profile` | GET | resin profiles (0-16): the four built-in ones (`fast`, `fast-draft`, `slow`, `slow-fine` - two resins at both layer heights) plus `/resin/*.json` on the card, 40 in all, with `selected`. Sent chunked. Works without an SD card - the built-ins live in flash |
| `/api/resin-profile/select` | POST | `name=<slug>` - copies the profile into the live settings (exposure, layers, all four lift settings, density, R-cal) and saves them |
| `/api/resin-profile/save` | POST | `name=<slug>&display=<label>[&mode=new]` - writes the CURRENT settings into that profile. With `base_exposure=…` and friends it writes those values instead, which is how the dashboard installs a library profile it fetched itself. `mode=new` refuses an existing name (409). `mode=edit` (1.3) changes only the values that were sent in an existing profile and keeps the rest: who tested it, the Buy link, its weighed prints. |
| `/api/resin-profile/delete` | POST | `name=<slug>` - deletes the file; for a built-in this drops the overlay and restores the factory values |
| `/api/resin-profile/rename` | POST | `name=<slug>&to=<slug>[&display=<label>]` - SD-card profiles only (409 for a built-in). The name a human reads lives inside the file, so `display` is what actually changes on screen (up to 40 characters; longer is cut); without it the stored label is kept. `to` may equal `name` (a label-only change: the slug drops capitals and punctuation). The rewrite goes through a temporary file, so no failure can leave the card without a copy of the profile |
| `/api/vat/weight` | POST | `grams=<full vat on the scale>` - sets the remaining resin from a weighing, using the empty-vat weight (`vatEmptyG`) and the profile's density |
| `/api/evenlight` | GET | even light calibration: `calibrated`, `enabled`, `measure` (the light-zone test prints with the evening left out), `lagMs` (upper bound, in ms, of how late a place of the screen went dark in the last print with even light on; long requests and redrawing the printer's own screen delay it), `date`, `topDs` (time of the test's longest square in deciseconds), `steps` (percent of that time for each of the test's 8 squares), `pct` (the map in use, 20 numbers: percent of the exposure each of the 5 x 4 places of the screen gets, rows from the arrow side of the test part; all 0 = not calibrated), `use` (which entry of the history that is), `history` (up to 5, newest first: `date`, `topDs`, `pct`) |
| `/api/evenlight` | POST | one of: `pct=<20 numbers of 20..100, comma separated, the weakest place 100>` with `date=YYYY-MM-DD[ HH:MM]` and `top_ds` - a new calibration, becomes the one in use (send `enabled=1` with it to turn even light on; a sixth pushes out the oldest, never the one it replaces); `use=<i>&date=` - back to one from the history, turns even light on; `delete=<i>&date=` - remove one. Any time: `enabled=0\|1`, `measure=0\|1`, `top_ds=<30..600>`. `400` for a map or time that is not usable; `409` for `enabled=1` without a calibration, for a number whose date does not match, for deleting the one in use, while the printer is busy, or while it asks whether to resume a print. The dashboard's calibration window (Settings > Print > Even light) is its only user |

All four mutating resin routes are idle-only (`rejectIfBusy`) and also refuse
while a power-loss resume is pending (409): the second half of an interrupted
print has to come out with the same exposure as the first. **The same 409 guards every
other route that can move the layer height**: `/api/config`,
`/api/config/defaults`, `/api/config/restore`, `/api/config/restore/sd` and
`/api/connect/restore`. `POST /api/print/start` and `POST /api/files/delete` refuse
too: the plate is still in the vat with an unfinished object, and the record points at
that very model. That is because
the resume move is computed from the layer height in force when Resume is
pressed, and a changed height would drive the plate into the cured object. The
press itself re-checks, and refuses on the printer if the height no longer
matches the record.

`GET /api/resin-profile` lists each profile with `edited` (its numbers differ
from the built-in ones) and `overlay` (a file exists on the card). They are not
the same thing: an overlay holding the factory values is not an edit, but it is
still there to delete.

## Known consumers

Fields are only ever **added** to `/api/status`, never removed or renamed (see
[Versioning policy](#versioning-policy)). That promise is only as good as the list of
things known to depend on it, so consumers are recorded here.

### TinyStatus (Wear OS watch app)

[TinyStatus on Google Play](https://play.google.com/store/apps/details?id=lt.vsid.tinystatus) - read-only,
no writes. Confirmed against firmware 0.16.2 and 0.17.0.

From `/api/status`, 21 fields: `ok`, `busy`, `paused`, `stopping`, `stateCode`, `state`,
`waitStage`, `model`, `currentLayer`, `totalLayers`, `layerText`, `remainingSecs`,
`remainingTime`, `runSecs`, `runTime`, `resinUsedMl`, `resinText`, `vatRemainingMl`,
`vatText`, `vatLow`, `ip`.

From `/api/config`, 2 fields, read about once a day: `lowResinWarnMl`, `lowResinMl`.

### The dependency that is not a field name

**`busy` falling from `true` to `false` is what "the print finished" means.** There is no
explicit end-of-print event, so a client's whole state machine hangs off that one
transition. If the timing of `busy` ever changed - staying `true` for a few seconds after
the last layer, say - every consumer would break, and **not one field name would have
changed**. The versioning policy above covers names; this is behaviour, and it is the
stronger promise of the two.

Adding a real end-of-print event would delete that guessing layer on every client at once.
Worth doing before there are many of them.

Then, in order of how much they carry:

* **`ok` is an integrity marker.** A `200` that arrives without it is treated as a
  truncated response and thrown away, so `ok` is not decoration - dropping it would make
  every reply look broken.
* **`stateCode` 4 and 10, plus `waitStage` `stopTail`/`stopLift`, tell a cancelled print
  apart from a finished one.** `waitStage` is the precision, not the mechanism: without it
  a client still recognises a cancel from `stopping` and `stateCode`, but a cancel that
  slipped past state 4 between two polls gets reported as stopped rather than cancelled.
* **`lowResinWarnMl` is read to warn at the level the person actually picked.** Missing, a
  client falls back to 5 ml - which was the firmware default until 0.17, and is now one of
  a range.

Polling load, for sizing: every 5 s while the app is open; nothing while closed, unless
background watching is on, and then every 30 s to 10 min **only while a print runs**,
stopping on its own 20 minutes after the print ends.

## Static

`/` (gzip dashboard), `/manifest.json`, `/pwa-icon-192.png` (PWA bits).

---

## Response examples

### `GET /api/files` (idle only - 409 `printer busy` while printing or during an SD job)

```json
{
  "ok": true,
  "sdReady": true,
  "usageKnown": true,
  "totalBytes": "31902400512",
  "freeBytes": "29804923904",
  "usedBytes": "2097476608",
  "usagePct": 6,
  "hiddenCount": 0,
  "items": [
    { "name": "ScreamingEvil", "type": "model",   "printable": true,
      "sizeBytes": "0", "importSeq": 7, "connectPublicId": "pub_ab12cd34" },
    { "name": "Benchy.sl1",    "type": "archive", "printable": false,
      "sizeBytes": "12582912" }
  ]
}
```

Byte counts are JSON **strings** (they can exceed 32-bit). `type` is
`model` (unpacked folder) or `archive` (an `.sl1`/`.zip` still in the SD
root - OK on the printer imports it). Model folders report `sizeBytes`
`"0"` - walking every layer file made the list O(models × layers) slow;
archives keep their cheap single-file size. `connectPublicId` appears only
on models imported from TinyMaker Connect. At most 64 items are listed;
`hiddenCount` is everything skipped (unmanaged root entries + overflow).

`importSeq` (0.17) is the arrival order - a counter the printer bumps on every
import, which the dashboard sorts on so the newest model is on top. A counter
and not a date on purpose: a printer with no internet never syncs NTP, and the
SD card's own FAT timestamps are all 2000-01-01 (the firmware registers no
date-time callback), so any date-based order would silently collapse back to
A-Z for exactly the people who could not tell why. Absent on models imported
before 0.17 and on archives - sort those last. A wall-clock stamp is written
alongside it into `model.json` (`created_epoch`) when the clock is real, but it
is display material, never the sort key.

### `GET /api/update`

```json
{
  "ok": true,
  "installed": "1.0.0",
  "latest": "1.0.0",
  "state": 2,
  "hasUpdate": false,
  "allowed": true
}
```

May block a few seconds while the (5-minute-cached) GitHub Pages version
check runs; mid-print it returns the cached state immediately. `state` is
the check's progress/outcome code; `allowed` mirrors the web-flash gate
(idle + Web control on, or the printer's Update screen) - when it is
`false`, `POST /api/update/install` will answer 403.

### `GET /api/links` (optional owner links - advanced)

A quiet, off-by-default touch for whoever runs the printer: drop a small
`links.json` at the **root of the SD card** and its entries show up in the
dashboard header, after *Feedback* and before the `?`. No file -> `404` and the
header is byte-for-byte as shipped, so a normal user who has no such file sees no
change. Handy for a maintainer or manufacturer (e.g. a private crash-telemetry or
resin-library link on your own machine); the user manual describes it too.

Format - a JSON array of `{"t": label, "u": url}`, at most 8 entries,
`http`/`https` only, file <= 4 KB:

```json
[
  {"t": "TinyMaker3D", "u": "https://tinymaker3d.com/"},
  {"t": "Community (FB)", "u": "https://www.facebook.com/groups/1486879621729571"}
]
```

A ready sample lives at [links.example.json](links.example.json): copy it to the
SD card root, rename to `links.json`, edit the entries, reinsert the card and
reload the dashboard (F5). Idle-only (`409` while printing, like every SD read);
the firmware only streams the file, never writes it. The dashboard accepts only
`http`/`https` links and renders labels as text, so a bad entry is dropped rather
than trusted.

---

*TODO before 1.0.0: settle the deprecation-window wording with Brian.*
