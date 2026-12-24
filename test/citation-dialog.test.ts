/**
 * What the plugin hands to the citation dialog hook: the passages turned into
 * rows Zotero can draw, and the line and icon drawn around them.
 */

import { installZoteroStub } from './helpers/zotero-stub'; // must come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecorator } from '../src/ui/citation-dialog-nodes';
import { toHits } from '../src/ui/citation-dialog';
import type { RelatedPassage } from '../src/core/related-passages';

/** An item that, like Zotero's, throws when read before its data is loaded. */
function fakeItem(id: number, state: { deleted?: boolean; regular?: boolean } = {}) {
  const item: any = {
    id,
    loaded: false,
    get deleted() { return read(!!state.deleted); },
    isRegularItem: () => read(state.regular !== false),
    getDisplayTitle: () => read(`Paper ${id}`),
  };
  function read<T>(value: T): T {
    if (!item.loaded) throw new Error(`item ${id} read before its data was loaded`);
    return value;
  }
  return item;
}

function installItems(items: any[]) {
  const zotero = installZoteroStub();
  zotero.Items = {
    getAsync: async (id: number) => items.find((item) => item.id === id) || false,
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
  installItems([
    fakeItem(1), fakeItem(2, { deleted: true }), fakeItem(3, { regular: false }), fakeItem(5),
  ]);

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
