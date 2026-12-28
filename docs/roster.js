import {maxAvatarLength, normalizeName, spinsPerPlayer} from './game.mjs';

const icons = [
  'panic-cat', 'boss-goose', 'crush-axolotl', 'sleepy-frog',
  'zen-capy', 'alien-dj', 'sus-raccoon', 'rage-deer',
  'sad-seal', 'hype-chick', 'star-kitten', 'ko-snowman',
  'snack-hamster', 'awkward-shark', 'side-eye-bunny', 'party-citrus',
];
const editor = document.querySelector('#editor');
const items = document.querySelector('#items');
const submit = document.querySelector('#confirm .primary');
const error = document.querySelector('#confirm .error');

export function avatarUrl(index, photo) {
  return photo || `avatars.svg#${icons[index % icons.length]}`;
}

async function thumbnail(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('invalid_avatar');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 112;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e7d8ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const size = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size,
      0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.65, 0.45]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= maxAvatarLength) return url;
    }
    throw new Error('invalid_avatar');
  } finally {
    bitmap.close();
  }
}

function nameInputs() {
  return [...items.querySelectorAll('input[type="text"]')];
}

function updateCount() {
  const fields = nameInputs();
  const count = fields.filter(input => input.value.trim()).length;
  document.querySelector('#count').textContent = `Игроков: ${count} · Прокруток: ${count * spinsPerPlayer}`;
  submit.disabled = count === 0 || count !== fields.length;
  error.textContent = '';
}

function setPhoto(row, index, photo) {
  row.querySelector('img').src = avatarUrl(index, photo);
  row.querySelector('.remove-photo').hidden = !photo;
  row.querySelector('.photo').title = `${photo ? 'Заменить' : 'Добавить'} фото · Игрок ${index + 1}`;
}

function pasteNames(index, text) {
  const names = text.split(/[\r\n]+/).map(normalizeName).filter(Boolean);
  if (!names.length) return;
  if (names.length === 1) {
    nameInputs()[index].value = names[0];
    updateCount();
    return;
  }
  const {items: previous, avatars} = readRoster();
  const photos = new Map(previous.map((name, i) => [normalizeName(name).toUpperCase(), avatars[i]]));
  const next = index === 0 ? names : previous.slice();
  if (index > 0) names.forEach((name, i) => { next[index + i] = name; });
  fillRoster(next, next.map((name, i) => {
    const key = normalizeName(name).toUpperCase();
    return !previous[i] && !photos.has(key) ? avatars[i] : photos.get(key);
  }));
  nameInputs()[index].focus();
}

function playerRow(index, name, photo) {
  const row = document.querySelector('#player-row').content.firstElementChild.cloneNode(true);
  const input = row.querySelector('input[type="text"]');
  const file = row.querySelector('input[type="file"]');
  const button = row.querySelector('.photo');
  const remove = row.querySelector('.remove-photo');
  const label = `Игрок ${index + 1}`;
  input.placeholder = label;
  input.setAttribute('aria-label', label);
  input.value = name;
  input.oninput = updateCount;
  input.onpaste = event => {
    const text = event.clipboardData.getData('text');
    if (!/[\r\n]/.test(text)) return;
    event.preventDefault();
    pasteNames(index, text);
  };

  const removePlayer = row.querySelector('.remove-player');
  removePlayer.title = `Удалить участника · ${label}`;
  removePlayer.onclick = () => {
    const roster = readRoster();
    roster.items.splice(index, 1);
    roster.avatars.splice(index, 1);
    fillRoster(roster.items, roster.avatars);
    const fields = nameInputs();
    fields[Math.min(index, fields.length - 1)].focus();
  };
  setPhoto(row, index, photo);
  remove.title = `Убрать фото · ${label}`;
  remove.onclick = () => {
    setPhoto(row, index, null);
    error.textContent = '';
    button.focus();
  };
  button.onclick = () => file.click();
  file.onchange = async () => {
    const image = file.files[0];
    if (!image) return;
    file.value = '';
    editor.disabled = submit.disabled = true;
    error.textContent = '';
    try {
      const url = await thumbnail(image);
      if (row.isConnected) setPhoto(row, index, url);
    } catch {
      if (row.isConnected) error.textContent = 'Не удалось открыть фото. Выберите JPG, PNG или WebP до 10 МБ.';
    } finally {
      if (row.isConnected) {
        editor.disabled = false;
        submit.disabled = nameInputs().some(field => !field.value.trim());
      }
    }
  };
  return row;
}

export function fillRoster(names, avatars = []) {
  const rows = names.length ? names : [''];
  items.replaceChildren(...rows.map((name, i) => playerRow(i, name, avatars[i])));
  items.scrollTop = 0;
  updateCount();
}

export function readRoster() {
  const avatars = [...items.querySelectorAll('img')].map(img => img.src.startsWith('data:') ? img.src : null);
  return {items: nameInputs().map(input => input.value.trim()), avatars};
}

document.querySelector('#add-player').onclick = () => {
  const row = playerRow(items.childElementCount, '', null);
  items.append(row);
  updateCount();
  row.querySelector('input[type="text"]').focus();
};

document.querySelector('#clear').onclick = () => {
  fillRoster([]);
  nameInputs()[0].focus();
};
