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
  const save = items => play(store, 'game', 'participants', {items, code: '1234'}, 0);
  const names = start.participants.slice(1);
  assert.throws(() => save([]), /invalid_list/);
  assert.throws(() => save(['  ', ...names]), /invalid_item/);
  assert.throws(() => save([names[0].toUpperCase(), ...names]), /duplicate/);
  const roster = save([' Test   Name  ', ...names]);
  assert.equal(roster.participants[0], 'Test Name');
  const drawn = spin(1, 1);
  assert.throws(() => play(store, 'game', 'participants', {items: start.participants, code: '1234'}, 2), /roster_locked/);
  assert.throws(() => play(store, 'game', 'reset', {code: '0000'}, 2), /forbidden/);
  assert.deepEqual(read(), drawn);
  play(store, 'game', 'reset', {code: '1234'}, 2);
  assert.deepEqual(read(), {...roster, version: 3});
});

test('Resizing the roster keeps three draws per player and scales the original odds without drift', () => {
  const {store, read} = evening();
  const cases = [[1, [2, 1, 0, 0]], [6, [11, 4, 2, 1]], [20, [38, 15, 5, 2]],
    [100, [192, 75, 25, 8]], [12, [23, 9, 3, 1]]];
  for (const [size, expected] of cases) {
    const items = Array.from({length: size}, (_, i) => `Player ${i}`);
    const data = {items, avatars: Array(size).fill(null), code: '1234'};
    const version = read().version;
    assert.throws(() => play(store, 'game', 'participants', {...data, avatars: []}, version), /invalid_avatar/);
    const state = play(store, 'game', 'participants', data, version);
    assert.deepEqual(state.distribution, expected);
    assert.equal(state.remaining, 3 * size);
    assert.equal(state.players.length, size);
    assert.deepEqual(read(), state);
  }
});

test('A custom pool scales with the roster and defaults use the current size', () => {
  const {store, read, start} = evening();
  const save = data => play(store, 'game', 'participants', {code: '1234', items: data}, read().version);
  const reset = data => play(store, 'game', 'reset', {code: '1234', ...data}, read().version);
  const custom = [12, 12, 6, 6];
  reset({distribution: custom});
  const small = save(start.participants.slice(0, 2));
  assert.deepEqual(small.distribution, [2, 2, 1, 1]);
  assert.throws(() => reset({distribution: custom}), /invalid_distribution/);
  assert.deepEqual(read(), small);
  save(['One']);
  reset({distribution: read().distribution});
  assert.deepEqual(save(start.participants).distribution, custom);
  save(['One']);
  assert.deepEqual(reset().distribution, [2, 1, 0, 0]);
  for (let i = 0; i < 3; i++) {
    play(store, 'game', 'spin', {participant: 'One'}, read().version, i * interval);
  }
  assert.equal(read().remaining, 0);
  assert.equal(read().players[0].remaining, 0);
  assert.throws(() => save(start.participants), /roster_locked/);
});

test('Saving player names requires a valid admin code even after verification', () => {
  const {store, start, read} = evening();
  const items = ['New Player', ...start.participants.slice(1)];
  play(store, 'game', 'verify', {code: '1234'});
  for (const code of [undefined, '', 'wrong', 1234]) {
    assert.throws(() => play(store, 'game', 'participants', {items, code}, 0), /forbidden/);
  }
  assert.deepEqual(read(), start);
  play(store, 'game', 'participants', {items, code: '1234'}, 0);
  assert.deepEqual(read().participants, items);
  assert.ok(!('code' in JSON.parse(store.getItem('game'))));
});

test('Player photos survive reloads and resets until the admin removes them', () => {
  const {store, start, read, spin} = evening();
  const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYG'
    + 'BgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEA'
    + 'AAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAGBxABAAAAAAAAAAAAAAAAAAAAABEBAAAA'
    + 'AAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsATX9//9k=';
  const empty = Array(12).fill(null);
  const avatars = [photo, ...empty.slice(1)];
  const data = {items: start.participants, code: '1234', avatars};
  play(store, 'game', 'participants', data, 0);
  assert.deepEqual(read().avatars, avatars);
  spin(1);
  assert.throws(() => play(store, 'game', 'participants', {...data, avatars: empty}, 2), /roster_locked/);
  play(store, 'game', 'reset', {code: data.code}, 2);
  assert.deepEqual(read().avatars, avatars);
  play(store, 'game', 'participants', {...data, avatars: empty}, 3);
  assert.deepEqual(read().avatars, empty);
});

test('Invalid photos cannot replace the roster or load remote images from a save', () => {
  const {store, start, read} = evening();
  const invalid = ['https://example.com/avatar.jpg', 'data:image/svg+xml;base64,AAAA',
    'data:image/jpeg;base64,!!!', 'data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,' + 'A'.repeat(12000)];
  for (const avatars of [null, [], ...invalid.map(value => [value, ...Array(11).fill(null)])]) {
    const data = {items: start.participants, code: '1234', avatars};
    assert.throws(() => play(store, 'game', 'participants', data, 0), /invalid_avatar/);
  }
  assert.deepEqual(read(), start);
  const saved = JSON.parse(store.getItem('game'));
  saved.avatars = Array(12).fill(invalid[0]);
  store.setItem('game', JSON.stringify(saved));
  assert.throws(read, /corrupt/);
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
