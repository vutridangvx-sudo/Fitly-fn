/** File: store_look_local.js | Purpose: Persist only palette and proportions on this device | Layer: Data | Domain: Offline styling | Deps: Web Storage */
const key = 'fitly_offline_look';

export function restoreLook(defaults) {
    const look = { ...defaults };
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (!saved) return look;
        for (const part of ['top', 'bottom', 'dress', 'jacket', 'shoes']) {
            if (/^#[a-f0-9]{6}$/i.test(saved[part])) look[part] = saved[part];
        }
        look.coat = saved.coat === true;
        look.long = saved.long === true;
        if (Number.isInteger(saved.body) && saved.body >= 80 && saved.body <= 130) look.body = saved.body;
        if (Number.isInteger(saved.height) && saved.height >= 85 && saved.height <= 108) look.height = saved.height;
    } catch { /* Use the defaults if storage is unavailable. */ }
    return look;
}

export function storeLook(look) {
    try {
        if (!look) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(look));
    } catch { /* Private browsing can still preview and export. */ }
}
