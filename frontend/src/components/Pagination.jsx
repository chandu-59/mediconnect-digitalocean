import React from "react";

export default function Pagination({ page, pages, count, onChange, label }) {
  if (pages <= 1) return null;
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter(n => n >= 1 && n <= pages);

  return (
    <nav className="list-pages" aria-label={label}>
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>Previous</button>
      <div>
        {numbers.map((n, i) => (
          <React.Fragment key={n}>
            {n - numbers[i - 1] > 1 && <span aria-hidden="true">...</span>}
            <button type="button" aria-current={page === n ? "page" : undefined}
              aria-label={"Page " + n} onClick={() => onChange(n)}>{n}</button>
          </React.Fragment>
        ))}
      </div>
      <button type="button" disabled={page === pages} onClick={() => onChange(page + 1)}>Next</button>
      <span role="status">Page {page} of {pages} ({count} total)</span>
    </nav>
  );
}
