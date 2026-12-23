// node --test test/lib.test.mjs   (Windows: name the file, not the folder)
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTS_FROM, whoNumbers, cleanValues, cleanText, isOurName, cleanNotes, cleanLab, stripJpeg, stripPng, isStl, keyOk, newId } from '../src/lib.mjs';

const GOOD = {
  layer_height: 0.05, base_exposure: 25, regular_exposure: 2.5, base_layers: 3, transition_layers: 2,
  slow_lift_distance: 2, fast_lift_distance: 2, slow_lift_feedrate: 30, fast_lift_feedrate: 45, drop_back_feedrate: 40,
};

test('values: a full profile passes and optional fields may be absent', () => {
  const r = cleanValues({ ...GOOD, density: '1.12', grey_threshold: '' });
  assert.equal(r.error, undefined);
  assert.equal(r.vals.density, 1.12);
  assert.equal('grey_threshold' in r.vals, false);
});
test('values: out of the printer range is refused, not clamped', () => {
  assert.match(cleanValues({ ...GOOD, base_exposure: 90 }).error, /base_exposure/);
  assert.match(cleanValues({ ...GOOD, slow_lift_feedrate: 10 }).error, /slow_lift_feedrate/);
});
test('values: a required field missing or not a number', () => {
  const { base_layers, ...rest } = GOOD;
  assert.match(cleanValues(rest).error, /base_layers missing/);
  assert.match(cleanValues({ ...GOOD, regular_exposure: 'abc' }).error, /not a number/);
});
test('values: layer height snaps to 0.05 / 0.10 and integers round', () => {
  const r = cleanValues({ ...GOOD, layer_height: 0.1000001, base_layers: 2.6 });
  assert.equal(r.vals.layer_height, 0.1);
  assert.equal(r.vals.base_layers, 3);
});

test('text: control characters and runs of space go, length is cut', () => {
  assert.equal(cleanText('  a\u0000b\n\n c  ', 10), 'a b c');
  assert.equal(cleanText('x'.repeat(50), 40).length, 40);
  assert.equal(cleanNotes('a\r\n\r\n\r\n\r\nb', 100), 'a\n\nb');
});

// A JPEG skeleton: SOI, APP0, APP1 (EXIF), COM, DQT, SOS + data, EOI.
const seg = (m, payload) => [0xff, m, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];
const jpeg = new Uint8Array([0xff, 0xd8, ...seg(0xe0, [74, 70, 73, 70, 0]), ...seg(0xe1, [69, 120, 105, 102, 0, 0, 1, 2]),
  ...seg(0xfe, [104, 105]), ...seg(0xdb, [0, 1, 2]), 0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9]);
test('jpeg: EXIF and comments go, the picture stays', () => {
  const out = stripJpeg(jpeg);
  const hex = Buffer.from(out).toString('hex');
  assert.ok(!hex.includes('ffe1') && !hex.includes('fffe'));
  assert.ok(hex.includes('ffe0') && hex.includes('ffdb') && hex.endsWith('ffda0002090909ffd9'));
  assert.equal(stripJpeg(new Uint8Array([1, 2, 3, 4, 5])), null);
});

const chunk = (type, data) => {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); Buffer.from(data).copy(b, 8);
  return [...b];
};
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [0, 0, 0, 1]),
  ...chunk('tEXt', [65, 0, 66]), ...chunk('eXIf', [1, 2]), ...chunk('IDAT', [7, 7]), ...chunk('IEND', [])]);
test('png: text and EXIF chunks go', () => {
  const s = Buffer.from(stripPng(png)).toString('latin1');
  assert.ok(s.includes('IHDR') && s.includes('IDAT') && s.includes('IEND'));
  assert.ok(!s.includes('tEXt') && !s.includes('eXIf'));
});

test('stl: binary by its size, ascii by its words', () => {
  const bin = new Uint8Array(84 + 2 * 50); new DataView(bin.buffer).setUint32(80, 2, true);
  assert.equal(isStl(bin), true);
  assert.equal(isStl(bin.subarray(0, 130)), false);
  assert.equal(isStl(new TextEncoder().encode('solid x\n facet normal 0 0 1\n')), true);
  assert.equal(isStl(new TextEncoder().encode('<html>')), false);
});

test('keys and ids', () => {
  assert.equal(keyOk('0123456789abcdef0123456789abcdef'), true);
  assert.equal(keyOk('0123456789ABCDEF0123456789abcdef'), false);
  assert.match(newId('p'), /^p[a-z0-9]{10}$/);
});

const LAB = { v: '0.1.16', good: ['Thin parts and windows are fine'], limits: [],
  tests: [{ key: 'strip', name: 'Strips', done: true, result: 'strip no. 4, cubes start at 7.7 s' },
    { key: 'det', name: 'Detail plate', done: false, result: 'ignored' }], notes: null, id: 'x', decision: 'publish' };
test('lab: absent is null, a summary keeps only the public fields', () => {
  assert.deepEqual(cleanLab(''), { lab: null });
  assert.deepEqual(cleanLab(null), { lab: null });
  const r = cleanLab(JSON.stringify(LAB)).lab;
  assert.deepEqual(Object.keys(r).sort(), ['finishedEarly', 'good', 'limits', 'notes', 'tests', 'v']);
  assert.equal(r.finishedEarly, true);
  assert.equal('result' in r.tests[1], false);
  assert.equal(r.tests[0].result, 'strip no. 4, cubes start at 7.7 s');
});
test('lab: unknown test keys pass, bad ones and repeats do not', () => {
  const t = k => cleanLab(JSON.stringify({ ...LAB, tests: [{ key: k, name: 'X', done: true, result: 'ok' }] }));
  assert.equal(t('newtest').error, undefined);
  assert.match(t('Bad Key').error, /key/);
  assert.match(cleanLab(JSON.stringify({ ...LAB, tests: [LAB.tests[0], LAB.tests[0]] })).error, /key/);
});
test('lab: refused when not JSON, too large, or without tests', () => {
  assert.match(cleanLab('{').error, /Bad/);
  assert.match(cleanLab(JSON.stringify({ ...LAB, good: ['x'.repeat(9000)] })).error, /large/);
  assert.match(cleanLab(JSON.stringify({ ...LAB, tests: [] })).error, /tests/);
  assert.match(cleanLab(JSON.stringify({ ...LAB, v: '<b>' })).error, /version/);
});
test('lab: notes only with a key and text, cut to 300', () => {
  const r = cleanLab(JSON.stringify({ ...LAB, notes: [{ key: 'base', text: 'y'.repeat(400) }, { key: 'time', text: '' }] })).lab;
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].text.length, 300);
});
test('who: one number per printer and name', () => {
  const r = (owner, nick) => ({ owner, nick });
  assert.deepEqual(whoNumbers([r('a', 'Jonas'), r('b', 'Jonas'), r('a', 'Jonas'), r('a', ''), r('b', null), r('a', '')]), [1, 2, 1, 3, 4, 3]);
});
test('nick: our own name is refused, others are not', () => {
  for (const n of ['TinyMakerWiFi', 'tiny maker wifi', 'Tiny-Maker_Wi.Fi', 'by TinyMakerWifi']) assert.equal(isOurName(n), true, n);
  for (const n of ['', 'Jonas', 'TinyMaker fan']) assert.equal(isOurName(n), false, n);
});
test('admin actions: none is taken twice', () => {
  const to = { publish: 'published', reject: 'rejected', takedown: 'rejected', hide: 'hidden' };
  for (const [act, state] of Object.entries(to)) assert.equal(ACTS_FROM[act].includes(state), false, act);
  assert.equal(ACTS_FROM.publish.includes('withdrawn'), false);      // the owner took it back
});
