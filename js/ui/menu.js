// A small pop-up menu, used by the More and View buttons and by right-click on the bench.
let open = null;
export function closeMenu(back) { if (!open) return; const o = open; open = null; removeEventListener('pointerdown', o.out, true); removeEventListener('resize', o.gone); removeEventListener('blur', o.gone); o.box.remove(); o.from?.setAttribute('aria-expanded', false); if (back) (o.from ?? o.home)?.focus(); }
/** at: a button, or [x, y]. items: { label, run, key, on (ticked or not), off (cannot be used) } or null for a line */
export function openMenu(at, items, home) {
  const from = Array.isArray(at) ? null : at, again = from && open?.from === from; closeMenu(again); if (again) return;
  const box = document.createElement('div'); box.className = 'menu'; box.setAttribute('role', 'menu');
  for (const i of items) {
    if (!i) { const l = document.createElement('hr'); box.append(l); continue; }
    const b = document.createElement('button'), t = document.createElement('span'); t.textContent = i.label; b.append(t); b.disabled = !!i.off; b.setAttribute('role', i.on === undefined ? 'menuitem' : 'menuitemcheckbox'); if (i.on !== undefined) b.setAttribute('aria-checked', !!i.on);
    if (i.key) { const k = document.createElement('kbd'); k.textContent = i.key; b.append(k); } b.onclick = () => { closeMenu(true); i.run(); }; box.append(b);
  }
  box.onkeydown = e => { e.stopPropagation(); const l = [...box.querySelectorAll('button:not(:disabled)')], n = l.indexOf(document.activeElement), go = { ArrowDown: n + 1, ArrowUp: n - 1, Home: 0, End: l.length - 1 }[e.key]; if (go !== undefined) { e.preventDefault(); l[(go + l.length) % l.length].focus(); } else if (e.key === 'Escape') closeMenu(true); else if (e.key === 'Tab') closeMenu(true); };
  box.oncontextmenu = e => e.preventDefault(); document.body.append(box); const w = box.offsetWidth, h = box.offsetHeight; let x, y;
  if (from) { const r = from.getBoundingClientRect(); x = r.right - w; y = r.bottom + 5 + h > innerHeight ? r.top - h - 5 : r.bottom + 5; from.setAttribute('aria-expanded', true); } else [x, y] = at;
  box.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px'; box.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + 'px';
  const gone = () => closeMenu(), out = e => { if (!box.contains(e.target) && !from?.contains(e.target)) closeMenu(); }; open = { box, from, home, out, gone }; addEventListener('pointerdown', out, true); addEventListener('resize', gone); addEventListener('blur', gone); box.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
