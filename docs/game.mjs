export const symbols = ['gift', 'bell', 'tree', 'santa', 'snowflake', 'candy', 'star'];
const defaults = ['Аня', 'Миша', 'Саша', 'Даша', 'Никита', 'Оля', 'Илья', 'Катя', 'Дима', 'Настя', 'Женя', 'Лёша'];
export const defaultDistribution = Object.freeze([23, 9, 3, 1]);
export const totalSpins = defaultDistribution.reduce((sum, count) => sum + count, 0);
const tiers = ['loss', 'small', 'medium', 'jackpot'];
const matches = [0, 3, 4, 5];
const lines = [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2]];
const cooldown = 90 * 60 * 1000;
const winLimit = 5;

function randomIndex(size) {
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte); while (byte[0] >= 256 - 256 % size);
  return byte[0] % size;
}

function validDistribution(counts) {
  return Array.isArray(counts) && counts.length === tiers.length
    && tiers.every((_, i) => Number.isInteger(counts[i]) && counts[i] >= 0)
    && counts.reduce((sum, count) => sum + count, 0) === totalSpins;
}

function newPool(distribution) {
  const pool = distribution.flatMap((count, amount) => Array(count).fill(amount));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function makeBoard(amount) {
  const length = matches[amount];
  const line = lines[randomIndex(lines.length)];
  const start = randomIndex(6 - length);
  const winner = length ? symbols[randomIndex(symbols.length)] : null;
  const hits = [];
  const columns = [];
  for (let col = 0; col < 5; col++) {
    const column = [];
    for (let row = 0; row < 3; row++) {
      if (col >= start && col < start + length && row === line[col]) {
        column.push(winner);
        hits.push([col, row]);
        continue;
      }
      // Reserve the winning symbol and block accidental triples on every payline.
      const excluded = new Set([winner, ...column]);
      if (col >= 2) {
        for (const path of lines) {
          const previous = columns[col - 1][path[col - 1]];
          if (path[col] === row && previous === columns[col - 2][path[col - 2]]) excluded.add(previous);
        }
      }
      const choices = symbols.filter(symbol => !excluded.has(symbol));
      column.push(choices[randomIndex(choices.length)]);
    }
    columns.push(column);
  }
  return {columns, hits};
}

function validateNames(items) {
  if (!Array.isArray(items) || items.length !== defaults.length) throw new Error('invalid_list');
  const seen = new Set();
  return items.map(value => {
    if (typeof value !== 'string') throw new Error('invalid_item');
    const name = value.trim().replace(/\s+/gu, ' ').normalize();
    if (!name || [...name].length > 64 || /[\p{Cc}\p{Cs}]/u.test(name)) throw new Error('invalid_item');
    const key = name.toUpperCase();
    if (seen.has(key)) throw new Error('duplicate');
    seen.add(key);
    return name;
  });
}

function playerStats({participants, history}) {
  const players = participants.map(name => ({name, remaining: 3, balance: 0, nextAt: null}));
  for (const entry of history) {
    const player = players.find(item => item.name === entry.participant);
    player.remaining--;
    player.balance += entry.payout;
    player.nextAt = player.remaining ? entry.time + cooldown : null;
  }
  return players;
}

function restore(raw) {
  try {
    const game = JSON.parse(raw);
    validateNames(game.participants);
    if (!('distribution' in game)) game.distribution = defaultDistribution;
    const amounts = [...game.pool, ...game.history.map(entry => entry.amount)];
    const valid = Number.isSafeInteger(game.version) && game.version >= 0 && Array.isArray(game.pool)
      && validDistribution(game.distribution) && amounts.length === totalSpins
      && game.distribution.every((n, i) => amounts.filter(value => value === i).length === n)
      && game.history.every(entry => game.participants.includes(entry.participant) && entry.tier === tiers[entry.amount]
        && Number.isInteger(entry.payout) && entry.payout >= 0 && entry.payout <= entry.amount
        && Number.isFinite(new Date(entry.time).getTime()));
    if (!valid) throw new Error('corrupt');
    if (game.history.length) {
      const {columns, hits} = game.board;
      if (columns.length !== 5 || !columns.every(col => col.length === 3 && col.every(symbol => symbols.includes(symbol)))
          || hits.length !== matches[game.history.at(-1).amount] || !hits.every(([x, y]) => columns[x]?.[y])) {
        throw new Error('corrupt');
      }
    } else {
      delete game.board;
    }
    return game;
  } catch {
    throw new Error('corrupt');
  }
}

function update(game, action, data, now) {
  if (action === 'participants') {
    if (game.history.length) throw new Error('roster_locked');
    game.participants = validateNames(data.items);
  } else if (action === 'spin') {
    if (!game.pool.length) throw new Error('empty');
    const player = playerStats(game).find(item => item.name === data.participant);
    if (!player?.remaining) throw new Error('unavailable');
    if (player.nextAt > now) throw new Error('cooldown');
    const amount = game.pool.pop();
    const payout = Math.min(amount, winLimit - player.balance);
    game.history.push({participant: player.name, amount, payout, tier: tiers[amount], time: now});
    game.board = makeBoard(amount);
  } else if (action === 'reset') {
    const {distribution = defaultDistribution} = data;
    if (!validDistribution(distribution)) throw new Error('invalid_distribution');
    game.distribution = distribution;
    game.pool = newPool(distribution);
    game.history = [];
    delete game.board;
  } else {
    throw new Error('invalid_request');
  }
  game.version++;
}

export function play(storage, key, action, data, version, now = Date.now()) {
  if (action === 'verify' || action === 'reset') {
    if (data?.code !== '1234') throw new Error('forbidden');
    if (action === 'verify') return {verified: true};
  }
  const raw = storage.getItem(key);
  const game = raw === null ? {
    participants: defaults, history: [], distribution: defaultDistribution, pool: newPool(defaultDistribution), version: 0,
  } : restore(raw);
  if (action !== 'state') {
    if (version !== game.version || raw === null) throw new Error('stale');
    update(game, action, data, now);
  }
  const {pool, ...state} = game;
  const players = playerStats(game);
  if (raw === null || action !== 'state') storage.setItem(key, JSON.stringify(game));
  return {...state, players, remaining: pool.length};
}
