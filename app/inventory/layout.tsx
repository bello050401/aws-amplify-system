import type { Viewport } from "next";

// The inventory website is the PC workspace on every device. The separately
// exported /staff-app keeps its own device-width viewport and iPhone UI.
// Omit initial-scale so mobile Safari fits the desktop canvas on first load;
// leave pinch zoom available for reading and editing.
export const viewport: Viewport = { width: 1440, initialScale: undefined };

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return <div className="inventory-desktop min-w-[1440px]">{children}</div>;
}
