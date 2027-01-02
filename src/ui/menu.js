/**
 * Main menu + settings panel controller (Agent A polish round).
 *
 * Settings are saved in localStorage under 'sgt.settings.v1' and applied live
 * through the onChange callback (main.js owns the actual application).
 * The markup lives in index.html; HUD.showScreen()/hideScreen() still drive the
 * win screen on the same overlay.
 */

const STORAGE_KEY = 'sgt.settings.v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 1.0,   // mouse look multiplier (0.3 .. 2.5)
  invertY: false,
  master: 0.7,        // 0 .. 1
  music: 0.5,
  sfx: 0.8,
  quality: 'high',    // 'low' | 'medium' | 'high'
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
};

export function sanitizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const q = s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' ? s.quality : DEFAULT_SETTINGS.quality;
  return {
    sensitivity: num(s.sensitivity, 0.3, 2.5, DEFAULT_SETTINGS.sensitivity),
    invertY: !!s.invertY,
    master: num(s.master, 0, 1, DEFAULT_SETTINGS.master),
    music: num(s.music, 0, 1, DEFAULT_SETTINGS.music),
    sfx: num(s.sfx, 0, 1, DEFAULT_SETTINGS.sfx),
    quality: q,
  };
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch (e) {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) { /* private mode or quota: settings just stay for this session */ }
}

export class Menu {
  constructor(doc, { settings, onPlay, onChange } = {}) {
    this.doc = doc;
    this.settings = sanitizeSettings(settings || loadSettings());
    this.onPlay = onPlay || (() => {});
    this.onChange = onChange || (() => {});
    this.settingsOpen = false;

    const $ = (id) => doc.getElementById(id);
    this.el = {
      screen: $('screen'),
      play: $('menu-play'),
      settingsBtn: $('menu-settings'),
      panel: $('settings-panel'),
      back: $('settings-back'),
      reset: $('settings-reset'),
      sens: $('set-sensitivity'),
      sensVal: $('set-sensitivity-val'),
      invert: $('set-invert'),
      master: $('set-master'),
      masterVal: $('set-master-val'),
      music: $('set-music'),
      musicVal: $('set-music-val'),
      sfx: $('set-sfx'),
      sfxVal: $('set-sfx-val'),
      qualityBtns: Array.from(doc.querySelectorAll('[data-quality]')),
    };

    if (this.el.play) {
      this.el.play.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onPlay();
      });
    }
    if (this.el.settingsBtn) {
      this.el.settingsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openSettings();
      });
    }
    if (this.el.back) {
      this.el.back.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.closeSettings();
      });
    }
    if (this.el.reset) {
      this.el.reset.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.settings = { ...DEFAULT_SETTINGS };
        this._sync();
        this._commit();
      });
    }

    const fill = (input) => {
      if (!input) return;
      const min = Number(input.min || 0);
      const max = Number(input.max || 1);
      const v = Number(input.value);
      const pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
      input.style.setProperty('--p', Math.max(0, Math.min(100, pct)).toFixed(1) + '%');
    };
    this._fill = fill;

    const bindRange = (input, key, valEl, fmt) => {
      if (!input) return;
      const apply = () => {
        this.settings[key] = num(input.value, Number(input.min || 0), Number(input.max || 1), DEFAULT_SETTINGS[key]);
        if (valEl) valEl.textContent = fmt(this.settings[key]);
        fill(input);
        this._commit();
      };
      input.addEventListener('input', (e) => {
        e.stopPropagation();
        apply();
      });
      input.addEventListener('change', () => fill(input));
      input.addEventListener('click', (e) => e.stopPropagation());
    };
    bindRange(this.el.sens, 'sensitivity', this.el.sensVal, (v) => v.toFixed(2) + '×');
    bindRange(this.el.master, 'master', this.el.masterVal, (v) => Math.round(v * 100) + '%');
    bindRange(this.el.music, 'music', this.el.musicVal, (v) => Math.round(v * 100) + '%');
    bindRange(this.el.sfx, 'sfx', this.el.sfxVal, (v) => Math.round(v * 100) + '%');

    if (this.el.invert) {
      this.el.invert.addEventListener('change', (e) => {
        e.stopPropagation();
        this.settings.invertY = !!this.el.invert.checked;
        this._commit();
      });
      this.el.invert.addEventListener('click', (e) => e.stopPropagation());
    }

    for (const btn of this.el.qualityBtns) {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const q = btn.getAttribute('data-quality');
        if (q !== 'low' && q !== 'medium' && q !== 'high') return;
        this.settings.quality = q;
        this._sync();
        this._commit();
      });
    }

    // Esc closes the settings panel (and never closes the game menu)
    this._onKey = (e) => {
      if (e.code === 'Escape' && this.settingsOpen) {
        e.preventDefault();
        this.closeSettings();
      }
    };
    doc.addEventListener('keydown', this._onKey);

    if (this.el.panel) {
      // clicking the panel background must not fall through and start the game
      this.el.panel.addEventListener('click', (e) => e.stopPropagation());
    }

    this._sync();
  }

  openSettings() {
    this.settingsOpen = true;
    if (this.el.screen) this.el.screen.classList.add('settings-open');
    if (this.el.panel) this.el.panel.setAttribute('aria-hidden', 'false');
    // unlock audio on this gesture too, so volume sliders can be tested live
    if (this.el.sens) { try { this.el.sens.blur(); } catch (e) { /* ignore */ } }
  }

  closeSettings() {
    this.settingsOpen = false;
    if (this.el.screen) this.el.screen.classList.remove('settings-open');
    if (this.el.panel) this.el.panel.setAttribute('aria-hidden', 'true');
  }

  _sync() {
    const s = this.settings;
    const set = (el, v) => { if (el && String(el.value) !== String(v)) el.value = v; };
    set(this.el.sens, s.sensitivity);
    set(this.el.master, s.master);
    set(this.el.music, s.music);
    set(this.el.sfx, s.sfx);
    if (this.el.sensVal) this.el.sensVal.textContent = s.sensitivity.toFixed(2) + '×';
    if (this.el.masterVal) this.el.masterVal.textContent = Math.round(s.master * 100) + '%';
    if (this.el.musicVal) this.el.musicVal.textContent = Math.round(s.music * 100) + '%';
    if (this.el.sfxVal) this.el.sfxVal.textContent = Math.round(s.sfx * 100) + '%';
    if (this.el.invert) this.el.invert.checked = !!s.invertY;
    if (this._fill) {
      this._fill(this.el.sens);
      this._fill(this.el.master);
      this._fill(this.el.music);
      this._fill(this.el.sfx);
    }
    for (const btn of this.el.qualityBtns) {
      const on = btn.getAttribute('data-quality') === s.quality;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  _commit() {
    this.settings = sanitizeSettings(this.settings);
    saveSettings(this.settings);
    this.onChange(this.settings);
  }

  /** Read-only snapshot for tests / debug. */
  snapshot() {
    return { ...this.settings, open: this.settingsOpen };
  }
}
