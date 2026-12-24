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
/** Zotero starts a resize 10 ms after measuring; past this it has begun. */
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
  /**
   * Shows this line in place of the one before; null for none. Called after every
   * redraw of the list, and after one that failed, when the line before is still there.
   */
  decorate(win: any, message: ListMessage): void;
  /** Called once per hit. Each redraw shows a copy, so listeners on the node are lost. */
  passageNode(win: any, hit: RelatedHit): Promise<any>;
  timeoutMs: number;
  onError(where: string, error: unknown): void;
}

interface Row {
  item: any;
  passage: any;
  /** Zotero could not draw the item, so later redraws leave it out. */
  failed: boolean;
}

/** Our search for one text, from its start until Zotero has searched for another. */
interface Search {
  text: string;
  /** Until its outcome is known. */
  pending: boolean;
  message: ListMessage;
  rows: Row[];
}

/** What a redraw has in our section, and for which search. */
interface Section {
  search: Search | null;
  rows: Row[];
}

const NO_SECTION: Section = { search: null, rows: [] };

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
  const zoteroInput = win.document.getElementById('bubble-input').getCurrentInput;
  // Zotero 8 has no animated resize, and its resize leaves the focus alone
  const resizeMovesFocus = typeof Helpers?.smoothResize === 'function';

  let unhooked = false;
  let current: Search | null = null;
  let zoteroSearches = 0;

  // The text Zotero's search on the list was given, while it runs
  let typed: string | null = null;
  // Zotero then goes on saying that it is searching
  let searchFailed = false;

  // Our section in the redraw that started last
  let shown = NO_SECTION;

  // Redraws are numbered as they start, to notice one that ends after a newer one
  let lastStarted = 0;
  let lastDrawn = 0;
  let lastDrawnOptions: any;

  // Whether the window still has to get the height of the list, because we held
  // Zotero's resize or change the list ourselves. Only a resize for the list as it
  // stays clears it: Zotero's own at the end of a redraw, until we change what that
  // drew, or ours, but not the one that only makes room for the line.
  let fitDue = false;
  let lastFit = 0;
  let ourLastResize: Promise<void> | undefined;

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

  /** Whether we search for the text, or will once Zotero has. Never throws: Zotero's redraws ask. */
  function awaitsOutcome(): boolean {
    try {
      if (!isActive() || zoteroMatched()) return false;
      if (current?.text === SearchHandler.searchValue) return current!.pending;
      return typed !== null && looksLikeStatement(typed);
    } catch (error) {
      report('awaitsOutcome', error);
      return false;
    }
  }

  /**
   * Gives the window its height, if that is due, once the list shows what it is
   * going to: the window would otherwise move at every pause in the typing, down
   * to an empty list and up again for our results. Whatever this waits for ends
   * by asking again. Until then the window only makes room for the line.
   */
  function fitWindow(): void {
    if (win.closed) return;
    const number = ++lastFit;
    // Zotero 10 and 11 start no resize when the window already fits, and it may
    // only fit until a resize of Zotero's that has just measured starts
    win.setTimeout(() => void safely('resizeWindow', async () => {
      // One that has measured and not started would undo what this one measures
      await ourLastResize;
      await Helpers?.smoothResizingPromise;
      if (number !== lastFit || !fitDue || !listIsOpen()) return;
      // Once let go we do not see a search begin. Zotero's own resize ends it.
      if (unhooked && SearchHandler.searching && !searchFailed) return;
      if (typed !== null || lastDrawn < lastStarted || awaitsOutcome()) {
        const list = win.document.getElementById('list-layout-wrapper');
        if (!visibleSearch()?.message || list?.scrollHeight <= list?.clientHeight) return;
      } else {
        fitDue = false;
      }
      ourLastResize = safely('resizeWindow', resizeWindow);
    }), RESIZE_DELAY_MS);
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
    // The last one comes when Zotero has its own method back, and needs ours to begin
    if (unhooked) win.setTimeout(overrideSmoothResize(), RESIZE_DELAY_MS);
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

  /** Has our resizes end with endResize(). */
  const overrideSmoothResize = () => override(Helpers, 'smoothResize', (original) => function (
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
  });

  /** Zotero's redraw of the list, then our line. Rejects only when Zotero's does. */
  async function drawList(options?: any, startedByUs = false): Promise<void> {
    const number = ++lastStarted;
    if (startedByUs) fitDue = true;
    // Zotero measures the list as its redraw ends, before our line is back in it
    // and before we have searched. So where we have a say, its resize is held.
    const resizes = !options?.skipWindowResize;
    const held = resizes && (startedByUs || !!visibleSearch()?.message || awaitsOutcome());
    let section = NO_SECTION;
    // Redraws overlap, so each knows its own rows. One without any is Zotero's alone.
    const layout = !visibleSearch()?.rows.length ? listLayout : Object.create(listLayout, {
      createItemNode: {
        value: (item: any, ...rest: any[]) => {
          const row = section.rows.find((r) => r.item === item);
          return row ? drawRow(row, rest) : listLayout.createItemNode(item, ...rest);
        },
      },
    });
    const zoteros = zoteroRefresh.call(
      layout,
      held ? { ...options, skipWindowResize: true } : options
    );
    section = shown; // the groups are read before Zotero's first await
    try {
      await zoteros;
    } catch (error) {
      lastDrawn = Math.max(lastDrawn, number); // fitWindow() waits for it no longer
      drawLine(); // the list is as it was, with a line that may be out of date
      fitWindow();
      throw error;
    } finally {
      // No key press gets in between. With retainItemsState the selection is the person's.
      if (section.rows.length && !options?.retainItemsState) clearPreselection();
    }
    // One of ours that has not ended can undo what Zotero's has measured
    if (resizes) fitDue = held || ourResizes.size > 0;
    void safely('redraw', () => afterRedraw(number, options, section, startedByUs));
  }

  /**
   * Zotero selects the first row for Enter to cite. An Enter pressed before our
   * results came must not cite one of them, so in our section only the person selects.
   */
  function clearPreselection(): void {
    try {
      const section = win.document.getElementById(SECTION_ID);
      for (const row of section?.querySelectorAll('.item.selected') ?? []) {
        row.classList.remove('selected', 'current', 'selected-first', 'selected-last');
      }
    } catch (error) {
      report('clearPreselection', error);
    }
  }

  /** Zotero's node with the passage. Never rejects: that would end Zotero's redraw, and its search. */
  async function drawRow(row: Row, rest: any[]): Promise<any> {
    let node: any;
    try {
      node = await listLayout.createItemNode(row.item, ...rest);
    } catch (error) {
      row.failed = true;
      report('createItemNode', error);
      // It takes the listeners Zotero adds to a row, and puts nothing in the list
      return win.document.createDocumentFragment();
    }
    try {
      if (row.passage) node.append(row.passage.cloneNode(true));
    } catch (error) {
      report('passageNode', error);
    }
    return node;
  }

  /** Shows the line there is to be now, or takes the last one away. */
  function drawLine(): ListMessage {
    const message = visibleSearch()?.message ?? null;
    if (!win.closed) void safely('decorate', () => deps.decorate(win, message));
    return message;
  }

  function afterRedraw(number: number, options: any, { search, rows }: Section, startedByUs: boolean): void {
    // The text can have changed, or Zotero found a match, while it was being drawn
    if (search && (search !== visibleSearch() || rows.every((row) => row.failed))) {
      win.document.getElementById(SECTION_ID)?.remove();
      fitDue = true;
    }
    drawLine();

    if (number < lastDrawn) {
      // A newer redraw ended first and this one has just replaced it. Nothing in
      // Zotero orders them, so where one of them is ours the newer is done again.
      if (startedByUs || search || visibleSearch()) redraw(lastDrawnOptions);
      else fitWindow();
      return;
    }
    lastDrawn = number;
    lastDrawnOptions = options;
    if (rows.some((row) => row.failed)) {
      // Again without them, for the count in the header and the results after the 8
      redraw(options);
      return;
    }
    fitWindow();
  }

  function redraw(options?: any): void {
    void safely('redraw', async () => {
      if (!listIsOpen()) return;
      const { document } = win;
      // Without retainItemsState Zotero selects the first row of its own, for Enter to pick
      const inField = document.getElementById('bubble-input').contains(document.activeElement);
      await drawList(options ?? (inField ? {} : { retainItemsState: true }), true);
    });
  }

  /** Records what a search has to show, null to forget it, and redraws if that is on screen. */
  function update(search: Search, next: Omit<Search, 'text'> | null): void {
    if (search !== current) return;
    const visible = visibleSearch() === search;
    const hadContent = search.message || search.rows.length;
    if (next) Object.assign(search, next);
    else current = null;
    if (visible && (hadContent || next?.message || next?.rows.length)) redraw();
    else fitWindow();
  }

  /** The passage is built here and not in createItemNode(), where Zotero would wait for it. */
  async function toRow(hit: RelatedHit): Promise<Row> {
    const row: Row = { item: hit.item, passage: null, failed: false };
    try {
      row.passage = await deps.passageNode(win, hit);
    } catch (error) {
      report('passageNode', error);
    }
    return row;
  }

  /** The text as Zotero compares it. It takes out one "and" each time it cleans. */
  function cleaned(text: string): string {
    const next = SearchHandler.cleanSearchQuery(text);
    return next === text ? text : cleaned(next);
  }

  /** The typed text without the locator Zotero reads in it, or null. */
  function withoutLocator(text: string): string | null {
    const inCleaned = Helpers.extractLocator(SearchHandler.cleanSearchQuery(text));
    if (!inCleaned) return null;
    // Cleaning takes the stop out of "p. 5", so it is looked for in both
    for (const locator of [inCleaned, Helpers.extractLocator(text)]) {
      const at = locator ? text.lastIndexOf(locator.fullLocatorString) : -1;
      if (at >= 0) return text.slice(0, at).trimEnd() + text.slice(at + locator.fullLocatorString.length);
    }
    return null;
  }

  /**
   * The sentence behind what Zotero searches for, which has lost its punctuation
   * and an "and". The model finds the right papers more often with them. It is
   * that sentence only if cleaning it gives the same; if not, the value will do.
   */
  function asTyped(value: string): string {
    try {
      // Not the method of the moment, which can be ours that empties the field
      const input = zoteroInput.call(win.document.getElementById('bubble-input'));
      const text = input?.value;
      if (!text) return value;
      const wanted = cleaned(value);
      if (cleaned(text) === wanted) return text;
      const rest = withoutLocator(text);
      return rest !== null && cleaned(rest) === wanted ? rest : value;
    } catch (error) {
      report('asTyped', error);
      return value;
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
      update(search, { pending: true, message: 'searching', rows: [] });

      const libraryIDs = win.arguments?.[0]?.wrappedJSObject?.filterLibraryIDs ?? null;
      const hits = await deps.find(text, libraryIDs);
      if (search !== current) return;
      const rows = await Promise.all((hits ?? []).map(toRow));
      update(search, { pending: false, message: hits?.length === 0 ? 'empty' : null, rows });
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
    const search: Search = { text, pending: true, message: null, rows: [] };
    current = search;
    void safely('search', () => run(search, asTyped(value)));
  }

  /** Whether any of these comes from our section as last drawn. */
  function includesOurs(items: any): boolean {
    return [items].flat().some((item) => item && shown.rows.some((row) => row.item.id === item.id));
  }

  const restores = [
    override(listLayout, 'search', (original) => async function (this: any, value: string, ...rest: any[]) {
      const number = ++zoteroSearches;
      // Zotero takes what we show off the list, and may then fail before it resizes
      const before = visibleSearch();
      if (before?.message || before?.rows.length) fitDue = true;
      typed = value;
      let searched = false;
      try {
        await original.call(this, value, ...rest);
        searched = true;
      } finally {
        // An overtaken search returns early, with the newer one still to come
        if (number === zoteroSearches) {
          typed = null;
          searchFailed = !searched;
          void safely('search', () => {
            if (searched) afterZoteroSearch(value);
            fitWindow();
          });
        }
      }
    }),

    override(listLayout, 'refreshItemsList', () => (options?: any) => drawList(options)),

    override(SearchHandler, 'getOrderedSearchResultGroups', (original) => function (
      this: any,
      citedIDs: Set<any> = new Set()
    ) {
      const groups = original.call(this, citedIDs);
      shown = NO_SECTION;
      try {
        const search = visibleSearch();
        const rows: Row[] = [];
        // The id of an item is also the id of its row
        const taken = new Set([...citedIDs, ...groups.flatMap((g: any) => g.group.map((i: any) => i.id))]);
        for (const row of search?.rows ?? []) {
          if (rows.length === MAX_SHOWN) break;
          if (row.failed || taken.has(row.item.id)) continue;
          taken.add(row.item.id);
          rows.push(row);
        }
        if (rows.length) {
          groups.push({ key: GROUP_KEY, group: rows.map((row) => row.item) });
          shown = { search, rows };
        }
      } catch (error) {
        report('getOrderedSearchResultGroups', error);
      }
      return groups;
    }),

    // Zotero 8 looks a picked row up in its own results only, and would add null.
    // Later versions fall back to the library.
    override(SearchHandler, 'getItem', (original) => function (this: any, id: any) {
      const found = original.call(this, id);
      const row = found ? null : shown.rows.find((r) => String(r.item.id) === String(id));
      return row ? row.item : found;
    }),

    // Zotero reads a locator from the text in the field, and in a sentence
    // "chapter 5" is not one. It has to find the field empty for our papers.
    override(IOManager, 'addItemsToCitation', (original) => function (this: any, items: any, ...rest: any[]) {
      if (!includesOurs(items)) return original.call(this, items, ...rest);

      // Emptied each time the field is asked for, and only for the code that asks.
      // The retraction warning opens in here: a resize that ends meanwhile asks for
      // the field too, and the focus coming back searches for what the field has.
      const bubbleInput = win.document.getElementById('bubble-input');
      const restore = override(bubbleInput, 'getCurrentInput', (getCurrentInput) => function (this: any) {
        const input = getCurrentInput.call(this);
        if (input?.value) {
          const text = input.value;
          input.value = '';
          void Promise.resolve().then(() => { input.value = text; });
        }
        return input;
      });
      try {
        // Zotero reads the field, and removes it, before its first await
        return original.call(this, items, ...rest);
      } finally {
        restore();
      }
    }),
  ];

  if (resizeMovesFocus) restores.push(overrideSmoothResize());

  return () => {
    if (unhooked) return;
    unhooked = true;
    current = null;
    shown = NO_SECTION;
    for (const restore of restores) restore();
    redraw();
  };
}
