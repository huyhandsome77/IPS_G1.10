"use client";

type PaginationProps = {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
};

export default function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  ariaLabel = "Phân trang",
}: PaginationProps) {
  const total = Math.max(1, totalPages);
  const active = Math.max(1, Math.min(currentPage, total));

  const first = Math.max(
    1,
    Math.min(active - 2, total - 4)
  );

  const last = Math.min(total, first + 4);

  const pages = Array.from(
    { length: last - first + 1 },
    (_, i) => first + i
  );

  const base =
    "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-sm font-medium transition-colors";

  const idle =
    "border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50";

  return (
    <nav
      aria-label={ariaLabel}
      className="flex items-center gap-1.5"
    >
      <button
        type="button"
        aria-label="Trang trước"
        disabled={active === 1}
        onClick={() => onPageChange(active - 1)}
        className={`${base} ${idle} disabled:cursor-not-allowed disabled:opacity-40`}
      >
        ‹
      </button>

      {pages.map((number) => (
        <button
          key={number}
          type="button"
          onClick={() => onPageChange(number)}
          aria-label={`Trang ${number}`}
          aria-current={
            number === active ? "page" : undefined
          }
          className={`${base} ${
            number === active
              ? "border-[#2563EB] bg-[#2563EB] text-white"
              : idle
          }`}
        >
          {number}
        </button>
      ))}

      <button
        type="button"
        aria-label="Trang sau"
        disabled={active === total}
        onClick={() => onPageChange(active + 1)}
        className={`${base} ${idle} disabled:cursor-not-allowed disabled:opacity-40`}
      >
        ›
      </button>
    </nav>
  );
}
