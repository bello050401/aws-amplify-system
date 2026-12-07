import type { AnalysisBuild } from './types';

/** Apply the same display merge to current and previously published inventory.
 * Captured quantities, costs, source records and stored publications remain intact. */
export function withInventoryDisplayCategories(build: AnalysisBuild): AnalysisBuild {
  const oldId = 'chair-unspecified';
  if (!build.inventory.some(fact => fact.category === oldId)) return build;
  const existing = build.categories.find(category => category.id === 'dining-chair');
  const dining = existing ??
    { id: 'dining-chair', label: 'ダイニングチェア' };
  return {
    ...build,
    categories: existing ? build.categories.filter(category => category.id !== oldId) :
      build.categories.map(category => category.id === oldId ? dining : category),
    inventory: build.inventory.map(fact => fact.category === oldId ? { ...fact, category: dining.id } : fact),
  };
}
