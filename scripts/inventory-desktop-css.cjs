// Keep viewport-responsive utilities for public pages, but resolve inventory's
// width breakpoints against its minimum desktop canvas (including narrow PCs).
module.exports = () => ({
  postcssPlugin: 'inventory-desktop-css',
  OnceExit(root) {
    root.walkAtRules('media', media => {
      const maximum = media.params.match(/^\(max-width:\s*(\d+)px\)$/);
      if (maximum && Number(maximum[1]) < 1440) {
        media.walkRules(rule => {
          rule.selectors = rule.selectors.map(selector => ':where(html:not(:has(.inventory-desktop))) ' + selector);
        });
        return;
      }
      const match = media.params.match(/^\(min-width:\s*(\d+)px\)$/);
      if (!match || Number(match[1]) > 1440) return;
      const overrides = [];
      media.walkRules(rule => {
        const clone = rule.clone();
        clone.selectors = clone.selectors.map(selector => ':where(html:has(.inventory-desktop)) ' + selector);
        overrides.push(clone);
      });
      // Preserve cascade order: a 2xl rule on a large PC must still win over xl.
      media.after(overrides);
    });
  },
});
module.exports.postcss = true;
