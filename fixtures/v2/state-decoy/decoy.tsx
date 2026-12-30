// Decoy component: href hash + gradient id references must not read as raw hex.
export function DecoyLegend() {
  return (
    <figure className="legend">
      <a href="#add">Add item</a>
      <svg aria-hidden="true" width="24" height="24">
        <defs>
          <linearGradient id="grad">
            <stop offset="0%" />
          </linearGradient>
        </defs>
        <rect width="24" height="24" fill="url(#grad)" />
      </svg>
    </figure>
  );
}
