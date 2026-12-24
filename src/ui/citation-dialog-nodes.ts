/**
 * What ZotSeek draws in Zotero's citation dialog: its icon on our section, the
 * line shown while there are no rows, and the passage under each paper.
 *
 * The dialog is Zotero's own window, so everything is styled inline, on our own
 * elements.
 */

import type { ListMessage, RelatedHit } from './citation-dialog-hook';

const ICON_URL = 'chrome://zotseek/content/icons/icon-toolbar.svg';
const SECTION_SELECTOR = '#list-zotseek-items';

/** The texts of the two lines, read beforehand so that drawing does not wait. */
export type ListTexts = Record<'searching' | 'empty', string>;

export async function readListTexts(win: any): Promise<ListTexts> {
  const [searching, empty] = await win.document.l10n.formatValues([
    { id: 'zotseek-citation-searching' },
    { id: 'zotseek-citation-empty' },
  ]);
  return { searching, empty };
}

function iconNode(doc: any): any {
  const icon = doc.createElement('img');
  icon.className = 'zotseek-icon';
  icon.setAttribute('src', ICON_URL);
  icon.setAttribute('alt', 'ZotSeek');
  icon.setAttribute('title', 'ZotSeek');
  icon.style.cssText =
    'width: 16px; height: 16px; margin-inline-end: 4px; flex-shrink: 0; align-self: center;' +
    'fill: currentColor; -moz-context-properties: fill, fill-opacity;';
  return icon;
}

/** Zotero counts a list without a visible section as empty, and takes its padding away. */
function restoreEmpty(layout: any): void {
  if (!layout.querySelector('.section:not([hidden])')) layout.classList.add('empty');
}

/** Draws the line and the header icon, and takes out everything drawn. */
export function createDecorator(texts: ListTexts): {
  decorate(win: any, message: ListMessage): void;
  remove(win: any): void;
} {
  return {
    decorate(win, message) {
      const doc = win.document;
      const layout = doc.getElementById('list-layout');
      if (!layout) return;

      const header = doc.querySelector(`${SECTION_SELECTOR} .header`);
      if (header && !header.querySelector('.zotseek-icon')) header.prepend(iconNode(doc));

      const before = layout.querySelector('.zotseek-message');
      before?.remove();
      if (!message) {
        if (before) restoreEmpty(layout);
        return;
      }
      // A section, so that Zotero counts its height; with nothing to focus
      const line = doc.createElement('div');
      line.className = 'section zotseek-message';
      line.setAttribute('role', 'status');
      line.style.cssText =
        'display: flex; align-items: center; padding: 4px 8px 4px 16px; color: var(--fill-secondary);';
      const text = doc.createElement('span');
      text.textContent = texts[message];
      line.append(iconNode(doc), text);
      layout.querySelector('.search-items').append(line);
      layout.classList.remove('empty');
    },

    remove(win) {
      const layout = win.document.getElementById('list-layout');
      if (!layout) return;
      const ours = [SECTION_SELECTOR, '.zotseek-message']
        .map((selector) => layout.querySelector(selector))
        .filter(Boolean);
      if (!ours.length) return;
      for (const node of ours) node.remove();
      restoreEmpty(layout);
    },
  };
}

/** The passage under a paper's row, null when there is no text to quote. */
export async function passageNode(win: any, hit: RelatedHit): Promise<any> {
  if (!hit.passage) return null;
  // The PDF page is not always the printed one, so it is labelled as such
  const page = hit.page
    ? `${await win.document.l10n.formatValue('zotseek-citation-page', { page: hit.page })}: `
    : '';
  const node = win.document.createElement('div');
  node.className = 'zotseek-passage';
  node.textContent = `${page}“${hit.passage}”`;
  node.setAttribute('title', hit.tooltip);
  node.style.cssText =
    'margin-inline-start: 20px; margin-top: 2px; color: var(--fill-secondary); font-style: italic;' +
    'white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;';
  return node;
}
