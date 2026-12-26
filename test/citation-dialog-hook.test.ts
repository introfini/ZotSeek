/**
 * Related passages in one citation dialog: when our search runs, what the list
 * shows while it runs and after, and what is left of Zotero's own behaviour.
 *
 * The fake follows Zotero 11's citationDialog.js where the hook depends on it:
 * search() redraws once with nothing found and again when it is done, a redraw
 * reads the groups when it starts and replaces the list when it ends, and
 * nothing stops two redraws from overlapping. A resize ends by focusing the field
 * with the caret at its end, except on Zotero 8.
 */

import './helpers/zotero-stub'; // must come first
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_KEY, hookDialog, missingMembers } from '../src/ui/citation-dialog-hook';
import type { HookDeps, ListMessage, RelatedHit } from '../src/ui/citation-dialog-hook';

const SENTENCE = 'retrieval reduces hallucination in language models';
const OTHER = 'spaced practice improves retention of new vocabulary';

type Item = { id: number; libraryID: number };
type Matches = Partial<Record<'found' | 'open' | 'selected' | 'cited', Item[]>>;

const item = (id: number): Item => ({ id, libraryID: 1 });
const hits = (...ids: number[]): RelatedHit[] =>
  ids.map((id) => ({ item: item(id), passage: `passage ${id}`, tooltip: '' }));

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/**
 * What a modal prompt does while it is open: the promises that are ready go on,
 * inside the call that opened it. Not to be called from a promise itself.
 */
const runPromises = (): void => (process as any)._tickCallback();

/** Lets everything that does not wait for a timer finish. */
async function drain(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
}

async function until(condition: () => boolean): Promise<void> {
  const limit = Date.now() + 2000;
  while (!condition()) {
    assert.ok(Date.now() < limit, `never happened: ${condition}`);
    await new Promise((r) => setTimeout(r, 1));
  }
}

type Options = { filterLibraryIDs?: number[]; version?: 8 | 9 | 11 };

const LIBRARY_HEIGHT = 450;
/** 250 in Zotero: longer than a resize of ours takes to start. */
const TYPING_PAUSE_MS = 25;

const element = (more: object) => ({
  ...more,
  children: [] as any[],
  append(child: any) { this.children.push(child); },
  addEventListener() {},
});

/** A row of the list. Its id is the item's, as in Zotero. */
const rowOf = (id: number) => {
  const classes = new Set<string>(['item']);
  return element({
    id,
    classes,
    classList: {
      add: (...names: string[]) => { for (const name of names) classes.add(name); },
      remove: (...names: string[]) => { for (const name of names) classes.delete(name); },
      contains: (name: string) => classes.has(name),
    },
  });
};

function fakeDialog({ filterLibraryIDs, version = 11 }: Options = {}) {
  const spinner: string[] = [];
  const redraws: any[] = [];
  const added: Array<{ ids: any[]; typed: string }> = [];
  const holds: Array<Promise<void> | null> = [];
  const matches: Record<string, Matches> = {};
  const inCitation: number[] = [];
  const heights: number[] = [];
  const ends: string[] = [];
  let resizing = 0;
  const waiting = new Set<any>();
  const lists: Record<string, { sections: any[]; line: ListMessage }> = {
    list: { sections: [], line: null },
    library: { sections: [], line: null },
  };
  const rowsIn = (type: string): any[] => lists[type].sections.flatMap((s) => s.nodes);
  const allRows = () => [...rowsIn('list'), ...rowsIn('library')];
  const selectedRows = () => allRows().filter((row) => row.classes.has('selected'));

  /** How much the list has in it; the rest of the window takes 50. */
  const listHeight = () =>
    40 * lists.list.sections.flatMap((s) => s.nodes).length + (lists.list.line ? 25 : 0);

  const field = {
    value: '',
    attached: true,
    caret: [0, 0],
    remove() { this.attached = false; },
    focus() { ends.push('focus'); win.document.activeElement = field; },
    setSelectionRange(start: number, end: number) { this.caret = [start, end]; },
  };
  class BubbleInput {
    contains(node: any) { return node === field && field.attached; }
    getCurrentInput() { return field.attached ? field : false; }
    refocusInput() {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      return field;
    }
  }
  const bubbleInput = new BubbleInput();

  const setHeight = (height: number) => {
    if (height !== win.height) heights.push(height);
    win.height = height;
  };

  class CitationDialogHelpers {
    smoothResizingPromise = Promise.resolve();
    // Zotero's, for two of its labels and numbers only
    extractLocator(text: string) {
      const found = /(?:^| )((?:chapter|chap\.?|page|p\.?)\s*\d+(?:[\s,-:]+\d+)*)\s*$/i.exec(text)
        ?? /(:\s*\d+(?:[\s,-]*\d*)*)$/.exec(text.trim());
      return found && { fullLocatorString: found[1] };
    }
  }
  // Zotero 8 has no animation
  class AnimatingHelpers extends CitationDialogHelpers {
    smoothResize(_width: number, height: number, { onComplete }: { onComplete?: () => void } = {}) {
      let resolve!: () => void;
      this.smoothResizingPromise = new Promise((r) => { resolve = r; });
      const end = () => {
        setHeight(height);
        resolve();
        onComplete?.();
      };
      if (dialog.heldAnimations) dialog.heldAnimations.push(end);
      else setTimeout(end, 5);
    }
  }
  const Helpers = version === 8 ? new CitationDialogHelpers() : new AnimatingHelpers();

  class CitationDialogSearchHandler {
    searchValue = '';
    searching = false;
    results: Required<Matches> = { found: [], open: [], selected: [], cited: [] };
    setSearchValue(text: string) { this.searchValue = this.cleanSearchQuery(text); }
    // Zotero's, in English, without its cases for an ISBN, a DOI and a very short text
    cleanSearchQuery(text: string) {
      return text.replace(/[()]/g, '').replace(/[&,.;]/g, '')
        .replace(' and ', ' ') // the first one only
        .replace(/ et al(?:.\s*|\s+|$)/g, ' ')
        .trim()
        .replace(/:\s*$/, '');
    }
    getItem(id: string) {
      const own = Object.values(this.results).flat().find((i) => i.id === parseInt(id));
      return own || (version === 8 ? null : item(parseInt(id)));
    }
    getOrderedSearchResultGroups(citedIDs: Set<number> = new Set()) {
      const groups: any[] = [];
      for (const key of ['selected', 'open'] as const) {
        const group = this.results[key].filter((i) => !citedIDs.has(i.id));
        if (group.length) groups.push({ key, group });
      }
      if (this.results.cited.length) groups.push({ key: 'cited', group: this.results.cited });
      if (this.results.found.length) groups.push({ key: 1, group: this.results.found, isLibrary: true });
      return groups;
    }
    async refreshSelectedAndOpenItems() {
      this.results.open = matches[this.searchValue]?.open ?? [];
      this.results.selected = matches[this.searchValue]?.selected ?? [];
      this.results.found = [];
    }
    async refreshCitedItems() { this.results.cited = matches[this.searchValue]?.cited ?? []; }
    async refreshLibraryItems() {
      const found = matches[this.searchValue]?.found ?? [];
      await null;
      this.results.found = found;
    }
  }
  const SearchHandler = new CitationDialogSearchHandler();

  class Layout {
    lastSearch: object | null = null;
    constructor(public type: string) {}

    async refreshItemsList({ retainItemsState, skipWindowResize }: any = {}) {
      const hold = holds.shift();
      const sections: any[] = [];
      for (const { key, group } of SearchHandler.getOrderedSearchResultGroups(new Set(inCitation))) {
        await dialog.headerText;
        const nodes: any[] = [];
        for (const i of group) {
          const node = await this.createItemNode(i, null);
          node.addEventListener('click', () => {});
          nodes.push(node);
        }
        const section = {
          id: `${this.type}-${key}-items`,
          key,
          count: group.length, // the header has it
          // What a fragment holds goes in, and the fragment does not
          nodes: nodes.flatMap((n) => (n.isFragment ? n.children : [n])),
          querySelectorAll(selector: string) {
            assert.equal(selector, '.item.selected');
            return section.nodes.filter((n: any) => n.classes.has('selected'));
          },
          remove() { list.sections = list.sections.filter((s) => s !== section); },
        };
        sections.push(section);
      }
      await hold;
      if (dialog.redrawError) throw dialog.redrawError;
      const list = lists[this.type];
      const { document } = win;
      const focused = allRows().includes(document.activeElement) ? document.activeElement : null;
      const wereSelected = selectedRows();
      list.sections = sections;
      list.line = null;
      if (focused && !allRows().includes(focused)) document.activeElement = document.body;
      if (retainItemsState) {
        const again = (old: any) => allRows().find((row) => row.id === old.id);
        if (focused) again(focused)?.focus();
        for (const old of wereSelected) {
          const row = again(old);
          row?.classes.add('selected');
          if (old.classes.has('current')) row?.classes.add('current');
        }
      }
      // Zotero 8 selects the first row wherever the focus is
      else if (version === 8 || bubbleInput.contains(document.activeElement)) this.markPreSelected();
      if (document.activeElement === document.body && focused) bubbleInput.refocusInput();
      if (!skipWindowResize) this.resizeWindow();
    }

    async createItemNode(i: Item, _index: number | null): Promise<any> {
      if (dialog.undrawable.has(i.id)) throw new Error(`item ${i.id} not loaded`);
      const row: any = rowOf(i.id);
      row.focus = () => { win.document.activeElement = row; };
      return row;
    }

    markPreSelected() {
      for (const row of selectedRows()) row.classList.remove('selected', 'current');
      const first = rowsIn(win.currentLayout.type)[0];
      if (!first || !(SearchHandler.searchValue.length > 0 || !inCitation.length)) return;
      first.classes.add('current');
      selectRows(first);
    }

    async search(value: string, { skipDebounce = false } = {}) {
      if (win.accepted) return;
      spinner.push('show');
      SearchHandler.searching = true;
      SearchHandler.setSearchValue(value);
      await SearchHandler.refreshSelectedAndOpenItems();
      SearchHandler.refreshCitedItems();
      await this.refreshItemsList({ skipWindowResize: true });
      if (!skipDebounce) {
        const mine = {};
        this.lastSearch = mine;
        await (dialog.typingPause ?? new Promise((r) => setTimeout(r, TYPING_PAUSE_MS)));
        if (this.lastSearch !== mine) return;
      }
      await SearchHandler.refreshLibraryItems();
      await this.refreshItemsList();
      SearchHandler.searching = false;
      spinner.push('hide');
    }

    // Library mode only ever grows the window, and starts as soon as it has measured
    async resizeWindow(): Promise<void> {
      resizing++;
      if (Helpers instanceof AnimatingHelpers) await Helpers.smoothResizingPromise;
      if (win.height >= LIBRARY_HEIGHT) {
        resizing--;
        return;
      }
      if (!(Helpers instanceof AnimatingHelpers)) {
        setHeight(LIBRARY_HEIGHT);
        resizing--;
        return;
      }
      await new Promise<void>((resolve) => {
        Helpers.smoothResize(1000, LIBRARY_HEIGHT, {
          onComplete: () => {
            resizing--;
            bubbleInput.refocusInput();
            win.document.documentElement.setAttribute('dialog-layout', this.type);
            resolve();
          },
        });
      });
    }
  }

  class ListLayout extends Layout {
    constructor() { super('list'); }

    async refreshItemsList(opts: any = {}) {
      redraws.push(opts);
      await super.refreshItemsList(opts);
    }

    // Measures at once and resizes later. Zotero 10 and 11 do nothing when the
    // window already fits, and only their promise waits for the animation.
    async resizeWindow() {
      resizing++;
      await Helpers.smoothResizingPromise;
      if (dialog.resizeError) {
        resizing--;
        throw dialog.resizeError;
      }
      const height = 50 + listHeight();
      const { documentElement } = win.document;
      if (version === 11 && height === win.height) {
        documentElement.setAttribute('dialog-layout', this.type);
        resizing--;
        return;
      }
      const animation = new Promise<void>((resolve) => {
        setTimeout(() => {
          if (!(Helpers instanceof AnimatingHelpers)) {
            setHeight(height);
            resizing--;
            return;
          }
          Helpers.smoothResize(800, height, {
            onComplete: () => {
              resizing--;
              bubbleInput.refocusInput();
              documentElement.setAttribute('dialog-layout', this.type);
              resolve();
            },
          });
        }, dialog.startsAfter);
      });
      if (version === 11) await animation;
    }
  }

  function selectRows(from: any, to: any = from) {
    const rows = allRows();
    for (const row of rows) row.classList.remove('selected', 'selected-first', 'selected-last');
    if (!from) return;
    const [start, end] = [rows.indexOf(from), rows.indexOf(to)].sort((a, b) => a - b);
    for (const row of rows.slice(start, end + 1)) row.classes.add('selected');
    rows[start].classes.add('selected-first');
    rows[end].classes.add('selected-last');
  }

  // Zotero's own handling of the keyboard and of clicks, for List mode
  let multiselectStart: any = null;
  const accept = () => { win.accepted = true; };
  const cite = (rows: any[]) =>
    win.IOManager.addItemsToCitation(rows.map((row) => SearchHandler.getItem(String(row.id))));

  function navigate(current: any, forward: boolean, shouldFocus: boolean, multiSelect: boolean) {
    const rows = rowsIn('list');
    const at = rows.indexOf(current);
    const next = rows[at < 0 ? 0 : at + (forward ? 1 : -1)];
    if (!next) return;
    if (shouldFocus) next.focus();
    current?.classes.delete('current');
    next.classes.add('current');
    if (!multiSelect) multiselectStart = null;
    else if (!rows.includes(multiselectStart)) multiselectStart = current || next;
    selectRows(multiselectStart ?? next, next);
  }

  function clickRow(row: any, { shift = false, cmd = false } = {}) {
    if (cmd) row.classes[row.classes.has('selected') ? 'delete' : 'add']('selected');
    else if (shift) {
      const rows = rowsIn('list');
      selectRows(rows.find((r) => r.classes.has('selected')) ?? rows[0], row);
    }
    else cite(row.classes.has('selected') ? selectedRows() : [row]);
  }

  function keydown(key: 'Enter' | 'ArrowDown' | 'ArrowUp' | 'Tab', { shift = false, cmd = false } = {}) {
    const active = win.document.activeElement;
    const rows = rowsIn('list');
    const inField = bubbleInput.contains(active);
    const current = rows.find((row) => row.classes.has('current')) ?? null;
    if (key === 'Enter') {
      if (cmd) accept();
      else if (rows.includes(active)) clickRow(active);
      else if (!inField) accept();
      else if (selectedRows().length) cite(selectedRows());
      else if (!field.value.length) accept();
    }
    else if (key === 'Tab') {
      if (!inField) throw new Error('only from the field');
      if (current) current.focus();
      else navigate(null, true, true, false);
    }
    else if (inField) {
      const down = key === 'ArrowDown';
      if (current && current === rows[0] && !down && !shift) {
        selectRows(null);
        current.classes.delete('current');
        multiselectStart = null;
      }
      else if (current || down) navigate(current, down, false, shift);
    }
    else if (rows.includes(active)) {
      if (key === 'ArrowUp' && active === rows[0] && !shift) bubbleInput.refocusInput();
      else navigate(active, key === 'ArrowDown', true, shift);
    }
  }

  const IOManager = {
    async addItemsToCitation(items: any, _options?: any) {
      if (win.accepted || SearchHandler.searching) return;
      if (!Array.isArray(items)) items = [items];
      if (dialog.retractionWarning && !dialog.retractionWarning()) return;
      const input: any = bubbleInput.getCurrentInput();
      added.push({ ids: items.map((i: any) => i.id), typed: input?.value || '' });
      if (dialog.keepsField) return;
      if (input) input.remove();
      await null;
      inCitation.push(...items.map((i: any) => i.id));
      await win.currentLayout.refreshItemsList();
    },
  };

  const listLayout = new ListLayout();
  const libraryLayout = new Layout('library');
  const win: any = {
    closed: false,
    accepted: undefined,
    height: 50,
    currentLayout: listLayout,
    listLayout,
    libraryLayout,
    SearchHandler,
    Helpers,
    IOManager,
    DIALOG_STATE: { type: 'citation', isCitingItems: () => win.DIALOG_STATE.type === 'citation' },
    arguments: [{ wrappedJSObject: { filterLibraryIDs } }],
    setTimeout: (step: () => void, ms: number) => {
      if (win.closed) throw new Error('the window is closed');
      // A search left without an answer must not keep the test run waiting
      if (ms >= 5000) return setTimeout(step, ms).unref();
      resizing++;
      const timer = setTimeout(() => { waiting.delete(timer); resizing--; step(); }, ms);
      waiting.add(timer);
      return timer;
    },
    clearTimeout: (timer: any) => {
      if (waiting.delete(timer)) resizing--;
      clearTimeout(timer);
    },
    document: {
      body: {},
      documentElement: { setAttribute(name: string, value: string) { ends.push(`${name}=${value}`); } },
      activeElement: field as any,
      createDocumentFragment: () => element({ isFragment: true }),
      getElementById: (id: string) => {
        if (id === 'bubble-input') return bubbleInput;
        if (id === 'list-layout-wrapper') {
          const clientHeight = win.height - 50;
          return { clientHeight, scrollHeight: Math.max(clientHeight, listHeight()) };
        }
        return lists.list.sections.find((s) => s.id === id) ?? null;
      },
    },
  };

  const dialog = {
    win, listLayout, libraryLayout, SearchHandler, Helpers, IOManager, field, bubbleInput, matches, inCitation,
    spinner, redraws, added, heights,
    /** What the ends of resizes did, in order: focus the field, note the layout. */
    ends,
    list: lists.list,
    library: lists.library,
    /** Shows Zotero's prompt about a retracted paper; false when the person declines. */
    retractionWarning: null as null | (() => boolean),
    /** Makes addItemsToCitation read the field and leave it there. */
    keepsField: false,
    /** What Zotero waits for before it searches, instead of the usual pause. */
    typingPause: null as null | Promise<void>,
    /** Items whose data Zotero cannot read, by id. */
    undrawable: new Set<number>(),
    /** What a redraw waits for before it draws the rows of each section. */
    headerText: null as null | Promise<void>,
    /** Makes a redraw fail before it changes the list. */
    redrawError: null as null | Error,
    /** Set to an array, it gets what ends each resize, for the test to call. */
    heldAnimations: null as null | Array<() => void>,
    /** How long after a resize has measured it starts, in ms. */
    startsAfter: 10,
    /** Makes a resize fail while it measures. */
    resizeError: null as null | Error,
    /** Every resize asked for has started and ended. */
    async resized() {
      await drain();
      await until(() => resizing === 0);
    },
    /** The next redraws to start end only when their hold is released; null lets one through. */
    hold: (...next: Array<Promise<void> | null>) => { holds.push(...next); },
    /** What a person does: type, and wait for Zotero's own search. */
    async type(text: string) {
      field.value = text;
      let query = SearchHandler.cleanSearchQuery(text);
      const locator = Helpers.extractLocator(query);
      if (locator) query = query.replace(locator.fullLocatorString, '');
      if (query !== SearchHandler.searchValue) await listLayout.search(query);
      await drain();
    },
    async refocus() {
      await listLayout.search(SearchHandler.searchValue);
      await drain();
    },
    /** A click on List or Library. Only Zotero 8 searches without resizing first. */
    async mode(type: 'list' | 'library') {
      for (const { sections } of Object.values(lists)) for (const section of sections) section.nodes = [];
      win.currentLayout = type === 'list' ? listLayout : libraryLayout;
      if (version !== 8) await win.currentLayout.resizeWindow();
      await win.currentLayout.search(SearchHandler.searchValue, { skipDebounce: true });
      await drain();
    },
    sections: () => lists.list.sections.map((s) => s.key),
    async press(...args: Parameters<typeof keydown>) {
      keydown(...args);
      await drain();
    },
    /** A click on the row of this item, with the keys held. */
    async click(id: number, keys = {}) {
      clickRow(rowsIn('list').find((row) => row.id === id), keys);
      await drain();
    },
    /** The items Enter in the field would cite, and the one the arrows go on from. */
    selected: (): number[] => selectedRows().map((row) => row.id),
    current: (): number | null => allRows().find((row) => row.classes.has('current'))?.id ?? null,
    ours: (): number[] | null =>
      lists.list.sections.find((s) => s.key === GROUP_KEY)?.nodes.map((n: any) => n.id) ?? null,
    nodes: () => lists.list.sections.flatMap((s) => s.nodes),
  };
  return dialog;
}

type Dialog = ReturnType<typeof fakeDialog>;
type Answer = RelatedHit[] | null | Promise<RelatedHit[] | null>;

function hook(dialog: Dialog, answers: Record<string, Answer> = {}, overrides: Partial<HookDeps> = {}) {
  const calls = {
    find: [] as Array<[string, number[] | null]>,
    messages: [] as ListMessage[],
    errors: [] as string[],
  };
  const deps: HookDeps = {
    hasPassages: async () => true,
    find: async (text, libraryIDs) => {
      calls.find.push([text, libraryIDs]);
      return answers[text.trim()] ?? null;
    },
    decorate: (_win, message) => {
      // Only the changes, so that a test reads as what a person sees
      if (!calls.messages.length || calls.messages.at(-1) !== message) calls.messages.push(message);
      dialog.list.line = message;
    },
    passageNode: async (_win, hit) => ({ cloneNode: () => ({ text: hit.passage }) }),
    timeoutMs: 5000,
    onError: (_where, error: any) => { calls.errors.push(error?.message ?? String(error)); },
    ...overrides,
  };
  return { calls, unhook: hookDialog(dialog.win, deps) };
}

describe('when our search runs', () => {
  test('a statement Zotero does not match gets a last section, without touching Zotero\'s state', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise });

    await dialog.type(SENTENCE);
    assert.deepEqual(calls.messages, [null, 'searching']);
    assert.equal(dialog.list.line, 'searching');
    assert.equal(dialog.SearchHandler.searching, false);

    answer.resolve(hits(7, 3));
    await drain();
    assert.deepEqual(calls.messages, [null, 'searching', null]);
    assert.deepEqual(dialog.ours(), [7, 3]);
    assert.deepEqual(dialog.nodes().map((n) => n.children), [[{ text: 'passage 7' }], [{ text: 'passage 3' }]]);
    assert.deepEqual(dialog.spinner, ['show', 'hide']);
    assert.deepEqual(calls.errors, []);
  });

  test('our section is last, after the placeholder of cited items still loading', async () => {
    const dialog = fakeDialog();
    const groups = dialog.SearchHandler.getOrderedSearchResultGroups;
    dialog.SearchHandler.getOrderedSearchResultGroups = function (cited) {
      return [{ key: 'cited', group: [] }, ...groups.call(this, cited)];
    };
    hook(dialog, { [SENTENCE]: hits(7) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.sections(), ['cited', GROUP_KEY]);
  });

  for (const key of ['found', 'open', 'selected', 'cited'] as const) {
    test(`a match in "${key}" is enough not to search`, async () => {
      const dialog = fakeDialog();
      dialog.matches[SENTENCE] = { [key]: [item(1)] };
      const { calls } = hook(dialog, { [SENTENCE]: hits(7) });
      await dialog.type(SENTENCE);
      assert.deepEqual(calls.find, []);
      assert.deepEqual(calls.messages, [null]);
      assert.equal(dialog.ours(), null);
    });
  }

  test('a match already in the citation, which Zotero does not list, is still a match', async () => {
    const dialog = fakeDialog();
    dialog.matches[SENTENCE] = { open: [item(1)] };
    dialog.inCitation.push(1);
    const { calls } = hook(dialog, { [SENTENCE]: hits(7) });
    await dialog.type(SENTENCE);
    assert.deepEqual(calls.find, []);
  });

  for (const text of ['smith 2020', '']) {
    test(`"${text}" is not searched for`, async () => {
      const dialog = fakeDialog();
      const { calls } = hook(dialog, { [text]: hits(7) });
      await dialog.type('doe'); // Zotero does not search for the text it has
      await dialog.type(text);
      assert.deepEqual(calls.find, []);
      assert.deepEqual(calls.messages, [null]);
    });
  }

  test('the name of a concept is searched for', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { 'white box paradox': hits(7) });
    await dialog.type('white box paradox');
    assert.deepEqual(calls.find.length, 1);
    assert.deepEqual(dialog.ours(), [7]);
  });

  test('Library mode is left alone', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(7) });
    dialog.win.currentLayout = dialog.libraryLayout;
    await dialog.libraryLayout.search(SENTENCE);
    await dialog.type(SENTENCE);
    assert.deepEqual(calls.find, []);
  });

  for (const type of ['add-note', 'annotations']) {
    test(`the "${type}" dialog is left alone`, async () => {
      const dialog = fakeDialog();
      dialog.win.DIALOG_STATE.type = type;
      const { calls } = hook(dialog, { [SENTENCE]: hits(7) });
      await dialog.type(SENTENCE);
      assert.deepEqual(calls.find, []);
    });
  }

  test('nothing indexed: no line, no search, no extra redraw', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(7) }, { hasPassages: async () => false });
    await dialog.type(SENTENCE);
    assert.deepEqual(calls.find, []);
    assert.deepEqual(calls.messages, [null]);
    assert.equal(dialog.redraws.length, 2);
  });

  test('the libraries the dialog is limited to reach the search', async () => {
    const limited = fakeDialog({ filterLibraryIDs: [5] });
    const { calls } = hook(limited);
    await limited.type(SENTENCE);
    assert.deepEqual(calls.find, [[SENTENCE, [5]]]);

    const free = fakeDialog();
    const second = hook(free);
    await free.type(SENTENCE);
    assert.deepEqual(second.calls.find, [[SENTENCE, null]]);
  });
});

describe('the text we search for', () => {
  const TYPED = 'It is essential to combine trust, reliance and use, and to measure (all) of them.';
  const CLEANED = 'It is essential to combine trust reliance use and to measure all of them';

  /** What reaches find when this is typed, and what went wrong. */
  async function found(text: string, change: (dialog: Dialog) => void = () => {}) {
    const dialog = fakeDialog();
    const { calls } = hook(dialog);
    change(dialog);
    await dialog.type(text);
    return { dialog, calls, texts: calls.find.map(([t]) => t) };
  }

  test('is the sentence as typed, and the field stays as it was', async () => {
    const { dialog, calls, texts } = await found(TYPED);
    assert.deepEqual(texts, [TYPED]);
    assert.equal(dialog.SearchHandler.searchValue, CLEANED.replace(' and ', ' '));
    assert.equal(dialog.field.value, TYPED);
    assert.deepEqual(dialog.field.caret, [0, 0]);
    assert.deepEqual(dialog.ends.filter((end) => end === 'focus'), []);
    assert.deepEqual(calls.errors, []);
  });

  for (const [locator, rest] of [
    [' chapter 5', ''], [' chapter 5.', '.'], [' p. 5', ''], [' p. 5, 7', ''], [': 10-15', ''], [' (chapter 5)', ' ()'],
  ]) {
    test(`is without the locator in "...${locator}"`, async () => {
      const { texts, calls } = await found('Trust, reliance and use must be measured' + locator);
      assert.deepEqual(texts, ['Trust, reliance and use must be measured' + rest]);
      assert.deepEqual(calls.errors, []);
    });
  }

  test('is what Zotero searches for when the words of the locator are earlier on too', async () => {
    const { texts } = await found('As chapter 5 says, trust and reliance differ, chapter 5');
    // Zotero takes out the first, so what is left is not what it searches for
    assert.deepEqual(texts, ['As  says trust reliance differ chapter 5']);
  });

  test('is what Zotero searches for when the locator cannot be found in what was typed', async () => {
    const { texts } = await found('Trust, reliance and use must be measured, p. 5.');
    assert.deepEqual(texts.map((t) => t.trim()), ['Trust reliance use must be measured']);
  });

  const without: Record<string, (dialog: Dialog) => void> = {
    'there is no field': (d) => { d.field.remove(); },
    'the field has another text': (d) => {
      const { search } = d.listLayout;
      d.listLayout.search = function (...args) { d.field.value = OTHER; return search.apply(this, args); };
    },
    'reading the field fails': (d) => {
      Object.defineProperty(d.field, 'value', { get() { throw new Error('gone'); }, set() {} });
    },
  };
  for (const [name, change] of Object.entries(without)) {
    test(`is what Zotero searches for when ${name}`, async () => {
      const { texts, calls } = await found(TYPED, change);
      assert.deepEqual(texts, [CLEANED]);
      assert.deepEqual([...new Set(calls.errors)], name === 'reading the field fails' ? ['gone'] : []);
    });
  }

  test('is what Zotero searches for in a version that cleans in another way', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog);
    dialog.SearchHandler.setSearchValue = function (text) { this.searchValue = text; };
    (dialog.SearchHandler as any).cleanSearchQuery = undefined;
    dialog.field.value = TYPED;
    await dialog.listLayout.search(CLEANED);
    await drain();
    assert.deepEqual(calls.find, [[CLEANED, null]]);
  });

  test('is as typed too when Zotero searches again with its own cleaned text', async () => {
    const dialog = fakeDialog();
    const text = 'Trust and reliance and use and care and time, all differ.'; // one "and" goes at each cleaning
    dialog.field.value = text;
    dialog.SearchHandler.setSearchValue(text);
    dialog.SearchHandler.setSearchValue(dialog.SearchHandler.searchValue);
    const { calls } = hook(dialog);
    await dialog.refocus();
    assert.deepEqual(calls.find, [[text, null]]);
  });

  test('does not decide whether we search: what Zotero searches for does', async () => {
    const { texts } = await found('smith chapter 5'); // two words as typed, one without the locator
    assert.deepEqual(texts, []);
  });

  test('a comma more starts no second search, also when Zotero searches again', async () => {
    const { dialog, calls } = await found(TYPED);
    await dialog.type(TYPED.replace('essential', 'essential,'));
    await dialog.refocus();
    assert.equal(calls.find.length, 1);
  });

  test('is read without emptying the field while the retraction warning is open', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    let during = '';
    dialog.retractionWarning = () => {
      dialog.field.value = TYPED;
      void dialog.listLayout.search(CLEANED, { skipDebounce: true });
      runPromises();
      during = dialog.field.value;
      return false;
    };
    await new Promise<void>((resolve) => setImmediate(() => {
      void dialog.IOManager.addItemsToCitation([item(1)]);
      resolve();
    }));
    await drain();
    assert.equal(during, TYPED);
    assert.deepEqual(calls.find.at(-1), [TYPED, null]);
  });
});

describe('what the list shows', () => {
  test('nothing close says so, nothing searched says nothing', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: [], [OTHER]: null });
    await dialog.type(SENTENCE);
    assert.equal(dialog.list.line, 'empty');
    assert.equal(dialog.ours(), null);

    await dialog.type(OTHER);
    assert.equal(calls.find.length, 2);
    assert.equal(dialog.list.line, null);
  });

  test('of two texts typed in a row only the second is answered', async () => {
    const dialog = fakeDialog();
    const first = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: first.promise, [OTHER]: hits(2) });
    await dialog.type(SENTENCE);
    await dialog.type(OTHER);
    assert.deepEqual(dialog.ours(), [2]);
    first.resolve(hits(1));
    await drain();
    assert.deepEqual(dialog.ours(), [2]);
  });

  test('an answer that comes while the next text waits its turn is not drawn', async () => {
    const dialog = fakeDialog();
    const first = deferred<RelatedHit[]>();
    const second = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: first.promise, [OTHER]: second.promise });
    await dialog.type(SENTENCE);
    const pause = deferred();
    dialog.typingPause = pause.promise;
    const typing = dialog.listLayout.search(OTHER);
    await drain();
    const redraws = dialog.redraws.length;
    first.resolve(hits(1));
    await drain();
    assert.equal(dialog.redraws.length, redraws);
    assert.equal(dialog.ours(), null);
    assert.equal(dialog.list.line, null);
    pause.resolve();
    await typing;
    await drain();
    assert.deepEqual(calls.find.map(([text]) => text), [SENTENCE, OTHER]);
    assert.equal(dialog.list.line, 'searching');
  });

  test('a search overtaken by the next key starts nothing', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1), [OTHER]: hits(2) });
    await Promise.all([dialog.listLayout.search(SENTENCE), dialog.listLayout.search(OTHER)]);
    await drain();
    assert.deepEqual(calls.find.map(([text]) => text), [OTHER]);
    assert.deepEqual(dialog.ours(), [2]);
  });

  test('clearing the text clears the section and the line', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1), [OTHER]: [] });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);
    await dialog.type('');
    assert.deepEqual(dialog.sections(), []);

    await dialog.type(OTHER);
    assert.equal(dialog.list.line, 'empty');
    await dialog.type('');
    assert.equal(dialog.list.line, null);
  });

  test('a search that takes too long gives up, and its answer comes too late', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise }, { timeoutMs: 20 });
    await dialog.type(SENTENCE);
    await until(() => calls.messages.length === 3);
    assert.deepEqual(calls.messages, [null, 'searching', null]);
    answer.resolve(hits(1));
    await drain();
    assert.equal(dialog.ours(), null);

    await dialog.refocus();
    assert.equal(calls.find.length, 2);
    assert.deepEqual(dialog.ours(), [1]);
  });

  test('a search given up does not take the next one with it', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: new Promise(() => {}), [OTHER]: hits(2) }, { timeoutMs: 20 });
    dialog.typingPause = Promise.resolve();
    await dialog.type(SENTENCE);
    await dialog.type(OTHER);
    await new Promise((r) => setTimeout(r, 30));
    await dialog.refocus();
    assert.deepEqual(dialog.ours(), [2]);
    assert.equal(calls.find.length, 2);
  });

  test('a text given up before we know that anything is indexed is not searched for', async () => {
    const dialog = fakeDialog();
    const indexed = deferred<boolean>();
    const { calls } = hook(dialog, {}, { hasPassages: () => indexed.promise });
    await dialog.type(SENTENCE);
    await dialog.type('');
    indexed.resolve(true);
    await drain();
    assert.deepEqual(calls.find, []);
    assert.equal(dialog.list.line, null);
  });

  test('a search that fails is reported once and leaves Zotero\'s list', async () => {
    const dialog = fakeDialog();
    const failure = Promise.reject(new Error('server down'));
    failure.catch(() => {});
    const { calls } = hook(dialog, { [SENTENCE]: failure });
    await dialog.type(SENTENCE);
    assert.deepEqual(calls.errors, ['server down']);
    assert.deepEqual(dialog.sections(), []);
    assert.equal(dialog.list.line, null);

    await dialog.refocus();
    assert.equal(calls.find.length, 2);
  });

  test('the same text again keeps the section and does not search again', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) });
    // Zotero takes the locator out and leaves the space; the next search passes its cleaned text
    await dialog.type(`${SENTENCE} chapter 5`);
    const secondRedraw = deferred();
    dialog.hold(null, secondRedraw.promise);
    const refocus = dialog.refocus();
    await until(() => dialog.redraws.length === 5);
    assert.deepEqual(dialog.ours(), [1], 'gone after the first redraw');
    secondRedraw.resolve();
    await refocus;
    assert.deepEqual(dialog.ours(), [1]);
    assert.deepEqual(calls.find, [[SENTENCE, null]]);
  });

  test('the same text again while we search does not start a second search', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    await dialog.refocus();
    assert.equal(dialog.list.line, 'searching');
    answer.resolve(hits(1));
    await drain();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(calls.find.length, 1);
  });

  test('at most 8 are shown, none of them already cited or twice', async () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const dialog = fakeDialog();
    dialog.inCitation.push(1, 5, 9);
    hook(dialog, { [SENTENCE]: hits(...ids), [OTHER]: hits(2, ...ids.slice(0, 10)) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [2, 3, 4, 6, 7, 8, 10, 11]);
    await dialog.type(OTHER);
    assert.deepEqual(dialog.ours(), [2, 3, 4, 6, 7, 8, 10]);
  });

  test('papers that are all cited leave no section and no line', async () => {
    const dialog = fakeDialog();
    dialog.inCitation.push(1);
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.sections(), []);
    assert.equal(dialog.list.line, null);
  });

  test('a cited item that matches later takes the place of our section', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1, 2) });
    await dialog.type(SENTENCE);
    dialog.SearchHandler.results.cited = [item(1)];
    await dialog.listLayout.refreshItemsList({ retainItemsState: true });
    assert.deepEqual(dialog.sections(), ['cited']);
    assert.deepEqual(dialog.nodes()[0].children, [], 'Zotero\'s own row got our passage');
  });

  test('a cited item that matches during our search ends it', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    dialog.SearchHandler.results.cited = [item(9)];
    await dialog.listLayout.refreshItemsList({ retainItemsState: true });
    assert.equal(dialog.list.line, null);
    answer.resolve([]);
    await drain();
    assert.deepEqual(dialog.sections(), ['cited']);
    assert.equal(dialog.list.line, null);
  });

  test('the window fits the line, also when the same text is searched again', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: [] });
    await dialog.type(SENTENCE);
    await dialog.resized();
    assert.equal(dialog.win.height, 75);
    dialog.heights.length = 0;
    await dialog.refocus();
    await dialog.resized();
    assert.equal(dialog.list.line, 'empty');
    assert.deepEqual(dialog.heights, [], 'shrank without the line and grew back');
  });

  test('the window fits the line of the next text too', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: [], [OTHER]: new Promise(() => {}) });
    await dialog.type(SENTENCE);
    await dialog.resized();
    // The window is still that tall when our line comes, and Zotero is about to shrink it
    await dialog.type(OTHER);
    await dialog.resized();
    assert.equal(dialog.list.line, 'searching');
    assert.equal(dialog.win.height, 75);
  });

  test('the window is not resized for a redraw Zotero asked not to resize for', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: [] });
    await dialog.type(SENTENCE);
    await dialog.resized();
    dialog.win.height = 300;
    await dialog.listLayout.refreshItemsList({ skipWindowResize: true });
    await dialog.resized();
    assert.equal(dialog.list.line, 'empty');
    assert.equal(dialog.win.height, 300);
  });
});

describe('what is selected', () => {
  const VERSIONS = [8, 9, 11] as const;

  /** The marks a row of ours has that Zotero gave it, not the person. */
  const marks = (dialog: Dialog) =>
    dialog.nodes().flatMap((n) => [...n.classes].filter((name) => name !== 'item').map((name) => `${n.id} ${name}`));

  async function withOurs(version: 8 | 9 | 11, ...ids: number[]) {
    const dialog = fakeDialog({ version });
    const hooked = hook(dialog, { [SENTENCE]: hits(...ids) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), ids);
    return { dialog, ...hooked };
  }

  for (const version of VERSIONS) {
    describe(`Zotero ${version}`, () => {
      test('no row of ours is, as our results arrive', async () => {
        const { dialog, calls } = await withOurs(version, 4, 5);
        assert.deepEqual(marks(dialog), []);
        assert.deepEqual(calls.errors, []);

        const elsewhere = fakeDialog({ version });
        const answer = deferred<RelatedHit[]>();
        hook(elsewhere, { [SENTENCE]: answer.promise });
        await elsewhere.type(SENTENCE);
        await elsewhere.resized();
        elsewhere.win.document.activeElement = {};
        answer.resolve(hits(4, 5));
        await drain();
        assert.deepEqual(elsewhere.ours(), [4, 5]);
        assert.deepEqual(marks(elsewhere), []);
      });

      const later: Record<string, (dialog: Dialog) => Promise<unknown>> = {
        'Zotero refreshes the list': (dialog) => dialog.listLayout.refreshItemsList(),
        'the focus comes back to the field': (dialog) => dialog.refocus(),
        'a paper is removed from the citation': async (dialog) => {
          dialog.inCitation.push(9);
          await dialog.listLayout.refreshItemsList();
          dialog.inCitation.pop();
          await dialog.listLayout.refreshItemsList();
        },
        'the dialog goes to Library and back to List': async (dialog) => {
          await dialog.mode('library');
          await dialog.mode('list');
        },
        'the dialog goes to notes and back to citing': async (dialog) => {
          dialog.win.DIALOG_STATE.type = 'add-note';
          await dialog.refocus();
          assert.equal(dialog.ours(), null);
          dialog.win.DIALOG_STATE.type = 'citation';
          await dialog.refocus();
        },
      };
      for (const [when, act] of Object.entries(later)) {
        test(`none is after ${when}`, async () => {
          const { dialog } = await withOurs(version, 4, 5);
          await dialog.resized();
          await act(dialog);
          await dialog.resized();
          assert.deepEqual(dialog.ours(), [4, 5]);
          assert.deepEqual(marks(dialog), []);
        });
      }

      test('Enter with none chosen changes nothing, however often', async () => {
        const { dialog } = await withOurs(version, 4, 5);
        for (let i = 0; i < 3; i++) await dialog.press('Enter');
        assert.deepEqual(dialog.added, []);
        assert.equal(dialog.win.accepted, undefined);
        assert.equal(dialog.field.value, SENTENCE);
        assert.deepEqual(dialog.ours(), [4, 5]);
        await dialog.press('Enter', { cmd: true });
        assert.deepEqual(dialog.added, []);
        assert.equal(dialog.win.accepted, true);
      });

      test('an Enter pressed for Zotero\'s search does not cite what we find just then', async () => {
        const dialog = fakeDialog({ version });
        const answer = deferred<RelatedHit[]>();
        hook(dialog, { [SENTENCE]: answer.promise });
        await dialog.type(SENTENCE);
        await dialog.press('Enter');
        answer.resolve(hits(4, 5));
        await drain();
        await dialog.press('Enter');
        assert.deepEqual(dialog.ours(), [4, 5]);
        assert.deepEqual(dialog.added, []);
        assert.equal(dialog.win.accepted, undefined);
      });

      test('Down reaches our first row, Enter cites it, and the next is not selected then', async () => {
        const { dialog } = await withOurs(version, 4, 5, 6);
        await dialog.press('ArrowDown');
        assert.deepEqual([dialog.selected(), dialog.current()], [[4], 4]);
        await dialog.press('ArrowDown');
        assert.deepEqual([dialog.selected(), dialog.current()], [[5], 5]);
        await dialog.press('ArrowUp');
        assert.deepEqual([dialog.selected(), dialog.current()], [[4], 4]);
        await dialog.press('ArrowUp');
        assert.deepEqual([dialog.selected(), dialog.current()], [[], null]);
        await dialog.press('Enter');
        assert.deepEqual(dialog.added, []);
        await dialog.press('ArrowDown');
        await dialog.press('Enter');
        assert.deepEqual(dialog.added, [{ ids: [4], typed: '' }]);
        assert.deepEqual(dialog.ours(), [5, 6]);
        assert.deepEqual(marks(dialog), []);
      });

      test('Tab reaches our first row too, and Up goes back to the field', async () => {
        const { dialog } = await withOurs(version, 4, 5);
        await dialog.press('ArrowUp');
        assert.deepEqual(dialog.selected(), []);
        await dialog.press('Tab');
        assert.equal(dialog.win.document.activeElement.id, 4);
        assert.deepEqual(dialog.selected(), [4]);
        await dialog.press('ArrowUp');
        assert.equal(dialog.win.document.activeElement, dialog.field);
        await dialog.press('Tab');
        await dialog.press('Enter');
        assert.deepEqual(dialog.added.map((a) => a.ids), [[4]]);
      });

      test('a click cites the row clicked, and Cmd-clicks only those clicked', async () => {
        const one = await withOurs(version, 4, 5, 6);
        await one.dialog.click(5);
        assert.deepEqual(one.dialog.added.map((a) => a.ids), [[5]]);
        assert.deepEqual(marks(one.dialog), []);

        const two = await withOurs(version, 4, 5, 6);
        await two.dialog.click(5, { cmd: true });
        await two.dialog.click(6, { cmd: true });
        await two.dialog.press('Enter');
        assert.deepEqual(two.dialog.added.map((a) => a.ids), [[5, 6]]);
      });

      test('what the person selects in ours survives a redraw that keeps the state', async () => {
        const { dialog } = await withOurs(version, 4, 5, 6);
        await dialog.press('ArrowDown');
        await dialog.listLayout.refreshItemsList({ retainItemsState: true });
        assert.deepEqual([dialog.selected(), dialog.current()], [[4], 4]);
        await dialog.press('ArrowDown', { shift: true });
        await dialog.listLayout.refreshItemsList({ retainItemsState: true });
        assert.deepEqual([dialog.selected(), dialog.current()], [[4, 5], 5]);
        await dialog.click(6, { shift: true });
        await dialog.listLayout.refreshItemsList({ retainItemsState: true });
        assert.deepEqual(dialog.selected(), [4, 5, 6]);
      });

      test('the first row of Zotero\'s own is, and Enter cites it', async () => {
        const dialog = fakeDialog({ version });
        dialog.matches[OTHER] = { open: [item(1)], found: [item(2)] };
        hook(dialog, { [SENTENCE]: hits(4, 5) });
        await dialog.type(SENTENCE);
        await dialog.type(OTHER);
        assert.deepEqual(marks(dialog), ['1 current', '1 selected', '1 selected-first', '1 selected-last']);
        await dialog.press('Enter');
        assert.deepEqual(dialog.added, [{ ids: [1], typed: OTHER }]);
      });
    });
  }

  test('a failure to clear it is reported, and the results stay', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    const { getElementById } = dialog.win.document;
    dialog.win.document.getElementById = (id: string) => {
      if (id === `list-${GROUP_KEY}-items`) throw new Error('no section');
      return getElementById(id);
    };
    answer.resolve(hits(4, 5));
    await drain();
    assert.deepEqual(dialog.ours(), [4, 5]);
    assert.deepEqual(calls.errors, ['no section']);
    assert.equal(dialog.list.line, null);
    await dialog.listLayout.refreshItemsList(); // and Zotero's own does not fail
    assert.deepEqual(calls.errors, ['no section', 'no section']);
  });
});

describe('the focus when our resize ends', () => {
  const ELSEWHERE = { id: 'a locator field' };

  /** Our search is running and every resize so far has ended. */
  async function searching(options: Options = {}) {
    const dialog = fakeDialog(options);
    const answer = deferred<RelatedHit[]>();
    const hooked = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    await dialog.resized();
    dialog.ends.length = 0;
    return {
      dialog,
      ...hooked,
      focus: (element: any) => { dialog.win.document.activeElement = element; },
      focused: () => dialog.win.document.activeElement,
      arrive: async (found = hits(1)) => {
        answer.resolve(found);
        await drain();
      },
    };
  }

  for (const version of [8, 9, 11] as const) {
    test(`Zotero ${version}: the caret stays in the middle of the sentence`, async () => {
      const { dialog, focused, arrive } = await searching({ version });
      dialog.field.setSelectionRange(5, 9);
      await arrive();
      await dialog.resized();
      assert.equal(dialog.win.height, 90);
      assert.equal(focused(), dialog.field);
      assert.deepEqual(dialog.field.caret, [5, 9]);
      // A focus event makes Zotero search again
      assert.deepEqual(dialog.ends, version === 8 ? [] : ['dialog-layout=list']);
    });

    test(`Zotero ${version}: the focus stays on another control`, async () => {
      const { dialog, focus, focused, arrive } = await searching({ version });
      focus(ELSEWHERE);
      await arrive();
      await dialog.resized();
      assert.equal(dialog.win.height, 90);
      assert.equal(focused(), ELSEWHERE);
      assert.deepEqual(dialog.ends, version === 8 ? [] : ['dialog-layout=list']);
    });
  }

  test('of two resizes of ours in a row, neither takes the focus', async () => {
    const { dialog, focus, focused, arrive } = await searching({ version: 9 });
    const ends: Array<() => void> = dialog.heldAnimations = [];
    await arrive([]);
    await until(() => ends.length === 1);
    focus(ELSEWHERE);
    ends[0]();
    // With our line in the list, ours stands in for the resize after Zotero's redraw
    await dialog.listLayout.refreshItemsList();
    await until(() => ends.length === 2);
    ends[1]();
    assert.equal(focused(), ELSEWHERE);
  });

  test('with none of ours running, a resize of Zotero\'s ends as it always does', async () => {
    const { dialog, focus } = await searching({ version: 9 });
    focus(ELSEWHERE);
    await dialog.listLayout.resizeWindow();
    await dialog.resized();
    assert.deepEqual(dialog.ends, ['focus', 'dialog-layout=list']);
  });

  test('what counts is the focus as the resize ends, not as it starts', async () => {
    const { dialog, focus, focused, arrive } = await searching();
    dialog.heldAnimations = [];
    await arrive();
    await until(() => dialog.heldAnimations!.length === 1);
    focus(ELSEWHERE);
    dialog.heldAnimations[0]();
    assert.equal(focused(), ELSEWHERE);
  });

  for (const version of [9, 11] as const) {
    for (const nothing of ['the body', 'null']) {
      test(`Zotero ${version}: with the focus on ${nothing}, the field gets it`, async () => {
        const { dialog, focus, focused, arrive } = await searching({ version });
        focus(nothing === 'null' ? null : dialog.win.document.body);
        await arrive();
        await dialog.resized();
        assert.equal(focused(), dialog.field);
        assert.deepEqual(dialog.field.caret, [SENTENCE.length, SENTENCE.length]);
      });
    }

    for (const first of ['ours', 'Zotero\'s']) {
      test(`Zotero ${version}: of two resizes at once, ${first} first, only Zotero's takes the focus`, async () => {
        const { dialog, focus, focused, arrive } = await searching({ version });
        const { listLayout } = dialog;
        const { resizeWindow } = listLayout;
        // Both measure, and wait to start, at the same time
        listLayout.resizeWindow = function () {
          delete (listLayout as any).resizeWindow;
          if (first !== 'ours') void resizeWindow.call(listLayout);
          const ours = resizeWindow.call(this);
          if (first === 'ours') void resizeWindow.call(listLayout);
          return ours;
        };
        const ends: Array<() => void> = dialog.heldAnimations = [];
        await arrive();
        await until(() => ends.length === 2);
        const after = ends.map((end) => {
          focus(ELSEWHERE);
          end();
          return focused();
        });
        assert.deepEqual(after, first === 'ours' ? [ELSEWHERE, dialog.field] : [dialog.field, ELSEWHERE]);
      });
    }
  }

  test('Zotero can move the focus to the field at any moment of our resize', async () => {
    const { dialog, focus, focused, arrive } = await searching();
    const refocused = () => {
      focus(ELSEWHERE);
      const input = dialog.bubbleInput.refocusInput();
      return input === dialog.field && focused() === dialog.field;
    };
    dialog.heldAnimations = [];
    await arrive();
    assert.ok(refocused(), 'before it starts');
    await until(() => dialog.heldAnimations!.length === 1);
    assert.ok(refocused(), 'while it runs');
    dialog.heldAnimations[0]();
    assert.ok(refocused(), 'after it');
  });

  test('a resize of ours that fails changes nothing for the next of Zotero\'s', async () => {
    const { dialog, calls, focus, focused, arrive } = await searching();
    dialog.resizeError = new Error('no search row');
    focus(ELSEWHERE);
    await arrive();
    await dialog.resized();
    await drain();
    assert.deepEqual(calls.errors, ['no search row']);
    assert.equal(focused(), ELSEWHERE);
    assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);

    dialog.resizeError = null;
    await dialog.listLayout.resizeWindow();
    assert.equal(focused(), dialog.field);
    assert.deepEqual(dialog.ends, ['focus', 'dialog-layout=list']);
  });

  test('an end of our resize that throws leaves the field\'s own method in place', async () => {
    const { dialog, arrive } = await searching();
    const ends: Array<() => void> = dialog.heldAnimations = [];
    await arrive();
    await until(() => ends.length === 1);
    dialog.win.document.documentElement.setAttribute = () => { throw new Error('zotero'); };
    assert.throws(ends[0], /zotero/);
    assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);
  });

  test('a resize of ours that never ends holds back none of Zotero\'s', async () => {
    const { dialog, unhook, focus, focused, arrive } = await searching();
    const ends: Array<() => void> = dialog.heldAnimations = [];
    await arrive();
    await until(() => ends.length === 1);
    dialog.Helpers.smoothResizingPromise = Promise.resolve();
    void dialog.listLayout.resizeWindow();
    await until(() => ends.length === 2);
    focus(ELSEWHERE);
    ends[1]();
    assert.equal(focused(), dialog.field);

    unhook();
    assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);
    assert.deepEqual(Object.getOwnPropertyNames(dialog.Helpers), ['smoothResizingPromise']);
  });

  test('letting go moves no focus, whether our resize is to come, runs, or is over', async () => {
    const moments: Record<string, (dialog: Dialog) => Promise<void>> = {
      'to come': async () => {},
      'runs': (dialog) => until(() => dialog.heldAnimations!.length === 1),
      'over': async (dialog) => {
        await until(() => dialog.heldAnimations!.length === 1);
        dialog.heldAnimations!.shift()!();
      },
    };
    for (const [name, moment] of Object.entries(moments)) {
      const { dialog, unhook, focus, focused, arrive } = await searching();
      dialog.heldAnimations = [];
      await arrive();
      await moment(dialog);
      focus(ELSEWHERE);
      unhook();
      const ends = dialog.heldAnimations;
      dialog.heldAnimations = null;
      for (const end of ends) end();
      await dialog.resized();
      assert.equal(dialog.ours(), null, name);
      assert.equal(focused(), ELSEWHERE, name);
      assert.ok(!dialog.ends.includes('focus'), name);
    }
  });
});

// At the same time, because what they mostly do is wait
describe('how the window moves', { concurrency: true }, () => {
  // What the fake's list needs with nothing in it, with our line, and with 8 papers
  const [NOTHING, LINE, EIGHT] = [50, 75, 370];
  const EIGHT_HITS = hits(1, 2, 3, 4, 5, 6, 7, 8);
  const ZOTEROS = 'smith 2020';

  for (const version of [8, 9, 11] as const) {
    /** A dialog with five matches of Zotero's in it, 250 high, and answers that come when the test says. */
    async function opened(overrides: Partial<HookDeps> = {}) {
      const dialog = fakeDialog({ version });
      dialog.matches[ZOTEROS] = { found: [11, 12, 13, 14, 15].map(item) };
      const answers = new Map([SENTENCE, OTHER].map((text) => [text, deferred<RelatedHit[] | null>()]));
      const promised = Object.fromEntries([...answers].map(([text, { promise }]) => [text, promise]));
      const hooked = hook(dialog, promised, overrides);
      await dialog.type(ZOTEROS);
      await dialog.resized();
      assert.deepEqual(dialog.heights.splice(0), [250]);
      return {
        dialog,
        ...hooked,
        async type(text: string) {
          await dialog.type(text);
          await dialog.resized();
        },
        async answer(text: string, answer: RelatedHit[] | null) {
          answers.get(text)!.resolve(answer);
          await drain();
          await dialog.resized();
        },
        /** The heights the window has had since the last time this was asked. */
        moves: () => dialog.heights.splice(0),
      };
    }

    describe(`Zotero ${version}`, () => {
      const outcomes: Array<[string, RelatedHit[] | null, number]> = [
        ['8 results', EIGHT_HITS, EIGHT],
        ['nothing close', [], LINE],
        ['nothing searched', null, NOTHING],
      ];
      for (const [name, found, height] of outcomes) {
        test(`over a list of Zotero's, then ${name}: once, when that is drawn`, async () => {
          const { type, answer, moves } = await opened();
          await type(SENTENCE);
          assert.deepEqual(moves(), []);
          await answer(SENTENCE, found);
          assert.deepEqual(moves(), [height]);
        });

        test(`with no room for the line, then ${name}: for the line, and for that`, async () => {
          const { dialog, type, answer, moves } = await opened();
          dialog.win.height = NOTHING;
          await type(SENTENCE);
          assert.deepEqual(moves(), [LINE]);
          await answer(SENTENCE, found);
          assert.deepEqual(moves(), height === LINE ? [] : [height]);
        });
      }

      test('an answer that is there at once: straight to its height', async () => {
        const { dialog, moves } = await opened({ find: async () => EIGHT_HITS });
        await dialog.type(SENTENCE);
        await dialog.resized();
        assert.deepEqual(moves(), [EIGHT]);
      });

      test('from results to nothing close, and from that to results', async () => {
        const { type, answer, moves } = await opened();
        await type(SENTENCE);
        await answer(SENTENCE, EIGHT_HITS);
        assert.deepEqual(moves(), [EIGHT]);

        await type(OTHER);
        assert.deepEqual(moves(), []);
        await answer(OTHER, []);
        assert.deepEqual(moves(), [LINE]);

        await type(SENTENCE);
        assert.deepEqual(moves(), [EIGHT]);
      });

      test('the outcome is slow to be drawn: not before it is', async () => {
        const { dialog, answer, moves } = await opened();
        await dialog.type(SENTENCE);
        const slow = deferred();
        dialog.hold(slow.promise);
        await answer(SENTENCE, EIGHT_HITS);
        assert.deepEqual(moves(), []);
        slow.resolve();
        await drain();
        await dialog.resized();
        assert.deepEqual(moves(), [EIGHT]);
      });

      test('the same text searched again while we search, and once the results are there', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        await dialog.refocus();
        await dialog.resized();
        assert.deepEqual(moves(), []);
        await answer(SENTENCE, EIGHT_HITS);
        assert.deepEqual(moves(), [EIGHT]);
        await dialog.refocus();
        await dialog.resized();
        assert.deepEqual(moves(), []);
      });

      const neither: Record<string, Partial<HookDeps>> = {
        'nothing indexed': { hasPassages: async () => false },
        'nothing indexed, known late': { hasPassages: () => new Promise((r) => setTimeout(() => r(false), 60)) },
        'no answer in time': { timeoutMs: 60 },
        'not known in time whether anything is indexed': { hasPassages: () => new Promise(() => {}), timeoutMs: 60 },
        'an error': { find: async () => { throw new Error('model'); } },
        'an error in the check': { hasPassages: async () => { throw new Error('database'); } },
      };
      for (const [name, overrides] of Object.entries(neither)) {
        test(`${name}: once, to where Zotero has it`, async () => {
          const { dialog, moves } = await opened(overrides);
          await dialog.type(SENTENCE);
          await until(() => dialog.heights.length > 0);
          await dialog.resized();
          assert.equal(dialog.list.line, null);
          assert.deepEqual(moves(), [NOTHING]);
        });
      }

      test('a redraw of ours that fails: to what is left in the list', async () => {
        for (const [room, before] of [[250, []], [NOTHING, [LINE]]] as const) {
          const { dialog, type, answer, moves } = await opened();
          dialog.win.height = room;
          await type(SENTENCE);
          assert.deepEqual(moves(), before);
          dialog.redrawError = new Error('no header');
          await answer(SENTENCE, EIGHT_HITS);
          assert.deepEqual(moves(), [NOTHING]);
        }
      });

      for (const waits of [true, false]) {
        const when = waits ? 'while we search' : 'before Zotero has searched';
        test(`typing on ${when}, to another statement: once, for that one`, async () => {
          const { dialog, type, answer, moves } = await opened();
          if (waits) await type(SENTENCE);
          else void dialog.listLayout.search(SENTENCE);
          await type(OTHER);
          await answer(SENTENCE, EIGHT_HITS);
          assert.deepEqual(moves(), []);
          await answer(OTHER, hits(1));
          assert.deepEqual(moves(), [90]);
        });

        test(`typing on ${when}, to what is no statement, or to a match: once, by Zotero`, async () => {
          for (const [text, height] of [['hi', NOTHING], ['doe 1999', 90]] as const) {
            const { dialog, type, answer, moves } = await opened();
            dialog.matches['doe 1999'] = { found: [item(20)] };
            if (waits) await type(SENTENCE);
            else void dialog.listLayout.search(SENTENCE);
            await type(text);
            assert.deepEqual(moves(), [height], text);
            await answer(SENTENCE, EIGHT_HITS);
            assert.deepEqual(moves(), [], text);
          }
        });
      }

      test('a search of Zotero\'s that fails: to what is left in the list', async () => {
        const steps: Record<string, (d: Awaited<ReturnType<typeof opened>>) => Promise<void>> = {
          'while we search': (d) => d.type(SENTENCE),
          'over our results': async (d) => {
            await d.type(SENTENCE);
            await d.answer(SENTENCE, EIGHT_HITS);
          },
          'over our line': async (d) => {
            await d.type(SENTENCE);
            await d.answer(SENTENCE, []);
          },
        };
        for (const [name, step] of Object.entries(steps)) {
          const opening = await opened();
          const { dialog, moves } = opening;
          await step(opening);
          moves();
          dialog.SearchHandler.refreshLibraryItems = async () => { throw new Error('zotero'); };
          await assert.rejects(dialog.listLayout.search(OTHER), /zotero/);
          await dialog.resized();
          assert.deepEqual(moves(), [NOTHING], name);
        }
      });

      // One of Zotero's that starts over our results, and ends at each moment of the next search
      for (const ends of ['before the list is emptied', 'after it', 'after the failure']) {
        test(`a search of Zotero's that fails, with an older redraw that ends ${ends}: to what is left`, async () => {
          const { dialog, type, answer, moves } = await opened();
          const { listLayout, SearchHandler } = dialog;
          await type(SENTENCE);
          await answer(SENTENCE, EIGHT_HITS);
          moves();
          const [slow, open, library] = [deferred(), deferred(), deferred()];
          dialog.hold(slow.promise);
          const older = listLayout.refreshItemsList();
          const { refreshSelectedAndOpenItems } = SearchHandler;
          SearchHandler.refreshSelectedAndOpenItems = async function () {
            await open.promise;
            await refreshSelectedAndOpenItems.call(this);
          };
          SearchHandler.refreshLibraryItems = () => library.promise;
          const failed = assert.rejects(listLayout.search(OTHER, { skipDebounce: true }), /zotero/);
          const steps = [
            async () => { open.resolve(); await drain(); },
            async () => { library.reject(new Error('zotero')); await failed; await drain(); },
          ];
          const order = ['before the list is emptied', 'after it', 'after the failure'].indexOf(ends);
          steps.splice(order, 0, async () => { slow.resolve(); await older; await drain(); });
          for (const step of steps) await step();
          await dialog.resized();
          assert.equal(dialog.ours(), null);
          assert.equal(moves().at(-1), NOTHING);
        });
      }

      test('a line that goes with a redraw of Zotero\'s that fails: back to where Zotero has it', async () => {
        const { dialog, type, moves } = await opened();
        dialog.win.height = NOTHING;
        await type(SENTENCE);
        assert.deepEqual(moves(), [LINE]);
        dialog.win.DIALOG_STATE.type = 'annotations';
        dialog.redrawError = new Error('no header');
        await assert.rejects(dialog.listLayout.refreshItemsList(), /no header/);
        await drain();
        await dialog.resized();
        assert.equal(dialog.list.line, null);
        assert.deepEqual(moves(), [NOTHING]);
      });

      const early: Array<[string, (d: Dialog, answer: (text: string, found: null) => Promise<void>) => Promise<void>]> = [
        ['no outcome', (_dialog, answer) => answer(SENTENCE, null)],
        ['a text that is no statement', (dialog) => dialog.listLayout.search('hi', { skipDebounce: true })],
        ['a citation type we do not search for', async (dialog) => {
          dialog.win.DIALOG_STATE.type = 'annotations';
          await dialog.listLayout.refreshItemsList();
        }],
      ];
      for (const [name, happens] of early) {
        test(`${name}, before the resize for the line has started: back to where Zotero has it`, async () => {
          const { dialog, answer, moves } = await opened();
          dialog.win.height = NOTHING;
          dialog.startsAfter = 60; // later than one of ours that follows
          await dialog.type(SENTENCE);
          await new Promise((r) => setTimeout(r, 30));
          assert.deepEqual(moves(), []);
          await happens(dialog, answer);
          await drain();
          await dialog.resized();
          assert.equal(dialog.list.line, null);
          assert.equal(dialog.win.height, NOTHING);
        });
      }

      test('our results go while Zotero draws them: to what is left in the list', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        await answer(SENTENCE, EIGHT_HITS);
        moves();
        const slow = deferred();
        dialog.hold(slow.promise);
        const zoteros = dialog.listLayout.refreshItemsList();
        dialog.win.DIALOG_STATE.type = 'annotations';
        slow.resolve();
        await zoteros;
        await drain();
        await dialog.resized();
        assert.equal(dialog.ours(), null);
        assert.equal(moves().at(-1), NOTHING);
      });

      test('a redraw of Zotero\'s from under our line, after one for a match: to what is in the list', async () => {
        const { dialog, type, moves } = await opened();
        dialog.matches['doe 1999'] = { found: [1, 2].map(item) };
        await type(SENTENCE);
        const slow = deferred();
        dialog.hold(slow.promise);
        const older = dialog.listLayout.refreshItemsList();
        await type('doe 1999');
        assert.deepEqual(moves(), [130]);
        slow.resolve();
        await older;
        await drain();
        await dialog.resized();
        assert.deepEqual(dialog.nodes(), []); // as Zotero alone leaves it
        assert.deepEqual(moves(), [NOTHING]);
      });

      test('a search of Zotero\'s that fails with nothing of ours about: not at all', async () => {
        const { dialog, moves } = await opened();
        dialog.SearchHandler.refreshLibraryItems = async () => { throw new Error('zotero'); };
        await assert.rejects(dialog.listLayout.search(SENTENCE), /zotero/);
        await dialog.resized();
        assert.deepEqual(moves(), []);
      });

      test('Library mode while we search: the answer moves nothing, and List mode has it', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        await dialog.mode('library');
        await dialog.resized();
        await answer(SENTENCE, EIGHT_HITS);
        assert.deepEqual(moves(), [LIBRARY_HEIGHT]);
        await dialog.mode('list');
        await dialog.resized();
        // From Zotero 9 on the mode is first shown without its results
        assert.deepEqual(moves(), version === 8 ? [EIGHT] : [LINE, EIGHT]);
      });

      test('back in List mode before the answer: once, when it comes', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        await dialog.mode('library');
        await dialog.mode('list');
        await dialog.resized();
        assert.deepEqual(moves(), version === 8 ? [LIBRARY_HEIGHT] : [LIBRARY_HEIGHT, LINE]);
        await answer(SENTENCE, EIGHT_HITS);
        assert.deepEqual(moves(), [EIGHT]);
      });

      for (const [name, answered] of [['while we search', false], ['over our results', true]] as const) {
        test(`letting go ${name}: to what Zotero has in the list, and no focus moves`, async () => {
          const { dialog, type, answer, unhook, moves } = await opened();
          await type(SENTENCE);
          if (answered) await answer(SENTENCE, EIGHT_HITS);
          moves();
          const elsewhere = dialog.win.document.activeElement = { id: 'a locator field' };
          dialog.ends.length = 0;
          unhook();
          await dialog.resized();
          assert.deepEqual(moves(), [NOTHING]);
          assert.equal(dialog.win.document.activeElement, elsewhere);
          assert.ok(!dialog.ends.includes('focus'));
          assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);
          assert.ok(!Object.getOwnPropertyNames(dialog.Helpers).includes('smoothResize'));
        });
      }

      test('letting go when the last redraw fails: to what is left in the list', async () => {
        const { dialog, type, answer, unhook, moves } = await opened();
        await type(SENTENCE);
        await answer(SENTENCE, EIGHT_HITS);
        moves();
        dialog.redrawError = new Error('no header');
        unhook();
        dialog.list.sections = []; // the caller takes the section out itself
        await drain();
        await dialog.resized();
        assert.deepEqual(moves(), [NOTHING]);
      });

      test('letting go before Zotero has searched: Zotero\'s height for the text', async () => {
        const { dialog, unhook, moves } = await opened();
        const pause = deferred();
        dialog.typingPause = pause.promise;
        const typing = dialog.type(SENTENCE);
        await drain();
        unhook();
        await dialog.resized();
        pause.resolve();
        await typing;
        await dialog.resized();
        assert.deepEqual(moves(), [NOTHING]);
      });

      test('letting go as Zotero draws what it found, with its resize held', async () => {
        const { dialog, unhook, moves } = await opened();
        const slow = deferred();
        dialog.hold(null, slow.promise);
        const typing = dialog.type(SENTENCE);
        await until(() => dialog.redraws.length === 4);
        unhook();
        slow.resolve();
        await typing;
        await dialog.resized();
        assert.deepEqual(moves(), [NOTHING]);
      });

      test('a search of Zotero\'s soon after letting go: to what it finds', async () => {
        const wrong: string[] = [];
        await Promise.all([0, 4, 8, 12, 16, 20, 24, 28].map(async (ms) => {
          const { dialog, type, answer, unhook, moves } = await opened();
          dialog.matches['doe 1999'] = { found: [1, 2, 3, 4, 5, 6, 7, 8].map(item) };
          await type(SENTENCE);
          await answer(SENTENCE, EIGHT_HITS);
          moves();
          unhook();
          await new Promise((r) => setTimeout(r, ms));
          await type('doe 1999');
          if (dialog.win.height !== EIGHT) wrong.push(`${ms} ms after: ${moves()}`);
        }));
        assert.deepEqual(wrong, []);
      });

      test('letting go before a search of Zotero\'s fails: to what is left in the list', async () => {
        const { dialog, type, answer, unhook, moves } = await opened();
        await type(SENTENCE);
        await answer(SENTENCE, EIGHT_HITS);
        moves();
        const library = deferred();
        dialog.SearchHandler.refreshLibraryItems = () => library.promise;
        const failed = assert.rejects(dialog.listLayout.search(OTHER, { skipDebounce: true }), /zotero/);
        await drain();
        unhook();
        await dialog.resized();
        library.reject(new Error('zotero'));
        await failed;
        await drain();
        await dialog.resized();
        assert.deepEqual(moves(), [NOTHING]);
      });

      test('typing on as the outcome is drawn: nothing until Zotero has searched', async () => {
        for (const [matches, height] of [[{}, NOTHING], [{ open: [1, 2, 3, 4, 5, 6, 7, 8].map(item) }, EIGHT]] as const) {
          const { dialog, type, moves } = await opened({ find: async () => [] });
          dialog.matches['doe 1999'] = matches as Matches;
          await dialog.type(SENTENCE);
          const pause = deferred();
          dialog.typingPause = pause.promise;
          const typing = type('doe 1999');
          moves(); // on a busy machine the outcome can have had its resize
          await new Promise((r) => setTimeout(r, 40));
          assert.deepEqual(moves(), []);
          pause.resolve();
          await typing;
          assert.deepEqual(moves(), [height]);
        }
      });

      test('a redraw that fails after a newer one: the height is that of the newer', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        const slow = deferred();
        dialog.hold(slow.promise);
        const older = assert.rejects(dialog.listLayout.refreshItemsList(), /no header/);
        const drawn = answer(SENTENCE, EIGHT_HITS);
        await drain();
        dialog.redrawError = new Error('no header');
        slow.resolve();
        await older;
        await drawn;
        assert.deepEqual(moves(), [EIGHT]);
      });

      test('a paper that can no longer be drawn makes room for the next: the height is that of 8', async () => {
        const { dialog, type, answer, moves } = await opened();
        await type(SENTENCE);
        await answer(SENTENCE, [...EIGHT_HITS, ...hits(9)]);
        dialog.undrawable.add(2);
        await dialog.listLayout.refreshItemsList();
        await drain();
        await dialog.resized();
        assert.equal(dialog.ours()?.length, 8);
        assert.equal(moves().at(-1), EIGHT);
      });

      test('a text we do not search for: Zotero\'s own resize, in the middle of its search', async () => {
        const { dialog, type } = await opened();
        await type(SENTENCE);
        dialog.matches[OTHER] = { found: [item(20)] };
        const own: Array<[string, boolean]> = [];
        const { resizeWindow } = Object.getPrototypeOf(dialog.listLayout);
        Object.getPrototypeOf(dialog.listLayout).resizeWindow = function () {
          own.push([dialog.SearchHandler.searchValue, this === dialog.listLayout && dialog.SearchHandler.searching]);
          return resizeWindow.call(this);
        };
        await type('hi');
        await type(OTHER);
        dialog.win.DIALOG_STATE.type = 'add-note';
        await type(SENTENCE);
        assert.deepEqual(own, [['hi', true], [OTHER, true], [SENTENCE, true]]);
      });

      test('redraws of Zotero\'s that overlap with nothing of ours about: nothing from us', async () => {
        const { dialog, moves } = await opened();
        const { listLayout } = dialog;
        const resizes: boolean[] = [];
        const { resizeWindow } = Object.getPrototypeOf(listLayout);
        Object.getPrototypeOf(listLayout).resizeWindow = function () {
          resizes.push(this === listLayout);
          return resizeWindow.call(this);
        };
        const redraws = dialog.redraws.length;
        const slow = deferred();
        dialog.hold(slow.promise);
        const older = listLayout.refreshItemsList();
        await listLayout.refreshItemsList();
        slow.resolve();
        await older;
        await drain();
        await dialog.resized();
        assert.equal(dialog.redraws.length, redraws + 2);
        assert.deepEqual(resizes, [true, true]);
        assert.deepEqual(moves(), []);
      });
    });
  }

  for (const version of [9, 11] as const) {
    /** Our resize for the line runs, and the one for the answer waits for its end. */
    async function waiting(answer: RelatedHit[]) {
      const dialog = fakeDialog({ version });
      const found = deferred<RelatedHit[]>();
      hook(dialog, { [SENTENCE]: found.promise });
      const ends: Array<() => void> = dialog.heldAnimations = [];
      await dialog.type(SENTENCE);
      await until(() => ends.length === 1);
      found.resolve(answer);
      await drain();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(ends.length, 1);
      return { dialog, ends };
    }

    test(`Zotero ${version}: of two of ours that wait for the same animation, one is enough`, async () => {
      const { dialog, ends } = await waiting([]);
      await dialog.listLayout.refreshItemsList();
      await new Promise((r) => setTimeout(r, 30));
      ends[0]();
      dialog.win.height = 300;
      await until(() => ends.length > 1);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(ends.length, 2);
    });

    test(`Zotero ${version}: ours does not follow the one that opens Library mode`, async () => {
      const { dialog, ends } = await waiting(hits(1));
      const opening = dialog.mode('library');
      ends[0]();
      await until(() => ends.length === 2);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(ends.length, 2);
      ends[1]();
      await opening;
      assert.equal(dialog.win.height, LIBRARY_HEIGHT);
    });
  }
});

// Not with the ones above, whose clocks this many dialogs would hold up
for (const version of [8, 9, 11] as const) {
  test(`Zotero ${version}: no outcome, at any moment of the resize for the line: back to an empty list`, async () => {
    const outcomes = {
      'nothing searched': async () => null,
      'an error': async () => { throw new Error('model'); },
    };
    const wrong: string[] = [];
    await Promise.all(Object.entries(outcomes).flatMap(([name, outcome]) =>
      Array.from({ length: 45 }, async (_, ms) => {
        const dialog = fakeDialog({ version });
        let answered = false;
        hook(dialog, {}, {
          hasPassages: () => new Promise((r) => setTimeout(() => r(true), 8)),
          find: async () => {
            await new Promise((r) => setTimeout(r, ms));
            answered = true;
            return outcome();
          },
        });
        dialog.win.height = 50;
        await dialog.type(SENTENCE);
        await until(() => answered);
        await drain();
        await dialog.resized();
        if (dialog.win.height !== 50) wrong.push(`${name} after ${ms} ms: ${dialog.heights}`);
      })));
    assert.deepEqual(wrong, []);
  });
}

describe('the dialog moves on during our search', () => {
  const moves: Record<string, (dialog: Dialog) => void> = {
    'Library mode is chosen': (d) => { d.win.currentLayout = d.libraryLayout; },
    'the citation is accepted': (d) => { d.win.accepted = true; },
    'the window is closed': (d) => { d.win.closed = true; },
  };
  for (const [name, move] of Object.entries(moves)) {
    test(`${name}: nothing is drawn`, async () => {
      const dialog = fakeDialog();
      const answer = deferred<RelatedHit[]>();
      const { calls } = hook(dialog, { [SENTENCE]: answer.promise });
      await dialog.type(SENTENCE);
      const before = dialog.redraws.length;
      move(dialog);
      answer.resolve(hits(1));
      await drain();
      assert.equal(dialog.redraws.length, before);
      assert.equal(dialog.ours(), null);
      assert.deepEqual(calls.errors, []);
    });
  }

  test('back in List mode the answer is there, without another search', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    dialog.win.currentLayout = dialog.libraryLayout;
    await dialog.libraryLayout.search(SENTENCE, { skipDebounce: true });
    answer.resolve(hits(1));
    await drain();
    dialog.win.currentLayout = dialog.listLayout;
    await dialog.refocus();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(calls.find.length, 1);
  });

  test('our section is not carried over to Library mode or to the note dialog', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    dialog.win.currentLayout = dialog.libraryLayout;
    await dialog.libraryLayout.search(SENTENCE, { skipDebounce: true });
    assert.deepEqual(dialog.library.sections, []);

    dialog.win.currentLayout = dialog.listLayout;
    dialog.win.DIALOG_STATE.type = 'add-note';
    await dialog.refocus();
    assert.equal(dialog.ours(), null);
  });

  test('a redraw of ours that ends in Library mode does not resize the window', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    await dialog.resized(); // the one for the searching line
    const slow = deferred();
    dialog.hold(slow.promise);
    answer.resolve(hits(1));
    await drain();
    dialog.win.currentLayout = dialog.libraryLayout;
    dialog.win.height = 600;
    slow.resolve();
    await dialog.resized();
    assert.equal(dialog.win.height, 600);
    assert.equal(dialog.ours(), null);
  });

  test('a text typed in Library mode does not bring back the passages of the one before', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    dialog.win.currentLayout = dialog.libraryLayout;
    await dialog.libraryLayout.search(OTHER, { skipDebounce: true });
    dialog.win.currentLayout = dialog.listLayout;
    // Cited items finishing to load redraw the list before the mode switch searches
    await dialog.listLayout.refreshItemsList({ retainItemsState: true });
    assert.equal(dialog.ours(), null);
  });
});

describe('overlapping redraws', () => {
  test('one of Zotero\'s, started before our results and finished after them, does not lose them', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);

    const slow = deferred();
    dialog.hold(slow.promise);
    const zoteros = dialog.listLayout.refreshItemsList({ retainItemsState: true });
    answer.resolve(hits(1));
    await drain();
    assert.deepEqual(dialog.ours(), [1]);
    slow.resolve();
    await zoteros;
    await drain();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(dialog.list.line, null);
  });

  test('one of ours, finished after one of Zotero\'s for a new text, does not lose its matches', async () => {
    const dialog = fakeDialog();
    dialog.matches['doe 1999'] = { found: [1, 2].map(item) };
    const answer = deferred<RelatedHit[] | null>();
    const slow = deferred();
    hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    dialog.hold(slow.promise);
    answer.resolve(null);
    await drain();
    await dialog.type('doe 1999');
    slow.resolve();
    await drain();
    assert.deepEqual(dialog.nodes().map((n: any) => n.id), [1, 2]);
  });

  test('one of Zotero\'s with our results, finished after one for a new text, does not lose its matches', async () => {
    const dialog = fakeDialog();
    dialog.matches['doe 1999'] = { found: [1, 2].map(item) };
    const slow = deferred();
    hook(dialog, { [SENTENCE]: hits(3) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [3]);
    dialog.hold(slow.promise);
    const older = dialog.listLayout.refreshItemsList();
    await dialog.type('doe 1999');
    slow.resolve();
    await older;
    await drain();
    assert.deepEqual(dialog.nodes().map((n: any) => n.id), [1, 2]);
  });

  test('the line\'s redraw, finished after the one of the results, does not lose them', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const slow = deferred();
    hook(dialog, { [SENTENCE]: answer.promise });
    dialog.hold(null, null, slow.promise);
    await dialog.type(SENTENCE);
    answer.resolve(hits(1));
    await drain();
    slow.resolve();
    await drain();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(dialog.list.line, null);
  });

  test('ours, finished after the redraw for the next text, is taken out at once and made good', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: answer.promise });
    dialog.matches[OTHER] = { open: [item(9)] };
    await dialog.type(SENTENCE);

    const ours = deferred();
    const repair = deferred();
    const pause = deferred();
    dialog.hold(ours.promise, null, repair.promise);
    dialog.typingPause = pause.promise;
    answer.resolve(hits(1));
    await drain();
    const typing = dialog.listLayout.search(OTHER);
    await drain();
    assert.deepEqual(dialog.sections(), ['open']);

    ours.resolve();
    await drain();
    assert.equal(dialog.ours(), null, 'passages of the text before');
    repair.resolve();
    await drain();
    assert.deepEqual(dialog.sections(), ['open']);
    pause.resolve();
    await typing;
  });

  test('ours, finished between the next text and its first redraw, does not show', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);

    const ours = deferred();
    dialog.hold(ours.promise);
    answer.resolve(hits(1));
    await drain();
    const openTabs = deferred();
    dialog.SearchHandler.refreshSelectedAndOpenItems = () => openTabs.promise;
    const typing = dialog.listLayout.search(OTHER);
    ours.resolve();
    await drain();
    assert.equal(dialog.ours(), null);
    openTabs.resolve();
    await typing;
  });

  test('a match Zotero finds the second time ends ours for good', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    dialog.matches[SENTENCE] = { found: [item(9)] };
    await dialog.refocus();
    assert.deepEqual(dialog.sections(), [1]);

    // The first redraw of the next search comes before anything is found
    const secondRedraw = deferred();
    dialog.hold(null, secondRedraw.promise);
    const before = dialog.redraws.length;
    const refocus = dialog.refocus();
    await until(() => dialog.redraws.length === before + 2);
    assert.equal(dialog.ours(), null);
    secondRedraw.resolve();
    await refocus;
  });
});

describe('adding one of our papers', () => {
  const TYPED = `${SENTENCE} chapter 5`;

  async function withResults(options: Options = {}) {
    const dialog = fakeDialog(options);
    const hooked = hook(dialog, { [SENTENCE]: hits(1, 2) });
    await dialog.type(SENTENCE);
    dialog.field.value = TYPED;
    return { dialog, ...hooked };
  }

  test('takes no locator from the sentence, whether it comes alone or in a list', async () => {
    for (const picked of [item(1), [item(1), item(2)]]) {
      const { dialog } = await withResults();
      await dialog.IOManager.addItemsToCitation(picked);
      assert.equal(dialog.added.length, 1);
      assert.equal(dialog.added[0].typed, '');
      assert.equal(dialog.field.attached, false);
    }
  });

  test('takes the paper out of our section', async () => {
    const { dialog } = await withResults();
    await dialog.IOManager.addItemsToCitation(item(1));
    assert.deepEqual(dialog.ours(), [2]);
  });

  test('a declined retraction warning leaves the text, during the warning too', async () => {
    const { dialog } = await withResults();
    let during = '';
    dialog.retractionWarning = () => { during = dialog.field.value; return false; };
    await dialog.IOManager.addItemsToCitation([item(1)]);
    assert.deepEqual(dialog.added, []);
    assert.equal(during, TYPED);
    assert.equal(dialog.field.value, TYPED);
  });

  for (const version of [9, 11] as const) {
    for (const whose of ['ours', 'Zotero\'s']) {
      for (const goesOn of [false, true]) {
        test(`Zotero ${version}: ${whose} resize ends during the warning, which is ${goesOn ? 'accepted' : 'declined'}`, async () => {
          const { dialog } = await withResults({ version });
          const ends: Array<() => void> = dialog.heldAnimations = [];
          if (whose !== 'ours') {
            dialog.heldAnimations = null;
            await dialog.resized();
            dialog.heldAnimations = ends;
            dialog.win.height = 300;
            void dialog.listLayout.resizeWindow();
          }
          await until(() => ends.length === 1);
          dialog.win.document.activeElement = dialog.win.document.body;
          let during = '';
          dialog.retractionWarning = () => {
            ends[0]();
            runPromises();
            during = dialog.field.value;
            return goesOn;
          };
          await new Promise<void>((resolve) => setImmediate(() => {
            void dialog.IOManager.addItemsToCitation([item(1)]).then(resolve);
          }));
          assert.equal(during, TYPED);
          assert.deepEqual(dialog.added.map((a) => a.typed), goesOn ? [''] : []);
          assert.equal(dialog.field.value, TYPED);
          assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);
        });
      }
    }
  }

  test('the text is back when Zotero leaves the field there', async () => {
    const { dialog } = await withResults();
    dialog.keepsField = true;
    await dialog.IOManager.addItemsToCitation([item(1)]);
    assert.equal(dialog.added[0].typed, '');
    assert.equal(dialog.field.value, TYPED);
    assert.deepEqual(Object.getOwnPropertyNames(dialog.bubbleInput), []);
  });

  test('any other item keeps Zotero\'s behaviour', async () => {
    const { dialog } = await withResults();
    await dialog.IOManager.addItemsToCitation(item(50));
    assert.equal(dialog.added[0].typed, TYPED);
  });

  test('an item of ours that Zotero lists itself keeps Zotero\'s behaviour', async () => {
    const { dialog } = await withResults();
    dialog.SearchHandler.results.cited = [item(1)];
    await dialog.listLayout.refreshItemsList();
    await dialog.IOManager.addItemsToCitation(item(1));
    assert.equal(dialog.added[0].typed, TYPED);
  });

  // Zotero 8 looks a clicked row up in its own results only, and got null for ours
  test('a row of ours can be looked up by its id on Zotero 8', async () => {
    const { dialog, unhook } = await withResults({ version: 8 });
    assert.equal((dialog.SearchHandler.getItem('2') as any)?.id, 2);
    assert.equal(dialog.SearchHandler.getItem('50'), null);
    unhook();
    assert.equal(dialog.SearchHandler.getItem('2'), null);
  });
});

describe('a paper Zotero cannot draw', () => {
  const section = (dialog: Dialog) => dialog.list.sections.find((s) => s.key === GROUP_KEY);

  test('one of three: the other two show, and the dialog goes on working', async () => {
    const dialog = fakeDialog();
    dialog.undrawable.add(2);
    const { calls } = hook(dialog, { [SENTENCE]: hits(1, 2, 3) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1, 3]);
    assert.equal(section(dialog).count, 2);
    assert.equal(dialog.list.line, null);
    assert.deepEqual(calls.errors, ['item 2 not loaded']);

    await dialog.refocus();
    assert.deepEqual(dialog.ours(), [1, 3]);
    assert.equal(dialog.SearchHandler.searching, false);
    assert.deepEqual(dialog.spinner, ['show', 'hide', 'show', 'hide']);
    assert.deepEqual(calls.errors, ['item 2 not loaded']);
    assert.equal(calls.find.length, 1);
  });

  test('all of them: no section and no line', async () => {
    const dialog = fakeDialog();
    for (const id of [1, 2, 3]) dialog.undrawable.add(id);
    const { calls } = hook(dialog, { [SENTENCE]: hits(1, 2, 3) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.sections(), []);
    assert.equal(dialog.list.line, null);
    assert.equal(calls.errors.length, 3);

    await dialog.refocus();
    assert.deepEqual(dialog.sections(), []);
    assert.equal(dialog.SearchHandler.searching, false);
    assert.deepEqual(dialog.spinner, ['show', 'hide', 'show', 'hide']);
  });

  for (const [undrawable, meanwhile] of [[[1, 2], null], [[2], [1]]] as const) {
    test(`until the next redraw, with ${undrawable.length} of 2 failing, the list has ${meanwhile ?? 'no section'}`, async () => {
      const dialog = fakeDialog();
      const answer = deferred<RelatedHit[]>();
      hook(dialog, { [SENTENCE]: answer.promise });
      await dialog.type(SENTENCE);
      for (const id of undrawable) dialog.undrawable.add(id);
      const slow = deferred();
      dialog.hold(null, slow.promise);
      const before = dialog.redraws.length;
      answer.resolve(hits(1, 2));
      await drain();
      assert.equal(dialog.redraws.length, before + 2);
      assert.deepEqual(dialog.ours(), meanwhile);
      slow.resolve();
    });
  }

  test('one that was drawn before, when the same text is searched again', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1, 2, 3) });
    await dialog.type(SENTENCE);
    await dialog.resized();
    assert.deepEqual(dialog.ours(), [1, 2, 3]);

    dialog.undrawable.add(2);
    await dialog.refocus();
    await dialog.resized();
    assert.deepEqual(dialog.ours(), [1, 3]);
    assert.equal(section(dialog).count, 2);
    assert.equal(dialog.win.height, 130);
    assert.equal(dialog.SearchHandler.searching, false);
    assert.deepEqual(dialog.spinner, ['show', 'hide', 'show', 'hide']);
    assert.deepEqual(calls.errors, ['item 2 not loaded']);
  });

  test('the next result takes its place among the 8', async () => {
    const dialog = fakeDialog();
    dialog.undrawable.add(3);
    hook(dialog, { [SENTENCE]: hits(1, 2, 3, 4, 5, 6, 7, 8, 9, 10) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1, 2, 4, 5, 6, 7, 8, 9]);
  });

  test('in a redraw of Zotero\'s that is overtaken, or that we let go of', async () => {
    const moves: Record<string, (dialog: Dialog, unhook: () => void) => unknown> = {
      'overtaken': (dialog) => dialog.listLayout.search(OTHER),
      'let go': (_dialog, unhook) => unhook(),
    };
    for (const [name, move] of Object.entries(moves)) {
      const dialog = fakeDialog();
      const { unhook } = hook(dialog, { [SENTENCE]: hits(1, 2) });
      await dialog.type(SENTENCE);
      dialog.undrawable.add(2);
      const header = deferred();
      dialog.headerText = header.promise;
      const zoteros = dialog.listLayout.refreshItemsList();
      const moved = move(dialog, unhook);
      await drain();
      header.resolve();
      await assert.doesNotReject(zoteros, name);
      await moved;
      await drain();
      assert.equal(dialog.ours(), null, name);
    }
  });

  test('an item of Zotero\'s own still fails its search, also when it was ours before', async () => {
    const zoteros = fakeDialog();
    zoteros.matches[SENTENCE] = { found: [item(9)] };
    zoteros.undrawable.add(9);
    const first = hook(zoteros);
    await assert.rejects(zoteros.listLayout.search(SENTENCE), /item 9 not loaded/);
    assert.equal(zoteros.SearchHandler.searching, true);
    assert.deepEqual(first.calls.errors, []);

    const dialog = fakeDialog();
    const [hit] = hits(1);
    hook(dialog, { [SENTENCE]: [hit] });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);
    dialog.matches[SENTENCE] = { found: [hit.item] };
    dialog.undrawable.add(1);
    await assert.rejects(dialog.listLayout.search(SENTENCE), /item 1 not loaded/);
  });

  test('an item of Zotero\'s own next to our section still fails the redraw', async () => {
    const dialog = fakeDialog();
    const groups = dialog.SearchHandler.getOrderedSearchResultGroups;
    dialog.SearchHandler.getOrderedSearchResultGroups = function (cited) {
      return [{ key: 'another', group: [item(9)] }, ...groups.call(this, cited)];
    };
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.sections(), ['another', GROUP_KEY]);
    dialog.undrawable.add(9);
    await assert.rejects(dialog.listLayout.refreshItemsList(), /item 9 not loaded/);
    assert.deepEqual(calls.errors, []);
  });
});

describe('failures', () => {
  test('a redraw of ours that fails takes the line away', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { calls } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    assert.equal(dialog.list.line, 'searching');
    dialog.redrawError = new Error('no header');
    answer.resolve(hits(1));
    await drain();
    assert.equal(dialog.list.line, null);
    assert.deepEqual(calls.errors, ['no header']);

    dialog.redrawError = null;
    await dialog.refocus();
    assert.deepEqual(dialog.ours(), [1]);
  });

  test('so does the last one, when we let go', async () => {
    const dialog = fakeDialog();
    const { unhook } = hook(dialog, { [SENTENCE]: new Promise(() => {}) });
    await dialog.type(SENTENCE);
    dialog.redrawError = new Error('no header');
    unhook();
    await drain();
    assert.equal(dialog.list.line, null);
  });

  test('a redraw of Zotero\'s that fails keeps the line of a search still running', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: new Promise(() => {}) });
    await dialog.type(SENTENCE);
    dialog.redrawError = new Error('zotero');
    await assert.rejects(dialog.listLayout.refreshItemsList(), /zotero/);
    assert.equal(dialog.list.line, 'searching');
    assert.deepEqual(calls.errors, []);

    await assert.rejects(dialog.listLayout.search(OTHER), /zotero/);
    assert.equal(dialog.list.line, null, 'the line of the text before');
  });

  test('a passage that cannot be drawn leaves the row as Zotero made it', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) }, {
      passageNode: () => { throw new Error('no node'); },
    });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);
    assert.deepEqual(dialog.nodes()[0].children, []);
    assert.deepEqual(calls.errors, ['no node']);
  });

  test('so does one that cannot be copied into the row', async () => {
    const dialog = fakeDialog();
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) }, {
      passageNode: async () => ({ cloneNode: () => { throw new Error('no copy'); } }),
    });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);
    assert.deepEqual(calls.errors, ['no copy']);
  });

  test('a passage that never comes holds none of Zotero\'s redraws', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1) }, { passageNode: () => new Promise(() => {}), timeoutMs: 20 });
    await dialog.type(SENTENCE);
    await dialog.listLayout.refreshItemsList();
    await until(() => dialog.list.line === null);
    assert.equal(dialog.SearchHandler.searching, false);
  });

  test('a line that cannot be drawn stops neither Zotero nor our section, nor does a failing report', async () => {
    const dialog = fakeDialog();
    hook(dialog, { [SENTENCE]: hits(1) }, {
      decorate: () => { throw new Error('no line'); },
      onError: () => { throw new Error('no log'); },
    });
    await dialog.type(SENTENCE);
    await dialog.resized();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(dialog.win.height, 90);
    assert.equal(dialog.SearchHandler.searching, false);
  });

  test('only a redraw with papers of ours runs on something other than Zotero\'s layout', async () => {
    const dialog = fakeDialog();
    const { refreshItemsList } = dialog.listLayout;
    const zoteros: boolean[] = [];
    dialog.listLayout.refreshItemsList = function (options: any) {
      zoteros.push(this === dialog.listLayout);
      return refreshItemsList.call(this, options);
    };
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);
    assert.deepEqual(zoteros, [true, true, true, false]);
  });

  test('Zotero\'s own errors pass through and are not reported as ours', async () => {
    const dialog = fakeDialog();
    dialog.SearchHandler.refreshLibraryItems = async () => { throw new Error('zotero'); };
    const { calls } = hook(dialog, { [SENTENCE]: hits(1) });
    await assert.rejects(dialog.listLayout.search(SENTENCE), /zotero/);
    await drain();
    assert.deepEqual(calls.errors, []);
    assert.deepEqual(calls.find, []);
  });
});

describe('attaching and letting go', () => {
  test('a dialog without the animated resize is hooked all the same', async () => {
    const dialog = fakeDialog({ version: 8 });
    dialog.win.Helpers = undefined;
    assert.deepEqual(missingMembers(dialog.win), []);
    hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    await dialog.resized();
    assert.deepEqual(dialog.ours(), [1]);
    assert.equal(dialog.win.height, 90);
  });

  test('a dialog without one of the members used is recognised', () => {
    assert.deepEqual(missingMembers(fakeDialog().win), []);

    const { win } = fakeDialog();
    win.listLayout.resizeWindow = undefined;
    win.SearchHandler.getOrderedSearchResultGroups = undefined;
    delete win.SearchHandler.results.open;
    win.IOManager = undefined;
    win.document.getElementById = () => ({});
    assert.deepEqual(missingMembers(win), [
      'listLayout.resizeWindow',
      'SearchHandler.getOrderedSearchResultGroups',
      'IOManager.addItemsToCitation',
      'SearchHandler.results.open',
      'bubble-input.getCurrentInput',
      'bubble-input.refocusInput',
    ]);
    assert.ok(missingMembers({}).length > 5);
  });

  const ownMembers = (dialog: Dialog) =>
    [dialog.listLayout, dialog.SearchHandler, dialog.Helpers, dialog.IOManager, dialog.bubbleInput]
      .map((o) => Object.getOwnPropertyNames(o).sort());

  test('letting go puts every member back and redraws without our section', async () => {
    const dialog = fakeDialog();
    const before = ownMembers(dialog);
    const add = dialog.IOManager.addItemsToCitation;
    const { calls, unhook } = hook(dialog, { [SENTENCE]: hits(1) });
    assert.notDeepEqual(ownMembers(dialog), before);
    await dialog.type(SENTENCE);
    assert.deepEqual(dialog.ours(), [1]);

    unhook();
    await drain();
    assert.deepEqual(ownMembers(dialog), before);
    assert.equal(dialog.IOManager.addItemsToCitation, add);
    assert.deepEqual(dialog.sections(), []);

    await dialog.type(OTHER);
    assert.equal(calls.find.length, 1);
  });

  test('letting go during our search takes the line away and draws nothing later', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { unhook } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    unhook();
    await drain();
    assert.equal(dialog.list.line, null);
    const redraws = dialog.redraws.length;
    answer.resolve(hits(1));
    await drain();
    assert.equal(dialog.redraws.length, redraws);
    assert.equal(dialog.ours(), null);
  });

  test('letting go before our search has begun means it never does', async () => {
    const duringZoteros = fakeDialog();
    const first = hook(duringZoteros, { [SENTENCE]: hits(1) });
    const typing = duringZoteros.type(SENTENCE);
    first.unhook();
    await typing;
    assert.deepEqual(first.calls.find, []);

    const duringTheCheck = fakeDialog();
    const indexed = deferred<boolean>();
    const second = hook(duringTheCheck, { [SENTENCE]: hits(1) }, { hasPassages: () => indexed.promise });
    await duringTheCheck.type(SENTENCE);
    second.unhook();
    indexed.resolve(true);
    await drain();
    assert.deepEqual(second.calls.find, []);
  });

  test('letting go during one of our redraws does not leave the section behind', async () => {
    const dialog = fakeDialog();
    const answer = deferred<RelatedHit[]>();
    const { unhook } = hook(dialog, { [SENTENCE]: answer.promise });
    await dialog.type(SENTENCE);
    const slow = deferred();
    dialog.hold(slow.promise);
    answer.resolve(hits(1));
    await drain();
    unhook();
    await drain();
    slow.resolve();
    await drain();
    assert.equal(dialog.ours(), null);
  });

  test('letting go of a closed window does nothing', async () => {
    const dialog = fakeDialog();
    const { calls, unhook } = hook(dialog, { [SENTENCE]: hits(1) });
    await dialog.type(SENTENCE);
    const redraws = dialog.redraws.length;
    dialog.win.closed = true;
    unhook();
    await drain();
    assert.equal(dialog.redraws.length, redraws);
    assert.deepEqual(calls.errors, []);
  });
});
