const paths = {
  today: 'M3 4h7v7H3z M14 4h7v5h-7z M3 15h7v5H3z M14 13h7v7h-7z',
  people: 'M15 21v-2a6 5 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4q6 3 0 7 M18 15q4 1 4 6',
  site: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2Z M3 9h18 M7 6h.1 M10 6h.1 M9 9v12',
  graph: 'M3 18l7-7 4 4 7-9 M15 6h6v6',
  folder: 'M3 6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z M3 11h18',
  gear: 'M10 3l1-1h2l1 1 1 2 3 0 2 2v3l2 1v3l-2 1v3l-2 2-3-1-2 3h-2l-2-3-3 1-2-2v-3l-2-1v-3l2-1V7l2-2h3Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  cal: 'M3 7q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2Z M7 3v4 M17 3v4 M3 11h18 M7 15h1 M12 15h1 M7 18h1',
  right: 'M9 6l6 6-6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  up: 'M5 19 19 5M6 5h13v13',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0M16 16l5 5',
  plus: 'M4 12h16M12 4v16',
  moon: 'M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  bell: 'M5 11a7 7 0 0 1 14 0q0 4 2 6H3q2-2 2-6M10 20q2 3 4 0M12 3V2',
  mail: 'M3 6q0-1 2-1h14q2 0 2 1v12q0 1-2 1H5q-2 0-2-1Z M3 7l9 6 9-6',
  ticket: 'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Z M15 6v2m0 3v2m0 3v2',
  doc: 'M5 3h9l5 5v13H5Z M13 3v6h6 M9 13h6m-6 4h4',
  check: 'M4 12l5 5L20 6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  x: 'M6 6l12 12M6 18 18 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  chat: 'M4 18a9 8 0 1 1 4 1l-5 2Z M8 10h8m-8 4h5',
  pen: 'M4 16 16 4q1-1 3 1t1 3L8 20l-5 1Z M14 6l4 4',
  layers: 'M2 8l10-5 10 5-10 5Z M2 12l10 5 10-5M2 16l10 5 10-5',
  collapse: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2Z M9 3v18 M16 9l-3 3 3 3',
};
export type IconName = keyof typeof paths;
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24">
      <path d={paths[name]} />
    </svg>
  );
}
export const art = (
  <svg aria-hidden="true" className="pf-art" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="pcPetal" x2="1" y2="1">
        <stop stopColor="#fffde1" />
        <stop offset=".26" stopColor="#ffdc5d" />
        <stop offset=".53" stopColor="#ffb600" />
        <stop offset=".79" stopColor="#bd6402" />
        <stop offset="1" stopColor="#ffe28c" />
      </linearGradient>
    </defs>
    {Array.from({ length: 42 }, (_, i) => (
      <ellipse
        key={i}
        cx="198"
        cy="193"
        rx="148"
        ry="76"
        transform={'rotate(' + i * 4.3 + ' 193 204)'}
        fill="url(#pcPetal)"
        fillOpacity=".09"
        stroke="url(#pcPetal)"
        strokeWidth="2.8"
      />
    ))}
  </svg>
);
