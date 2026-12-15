import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/assets/theme.js', import.meta.url), 'utf8');

function page({ theme, systemDark = false, reducedMotion = false, blockedStorage = false } = {}) {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attributes = new Map(); this.dataset = {}; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    get textContent() { return this.text ?? this.children.map(child => child.textContent).join(''); }
    set textContent(value) { this.text = value; }
  }
  const root = new Element('html'), button = new Element('button'), meta = new Element('meta');
  const classes = new Set(), frames = new Map(), docEvents = new Map(), windowEvents = new Map();
  const storage = new Map(theme ? [['smoa-theme', theme]] : []), writes = [];
  const system = { matches: systemDark, addEventListener: (_, handler) => { system.changed = handler; } };
  let frameId = 0;
  root.classList = { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) };
  const document = {
    documentElement: root, head: new Element('head'),
    createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    querySelector: selector => selector === 'meta[name="theme-color"]' ? meta : null,
    querySelectorAll: selector => selector === '[data-action="theme-toggle"]' ? [button] : [],
    addEventListener: (name, handler) => docEvents.set(name, handler),
  };
  const context = {
    document,
    window: {
      matchMedia: query => query.includes('prefers-color-scheme') ? system : { matches: reducedMotion },
      addEventListener: (name, handler) => windowEvents.set(name, handler),
    },
    localStorage: {
      getItem: key => { if (blockedStorage) throw Error('Storage unavailable'); return storage.get(key) ?? null; },
      setItem: (key, value) => { if (blockedStorage) throw Error('Storage unavailable'); writes.push([key, value]); storage.set(key, value); },
    },
    getComputedStyle: () => ({ getPropertyValue: () => root.dataset.theme === 'dark' ? '#0a1120' : '#f2f5fa' }),
    requestAnimationFrame: callback => { const id = ++frameId; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: () => { throw Error('Theme changes must not wait for a timer'); },
  };
  vm.runInNewContext(source, context);
  return {
    root, button, meta, classes, writes, frames,
    click: () => docEvents.get('click')({ target: { closest: () => button } }),
    ready: () => docEvents.get('DOMContentLoaded')(),
    paint: () => { const current = [...frames.values()]; frames.clear(); current.forEach(callback => callback()); },
    system: dark => { system.matches = dark; system.changed(); },
    otherTab: value => {
      if (value == null) storage.delete('smoa-theme'); else storage.set('smoa-theme', value);
      windowEvents.get('storage')({ key: 'smoa-theme', newValue: value });
    },
  };
}

test('saved theme and controls are ready synchronously without an initial transition or write', () => {
  const app = page({ theme: 'dark' });
  assert.equal(app.root.dataset.theme, 'dark');
  assert.equal(app.meta.content, '#0a1120');
  assert.equal(app.button.textContent, '라이트');
  assert.equal(app.button.attributes.get('aria-label'), '라이트 모드로 전환');
  assert.equal(app.button.children[0].children[0].tag, 'circle');
  app.ready();
  assert.equal(app.frames.size, 0);
  assert.equal(app.classes.size, 0);
  assert.deepEqual(app.writes, []);
});

test('rapid theme toggles update immediately and settle only after the final palette has painted', () => {
  const app = page({ theme: 'light' });
  app.click();
  assert.equal(app.root.dataset.theme, 'dark');
  assert.equal(app.meta.content, '#0a1120');
  assert.equal(app.button.textContent, '라이트');
  assert.equal(app.classes.has('theme-switching'), true);
  app.paint();
  app.click();
  assert.equal(app.root.dataset.theme, 'light');
  assert.equal(app.meta.content, '#f2f5fa');
  assert.equal(app.button.textContent, '다크');
  assert.equal(app.button.attributes.get('aria-label'), '다크 모드로 전환');
  assert.equal(app.button.children[0].children[0].tag, 'path');
  assert.equal(app.frames.size, 1);
  app.paint();
  assert.equal(app.classes.has('theme-switching'), true);
  app.paint();
  assert.equal(app.classes.has('theme-switching'), false);
  assert.equal(app.frames.size, 0);
  assert.deepEqual(app.writes, [['smoa-theme', 'dark'], ['smoa-theme', 'light']]);
});

test('system and cross-tab changes keep following preferences, including reduced motion and blocked storage', () => {
  const app = page({ reducedMotion: true });
  app.system(true);
  assert.equal(app.root.dataset.theme, 'dark');
  assert.deepEqual(app.writes, []);
  app.otherTab('light');
  app.system(true);
  assert.equal(app.root.dataset.theme, 'light');
  app.otherTab(null);
  assert.equal(app.root.dataset.theme, 'dark');
  app.paint(); app.paint();
  assert.equal(app.classes.size, 0);
  const unavailable = page({ blockedStorage: true, reducedMotion: true });
  unavailable.click();
  assert.equal(unavailable.root.dataset.theme, 'dark');
  assert.equal(unavailable.button.textContent, '라이트');
});
