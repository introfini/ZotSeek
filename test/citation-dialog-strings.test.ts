/**
 * The strings and the default of the citation dialog's related passages. A
 * missing id shows as an empty line or an unlabelled checkbox, and nothing
 * fails on the way.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

/** A message with its attributes, as written after its `=`. */
function message(file: string, id: string): string | null {
  const found = read(file).match(new RegExp(`^${id} =[ \\t]*(.*(?:\\n[ \\t]+.*)*)$`, 'm'));
  return found ? found[1].trim() : null;
}

const STRINGS: Array<[file: string, id: string, en: string, zh: string]> = [
  ['zotseek-menu.ftl', 'integration-citationDialog-section-zotseek',
    'Related passages via ZotSeek ({ $count })', 'ZotSeek 相关段落 ({ $count })'],
  ['zotseek-menu.ftl', 'zotseek-citation-searching',
    'ZotSeek is searching your indexed papers…', 'ZotSeek 正在搜索已索引的文献…'],
  ['zotseek-menu.ftl', 'zotseek-citation-empty',
    'ZotSeek found no related passages in your indexed papers', 'ZotSeek 在已索引的文献中未找到相关段落'],
  ['zotseek-menu.ftl', 'zotseek-citation-page', 'PDF p. { $page }', 'PDF 第 { $page } 页'],
  ['zotseek.ftl', 'zotseek-pref-citationDialog',
    '.label = Show related passages when adding a citation', '.label = 添加引注时显示相关段落'],
  ['zotseek.ftl', 'zotseek-pref-citationDialogDesc',
    'Type or paste a sentence in Zotero\'s citation dialog to find papers in your library that discuss it.',
    '在 Zotero 的引注对话框中输入或粘贴一句话，即可找到文库中讨论它的文献。'],
];

for (const [file, id, en, zh] of STRINGS) {
  test(`${id} is defined in both locales`, () => {
    assert.equal(message(`locale/en-US/${file}`, id), en);
    assert.equal(message(`locale/zh-CN/${file}`, id), zh);
  });
}

test('related passages in the citation dialog are on by default', () => {
  assert.match(read('src/index.ts'), /'zotseek\.citationDialog\.enabled': true,/);
});
