import {distributionFor, play, spinsPerPlayer, symbols} from './game.mjs';
import {avatarUrl, fillRoster, readRoster} from './roster.js';
import {celebrate, scatterCoins} from './effects.js';

const $ = selector => document.querySelector(selector);
const api = $('meta[name="game-api"]')?.content;
const storageKey = `santa-burmalda:v1:${new URL('.', import.meta.url).pathname}`;
const spinButton = $('#spin');
const lever = $('.lever');
const machine = $('.machine');
const main = $('main');
const score = $('#score');
const cat = $('.cat img');
const goose = $('.goose img');
const reels = [...document.querySelectorAll('.reels div')];
const dancer = $('#dancer');
const edges = ['left', 'right', 'top', 'bottom'];
const adminDialog = $('#confirm');
const adminTitle = $('#admin-title');
const adminSubmit = $('#confirm .primary');
const codeInput = $('#code');
const resetSettings = $('.prize-pool');
let adminAction;
const editor = $('#editor');
const items = $('#items');
const picker = $('#picker');
const cards = $('#cards');
const choose = $('#choose');
const labels = {small: 'Три в ряд', medium: 'Четыре в ряд', jackpot: 'Джекпот', loss: 'Без выигрыша'};
const reactions = {
  loss: ['Это из-за\nёлки?', 'Зато есть\nмандарины!'],
  small: ['На мандарин\nхватит!', 'Гусь\nодобряет!'],
  medium: ['Четыре\nподряд!', 'Удвоили\nвайб!'],
  jackpot: ['Санта\nв шоке!', 'Аж очки\nслетели!'],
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
  invalid_avatar: 'Проверьте фотографии участников. Используйте JPG, PNG или WebP до 10 МБ.',
  invalid_list: 'Добавьте хотя бы одного игрока.',
  roster_size: 'Список с фото слишком большой. Уберите часть фотографий и попробуйте снова.',
  invalid_distribution: 'Укажите целое число в пределах количества прокруток.',
  roster_locked: 'После первой прокрутки нельзя менять состав.',
  stale: 'Игра изменилась в другой вкладке. Данные обновлены, проверьте историю.',
  empty: 'Все прокрутки использованы.',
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
  if (response.status === 413 && action === 'participants') throw new Error('roster_size');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  if (result.serverTime !== undefined) clockOffset = result.serverTime - Date.now();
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
  const index = state.players.indexOf(player);
  return avatarUrl(index, state.avatars?.[index]);
}

function updateTimers() {
  if (!state?.remaining || busy) return;
  if (!selectedPlayer && score.hidden) {
    $('#details').textContent = `Могут играть: ${state.players.filter(canPlay).length} из ${state.players.length}`;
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
  cards.replaceChildren(...state.players.map((player, index) => {
    const card = $('#card').content.firstElementChild.cloneNode(true);
    card.querySelector('img').src = avatarUrl(index, state.avatars?.[index]);
    card.querySelector('strong').textContent = player.name;
    card.querySelector('.attempts').textContent = `Попытки: ${player.remaining}/${spinsPerPlayer}`;
    card.querySelector('.balance').textContent = player.balance;
    card.setAttribute('aria-pressed', String(player === selectedPlayer));
    card.onclick = () => {
      resetEffects();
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

function showResult(entry) {
  const player = state.players.find(person => person.name === entry.participant);
  main.dataset.tier = entry.tier;
  $('#result-title').textContent = labels[entry.tier] + (entry.amount ? '!' : '');
  $('#score img').src = avatar(player);
  $('#scorer').textContent = player.name;
  $('#score-coins').textContent = player.balance;
  $('#score-spins').textContent = `${player.remaining}/${spinsPerPlayer}`;
  $('#award').textContent = `${entry.payout ? '+' : ''}${coins(entry.payout)}`;
  $('#drawn').hidden = entry.payout === entry.amount;
  $('#drawn').textContent = `Выпало: ${coins(entry.amount)}`;
}

function render() {
  for (const id of ['participants', 'pool', 'history', 'rules', 'restart']) {
    $('#' + id).disabled = busy || !state;
  }
  choose.disabled = busy;
  lever.disabled = busy || !state?.remaining || !canPlay(selectedPlayer);
  machine.classList.toggle('busy', busy);
  if (busy) {
    spinButton.disabled = true;
    spinButton.textContent = 'Крутим…';
    return;
  }
  showBoard(state?.board ?? initialBoard);
  const player = selectedPlayer;
  const result = !player && state?.history.at(-1);
  choose.hidden = $('#slogan').hidden = Boolean(result);
  score.hidden = $('#result-title').hidden = !result;
  spinButton.disabled = !result && lever.disabled;
  spinButton.classList.toggle('small', !player && !result);
  spinButton.classList.toggle('next', Boolean(result));
  if (result) {
    spinButton.textContent = state.remaining ? 'Следующий игрок' : 'Итоги вечера';
    spinButton.setAttribute('aria-haspopup', 'dialog');
  } else {
    delete main.dataset.tier;
    spinButton.removeAttribute('aria-haspopup');
    spinButton.textContent = player ? 'Крутить' : 'Ждём игрока';
  }
  $('#choose img').src = player ? avatar(player) : 'santa.svg';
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
  updateNews(state.history);
  if (result) {
    showResult(result);
  } else if (player) {
    $('#details').textContent = `Попытки: ${player.remaining}/${spinsPerPlayer} · Коины: ${player.balance}`;
  }
  updateTimers();
}

setInterval(updateTimers, 1000);

const dialogues = [
  ['Санта,\nя не шалил!', 'А ёлку\nкто снёс?'],
  ['Где мой\nподарок?', 'Под ёлкой.\nБыл.'],
  ['Загадай\nжелание!', 'Ещё тазик\nоливье!'],
  ['Снег\nзаказывал?', 'Я просил\nконфетти!'],
  ['Я весь год\nбыл лапой!', 'А кто съел\nикру?'],
];
let exchange = 0;
function chat([question, answer]) {
  $('.cat span').textContent = question;
  $('.goose span').textContent = answer;
}
setInterval(() => {
  if (busy || machine.dataset.result || document.hidden || reducedMotion.matches || $('dialog[open]')) return;
  exchange = (exchange + 1) % dialogues.length;
  chat(dialogues[exchange]);
}, 8500);

const bulletins = {
  loss: 'Ноль коинов. Зато мандарины пока бесплатные.',
  small: 'Три в ряд! В копилке зазвенело.',
  medium: 'Четыре в ряд! Гусь требует мастер-класс.',
  jackpot: 'Джекпот! В бюджете Деда Мороза объявлен режим экономии.',
};
let lastBroadcast;
function updateNews(history) {
  if (lastBroadcast === history) return;
  lastBroadcast = history;
  const headlines = history.slice(-4).reverse().map(entry => {
    const score = entry.amount ? ` (${payoutText(entry)})` : '';
    return `${entry.participant}${score} — ${bulletins[entry.tier]}`;
  });
  const fillers = [
    'Срочно: кот отрицает причастность к падению ёлки',
    'Курс мандарина вырос до двух горстей оливье',
    'В полночь ожидается ливень из конфетти',
    'Гусь обещал не петь. До первого припева',
  ];
  const edition = document.createElement('div');
  for (const text of [...headlines, ...fillers.slice(0, 4 - headlines.length)]) {
    const item = document.createElement('span');
    item.textContent = text;
    edition.append(item);
  }
  const copy = edition.cloneNode(true);
  copy.setAttribute('aria-hidden', 'true');
  const track = $('#headlines');
  track.replaceChildren(edition, copy);
  track.style.animationDuration = `${edition.offsetWidth / 65}s`;
}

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
    // The next player may have been selected while the clip was loading.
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

let displayedBoard;
function showBoard(board) {
  if (board === displayedBoard) return;
  displayedBoard = board;
  reels.forEach((reel, col) => {
    reel.classList.remove('landed');
    reel.replaceChildren(...board.columns[col].map(makeImage));
  });
  const points = board.hits.map(([col, row]) => {
    reels[col].children[row].classList.add('hit');
    // Include the 0.85% gutter between reels in the 500-unit viewBox.
    return `${250 + (col - 2) * 100.85},${50 + row * 100}`;
  });
  $('.payline polyline').setAttribute('points', points.join(' '));
  $('.reels').classList.toggle('won', points.length > 0);
}

function setMascots(phase) {
  // Separate image timelines so the jackpot can start after an idle or spinning pose.
  const pose = phase ? `?pose=${phase}#${phase}` : '';
  cat.src = 'cat.svg' + (phase === 'spin' || phase === 'loss' ? pose : '');
  goose.src = 'goose.svg' + (phase === 'spin' || phase === 'jackpot' ? pose : '');
}

async function animate(board) {
  if (reducedMotion.matches) return;
  setMascots('spin');
  await playTrack('spin');
  displayedBoard = null;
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
      reel.classList.add('landed');
    }
    await wait(340);
  } finally {
    stopTrack();
    delete dancer.dataset.edge;
  }
  showBoard(board);
}

let effectTimer;
let cancelParticles;

function resetEffects() {
  clearTimeout(effectTimer);
  cancelParticles?.();
  cancelParticles = null;
  machine.querySelectorAll('.flying').forEach(coin => coin.remove());
  delete machine.dataset.result;
  setMascots();
  chat(dialogues[exchange]);
  stopTrack();
}

function reveal(tier) {
  setMascots(tier);
  machine.dataset.result = tier;
  chat(reactions[tier]);
  playTrack(tier);
  effectTimer = setTimeout(resetEffects, 6000);
  if (reducedMotion.matches) return;
  if (tier === 'small') scatterCoins(machine);
  cancelParticles = celebrate($('#particles'), tier);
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
    reveal(state.history.at(-1).tier);
  } catch (error) {
    resetEffects();
    await handleError(error);
  } finally {
    selectedPlayer = null;
    busy = false;
    render();
  }
}

spinButton.addEventListener('click', () => {
  if (score.hidden) spin();
  else choosePlayer();
});
lever.addEventListener('click', spin);
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || $('dialog[open]') || event.target.closest('nav, #rules, #choose') || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (!event.repeat) spinButton.click();
});

function coins(amount) {
  return `${amount} ${['коинов', 'коин', 'коина', 'коина'][amount]}`;
}

function payoutText(entry) {
  return entry.payout === entry.amount ? `+${coins(entry.payout)}`
    : `Выпало: ${entry.amount} · Начислено: ${entry.payout}`;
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
    value.textContent = `${percent}%`;
    chances.append(label, value);
  });
  $('#guide').showModal();
};

function choosePlayer() {
  if (!state) return refresh();
  if (!state.remaining) return showRanking();
  showPlayers();
}

choose.onclick = choosePlayer;
$('#participants').onclick = () => {
  if (!state.history.length) return openAdmin('participants');
  choosePlayer();
};

async function submitDialog(dialog, action, data) {
  dialog.oncancel = event => event.preventDefault();
  const controls = dialog.querySelectorAll('button:enabled, input:enabled');
  controls.forEach(element => { element.disabled = true; });
  try {
    return await request(action, data);
  } catch (error) {
    await handleError(error, dialog);
  } finally {
    dialog.oncancel = null;
    controls.forEach(element => { element.disabled = false; });
  }
}

async function save(dialog, action, data) {
  const next = await submitDialog(dialog, action, data);
  if (!next) return;
  state = next;
  resetEffects();
  selectedPlayer = null;
  render();
  dialog.close();
}

function gameSummary() {
  return `Прокруток: ${state.history.length} из ${state.players.length * spinsPerPlayer}`;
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
    const image = new Image();
    image.src = avatar(player);
    image.alt = '';
    row.insertCell().append(image, player.name);
    row.insertCell().textContent = player.balance;
    if (rank === 1 && player.balance > 0) row.classList.add('leader');
  });
  $('#standings').showModal();
}

$('#ranking').onclick = showRanking;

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

const prizeInputs = [...document.querySelectorAll('.prize-counts input')];
let useDefaultPool = false;

function updatePool() {
  const totalSpins = state.players.length * spinsPerPlayer;
  const wins = prizeInputs.map(input => input.valueAsNumber);
  const losses = totalSpins - wins.reduce((sum, count) => sum + count, 0);
  const summary = $('#pool-summary');
  let error = '';
  if (prizeInputs.some(input => !input.validity.valid)) error = `Введите целые числа от 0 до ${totalSpins}.`;
  else if (losses < 0) error = `Не больше ${totalSpins} выигрышей. Лишних: ${-losses}.`;
  summary.textContent = error || `Без выигрыша: ${losses} из ${totalSpins}`;
  summary.classList.toggle('invalid', Boolean(error));
  adminSubmit.disabled = Boolean(error);
  return error ? null : [losses, ...wins];
}

function fillPool(distribution) {
  useDefaultPool = !distribution;
  const counts = distribution ?? distributionFor(state.players.length);
  prizeInputs.forEach((input, i) => {
    input.max = state.players.length * spinsPerPlayer;
    input.value = counts[i + 1];
  });
  updatePool();
}

$('.prize-counts').oninput = () => {
  useDefaultPool = false;
  updatePool();
};
$('#pool-defaults').onclick = () => fillPool();

function openAdmin(action) {
  adminAction = action;
  $('#confirm form').reset();
  adminTitle.textContent = action === 'participants' ? 'Участники' : 'Сброс вечера';
  $('#confirm .error').textContent = '';
  adminSubmit.textContent = 'Далее';
  adminSubmit.disabled = false;
  $('#code-label').hidden = false;
  codeInput.disabled = false;
  $('#reset-warning').hidden = true;
  for (const section of [editor, resetSettings]) {
    section.hidden = true;
    section.disabled = true;
  }
  adminDialog.showModal();
  codeInput.focus();
}

function showAdminSettings() {
  $('#confirm .error').textContent = '';
  $('#code-label').hidden = true;
  codeInput.disabled = true;
  const editing = adminAction === 'participants';
  const section = editing ? editor : resetSettings;
  section.hidden = false;
  section.disabled = false;
  if (editing) {
    fillRoster(state.participants, state.avatars);
    adminSubmit.textContent = 'Сохранить';
    adminTitle.focus();
  } else {
    adminTitle.textContent = 'Сбросить вечер?';
    $('#reset-warning').hidden = false;
    adminSubmit.textContent = 'Сбросить';
    fillPool(state.distribution);
    adminTitle.focus();
  }
}

$('#restart').onclick = () => openAdmin('reset');
adminDialog.onclose = () => {
  if (adminDialog.open) return;
  items.replaceChildren();
  $('#confirm form').reset();
};
$('#confirm form').onsubmit = async event => {
  event.preventDefault();
  if (adminSubmit.disabled) return;
  const code = codeInput.value;
  if (editor.hidden && resetSettings.hidden) {
    const result = await submitDialog(adminDialog, 'verify', {code});
    if (result?.verified) showAdminSettings();
    else if (adminDialog.open) {
      codeInput.focus();
      codeInput.select();
    }
    return;
  }
  if (adminAction === 'participants') {
    return save(adminDialog, 'participants', {code, ...readRoster()});
  }
  const distribution = updatePool();
  if (distribution) save(adminDialog, 'reset', useDefaultPool ? {code} : {code, distribution});
};
for (const button of document.querySelectorAll('.close')) {
  button.onclick = () => button.closest('dialog').close();
}
refresh();
