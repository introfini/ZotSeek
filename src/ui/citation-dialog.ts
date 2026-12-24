/**
 * Attaches related passages to every Add/Edit Citation dialog Zotero opens,
 * and takes them out when the plugin stops.
 */

import { findRelatedPassages, RelatedPassage } from '../core/related-passages';
import { vectorStoreSQLite } from '../core/vector-store-sqlite';
import { itemTitle } from '../utils/item-metadata';
import { Logger } from '../utils/logger';
import { bestSentence, matchedText } from '../utils/statement-text';
import { hookDialog, missingMembers, RelatedHit } from './citation-dialog-hook';
import { createDecorator, passageNode, readListTexts } from './citation-dialog-nodes';

declare const Zotero: any;
declare const Services: any;

const DIALOG_URL = 'chrome://zotero/content/integration/citationDialog.xhtml';
const ENABLED_PREF = 'zotseek.citationDialog.enabled';
const FTL = 'zotseek-menu.ftl';
const TIMEOUT_MS = 15000;
const TOOLTIP_LENGTH = 1500;
const LOAD_POLL_MS = 25;
/** Zotero is slow to fill the dialog on a large library or a busy machine. */
const LOAD_POLLS = 60000 / LOAD_POLL_MS;

const logger = new Logger('CitationDialog');

/** Each hooked dialog, with what takes us out of it. */
const attached = new Map<any, () => void>();

/** Also tells a dialog still loading whether the plugin has stopped since it opened. */
let observer: any = null;

function report(where: string, error: any): void {
  logger.error(`${where}: ${error?.message || error}`);
  if (error?.stack) Zotero.debug(error.stack);
}

/**
 * Only a PDF has pages: for a saved web page the chunker estimates them from the
 * length of the text. The item's data has to be loaded; a PDF in the trash does
 * not count.
 */
async function hasPdf(item: any): Promise<boolean> {
  try {
    const attachments: any[] = await Zotero.Items.getAsync(item.getAttachments());
    return attachments.some((attachment) => attachment.isPDFAttachment());
  } catch (error) {
    report('attachments', error);
    return false;
  }
}

/** The passages as rows of the dialog, without the items it cannot list. */
export async function toHits(passages: RelatedPassage[] | null, query: string): Promise<RelatedHit[] | null> {
  if (!passages) return null;
  const items: any[] = await Promise.all(passages.map((p) => Zotero.Items.getAsync(p.itemId)));
  // getAsync leaves the data of a library not loaded yet unread, and Zotero
  // then throws when it draws the row
  await Zotero.Items.loadDataTypes(items.filter(Boolean));

  const hits: RelatedHit[] = [];
  for (const [i, { text, page }] of passages.entries()) {
    const item = items[i];
    if (!item || item.deleted || !item.isRegularItem()) continue;
    const title = itemTitle(item);
    hits.push({
      item,
      passage: bestSentence(text, query, title),
      tooltip: matchedText(text, title).slice(0, TOOLTIP_LENGTH),
      page: page && (await hasPdf(item)) ? page : undefined,
    });
  }
  return hits;
}

async function attach(win: any, startedBy: any): Promise<void> {
  if (Zotero.Prefs.get(ENABLED_PREF, true) === false) return;
  const missing = missingMembers(win);
  if (missing.length) {
    logger.warn(`Leaving the citation dialog alone, it has no ${missing.join(', ')}`);
    return;
  }

  win.MozXULElement.insertFTLIfNeeded(FTL);
  const unlink = () => win.document.querySelector(`link[href="${FTL}"]`)?.remove();
  let hooked = false;
  try {
    const texts = await readListTexts(win);
    if (win.closed || observer !== startedBy) return;

    const { decorate, remove } = createDecorator(texts);
    const unhook = hookDialog(win, {
      hasPassages: () => vectorStoreSQLite.hasPaperPassages(),
      find: async (text, libraryIDs) => toHits(await findRelatedPassages(text, libraryIDs), text),
      decorate,
      passageNode,
      timeoutMs: TIMEOUT_MS,
      onError: report,
    });

    attached.set(win, () => {
      unhook();
      // Unhooking redraws only the list on screen, and not at once
      remove(win);
      unlink();
    });
    win.addEventListener('unload', () => attached.delete(win), { once: true });
    hooked = true;
  } finally {
    // Stopping the plugin cannot reach a dialog that is not hooked yet
    if (!hooked && !win.closed) unlink();
  }
}

function whenLoaded(win: any, startedBy: any, polls = 0): void {
  if (win.closed || observer !== startedBy) return;
  if (win.DIALOG_STATE?.loaded) {
    attach(win, startedBy).catch((error) => report('attach', error));
  } else if (polls < LOAD_POLLS) {
    win.setTimeout(() => whenLoaded(win, startedBy, polls + 1), LOAD_POLL_MS);
  } else {
    logger.warn('The citation dialog never finished loading; leaving it alone');
  }
}

export function startCitationDialog(): void {
  if (observer) return;
  const watcher = {
    observe(win: any, topic: string) {
      if (topic !== 'domwindowopened') return;
      win.addEventListener('load', () => {
        if (win.location?.href === DIALOG_URL) whenLoaded(win, watcher);
      }, { once: true });
    },
  };
  observer = watcher;
  Services.ww.registerNotification(watcher);
}

export function stopCitationDialog(): void {
  if (observer) Services.ww.unregisterNotification(observer);
  observer = null;
  for (const [win, detach] of attached) {
    try {
      if (!win.closed) detach();
    } catch (error) {
      report('detach', error);
    }
  }
  attached.clear();
}
