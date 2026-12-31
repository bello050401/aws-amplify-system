import type { SalesTrendPoint } from "./salesViewTypes";

/** Shared by the Web and staff app: missing months break the line, real zeroes do not. */
export function salesChart(points: SalesTrendPoint[], width = 640, height = 220) {
  const padding = { top: 28, right: 58, bottom: 24, left: 8 };
  const values = points.filter(point => point.status === "ok").flatMap(point => [point.totalSales, point.totalGrossProfit]);
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const xFor = (index: number) => padding.left + (points.length <= 1 ? plotWidth / 2 : index / (points.length - 1) * plotWidth);
  const yFor = (value: number) => padding.top + plotHeight - (value - min) / (max - min) * plotHeight;
  const path = (valueOf: (point: SalesTrendPoint) => number) => {
    let drawing = false;
    return points.flatMap((point, index) => {
      if (point.status !== "ok") { drawing = false; return []; }
      const command = `${drawing ? "L" : "M"} ${xFor(index)} ${yFor(valueOf(point))}`;
      drawing = true;
      return [command];
    }).join(" ");
  };
  const inventoryMax=Math.max(1,...points.flatMap(({inventory:v})=>v?.status==='ok'
    ? [v.total,v.selling].filter((n):n is number=>n!==undefined&&Number.isFinite(n)) : []));
  const inventoryYFor = (value: number) => padding.top + plotHeight - value / inventoryMax * plotHeight;
  const inventoryLine=(field:'total'|'selling')=>{
    let drawing=false;
    return points.flatMap((p,index)=>{
      const value=p.inventory?.[field];
      if(p.inventory?.status!=='ok'||value===undefined||!Number.isFinite(value)){drawing=false;return [];}
      const command=(drawing?'L ':'M ')+xFor(index)+' '+inventoryYFor(value);
      drawing=true;
      return [command];
    }).join(' ');
  };
  const inventoryPath=inventoryLine('total'),sellingPath=inventoryLine('selling');
  return { sellingPath, padding, plotWidth, plotHeight, xFor, yFor, inventoryYFor, inventoryMax, inventoryPath, salesPath: path(point => point.totalSales), profitPath: path(point => point.totalGrossProfit) };
}
