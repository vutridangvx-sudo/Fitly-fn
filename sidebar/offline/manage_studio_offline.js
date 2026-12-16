/** File: manage_studio_offline.js | Purpose: Coordinate the offline color studio | Layer: UI | Domain: Offline styling | Deps: Canvas renderer, local color reader, Fitly locales */
import { drawAvatar } from './draw_avatar_front.js';
import { readItemColor, readLocalColor } from './read_color_local.js';
import { restoreLook, storeLook } from './store_look_local.js';

const el = name => document.getElementById('offline-' + name);
const tr = name => window.t('offline_' + name, window.state?.locale || 'en');
const dialog = el('studio');
const categories = ['top', 'bottom', 'dress', 'jacket', 'shoes'];
const defaults = {
    top: '#a84e32', bottom: '#34485b', dress: '#275f58', jacket: '#b79971',
    shoes: '#51352b', body: 100, height: 100, long: false, coat: false,
};
let look = restoreLook(defaults);
let current = look.long ? 'dress' : 'top';
let revision = 0;
let previousSelection = [];
const toggle = document.createElement('label');
const checkbox = document.createElement('input');
checkbox.type = 'checkbox';
checkbox.id = 'offline-visible';
const caption = document.createElement('span');
toggle.append(checkbox, caption);

function choose(piece) {
    current = piece;
    if (piece === 'dress') look.long = true;
    if (piece === 'top' || piece === 'bottom') look.long = false;
    if (piece === 'jacket') look.coat = true;
}

function render() {
    storeLook(Object.keys(defaults).every(key => defaults[key] === look[key]) ? null : look);
    drawAvatar(el('figure'), look);
    for (const piece of categories) {
        const button = el(piece);
        button.setAttribute('aria-pressed', String(piece === current));
        button.firstChild.style.backgroundColor = look[piece];
    }
    toggle.hidden = current !== 'jacket' && current !== 'dress';
    checkbox.checked = current === 'jacket' ? look.coat : look.long;
    el('body').value = look.body;
    el('height').value = look.height;
    el('color').value = look[current];
    el('color').setAttribute('aria-label', tr('color') + ' · ' + tr(current));
}

function buildLayers() {
    const layers = el('layers');
    layers.replaceChildren();
    layers.setAttribute('aria-label', tr('piece'));
    for (const piece of categories) {
        const button = document.createElement('button');
        button.type = 'button';
        button.id = 'offline-' + piece;
        button.append(document.createElement('i'), document.createTextNode(tr(piece)));
        button.onclick = () => {
            revision++;
            choose(piece);
            render();
        };
        layers.append(button);
    }
    caption.textContent = tr('visible');
    layers.append(toggle);
}

async function openStudio() {
    if (dialog.open) return;
    const version = ++revision;
    for (const node of dialog.querySelectorAll('[data-i18n]')) {
        node.textContent = tr(node.dataset.i18n.slice(8));
    }
    el('close').setAttribute('aria-label', tr('close'));
    el('figure').setAttribute('aria-label', tr('avatar'));
    el('status').textContent = tr('manual');
    buildLayers();
    dialog.showModal();
    render();
    const items = (window.state?.selectedItems || []).slice(0, 10);
    if (items.length === previousSelection.length && items.every((item, i) => item === previousSelection[i])) return;
    let sampled = false;
    for (const item of items) {
        const piece = item.category === 'outerwear' ? 'jacket' : item.category;
        if (!categories.includes(piece)) continue;
        const color = await readItemColor(item).catch(() => null);
        if (version !== revision) return;
        if (!color) continue;
        choose(piece);
        look[piece] = color;
        sampled = true;
        render();
    }
    previousSelection = items;
    if (sampled) el('status').textContent = tr('sampled');
    render();
}

for (const name of ['guest', 'open']) el(name).onclick = openStudio;
el('close').onclick = () => dialog.close();
dialog.onclose = () => { revision++; };
checkbox.onchange = () => {
    revision++;
    look[current === 'jacket' ? 'coat' : 'long'] = checkbox.checked;
    render();
};
for (const name of ['body', 'height']) {
    el(name).oninput = event => {
        look[name] = Number(event.target.value);
        storeLook(look);
        drawAvatar(el('figure'), look);
    };
}

function applyColor(color) {
    revision++;
    choose(current);
    look[current] = color;
    render();
}
el('color').oninput = event => applyColor(event.target.value);
el('pick').onclick = () => el('file').click();
el('file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    const version = ++revision;
    const color = await readLocalColor(file).catch(() => null);
    if (version !== revision) return;
    if (color) applyColor(color);
    el('status').textContent = tr(color ? 'sampled' : 'error');
};
function resetStudio() {
    revision++;
    look = { ...defaults };
    current = 'top';
    el('status').textContent = tr('manual');
    render();
}
el('reset').onclick = resetStudio;
window.addEventListener('fitly-clear-offline', () => {
    dialog.close();
    previousSelection = [];
    resetStudio();
});
el('save').onclick = () => {
    const link = document.createElement('a');
    link.download = 'fitly-outfit.png';
    link.href = el('figure').toDataURL('image/png');
    link.click();
};
