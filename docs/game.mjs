export const symbols = ['gift', 'bell', 'tree', 'santa', 'snowflake', 'candy', 'star'];
const defaults = ['Аня', 'Миша', 'Саша', 'Даша', 'Никита', 'Оля', 'Илья', 'Катя', 'Дима', 'Настя', 'Женя', 'Лёша'];
export const defaultDistribution = Object.freeze([23, 9, 3, 1]);
export const spinsPerPlayer = 3;
export const maxAvatarLength = 12_000;
const jpegPrefix = 'data:image/jpeg;base64,';
const tiers = ['loss', 'small', 'medium', 'jackpot'];
const matches = [0, 3, 4, 5];
const lines = [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2]];
const cooldown = 90 * 60 * 1000;
const winLimit = 5;

function randomIndex(size) {
  const value = new Uint32Array(1);
  const range = 2 ** 32;
  do crypto.getRandomValues(value); while (value[0] >= range - range % size);
  return value[0] % size;
}

function validDistribution(counts, total) {
  return Array.isArray(counts) && counts.length === tiers.length
    && tiers.every((_, i) => Number.isSafeInteger(counts[i]) && counts[i] >= 0)
    && counts.reduce((sum, count) => sum + count, 0) === total;
}

export function distributionFor(playerCount, weights = defaultDistribution) {
  const total = playerCount * spinsPerPlayer;
  const sum = weights.reduce((a, b) => a + b, 0);
  const scaled = weights.map(weight => weight * total);
  const counts = scaled.map(value => Math.floor(value / sum));
  // Assign leftover draws by largest remainder, favoring higher prizes on ties.
  const order = scaled.map((_, i) => i).sort((a, b) => (scaled[b] % sum) - (scaled[a] % sum) || b - a);
  const extra = total - counts.reduce((a, b) => a + b, 0);
  for (const index of order.slice(0, extra)) counts[index]++;
  return counts;
}

function rebuildPool(game, weights) {
  const counts = distributionFor(game.participants.length, weights);
  // Keep the unrounded proportions across successive roster changes.
  if (counts.every((count, i) => count === weights[i])) delete game.prizeWeights;
  else game.prizeWeights = weights;
  game.distribution = counts;
  game.pool = newPool(counts);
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

export function normalizeName(value) {
  return value.trim().replace(/\s+/gu, ' ').normalize();
}

function validateNames(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('invalid_list');
  const seen = new Set();
  return items.map(value => {
    if (typeof value !== 'string') throw new Error('invalid_item');
    const name = normalizeName(value);
    if (!name || [...name].length > 64 || /[\p{Cc}\p{Cs}]/u.test(name)) throw new Error('invalid_item');
    const key = name.toUpperCase();
    if (seen.has(key)) throw new Error('duplicate');
    seen.add(key);
    return name;
  });
}

function validateAvatars(avatars, count) {
  if (!Array.isArray(avatars) || avatars.length !== count) throw new Error('invalid_avatar');
  for (const value of avatars) {
    if (value === null) continue;
    if (typeof value !== 'string' || value.length > maxAvatarLength || !value.startsWith(jpegPrefix)) {
      throw new Error('invalid_avatar');
    }
    let bytes;
    try {
      bytes = atob(value.slice(jpegPrefix.length));
    } catch {
      throw new Error('invalid_avatar');
    }
    if (!bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) throw new Error('invalid_avatar');
  }
  return avatars;
}

function playerStats({participants, history}) {
  const players = participants.map(name => ({name, remaining: spinsPerPlayer, balance: 0, nextAt: null}));
  const byName = new Map(players.map(player => [player.name, player]));
  for (const entry of history) {
    const player = byName.get(entry.participant);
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
    const names = new Set(game.participants);
    const total = names.size * spinsPerPlayer;
    if ('avatars' in game) validateAvatars(game.avatars, names.size);
    if (!('distribution' in game)) game.distribution = defaultDistribution;
    if ('prizeWeights' in game) {
      const sum = game.prizeWeights.reduce((a, b) => a + b, 0);
      if (!validDistribution(game.prizeWeights, sum) || sum <= 0 || !Number.isSafeInteger(sum * total)) {
        throw new Error('corrupt');
      }
      const expected = distributionFor(names.size, game.prizeWeights);
      if (expected.some((value, i) => game.distribution[i] !== value)) throw new Error('corrupt');
    }
    const amounts = [...game.pool, ...game.history.map(entry => entry.amount)];
    const valid = Number.isSafeInteger(game.version) && game.version >= 0 && Array.isArray(game.pool)
      && validDistribution(game.distribution, total) && amounts.length === total
      && game.distribution.every((n, i) => amounts.filter(value => value === i).length === n)
      && game.history.every(entry => names.has(entry.participant) && entry.tier === tiers[entry.amount]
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
    const count = game.participants.length;
    if ('avatars' in data) game.avatars = validateAvatars(data.avatars, count);
    else delete game.avatars;
    if (game.pool.length !== count * spinsPerPlayer) rebuildPool(game, game.prizeWeights ?? game.distribution);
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
    const {distribution} = data;
    if (distribution !== undefined && !validDistribution(distribution, game.participants.length * spinsPerPlayer)) {
      throw new Error('invalid_distribution');
    }
    const unchanged = distribution?.every((count, i) => count === game.distribution[i]);
    const weights = unchanged ? game.prizeWeights ?? game.distribution : distribution;
    rebuildPool(game, weights ?? defaultDistribution);
    game.history = [];
    delete game.board;
  } else {
    throw new Error('invalid_request');
  }
  game.version++;
}

export function play(storage, key, action, data, version, now = Date.now()) {
  if (action === 'verify' || action === 'reset' || action === 'participants') {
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
