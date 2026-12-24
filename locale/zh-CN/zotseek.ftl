# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## Context menu items

zotseek-menu-findSimilar = 查找相似文献
zotseek-menu-submenu = ZotSeek
zotseek-menu-openZotSeek = 搜索文献库...
zotseek-menu-indexSelected = 索引选中项
zotseek-menu-indexCollection = 索引当前合集
zotseek-menu-updateLibrary = 更新整个文献库索引
zotseek-menu-backfillNotes = 为已索引项目添加笔记文本
zotseek-menu-repairIndex = 检查并修复索引
zotseek-menu-removeFromIndex = 从索引中移除
zotseek-menu-findRelated = 查找相关文献

## Toolbar

zotseek-toolbar-openZotSeek = 打开 ZotSeek
zotseek-toolbar-findSimilar = 查找相似文献

## Preference pane

zotseek-pref-title = ZotSeek
zotseek-pref-indexStatistics = 索引统计
zotseek-pref-papersIndexed = 已索引文献
zotseek-pref-totalChunks = 总分块数
zotseek-pref-storageUsed = 存储占用
zotseek-pref-model = 模型：
zotseek-pref-avg = 平均：
zotseek-pref-chunksPerPaper = 分块/文献
zotseek-pref-lastIndexed = 上次索引：
zotseek-pref-refreshStats =
    .label = 刷新统计
zotseek-pref-compactDatabase =
    .label = 压缩数据库
zotseek-pref-autoCompact =
    .label = Zotero 空闲时自动压缩
zotseek-pref-autoCompactDesc = 需要 Zotero 10 或更高版本。仅在有足够可回收空间且没有索引任务进行时运行。
zotseek-pref-indexModeMismatch = 索引模式不匹配
zotseek-pref-indexModeMismatchDesc = 您的索引是使用{ $indexedMode }模式构建的，但当前设置为{ $currentMode }。
zotseek-pref-indexModeMismatchAction = 点击下方"重建索引"以应用新的索引模式设置。
zotseek-pref-indexingMode = 索引模式
zotseek-pref-abstractOnly = 仅摘要
zotseek-pref-abstractOnlyMenu =
    .label = 仅摘要（更快）
zotseek-pref-abstractSpeed = 快速 • 每篇文献约1个分块
zotseek-pref-abstractDesc = 索引标题和摘要。适合按主题查找文献。
zotseek-pref-fullPaper = 全文
zotseek-pref-fullPaperMenu =
    .label = 全文（更彻底）
zotseek-pref-fullSpeed = 彻底 • 每页1-2个分块
zotseek-pref-fullDesc = 索引完整PDF内容及页码。可查找特定段落。
zotseek-pref-indexNotes =
    .label = 同时索引子笔记
zotseek-pref-indexNotesDesc = 除上方模式外，还会索引条目所附笔记的文本。仅对此后索引的条目生效；如需为已索引的条目加入笔记，请使用条目右键菜单 ZotSeek 子菜单中的“为已索引项目添加笔记文本”。关闭后不再索引新的笔记文本，但已在索引中的笔记文本不会被移除。
zotseek-pref-mcpServer = AI 智能体访问
zotseek-pref-mcpServerLabel =
    .label = 允许 AI 智能体搜索您的文献库（本地 MCP 服务器）
zotseek-pref-mcpServerDesc = 让 Claude Code 等 MCP 客户端对您的文献库进行只读语义搜索。所有数据均保留在本机（仅限 localhost）。
zotseek-pref-mcpServerUrl = 连接方式：
zotseek-pref-mcpServerWarning = Zotero 的本地 HTTP 服务器已禁用。请在“设置 → 高级”中启用“允许本机上的其他应用程序与 Zotero 通信”。
zotseek-pref-autoIndexing = 自动索引
zotseek-pref-autoIndexLabel =
    .label = 自动索引新条目
zotseek-pref-autoIndexDesc = 添加到所选文献库的新文献将在后台自动索引。
zotseek-pref-delayLabel = 索引前延迟：
zotseek-pref-seconds = 秒
zotseek-pref-delayDesc = 添加最后一个条目后等待这么长时间再开始自动索引。
zotseek-pref-noteDelayLabel = 重新索引已编辑笔记前的延迟：
zotseek-pref-noteDelayDesc = 笔记最后一次修改后等待这么长时间，再重新索引其所属条目。
zotseek-pref-indexScope = 索引范围
zotseek-pref-indexScopeUser =
 .label = 我的文献库
zotseek-pref-indexScopeAll =
 .label = 所有文献库
zotseek-pref-indexScopeDesc = 选择更新索引或自动索引时包含哪些文献库。
zotseek-pref-searchSettings = 搜索设置
zotseek-pref-resultsToShow = 显示结果数
zotseek-pref-resultsToShowDesc = 显示多少个匹配结果（5-100）
zotseek-pref-minSimilarity = 最低相似度
zotseek-pref-minSimilarityDesc = % — 过滤语义相似度过低的匹配（0-100）。仅作用于语义匹配；关键词匹配永远不会被它过滤。
zotseek-pref-citationDialog =
    .label = 添加引注时显示相关段落
zotseek-pref-citationDialogDesc = 在 Zotero 的引注对话框中输入或粘贴一句话，即可找到文库中讨论它的文献。
zotseek-pref-advancedSettings = 高级设置
zotseek-pref-maxTokens = 每分块最大令牌数
zotseek-pref-maxTokensDesc = 分块大小上限（200-8000）
zotseek-pref-maxChunks = 每篇文献最大分块数
zotseek-pref-maxChunksDesc = 长文档限制（1-200）
zotseek-pref-excludeBooks =
    .label = 排除书籍
zotseek-pref-excludeBooksDesc = 书籍缺乏论文结构且太长，不适合索引。
zotseek-pref-excludeTag = 排除标签
zotseek-pref-excludeTagDesc = 带有此标签的条目将在索引时被跳过。留空以禁用。
zotseek-pref-actions = 操作
zotseek-pref-updateIndex =
    .label = 更新索引
zotseek-pref-recommended = ✓ 推荐
zotseek-pref-updateIndexDesc = 索引所选文献库中所有未索引的条目。可从上次中断处安全恢复。
zotseek-pref-rebuildIndex =
    .label = 重建索引
zotseek-pref-rebuildIndexDesc = 清除并使用当前设置重新索引所有条目。更改索引模式后使用。
zotseek-pref-clearIndex =
    .label = 清除索引
zotseek-pref-destructive = ⚠ 有破坏性
zotseek-pref-clearIndexDesc = 从数据库中删除所有嵌入向量。之后需要重新索引。
zotseek-pref-about = 关于
zotseek-pref-githubRepo =
    .value = GitHub 仓库
zotseek-pref-modelLine = 模型：{ $model }
zotseek-pref-avgLine = 平均：{ $avg } 分块/文献
zotseek-pref-lastIndexedLine = 上次索引：{ $date }
zotseek-pref-compacted = 数据库已压缩
zotseek-pref-compactionFailed = 压缩失败
zotseek-pref-healthHeader = 数据库健康
zotseek-pref-healthOrphans = 未解析的嵌入：{ $count }
zotseek-pref-healthOrphansDesc = 这些嵌入对应的项目无法与当前 Zotero 库匹配。清理可释放空间，但操作不可撤销。
zotseek-pref-healthPurgeOrphans =
    .label = 清理孤立项
zotseek-pref-healthPurgeConfirmTitle = 清理未解析的嵌入
zotseek-pref-healthPurgeConfirmMsg = 这将永久删除在当前 Zotero 库中找不到的项目嵌入。是否继续？
zotseek-pref-healthPurgeDoneTitle = 孤立项已清理
zotseek-pref-healthPurgeDoneMsg = 已移除 { $count } 个未解析的条目。
zotseek-pref-healthPurgeFailedTitle = 清理失败

## Search dialog

zotseek-search-search =
    .value = 搜索：
zotseek-search-placeholder =
    .placeholder = 输入搜索查询（输入时自动搜索）...
zotseek-search-historyClear = 清除搜索历史
zotseek-search-historyCleared = 搜索历史已清除
zotseek-search-addQuery =
    .label = +
    .tooltiptext = 添加查询以进行AND/OR组合
zotseek-search-searchBtn =
    .label = 搜索
zotseek-search-and =
    .label = AND
zotseek-search-or =
    .label = OR
zotseek-search-using =
    .value = 使用
zotseek-search-minimum =
    .label = 最小值
zotseek-search-product =
    .label = 乘积
zotseek-search-average =
    .label = 平均值
zotseek-search-andDesc =
    .value = — 结果必须匹配两个查询
zotseek-search-query2 =
    .value = 查询 2：
zotseek-search-query3 =
    .value = 查询 3：
zotseek-search-query4 =
    .value = 查询 4：
zotseek-search-enterQuery = 输入查询 { $n }...
zotseek-search-removeQuery =
    .label = ✕
    .tooltiptext = 删除此查询
zotseek-search-mode =
    .value = 模式：
zotseek-search-modeHybrid =
    .label = 🔗 混合（推荐）
zotseek-search-modeSemantic =
    .label = 🧠 仅语义
zotseek-search-modeKeyword =
    .label = 🔤 仅关键词
zotseek-search-modeDesc =
    .value = 匹配类型：🔗 两种搜索 · 🧠 AI匹配 · 🔤 关键词匹配
zotseek-search-results =
    .value = 结果：
zotseek-search-bySection = 按章节
zotseek-search-byLocation = 按位置（精确页码和段落）
zotseek-search-settings =
    .label = ⚙ 设置
    .tooltiptext = 打开 ZotSeek 设置
zotseek-search-openSelected =
    .label = 打开选中项
zotseek-search-close =
    .label = 关闭
zotseek-search-initializing = 正在初始化搜索...
zotseek-search-hybrid = 混合
zotseek-search-semantic = 语义
zotseek-search-keyword = 关键词
zotseek-search-loadingModel = 正在加载AI模型（首次可能需要稍等）...
zotseek-search-finding = { $mode }搜索：正在查找...
zotseek-search-findingMulti = { $mode }搜索（{ $op }）：正在查找...
zotseek-search-noItemsFound = 未找到条目
zotseek-search-showInLibrary = 在文献库中显示
zotseek-search-showItemsInLibrary = 在文献库中显示 { $count } 个条目
zotseek-search-addToCollection = 添加到合集
zotseek-search-noCollections = 无合集
zotseek-search-moreCollections = ... 及其他 { $count } 个
zotseek-search-foundItems = 找到 { $count } 个条目
zotseek-search-foundItemsFromMatches = 找到 { $count } 个条目（来自 { $matches } 个匹配）
zotseek-search-foundItemsQuery = 找到 { $count } 个条目（{ $query }）
zotseek-search-searching = 搜索中...
zotseek-search-searchLabel = 搜索
zotseek-search-searchingMoment = 即将搜索...
zotseek-search-failed = 搜索失败：{ $error }
zotseek-search-noItemsMatchingAll = 未找到匹配所有查询的条目
zotseek-search-matchBoth = — 结果必须匹配两个查询
zotseek-search-matchAll = — 结果必须匹配所有查询
zotseek-search-matchAny = — 结果可匹配任一查询

## Results table columns

zotseek-column-match = 匹配
zotseek-column-title = 标题
zotseek-column-authors = 作者
zotseek-column-year = 年份
zotseek-column-location = 位置
zotseek-column-section = 章节

## Source labels

zotseek-source-abstract = 摘要
zotseek-source-fulltext = 全文
zotseek-source-title = 标题
zotseek-source-methods = 方法
zotseek-source-results = 结果
zotseek-source-content = 内容
zotseek-source-note = 笔记
zotseek-source-annotation = 注释
zotseek-search-hybrid-menuitem =
    .label = 🔗 混合（推荐）
zotseek-search-semantic-menuitem =
    .label = 🧠 仅语义
zotseek-search-keyword-menuitem =
    .label = 🔤 仅关键词

## Similar documents dialog

zotseek-similar-title =
    .title = 查找相似文献
zotseek-similar-similarTo = 相似于：{ " " }
zotseek-similar-loading = 加载中...
zotseek-similar-openSelected =
    .label = 打开选中项
zotseek-similar-close =
    .label = 关闭
zotseek-similar-initFailed = 初始化失败：{ $error }
zotseek-similar-noSource = 未选择源文献
zotseek-similar-finding = 正在查找相似文献...
zotseek-similar-loadingModel = 正在加载AI模型...
zotseek-similar-searching = 搜索中...
zotseek-similar-noResults = 未找到相似文献
zotseek-similar-found = 找到 { $count } 篇相似文献
zotseek-similar-searchFailed = 搜索失败：{ $error }

## Indexing progress

zotseek-indexing-title = ZotSeek 索引
zotseek-indexing-clearTitle = 正在清除 ZotSeek 索引
zotseek-indexing-clearConfirmTitle = 清除 ZotSeek 索引
zotseek-indexing-clearConfirmMsg = 这将删除所有存储的嵌入向量。您需要重新索引文献库。

    继续？
zotseek-indexing-initStorage = 正在初始化存储...
zotseek-indexing-deletingAll = 正在删除所有嵌入向量...
zotseek-indexing-clearedSuccess = 索引已成功清除！
zotseek-indexing-clearedMsg = 索引已成功清除。

    您现在可以重新索引文献库。
zotseek-indexing-rebuildTitle = 重建 ZotSeek 索引
zotseek-indexing-rebuildConfirmTitle = 重建 ZotSeek 索引
zotseek-indexing-rebuildConfirmMsg = 这将删除所有存储的嵌入向量并使用当前设置重建索引。

    根据文献库大小，这可能需要几分钟。

    继续？
zotseek-indexing-rebuildingTitle = 正在重建 ZotSeek 索引
zotseek-indexing-clearingExisting = 正在清除现有索引...
zotseek-indexing-existingCleared = ✓ 现有索引已清除
zotseek-indexing-loading = 加载中...
zotseek-indexing-alreadyInProgress = 索引已在进行中...
zotseek-indexing-selectItems = 请选择要索引的条目。
zotseek-indexing-selectCollection = 请先选择一个合集。

    （在左侧边栏中点击一个合集）
zotseek-indexing-emptyCollection = 合集"{ $name }"没有可索引的条目。
zotseek-indexing-emptyCollections = 选定的 { $count } 个合集没有可索引的条目。
zotseek-indexing-updateTitle = ZotSeek - 更新文献库索引
zotseek-indexing-updateConfirmMsg = 这将为{ $scope }中未索引的条目建立语义搜索索引。
zotseek-indexing-scopeUser = 您的个人文献库
zotseek-indexing-scopeAll = 您的所有文献库（个人 + 群组）

# 启动时检测到先前中断的索引任务时显示的恢复提示。
zotseek-resume-title = ZotSeek - 恢复索引
zotseek-resume-message = 上一次索引被中断。{ $scope }中仍有 { $count } 个条目待处理。现在恢复？
zotseek-resume-scopeLibrary = 您的所有文献库
zotseek-resume-scopeUserLibrary = 您的个人文献库
zotseek-resume-scopeCollection = "{ $name }" 收藏夹
zotseek-resume-scopeCollections = 选定的 { $count } 个合集
zotseek-resume-scopeNotes = 已索引且含笔记的条目

# “将笔记文本加入索引”：重新索引已在索引中的条目，以加入其笔记文本。
# “更新文献库索引”会跳过这些条目，因此若不使用此功能，该偏好设置只会对开启之后才索引的条目生效。
zotseek-notesBackfill-disabled = “同时索引子笔记”已关闭，没有可加入的笔记文本。

    请先在“设置 → ZotSeek”中开启，然后再运行一次。
zotseek-notesBackfill-scanning = 正在查找已索引且含笔记的条目...
zotseek-notesBackfill-none = 没有已索引的条目需要加入笔记。尚未索引的条目会在“更新文献库索引”时一并索引其笔记。
zotseek-notesBackfill-title = ZotSeek - 为已索引项目添加笔记文本
zotseek-notesBackfill-confirmMsg = 有 { $count } 个已索引的条目，其笔记尚未进入索引。

    将索引这些笔记并复用条目其余内容，因此比完整重新索引快得多。但仍需重新读取每个条目的 PDF，请预留几分钟。

    继续？

# “检查并修复索引”：按每个条目原来的索引方式重新读取，只重写索引不完整或已过时的条目（#52、#53、#68）。
zotseek-repair-title = ZotSeek - 检查并修复索引
zotseek-repair-confirmMsg = ZotSeek 将重新读取当前模型下已索引的 { $count } 个条目，只重写索引不完整或已过时的条目。

    每个条目保留其原来的索引模式，仅在已有笔记时保留笔记。未变化的条目不会被改动，未变化的段落也不会重新嵌入。

    大约需要 { $hours ->
        [0] { $minutes } 分钟
       *[other] { $hours } 小时
    }，在较慢的电脑上会更久。它在后台运行：您可以继续工作、暂停或取消，也可以退出 Zotero 并在下次启动时继续。继续？
zotseek-repair-none = 当前嵌入模型下尚无已索引的条目，无需检查。
zotseek-repair-starting = 正在准备检查...
zotseek-repair-checking = 正在检查第 { $current } / { $total } 个条目
zotseek-repair-complete = 索引已检查
zotseek-repair-summaryChecked = 已检查 { $checked } 个条目，修复 { $repaired } 个
zotseek-repair-summaryReasons = 文本已变化：{ $changed } · 缺少段落：{ $missing } · 笔记链接：{ $notes }
zotseek-repair-summaryChunks = 新嵌入 { $embedded } 个段落，复用 { $reused } 个
zotseek-repair-summarySkipped = 跳过 { $count } 个条目（已删除、无法读取或文件不在此电脑上）
zotseek-repair-summaryRetry = { $retry } 个条目有段落嵌入失败，将在下次运行时重试
zotseek-repair-cancelled = 索引检查已取消
zotseek-repair-modelChanged = 嵌入模型已更改，检查已停止。请从菜单重新运行。
zotseek-repair-failed = 索引检查失败：{ $error }
zotseek-repair-offer-title = ZotSeek - 检查您的索引
zotseek-repair-offer-message = 此版本的 ZotSeek 可以修复早期版本在索引中留下的缺口：嵌入失败后从未重试的段落、打开父条目而非笔记本身的笔记结果，以及上一版本跳过的正文（同时保留了参考文献列表）。

    它会重新读取当前模型下已索引的 { $count } 个条目，只重写需要修复的条目。大约需要 { $hours ->
        [0] { $minutes } 分钟
       *[other] { $hours } 小时
    }，在较慢的电脑上会更久。它在后台运行：您可以继续工作、暂停或取消，也可以退出 Zotero 并在下次启动时继续。

    您也可以稍后从 ZotSeek 菜单运行：检查并修复索引。
zotseek-repair-offer-checkNow = 立即检查
zotseek-repair-offer-later = 稍后
zotseek-repair-resumeMessage = 上一次“检查并修复索引”被中断。现在重新检查 { $count } 个已索引条目？

    已修复的条目不会被重写。
zotseek-indexing-noItemsSelected = 未选择条目
zotseek-indexing-removedItems = 已从索引中移除 { $count } 个条目
zotseek-indexing-notInIndex = 选中的条目不在索引中
zotseek-indexing-removeFailed = 从索引中移除失败
zotseek-indexing-mode = 索引模式：{ $mode }
zotseek-indexing-checking = 正在检查已索引的条目...
zotseek-indexing-skippedExcluded = ✓ 跳过 { $count } 个已排除条目（标签）
zotseek-indexing-skippedIndexed = ✓ 跳过 { $count } 个已索引条目
zotseek-indexing-allIndexed = 所有条目已索引！
zotseek-indexing-allInIndex = ✓ { $count } 个条目已在索引中
zotseek-indexing-nothingToIndex = 无需索引 — 所有条目均已是最新！
zotseek-indexing-loadingModel = 正在加载AI模型（Transformers.js）...
zotseek-indexing-modelLoaded = ✓ AI模型已加载
zotseek-indexing-batchExtracting = 批次 { $current }/{ $total }：正在提取文本...
zotseek-indexing-batchEmbedding = 批次 { $current }/{ $total }：正在生成嵌入向量...
zotseek-indexing-batchEmbeddingChunks = 批次 { $current }/{ $total }：嵌入分块
zotseek-indexing-chunksFailed = ⚠ { $count } 个分块已跳过：{ $items }。下次运行时将重试这些条目。
zotseek-indexing-extractionFailed = ⚠ { $count } 个条目无法读取：{ $items }
zotseek-indexing-batchSaving = 批次 { $current }/{ $total }：正在保存检查点...
zotseek-indexing-checkpoint = ✓ 检查点 { $current }/{ $total }：{ $items } 个条目，{ $chunks } 个分块已保存
zotseek-indexing-complete = 索引完成！
zotseek-indexing-completeMode = ✓ 模式：{ $mode }
zotseek-indexing-completePrevious = ✓ 先前已索引：{ $count } 个条目
zotseek-indexing-completeNew = ✓ 新索引：{ $count } 个条目
zotseek-indexing-completeChunks = ✓ 总分块数：{ $count }
zotseek-indexing-completeAvg = ✓ 平均分块/条目：{ $avg }
zotseek-indexing-completeDuration = ✓ 时长：{ $duration }
zotseek-indexing-completeNoContent = ⚠ 无内容：{ $count } 个条目
zotseek-indexing-completeUnchanged = ✓ 保持不变：{ $count } 个条目已是最新，或因无法读取其正文而予以保留
zotseek-indexing-completeFailed = ⚠ 无法读取：{ $count } 个条目。请查看调试日志以了解每个条目的错误。
zotseek-indexing-completeTruncated = ⚠ 部分内容：{ $count } 个条目达到每篇最大分块数限制。请提高限制或切换至摘要模式以索引完整文本。
zotseek-indexing-completeSuccess = 索引已成功完成！
zotseek-indexing-cancelled = 索引已取消
zotseek-indexing-failed = 索引失败：{ $error }
zotseek-indexing-progressTitle = ZotSeek
zotseek-indexing-progressItem = 正在索引：{ $title }
zotseek-indexing-progressLoadingModel = 正在加载模型...
zotseek-indexing-allExcluded = 所有条目均已按标签排除
zotseek-indexing-extracting = 正在提取...
zotseek-indexing-noContent = ✗ 未找到内容
zotseek-indexing-alreadyUpToDate = ✓ 已是最新
zotseek-indexing-embedding = 嵌入 { $current }/{ $total }...
zotseek-indexing-saving = 正在保存...
zotseek-indexing-chunksIndexed = ✓ { $count } 个分块已索引
zotseek-indexing-chunksIndexedWithFailed = ✓ { $count } 个分块已索引（{ $failed } 个失败）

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
