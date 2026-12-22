-- Resin lab summary on a share (cleanLab in src/lib.mjs). Run once on the live D1:
-- npx wrangler d1 execute tinymaker-community --remote --file migrations/0001-lab.sql
ALTER TABLE profiles ADD COLUMN lab TEXT NOT NULL DEFAULT '';
