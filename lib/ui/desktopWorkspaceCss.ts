/** Shared inline styles retain the iPhone app's viewport rules, while the PC
 * workspace resolves width-only rules against its 1440px minimum canvas.
 * These styles use flat CSS rules inside width media queries; other media
 * features (print, pointer, reduced motion) are intentionally untouched.
 */
export function desktopWorkspaceCss(css: string): string {
  const scope = (rules: string, desktop: boolean) => {
    const document = desktop ? 'html:has(.inventory-desktop)' : 'html:not(:has(.inventory-desktop))';
    return rules.replace(/([^{}]+)\{/g,
      (_, selectors: string) => `:where(${document}) :is(${selectors.trim()}){`);
  };
  return css.replace(/@media\s*\((min|max)-width:\s*(\d+)px\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
    (original, bound: string, width: string, rules: string) => {
      const matchesDesktop = bound === 'min' ? 1440 >= Number(width) : 1440 <= Number(width);
      return original.replace(rules, scope(rules, false)) + (matchesDesktop ? scope(rules, true) : '');
    });
}
