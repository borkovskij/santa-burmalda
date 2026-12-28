import assert from 'node:assert/strict';
import test from 'node:test';
import {play} from '../docs/game.mjs';

const interval = 90 * 60 * 1000;

function evening() {
  const storage = new Map();
  const store = {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)};
  const read = () => play(store, 'game', 'state');
  const start = read();
  const spin = (version, index = 0, time = 0) => play(store, 'game', 'spin', {participant: start.participants[index]}, version, time);
  return {store, read, start, spin};
}

function checkLines({columns, hits}, amount) {
  const actual = new Set();
  for (const path of [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2]]) {
    for (let i = 0; i < 3; i++) {
      const cells = [i, i + 1, i + 2].map(x => [x, path[x]]);
      if (new Set(cells.map(([x, y]) => columns[x][y])).size === 1) {
        for (const cell of cells) actual.add(cell.join());
      }
    }
  }
  assert.equal(actual.size, [0, 3, 4, 5][amount]);
  assert.deepEqual(actual, new Set(hits.map(cell => cell.join())));
}

test('All 36 draws respect the prize distribution and highlight only winning cells', () => {
  const {start, read, spin} = evening();
  assert.equal(start.remaining, 36);
  assert.equal(start.players.length, 12);
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 36; i++) {
    const state = spin(i, i % 12, Math.floor(i / 12) * interval);
    const {amount} = state.history.at(-1);
    counts[amount]++;
    checkLines(state.board, amount);
    assert.equal(state.remaining, 35 - i);
    assert.deepEqual(read(), state);
  }
  assert.deepEqual(counts, [23, 9, 3, 1]);
  assert.ok(read().players.every(player => !player.remaining && player.balance <= 5 && player.nextAt === null));
  assert.throws(() => spin(36), /empty/);
});

test('A stale tab or early retry cannot use another attempt', () => {
  const {spin, read} = evening();
  const first = spin(0);
  assert.throws(() => spin(0, 1), /stale/);
  assert.throws(() => spin(1, 0, interval - 1), /cooldown/);
  assert.deepEqual(read(), first);
  spin(1, 1);
  spin(2, 0, interval);
  spin(3, 0, 2 * interval);
  assert.throws(() => spin(4, 0, 3 * interval), /unavailable/);
});

test('A jackpot pays only the balance still available below five coins', () => {
  const {store, spin} = evening();
  const game = JSON.parse(store.getItem('game'));
  for (const amount of [3, 2, 2]) {
    game.pool.splice(game.pool.indexOf(amount), 1);
    game.pool.push(amount);
  }
  store.setItem('game', JSON.stringify(game));
  spin(0);
  spin(1, 0, interval);
  const state = spin(2, 0, 2 * interval);
  assert.deepEqual(state.history.map(entry => entry.payout), [2, 2, 1]);
  assert.equal(state.history.at(-1).tier, 'jackpot');
});

test('A reset with the correct code keeps the names but clears all draws and timers', () => {
  const {store, start, read, spin} = evening();
  const save = items => play(store, 'game', 'participants', {items}, 0);
  const names = start.participants.slice(1);
  assert.throws(() => save(names), /invalid_list/);
  assert.throws(() => save(['  ', ...names]), /invalid_item/);
  assert.throws(() => save([names[0].toUpperCase(), ...names]), /duplicate/);
  const roster = save([' Test   Name  ', ...names]);
  assert.equal(roster.participants[0], 'Test Name');
  const drawn = spin(1, 1);
  assert.throws(() => play(store, 'game', 'participants', {items: start.participants}, 2), /roster_locked/);
  assert.throws(() => play(store, 'game', 'reset', {code: '0000'}, 2), /forbidden/);
  assert.deepEqual(read(), drawn);
  play(store, 'game', 'reset', {code: '1234'}, 2);
  assert.deepEqual(read(), {...roster, version: 3});
});

test('Checking the admin code neither changes the game nor authorizes a later reset', () => {
  const {store, spin, read} = evening();
  const previous = spin(0);
  assert.throws(() => play(store, 'game', 'verify', {code: 'wrong'}), /forbidden/);
  assert.deepEqual(play(store, 'game', 'verify', {code: '1234'}), {verified: true});
  assert.throws(() => play(store, 'game', 'reset', {}, 1), /forbidden/);
  assert.deepEqual(read(), previous);
});

test('A custom pool survives reloads and supplies exactly the configured prizes', () => {
  const {store, read, spin} = evening();
  const previous = spin(0);
  const legacy = JSON.parse(store.getItem('game'));
  delete legacy.distribution;
  store.setItem('game', JSON.stringify(legacy));
  assert.deepEqual(read(), previous);
  const distribution = [0, 12, 18, 6];
  const reset = play(store, 'game', 'reset', {code: '1234', distribution}, 1);
  assert.deepEqual(reset.history, []);
  assert.deepEqual(read(), reset);
  for (let i = 0; i < 36; i++) spin(i + 2, i % 12, Math.floor(i / 12) * interval);
  const {history} = read();
  assert.deepEqual(distribution.map((_, i) => history.filter(entry => entry.amount === i).length), distribution);
  const defaults = play(store, 'game', 'reset', {code: '1234'}, 38);
  assert.deepEqual(defaults.distribution, [23, 9, 3, 1]);
  assert.deepEqual(read(), defaults);
});

test('Invalid prize counts leave the current evening intact', () => {
  const {store, read, spin} = evening();
  const previous = spin(0);
  for (const distribution of [null, [], [36], [35, 0, 0, 0], [36, 1, 0, 0], [37, -1, 0, 0],
    [35, 0.5, 0.5, 0], [35, true, 0, 0], [35, '1', 0, 0]]) {
    assert.throws(() => play(store, 'game', 'reset', {code: '1234', distribution}, 1), /invalid_distribution/);
  }
  assert.deepEqual(read(), previous);
  const damaged = JSON.parse(store.getItem('game'));
  damaged.distribution = [36, 0, 0, 0];
  store.setItem('game', JSON.stringify(damaged));
  assert.throws(read, /corrupt/);
});

test('Failed writes and damaged saves never silently replace the evening', () => {
  const {store, read, spin, start} = evening();
  const write = store.setItem;
  store.setItem = () => { throw new Error('quota'); };
  assert.throws(() => spin(0), /quota/);
  assert.deepEqual(read(), start);
  store.setItem = write;
  for (const value of ['not json', '{}', '{"history":[]}']) {
    write('game', value);
    assert.throws(read, /corrupt/);
    assert.equal(store.getItem('game'), value);
  }
});
