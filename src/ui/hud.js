/**
 * Agent B - DOM HUD.
 * new HUD(document); hud.update(data) with data:
 *   { health, maxHealth, glide, speedFX, ammo, ammoMax, weapon, weaponIndex,
 *     targetsLeft, targetsTotal, aiming, gliding, sprinting, hint }
 * hud.showScreen(title, body, action) / hud.hideScreen()
 * hud.hitMarker(big) flashes the crosshair hit marker.
 */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class HUD {
  constructor(document) {
    this.doc = document;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      healthFill: $('health-fill'),
      healthNum: $('health-num'),
      healthWrap: $('health-wrap'),
      targetsLeft: $('targets-left'),
      targetsFill: $('targets-fill'),
      weaponName: $('weapon-name'),
      ammo: $('ammo'),
      ammoWrap: $('ammo-wrap'),
      reloadHint: $('reload-hint'),
      glideMeter: $('glide-meter'),
      glideFill: $('glide-fill'),
      aimIndicator: $('aim-indicator'),
      crosshair: $('crosshair'),
      hint: $('hint'),
      speedlines: $('speedlines'),
      vignette: $('vignette'),
      damageFlash: $('damage-flash'),
      screen: $('screen'),
      screenTitle: $('screen-title'),
      screenBody: $('screen-body'),
      screenAction: $('screen-action'),
      slots: Array.from(document.querySelectorAll('.weapon-slot')),
    };
    this.last = {
      health: -1, maxHealth: -1, ammo: -1, ammoMax: -1, weapon: '', weaponIndex: -1,
      targetsLeft: -1, targetsTotal: -1, glide: -1, speedFX: -1, aiming: null,
      gliding: null, sprinting: null, hint: null, reloading: null, aimText: '', crossClass: '',
      damageOpacity: -1, speedlinesOpacity: -1, vignetteOpacity: -1, speedRot: -1, screenVisible: null,
    };
    this.damageUntil = 0;
    this.hitUntil = 0;
    this.hitBig = false;
    this.spin = 0;
    this._now = 0;
  }

  hitMarker(big = false) {
    this.hitUntil = performance.now() + (big ? 300 : 150);
    this.hitBig = !!big;
  }

  showScreen(title, body, action) {
    const el = this.el;
    if (el.screenTitle) el.screenTitle.textContent = title || '';
    if (el.screenBody) el.screenBody.textContent = body || '';
    if (el.screenAction) el.screenAction.textContent = action || '';
    if (el.screen) {
      el.screen.classList.remove('hidden');
      el.screen.classList.remove('leaving');
      el.screen.classList.remove('menu-mode');
      el.screen.classList.remove('settings-open');
      el.screen.classList.add('win-mode');
    }
    if (el.hud) el.hud.classList.remove('playing');
    if (el.screen) void el.screen.offsetWidth;
    if (el.screen && action) el.screen.classList.add('ready');
  }

  hideScreen() {
    const el = this.el;
    if (!el.screen) return;
    if (el.screen.classList.contains('hidden')) return;
    // fade the overlay out, then take it out of the layout
    el.screen.classList.remove('win-mode');
    el.screen.classList.remove('settings-open');
    el.screen.classList.add('leaving');
    if (this._hideTimer) clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => {
      el.screen.classList.add('hidden');
      el.screen.classList.remove('leaving');
      this._hideTimer = 0;
    }, 460);
    if (el.hud) el.hud.classList.add('playing');
  }

  update(data) {
    const el = this.el;
    const last = this.last;
    const now = performance.now();
    this._now = now;
    const d = data || {};

    // ---------------- health + damage flash
    const maxHealth = d.maxHealth !== undefined ? d.maxHealth : 100;
    const health = clamp(d.health !== undefined ? d.health : maxHealth, 0, maxHealth);
    if (health !== last.health || maxHealth !== last.maxHealth) {
      if (last.health >= 0 && health < last.health - 0.01) this.damageUntil = now + 420;
      last.health = health;
      last.maxHealth = maxHealth;
      const ratio = maxHealth > 0 ? health / maxHealth : 0;
      if (el.healthFill) el.healthFill.style.width = (ratio * 100).toFixed(1) + '%';
      if (el.healthNum) el.healthNum.textContent = String(Math.max(0, Math.ceil(health)));
      if (el.healthWrap) {
        el.healthWrap.classList.toggle('low', ratio <= 0.3);
        el.healthWrap.classList.toggle('mid', ratio > 0.3 && ratio <= 0.6);
      }
    }
    const dmg = clamp((this.damageUntil - now) / 420, 0, 1);
    const dmgOp = Math.round(dmg * dmg * 100) / 100;
    if (dmgOp !== last.damageOpacity) {
      last.damageOpacity = dmgOp;
      if (el.damageFlash) el.damageFlash.style.opacity = String(dmgOp);
    }

    // ---------------- ammo, weapon, targets
    const ammo = d.ammo !== undefined ? d.ammo : 0;
    const ammoMax = d.ammoMax !== undefined ? d.ammoMax : 0;
    const weaponIndex = d.weaponIndex !== undefined ? d.weaponIndex : 0;
    const reloading = d.reloading !== undefined ? !!d.reloading : ammo === 0 && false;
    if (ammo !== last.ammo || ammoMax !== last.ammoMax || reloading !== last.reloading) {
      const wasEmpty = last.ammoMax > 0 && last.ammo === 0 && !last.reloading;
      last.ammo = ammo;
      last.ammoMax = ammoMax;
      last.reloading = reloading;
      if (el.ammo) {
        el.ammo.textContent = ammo + ' / ' + ammoMax;
        el.ammo.classList.toggle('low', ammoMax > 0 && ammo <= Math.max(1, Math.ceil(ammoMax * 0.25)));
        el.ammo.classList.toggle('empty', ammo === 0);
      }
      if (el.ammoWrap) el.ammoWrap.classList.toggle('reloading', reloading && now - this._ammoChangeAt > 60);
      if (el.reloadHint) {
        el.reloadHint.textContent = reloading ? 'Reloading' : ammo === 0 ? 'Press R' : '';
        el.reloadHint.classList.toggle('show', reloading || ammo === 0);
      }
      this._ammoChangeAt = now;
      if (wasEmpty && ammo > 0) this.pulse(el.ammo);
    }
    if (weaponIndex !== last.weaponIndex || d.weapon !== last.weapon) {
      last.weaponIndex = weaponIndex;
      last.weapon = d.weapon || '';
      if (el.weaponName) el.weaponName.textContent = d.weapon || '';
      if (el.ammoWrap) el.ammoWrap.dataset.weapon = String(weaponIndex);
      for (let i = 0; i < el.slots.length; i++) {
        el.slots[i].classList.toggle('active', i === weaponIndex);
      }
      if (last.weaponIndex >= 0) this.pulse(el.weaponName);
    }
    const tl = d.targetsLeft !== undefined ? d.targetsLeft : 0;
    const tt = d.targetsTotal !== undefined ? d.targetsTotal : 7;
    if (tl !== last.targetsLeft || tt !== last.targetsTotal) {
      const down = tt - tl;
      if (last.targetsLeft >= 0 && tl < last.targetsLeft) this.pulse(el.targetsLeft);
      last.targetsLeft = tl;
      last.targetsTotal = tt;
      if (el.targetsLeft) {
        el.targetsLeft.innerHTML = '';
        const label = document.createElement('span');
        label.className = 'targets-label';
        label.textContent = 'Targets';
        const val = document.createElement('span');
        val.className = 'targets-count';
        val.textContent = tl + ' / ' + tt;
        el.targetsLeft.appendChild(label);
        el.targetsLeft.appendChild(val);
        el.targetsLeft.classList.toggle('done', tl === 0);
      }
      if (el.targetsFill) el.targetsFill.style.width = (tt > 0 ? (down / tt) * 100 : 0).toFixed(1) + '%';
    }

    // ---------------- glide meter
    const glide = clamp(d.glide !== undefined ? d.glide : 1, 0, 1);
    const gliding = !!d.gliding;
    if (Math.abs(glide - last.glide) > 0.004 || gliding !== last.gliding) {
      last.glide = glide;
      last.gliding = gliding;
      if (el.glideFill) el.glideFill.style.width = (glide * 100).toFixed(1) + '%';
      if (el.glideMeter) {
        el.glideMeter.classList.toggle('active', gliding);
        el.glideMeter.classList.toggle('low', glide < 0.25);
      }
    }

    // ---------------- crosshair + aim indicator
    const aiming = !!d.aiming;
    const sprinting = !!d.sprinting;
    if (aiming !== last.aiming || gliding !== last.gliding || sprinting !== last.sprinting || reloading !== last.reloading) {
      last.aiming = aiming;
      last.gliding = gliding;
      last.sprinting = sprinting;
      const hit = now < this.hitUntil;
      let cls = 'crosshair';
      if (aiming) cls += ' aiming';
      if (gliding) cls += ' gliding';
      if (sprinting && !aiming) cls += ' sprinting';
      if (reloading) cls += ' reloading';
      if (hit) cls += this.hitBig ? ' hit-big' : ' hit';
      if (el.crosshair && cls !== last.crossClass) {
        el.crosshair.className = cls;
        el.crosshair.setAttribute('data-state', cls);
        last.crossClass = cls;
      }
    }
    const hit = now < this.hitUntil;
    if (el.crosshair) {
      const wantHit = hit;
      el.crosshair.classList.toggle('hit', wantHit && !this.hitBig);
      el.crosshair.classList.toggle('hit-big', wantHit && this.hitBig);
      if (wantHit !== !!last.hitState) {
        last.hitState = wantHit;
        if (wantHit) this.pulse(el.crosshair, 'ping');
      }
    }
    let aimText = '';
    if (gliding && aiming) aimText = 'Glide · Aim';
    else if (gliding) aimText = 'Gliding';
    else if (aiming) aimText = 'Aiming';
    else if (sprinting) aimText = 'Sprinting';
    if (aimText !== last.aimText) {
      last.aimText = aimText;
      if (el.aimIndicator) {
        el.aimIndicator.textContent = aimText;
        el.aimIndicator.className = gliding ? 'glide' : aiming ? 'aim' : sprinting ? 'sprint' : '';
      }
    }

    // ---------------- speed FX
    const fx = clamp(d.speedFX !== undefined ? d.speedFX : 0, 0, 1);
    if (Math.abs(fx - last.speedFX) > 0.004) {
      last.speedFX = fx;
      this.spin += 3;
      const op = Math.round(fx * 92) / 100;
      if (op !== last.speedlinesOpacity) {
        last.speedlinesOpacity = op;
        if (el.speedlines) el.speedlines.style.opacity = String(op);
      }
      const vop = Math.round((0.22 + fx * 0.78) * 100) / 100;
      if (vop !== last.vignetteOpacity) {
        last.vignetteOpacity = vop;
        if (el.vignette) el.vignette.style.opacity = String(vop);
      }
      if (el.hud) {
        el.hud.style.setProperty('--speedfx', fx.toFixed(3));
        el.hud.style.setProperty('--speedblur', (fx * 1.6).toFixed(2) + 'px');
      }
      if (el.speedlines) {
        el.speedlines.style.transform = 'rotate(' + (this.spin % 360) + 'deg) scale(' + (1 + fx * 0.35).toFixed(3) + ')';
      }
    }

    // ---------------- hint
    const hint = d.hint || '';
    if (hint !== last.hint) {
      last.hint = hint;
      if (el.hint) {
        el.hint.textContent = hint;
        el.hint.classList.toggle('show', hint.length > 0);
      }
    }
  }

  /** Small CSS reflow animation on an element (restartable). */
  pulse(element, className = 'pulse') {
    if (!element || !element.classList) return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
  }
}
