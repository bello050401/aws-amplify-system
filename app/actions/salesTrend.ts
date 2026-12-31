"use server";
import {requireInventoryAdminPage} from '@/lib/inventory/adminPage';
import {loadSalesSummary} from '@/lib/inventory/salesView';
import {nowInJst} from '@/lib/inventory/sales';

export async function readSalesTrendYear(year:number,month:number) {
  await requireInventoryAdminPage();
  if(!Number.isInteger(year)||year<2000||year>nowInJst(new Date()).year||
    !Number.isInteger(month)||month<1||month>12)throw Error('対象年月が不正です');
  const {trend,aggregateGeneration}=await loadSalesSummary(year,month);
  return {year,month,trend,aggregateGeneration};
}
