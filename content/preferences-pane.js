/**
 * Loaded by Zotero with ZotSeek's settings pane, before the pane's markup is
 * inserted. Zotero dispatches 'load' and 'unload' on the pane's root element;
 * neither bubbles, but the capture phase on the document sees both. This
 * replaces inline onload/onunload attributes, which Firefox 153's CSP for
 * chrome: documents blocks.
 */
for (const type of ['load', 'unload']) {
  document.addEventListener(type, (event) => {
    if (event.target?.id === 'zotseek-preferences') {
      Zotero.ZotSeek?.hooks.onPrefsEvent(type, { window });
    }
  }, true);
}
