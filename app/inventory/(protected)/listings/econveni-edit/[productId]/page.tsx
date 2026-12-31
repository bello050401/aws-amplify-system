import { notFound } from "next/navigation";
import { getInventoryRole } from "@/lib/amplify/requireInventoryUser";
import { InventoryHeader } from "../../../../InventoryHeader";
import { EconveniEditForm } from "./EconveniEditForm";

export const metadata = { title: "eコンビニの商品編集 | BELLO 在庫管理" };

export default async function EconveniEditPage({ params }: { params: Promise<{ productId: string }> }) {
  const [role, { productId }] = await Promise.all([getInventoryRole(), params]);
  if (!role) return null;
  if (role !== "ADMIN" || !/^\d{1,15}$/.test(productId)) notFound();
  return (
    <div className="flex h-full flex-col">
      <InventoryHeader role={role} center={<h1 className="text-base font-bold">eコンビニの商品編集</h1>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <EconveniEditForm key={productId} productId={productId} />
      </div>
    </div>
  );
}
