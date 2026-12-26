# Changelog

All notable changes to ZotSeek - Semantic Search for Zotero will be documented in this file.

## [2.0.0-beta.1] - 2026-12-26

ZotSeek now also works where you write: in Zotero's citation dialog. Nothing is removed, the database format is the same and nothing has to be indexed again.

### Added
- **Related passages in Zotero's citation dialog.** Type or paste a sentence, or a term such as "white box paradox", in the Add/Edit Citation dialog (List mode, citing items): when Zotero's own title, creator and year search matches nothing, a **Related passages via ZotSeek** section lists up to 8 indexed papers close to it, each with a passage from it and, when known, the PDF page. A paper that is close in meaning does not necessarily support the sentence, so read the passage. None of these results is selected for you: pick one with the arrow keys and Enter, or with a click. When nothing is close enough the dialog says so. Notes are never searched or shown there, papers already in the citation are not repeated, and a locator in the sentence ("chapter 5") is not put in the citation for a paper picked from the section. On by default; turn it off under **Settings → ZotSeek → Search Settings**. In English and Chinese (zh-CN).
- On 70 sentences with one citation each, searched in a library of 2,601 papers, the paper actually cited was in the first 5 results for 36 and in the first 8 for 39. Other suitable papers count as misses in these figures. Of 30 sentences on subjects the library does not cover, 28 showed nothing. Of 51 terms of two or three words that Zotero's search did not match, 42 found papers; 25 pairs of surnames cited in those papers and 10 terms on other subjects found nothing.

### Changed
- New icon: a Z whose diagonal is the handle of a magnifier, with a dot in the lens. The old one was drawn for large sizes and blurred into a smudge in the toolbar. The toolbar, PDF reader and Tools menu version now takes its line colour from Zotero's theme, so it stays readable in dark mode.
- The index now stays in memory until something changes it. It used to be read again on the first search more than five minutes after it was loaded.
- Loading it is faster and takes much less memory. On a Mac with Apple Silicon and a library of 2,601 papers (about 150,000 passages): loading went from 5.3 s to 1.0 s, the first search after starting Zotero from 5.7 s to 1.5 s, and the peak memory above rest for that search, model included, from 6.1 GB to 1.6 GB. The top 20 results were the same.

### Fixed
- With a library indexed under more than one embedding model, the passage shown for a result could come from another model's index. Passages now come from the active model everywhere: the search dialog, Find Similar, the MCP server and the REST API.
- Leaving a group no longer leaves the search dialog holding that group's local item ids. The group's passages stay in the index and are found again after rejoining.

### Technical
- Tested on macOS: the citation dialog on Zotero 11.0, 10.0.11, 9.0.6 and 8.0.5, and end to end on 11.0 in LibreOffice and Word for Mac (new citation, second citation, a paper added to an existing citation, bibliography). In Word, one citation was also added from Zotero's own button, on a library of 2,601 papers. In Google Docs (Chrome, Zotero Connector 5.0.218, Zotero 11.0): two citations, one from a sentence and one from a term, and the bibliography.
- Not tested: Word on Windows, and Windows and Linux in general.
- The dialog has no plugin API, so `src/ui/citation-dialog-hook.ts` overrides methods on the objects of each open dialog, after checking that every member it uses exists. See [docs/SEARCH_ARCHITECTURE.md](docs/SEARCH_ARCHITECTURE.md#related-passages-in-the-citation-dialog).
- The relevance floor is measured per embedding model on 20 fixed off-topic sentences and stored in the pref `zotseek.relevanceFloor`.
- The cache is loaded in pages of 50 papers without passage text or abstracts (`src/core/vector-decoder.ts`, `src/core/embedding-cache.ts`). Every write to the index invalidates it, including for the copies held by other windows.
- `SearchOptions` gains `candidateFilter`, and `SearchEngine` gains `bestSimilarity()` and `countPapers()`.
- `icon-toolbar.svg` uses `context-fill`, which only resolves for SVGs loaded as images; `inlineThemeColor()` swaps it for `currentColor` in the copy inlined in the reader. The library button sets its own `fill`, because Zotero's rule for it sits on the id of the button ours is cloned from. The PNGs are rendered from `docs/images/icon.svg`.

---

## [1.23.1] - 2026-12-24

### Fixed
- Zotero 11: ZotSeek's context menus were missing for the whole session when Zotero had been closed with a PDF or note tab in front, and in any window without a library tab when ZotSeek was installed, updated or enabled. They are now added to every main window.

### Changed
- README: Zotero 11 is listed as supported. This version was tested on the final 11.0 and on 10.0.11.

### Technical
- Zotero 11.0 calls `onMainWindowLoad` once per window, before any library view exists, and creates no library view for a session restored on a reader tab. Startup skipped windows without a library view and nothing reported them again. `isMainWindowReady()` replaces that check, and the new `onLibraryViewLoad` hook replaces the tab notifier that added the toolbar button to later library tabs.
- The settings pane has no inline event handlers left (`content/preferences-pane.js`), ahead of the Content Security Policy Zotero plans to turn on for `chrome:` documents. A test keeps inline scripts and handlers out of `content/`.

---

## [1.23.0] - 2026-12-19

Stable release of Verify and Repair Index, the partial-write fix and the references fix introduced in 1.23.0-beta.1 (detailed below), which also carries the MCP fix from 1.22.9. No changes since the beta: it ran for 17 days and 988 downloads without a reported problem.

---

## [1.23.0-beta.1] - 2026-12-02

### Added
- **Verify and Repair Index**, in the ZotSeek submenu: re-reads every item indexed with the current embedding model and rewrites only the items whose index no longer matches what it reads now: passages that failed to embed in earlier versions (#53), note chunks written before 1.22.0 that open the parent item instead of the note (#52), and items chunked before the references fix below (#68). Each item is read the way it was indexed (its own Abstract or Full Document mode, its notes only if it already had them), so the pass never switches modes or turns note indexing on or off for an item. An item whose PDF or snapshot file is not on this computer (a linked file on a disconnected drive, a file not downloaded yet) is kept as it is. Unchanged items are not rewritten, and unchanged passages reuse their embeddings. Pause, cancel and resume after a crash work as they do for Update Entire Library. On the maintainer's library (2,601 items, 2,041 in Full Document mode, indexed with 1.22.x) it took 1 h 44 min and repaired 2,150 items: 2,018 with changed text, 1,825 with a different passage count, 289 with note links missing (an item can have several reasons).
- After updating, ZotSeek asks once per embedding model whether to run the repair now. **Later** leaves it in the menu. A model indexed from nothing by this version is never asked.

### Fixed
- An item with a passage that failed to embed is no longer recorded as fully indexed (#53). It used to be written with the content hash of its whole text, so every later run skipped it and the missing passages were never retried. Now an item indexed for the first time keeps the passages that did embed and is retried on the next run; an item that was already indexed keeps its previous passages until a retry succeeds. An empty result from the embedding model now counts as a failure; it used to drop the passage silently. The progress window says the affected items will be retried.
- With automatic indexing on, items added or edited while an indexing run is in progress are now indexed when the run ends. They used to be dropped, so they waited for their next edit or for Update Index.
- Full Document indexing no longer skips body text that merely contains a citation, a DOI, a volume number or a numbered list, and no longer misses reference lists (#68). The references header was never recognised in the text Zotero extracts from PDFs, because each page arrives with one paragraph per line and the header was merged into the paragraphs around it. So reference lists were filtered only by citation patterns, which also ran on every body paragraph and dropped it whole for a single "(2021).". When the header was recognised, every page after it was skipped, appendices included. Now the header is found on the raw lines, in English, French, Portuguese, Spanish and German. After it only reference entries are skipped, and every later page is still read. Before it only numbered entries of a reference list printed without a header are skipped. Measured on 100 random PDFs: body text skipped went from 5.5% to 0.3%, and text after the references indexed in articles from 39.6% to 25.6% (what remains includes appendices and author notes).

### Technical
- References detection lives in `src/utils/references.ts`; `chunkDocumentWithPagesEx` replaces the cutoff with a references region. Paragraph text is unchanged except the one paragraph that holds the header, so the content hash and embedding reuse only see the text the filter now keeps or drops.
- Items indexed before this change keep their old chunks until they are re-extracted; Verify and Repair Index (above) does that for the whole index.
- Partial-write rule and repair decisions are pure functions in `src/core/index-integrity.ts` (`planBatchWrites`, `repairReasons`, `inferIndexedMode`, `decideRepairOffer`), unit-tested in Node. The three write paths share `buildBatchWrite()`; `putBatch` gains `skipItemModelsFor`; the store gains `getItemChunkProfile`, `listIndexedIdentities` and `countIndexedItems`. `reindexForActiveModel` now replaces an item's chunks for the model, so a retry after a partial write leaves no stale rows.
- New prefs `zotseek.repair.done` and `zotseek.repair.offered` (JSON maps `modelId → REPAIR_VERSION`); a `repair` bulk scope makes the pass resumable.
- `VectorStoreSQLite.init()` shares one in-flight attempt between concurrent callers; a failed attempt is not cached. Two concurrent attempts each ran `ATTACH`, and the second failed with "database zotseek is already in use": the startup repair offer hit this on every start while the item column was opening the store.

## [1.22.9] - 2026-12-02

### Fixed
- Cursor can connect to ZotSeek's MCP server again. After connecting, an MCP client may ask the server for a stream of server-initiated messages, which ZotSeek does not offer. The MCP specification says the server then answers 405 Method Not Allowed, and the official MCP client library treats that answer as "no stream" and carries on. Zotero answered 400 Bad Request on ZotSeek's behalf instead, which the library reports as a failed stream and Cursor treated as a failed connection (#71). Claude Code was not affected.

### Technical
- The MCP endpoint lists `GET` and `DELETE` in `supportedMethods` and answers both with `405` and `Allow: POST`. Zotero's server answers `400 Endpoint does not support method` itself, before `init` runs, for any method missing from that list. Zotero's table of reason phrases has no 405, so the status line reads `405 undefined`, as it already did for `202`; clients read the code. Verified on Zotero 10.0.9 with `curl` and with the MCP TypeScript SDK 1.27.1 client, which connects, lists the tools and calls one without reporting an error.

## [1.22.8] - 2026-11-28

### Changed
- ZotSeek now declares itself compatible with Zotero 11 (`strict_max_version` is `11.*`). Zotero 11 reached feature freeze on 2026-11-27 and is still in beta; this version was tested on 11.0-beta.6 and on Zotero 10.0.9. A stable Zotero build disables a plugin whose declared maximum is below its own version, so without this change ZotSeek would have been switched off on the day Zotero 11 is released. Nothing changes on Zotero 8, 9 or 10.
- The plugin's main script is now loaded in the way Firefox 153, the platform under Zotero 11, requires for a script that comes from a plugin's own files. The Zotero 11 betas still accept the older call through a setting that Zotero has said it will turn off; with that setting off, ZotSeek would not have started at all.

### Fixed
- Opening a search result that has a page, or one found through an annotation, now leaves the PDF in front. The reader opened and Zotero then switched back to the library tab, so the PDF was open but hidden behind the library. ZotSeek asked Zotero to select the item in the library and opened the reader without waiting for the selection to finish, and Zotero ends a selection by bringing the library tab forward.

### Technical
- `bootstrap.js` calls `Services.scriptloader.loadSubScriptWithOptions(url, { target, allowUnsafeURL: true })` instead of `loadSubScript()`. Verified on 11.0-beta.6 with `security.allow_unsafe_subscript_loads` set to false: `loadSubScript()` throws "Trying to load untrusted URI", the new call loads. Firefox 140 (Zotero 8 to 10) ignores the extra option.
- `zoteroAPI.selectItem()` and `selectItems()` return a promise, and the search dialog awaits it before it opens the reader.
- `GET /zotseek/open?target=select` no longer calls `Zotero_Tabs.select('zotero-pane')`. `ZoteroPane.selectItems()` brings the library tab forward itself in Zotero 8 to 11, and in Zotero 11 a library tab has that id only by default.
- Removed `checked="false"` from three checkboxes in the settings pane. On Firefox 153 a boolean XUL attribute counts by presence, so the value `"false"` means checked. The checkboxes are set from the preferences when the pane loads, so nothing was visibly wrong.
- Removed dead code: the first search dialog (`src/ui/search-dialog.ts`, `content/searchDialog.xhtml`), imported but never opened, whose inline script Zotero 11 is going to stop running, and `src/utils/progress-toolkit.ts`, which nothing imported.
- `test/zotero-11-compat.test.ts` pins the loader call, the absence of boolean attributes written as `"false"` and the absence of the `'zotero-pane'` tab id in the source.

## [1.22.7] - 2026-11-15

### Fixed
- ZotSeek's entries in the item and collection context menus, its toolbar button and the name of its entry in the Tools menu now appear in every Zotero window. They were added once, when Zotero started, to the window open at that moment, so on macOS a main window that was closed and reopened from the Dock while Zotero kept running came back without them, and the Tools entry with no name, until Zotero was restarted. Zotero 11, currently in beta, lets you open several windows and several library tabs; each window now gets the menus and each library tab its own toolbar button (#70). The ZotSeek column is also kept up to date in every window, where it used to fill in only in the one used last and stay blank in the others until you scrolled. Indexing, search and the MCP server were not affected.
- Disabling, removing or updating ZotSeek no longer writes `ItemTreeColumnManager: Can't remove unknown option 'zotseek-index-status'` to Zotero's error console. ZotSeek asked Zotero to remove its column under the name it had registered it with, but Zotero stores a plugin's column under a name prefixed with the plugin's ID. The column was removed all the same, by Zotero's own cleanup once the plugin had shut down.

## [1.22.6] - 2026-10-08

### Fixed
- A search result found through the comment or highlighted text of an annotation now shows that annotation, and opening it takes you to the annotation in the PDF. Zotero's keyword search has always matched annotations, and Hybrid and Keyword search credited the match to the paper, but the result showed no excerpt in Keyword mode, and in Hybrid mode a passage of the paper chosen for being close in meaning to the query, often one without any of the words you typed. Annotation comments are not in ZotSeek's index, so for a phrase you wrote only in a comment no passage could contain it. The comment is now shown with the passage it comments on, the Section column reads **Annotation**, and Location gives the annotation's page. A passage from the paper that contains as many of your words is still preferred, because it is an equally true excerpt. Semantic search does not cover annotations; that is a separate request (#65). The MCP server reports these results with `textSource: "annotation"` and an `annotationKey`, and their `openPdf` link opens the reader on the annotation.
- The Location column and the result tooltip no longer show a paragraph number when the paragraph is not known. A missing paragraph used to be shown as ¶1.

## [1.22.5] - 2026-10-05

### Fixed
- Cases, statutes and emails no longer show as "Untitled" in search results and in Find Similar Documents. Zotero stores the name of these item types in a field of their own (Case Name, Name of Act, Subject) and presents it as the title, but ZotSeek read only the generic title field, which these types leave empty. Results now show the title exactly as the Zotero items list does, so a case appears with its reporter or court, as in "Donoghue v Stevenson (AC)". The Year column was empty for the same reason on cases, statutes and patents, whose date is Date Decided, Date Enacted or Issue Date, and is now filled in. Searching for a case name now gives the case the same title-match boost an article gets from its title. Cases, statutes and emails added to the library are now indexed automatically as well; auto-index had been skipping them for having no title.

  For items indexed before this version, the search window and Find Similar Documents show the correct title without any action, since they read it from Zotero. What was stored at indexing time still says "Untitled": the `find_similar` tool of the local MCP server returns that stored title, and the indexed text begins with it, because the title is written in front of every indexed passage and a search by meaning compares against that text. To index these items under their real names, select them (an Advanced Search for Item Type is Case finds every case), then choose **Remove from Index** and **Index Selected Items** from the ZotSeek menu.

## [1.22.4] - 2026-09-24

### Fixed
- Right-clicking a collection now shows a ZotSeek menu with **Index Current Collection**, **Update Entire Library** and **Search Library...**. The documentation has always said to index a collection this way, but the command only existed in the menu you get by right-clicking a paper, where it still indexed the collection selected on the left, so it could not be reached at all from a collection with no papers in it. The new menu appears only when collections are selected, not on libraries, feeds, saved searches or the trash. The paper menu keeps its ZotSeek submenu unchanged.

## [1.22.3] - 2026-09-22

### Fixed
- Chinese and Japanese text is no longer dropped from the index. The token estimate that decides whether a passage is worth indexing counted words separated by spaces, and CJK prose has none, so a 1,500-character Chinese paragraph counted as two tokens, fell under the minimum for a passage and was skipped, with the item still recorded as fully indexed. How much survived depended on the PDF: a text layer that happens to carry spaces at line breaks or around punctuation kept most of the page, one that does not kept nothing but the lines with digits or Latin words in them. Measured on the sample from the report, a page kept 309 of 534 characters in one layout and 0 in the other; it now keeps all of them in both. Sentence splitting also recognises `。`, `！` and `？` now, so a long CJK passage is divided at sentence ends instead of being cut at a fixed length. Items indexed before this version keep what they have; re-index them if you know a document was affected. A 1.22.3-beta.1 pre-release carried a menu action to find and repair such items, dropped from this release after the reporter's own measurement of a 530-item Chinese library found no item that needed it.

- Permanently deleting an item now removes its entry from the index. Sending an item to the trash always did, but an item erased outright (a permanent delete without passing through the trash, or a group library item removed by sync) is gone by the time ZotSeek is told, so its identity could no longer be read off it and the lookup that ran instead found nothing. Zotero passes the identity along with the deletion, and ZotSeek now reads it from there.

## [1.22.2] - 2026-09-21

### Fixed
- Indexing no longer fails on a document whose text has no sentence punctuation in it. Splitting a long passage into sentences used a pattern that, on text holding no `.`, `!` or `?`, slowed down sharply with length and, past roughly fifty thousand such characters, ran out of room and failed outright. That was the error behind the aborted indexing runs in 1.22.0: the item that triggered it was a hundred-thousand-character source code file saved from the web. Source code, data tables lifted out of PDFs, log files and poorly recognised scans all have that shape, and so does Chinese and Japanese text, whose sentences end in different characters than the ones being looked for.

- Text after the last full stop in a long passage is no longer discarded. Splitting a passage into sentences kept only the parts that ended in `.`, `!` or `?`, so whatever trailed the final one was dropped. In ordinary prose that costs a few characters, measured at 0.15% of an affected passage across a sample of real PDFs. Where the punctuation all sits near the beginning, it costs everything: ninety thousand characters preceded by a single full stop were indexed as eleven. A leading full stop is no longer swallowed either. Documents affected by this need re-indexing to pick up the missing text.

- A passage with no sentence boundaries is now indexed in full instead of being cut off after the first few thousand characters. Everything past that point was discarded, nothing recorded that it had happened, and the item was still marked as fully indexed, so no later run ever went back for it. On the file above, a quarter of the text reached the index and the rest was lost; it is now indexed completely. Documents affected by this need re-indexing to pick up the missing text.

## [1.22.1] - 2026-09-21

### Fixed
- One item that cannot be read no longer aborts the whole indexing run. A single unreadable item ended the run with a dialog reading "Indexing failed: console is not defined", which named neither the item nor the real error, and every retry stopped at the same place, leaving the rest of the library permanently unindexed. The safety net that was supposed to skip that item and carry on was itself the thing that failed: it tried to write the error's stack trace to a console, which does not exist where the plugin runs, and the resulting error escaped the very handler meant to contain it. Extraction now costs one item when it fails, the way generating embeddings already did, and the real error and its stack reach the debug log intact.

- Restricting a keyword search to a collection now finds text inside PDFs and notes. Zotero returns such a match as the attachment or the note it was found in, and neither of those is in a collection, only the paper they belong to is, so the collection filter discarded the match before ZotSeek could credit it to that paper. Searching within a collection therefore only ever matched item metadata, and a phrase from a paper's own text, or from a note on it, returned nothing. Subcollections are now included as well, matching how indexing a collection has worked since 1.20.0. Nothing in ZotSeek's own windows scopes a search to a collection yet, so this corrects the behaviour for anything built on ZotSeek's search API rather than something visible in the search window today.

- Indexing failures now say which item failed. The message identified the item by its internal database number, which does not appear anywhere in Zotero's interface and is not the same number on another computer. Failures now name the item by title and by the identifier ZotSeek stores, and the progress window reports how many items could not be read at the end of a run instead of counting them silently as having no content.

## [1.22.0] - 2026-09-20

### Added
- A search history in the search window. Clicking the search field while it is empty, or pressing the Down arrow, lists the last 10 queries that actually ran, newest first; picking one puts it back in the box and runs it. The list never appears over text you are editing, and it never appears just because the field received focus, only on that deliberate gesture. Re-running a query moves it to the top rather than listing it twice, and text you typed but never searched never enters the list. Only the query text is stored, in a preference, so the list survives a restart. "Clear search history" in the same dropdown forgets all of it, and the list does not immediately reappear once it is empty.
- Optional indexing of child notes, so notes are searchable alongside abstracts and full text. Off by default. Enabling it applies to items indexed from then on and does not change what is already in the index; turning it back off stops new note text from going in but does not remove note text already indexed, which needs those items re-indexed from scratch.
- "Add Note Text to Existing Items", in the ZotSeek submenu of the item context menu, adds note text to items that are already in the index. Update Library Index skips anything already indexed, so this is the only way to apply note indexing to a library that was indexed before the setting was switched on. It follows the Index scope setting, reuses the existing embeddings so only note text is sent to the model, and can be paused, cancelled and resumed after an interrupted run like any other bulk indexing.

### Fixed
- Keyword search now finds text inside PDFs and notes, not just item metadata. Until now the keyword half of hybrid search asked Zotero for matches and then threw away every match that came from an attachment or a note, because it wanted papers back rather than files and notes. Those are exactly the items Zotero returns when the matching words are in a PDF's body or in a note, so the match was discarded instead of being credited to the paper it belonged to, and the search quietly behaved as if it only knew titles, creators, years and tags. Searching a sentence you remember from a paper, or a phrase you wrote in your own note, returned nothing. Each match is now attributed to the paper it belongs to, and a paper matched by several of its attachments appears once rather than once per file. Semantic search was never affected, and no re-indexing is needed.

- A keyword match now shows the passage that actually contains what you typed, instead of the passage that happens to be closest in meaning. A keyword hit arrives from Zotero without an excerpt, and ZotSeek picked one by comparing the paper's passages against the meaning of the query, which for a literal string such as a conference acronym is close to guessing. Searching "RCIS 2025" showed a Methods passage and claimed the match was on page 6 of the PDF, while the string exists only in a note on that item: a location the words are not on, stated with confidence. Passages containing the words you searched for are now preferred, and how closely a passage matches the meaning only decides between passages that contain the same words. Where nothing in the paper contains the words, the old behaviour is unchanged.

- Clicking the toolbar button while the search window is already open now brings that window to the front. It used to be left behind the main Zotero window, so the click appeared to do nothing at all.

- Note text written as a bulleted or numbered list keeps its short lines. Long notes are split into several entries before indexing, and that split drops very short paragraphs; turning every list item into its own paragraph meant a note full of brief bullets could lose most of them. List items now stay together as one paragraph, as table rows already do.

### Changed
- The ZotSeek commands in the item context menu are now grouped under a single **ZotSeek** submenu instead of sitting loose among Zotero's own entries, where they had grown to seven lines. **Find Similar Documents** stays at the top level, because it acts on the item you right-clicked and is the one most often wanted. Several labels lost the word ZotSeek now that the submenu carries it, and the indexing commands were made to read consistently: Open ZotSeek is now **Search Library**, Index Selected for ZotSeek is **Index Selected Items**, Update Library Index is **Update Entire Library**, and Remove from ZotSeek Index is **Remove from Index**.
- The Min similarity setting no longer filters keyword matches. It now applies only to the semantic half of hybrid search, which is where a similarity score means something. Version 1.21.0 had extended it to the whole result set, on the reasoning that a keyword hit with no score was slipping past a filter everything else was held to. That turned out to judge keyword hits by the wrong evidence: a keyword hit exists because the words are literally in the item, while the score measures how close the item's overall meaning is to what you typed, and for a conference acronym, a grant number or a dataset name those are barely related. On a 15,000-item library with the setting at 70%, searching "RCIS 2025" returned nothing at all, even though an article's note contains exactly that string. Keyword matches are now always returned, and they still arrive with the score and the excerpt that 1.21.0 gave them, shown for information rather than used to exclude them. Ordinary searches for a topic or an idea are unchanged.
- With note indexing off, editing or trashing a note no longer queues its parent for a full re-index. The net change to the index was nil, so every user on the default setting was paying for PDF re-extraction, a model reload and a progress popup for nothing.
- Background re-indexing now skips items whose content has not changed since they were last indexed, instead of re-writing identical chunks.
- Background re-indexing refuses to overwrite a paper's indexed text when Full Document mode produces no document text but the item does have a PDF — the usual cause is an unreachable file, and the old behaviour silently replaced the whole paper with a single summary chunk while still showing it as fully indexed.
- An item trashed while a note edit was waiting out its quiet period is no longer re-indexed, which used to leave it searchable from the trash.
- Note search results no longer show a page number or open the PDF at one. Notes have no pages, and the number shown was estimated from position in the note's own text.
- Opening a note search result now selects the note that matched, instead of its parent item. If the note has been deleted since it was indexed, the item is selected as before.
- Each of an item's notes is now indexed on its own. Notes used to be run together before being split, so two unrelated notes could share one entry in the index and a search for a phrase from either of them could miss the item entirely. Editing one note also used to re-process every note on the item.
- Note text taken from tables keeps its cell boundaries instead of running the cells together.
- The note re-index delay control is now dimmed together with the auto-index delay when automatic indexing is off, since it has no effect without it.

### Technical
- Re-indexing now reuses stored embeddings for chunks whose text is unchanged, so editing a note no longer re-embeds the whole item.
- The auto-index path replaces an item's chunks inside the same database transaction that writes the new ones. An interrupted run can no longer leave items with their old chunks deleted and no new ones written.
- Background re-indexing no longer tears down and reloads the embedding model when it is already loaded, and never while a search is running.
- One unreadable child note no longer makes its whole parent item unindexable.
- Database schema bumped to v10: `chunks` gains a nullable `note_key` column recording which child note a note chunk came from, stored as the note's portable Zotero key so the database stays copyable between machines. The migration adds the column and nothing else — no backup file and no back-fill, since existing rows keeping `NULL` is what they mean. Note chunks written before the bump keep opening their parent item until their items are re-indexed.
- The per-item chunk ceiling now applies across all of an item's notes together, not once per note, so an item with several notes cannot multiply its own budget.

## [1.21.2] - 2026-09-01

### Fixed
- Indexing progress windows no longer pollute each other (#49). Starting a new
  indexing run while a previous run's popup was still on screen made the new run
  adopt the old window: it resized it, re-anchored it, and injected an extra
  pair of pause/cancel buttons into it on every run. The duplicated buttons did
  nothing when clicked, or worse, silently cancelled the run actually in
  progress. Each run now positively identifies its own popup instead of
  guessing by window title.
- The progress popup now always closes after a completed run. Zotero cancels
  its close timer when the mouse touches the popup and re-arms it only after a
  fragile screen-coordinate check, which could leave the "Indexing completed
  successfully!" window on screen indefinitely. ZotSeek now schedules a backup
  close from the main window that cannot be cancelled by hovering.
- The pause/cancel buttons are removed from the popup once a run completes;
  they only apply while indexing is running.

## [1.21.1] - 2026-08-30

### Fixed
- On macOS, the indexing progress window now hides when the main Zotero window is
  minimized and reappears when it is restored (#14). Zotero 10 stopped the popup
  from floating over every application, but on macOS it still lingered on screen
  after minimizing Zotero, because Firefox's Cocoa widget ignores the `dependent`
  window feature for top-level windows. ZotSeek now mirrors the main window's
  minimize/restore onto the popup itself.

### Technical
- `npm run dev:status` now detects a stale plugin registration, the condition
  that silently replaces a dev proxy install with the published XPI. Zotero
  records the version it first read for a proxy install and never refreshes it on
  rebuild, so once a release overtakes that number the background update check
  installs the released XPI on top of the proxy, with no prompt, and rebuilt code
  stops taking effect. Developer tooling only; nothing in the plugin changed.

## [1.21.0] - 2026-08-27

Hybrid search returns results from two engines, and only one of them produced a
number. This release makes both legs comparable.

### Fixed
- `minSimilarity` now filters the whole of a hybrid search, not just its semantic
  half. Results found only by the keyword engine used to arrive with no similarity
  at all, so no threshold could ever exclude them: raising the setting removed the
  semantically-grounded results and kept the rest, which is the opposite of what it
  promises. Those results are now matched against the item's own chunks first, so
  every indexed hit carries a real score and the threshold applies uniformly. Items
  that ZotSeek has never indexed cannot be scored and stay exempt, so metadata
  matches are not silently dropped.
- Keyword-only hits now carry the matched passage, its page and its section, so they
  show a snippet in the search dialog and give an AI agent something to quote through
  the MCP/REST server. Previously they had nothing citable, which on entity-like
  queries (an author surname, an acronym) could be most of the result set.
- Automatic idle compaction no longer runs while a search is in flight. Compaction
  detaches and moves `zotseek.sqlite`, and the guard covered bulk indexing only.
  Zotero's idle maintenance needs 300 seconds without user input, so someone
  searching in the dialog was never at risk, but an agent searching through the
  MCP/REST server while the user is away from the machine was: the search could
  fail once with a database error. No data was ever at risk, since compaction is
  atomic and the database re-attaches itself.

### Added
- Hybrid search results served over the MCP/REST endpoints now carry
  `semanticScore` and `keywordScore` alongside the fused `score`. The fused value
  is a rank-fusion number that only orders one result set, so a client running
  several query variations and pooling the results had nothing comparable to rank
  on, and a rank-1 hit from a weak query looked as authoritative as one from a
  good query. Either field is `null` when that engine did not find the item.

### Technical
- The query is embedded once per hybrid search and shared between the semantic leg
  and the new back-fill, rather than twice. On a server-backed model that is one HTTP
  round trip saved per search.
- New `src/core/keyword-backfill.ts` holds the scoring and threshold logic as pure
  functions, unit-tested in Node; `SearchEngine` gained `embedQueryNormalized()`,
  `scoreItems()` and `fetchChunkTexts()`, and its candidate loading moved into a
  reusable `loadCandidateEmbeddings()`.

## [1.20.0] - 2026-08-21

Zotero 10 does more of its own database maintenance than earlier versions, and
exposes hooks so plugins can take part. This release uses both, and finishes the
multi-collection support that Zotero 10 made possible.

### Added
- Experimental WebGPU support for the embedding worker, ahead of Zotero 11
  (Firefox 153), the first Zotero whose runtime exposes WebGPU. Opt-in via the
  hidden `zotseek.webgpu.enabled` preference and off by default: measured on
  Zotero 11 dev builds, Firefox's current WebGPU is still slower than ZotSeek's
  multithreaded WASM engine for this workload, and the GPU path needs fp16
  model weights (`onnx/model_fp16.onnx`) that are not bundled. With the pref on
  and fp16 weights present the model loads on the GPU; in every other case the
  worker falls back to the WASM engine with a log line explaining why.
- Selecting several collections and choosing "Index Collection" now indexes all of
  them, not just the first. Items appearing in more than one selected collection are
  indexed once. Requires Zotero 10, which introduced multi-collection selection.
- The ZotSeek database is now compacted automatically while Zotero is idle, reclaiming
  the space that re-indexing, model switches and orphan purges leave behind. Runs only
  when there is at least 10 MB to reclaim and no indexing is in progress. A new
  "Compact automatically when Zotero is idle" setting under Integrations & Maintenance
  turns it off; the manual Compact Database button is unchanged. Requires Zotero 10.

### Fixed
- The embedding worker now uses all CPU cores. A build-time polyfill meant for
  the main-thread sandbox also ran at the top of the worker bundle, where its
  `var navigator` declaration shadowed the worker's real `navigator` object -
  pinning WASM threading to a hardcoded 4 threads (instead of the machine's
  actual core count) and hiding `navigator.gpu` from WebGPU detection. The
  polyfill now augments `globalThis` without shadowing native globals.
- The ZotSeek database is re-attached as soon as Zotero recycles its database
  connection, rather than after the first query that fails because of it. Recycling
  happens on several paths, including Zotero 10's periodic database vacuum, and each
  one drops attached databases and made indexing fail part-way through on large
  libraries. On Zotero 8 and 9 the previous recovery-on-demand behaviour is unchanged.
- Indexing a collection now includes its subcollections. The crash-resume path always
  did, so resuming an interrupted run used to index a different set of items than the
  run that was interrupted.
- Indexing a collection now honours the "Exclude books from indexing" preference, which
  it previously ignored even though Index Library and automatic indexing both applied it.
- Selecting a downloaded embedding model whose files are missing now fails immediately
  with a message naming the model, its download size and where to install it, instead of
  reporting a Transformers.js internal error about a `resource://` URL. Nothing checked
  before starting the worker, because the download is only ever triggered from the
  settings pane.
- The worker initialization timeout now names the model, its size and whether it is
  bundled or downloaded, so a report of that error can be diagnosed without asking for
  a debug log first.
- Downloadable embedding models are now stored next to Zotero's profile rather than in
  the Zotero data folder. The data folder is the one people relocate to a NAS or a synced
  folder, and reading model weights from a network share stalls indexing outright, which
  showed up as "Worker initialization timeout" (#24). Models downloaded by earlier
  versions keep working where they are; if your data folder is on network storage,
  removing and re-downloading a model moves it somewhere local.
- Downloaded models are reached through a `resource://` folder mapping registered once
  at startup. If that registration fails, every downloaded model becomes unloadable
  while the built-in one keeps working, and previously nothing said so. The mapping is
  now verified rather than assumed, re-registered automatically when it is missing, and
  reported at error level at startup and with a distinct message at load time that does
  not send users off to re-download files they already have.

### Technical
- `npm test` runs unit tests for the modules that do not depend on Zotero
  (`chunker.ts`, `model-registry.ts`, `collection-items.ts`, and the
  `isAllowedOrigin` guard). esbuild bundles each test to CommonJS and Node's
  built-in runner executes them, so no test framework or new dependency is
  involved. Modules that need the Zotero runtime stay with the in-Zotero
  self-test harness.
- `npm run typecheck` fails on type errors that are not in
  `scripts/typecheck-baseline.json`, comparing by error signature rather than by
  count so that line-shifting edits do not produce false failures. esbuild
  strips types without checking them, so the build alone never catches these.
- `npm run dev:install` and `npm run dev:status` set up and diagnose the
  development proxy-file install. An installed XPI silently overrides the proxy
  file, and `dev:status` now names that as the cause instead of leaving a
  rebuild looking like it had no effect. The plugin also logs at startup whether
  it loaded from a directory or from a packaged XPI.
- `npm run check:versions` verifies that `package.json`, `manifest.json` and
  `update.json` agree on the version and the Zotero compatibility range, and
  that `update_link` names the asset a release actually uploads. Each of these
  mismatches only fails after a release, on a user's machine.
- A GitHub Actions workflow runs those checks plus the build on pull requests
  and on pushes to `main`. It never publishes, tags, or creates releases.
- Enabling the `zotseek.devMode` preference now also turns on Zotero's debug
  capture, which the self-test harness output depends on.

---

## [1.19.0] - 2026-08-12

Stable release of the local inference server support introduced in 1.19.0-beta.1
(detailed below), plus Zotero 10 compatibility.

### Added
- Zotero 10 support: `strict_max_version` raised to `10.0.*`. Without this, ZotSeek
  is disabled as incompatible as soon as Zotero 10 is installed.

### Fixed
- Indexing a collection no longer fails on Zotero 10. That release removed
  `ZoteroPane.getSelectedCollection()` in favour of `getSelectedCollections()` for
  multi-collection selection, and the old name now throws. ZotSeek uses the new API
  when available and falls back on Zotero 8/9. When several collections are selected,
  the first one is indexed.

### Technical
- The release script now reads `strict_min_version` and `strict_max_version` from
  `manifest.json` when generating `update.json` instead of hardcoding them, so the
  two manifests can no longer drift apart.

---

## [1.19.0-beta.1] - 2026-07-24

### Added
- Local inference server support: use an embedding model served by LM Studio, Ollama,
  llama.cpp or vLLM on the same machine (OpenAI-compatible /v1/embeddings, localhost only).
  Configure under Settings → Local inference server. (#42)

### Changed
- Reorganized the settings pane into five collapsible groups (Status, Models, Indexing,
  Search, Integrations and Maintenance) with aligned layouts for the model list and the
  local inference server fields. Groups auto-expand while the settings search is active.

### Technical
- New `ServerEmbeddingClient` with request-time loopback validation, bounded retry
  (2s/5s/15s) and batched requests (32 chunks per call).
- Server models are stored in the `zotseek.serverModels` pref and index under a
  `server:`-namespaced model_id (own vector space; one-time index per model).
- Indexing paths unified behind a shared `embedChunks()` helper; a dead server stops
  the run cleanly and Update Index resumes where it left off.

---

## [1.18.0] - 2026-07-17

### Added
- **Group library indexing (opt-in)** (#41) — a new **Index scope** setting in **Settings → ZotSeek → Auto-Indexing** chooses which libraries ZotSeek covers: **My Library** (default) or **All libraries** (personal + groups). The scope governs both the bulk **Update Index** action and background auto-indexing. Group items already appear in search results once indexed, with correct deep links into the group library. Contributed by @wjma-phy (#40).
- `library_key` parameter on the MCP `search` tool and `libraryKey` on `GET /zotseek/search` — limit a search to the personal library (`user`) or a single group (`group:<groupID>`); omit to search everything indexed. Brings `search` to parity with `find_similar`, which already accepted `library_key`.

### Changed
- **Auto-indexing now respects the index scope** — previously auto-index processed new items from *any* library (group items included) while the bulk Update Index action covered only My Library. Both paths now follow the Index scope setting, so the default behavior is consistently My Library only. If you relied on group items being auto-indexed, set Index scope to **All libraries**.
- The Update Index confirmation dialog now states which scope it will index ("your personal library" vs "all your libraries").

### Technical
- New `zotseek.indexScope` preference (`"user"` default | `"all"`), read by both `onIndexLibrary()` (bulk) and `AutoIndexManager.shouldProcess()`.
- `ZoteroAPI.getAllLibraries()` / `getAllLibraryItems()` enumerate user + group libraries (feeds excluded); `getCollectionItems()` accepts an optional `libraryId` so collection indexing works in group libraries (fixes bulk-resume in group collections).
- REST/MCP `library_key` resolution validates unknown groups: `group:<id>` for a group Zotero doesn't have returns an explicit error instead of silently searching nothing.

---

## [1.17.0] - 2026-07-11

### Added
- **Selectable local embedding models** (#37) - Choose between four curated models in **Settings → ZotSeek → Embedding Model**. The bundled default (`nomic-embed-text-v1.5`, English, 768 dims) is joined by three on-demand multilingual models: `paraphrase-multilingual-MiniLM-L12-v2` (384 dims, small/fast, ~135 MB), `multilingual-e5-base` (768 dims, balanced, ~110 MB), and `bge-m3` (1024 dims, highest quality, ~570 MB). Non-bundled models download once from Hugging Face to the Zotero profile directory; nothing from your library ever leaves your machine.
- **Per-model embedding retention and background re-index on switch** - Switching models keeps embeddings from all previously used models. Items indexed with the new model are available immediately; items not yet covered are re-indexed in the background. Switching back to a previous model is instant.
- **Manage downloaded models panel** - A new panel in Settings shows per-model index statistics (items, chunks, and embedding storage) and allows deleting models you no longer need (deletes model files and removes that model's embeddings from the database). The built-in model and the currently active model cannot be removed; each shows an inline reason ("Built-in" / "Active") with a tooltip, and a caption in the panel explains the rule.
- **Coverage indicator and "Index remaining" button** - The Embedding Model settings page now shows "N of M items searchable with the active model." When coverage is incomplete, an **Index remaining N** button triggers a background re-index for the missing items. The button shows "Indexing in the background..." and stays disabled while a run is in progress. There are now three model-aware ways to index the library, all preserving other models' embeddings: (1) the prompt on model switch, (2) the Index remaining button, (3) the existing toolbar/right-click "Index Library" action, which now backfills items missing coverage for the active model instead of reporting "already indexed."

### Technical
- **Schema v9** - `chunks` table primary key extended to `(item_pk, chunk_index, model_id)` to support per-model embedding storage for the same chunk. New `item_models` table records per-(item, model) indexing status (`item_pk`, `model_id`, `indexed_at`, `content_hash`, `was_truncated`, `pages_indexed`, `pages_total`), replacing the per-item status columns on `items` that were model-specific. Automatic migration from v8: existing rows are migrated to the active model's slot; pre-migration backup written to `zotseek.sqlite.v8.bak`. Search is partitioned by `model_id` - queries only compare against embeddings produced by the currently active model.
- New `src/core/model-registry.ts` - single source of truth for the curated model set. Each `ModelConfig` specifies dimensions, pooling strategy (`mean`/`cls`), instruction prefixes for queries vs documents, ONNX file path, files to download, and whether the model is bundled.
- `EmbeddingPipeline.init()` reads the active model via `getActiveModel()` on every initialisation; `setActiveModelId()` persists the choice to `zotseek.embeddingModel`. Non-bundled model files are served via a `resource://zotseek-models/` alias pointing to the download directory; the bundled model loads from `chrome://zotseek/content/models/`.
- **Model-aware identity-keyed reads** - `isIndexedByIdentity()` checks coverage against `item_models` for the active `model_id`, so indexing skip logic (auto-index, manual index, "Index remaining") only treats an item as already indexed when its embeddings exist for the *active* model. Similarly, `getChunkByPk()` and `getItemChunksByIdentity()` (used by `find_similar` / "Find Related Documents") filter by `model_id`, so similarity comparisons always stay within the active model's vector space.

---

## [1.16.1] - 2026-06-11

### Fixed
- `mode=hybrid` over MCP/REST now returns the same ranking as the ZotSeek dialog: it honors the hybrid-search preferences, including automatic weight adjustment and the user's minimum-similarity setting. Previously it ran a fixed 50/50 fusion, producing a different order than the UI for the same query. Reported in #38.

### Added
- `min_similarity` parameter (0–1) on the MCP `search` tool and `minSimilarity` on `GET /zotseek/search`, defaulting to the user's ZotSeek preference.

---

## [1.16.0] - 2026-06-11

### Added
- **Local MCP server for AI agents (opt-in)** (#38) — ZotSeek now speaks the Model Context Protocol on Zotero's local HTTP server, so MCP clients like Claude Code can run semantic searches over your library with no extra software. Results include `zotero://` deep links that open papers (or the exact matched PDF page) directly in Zotero, plus `http://localhost` launcher variants for chat clients that only render `http(s)` links as clickable. Enable it in **Settings → ZotSeek → AI Agent Access**.
- **Native REST endpoints for scripts and CLI tools** (#32) — `GET /zotseek/search`, `GET /zotseek/similar`, and `GET /zotseek/stats` on `localhost:23119`, sharing the same read-only tool layer and result shapes as the MCP server.

### Technical
- New `src/server/` module: a shared read-only tool layer over the existing search engines (`http-tools.ts`), a stateless JSON-RPC 2.0 endpoint implementing the MCP Streamable HTTP transport (`mcp-endpoint.ts`), REST endpoints (`rest-endpoints.ts`), a link launcher (`open-endpoint.ts`) that performs select/open-PDF actions directly inside Zotero when `http://localhost:23119/zotseek/open` links are clicked (works even from embedded webviews that block `zotero://` handoff; prefetch-safe), and pref-observed registration on `Zotero.Server.Endpoints` gated by `zotseek.mcpServer.enabled` (`server-manager.ts`, default off, toggles live). Covered by a 21-scenario self-test suite. See [docs/MCP.md](docs/MCP.md).

---

## [1.15.1] - 2026-06-10

### Fixed
- **Indexing progress window drifts upward off-screen** (#14) — During long indexing runs, the progress popup crept upward with each checkpoint until it disappeared above the screen (reported on Windows, mechanism present on all platforms). Two interacting causes: checkpoint lines accumulated without limit, so Zotero's own bottom-anchored repositioning kept pushing the window's top edge higher, while ZotSeek's height clamp resized from the top edge and only ever corrected the position upward. Checkpoint history now rotates through at most 4 visible lines (newest first), and the window is deterministically re-anchored to the bottom of the main Zotero window on every update.

### Technical
- `StableProgressWindow.addCheckpointLine()` (`src/utils/stable-progress.ts`) caps created lines at `MAX_CHECKPOINT_LINES` (4) and rotates checkpoint texts through the existing lines instead of growing the popup. `ensureSize()` now always re-anchors the window bottom to `mainWindow` bottom (clamped to `screen.availTop`) instead of only moving up on overflow, and uses a ±2px tolerance on height/position comparisons so Windows display-scaling rounding can't trigger a resize/move on every update.
- `StableProgressWindow` is exposed as `Zotero.ZotSeek.StableProgressWindow` for runtime diagnostics via the dev console.

---

## [1.15.0] - 2026-06-04

### Added
- **Matched-passage preview on hover** (#36) — Hovering a search result now shows a floating tooltip with the actual text of the passage that matched your query, alongside its location (page & paragraph), section type, and match score. This makes it easy to judge relevance without opening each paper. In keyword and hybrid searches, the query terms are highlighted inside the snippet; the snippet is windowed around the first matched term so the relevant part is always visible.

### Changed
- **"By Section" results now show the match location** — The Location column (page & paragraph) is now populated in "By Section" mode, showing where the best-matching passage was found. Previously the location was only shown in "By Location" mode. You now get one diverse result per paper *and* the exact location of its strongest match, without the list being dominated by many passages from a single long paper.

### Technical
- The matched chunk's text is now surfaced to the UI. `SearchResult` and `HybridSearchResult` carry an optional `chunkText`, populated only for the visible top-K results: `SearchEngine.search()` batch-fetches the text for the matched chunks after slicing (`populateChunkText()` + new `VectorStoreSQLite.getChunkTexts()`), so `chunk_text` stays out of the in-memory embedding cache and RAM use is unaffected on large libraries. No schema change or re-indexing required (`chunk_text` was already stored).
- `SearchResultsTable` (`src/ui/results-table.ts`) renders the snippet as a custom floating tooltip. It uses `mousemove` delegation on the table container (resolving the row via the `zotseek-results-table-row-<index>` id that `VirtualizedTable` assigns), so it survives row-DOM recycling during scroll. The tooltip is hidden on scroll/re-render/clear and torn down on destroy. Snippet text and query terms are HTML-escaped before any `<mark>` wrapping. `search-dialog-vtable.ts` passes query terms via `setQueryTerms()` only for keyword/hybrid mode (no literal terms exist in pure-semantic search).
- `getRowData()` no longer gates the Location column on `granularity === 'location'`; it formats `pageNumber`/`paragraphIndex` whenever present (the MaxSim result already carries the best chunk's location), falling back to "—" for keyword-only matches or abstract-only indexing.

---

## [1.14.5] - 2026-06-01

### Fixed
- **Indexing fails part-way through on large libraries with `no such table: zotseek.items`** (#35) — The `zotseek.sqlite` database is ATTACHed to Zotero's main SQLite connection, an attachment that lives only as long as that connection. On a long indexing run (e.g. ~5,900 items) Zotero can recycle its connection mid-run (sync, lock recovery, or a backup), silently dropping the attachment while ZotSeek's internal `attached`/`initialized` flags stay true. Every subsequent query then failed with `no such table: zotseek.items`, so indexing stalled and flooded the Error Console. ZotSeek now verifies the attachment is still live before each operation and transparently re-attaches (recreating the schema if needed) when Zotero has dropped it, so indexing survives connection recycling.

### Technical
- `VectorStoreSQLite.ensureInit()` (`src/core/vector-store-sqlite.ts`) now checks `PRAGMA database_list` for the `zotseek` schema and calls a new `reattachAfterConnectionLoss()` when it's missing. The check is skipped inside a Zotero transaction (ATTACH/DETACH is illegal there, and `ensureInit()` always runs before a transaction opens). New helpers: `isAttachmentLive()` and `reattachAfterConnectionLoss()`.

---

## [1.14.4] - 2026-05-26

### Fixed
- **Item list scroll jumps to the selected row during indexing** (#34) — While ZotSeek's column repainted (as items got indexed or the cache hydrated), the list would snap your scroll position back to the selected item, making it hard to browse a large library while indexing ran. The column now repaints in place without disturbing scroll position.

### Technical
- `src/ui/item-tree-column.ts` replaces `refreshAndMaintainSelection()` with `tree.invalidate()` for column repaints: the former rebuilt the whole tree and snapped scroll to the selection, the latter only re-renders visible rows in place. Repaints are debounced over a 500ms window to coalesce the rapid updates during indexing/hydration, Zotero's `_rowCache` is cleared before `invalidate()` so `dataProvider` is re-called for visible rows, empty hydration batches skip the refresh, and the debounce timer is cleaned up on shutdown.

---

## [1.14.3] - 2026-05-25

### Fixed
- **Zotero crashes when indexing large collections** — Indexing could exhaust memory and crash Zotero after only a handful of papers, especially with small chunk sizes (which produce many chunks per paper). Each embedding left an ONNX Runtime tensor allocated in the worker's WASM heap; at ~100 chunks/paper this accumulated hundreds of MB within 3-5 papers. Tensors are now released after each embedding, so indexing stays within a stable memory budget regardless of collection size.

### Technical
- `src/worker/embedding-worker.ts` calls `output.dispose()` after `Array.from(output.data)` extracts the embedding (guarded with a `typeof === 'function'` check for compatibility). Any Transformers.js pipeline tensor must be disposed after use, or the WASM heap leaks ~3KB per embedding until the worker crashes.

---

## [1.14.2] - 2026-05-19

### Changed
- **Compact Database button now shows reclaimable space** (#33 follow-up) — the button label in Preferences > Database Stats updates dynamically to "Compact Database (reclaim 754 MB)" when SQLite is holding onto significant free pages, so it's obvious when compaction is worth running. After the v8 migration finished, SQLite kept the dropped v7 tables' space as internal free pages, causing the `zotseek.sqlite` file to roughly double in size on disk despite holding the same data. The Compact action (which uses `VACUUM INTO` to rewrite a fresh file) reclaims that space, but until now there was no visual cue that there was anything to reclaim. The hint hides below ~10 MB so it doesn't nag for trivial gains.

### Technical
- New `VectorStoreSQLite.getReclaimableBytes()` reads `PRAGMA zotseek.freelist_count * PRAGMA zotseek.page_size` — both O(1) header reads, no scanning.
- Exposed on `Zotero.ZotSeek.api.getReclaimableBytes` so preferences can poll it.
- `PreferencesManager.loadCompactionInfo()` runs on pane init alongside `loadHealthStats()`, formats the value (MB up to 1024, GB above), and overrides the button's Fluent label. After a successful compaction the info reloads so the hint disappears.

---

## [1.14.1] - 2026-05-18

### Fixed
- **v8 migration aborts on libraries with duplicate `item_key` rows** (#33) — Upgrading from 1.13.1 → 1.14.0 could fail with `UNIQUE constraint failed: items.library_key, items.item_key`, leaving the database stuck in a rollback loop: the UI showed 0 indexed papers, storage size errored, and every indexing attempt died with `SQLite init failed`. The v6/v7 schema allowed two rows in `items` with the same `item_key` (e.g. when a Zotero item had been deleted and re-added locally), but v8's `UNIQUE(library_key, item_key)` rejected the second INSERT. The migration now deduplicates rows by `(library_key, item_key)` before insertion: it keeps the canonical row (newest `indexed_at`) and remaps the collapsed duplicates' chunks to the canonical `item_pk`. No data is lost — chunks from collapsed duplicates are merged in on `chunk_index` slots the canonical didn't cover.

### Technical
- `migrateToV8` (`src/core/vector-store-sqlite.ts`) groups resolved rows by `(library_key, item_key)` before inserting into the new `items` table. Each group elects a canonical via `indexed_at DESC, item_id DESC`; non-canonical `item_id`s are still added to `_id_map` so their chunks survive. Chunk copy is split into two passes — canonical first (plain INSERT, no possible conflict), then non-canonical with `INSERT OR IGNORE` so the canonical's chunk always wins on `(item_pk, chunk_index)` collisions.
- Affected users with a stuck install can restore `zotseek.sqlite.v7.bak` (written automatically before the migration started) over `zotseek.sqlite` and re-upgrade.

---

## [1.14.0] - 2026-05-13

### Added
- **Cross-machine database portability** (#27) — `zotseek.sqlite` can now be copied between machines without re-indexing, even when local Zotero item IDs differ between installations. The plugin identifies items by Zotero's stable item keys (the same identifiers used by the Zotero web API), so embeddings survive the move. Migration runs automatically on first start; a pre-migration backup is written to `zotseek.sqlite.v7.bak`.
- **Resume interrupted indexing on startup** (#31) — If a previous "Index Library" or "Index Collection" run was interrupted by a crash, sleep, plugin reload, or Zotero quit, the next startup now asks "Resume indexing N items?" and continues exactly where it stopped. Explicit cancels do not re-prompt — only true interruptions do.
- **Indexing status column** (#30) — A new "ZotSeek" column in the item list shows whether each paper is fully indexed (`✓`), partially indexed (`◐`), out of date (`↻`), excluded (`⊘`), or not indexed (empty). The column appears automatically on first install; users can hide or move it like any other Zotero column.
- **Partial-content warning** (#30) — The indexing progress window now adds a summary line "⚠ Partial content: N item(s) hit the Max Chunks per Paper limit" whenever truncation happened, and the debug log gains one `[ZotSeek] ⚠ Truncated at chunk limit: "<title>" (<pages>/<total> pages)` line per affected paper.
- **Database Health panel** in Preferences showing the count of unresolved embeddings (items no longer present in the current Zotero library), with a Purge Orphans action to reclaim space.
- README section documenting how to copy `zotseek.sqlite` between machines.

### Changed
- **Smaller checkpoint batch** (#31) — Bulk-index checkpoint batch dropped from 25 items to 10. A cancel or crash mid-batch now loses at most ~10 items of extraction/embedding work instead of ~25.
- **Embedding worker auto-recovers** (#31) — If the embedding ChromeWorker dies mid-run (sleep/wake, OOM, parent process recycle), the next `embed()` call silently tears it down and re-initialises before retrying. Bounded by 2 recovery attempts per embed to avoid infinite loops on a permanently broken state.

### Technical
- **Schema v8** introduces stable cross-machine identity. The `items` table is keyed by autoincrement `item_pk` with `UNIQUE(library_key, item_key)`. `library_key` is `'user'` or `'group:<groupID>'`, both stable across all machines syncing the same library; `item_key` is Zotero's 8-character `Item.key`. The `chunks` table uses `item_pk` as its foreign key instead of local Zotero `itemID`.
- Schema v8 also carries the v7 per-item status columns introduced in this release: `was_truncated`, `pages_indexed`, `pages_total`. Both migration paths (v6→v7→v8 and v7→v8) are defensive — they detect schema state by introspecting `PRAGMA table_info`, not by reading `schema_version`.
- New `identity-resolver` module centralizes Zotero ID ↔ ZotSeek identity mapping.
- v7 → v8 migration resolves each row via its stored `item_key` and works uniformly whether running on the original machine or after a cross-machine copy.
- `src/utils/chunker.ts` exposes new `chunkDocumentEx` / `chunkDocumentWithPagesEx` returning `{chunks, wasTruncated, pagesIndexed, pagesTotal}`. Every `break` hit by the `maxChunks` ceiling now flags `wasTruncated`.
- New `VectorStoreSQLite.getIndexStatusByIdentity(identities)` API returns batched status with `(libraryKey, itemKey)` keying; the legacy `getIndexStatusMap(itemIds)` is preserved as an identity-resolving shim.
- `src/index.ts` persists the bulk-index scope (`zotseek.bulkIndex.pendingScope`) when starting a run of 25+ items and clears it on successful completion or explicit cancel. New `checkAndOfferResume()` runs at startup, rebuilds the candidate list, filters out items already indexed, and prompts via `Services.prompt.confirm` if any remain.
- `src/core/embedding-pipeline.ts` adds `recoverWorker()` and rewrites `embed()` as a retry loop that distinguishes worker-death (signalled by the `WORKER_DIED` error code rejected from any in-flight job inside `onerror`) from regular embedding failures.
- New module `src/ui/item-tree-column.ts` registers the column via `Zotero.ItemTreeManager.registerColumns`. Cell text is served from a per-item in-memory cache that is hydrated lazily in batches when the tree paints, and invalidated on every `putBatch`/`delete`. "Out of date" detection compares `item.dateModified > indexed_at` as a cheap proxy. First-run UX auto-shows the column once, guarded by `zotseek.indexStatusColumn.firstShown`.

---

## [1.13.1] - 2026-04-24

### Fixed
- **Preferences now actually apply to search** (#29) - "Results to show" and "Minimum similarity" were silently ignored by the search dialog, which always returned up to 50 results and filtered at 20% similarity regardless of user settings. Both prefs are now honored in the main search dialog (single-query and multi-query AND/OR) and in the Find Similar Documents dialog.

### Technical
- `src/ui/search-dialog-vtable.ts` reads `zotseek.topK` and `zotseek.minSimilarityPercent` on dialog open and passes them to the hybrid search engine. For multi-query searches, sub-queries still use a broad threshold (0.15) so AND intersections can form, and the user's threshold is applied to the final combined score.
- `src/ui/similar-documents-dialog.ts` passes the same prefs to `findSimilar()` instead of the hardcoded `topK: 20`.

---

## [1.13.0] - 2026-04-22

### Added
- **Save Results as Collection** (#28) - Export search results into a Zotero collection so the list survives closing the search dialog. Two entry points:
  - Footer button **"Save Results as Collection"** in both the main search dialog and the Find Similar Documents dialog. Exports every result in the current list.
  - Submenu entry **Add to Collection → New collection...** in the main search dialog. Exports only the right-clicked subset.
  - The modal pre-fills a suggested name (e.g. `ZotSeek: "llm" · 2026-04-21`) and shows a live status line (`N items → My Library`). New collections land at the target library's root; drag them into a subfolder from Zotero's sidebar if you want.
  - When a single result set spans multiple libraries (personal + group), a Library dropdown appears so you can pick which library receives the new collection. Items in other libraries are reported as skipped in the confirmation.

### Technical
- New shared module `src/ui/collection-export.ts` centralizes collection operations. The existing right-click "Add to Collection -> pick existing" flow and the new bulk/submenu flows all go through it (single source of truth).
- New modal dialog at `content/collectionExportDialog.xhtml` with its own esbuild bundle (`collection-export-dialog.js`).
- Localization via the project's sync `Localization` helper (`getString`). The DOMLocalization available as `document.l10n` is async at modal open time and its `formatValueSync` throws; the modal uses `getString` to avoid this.
- Fluent strings referenced via `data-l10n-id` use the `.attribute = value` form so Fluent sets the named attribute (`.title`, `.label`, `.value`) instead of wiping the element's children.

---

## [1.12.0] - 2026-04-11

### Changed
- **Dropped Zotero 7 support** — ZotSeek now requires Zotero 8 or newer. Users on Zotero 7 should upgrade to Zotero 8+, or stay on ZotSeek v1.11.x. Zotero 7 (Firefox 115) was ~8-10x slower on WASM/SIMD, and removing the compatibility layer simplifies indexing and unlocks larger default chunks.
- **Zotero 9 compatibility** — `strict_max_version` bumped to `9.*` so the plugin loads on Zotero 9.0 (released 2026-04-10). Verified end-to-end on Zotero 9.0 / Firefox 140.9.0esr: plugin load, preferences pane, embedding worker, semantic search (~150ms), and clean shutdown.
- **Default `maxTokens` is now 2000** unconditionally (previously 800 on Zotero 7, 2000 on Zotero 8). Existing users keep their stored value; change it in Settings → ZotSeek if you want the new default.

### Technical
- Removed version-aware defaults in `src/index.ts`, `src/utils/chunker.ts`, `src/worker/embedding-worker.ts`, and `src/core/embedding-pipeline.ts`.
- Removed Zotero 7 performance-warning banner from the preferences pane and its FTL strings (`zotseek-pref-zotero7Note`, `zotseek-pref-zotero7Desc`).
- `scripts/release.js` now emits both `strict_min_version` and `strict_max_version` when regenerating `update.json`.

---

## [1.11.1] - 2026-03-25

### Added
- **Chinese (zh-CN) Localization** - Complete Chinese translation for the entire UI (fixes #16)
  - Preferences panel, search dialog, similar documents dialog, context menus, indexing progress, and status messages
  - Uses Zotero's native Fluent (.ftl) localization system
  - Resolves locale interference with Better Notes and Translate for Zotero plugins

### Technical
- **i18n Infrastructure** - Added Fluent-based localization with `getString()` API and `data-l10n-id` DOM translation
  - 150+ translated strings across all user-facing surfaces
  - Adding new languages requires only a new `.ftl` file in `locale/`

---

## [1.11.0] - 2026-03-23

### Added
- **Database Compaction** - New "Compact Database" button in Settings to reclaim unused space after migrations or deletions
  - Uses SQLite `VACUUM INTO` for safe compaction of the ATTACHed database

### Improved
- **Identify Failed Items During Indexing** - When chunks fail to embed, the progress window and debug log now show the titles of affected items instead of just a count (addresses feedback in #19)

### Fixed
- **Storage Size Reporting** - Stats panel now shows actual database file size instead of a rough estimation that could be ~10x too low (fixes #25)
  - Added GB formatting for large databases
- **Oversized Paragraph Handling** - Documents with very long paragraphs (no line breaks) are now split at sentence boundaries instead of truncated (fixes #20)
  - Previously, a 33K-char paragraph produced 1 truncated chunk, losing ~70% of content
  - Now splits into multiple properly-sized chunks, preserving all content with page location data

### Technical
- **Base64 Embedding Storage** - Embeddings now stored as base64 instead of JSON, reducing per-embedding size by ~73% (4 KB vs 16 KB per 768-dim vector)
  - Existing JSON embeddings are read transparently and converted to base64 on next re-index
  - Re-index your library after updating to get the full size reduction
- **Normalized Database Schema** - Split single `embeddings` table into `items` (one row per paper) and `chunks` (one row per embedding chunk)
  - Eliminates duplication of title, abstract, and metadata across all chunks for the same paper
  - Schema v6 migration runs automatically on startup

---

## [1.10.0] - 2026-02-20

### Added
- **Configurable Auto-Index Delay** - Set how long to wait after the last item is added before auto-indexing starts (closes #21)
  - Default: 10 seconds (configurable from 1-300 seconds in Settings)
  - Each new item resets the countdown, preventing indexing during bulk imports
  - Inspired by Better BibTeX's auto-export delay
- **Pause/Play and Cancel on Manual Indexing** - Control long-running indexing operations
  - Pause (⏸) and cancel (✕) buttons in the progress window during Update Index and Rebuild Index
  - Pauses at batch boundaries (every 25 items) with all progress saved
  - ETA calculation accounts for paused time
  - Cancellation shows a quiet notification instead of an error alert

### Fixed
- **Resilient Embedding** - Single chunk failures no longer crash the entire indexing operation (fixes #19)
  - Each chunk gets one automatic retry before being skipped
  - Skipped chunks are logged and reported in the progress window
  - Remaining items continue indexing normally
  - Applies to both manual and auto-indexing

### Changed
- Auto-index batch timer now uses proper debounce (resets on each new item instead of firing after the first)

---

## [1.9.0] - 2026-02-07

### Added
- **Auto-Cleanup on Delete/Trash** - Embeddings are automatically removed when items are deleted or trashed
  - Prevents ghost search results from orphaned data
  - Always active regardless of auto-index setting (data integrity concern)
  - Registered as a separate Notifier observer in plugin startup
- **"Remove from ZotSeek Index"** - New right-click context menu item to manually remove items from the index
  - Supports multi-select (remove several items at once)
  - Shows quick notification with count of removed items
  - Safe to use on non-indexed items (no-op, no error)
- **Tag-Based Exclusion** - Exclude items from indexing by tagging them
  - Default tag: `zotseek-exclude` (configurable in Settings → ZotSeek → Advanced Settings)
  - Works during manual indexing (Update Library Index, Index Selected, Index Collection)
  - Works during auto-indexing of new items
  - Leave the tag name empty to disable exclusion
  - Tip: Use Zotero's Advanced Search to bulk-tag items by title, type, or collection

### Technical
- Added `cleanupNotifierID` field and `registerCleanupObserver()` for delete/trash event handling
- Cleanup observer uses `vectorStore.delete()` which is idempotent (DELETE WHERE returns 0 rows for non-indexed items)
- Context menu handler filters to `isRegularItem()` to skip attachments/notes
- Tag exclusion uses module-level `hasExcludeTag()` function (not class method) for SpiderMonkey compatibility
- Exclusion check runs before `isIndexed` check in Phase 1 filtering for efficiency

---

## [1.8.0] - 2026-01-30

### Added
- **Multi-Select in Search Results** - Select multiple items using standard shortcuts
  - Shift+click to select a range of items
  - Cmd/Ctrl+click to toggle individual items
  - "Open Selected" button selects all items in Zotero library when multiple selected
- **Right-Click Context Menu** - Batch operations on selected results
  - "Show in Library" - Selects item(s) in the main Zotero pane
  - "Add to Collection" - Submenu to add selected items to any collection
- **Dark Mode Improvements** - Better text contrast on selected rows in both light and dark modes

### Fixed
- **Database Persistence** - Fixed database being wiped on plugin reload during development
  - Only deletes database on true uninstall (ADDON_UNINSTALL), not on upgrade/reload

### Technical
- Added `selectItems()` method to ZoteroAPI for multi-item selection
- Context menu uses XUL `menupopup` with dynamic collection submenu
- Database operations wrapped in `Zotero.DB.executeTransaction()` for proper locking
- Added `getSelectedIndices()` and `getSelectedResults()` methods to results table

---

## [1.7.0] - 2026-01-26

### Added
- **Multi-Query Search** - Combine up to 4 search queries with AND/OR logic
  - Click "+" to add additional query fields (up to 4 total)
  - **AND mode**: Find papers matching ALL queries (intersection)
  - **OR mode**: Find papers matching ANY query (union)
  - Three AND combination formulas: Minimum (strict), Product (balanced), Average (lenient)
  - Per-query scores shown in Match column: e.g., "73% (77|73|68)" shows combined score and individual scores
  - Great for finding papers at the intersection of multiple topics

### Changed
- **Improved Progress Window** - Dynamic sizing and better checkpoint display
  - Dynamic height that adjusts to content (min: 120px, max: 400px)
  - Checkpoint messages now display in reverse order (newest first)
  - Window stays within main Zotero window bounds

### Technical
- Added `queryCount` state management for dynamic query fields
- Implemented parallel search execution with `Promise.all()` for multi-query
- Score combination using configurable formulas (min, geometric mean, average)
- Extended `HybridSearchResult` interface with `queryScores` array for per-query tracking
- Query removal shifts values to maintain contiguity (removing Q2 of 4 shifts Q3→Q2, Q4→Q3)

---

## [1.6.0] - 2026-01-24

### Added
- **Checkpoint Saving** - Indexing now saves progress every 25 items
  - Resume safely after crash by simply re-running "Update Index"
  - Already-indexed items are automatically skipped
  - Shows batch progress during indexing (Batch X/Y)
- **Settings Button** - Quick access to ZotSeek preferences from the search dialog
  - Located in bottom-left corner of search dialog
  - Opens directly to the ZotSeek settings pane

### Changed
- **Redesigned Settings Panel** - Modern, visual preferences UI
  - Index statistics displayed as colorful cards (Papers, Chunks, Storage)
  - Indexing mode selection with visual radio-style cards
  - Organized sections: Auto-Indexing, Search Settings, Advanced Settings
  - Action buttons with visual hierarchy (green for recommended, yellow for destructive)
- **Improved Alerts** - Dialogs now show "ZotSeek" title instead of generic "[JavaScript Application]"

### Technical
- Implemented batch processing with `CHECKPOINT_BATCH_SIZE = 25`
- Added `isIndexed()` check to skip already-indexed items
- Replaced `win.alert()` with `Services.prompt.alert()` for proper dialog titles
- Added `updateModeCards()` for syncing visual state of mode selection cards

---

## [1.5.0] - 2026-01-20

### Added
- **Auto-Index New Items** - Automatically index papers when you add them to your library
  - Enable via Settings → ZotSeek → "Auto-index new items"
  - Waits for PDF attachments with automatic retry (exponential backoff)
  - Batches multiple items together during bulk imports
  - Shows live progress indicator while indexing
  - Respects your indexing mode setting (Abstract or Full Document)
- **Column Sorting** - Click column headers to sort search results
  - Sort by Match %, Year, Title, Authors, or Source
  - Smart defaults: Match/Year sort descending, text columns ascending
  - Visual indicators (▲/▼) show current sort direction

### Technical
- New `AutoIndexManager` singleton using `Zotero.Notifier.registerObserver()` API
- Added `indexItemsSilent()` method for background indexing with progress window
- Fixed `setIcon` compatibility issue with Zotero's ProgressWindow API

---

## [1.4.0] - 2026-01-15

### Added
- **Zotero 7 Support** - Now compatible with both Zotero 7 (stable) and Zotero 8 (beta)
  - Extended `strict_min_version` from `7.999` to `6.999`
  - Same feature set across both versions
- **Full Paper Mode Default** - Full Document indexing is now the default for better search quality
- **Version-Aware Performance Warning** - Preferences panel shows performance note only on Zotero 7
  - Warns about slower WASM performance on Firefox 115
  - Hidden on Zotero 8 where performance is optimal

### Changed
- **Version-Aware Defaults** - Chunk size defaults optimized per Zotero version
  - Zotero 7: 800 tokens per chunk (faster on slower WASM)
  - Zotero 8: 2000 tokens per chunk (full speed)

### Known Issues
- **Zotero 7 Full Document Indexing is ~8-10x Slower** - Firefox 115 (Zotero 7) has significantly slower WASM SIMD performance than Firefox 140 (Zotero 8)
  - Abstract mode works at normal speed on both versions
  - Full Document mode on Zotero 7: ~6 seconds per chunk vs ~0.5 seconds on Zotero 8
  - Worker automatically limits chunks to 3000 chars on Zotero 7
  - **Recommendation:** Use Abstract mode on Zotero 7 for faster indexing, or upgrade to Zotero 8

### Technical
- **Automated Release Script** - New `npm run release` workflow
  - Interactive version bumping via bumpp
  - Auto-generates `update.json` from `package.json` version
  - Builds and packages XPI in one command
- **Version Sync** - `package.json` is now the source of truth for version
  - `manifest.json` and `update.json` are synced automatically
- **Zotero Version Detection** - Detects Firefox version via `Zotero.platformMajorVersion`
  - Passed to ChromeWorker for chunk size optimization
  - Used in preferences UI for conditional warning display
- **Improved Worker Error Handling** - Better error messages from ChromeWorker failures

---

## [1.3.0] - 2026-01-08

### Added
- **Search from PDF Selection** - Select text in PDF and right-click to find related documents
  - Appears in context menu when text is selected: "Find Related Documents"
  - Opens ZotSeek search dialog pre-filled with selected passage
  - Automatically excludes the current document from search results
  - Great for exploring concepts while reading
- **GPU Acceleration (Experimental)** - Automatic WebGPU detection for faster indexing
  - Up to 10-20x faster embeddings when WebGPU is available
  - Automatic fallback to CPU (WASM) when WebGPU is not supported
  - Check debug console for "Model loaded on GPU" or "Model loaded on CPU"
  - Note: Waiting for Zotero/Firefox to enable WebGPU (Firefox 141+ on Windows, macOS/Linux coming)

### Fixed
- **Scrolling on Windows** - Fixed VirtualizedTable scrolling in search dialogs on Windows
  - Results list now scrolls properly when content exceeds visible area
  - Affects both main ZotSeek search and "Find Similar Documents" dialogs

### Technical
- Added `createViewContextMenu` event listener for PDF reader text selection
- Search dialog now accepts `initialQuery` and `excludeItemId` parameters
- Added WebGPU detection with automatic fallback to WASM in embedding worker
- Used absolute positioning for bounded height in XUL windows (fixes CSS flex issues)

---

## [1.2.0] - 2026-01-05

### Added
- **Result Granularity Toggle** - Switch between two search result views in Full Document mode:
  - **By Section** (default): Aggregated results showing 1 result per paper with best matching section
  - **By Location**: All matching paragraphs with exact page & paragraph numbers and individual scores
- **References Filtering** - Bibliography sections are now automatically excluded from indexing
  - Detects section headers: "References", "Bibliography", "Works Cited", "Literature Cited"
  - Recognizes citation entry patterns: `[1]`, `Smith, J. (2021).`, DOI links
  - Stops indexing once references section is detected
- **Passage-Level Location** - Results in "By Location" mode show exact page and paragraph numbers
- **PDF Navigation** - Clicking a result in "By Location" mode opens PDF to the exact page

### Technical
- Added `returnAllChunks` option to search pipeline for parent-child retrieval pattern
- Added `chunkIndex` field to search results for unique chunk identification
- Implemented `computeAllChunkResultsFloat32()` for all-chunks mode in SearchEngine
- Modified RRF fusion to use `itemId-chunkIndex` composite key when returning all chunks
- Added `isReferencesHeader()` and `isReferenceEntry()` detection in chunker

---

## [1.1.0] - 2025-12-27

### Changed
- **Database Storage** - Moved from tables in Zotero's main database to separate `zotseek.sqlite` file
  - Uses SQLite ATTACH DATABASE pattern (inspired by Better BibTeX)
  - Keeps Zotero's main database clean and unbloated
  - Automatic migration from old schema (no user action required)
- **Menu Label** - Renamed "Index for ZotSeek" to "Index Selected for ZotSeek" for clarity

### Added
- **Database Path Display** - Settings panel now shows the database file location
- **Uninstall Cleanup** - Automatically removes database file and preferences on plugin uninstall

### Technical
- Database file stored at: `<Zotero Data Directory>/zotseek.sqlite`
- Migration copies data from old `zs_` tables, then drops them and runs VACUUM
- Added `getDatabasePath()` and `deleteDatabase()` methods to vector store

---

## [1.0.0] - 2025-12-26

### Initial Release 🎉

#### Core Features
- 🔍 **Semantic Search** - Find papers by meaning using local AI embeddings (nomic-embed-text-v1.5)
- 📚 **Find Similar Papers** - Right-click any paper to discover semantically related papers
- 🔎 **ZotSeek Search Dialog** - Search your library with natural language queries
- 🔗 **Hybrid Search** - Combines AI embeddings with Zotero's keyword search using RRF
  - Three search modes: Hybrid (recommended), Semantic Only, Keyword Only
  - Result indicators: 🔗 (both sources), 🧠 (semantic only), 🔤 (keyword only)
- 🗂️ **Flexible Indexing** - Index individual collections or entire library
  - Abstract mode: Fast, uses title + abstract only
  - Fulltext mode: Complete document analysis with section-aware chunking
- 🔒 **100% Local** - No data sent to cloud, works offline after model loads

#### Smart Features
- 📑 **Section-Aware Results** - Shows which section matched (Abstract, Methods, Results)
- 🎯 **Query Analysis** - Automatically adjusts weights based on query type
- ⚡ **Lightning Fast** - First search ~200ms, subsequent searches <50ms with caching
- 💾 **Smart Caching** - Pre-normalized Float32Arrays for instant searches
- 📊 **Stable Progress Tracking** - Reliable progress bars with ETA

#### Technical
- 🧠 **ChromeWorker Implementation** - Transformers.js runs in background thread
- 🛡️ **Rock-Solid SQLite** - Reliable parallel queries for Zotero 8
- ⚙️ **Settings Panel** - Easy configuration in Zotero preferences
- ❌ **Cancellation Support** - Cancel long-running operations anytime
