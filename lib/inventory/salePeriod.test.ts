import test from 'node:test';
import assert from 'node:assert/strict';
import {salePeriodDays, saleStartDay, todayJstDay} from './salePeriod';
import {inventoryComparator, parseInventoryListSort} from './searchSort';
import {buildScanProjection} from './searchScanProjection';

test('elapsed days use JST midnight, including today, future dates and leap days', () => {
  const before = todayJstDay(new Date('2026-12-14T14:59:59Z'));
  const after = todayJstDay(new Date('2026-12-14T15:00:00Z'));
  assert.equal(after - before, 1);
  assert.equal(salePeriodDays('2026-12-15', after), 0);
  assert.equal(salePeriodDays('2026-12-14', after), 1);
  assert.equal(salePeriodDays('2026-12-16', after), -1);
  assert.equal(salePeriodDays('2024-02-28', todayJstDay(new Date('2024-03-01T00:00:00Z'))), 2);
});

test('missing and malformed dates remain unavailable instead of rolling over', () => {
  for (const value of [null, undefined, '', '2026-02-30', '2025-02-29', '2026-1-01', '2026-12-01T00:00:00Z', 'broken']) {
    assert.equal(saleStartDay(value), null);
    assert.equal(salePeriodDays(value, 20_000), null);
  }
});

test('both directions order elapsed days numerically with unavailable dates last before pagination', () => {
  const rows = [
    {id:'missing',saleStartDate:null},
    {id:'recent',saleStartDate:'2026-12-14'},
    {id:'old',saleStartDate:'2025-01-01'},
    {id:'bad',saleStartDate:'2026-02-30'},
    {id:'future',saleStartDate:'2027-01-01'},
    {id:'today',saleStartDate:'2026-12-15'},
  ];
  for (const [direction, expected] of [
    ['asc', ['future','today','recent','old']],
    ['desc', ['old','recent','today','future']],
  ] as const) {
    const comparator = inventoryComparator({field:'salePeriod', direction}, new Map());
    const sorted = [...rows].sort(comparator);
    assert.deepEqual(sorted.slice(0,4).map(row=>row.id), expected);
    assert.deepEqual(sorted.slice(2,4).map(row=>row.id), expected.slice(2));
    assert.deepEqual(new Set(sorted.slice(4).map(row=>row.id)), new Set(['missing','bad']));
    assert.deepEqual([...rows].reverse().sort(comparator), sorted);
  }
});

test('period is a supported PC sort and projected scans read its source date', () => {
  assert.deepEqual(parseInventoryListSort('salePeriod','asc'), {field:'salePeriod',direction:'asc'});
  const projection = buildScanProjection(['salePeriod']);
  assert.ok(projection.attributes.includes('saleStartDate'));
  assert.ok(!projection.attributes.includes('salePeriod'));
});
