# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## Context menu items

zotseek-menu-findSimilar = Find Similar Documents
zotseek-menu-submenu = ZotSeek
zotseek-menu-openZotSeek = Search Library...
zotseek-menu-indexSelected = Index Selected Items
zotseek-menu-indexCollection = Index Current Collection
zotseek-menu-updateLibrary = Update Entire Library
zotseek-menu-backfillNotes = Add Note Text to Existing Items
zotseek-menu-repairIndex = Verify and Repair Index
zotseek-menu-removeFromIndex = Remove from Index
zotseek-menu-findRelated = Find Related Documents

## Toolbar

zotseek-toolbar-openZotSeek = Open ZotSeek
zotseek-toolbar-findSimilar = Find Similar Documents

## Preference pane

zotseek-pref-title = ZotSeek
zotseek-pref-indexStatistics = Index Statistics
zotseek-pref-papersIndexed = Papers Indexed
zotseek-pref-totalChunks = Total Chunks
zotseek-pref-storageUsed = Storage Used
zotseek-pref-model = Model:
zotseek-pref-avg = Avg:
zotseek-pref-chunksPerPaper = chunks/paper
zotseek-pref-lastIndexed = Last indexed:
zotseek-pref-refreshStats =
    .label = Refresh Stats
zotseek-pref-compactDatabase =
    .label = Compact Database
zotseek-pref-autoCompact =
    .label = Compact automatically when Zotero is idle
zotseek-pref-autoCompactDesc = Requires Zotero 10 or later. Runs only when there is meaningful space to reclaim and no indexing is in progress.
zotseek-pref-indexModeMismatch = Index Mode Mismatch
zotseek-pref-indexModeMismatchDesc = Your index was built with { $indexedMode } mode, but your current setting is { $currentMode }.
zotseek-pref-indexModeMismatchAction = Click "Rebuild Index" below to apply your new indexing mode setting.
zotseek-pref-indexingMode = Indexing Mode
zotseek-pref-abstractOnly = Abstract only
zotseek-pref-abstractOnlyMenu =
    .label = Abstract only (faster)
zotseek-pref-abstractSpeed = Fast • ~1 chunk per paper
zotseek-pref-abstractDesc = Indexes title + abstract. Good for finding papers by topic.
zotseek-pref-fullPaper = Full paper
zotseek-pref-fullPaperMenu =
    .label = Full paper (more thorough)
zotseek-pref-fullSpeed = Thorough • ~1-2 chunks per page
zotseek-pref-fullDesc = Indexes full PDF content with page numbers. Finds specific passages.
zotseek-pref-indexNotes =
    .label = Also index child notes
zotseek-pref-indexNotesDesc = Indexes the text of notes attached to an item, in addition to the mode above. It applies to items indexed from now on; to add notes to items that are already indexed, use "Add Note Text to Existing Items" in the ZotSeek submenu of the item context menu. Turning it back off stops new note text from being indexed, but does not remove note text that is already in the index.
zotseek-pref-mcpServer = AI Agent Access
zotseek-pref-mcpServerLabel =
    .label = Allow AI agents to search your library (local MCP server)
zotseek-pref-mcpServerDesc = Lets MCP clients such as Claude Code run read-only semantic searches over your library. Everything stays on this computer (localhost only).
zotseek-pref-mcpServerUrl = Connect with:
zotseek-pref-mcpServerWarning = Zotero's local HTTP server is disabled. Enable "Allow other applications on this computer to communicate with Zotero" in Settings → Advanced.
zotseek-pref-autoIndexing = Auto-Indexing
zotseek-pref-autoIndexLabel =
    .label = Automatically index new items
zotseek-pref-autoIndexDesc = New papers with PDFs are indexed in the background when added to the selected libraries.
zotseek-pref-delayLabel = Delay before indexing:
zotseek-pref-seconds = seconds
zotseek-pref-delayDesc = Wait this long after the last item is added before starting auto-indexing.
zotseek-pref-noteDelayLabel = Delay before re-indexing an edited note:
zotseek-pref-noteDelayDesc = Wait this long after the last change to a note before re-indexing its parent item.
zotseek-pref-indexScope = Index scope
zotseek-pref-indexScopeUser =
 .label = My Library
zotseek-pref-indexScopeAll =
 .label = All libraries
zotseek-pref-indexScopeDesc = Choose which libraries are included when updating or auto-indexing the index.
zotseek-pref-searchSettings = Search Settings
zotseek-pref-resultsToShow = Results to show
zotseek-pref-resultsToShowDesc = How many matches to display (5-100)
zotseek-pref-minSimilarity = Min similarity
zotseek-pref-minSimilarityDesc = % — Filters weak semantic matches (0-100). Applies to meaning-based matches only; a keyword match is never filtered by it.
zotseek-pref-citationDialog =
    .label = Show related passages when adding a citation
zotseek-pref-citationDialogDesc = Type or paste a sentence in Zotero's citation dialog to find papers in your library that discuss it.
zotseek-pref-advancedSettings = Advanced Settings
zotseek-pref-maxTokens = Max tokens per chunk
zotseek-pref-maxTokensDesc = Chunk size ceiling (200-8000)
zotseek-pref-maxChunks = Max chunks per paper
zotseek-pref-maxChunksDesc = Limit for long documents (1-200)
zotseek-pref-excludeBooks =
    .label = Exclude books from indexing
zotseek-pref-excludeBooksDesc = Books lack paper sections and are too long to index well.
zotseek-pref-excludeTag = Exclude tag
zotseek-pref-excludeTagDesc = Items with this tag will be skipped during indexing. Leave empty to disable.
zotseek-pref-actions = Actions
zotseek-pref-updateIndex =
    .label = Update Index
zotseek-pref-recommended = ✓ Recommended
zotseek-pref-updateIndexDesc = Index all unindexed items in the selected libraries. Resumes safely from where you left off.
zotseek-pref-rebuildIndex =
    .label = Rebuild Index
zotseek-pref-rebuildIndexDesc = Clear and re-index all items with current settings. Use after changing indexing mode.
zotseek-pref-clearIndex =
    .label = Clear Index
zotseek-pref-destructive = ⚠ Destructive
zotseek-pref-clearIndexDesc = Remove all embeddings from the database. You will need to re-index afterwards.
zotseek-pref-about = About
zotseek-pref-githubRepo =
    .value = GitHub Repository
zotseek-pref-modelLine = Model: { $model }
zotseek-pref-avgLine = Avg: { $avg } chunks/paper
zotseek-pref-lastIndexedLine = Last indexed: { $date }
zotseek-pref-compacted = Database Compacted
zotseek-pref-compactionFailed = Compaction Failed
zotseek-pref-healthHeader = Database Health
zotseek-pref-healthOrphans = Unresolved embeddings: { $count }
zotseek-pref-healthOrphansDesc = Embeddings whose source items couldn't be matched to your current library. Purging frees space but cannot be undone.
zotseek-pref-healthPurgeOrphans =
    .label = Purge Orphans
zotseek-pref-healthPurgeConfirmTitle = Purge Unresolved Embeddings
zotseek-pref-healthPurgeConfirmMsg = This will permanently delete embeddings for items not found in your current Zotero library. Continue?
zotseek-pref-healthPurgeDoneTitle = Orphans Purged
zotseek-pref-healthPurgeDoneMsg = Removed { $count } unresolved entries.
zotseek-pref-healthPurgeFailedTitle = Purge Failed

## Search dialog

zotseek-search-search =
    .value = Search:
zotseek-search-placeholder =
    .placeholder = Enter your search query (auto-searches as you type)...
zotseek-search-historyClear = Clear search history
zotseek-search-historyCleared = Search history cleared
zotseek-search-addQuery =
    .label = +
    .tooltiptext = Add another query for AND/OR combination
zotseek-search-searchBtn =
    .label = Search
zotseek-search-and =
    .label = AND
zotseek-search-or =
    .label = OR
zotseek-search-using =
    .value = using
zotseek-search-minimum =
    .label = Minimum
zotseek-search-product =
    .label = Product
zotseek-search-average =
    .label = Average
zotseek-search-andDesc =
    .value = — results must match both queries
zotseek-search-query2 =
    .value = Query 2:
zotseek-search-query3 =
    .value = Query 3:
zotseek-search-query4 =
    .value = Query 4:
zotseek-search-enterQuery = Enter query { $n }...
zotseek-search-removeQuery =
    .label = ✕
    .tooltiptext = Remove this query
zotseek-search-mode =
    .value = Mode:
zotseek-search-modeHybrid =
    .label = 🔗 Hybrid (Recommended)
zotseek-search-modeSemantic =
    .label = 🧠 Semantic Only
zotseek-search-modeKeyword =
    .label = 🔤 Keyword Only
zotseek-search-modeDesc =
    .value = Match type: 🔗 both searches · 🧠 AI match · 🔤 keyword match
zotseek-search-results =
    .value = Results:
zotseek-search-bySection = By Section
zotseek-search-byLocation = By Location (exact page & paragraph)
zotseek-search-settings =
    .label = ⚙ Settings
    .tooltiptext = Open ZotSeek preferences
zotseek-search-openSelected =
    .label = Open Selected
zotseek-search-close =
    .label = Close
zotseek-search-initializing = Initializing search...
zotseek-search-hybrid = Hybrid
zotseek-search-semantic = Semantic
zotseek-search-keyword = Keyword
zotseek-search-loadingModel = Loading AI model (first time may take a moment)...
zotseek-search-finding = { $mode } search: Finding items...
zotseek-search-findingMulti = { $mode } search ({ $op }): Finding items...
zotseek-search-noItemsFound = No items found
zotseek-search-showInLibrary = Show in Library
zotseek-search-showItemsInLibrary = Show { $count } Items in Library
zotseek-search-addToCollection = Add to Collection
zotseek-search-noCollections = No collections
zotseek-search-moreCollections = ... and { $count } more
zotseek-search-foundItems = Found { $count } items
zotseek-search-foundItemsFromMatches = Found { $count } items (from { $matches } matches)
zotseek-search-foundItemsQuery = Found { $count } items ({ $query })
zotseek-search-searching = Searching...
zotseek-search-searchLabel = Search
zotseek-search-searchingMoment = Searching in a moment...
zotseek-search-failed = Search failed: { $error }
zotseek-search-noItemsMatchingAll = No items found matching all queries
zotseek-search-matchBoth = — results must match both queries
zotseek-search-matchAll = — results must match all queries
zotseek-search-matchAny = — results can match any query

## Results table columns

zotseek-column-match = Match
zotseek-column-title = Title
zotseek-column-authors = Authors
zotseek-column-year = Year
zotseek-column-location = Location
zotseek-column-section = Section

## Source labels

zotseek-source-abstract = Abstract
zotseek-source-fulltext = Full Text
zotseek-source-title = Title
zotseek-source-methods = Methods
zotseek-source-results = Results
zotseek-source-content = Content
zotseek-source-note = Note
zotseek-source-annotation = Annotation
zotseek-search-hybrid-menuitem =
    .label = 🔗 Hybrid (Recommended)
zotseek-search-semantic-menuitem =
    .label = 🧠 Semantic Only
zotseek-search-keyword-menuitem =
    .label = 🔤 Keyword Only

## Similar documents dialog

zotseek-similar-title =
    .title = Find Similar Documents
zotseek-similar-similarTo = Similar to:{ " " }
zotseek-similar-loading = Loading...
zotseek-similar-openSelected =
    .label = Open Selected
zotseek-similar-close =
    .label = Close
zotseek-similar-initFailed = Failed to initialize: { $error }
zotseek-similar-noSource = No source document selected
zotseek-similar-finding = Finding similar documents...
zotseek-similar-loadingModel = Loading AI model...
zotseek-similar-searching = Searching...
zotseek-similar-noResults = No similar documents found
zotseek-similar-found = Found { $count } similar documents
zotseek-similar-searchFailed = Search failed: { $error }

## Indexing progress

zotseek-indexing-title = ZotSeek Indexing
zotseek-indexing-clearTitle = Clearing ZotSeek Index
zotseek-indexing-clearConfirmTitle = Clear ZotSeek Index
zotseek-indexing-clearConfirmMsg = This will delete all stored embeddings. You will need to re-index your library.

    Continue?
zotseek-indexing-initStorage = Initializing storage...
zotseek-indexing-deletingAll = Deleting all embeddings...
zotseek-indexing-clearedSuccess = Index cleared successfully!
zotseek-indexing-clearedMsg = Index cleared successfully.

    You can now re-index your library.
zotseek-indexing-rebuildTitle = Rebuild ZotSeek Index
zotseek-indexing-rebuildConfirmTitle = Rebuild ZotSeek Index
zotseek-indexing-rebuildConfirmMsg = This will delete all stored embeddings and rebuild the index with your current settings.

    This may take several minutes depending on library size.

    Continue?
zotseek-indexing-rebuildingTitle = Rebuilding ZotSeek Index
zotseek-indexing-clearingExisting = Clearing existing index...
zotseek-indexing-existingCleared = ✓ Existing index cleared
zotseek-indexing-loading = Loading...
zotseek-indexing-alreadyInProgress = Indexing already in progress...
zotseek-indexing-selectItems = Please select items to index.
zotseek-indexing-selectCollection = Please select a collection first.

    (Click on a collection in the left sidebar)
zotseek-indexing-emptyCollection = Collection "{ $name }" has no items to index.
zotseek-indexing-emptyCollections = The { $count } selected collections have no items to index.
zotseek-indexing-updateTitle = ZotSeek - Update Library Index
zotseek-indexing-updateConfirmMsg = This will index all unindexed items in { $scope } for semantic search.
zotseek-indexing-scopeUser = your personal library
zotseek-indexing-scopeAll = all your libraries (personal + groups)

# Auto-resume prompt shown at startup when a previous bulk-index run was interrupted.
zotseek-resume-title = ZotSeek - Resume Indexing
zotseek-resume-message = A previous indexing run was interrupted. { $count } item(s) in { $scope } are still pending. Resume now?
zotseek-resume-scopeLibrary = your libraries
zotseek-resume-scopeUserLibrary = your personal library
zotseek-resume-scopeCollection = the "{ $name }" collection
zotseek-resume-scopeCollections = { $count } selected collections
zotseek-resume-scopeNotes = indexed items that have notes

# "Add Note Text to Existing Items": re-indexes items that are ALREADY indexed so their
# note text is added. Update Library Index skips them, so without this the
# preference only ever applies to items indexed after it was switched on.
zotseek-notesBackfill-disabled = "Also index child notes" is turned off, so there is no note text to add.

    Turn it on in Settings → ZotSeek first, then run this again.
zotseek-notesBackfill-scanning = Looking for indexed items that have notes...
zotseek-notesBackfill-none = No indexed items have notes to add. Items that are not indexed yet already pick up their notes through Update Library Index.
zotseek-notesBackfill-title = ZotSeek - Add Note Text to Existing Items
zotseek-notesBackfill-confirmMsg = { $count } indexed item(s) have notes that are not in the index yet.

    Their notes will be indexed and the rest of their content is reused, so this is much faster than a full re-index. Each item's PDF is still read again, so allow several minutes.

    Continue?

# "Verify and Repair Index": re-reads every indexed item the way it was indexed and
# rewrites only the items whose index is incomplete or out of date (#52, #53, #68).
zotseek-repair-title = ZotSeek - Verify and Repair Index
zotseek-repair-confirmMsg = ZotSeek will re-read the { $count } items indexed with the current model and rewrite only the ones whose index is incomplete or out of date.

    Each item keeps the mode it was indexed in, and its notes only if it already had them. Unchanged items are not touched, and unchanged passages are not embedded again.

    This takes about { $hours ->
        [0] { $minutes } min
       *[other] { $hours } h
    }, longer on a slower computer. It runs in the background: you can keep working, pause or cancel it, or quit Zotero and continue at the next start. Continue?
zotseek-repair-none = Nothing is indexed with the current embedding model yet, so there is nothing to verify.
zotseek-repair-starting = Preparing the check...
zotseek-repair-checking = Checking item { $current } of { $total }
zotseek-repair-complete = Index verified
zotseek-repair-summaryChecked = { $checked } { $checked ->
    [one] item
   *[other] items
} checked, { $repaired } repaired
zotseek-repair-summaryReasons = Changed text: { $changed } · missing passages: { $missing } · note links: { $notes }
zotseek-repair-summaryChunks = { $embedded } { $embedded ->
    [one] passage
   *[other] passages
} embedded, { $reused } reused
zotseek-repair-summarySkipped = { $count } { $count ->
    [one] item
   *[other] items
} skipped (deleted, unreadable, or file not on this computer)
zotseek-repair-summaryRetry = { $retry ->
    [one] 1 item had a passage that failed to embed; it will be retried on the next run
   *[other] { $retry } items had a passage that failed to embed; they will be retried on the next run
}
zotseek-repair-cancelled = Index check cancelled
zotseek-repair-modelChanged = The embedding model changed, so the check stopped. Run it again from the menu.
zotseek-repair-failed = Index check failed: { $error }
zotseek-repair-offer-title = ZotSeek - Check Your Index
zotseek-repair-offer-message = This version of ZotSeek can repair gaps that earlier versions left in the index: passages that failed to embed and were never retried, note results that open the parent item instead of the note, and body text the previous version skipped while it kept reference lists.

    It re-reads the { $count } items indexed with the current model and rewrites only the ones that need it. This takes about { $hours ->
        [0] { $minutes } min
       *[other] { $hours } h
    }, longer on a slower computer. It runs in the background: you can keep working, pause or cancel it, or quit Zotero and continue at the next start.

    You can also run it later from the ZotSeek menu: Verify and Repair Index.
zotseek-repair-offer-checkNow = Check Now
zotseek-repair-offer-later = Later
zotseek-repair-resumeMessage = A Verify and Repair Index run was interrupted. Check the { $count } indexed items again now?

    Items already repaired are not rewritten.
zotseek-indexing-noItemsSelected = No items selected
zotseek-indexing-removedItems = Removed { $count } item(s) from index
zotseek-indexing-notInIndex = Selected items were not in the index
zotseek-indexing-removeFailed = Failed to remove from index
zotseek-indexing-mode = Indexing mode: { $mode }
zotseek-indexing-checking = Checking for already-indexed items...
zotseek-indexing-skippedExcluded = ✓ Skipped { $count } excluded items (tag)
zotseek-indexing-skippedIndexed = ✓ Skipped { $count } already-indexed items
zotseek-indexing-allIndexed = All items already indexed!
zotseek-indexing-allInIndex = ✓ { $count } items already in index
zotseek-indexing-nothingToIndex = Nothing to index — all items are up to date!
zotseek-indexing-loadingModel = Loading AI model (Transformers.js)...
zotseek-indexing-modelLoaded = ✓ AI model loaded
zotseek-indexing-batchExtracting = Batch { $current }/{ $total }: Extracting text...
zotseek-indexing-batchEmbedding = Batch { $current }/{ $total }: Generating embeddings...
zotseek-indexing-batchEmbeddingChunks = Batch { $current }/{ $total }: Embedding chunks
zotseek-indexing-chunksFailed = ⚠ { $count } chunks skipped in: { $items }. These items will be retried on the next run.
zotseek-indexing-extractionFailed = ⚠ { $count } item(s) could not be read: { $items }
zotseek-indexing-batchSaving = Batch { $current }/{ $total }: Saving checkpoint...
zotseek-indexing-checkpoint = ✓ Checkpoint { $current }/{ $total }: { $items } items, { $chunks } chunks saved
zotseek-indexing-complete = Indexing Complete!
zotseek-indexing-completeMode = ✓ Mode: { $mode }
zotseek-indexing-completePrevious = ✓ Previously indexed: { $count } items
zotseek-indexing-completeNew = ✓ Newly indexed: { $count } items
zotseek-indexing-completeChunks = ✓ Total chunks: { $count }
zotseek-indexing-completeAvg = ✓ Avg chunks/item: { $avg }
zotseek-indexing-completeDuration = ✓ Duration: { $duration }
zotseek-indexing-completeNoContent = ⚠ No content: { $count } items
zotseek-indexing-completeUnchanged = ✓ Left untouched: { $count } item(s) already up to date, or kept because their document text could not be read
zotseek-indexing-completeFailed = ⚠ Could not be read: { $count } item(s). See the debug log for the error on each one.
zotseek-indexing-completeTruncated = ⚠ Partial content: { $count } item(s) hit the Max Chunks per Paper limit. Raise the limit or switch to Summary mode to index the full text.
zotseek-indexing-completeSuccess = Indexing completed successfully!
zotseek-indexing-cancelled = Indexing cancelled
zotseek-indexing-failed = Indexing failed: { $error }
zotseek-indexing-progressTitle = ZotSeek
zotseek-indexing-progressItem = Indexing: { $title }
zotseek-indexing-progressLoadingModel = Loading model...
zotseek-indexing-allExcluded = All items excluded by tag
zotseek-indexing-extracting = Extracting...
zotseek-indexing-noContent = ✗ No content found
zotseek-indexing-alreadyUpToDate = ✓ Already up to date
zotseek-indexing-embedding = Embedding { $current }/{ $total }...
zotseek-indexing-saving = Saving...
zotseek-indexing-chunksIndexed = ✓ { $count } chunks indexed
zotseek-indexing-chunksIndexedWithFailed = ✓ { $count } chunks indexed ({ $failed } failed)

## Export to Collection (issue #28)

# Keys referenced via data-l10n-id on XUL elements use the .attr = value form
# so Fluent sets the named attribute instead of wiping the element's children.
# Keys consumed via formatValueSync / getString() from JS stay as plain key = text.

zotseek-export-saveAsCollection =
    .label = Save Results as Collection
zotseek-export-addToCollectionNew =
    .label = New collection...
zotseek-export-dialogTitle =
    .title = Save Results as Collection
zotseek-export-nameLabel =
    .value = Collection name:
zotseek-export-libraryLabel =
    .value = Library:
zotseek-export-ok =
    .label = Save
zotseek-export-cancel =
    .label = Cancel
zotseek-export-itemcountSimple = { $count } items → { $destination }
zotseek-export-itemcountFiltered = { $kept } of { $total } items → { $destination } ({ $reasons })
zotseek-export-reasonOtherLibrary = { $count } in other libraries
zotseek-export-reasonDeleted = { $count } deleted
zotseek-export-itemcountEmpty = No items to add.
zotseek-export-statusExported = Added { $count } items to "{ $name }".
zotseek-export-statusExportedSkipped = Added { $count } items to "{ $name }", { $skipped } skipped.
zotseek-export-statusFailed = Failed to save results as collection.

## Preference group headers

zotseek-prefs-group-status = Status
zotseek-prefs-group-models = Models
zotseek-prefs-group-indexing = Indexing
zotseek-prefs-group-search = Search
zotseek-prefs-group-maintenance = Integrations & Maintenance
zotseek-prefs-exclusions = Exclusions

## Model section headers (fallbacks existed in XHTML only; adds the missing ftl entries)

zotseek-pref-embeddingModelTitle = Embedding Model
zotseek-pref-manageModelsTitle = Manage downloaded models
