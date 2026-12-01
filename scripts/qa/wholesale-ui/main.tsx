import React from "react";
import { createRoot } from "react-dom/client";
import { WholesaleTable } from "../../../app/inventory/(protected)/listings/WholesaleTable";
import type { WholesaleData, WholesaleSaveRequest } from "../../../lib/listing/wholesale";

const mode = new URLSearchParams(location.search).get("mode");
const sample: WholesaleData = { recoveryOwner: "local-fixture-"+mode, checkedAt: "2026-11-28T09:00:00Z", snapshotVersion: "fixture-v1", canEdit: mode !== "viewer", unlinkedCount: 3, ambiguousCount: 1, warnings: ["検証環境 — 架空商品だけを使用。実際の在庫・ECには接続しません。"], items: Array.from({ length: mode === "limit" ? 105 : 6 }, (_, i) => ({ id: `fixture-${i}`, name: `${["【検証用・在庫9点】ELUX風 ペンダント照明 長い商品名も省略せず確認できます", "ヴィンテージ風 サイドテーブル", "フロアランプ ホワイト", "ファブリックソファ グレー", "書棚 ウォールナット", "オーク材 ベンチ"][i % 6]} ${i + 1}`, displayId: `TEST-${i + 1}`, imageUrl: i === 2 ? null : "/fixture.svg", updatedAt: "fixture-v1", purchaseAmount: i === 2 ? null : 10000 + i * 1800, shipping: i === 2 ? null : 2000, totalCost: i === 2 ? null : 12000 + i * 1800, sellingDays: i === 2 ? null : 15 + i * 12, quantity: i === 2 ? null : i === 0 ? 9 : i === 1 ? 1 : 3 + i % 4, saleStartDate: null, alreadyWholesale: i === 4 })) };
if(mode === "selection"){sample.items[4]={...sample.items[4],name:"【業者間】【在庫33個】ELUX B005003",displayId:"B005003",quantity:33};}
if(mode === "restart" && localStorage.getItem("wholesale-restart-fixture")){sample.items=[];sample.snapshotVersion=null;}
let calls: WholesaleSaveRequest[] = [];
(window as any).wholesaleFixtureCalls = calls;
async function load() { if (mode === "load-error") throw Error("fixture read failure"); return sample; }
async function save(request: WholesaleSaveRequest) {
  calls.push(structuredClone(request));
  if(mode === "restart"){if(!localStorage.getItem("wholesale-restart-fixture")){localStorage.setItem("wholesale-restart-fixture",JSON.stringify(request));throw Error("lost fixture response");}const original=JSON.parse(localStorage.getItem("wholesale-restart-fixture")!);if(JSON.stringify(original)!==JSON.stringify(request))throw Error("changed recovery request");return {results:request.items.map(item=>({id:item.id,status:"already" as const,message:"同じ受付内容を確認しました"}))};}
  if (mode === "network" && calls.length === 1) throw Error("lost response");
  const response={ results: request.items.map((item, index) => ({ id: item.id, ...(item.quantity<(sample.items.find(r=>r.id===item.id)?.quantity??0)?{splitId:'fixture-split-'+item.id,remainingQuantity:(sample.items.find(r=>r.id===item.id)?.quantity??0)-item.quantity,updatedAt:'fixture-v2'}:{}), status: (mode === "partial" || (mode === "mixed" && calls.length > 1)) && index === 1 ? "failed" as const : (mode === "unknown" || (mode === "mixed" && index === 1)) && calls.length === 1 ? "unknown" as const : "saved" as const, message: mode === "partial" && index === 1 ? "在庫が更新されています。再読込してください。" : undefined })) };
  response.results.forEach(result=>{if(result.status!=='saved')return;const row=sample.items.find(r=>r.id===result.id)!;if(result.splitId){row.quantity=result.remainingQuantity??row.quantity;row.updatedAt=result.updatedAt??row.updatedAt;row.ecQuantityPending=false;row.alreadyWholesale=false;}else row.alreadyWholesale=true;});return response;
}
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-slate-50 p-4 md:p-6"><div className="mb-4 rounded-lg bg-amber-100 p-3 text-center text-sm">BELLO 業販一覧 · ローカル検証専用（架空データ）</div><WholesaleTable initialData={mode === "load-error" ? null : sample} loadData={load} saveData={save}/></main>);
