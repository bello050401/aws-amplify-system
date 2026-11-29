import Link from "next/link";

const pages = [
  { key: "listings", title: "EC出品", href: "/inventory/listings" },
  { key: "wholesale", title: "業販", href: "/inventory/listings/wholesale" },
  { key: "markdown", title: "値下げ", href: "/inventory/listings/markdown" },
] as const;

export function ListingNavigation({ current }: { current: (typeof pages)[number]["key"] }) {
  return (
    <nav aria-label="EC出品メニュー" className="grid shrink-0 grid-cols-3 border-b border-slate-200 bg-white px-4 text-center text-sm md:px-6">
      {pages.map(({ key, title, href }) => (
        <Link
          key={key}
          href={href}
          aria-current={current === key ? "page" : undefined}
          className={current === key
            ? "border-b-2 border-slate-900 px-2 py-3 font-bold text-slate-900"
            : "border-b-2 border-transparent px-2 py-3 text-slate-600 hover:bg-slate-50"}
        >
          {title}
        </Link>
      ))}
    </nav>
  );
}
