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

No accounts. The dashboard makes a random 32-hex key per printer address and keeps
it in `localStorage` (`tmCommunityKey`); the Worker stores only its SHA-256 as
`owner`. The key ties shares, installs and votes to one printer, nothing else:
no printer IP, serial or hardware hash is sent. Photos go through a canvas in the
browser (max 1200 px, JPEG, no EXIF); the Worker strips JPEG APP1-APP15/COM and
PNG text/EXIF/time chunks again before storing.

## Review: two levels

1. **Publish / Reject** - every share. Look at the photo, the test model and the
   resin name; no printing. Nothing is public until published. Reject reasons are
   shown to the sender.
2. **Verified** - optional, after printing it yourself. Adds "✓ verified by
   TinyMakerWiFi". Moving a profile into the official library stays a manual step.

Admin page: `https://community.tinymakerwifi.com/admin` asks for `ADMIN_KEY` once
(kept in that browser). The mail links to `/admin#<id>`, never with the key.
A wrong or missing key answers **404**.

## API (`/v1`, CORS `*`)

| Route | Who | What |
|---|---|---|
| `GET /v1/meta` | all | official test models (TM_*), licenses, reject reasons, limits |
| `GET /v1/profiles` | all | published profiles, verified first |
| `GET /v1/profiles/:id` | all | one published profile |
| `POST /v1/profiles` | printer key | multipart share: `key`, `agree=1`, `display`, `local_name`, `values` (JSON), `model_kind` none/tm/community/own, `model_ref`, `model` (STL ≤ 20 MB), `model_title`, `model_checks`, `model_license`, `photo` ×1-3 (≤ 1 MB), `nick`, `notes` |
| `POST /v1/mine` | printer key | this printer's shares (status, reason) and its installs/votes |
| `POST /v1/profiles/:id/withdraw` | owner | hide own share |
| `POST /v1/profiles/:id/installed` | printer key | count one install per printer |
| `POST /v1/profiles/:id/vote` | printer key | `v` 1 / -1 / 0, one per printer |
| `GET /v1/photo/:id/:n`, `GET /v1/model/:id` | all if published (or the model is used by a published profile), else admin |
| `GET /v1/admin/list?status=pending\|all` | admin | review queue |
| `POST /v1/admin/:id/publish\|reject\|verify\|hide\|delete` | admin | `reject {reason}`, `verify {on}` |

Values are checked against the same limits as the firmware's
`/api/resin-profile/save` (`src/lib.mjs` `FIELDS`); out of range is refused, not clamped.
Limits: 5 shares per printer key a day, 60 shares a day in total, and 8 GB of photos and
models together (counter `stored` in table `daily`; R2 is free up to 10 GB, so R2 never
bills). When full, new shares get 507 "Community storage is full"; deleting or rejecting
a share gives its bytes back.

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

Later: `npx wrangler deploy`. Schema changes: a new `ALTER` file run with
`d1 execute --remote`.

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
