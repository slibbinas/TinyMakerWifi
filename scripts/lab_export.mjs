/* TinyMakerLab records -> the same files the wizard puts into its ZIP.
     node scripts/lab_export.mjs <folder with r-*.json and their .jpg> <out>
   The folder is a copy of the printer's /tmlab (GET /api/lab/files, /api/lab/file). Runs
   the wizard's own code, so the meaning of the answers is written down in one place. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error('usage: node scripts/lab_export.mjs <records> <out>'); process.exit(2); }
const lab = new URL('../web/lab/', import.meta.url);
const code = ['base', 'rules', 'tests', 'store', 'printer', 'runs', 'ui', 'zip'].map(p => readFileSync(new URL(p + '.js', lab), 'utf8')).join('\n');
const read = new Function('location', 'matchMedia', code + '\nreturn rec=>{S=tidy(rec);return contents()}')({ host: 'export' }, () => ({}));

for (const f of readdirSync(src).filter(f => /^r-[a-z0-9]+\.json$/.test(f))) {
  const id = f.slice(0, -5), { list, im } = read({ ...JSON.parse(readFileSync(join(src, f), 'utf8')), id });
  const put = n => { const p = join(out, id, n); mkdirSync(dirname(p), { recursive: true }); return p; };
  for (const [n, bytes] of list) writeFileSync(put(n), bytes);
  const lost = im.filter(([n, from]) => { if (!existsSync(join(src, from))) return true; copyFileSync(join(src, from), put(n)); });
  console.log(id, 'photos', im.length - lost.length, lost.length ? 'MISSING ' + lost.map(x => x[1]).join(' ') : '');
}
