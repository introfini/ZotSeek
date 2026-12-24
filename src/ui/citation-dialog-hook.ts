/**
 * Related passages in one open Add/Edit Citation dialog.
 *
 * Zotero's dialog matches title, creator and year. When the typed text reads as
 * a statement and Zotero finds nothing for it, a last section shows the papers
 * whose text is closest, each with the passage that matched.
 *
 * The dialog is Zotero's own window and has no plugin API, so methods are
 * overridden on the objects of this one window, never on their classes. Zotero's
 * method always runs first, never waits for our search, and whatever fails here
 * leaves the dialog as it is without ZotSeek.
 *
 * Everything external comes in through HookDeps, so this runs in Node.
 */

import { looksLikeStatement } from '../utils/statement-text';

/** Zotero builds the id of our section and of its header text from this. */
export const GROUP_KEY = 'zotseek';

const SECTION_ID = `list-${GROUP_KEY}-items`;
const MAX_SHOWN = 8;
const RESIZE_DELAY_MS = 20;
const ZOTERO_RESULTS = ['found', 'open', 'selected', 'cited'];

export interface RelatedHit {
  item: any;
  passage: string;
  tooltip: string;
  page?: number;
}

/** The line shown in the list while we search, or when nothing was close enough. */
export type ListMessage = 'searching' | 'empty' | null;

export interface HookDeps {
  hasPassages(): Promise<boolean>;
  /** Hits in the order to show them; null when there was nothing to search. */
  find(text: string, libraryIDs: number[] | null): Promise<RelatedHit[] | null>;
  /** Called after every redraw of the list, which has removed what the last call drew. */
  decorate(win: any, message: ListMessage): void;
  /** Called once per hit. Each redraw shows a copy, so listeners on the node are lost. */
  passageNode(win: any, hit: RelatedHit): Promise<any>;
  timeoutMs: number;
  onError(where: string, error: unknown): void;
}

interface Row {
  item: any;
  passage: any;
}

/** Our search for one text, from its start until Zotero has searched for another. */
interface Search {
  text: string;
  message: ListMessage;
  rows: Row[];
}

const METHODS: Record<string, string[]> = {
  listLayout: ['search', 'refreshItemsList', 'createItemNode', 'resizeWindow'],
  SearchHandler: ['getOrderedSearchResultGroups', 'getItem'],
  IOManager: ['addItemsToCitation'],
  DIALOG_STATE: ['isCitingItems'],
};

/** What the hook uses and this dialog does not have. Hook only when it is empty. */
export function missingMembers(win: any): string[] {
  const missing: string[] = [];
  const need = (present: boolean, name: string) => { if (!present) missing.push(name); };

  for (const [owner, names] of Object.entries(METHODS)) {
    for (const name of names) need(typeof win[owner]?.[name] === 'function', `${owner}.${name}`);
  }
  for (const key of ZOTERO_RESULTS) {
    need(Array.isArray(win.SearchHandler?.results?.[key]), `SearchHandler.results.${key}`);
  }
  need(typeof win.SearchHandler?.searchValue === 'string', 'SearchHandler.searchValue');
  need('currentLayout' in win, 'currentLayout');
  need('accepted' in win, 'accepted');
  const bubbleInput = win.document?.getElementById('bubble-input');
  for (const name of ['getCurrentInput', 'refocusInput']) {
    need(typeof bubbleInput?.[name] === 'function', `bubble-input.${name}`);
  }
  return missing;
}

/** Replaces a method on this object alone. Returns what puts it back as it was. */
function override(object: any, name: string, make: (original: any) => any): () => void {
  const wasOwn = Object.prototype.hasOwnProperty.call(object, name);
  const original = object[name];
  object[name] = make(original);
  return () => {
    if (wasOwn) object[name] = original;
    else delete object[name];
  };
}

/** Adds related passages to a loaded dialog. Returns the function that takes them out. */
export function hookDialog(win: any, deps: HookDeps): () => void {
  const { listLayout, SearchHandler, Helpers, IOManager, DIALOG_STATE } = win;
  const zoteroRefresh = listLayout.refreshItemsList;
  // Zotero 8 has no animated resize, and its resize leaves the focus alone
  const resizeMovesFocus = typeof Helpers?.smoothResize === 'function';

  let unhooked = false;
  let current: Search | null = null;
  let zoteroSearches = 0;

  // What the redraw that started last shows in our section, and for which search
  let shown: Row[] = [];
  let shownFor: Search | null = null;

  // Redraws are numbered as they start, to notice one that ends after a newer one
  let lastStarted = 0;
  let lastDrawn = 0;
  let lastDrawnOptions: any;

  // Our resizes that have not ended, each as the layout it was asked of
  const ourResizes = new Set<any>();

  function report(where: string, error: unknown): void {
    try {
      deps.onError(where, error);
    } catch {
      // This runs inside Zotero's methods, which must not see it
    }
  }

  async function safely(where: string, step: () => unknown): Promise<void> {
    try {
      await step();
    } catch (error) {
      report(where, error);
    }
  }

  const listIsOpen = () => !win.closed && !win.accepted && win.currentLayout === listLayout;

  const isActive = () => !unhooked && listIsOpen() && DIALOG_STATE.isCitingItems();

  const zoteroMatched = () => ZOTERO_RESULTS.some((key) => SearchHandler.results[key].length > 0);

  /** Our search, if the list is to show it now. Never throws: Zotero's redraws ask. */
  function visibleSearch(): Search | null {
    try {
      if (!current || !isActive() || zoteroMatched()) return null;
      return current.text === SearchHandler.searchValue ? current : null;
    } catch (error) {
      report('visibleSearch', error);
      return null;
    }
  }

  /**
   * Fits the window to the list, without the end of Zotero's resize: from Zotero 9
   * on that puts the caret at the end of the text field, and ours can come
   * seconds after the person has gone back in the text or on to something else.
   */
  async function resizeWindow(): Promise<void> {
    if (!resizeMovesFocus) {
      await listLayout.resizeWindow();
      return;
    }
    // On Zotero 9 the promise is resolved before the resize has begun. What every
    // version does as a resize ends is read the type of the layout it is for.
    const layout: any = Object.create(listLayout, {
      type: {
        get() {
          ourResizes.delete(layout);
          return listLayout.type;
        },
      },
    });
    ourResizes.add(layout);
    try {
      await layout.resizeWindow();
    } catch (error) {
      ourResizes.delete(layout);
      throw error;
    }
  }

  /**
   * Runs what Zotero does as a resize ends. It asks for the focus first and only
   * then shows whose resize it was, so the asking is held until it has returned.
   */
  function endResize(onComplete: () => void): void {
    const { document } = win;
    const bubbleInput = document.getElementById('bubble-input');
    const running = ourResizes.size;
    const asked: any[][] = [];
    const restore = override(bubbleInput, 'refocusInput', () => (...args: any[]) => {
      asked.push(args);
      return bubbleInput.getCurrentInput();
    });
    try {
      onComplete();
    } finally {
      restore();
      const wasOurs = ourResizes.size < running;
      const focused = document.activeElement;
      const inUse = focused && focused !== document.body;
      if (!(wasOurs && inUse)) {
        for (const args of asked) bubbleInput.refocusInput(...args);
      }
    }
  }

  /** Zotero's redraw of the list, then our line. Rejects only when Zotero's does. */
  async function drawList(options?: any, startedByUs = false): Promise<void> {
    const number = ++lastStarted;
    // Zotero measures the list as its redraw ends, before our line is back in
    // it, and that size would win over one measured after. So its resize waits.
    const resizeAfter = !options?.skipWindowResize && (startedByUs || !!visibleSearch()?.message);
    const zoteros = zoteroRefresh.call(
      listLayout,
      resizeAfter ? { ...options, skipWindowResize: true } : options
    );
    const drawnFor = shownFor; // the groups are read before Zotero's first await
    await zoteros;
    void safely('redraw', () => afterRedraw(number, options, drawnFor, resizeAfter));
  }

  function afterRedraw(number: number, options: any, drawnFor: Search | null, resizeAfter: boolean): void {
    // The text can have changed, or Zotero found a match, while it was being drawn
    if (drawnFor && drawnFor !== visibleSearch()) {
      win.document.getElementById(SECTION_ID)?.remove();
    }
    const message = visibleSearch()?.message ?? null;
    if (!unhooked && !win.closed) void safely('decorate', () => deps.decorate(win, message));

    if (number < lastDrawn) {
      // A newer redraw ended first and this one has just replaced it. Nothing in
      // Zotero orders them, and ours are extra ones, so the newer is done again.
      redraw(lastDrawnOptions);
      return;
    }
    lastDrawn = number;
    lastDrawnOptions = options;
    if (resizeAfter || (message && !options?.skipWindowResize)) {
      // Zotero 10 and 11 start a resize 10 ms after measuring, and start none when
      // the window already fits. Right after Zotero's search the window may only
      // fit until its own resize starts, and our line would be cut off.
      // Once unhooked ours would move the focus, so the next is left to Zotero.
      win.setTimeout(() => {
        if (!unhooked && listIsOpen()) void safely('resizeWindow', resizeWindow);
      }, RESIZE_DELAY_MS);
    }
  }

  function redraw(options?: any): void {
    void safely('redraw', async () => {
      if (!listIsOpen()) return;
      const { document } = win;
      // Without retainItemsState Zotero selects the first row, for Enter to pick
      const inField = document.getElementById('bubble-input').contains(document.activeElement);
      await drawList(options ?? (inField ? {} : { retainItemsState: true }), true);
    });
  }

  /** Records what a search has to show, null to forget it, and redraws if that is on screen. */
  function update(search: Search, next: Pick<Search, 'message' | 'rows'> | null): void {
    if (search !== current) return;
    const visible = visibleSearch() === search;
    const hadContent = search.message || search.rows.length;
    if (next) Object.assign(search, next);
    else current = null;
    if (visible && (hadContent || next?.message || next?.rows.length)) redraw();
  }

  /** The passage is built here and not in createItemNode(), where Zotero would wait for it. */
  async function toRow(hit: RelatedHit): Promise<Row> {
    try {
      return { item: hit.item, passage: await deps.passageNode(win, hit) };
    } catch (error) {
      report('passageNode', error);
      return { item: hit.item, passage: null };
    }
  }

  async function run(search: Search, text: string): Promise<void> {
    const timer = win.setTimeout(() => update(search, null), deps.timeoutMs);
    try {
      if (!(await deps.hasPassages())) {
        update(search, null);
        return;
      }
      if (search !== current) return;
      update(search, { message: 'searching', rows: [] });

      const libraryIDs = win.arguments?.[0]?.wrappedJSObject?.filterLibraryIDs ?? null;
      const hits = await deps.find(text, libraryIDs);
      if (search !== current) return;
      const rows = await Promise.all((hits ?? []).map(toRow));
      update(search, { message: hits?.length === 0 ? 'empty' : null, rows });
    } catch (error) {
      report('search', error);
      update(search, null);
    } finally {
      win.clearTimeout(timer);
    }
  }

  /** Zotero has finished searching for this text: whether we search for it too. */
  function afterZoteroSearch(value: string): void {
    if (!isActive()) return;
    // Zotero searches again with its own cleaned text, on focus for one, so that
    // is what tells whether the text is the same
    const text = SearchHandler.searchValue;
    const matched = zoteroMatched();
    if (current?.text === text && !matched) return;
    current = null;
    if (matched || !looksLikeStatement(value)) return;
    const search: Search = { text, message: null, rows: [] };
    current = search;
    void safely('search', () => run(search, value));
  }

  /** Whether any of these comes from our section as last drawn. */
  function includesOurs(items: any): boolean {
    return [items].flat().some((item) => item && shown.some((row) => row.item.id === item.id));
  }

  const restores = [
    override(listLayout, 'search', (original) => async function (this: any, value: string, ...rest: any[]) {
      const number = ++zoteroSearches;
      await original.call(this, value, ...rest);
      // An overtaken search returns early, with the newer one still to come
      if (number === zoteroSearches) void safely('search', () => afterZoteroSearch(value));
    }),

    override(listLayout, 'refreshItemsList', () => (options?: any) => drawList(options)),

    override(SearchHandler, 'getOrderedSearchResultGroups', (original) => function (
      this: any,
      citedIDs: Set<any> = new Set()
    ) {
      const groups = original.call(this, citedIDs);
      shown = [];
      shownFor = null;
      try {
        const search = visibleSearch();
        const rows: Row[] = [];
        // The id of an item is also the id of its row
        const taken = new Set([...citedIDs, ...groups.flatMap((g: any) => g.group.map((i: any) => i.id))]);
        for (const row of search?.rows ?? []) {
          if (rows.length === MAX_SHOWN) break;
          if (taken.has(row.item.id)) continue;
          taken.add(row.item.id);
          rows.push(row);
        }
        if (rows.length) {
          groups.push({ key: GROUP_KEY, group: rows.map((row) => row.item) });
          shown = rows;
          shownFor = search;
        }
      } catch (error) {
        report('getOrderedSearchResultGroups', error);
      }
      return groups;
    }),

    override(listLayout, 'createItemNode', (original) => async function (this: any, item: any, ...rest: any[]) {
      const row = shown.find((r) => r.item === item);
      const node = await original.call(this, item, ...rest);
      try {
        if (row?.passage) node.append(row.passage.cloneNode(true));
      } catch (error) {
        report('createItemNode', error);
      }
      return node;
    }),

    // Zotero 8 looks a picked row up in its own results only, and would add null.
    // Later versions fall back to the library.
    override(SearchHandler, 'getItem', (original) => function (this: any, id: any) {
      const found = original.call(this, id);
      const row = found ? null : shown.find((r) => String(r.item.id) === String(id));
      return row ? row.item : found;
    }),

    // Zotero reads a locator from the text in the field, and in a sentence
    // "chapter 5" is not one. It has to find the field empty for our papers.
    override(IOManager, 'addItemsToCitation', (original) => function (this: any, items: any, ...rest: any[]) {
      if (!includesOurs(items)) return original.call(this, items, ...rest);

      // Emptied only when Zotero asks for the field. The retraction warning comes
      // before that, and the focus coming back from it searches for what the field has.
      let field: any = null;
      let text = '';
      const bubbleInput = win.document.getElementById('bubble-input');
      const restore = override(bubbleInput, 'getCurrentInput', (getCurrentInput) => function (this: any) {
        const input = getCurrentInput.call(this);
        if (input && !field) {
          field = input;
          text = input.value;
          input.value = '';
        }
        return input;
      });
      try {
        // Zotero reads the field, and removes it, before its first await
        return original.call(this, items, ...rest);
      } finally {
        restore();
        if (field) field.value = text;
      }
    }),
  ];

  if (resizeMovesFocus) {
    restores.push(override(Helpers, 'smoothResize', (original) => function (
      this: any,
      width: number,
      height: number,
      { onComplete, ...rest }: any = {}
    ) {
      return original.call(this, width, height, {
        ...rest,
        // With none of ours running, Zotero's is not touched
        onComplete: onComplete && (() => (ourResizes.size ? endResize(onComplete) : onComplete())),
      });
    }));
  }

  return () => {
    if (unhooked) return;
    unhooked = true;
    current = null;
    shown = [];
    for (const restore of restores) restore();
    redraw();
  };
}
