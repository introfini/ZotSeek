/**
 * Prepare an icon's SVG markup for inlining in an HTML page.
 *
 * `context-fill` takes the theme colour from the element that shows the image,
 * so it only resolves for SVGs loaded as images; inlined markup has to use
 * `currentColor` instead.
 */
export function inlineThemeColor(svg: string): string {
  return svg.replace(/"context-fill[^"]*"/g, '"currentColor"');
}
