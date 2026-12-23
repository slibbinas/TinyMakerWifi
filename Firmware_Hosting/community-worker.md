# TinyMaker Community - resin profiles shared by owners - DEPLOYED

Owners share a resin profile they tuned, with a photo of its test print and,
optionally, the test model. The maintainer reviews each one before anybody else
sees it. Other owners find it on the dashboard's "Resins" page, beside the tested
library, and install it from there.

- **Worker:** `tinymaker-community` → `https://community.tinymakerwifi.com`
- **Source:** [community-worker/](community-worker/) (`wrangler.jsonc`, `src/`, `schema.sql`, `test/`)
- **Dashboard part:** [web/parts/community.js](../web/parts/community.js): the data
  (`commLoad`, `commList`, `commMine`, `commOthers`, `commShareOf`, `commShareLabel`,
  `commInstall`, `commInstalledFrom`, `commVote`, `commVoteOf`) and two windows
  (`commShareForm`, `commDetail`). The list is the Resins page (`web/parts/resins.js`),
  redrawn through `resinsDraw()` when the data changes
- **Storage:** D1 `tinymaker-community` (binding `DB`), R2 bucket `tinymaker-community`
  (binding `FILES`: photos `ph/<id>/<n>.jpg|png`, models `md/<id>.stl`)
- **Mail:** `send_email` binding `EMAIL`, one mail per new share to the verified address
  in `destination_address`; needs Email Routing on `tinymakerwifi.com`.
- **Secret:** `ADMIN_KEY` (`npx wrangler secret put ADMIN_KEY`). Never in git or chat; the
  maintainer's copy is `TinyOwl\keystore\tinymaker-community-admin-key.txt`.
- Deployed 2026-12-22 (version d34aa02a), D1 id `43a0bc96-1e61-48d2-a2a1-f061f68839e5`.

The printer itself never talks to this Worker. The browser does, and installs a
profile through the printer's own `/api/resin-profile/save`. Firmware is unchanged.

## Identity and privacy

No accounts. The dashboard makes a random 32-hex key per printer and keeps it on the
printer's card (`/tmlab/community.json`, beside what was installed from whom), so every
phone and computer shows the same; the browser has a copy (`tmCommunityKey`). The Worker
stores only its SHA-256 as `owner`. The key ties shares, installs and votes to one printer, nothing else:
no printer IP, serial or hardware hash is sent. Photos go through a canvas in the
browser (max 1200 px, JPEG, no EXIF); the Worker strips JPEG APP1-APP15/COM and
PNG text/EXIF/time chunks again before storing.

## Review

Every share waits for **Publish / Reject** - a look at the photos and the numbers, no
printing. A newer share of the same resin and layer height from the same printer takes the
place of the one published before (that one is `hidden`, Publish brings it back). Publish only says that it is not junk: how good a profile is, other owners show
with 👍. Nothing is public until published. Reject reasons are shown to the sender in the
dashboard. The page sets the shared numbers beside ours (gh-pages/resin) and the most
liked ones of other owners, of the same name and layer height; a number more than 20 %
away from all of them is orange, and a resin nobody has yet says "New resin".

Admin page: `https://community.tinymakerwifi.com/admin`, one of the five admin pages with the
shared header and sign-in (`Firmware_Hosting/shared/admin-head.mjs`; the other four are in
feedback-worker). `ADMIN_KEY` is typed once and goes to `tinymakerwifi.com/fleet/login`; the
browser then holds a signed session cookie for 30 days, never the key. This worker checks the
cookie with the secret `SESSION_SECRET` (the same value in both workers); what changes something
must also carry our own `Origin`. Scripts still send `Authorization: Bearer ADMIN_KEY`. The page
is served with `Referrer-Policy: strict-origin`: with `no-referrer` or `same-origin` the sign-in
form carries `Origin: null` and is refused. The mail links to `/admin#<id>`, never with the key.
A wrong or missing key answers **404**.

## API (`/v1`, CORS `*`)

| Route | Who | What |
|---|---|---|
| `GET /v1/meta` | all | official test models (TM_*), licenses, reject reasons, limits |
| `GET /v1/profiles` | all | published profiles, most liked first (`who`: the same number = the same printer and name, within this answer only), and `library`: likes of the TinyMakerWiFi profiles by name |
| `GET /v1/profiles/:id` | all | one published profile |
| `POST /v1/profiles` | printer key | multipart share: `key`, `agree=1`, `display`, `local_name`, `values` (JSON), `model_kind` none/tm/community/own, `model_ref`, `model` (STL ≤ 20 MB), `model_title`, `model_checks`, `model_license`, `photo` ×1-3 (≤ 1 MB), `nick`, `notes`, `lab` (optional, see below) |
| `POST /v1/mine` | printer key | this printer's shares (status, reason) and its installs/votes |
| `POST /v1/profiles/:id/withdraw` | owner | hide own share |
| `POST /v1/profiles/:id/installed` | printer key | count one install per printer |
| `POST /v1/profiles/:id/vote` | printer key | `v` 1 / 0, one like per printer |
| `POST /v1/library/:name/vote` | printer key | the same for a TinyMakerWiFi profile |
| `GET /v1/photo/:id/:n`, `GET /v1/model/:id` | all if published (or the model is used by a published profile), else admin |
| `GET /v1/admin/list?status=pending\|all` | admin | review queue |
| `POST /v1/admin/:id/publish\|reject\|takedown\|hide\|delete` | admin | `reject {reason}`: a waiting one, `takedown {reason}`: a published one ("Unpublish" on the page); `hide`: either, without telling the sender. An action that does not fit the state now (a second press) answers 409 and changes nothing; the files stay and `publish` brings either back. The sender reads both reasons in the dashboard |

Values are checked against the same limits as the firmware's
`/api/resin-profile/save` (`src/lib.mjs` `FIELDS`); out of range is refused, not clamped.
Limits: 10 shares per printer key a day (a resin at both layer heights is two), 60 shares a day in total, and 8 GB of photos and
models together (counter `stored` in table `daily`; R2 is free up to 10 GB, so R2 never
bills). When full, new shares get 507 "Community storage is full"; deleting
a share gives its bytes back.

## Resin lab summary (`lab`)

Live since 2026-12-22 (migration 0001 run). Worker version `bab4ee2d` (2026-12-22) also takes the test model `TM_laukimas`.
Worker version `79a8cb1e` (2026-12-23): authors numbered (`who`), Take down with a reason. Before it `371641cf`: likes only, likes of our own profiles, known numbers on the admin page, our own name is refused as a nick.

Sent by the Lab wizard's "Share with the community" (web/lab/). Optional; a share without it
shows "Not from Resin lab". JSON, at most 8 KB, public (in `/v1/profiles` and the admin page):

```json
{"v":"0.1.16","good":["Thin parts and windows are fine"],"limits":[],
 "tests":[{"key":"strip","name":"Strips","done":true,"result":"strip no. 4, cubes start at 7.7 s"},
          {"key":"det","name":"Detail plate","done":false}],
 "notes":[{"key":"base","text":"..."}]}
```

- `v` Lab version `x.y.z`; `good` / `limits` the verdict, ≤ 8 lines of 160.
- `tests` 1-20, only the tests chosen for this resin. `key` /^[a-z]{2,12}$/, any key is taken
  (new Lab tests need no server change), no repeats; `name` ≤ 40; `result` ≤ 160, plain text,
  kept only when `done`.
- `notes` per print, ≤ 10 of 300, only when the owner ticked it; else `null`.
- The server adds `finishedEarly` (some test not done). Anything else (id, slug, from,
  decision) is dropped. Readers escape every string.

## Deploy (first time)

R2 must be enabled once in the Cloudflare dashboard (R2 > Get started).

```
cd Firmware_Hosting/community-worker
npx wrangler d1 create tinymaker-community        # put the id into wrangler.jsonc database_id
npx wrangler d1 execute tinymaker-community --remote --file schema.sql
npx wrangler r2 bucket create tinymaker-community
npx wrangler secret put ADMIN_KEY
npx wrangler deploy                                # also creates the custom domain
```

Later: `npx wrangler deploy`. Schema changes: a new `ALTER` file in `migrations/` run with
`d1 execute --remote`, before the deploy that uses it (`0001-lab.sql`: column `lab`).

## Local test

```
cd Firmware_Hosting/community-worker
node --test test/lib.test.mjs
npx wrangler d1 execute tinymaker-community --local --file schema.sql
echo ADMIN_KEY=localtestkey > .dev.vars
npx wrangler dev --local --port 8799
```

Dashboard against it: `python scripts/dev/mock_printer.py --card <folder> --port 8950`,
then in that page's console `localStorage.tmCommunityUrl='http://127.0.0.1:8799'`.
Locally the mail is only printed to the wrangler log.

## Weekly copy

The private repository `slibbinas/TinyMakerCommunityBackup` copies everything each Monday with
GitHub Actions (`copy.py` there): `db.json` holds the tables, `files/` the photos and test models. A file
deleted on the server stays in the copy. `GET /v1/backup` lists it all, `GET /v1/backup/file?k=` gives one
file, `POST /v1/backup/done` notes the time, which the review page shows as "Last copy" (red after 9 days).
All three take the secret `BACKUP_KEY`, which can change nothing else. GitHub mails the owner when a copy
fails. `backup-key.ps1` makes a new key and puts it in both places. Cloudflare itself restores the database
(D1 Time Travel) up to 7 days back, not the files.
