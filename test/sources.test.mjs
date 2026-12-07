import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, SOURCE_ORDER, UNSOURCED, sourceNumber } from '../src/model/sources.js';

/*
 * src/model/sources.js opens with the rule this file exists to defend:
 *
 *   "Every figure the tool states to the user either cites one of these
 *    sources or is labelled as our own estimate."
 *
 * WHAT THESE TESTS ACTUALLY CHECK — and it is less than that rule.
 *
 * The rule quantifies over "every figure the tool states to the user", and
 * nothing in the code marks which rendered numbers are figures from a source
 * as opposed to arithmetic on the user's own measurements. So no test here
 * can prove the rule holds. What is mechanically checkable is the integrity
 * of the citation machinery on both sides:
 *
 *   1. shape — a source cannot be added as a bare URL or a title with no
 *      quote, so the Sources panel always shows something checkable;
 *   2. numbering — sourceNumber is a 1-based index over SOURCE_ORDER, and
 *      returns something plainly invalid for an id that does not exist;
 *   3. no dangling citations — every source id named in a cite(...) call or
 *      a verdict `src: [...]` array under src/ exists in SOURCES. This is
 *      the check that bites on a renamed or deleted source: today a stale
 *      id reaches `SOURCES[id].publisher` in app.js and throws at render;
 *   4. no orphan sources — every key in SOURCES is either referenced
 *      somewhere under src/ or listed in BACKGROUND_ONLY below with a
 *      reason, so a source cannot be added and then never cited;
 *   5. UNSOURCED entries say what the estimate is, not merely that one
 *      exists.
 *
 * NOT covered: whether a given figure in the UI carries the citation it
 * should. A new number rendered with no cite() beside it and no UNSOURCED
 * entry passes every test here. Closing that would mean making the figure,
 * not the citation, the thing that is typed — e.g. every number reaching
 * the DOM going through a formatter that takes a source id or the literal
 * ESTIMATE, so an uncited figure is a type error rather than an omission.
 * That is a real refactor of every render path in src/ui, not a test, and
 * it is the honest way to get the rest of the invariant.
 *
 * Also not covered: whether a quote is accurate, whether the URL resolves,
 * or whether the figure in the code matches the figure in the quote. Those
 * need the sources themselves, and stay a human job.
 */

/** Sources in the Sources panel that no figure in the UI cites. Each needs a true reason; prefer citing or dropping it. */
const BACKGROUND_ONLY = {
  metalDesignz: 'UNRESOLVED: listed in the Sources panel, cited by no figure and checked by no test — cite it beside ring coverage or drop it',
  ironskin: 'whole-garment ring count (~30,000) cross-checked in test/garments.test.mjs; not quoted in the UI',
};

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? jsFiles(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : []);
}

const files = jsFiles(SRC_DIR).filter(f => !f.endsWith('sources.js'));
const code = new Map(files.map(f => [f, readFileSync(f, 'utf8')]));

/** ids named in a cite(...) call or a verdict `src: [...]` array — the places the UI turns an id into a citation. */
function citedIds() {
  const found = [];
  for (const [file, text] of code) {
    const patterns = [/\bcite\(\s*((?:'[^']*'\s*,?\s*)+)\)/g, /\bsrc:\s*\[\s*((?:'[^']*'\s*,?\s*)*)\]/g];
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        for (const q of m[1].matchAll(/'([^']*)'/g)) found.push({ id: q[1], file });
      }
    }
  }
  return found;
}

test('sources are discoverable: title, publisher, http url and at least one quote', () => {
  assert.ok(Object.keys(SOURCES).length > 0, 'SOURCES is empty');
  for (const [id, s] of Object.entries(SOURCES)) {
    assert.match(id, /^[A-Za-z][A-Za-z0-9]*$/, `source id ${id} is not a plain identifier`);
    for (const field of ['title', 'publisher', 'url']) {
      assert.equal(typeof s[field], 'string', `${id}.${field} is not a string`);
      assert.ok(s[field].trim().length > 0, `${id}.${field} is empty`);
    }
    assert.match(s.url, /^https?:\/\/\S+$/, `${id}.url is not an http(s) URL`);
    assert.ok(Array.isArray(s.quotes), `${id}.quotes is not an array`);
    assert.ok(s.quotes.length > 0, `${id} has no quotes — a source may not be added as a bare URL`);
    for (const q of s.quotes) {
      assert.equal(typeof q, 'string', `${id} has a non-string quote`);
      assert.ok(q.trim().length >= 10, `${id} has an empty or near-empty quote: ${JSON.stringify(q)}`);
    }
  }
});

test('sourceNumber is a 1-based index over SOURCE_ORDER, and invalid for an unknown id', () => {
  assert.deepEqual(SOURCE_ORDER, Object.keys(SOURCES), 'SOURCE_ORDER has drifted from SOURCES');
  SOURCE_ORDER.forEach((id, i) => assert.equal(sourceNumber(id), i + 1, `sourceNumber(${id})`));
  for (const unknown of ['', 'nope', 'mailE4', 'toString']) {
    assert.ok(sourceNumber(unknown) < 1, `sourceNumber(${JSON.stringify(unknown)}) should not look like a reference`);
  }
});

test('every citation in src/ names a source that exists', () => {
  const cited = citedIds();
  assert.ok(cited.length > 0, 'found no citations to check — has the cite(...) spelling changed?');
  const dangling = cited.filter(c => !Object.hasOwn(SOURCES, c.id));
  assert.deepEqual(dangling, [], `citations to sources that do not exist: ${dangling.map(d => `${d.id} in ${d.file}`).join(', ')}`);
});

test('every source is cited somewhere, or listed as background with a reason', () => {
  const referenced = id => [...code.values()].some(text => text.includes(`'${id}'`));
  const orphans = SOURCE_ORDER.filter(id => !referenced(id) && !Object.hasOwn(BACKGROUND_ONLY, id));
  assert.deepEqual(orphans, [],
    `sources in SOURCES that nothing under src/ refers to: ${orphans.join(', ')} — cite them, drop them, or add them to BACKGROUND_ONLY with a reason`);

  for (const [id, reason] of Object.entries(BACKGROUND_ONLY)) {
    assert.ok(Object.hasOwn(SOURCES, id), `BACKGROUND_ONLY lists ${id}, which is not in SOURCES`);
    assert.ok(reason.trim().length >= 20, `BACKGROUND_ONLY.${id} needs a reason`);
    assert.ok(!citedIds().some(c => c.id === id), `${id} is cited in the UI now — remove it from BACKGROUND_ONLY`);
  }
});

test('UNSOURCED entries say what the estimate is', () => {
  assert.ok(Array.isArray(UNSOURCED) && UNSOURCED.length > 0, 'UNSOURCED is empty or not an array');
  for (const u of UNSOURCED) {
    assert.equal(typeof u, 'string', `UNSOURCED entry is not a string: ${JSON.stringify(u)}`);
    assert.ok(u.trim().length >= 30, `UNSOURCED entry is too short to say what it covers: ${JSON.stringify(u)}`);
    // "<what we state> — <why it is unsourced / what to do>": both halves must carry text.
    const parts = u.split(/\s[—–]\s|:\s/);
    assert.ok(parts.length >= 2 && parts.every(p => p.trim().length >= 8),
      `UNSOURCED entry should name the claim and then qualify it: ${JSON.stringify(u)}`);
  }
});
