-- TinyMaker Community: shared resin profiles.
-- Apply: npx wrangler d1 execute tinymaker-community --remote --file schema.sql
CREATE TABLE IF NOT EXISTS profiles (
  id            TEXT PRIMARY KEY,           -- p + 10 characters
  owner         TEXT NOT NULL,              -- sha256 of the printer key, never the key
  local_name    TEXT NOT NULL,              -- the profile's slug on the sender's printer
  nick          TEXT NOT NULL DEFAULT '',
  display       TEXT NOT NULL,
  vals          TEXT NOT NULL,              -- JSON, the FIELDS of src/lib.mjs
  notes         TEXT NOT NULL DEFAULT '',
  model_kind    TEXT NOT NULL,              -- none | tm | own | community
  model_ref     TEXT NOT NULL DEFAULT '',   -- tm: file name; community: id of the profile that owns the STL
  model_title   TEXT NOT NULL DEFAULT '',
  model_checks  TEXT NOT NULL DEFAULT '',
  model_license TEXT NOT NULL DEFAULT '',
  lab           TEXT NOT NULL DEFAULT '',   -- JSON from Resin lab (cleanLab in src/lib.mjs), '' = not from Lab
  photos        INTEGER NOT NULL,           -- how many: R2 ph/<id>/0.jpg ...
  photo_types   TEXT NOT NULL DEFAULT '',   -- one letter a photo: j = jpeg, p = png
  status        TEXT NOT NULL,              -- pending | published | rejected | hidden | withdrawn
  reason        TEXT NOT NULL DEFAULT '',
  verified      INTEGER NOT NULL DEFAULT 0, -- not used any more
  created       INTEGER NOT NULL,
  decided       INTEGER,
  installs      INTEGER NOT NULL DEFAULT 0,
  up            INTEGER NOT NULL DEFAULT 0,
  down          INTEGER NOT NULL DEFAULT 0  -- not used any more
);
CREATE INDEX IF NOT EXISTS profiles_status ON profiles (status, created);
CREATE INDEX IF NOT EXISTS profiles_owner ON profiles (owner);

-- One install and one vote per printer and profile.
CREATE TABLE IF NOT EXISTS acts (
  pid  TEXT NOT NULL,                       -- profiles.id, or lib:<name> of a TinyMakerWiFi profile
  who  TEXT NOT NULL,                       -- sha256 of the printer key
  kind TEXT NOT NULL,                       -- i = installed, v = vote
  v    INTEGER NOT NULL DEFAULT 0,          -- vote: 1 = a like
  t    INTEGER NOT NULL,
  PRIMARY KEY (pid, who, kind)
);

-- Daily counters for the share limits, and 'stored': bytes held in R2.
CREATE TABLE IF NOT EXISTS daily (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
