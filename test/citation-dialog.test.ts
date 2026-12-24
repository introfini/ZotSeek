/**
 * What the plugin hands to the citation dialog hook: the passages turned into
 * rows Zotero can draw, and the line and icon drawn around them.
 */

import { installZoteroStub } from './helpers/zotero-stub'; // must come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecorator } from '../src/ui/citation-dialog-nodes';
import { startCitationDialog, stopCitationDialog, toHits } from '../src/ui/citation-dialog';
import type { RelatedPassage } from '../src/core/related-passages';

/** An item that, like Zotero's, throws when read before its data is loaded. */
interface Attachment { id: number; pdf?: boolean; trashed?: boolean }

function fakeItem(id: number, state: { deleted?: boolean; regular?: boolean; attachments?: Attachment[] } = {}) {
  const item: any = {
    id,
    loaded: false,
    get deleted() { return read(!!state.deleted); },
    isRegularItem: () => read(state.regular !== false),
    getDisplayTitle: () => read(`Paper ${id}`),
    getAttachments: (includeTrashed?: boolean) => read(
      (state.attachments || []).filter((a) => includeTrashed || !a.trashed).map((a) => a.id)
    ),
  };
  function read<T>(value: T): T {
    if (!item.loaded) throw new Error(`item ${id} read before its data was loaded`);
    return value;
  }
  return item;
}

function installItems(items: any[], attachments: Attachment[] = []) {
  const zotero = installZoteroStub();
  const all = [...items, ...attachments.map((a) => ({ id: a.id, isPDFAttachment: () => !!a.pdf }))];
  const find = (id: number) => all.find((item) => item.id === id) || false;
  zotero.Items = {
    getAsync: async (id: number | number[]) => Array.isArray(id) ? id.map(find).filter(Boolean) : find(id),
    loadDataTypes: async (loading: any[]) => { for (const item of loading) item.loaded = true; },
  };
}

const passage = (itemId: number, more: Partial<RelatedPassage> = {}): RelatedPassage => ({
  itemPk: itemId,
  itemId,
  title: `Paper ${itemId}`,
  text: `Paper ${itemId}. Sleep loss impairs the consolidation of memory in adults.`,
  score: 0.8,
  ...more,
});

test('passages become rows in their order, without the items Zotero cannot list', async () => {
  const pdf = { id: 50, pdf: true };
  installItems([
    fakeItem(1), fakeItem(2, { deleted: true }), fakeItem(3, { regular: false }),
    fakeItem(5, { attachments: [pdf] }),
  ], [pdf]);

  const hits = await toHits(
    [passage(5, { page: 4 }), passage(2), passage(3), passage(4), passage(1)],
    'sleep loss impairs memory'
  );

  assert.deepEqual(hits!.map((h) => h.item.id), [5, 1]);
  assert.equal(hits![0].passage, 'Sleep loss impairs the consolidation of memory in adults.');
  assert.equal(hits![0].tooltip, 'Sleep loss impairs the consolidation of memory in adults.');
  assert.equal(hits![0].page, 4);
  assert.equal(hits![1].page, undefined);
});

test('nothing to search stays null, and nothing close stays an empty list', async () => {
  installItems([]);
  assert.equal(await toHits(null, 'sleep'), null);
  assert.deepEqual(await toHits([], 'sleep'), []);
});

test('the tooltip holds 1,500 characters of the passage at most', async () => {
  installItems([fakeItem(1)]);
  const hits = await toHits([passage(1, { text: 'a'.repeat(4000) })], 'sleep');
  assert.equal(hits![0].tooltip.length, 1500);
});

test('only a paper with a PDF has a page', async () => {
  const pdf = { id: 100, pdf: true };
  const snapshot = { id: 101 };
  const trashed = { id: 102, pdf: true, trashed: true };
  installItems([
    fakeItem(1, { attachments: [snapshot] }),
    fakeItem(2, { attachments: [pdf] }),
    fakeItem(3, { attachments: [snapshot, pdf] }),
    fakeItem(4, { attachments: [trashed] }),
    fakeItem(5),
  ], [pdf, snapshot, trashed]);

  const hits = await toHits([1, 2, 3, 4, 5].map((id) => passage(id, { page: 27 })), 'sleep');

  assert.deepEqual(hits!.map((h) => h.page), [undefined, 27, 27, undefined, undefined]);
});

test('a paper whose attachments cannot be read shows without a page', async () => {
  const item = fakeItem(1);
  item.getAttachments = () => { throw new Error('childItems not loaded'); };
  installItems([item]);

  const hits = await toHits([passage(1, { page: 3 })], 'sleep');

  assert.deepEqual(hits!.map((h) => [h.item.id, h.page]), [[1, undefined]]);
});

/**
 * A citation dialog opening under the watcher, as far as attaching goes. The
 * texts of the two lines arrive when `texts` settles.
 */
function openDialog(texts: Promise<string[]>, loaded = true) {
  const zotero = installZoteroStub();
  let observer: any;
  (globalThis as any).Services = {
    ww: {
      registerNotification: (o: any) => { observer = o; },
      unregisterNotification: () => { observer = null; },
    },
  };

  let link: object | null = null;
  const search = () => {};
  const method = () => {};
  const timers: Array<{ run: () => void; ms: number }> = [];
  const win: any = {
    setTimeout: (run: () => void, ms: number) => { timers.push({ run, ms }); },
    closed: false,
    accepted: false,
    currentLayout: null,
    location: { href: 'chrome://zotero/content/integration/citationDialog.xhtml' },
    listLayout: { search, refreshItemsList: method, createItemNode: method, resizeWindow: method },
    SearchHandler: {
      getOrderedSearchResultGroups: method,
      getItem: method,
      results: { found: [], open: [], selected: [], cited: [] },
      searchValue: '',
    },
    IOManager: { addItemsToCitation: method },
    DIALOG_STATE: { loaded, isCitingItems: () => true },
    MozXULElement: {
      insertFTLIfNeeded: () => { link = { remove: () => { link = null; } }; },
    },
    document: {
      getElementById: (id: string) =>
        id === 'bubble-input' ? { getCurrentInput: method, refocusInput: method } : null,
      querySelector: () => link,
      l10n: { formatValues: () => texts },
    },
    addEventListener: (type: string, listener: () => void) => { if (type === 'load') listener(); },
  };

  startCitationDialog();
  // The watcher listens for load, which the fake fires at once
  observer.observe(win, 'domwindowopened');

  return {
    zotero,
    win,
    /** Runs the dialog's timers until `ms` have passed or none is left; returns the time waited. */
    wait: (ms = Infinity) => {
      let waited = 0;
      while (timers.length && waited < ms) {
        const timer = timers.shift()!;
        waited += timer.ms;
        timer.run();
      }
      return waited;
    },
    linked: () => link !== null,
    hooked: () => win.listLayout.search !== search,
  };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

test('a loaded dialog is hooked, with our strings linked', async () => {
  const dialog = openDialog(Promise.resolve(['Searching', 'Nothing']));
  await settled();
  assert.deepEqual([dialog.hooked(), dialog.linked()], [true, true]);
  stopCitationDialog();
});

test('a plugin stopped while the texts are read leaves the dialog as it was', async () => {
  let read!: (texts: string[]) => void;
  const dialog = openDialog(new Promise((resolve) => { read = resolve; }));
  assert.equal(dialog.linked(), true);

  stopCitationDialog();
  read(['Searching', 'Nothing']);
  await settled();

  assert.deepEqual([dialog.hooked(), dialog.linked()], [false, false]);
});

test('texts that cannot be read leave the dialog as it was', async () => {
  const dialog = openDialog(Promise.reject(new Error('no strings')));
  await settled();
  assert.deepEqual([dialog.hooked(), dialog.linked()], [false, false]);
  assert.ok(dialog.zotero.debugLog.some((line) => line.includes('no strings')));
  stopCitationDialog();
});

test('a dialog that takes most of a minute to load is still hooked', async () => {
  const dialog = openDialog(Promise.resolve(['Searching', 'Nothing']), false);
  dialog.wait(59_000);
  dialog.win.DIALOG_STATE.loaded = true;
  dialog.wait();
  await settled();
  assert.equal(dialog.hooked(), true);
  stopCitationDialog();
});

test('a dialog that has not loaded after a minute is left alone', () => {
  const dialog = openDialog(Promise.resolve([]), false);
  assert.equal(dialog.wait(), 60_000);
  assert.deepEqual([dialog.hooked(), dialog.linked()], [false, false]);
  stopCitationDialog();
});

test('closing a dialog that is still loading ends the wait', () => {
  const dialog = openDialog(Promise.resolve([]), false);
  dialog.wait(1000);
  dialog.win.closed = true;
  assert.ok(dialog.wait() < 100);
  stopCitationDialog();
});

test('stopping the plugin ends the wait for a dialog', () => {
  const dialog = openDialog(Promise.resolve([]), false);
  dialog.wait(1000);
  stopCitationDialog();
  assert.ok(dialog.wait() < 100);
  assert.equal(dialog.linked(), false);
});

/** As much of the DOM as the line and the icon use. */
class Node {
  children: Node[] = [];
  parent: Node | null = null;
  classes = new Set<string>();
  id = '';
  style = { cssText: '' };
  textContent = '';
  classList = {
    add: (name: string) => { this.classes.add(name); },
    remove: (name: string) => { this.classes.delete(name); },
    contains: (name: string) => this.classes.has(name),
  };
  set className(names: string) { this.classes = new Set(names.split(' ')); }
  setAttribute() {}
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  prepend(node: Node) { node.parent = this; this.children.unshift(node); }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  all(): Node[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  /** Compound selectors of an id or classes, separated by spaces; :not() is not applied. */
  querySelectorAll(selector: string): Node[] {
    let found: Node[] = [this];
    for (const part of selector.replace(/:not\([^)]*\)/g, '').split(' ')) {
      found = found.flatMap((n) => n.all()).filter((n) => part.startsWith('#')
        ? n.id === part.slice(1)
        : part.slice(1).split('.').every((c) => n.classes.has(c)));
    }
    return found;
  }
  querySelector(selector: string): Node | null { return this.querySelectorAll(selector)[0] || null; }
}

function node(className: string, id = '', ...children: Node[]): Node {
  const made = new Node();
  made.className = className;
  made.id = id;
  made.append(...children);
  return made;
}

function fakeDialog() {
  const items = node('search-items');
  const layout = node('layout empty', 'list-layout', items);
  const root = node('root', '', layout);
  const document = {
    createElement: () => new Node(),
    getElementById: (id: string) => root.querySelector(`#${id}`),
    querySelector: (selector: string) => root.querySelector(selector),
  };
  const lines = () => root.querySelectorAll('.zotseek-message').map((line) => line.all().at(-1)!.textContent);
  return { win: { document }, layout, items, lines };
}

const TEXTS = { searching: 'Searching', empty: 'Nothing' };

test('the line replaces the one before, and the list stops being empty while it shows', () => {
  const { win, layout, lines } = fakeDialog();
  const { decorate } = createDecorator(TEXTS);

  decorate(win, 'searching');
  assert.deepEqual(lines(), ['Searching']);
  assert.equal(layout.classList.contains('empty'), false);

  decorate(win, 'empty');
  assert.deepEqual(lines(), ['Nothing']);

  decorate(win, null);
  assert.deepEqual(lines(), []);
  assert.equal(layout.classList.contains('empty'), true);
});

test('taking the line away leaves a list with sections as it is', () => {
  const { win, layout, items } = fakeDialog();
  const { decorate } = createDecorator(TEXTS);
  items.append(node('section'));
  layout.classList.remove('empty');

  decorate(win, 'searching');
  decorate(win, null);
  assert.equal(layout.classList.contains('empty'), false);
});

test('our section gets the icon once, however often the list is decorated', () => {
  const { win, items } = fakeDialog();
  const { decorate } = createDecorator(TEXTS);
  const header = node('header', '', node('header-label'));
  items.append(node('section', 'list-zotseek-items', header));

  decorate(win, null);
  decorate(win, null);

  assert.deepEqual(header.children.map((c) => [...c.classes][0]), ['zotseek-icon', 'header-label']);
});

test('removing leaves nothing of ours in the dialog', () => {
  const { win, layout, items } = fakeDialog();
  const decorator = createDecorator(TEXTS);
  items.append(node('section', 'list-zotseek-items', node('header')));
  decorator.decorate(win, 'searching');

  decorator.remove(win);

  assert.deepEqual(items.children, []);
  assert.equal(layout.classList.contains('empty'), true);
});
