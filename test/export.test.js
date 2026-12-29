import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLUMNS, csvCell, toCsv } from '../scripts/export-csv.mjs';

test('free text a spreadsheet would run as a formula is made plain text', () => {
  assert.equal(csvCell('=HYPERLINK("http://x","click")'), `"'=HYPERLINK(""http://x"",""click"")"`);
  assert.equal(csvCell('+1 555'), "'+1 555");
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('\t=1'), `"'\t=1"`);
  assert.equal(csvCell(['=1', 'b']), `"'=1; b"`);
});

// LibreOffice drops a NUL when it opens the file, so what follows it is what the cell starts with.
test('a hidden character in front of a formula does not get it past the apostrophe', () => {
  assert.equal(csvCell('\0=1+1'), "'=1+1");
  assert.equal(csvCell('\0\0@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('a\0b'), 'ab');
});

// A spreadsheet's import offers semicolon and tab as separators beside the comma, ticked from the start.
test('a cell holding a semicolon or a tab is quoted, so an import cannot split it into two', () => {
  assert.equal(csvCell('wrong date; wrong place'), '"wrong date; wrong place"');
  assert.equal(csvCell('x;=1+1'), '"x;=1+1"');
  assert.equal(csvCell('x\t=1+1'), '"x\t=1+1"');
  assert.equal(csvCell(['outdated', 'other']), '"outdated; other"');
});

test('ordinary cells are unchanged', () => {
  assert.equal(csvCell('2026-09-20'), '2026-09-20');
  assert.equal(csvCell('a, b'), '"a, b"');
  assert.equal(csvCell(3), '3');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(true), 'true');
});

test('the export carries the passed-on promise', () => {
  assert.ok(COLUMNS.includes('affirm_passed_on'));
  const csv = toCsv([{ id: 'r1', source: 'passed_on', affirm_passed_on: true }, { id: 'r2' }]);
  const [head, r1, r2] = csv.trim().split('\n').map((l) => l.split(','));
  assert.equal(r1[head.indexOf('affirm_passed_on')], 'true');
  assert.equal(r2[head.indexOf('source')], 'first_hand');
});
