// @ts-nocheck — stubs for storage and fetch are partial on purpose.
/**
 * fuseBoard — the worldwide board: reads the collector, keeps a copy, falls
 * back to it offline, and orders makes by runs (not by who did best).
 */
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { EVERYONE_ORDER, boardAge, fetchBoard, groupBoard } from './fuseBoard';

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}
const NOW = Date.UTC(2026, 11, 18, 12);
const BOARD = {
  app: 'x', metric: 'ramp', at: NOW, runs: 5,
  parts: [
    { part: 'B', manufacturer: 'Zed', partNumber: null, runs: 1, failed: 1, best: 99, typical: 99 },
    { part: 'A', manufacturer: 'Acme', partNumber: '1', runs: 3, failed: 1, best: 60, typical: 50 },
    { part: 'A', manufacturer: 'Best', partNumber: '2', runs: 1, failed: 0, best: 100, typical: 100 },
  ],
};
const ok = (body) => async () => ({ ok: true, json: async () => body });
const down = async () => { throw new Error('offline'); };

test('no collector address in the build: off, and nothing is fetched', async () => {
  let called = false;
  const r = await fetchBoard({ endpoint: '', app: 'x', metric: 'ramp', storage: memory(), fetch: async () => { called = true; } });
  assert.equal(r.state, 'off');
  assert.equal(called, false);
});

test('reads the board, asks for the right app, measure and day, and keeps a copy', async () => {
  const storage = memory();
  let url = '';
  const r = await fetchBoard({
    endpoint: 'https://c.example/', app: 'x', metric: 'ramp', flag: 'scenario:shop', storage, now: NOW,
    fetch: async (u) => { url = u; return { ok: true, json: async () => BOARD }; },
  });
  assert.equal(r.state, 'live');
  assert.equal(url, 'https://c.example/v1/board?app=x&metric=ramp&flag=scenario%3Ashop');
  assert.equal(storage._m.size, 1);
});

test('offline after a read: the copy on the device, marked as a copy', async () => {
  const storage = memory();
  await fetchBoard({ endpoint: 'https://c.example', app: 'x', metric: 'ramp', storage, now: NOW, fetch: ok(BOARD) });
  const r = await fetchBoard({ endpoint: 'https://c.example', app: 'x', metric: 'ramp', storage, now: NOW + 3600e3, fetch: down });
  assert.equal(r.state, 'cached');
  assert.equal(r.board.runs, 5);
});

test('offline and never read: none', async () => {
  const r = await fetchBoard({ endpoint: 'https://c.example', app: 'x', metric: 'ramp', storage: memory(), fetch: down });
  assert.equal(r.state, 'none');
});

test('parts in the app\'s own order; makes by runs, not by who did best', () => {
  assert.equal(EVERYONE_ORDER, 'runs');
  const g = groupBoard(BOARD.parts, (p) => ['A', 'B'].indexOf(p));
  assert.deepEqual(g.map((x) => x.part), ['A', 'B']);
  assert.deepEqual(g[0].rows.map((r) => r.manufacturer), ['Acme', 'Best']);
  const ranked = groupBoard(BOARD.parts, (p) => ['A', 'B'].indexOf(p), 'best');
  assert.deepEqual(ranked[0].rows.map((r) => r.manufacturer), ['Best', 'Acme']);
});

test('a part this build does not know goes last', () => {
  const g = groupBoard(BOARD.parts, (p) => (p === 'B' ? 0 : -1));
  assert.deepEqual(g.map((x) => x.part), ['B', 'A']);
});

test('age of the copy reads plainly', () => {
  assert.equal(boardAge(NOW, NOW + 20e3), 'just now');
  assert.equal(boardAge(NOW, NOW + 7 * 60e3), '7 min ago');
  assert.equal(boardAge(NOW, NOW + 3 * 3600e3), '3 h ago');
});
