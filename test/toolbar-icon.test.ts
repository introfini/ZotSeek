import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inlineThemeColor } from '../src/ui/icon-svg';

/**
 * The toolbar icon takes the theme colour through context-fill, which only
 * resolves when the SVG is loaded as an image. The reader button inlines the
 * markup in an HTML page, where the Z would be invisible.
 */

const svg = fs.readFileSync(path.resolve(__dirname, '../content/icons/icon-toolbar.svg'), 'utf8');

test('the toolbar icon follows the theme and has a fallback colour', () => {
  assert.match(svg, /"context-fill #[0-9a-f]{6}"/i);
});

test('inlined in the reader, the icon uses currentColor and keeps its accent', () => {
  const inlined = inlineThemeColor(svg);
  assert.doesNotMatch(inlined, /context-fill/);
  assert.match(inlined, /stroke="currentColor"/);
  assert.match(inlined, /#EC4F65/);
});
