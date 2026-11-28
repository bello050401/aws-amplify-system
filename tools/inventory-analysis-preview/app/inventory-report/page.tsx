import { SalesTrendChart } from '../../../../app/inventory/(protected)/sales/SalesTrendChart';
import { inventoryTrendValue } from '../../../../lib/inventory/salesInventoryTrend';
import type { SalesTrendPoint } from '../../../../lib/inventory/salesViewTypes';

/** Real provided inventory actuals with synthetic sales amounts, no remote reads. */
export default async function InventoryReportPreview() {
  const points: SalesTrendPoint[] = await Promise.all(Array.from({length:12},async(_,index)=>({
    year:2026, month:index+1, status:'missing' as const, totalSales:0, totalGrossProfit:0,
    inventory:await inventoryTrendValue(`2026-${String(index+1).padStart(2,'0')}`,async()=>({status:'missing'}),new Date('2026-11-28T06:23:40Z')),
  })));
  return <main className="preview-main"><h1 style={{fontSize:24,fontWeight:700,marginBottom:12}}>売上表の月末在庫金額</h1><p style={{marginBottom:20}}>2026年1〜9月はユーザー提供の実績。既存在庫記録がない場合の補完を確認する画面です。10〜12月の未入力欄を0円にはしていません。売上・粗利の実績はこの確認画面に読み込んでいません。</p><SalesTrendChart points={points}/></main>;
}
