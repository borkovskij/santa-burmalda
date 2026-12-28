import {play, symbols} from './game.mjs';

const $ = selector => document.querySelector(selector);
const api = $('meta[name="game-api"]')?.content;
const storageKey = `santa-burmalda:v1:${new URL('.', import.meta.url).pathname}`;
const spinButton = $('#spin');
const lever = $('.lever');
const reels = [...document.querySelectorAll('.reels div')];
const dancer = $('#dancer');
const edges = ['left', 'right', 'top', 'bottom'];
const editor = $('#editor');
const items = $('#items');
const picker = $('#picker');
const cards = $('#cards');
const choose = $('#choose');
const avatars = [...symbols, 'snowman', 'bauble', 'mitten', 'hat', 'stocking'];
const labels = {small: 'Три в ряд', medium: 'Четыре в ряд', jackpot: 'Джекпот', loss: 'Без выигрыша'};
const reactions = {
  loss: {image: 'cat', lines: ['Это всё из-за ёлки?', 'Дед, мы так не договаривались', 'Подарок в пути. Пешком.']},
  small: {image: 'goose', lines: ['На мандарин хватит', 'Гусь одобряет', 'Мелочь, а на душе плюс']},
  medium: {image: 'star', lines: ['Дед Мороз на связи', 'Удвоили вайб']},
  jackpot: {image: 'santa', lines: ['Главный спонсор ёлки!', 'Санта в шоке!']},
};
const initialBoard = {
  columns: [
    ['bell', 'gift', 'snowflake'], ['candy', 'tree', 'star'], ['santa', 'star', 'gift'],
    ['tree', 'bell', 'candy'], ['gift', 'snowflake', 'tree'],
  ],
  hits: [],
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const errors = {
  duplicate: 'В списке есть одинаковые имена.',
  invalid_item: 'В каждой строке должно быть от 1 до 64 символов.',
  invalid_list: 'Для игры нужны ровно 12 участников.',
  roster_locked: 'После первой прокрутки нельзя менять состав.',
  stale: 'Игра изменилась в другой вкладке. Данные обновлены, проверьте историю.',
  empty: 'Все 36 прокруток использованы.',
  cooldown: 'Ещё не прошло 90 минут с предыдущей прокрутки.',
  unavailable: 'Игрок недоступен или попытки закончились.',
  forbidden: 'Неверный код администратора.',
  corrupt: 'Сохранение повреждено. Данные не перезаписаны.',
  storage: 'Не удалось сохранить игру. Проверьте доступ к хранилищу сайта и свободное место.',
  unsupported: 'Откройте игру по HTTPS в актуальной версии браузера.',
};
let state;
let selectedPlayer = null;
let busy = false;
let sound = true;
let audio;
let output;
const tracks = new Map();
let activeTrack;
let noticeTimer;
let clockOffset = 0;

async function request(action = 'state', data = {}) {
  if (!api) {
    if (!navigator.locks) throw new Error('unsupported');
    // Serialize the entire read-modify-write across tabs of this game.
    return navigator.locks.request(storageKey, () => {
      try {
        return play(localStorage, storageKey, action, data, state?.version);
      } catch (error) {
        if (error instanceof DOMException) throw new Error('storage');
        throw error;
      }
    });
  }
  const options = action === 'state' ? {} : {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({version: state.version, ...data}),
  };
  const response = await fetch(`${api}${action}`, {...options, signal: AbortSignal.timeout(10000)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  clockOffset = result.serverTime - Date.now();
  return result;
}

function secondsLeft(player) {
  if (player.nextAt === null) return 0;
  return Math.max(0, Math.ceil((player.nextAt - Date.now() - clockOffset) / 1000));
}

function countdown(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

function canPlay(player) {
  return player && player.remaining > 0 && secondsLeft(player) === 0;
}

function avatar(player) {
  return avatars[state.players.indexOf(player)];
}

function updateTimers() {
  if (!state?.remaining || busy || state.players.length !== 12) return;
  if (!selectedPlayer) {
    $('#details').textContent = `Могут играть: ${state.players.filter(canPlay).length} из 12`;
  }
  if (!picker.open) return;
  state.players.forEach((player, index) => {
    const card = cards.children[index];
    const seconds = secondsLeft(player);
    card.disabled = !player.remaining || seconds > 0;
    card.querySelector('.status').textContent = !player.remaining ? 'Завершено'
      : seconds ? countdown(seconds) : 'Можно играть';
  });
}

function showPlayers() {
  cards.replaceChildren(...state.players.map(player => {
    const card = $('#card').content.firstElementChild.cloneNode(true);
    card.querySelector('img').src = `${avatar(player)}.svg`;
    card.querySelector('strong').textContent = player.name;
    card.querySelector('.attempts').textContent = `Попытки: ${player.remaining}/3`;
    card.querySelector('.balance').textContent = player.balance;
    card.setAttribute('aria-pressed', String(player === selectedPlayer));
    card.onclick = () => {
      selectedPlayer = player;
      picker.close();
      render();
      spinButton.focus({preventScroll: true});
    };
    return card;
  }));
  picker.showModal();
  updateTimers();
}

function render() {
  for (const id of ['participants', 'pool', 'history', 'rules', 'restart']) {
    $('#' + id).disabled = busy || !state;
  }
  choose.disabled = busy;
  spinButton.disabled = lever.disabled = busy || !state?.remaining || !canPlay(selectedPlayer);
  $('.machine').classList.toggle('busy', busy);
  if (busy) {
    spinButton.textContent = 'Крутим…';
    return;
  }
  showBoard(state?.board ?? initialBoard);
  const player = selectedPlayer;
  spinButton.classList.toggle('small', !player);
  spinButton.textContent = player ? 'Крутить' : state?.remaining === 0 ? 'Вечер окончен' : 'Ждём игрока';
  $('#choose img').src = player ? `${avatar(player)}.svg` : 'santa.svg';
  $('#current').textContent = player?.name ?? 'Кто играет?';
  $('#details').textContent = '';
  $('#choice').textContent = player ? 'Сменить' : 'Выбрать игрока';
  if (!state) {
    $('#current').textContent = api ? 'Нет связи' : 'Игра недоступна';
    $('#choice').textContent = 'Повторить';
    return;
  }
  $('#participants b').textContent = state.players.length;
  $('#pool b').textContent = state.remaining;
  if (state.players.length !== 12) {
    $('#current').textContent = 'Нужно 12 игроков';
    $('#choice').textContent = 'Ввести имена';
  } else if (!state.remaining) {
    $('#current').textContent = 'Вечер окончен';
    $('#choice').textContent = 'Итоги вечера';
  } else if (player) {
    $('#details').textContent = `Попытки: ${player.remaining}/3 · Коины: ${player.balance}/5`;
  }
  updateTimers();
}

setInterval(updateTimers, 1000);

function notify(text) {
  const notice = $('#notice');
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 7000);
}

async function refresh() {
  selectedPlayer = null;
  choose.disabled = true;
  try {
    state = await request();
    $('#notice').hidden = true;
  } catch (error) {
    state = null;
    notify(errors[error.message] || (api ? 'Нет связи с сервером. Проверьте подключение и повторите загрузку.'
      : 'Не удалось открыть сохранение в этом браузере.'));
  }
  render();
}

async function handleError(error, dialog) {
  const message = errors[error.message];
  if (dialog && message && error.message !== 'stale') {
    dialog.querySelector('.error').textContent = message;
    return;
  }
  dialog?.close();
  await refresh();
  if (state) notify(message || 'Не удалось подтвердить операцию. Проверьте списки и историю.');
}

function tone(frequency) {
  if (!sound || !audio) return;
  const start = audio.currentTime;
  const end = start + .12;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(.11, start + .008);
  gain.gain.exponentialRampToValueAtTime(.001, end);
  oscillator.connect(gain).connect(output);
  oscillator.start(start);
  oscillator.stop(end);
}

function enableAudio() {
  if (!sound || !window.AudioContext) return;
  try {
    if (!audio) {
      audio = new AudioContext();
      output = audio.createGain();
      output.connect(audio.destination);
    }
    if (audio.state === 'suspended') audio.resume().catch(error => console.warn('Audio blocked', error));
  } catch (error) {
    audio = null;
    console.warn('Audio unavailable', error);
  }
}

function stopTrack() {
  if (activeTrack?.buffer) activeTrack.stop();
  activeTrack = null;
}

async function playTrack(name) {
  stopTrack();
  if (!sound || !audio) return;
  try {
    const source = audio.createBufferSource();
    activeTrack = source;
    if (!tracks.has(name)) {
      const response = await fetch(`${name}.mp3`, {signal: AbortSignal.timeout(1500)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      tracks.set(name, await audio.decodeAudioData(await response.arrayBuffer()));
    }
    // The result may have been dismissed while its clip was loading.
    if (!sound || activeTrack !== source) return;
    source.buffer = tracks.get(name);
    source.connect(output);
    source.start();
  } catch (error) {
    console.warn(`Audio unavailable: ${name}`, error);
  }
}

$('#sound').addEventListener('click', event => {
  sound = !sound;
  if (output) output.gain.value = sound ? 1 : 0;
  event.currentTarget.querySelector('use').setAttribute('href', sound ? '#audio' : '#mute');
  event.currentTarget.setAttribute('aria-label', sound ? 'Выключить звук' : 'Включить звук');
  enableAudio();
  tone(880);
});

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function makeImage(symbol) {
  const image = new Image();
  image.src = `${symbol}.svg`;
  image.alt = '';
  return image;
}

function showBoard(board) {
  reels.forEach((reel, col) => reel.replaceChildren(...board.columns[col].map(makeImage)));
  for (const [col, row] of board.hits) reels[col].children[row].classList.add('hit');
  $('.reels').classList.toggle('won', board.hits.length > 0);
}

async function animate(board) {
  if (reducedMotion.matches) return;
  await playTrack('spin');
  $('.reels').classList.remove('won');
  for (const [index, reel] of reels.entries()) {
    const strip = document.createElement('span');
    for (let i = 0; i < symbols.length + 3; i++) {
      strip.append(makeImage(symbols[(i + index) % symbols.length]));
    }
    reel.replaceChildren(strip);
  }
  // The last reel stops at the end of the 5.4-second audio clip.
  const firstStopMs = 3600;
  const stopGapMs = 450;
  dancer.style.animationDuration = `${firstStopMs + (reels.length - 1) * stopGapMs}ms`;
  dancer.dataset.edge = edges[Math.floor(Math.random() * edges.length)];
  try {
    await wait(firstStopMs);
    for (const [index, reel] of reels.entries()) {
      if (index > 0) await wait(stopGapMs);
      reel.replaceChildren(...board.columns[index].map(makeImage));
    }
  } finally {
    stopTrack();
    delete dancer.dataset.edge;
  }
  showBoard(board);
  await wait(board.hits.length ? 900 : 450);
}

function confetti() {
  if (reducedMotion.matches) return;
  const canvas = $('#winner canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = canvas.clientWidth;
  canvas.height = canvas.clientHeight;
  const colors = ['#ffbb15', '#de1230', '#43be9a', '#2775e9'];
  const pieces = Array.from({length: 75}, (_, i) => ({
    x: Math.random() * canvas.width, y: -Math.random() * 450, speed: .25 + Math.random() * .22,
    color: colors[i % colors.length],
  }));
  const start = performance.now();
  function frame(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!$('#winner').open || elapsed > 4000) return;
    for (const p of pieces) {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x + Math.sin(elapsed / 220 + p.y) * 24, p.y + elapsed * p.speed, 6, Math.cos(elapsed / 120 + p.x) * 10);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

async function spin() {
  if (busy || !state?.remaining || !canPlay(selectedPlayer) || $('dialog[open]')) return;
  busy = true;
  render();
  try {
    enableAudio();
    const next = await request('spin', {participant: selectedPlayer.name});
    await animate(next.board);
    state = next;
    const result = state.history.at(-1);
    const lost = result.tier === 'loss';
    $('#winner-title').textContent = result.participant;
    $('.outcome').textContent = labels[result.tier] + (lost ? '' : '!');
    $('.award').textContent = lost ? '' : payoutText(result);
    const player = state.players.find(person => person.name === result.participant);
    $('#payment').textContent = `Коинов: ${player.balance} из 5 · Попыток осталось: ${player.remaining}`;
    const {image, lines} = reactions[result.tier];
    $('#winner img').src = `${image}.svg`;
    $('.reaction').textContent = lines[Math.floor(Math.random() * lines.length)];
    $('#winner').dataset.tier = result.tier;
    $('#winner .primary').textContent = state.remaining ? 'Продолжить' : 'Итоги вечера';
    $('#winner').showModal();
    playTrack(result.tier);
    if (!lost) confetti();
  } catch (error) {
    await handleError(error);
  } finally {
    selectedPlayer = null;
    busy = false;
    render();
  }
}

spinButton.addEventListener('click', spin);
lever.addEventListener('click', spin);
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || $('dialog[open]') || event.target.closest('nav, #rules, #choose') || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (!event.repeat) spin();
});

function coins(amount) {
  return `${amount} ${['коинов', 'коин', 'коина', 'коина'][amount]}`;
}

function payoutText(entry) {
  return entry.payout === entry.amount ? `+${coins(entry.payout)}`
    : `Выпало: ${entry.amount} · Начислено: ${entry.payout} (лимит 5 коинов)`;
}

$('#pool').onclick = $('#rules').onclick = () => {
  $('#local-info').hidden = Boolean(api);
  const chances = $('#chances');
  chances.replaceChildren();
  const total = state.distribution.reduce((sum, count) => sum + count, 0);
  state.distribution.forEach((count, amount) => {
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = coins(amount) + (amount === 3 ? ' · Джекпот' : '');
    const percent = (100 * count / total).toLocaleString('ru', {maximumFractionDigits: 1});
    value.textContent = `${count} из ${total} · ${percent}%`;
    chances.append(label, value);
  });
  $('#guide').showModal();
};

function lines() {
  return items.value.split('\n').map(line => line.trim()).filter(Boolean);
}

function updateCount() {
  $('#count').textContent = `В списке: ${lines().length} из 12`;
  $('#editor .error').textContent = '';
}

function editPlayers() {
  items.value = state.participants.join('\n');
  updateCount();
  editor.showModal();
  items.focus();
}

choose.onclick = () => {
  if (!state) return refresh();
  if (state.players.length !== 12) return editPlayers();
  if (!state.remaining) return showRanking();
  showPlayers();
};

$('#participants').onclick = () => {
  if (!state.history.length) return editPlayers();
  choose.click();
};

items.oninput = updateCount;
$('#clear').onclick = () => {
  items.value = '';
  updateCount();
  items.focus();
};

async function save(dialog, action, data) {
  dialog.oncancel = event => event.preventDefault();
  const controls = dialog.querySelectorAll('button, textarea, input');
  controls.forEach(element => { element.disabled = true; });
  try {
    state = await request(action, data);
    selectedPlayer = null;
    render();
    dialog.close();
  } catch (error) {
    await handleError(error, dialog);
  } finally {
    dialog.oncancel = null;
    controls.forEach(element => { element.disabled = false; });
  }
}

$('#editor form').onsubmit = event => {
  event.preventDefault();
  save(editor, 'participants', {items: lines()});
};

function gameSummary() {
  const total = state.players.reduce((sum, player) => sum + player.balance, 0);
  return `Прокруток: ${state.history.length} из 36 · Выдано коинов: ${total} из 18`;
}

function showRanking() {
  $('#standings-title').textContent = state.remaining ? 'Рейтинг игроков' : 'Итоги вечера';
  $('#totals').textContent = gameSummary();
  const body = $('#standings tbody');
  body.replaceChildren();
  const ranked = [...state.players].sort((a, b) => b.balance - a.balance);
  let rank = 0;
  ranked.forEach((player, index) => {
    if (player.balance !== ranked[index - 1]?.balance) rank = index + 1;
    const row = body.insertRow();
    row.insertCell().textContent = rank;
    row.insertCell().append(makeImage(avatar(player)), player.name);
    row.insertCell().textContent = player.balance;
    if (rank === 1 && player.balance > 0) row.classList.add('leader');
  });
  $('#standings').showModal();
}

$('#ranking').onclick = showRanking;
$('#winner').onclose = () => {
  stopTrack();
  if (!state.remaining) showRanking();
};

$('#history').onclick = () => {
  const list = $('#results ol');
  list.replaceChildren();
  $('#history-summary').textContent = gameSummary();
  for (const entry of [...state.history].reverse()) {
    const row = document.createElement('li');
    const winner = document.createElement('b');
    winner.textContent = entry.participant;
    const prize = document.createElement('span');
    prize.textContent = entry.amount ? `${labels[entry.tier]} · ${payoutText(entry)}` : labels.loss;
    const time = document.createElement('time');
    time.dateTime = new Date(entry.time).toISOString();
    time.textContent = new Date(entry.time).toLocaleTimeString('ru', {hour: '2-digit', minute: '2-digit'});
    row.append(winner, prize, time);
    list.append(row);
  }
  $('#results').showModal();
};

$('#restart').onclick = () => {
  $('#confirm .error').textContent = '';
  $('#confirm').showModal();
  $('#code').focus();
};
$('#confirm').onclose = () => { $('#code').value = ''; };
$('#confirm form').onsubmit = event => {
  event.preventDefault();
  save($('#confirm'), 'reset', {code: $('#code').value});
};
for (const button of document.querySelectorAll('.close')) {
  button.onclick = () => button.closest('dialog').close();
}
refresh();
