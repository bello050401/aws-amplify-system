export const goalFields = ['sales', 'costRate', 'months', 'inventory'] as const;
export type GoalField = typeof goalFields[number];
export type GoalValues = Record<GoalField, number | null>;
export type MonthlyGoals = { derived: GoalField; inputs: GoalValues };
export const goalLabels: Record<GoalField, string> = { sales: '目標月商', costRate: '原価率', months: '在庫回転月数（原価基準）', inventory: '適正在庫金額（原価）' };
export const goalUnits: Record<GoalField, string> = { sales: '円', costRate: '%', months: 'か月', inventory: '円' };
export const emptyGoals = (): MonthlyGoals => ({ derived: 'inventory', inputs: { sales: null, costRate: null, months: null, inventory: null } });
export const validGoalMonth = (month: unknown): month is string => typeof month === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
export function parseGoalNumber(raw: string): number | null {
  const text = raw.normalize('NFKC').replace(/[,、\s]/g, '');
  if (text === '') return null;
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
}
export function validGoals(value: unknown): value is MonthlyGoals {
  if (!value || typeof value !== 'object') return false;
  const g = value as MonthlyGoals;
  return Object.keys(g).length === 2 && goalFields.includes(g.derived) && !!g.inputs && typeof g.inputs === 'object' &&
    Object.keys(g.inputs).length === 4 && goalFields.every(k => Object.hasOwn(g.inputs, k) && (g.inputs[k] === null ||
      (typeof g.inputs[k] === 'number' && Number.isFinite(g.inputs[k]) && g.inputs[k]! >= 0 && g.inputs[k]! <= 1e12))) && g.inputs[g.derived] === null;
}
export function calculateGoals(goals: MonthlyGoals): { values: GoalValues; error: string | null } {
  const values = { ...goals.inputs, [goals.derived]: null };
  if (!validGoals(goals)) return { values, error: '0以上、1兆以下の数値を入力してください。' };
  if (goalFields.some(k => k !== goals.derived && values[k] === null)) return { values, error: '3項目を入力すると残りの1項目を自動計算します。' };
  const { sales, costRate, months, inventory } = values as Record<GoalField, number>;
  const denominator = goals.derived === 'sales' ? costRate / 100 * months : goals.derived === 'costRate' ? sales * months / 100 : sales * costRate / 100;
  if (goals.derived !== 'inventory' && denominator === 0) return { values, error: '0で割るため算出できません。自動計算する項目か入力値を変更してください。' };
  const result = goals.derived === 'inventory' ? sales * costRate / 100 * months : inventory / denominator;
  if (!Number.isFinite(result) || result > 1e12) return { values, error: '算出結果が範囲外です。入力値を確認してください。' };
  values[goals.derived] = result;
  return { values, error: null };
}
