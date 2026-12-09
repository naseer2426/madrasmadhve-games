export function GameArtwork({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 560 600" aria-hidden="true">
      <defs>
        <pattern id="table-grain" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.65" fill="#f8f6ee" opacity=".1" />
        </pattern>
        <pattern id="card-back" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0h16v16H0z" fill="#69387c" />
          <path d="M0 0h16v16H0z" fill="none" stroke="#cbb6d3" strokeWidth="1" />
        </pattern>
        <filter id="piece-shadow" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#283019" floodOpacity=".22" />
        </filter>
      </defs>
      <rect width="560" height="600" fill="url(#table-grain)" />
      <ellipse cx="280" cy="300" rx="232" ry="250" fill="none" stroke="#d5d8bc" strokeOpacity=".25" />
      <ellipse cx="280" cy="300" rx="219" ry="237" fill="none" stroke="#d5d8bc" strokeOpacity=".13" />

      <g filter="url(#piece-shadow)">
        <g transform="translate(83 113) rotate(-19 90 130)">
          <rect width="180" height="256" rx="12" fill="#f8f6ee" />
          <rect x="9" y="9" width="162" height="238" rx="6" fill="url(#card-back)" />
          <path d="m90 80 37 48-37 48-37-48z" fill="#f8f6ee" />
          <path d="m90 102 20 26-20 26-20-26z" fill="#69387c" />
        </g>
        <g transform="translate(157 95) rotate(-3 90 130)">
          <rect width="180" height="256" rx="12" fill="#fffefa" />
          <g fill="#69387c" fontFamily="'Cormorant Garamond', serif" fontSize="35" textAnchor="middle">
            <text x="25" y="40">A</text>
            <text x="25" y="68" fontSize="26">♠</text>
            <text x="90" y="172" fontSize="116">♠</text>
            <g transform="rotate(180 90 128)">
              <text x="25" y="40">A</text>
              <text x="25" y="68" fontSize="26">♠</text>
            </g>
          </g>
        </g>
        <g transform="translate(294 143) rotate(14 80 110)">
          <rect width="160" height="218" rx="12" fill="#e5e7d2" />
          <rect x="10" y="10" width="140" height="198" rx="5" fill="none" stroke="#596438" strokeOpacity=".35" />
          <g fill="#596438">
            <circle cx="68" cy="35" r="2" />
            <circle cx="80" cy="35" r="2" />
            <circle cx="92" cy="35" r="2" />
          </g>
          <text x="80" y="161" fill="#596438" fontFamily="'Cormorant Garamond', serif" fontSize="128" textAnchor="middle">?</text>
          <path d="M65 185h30" stroke="#596438" strokeWidth="2" />
        </g>
      </g>

      <g transform="translate(87 369) rotate(-9 95 60)" filter="url(#piece-shadow)">
        <rect y="0" width="195" height="117" rx="9" fill="#cbb6d3" />
        <path d="M0 26h195v19H0z" fill="#69387c" />
        <path d="m16 26 14 19m25-19 14 19m25-19 14 19m25-19 14 19m25-19 14 19" stroke="#f8f6ee" strokeWidth="13" />
        <rect width="195" height="25" rx="5" fill="#69387c" transform="rotate(-9)" />
        <path d="m16 0 14 25M55 0l14 25M94 0l14 25m25-25 14 25m25-25 14 25" stroke="#f8f6ee" strokeWidth="13" transform="rotate(-9)" />
        <path d="M22 63h62m-62 13h99m-99 13h42" stroke="#69387c" strokeWidth="3" strokeLinecap="round" opacity=".6" />
        <circle cx="153" cy="74" r="15" fill="none" stroke="#69387c" strokeWidth="2" />
        <path d="m150 67 9 7-9 7z" fill="#69387c" />
        <path d="M22 96h151" stroke="#69387c" strokeOpacity=".3" />
      </g>

      <g transform="translate(366 420) rotate(12)" filter="url(#piece-shadow)">
        <circle r="95" fill="#343c27" />
        {[82, 75, 68, 61, 54].map(r => <circle key={r} r={r} fill="none" stroke="#7d8764" strokeOpacity=".35" />)}
        <circle r="39" fill="#f8f6ee" />
        <path d="M-14-18v6m7-10v14m7-18v22m7-18v14m7-10v6" stroke="#69387c" strokeWidth="3" strokeLinecap="round" />
        <circle r="5" fill="#343c27" />
        <path d="M-18 18h36" stroke="#69387c" strokeWidth="2" />
      </g>

      <g transform="translate(108 325) rotate(-12)" filter="url(#piece-shadow)">
        <circle r="34" fill="#cbb6d3" stroke="#69387c" strokeWidth="7" strokeDasharray="12 7" />
        <circle r="23" fill="#69387c" stroke="#f8f6ee" strokeWidth="1" />
        <path d="m0-12 9 12-9 12-9-12z" fill="#f8f6ee" />
      </g>
      <g fill="#d5d8bc">
        <path d="m410 83 3 10 10 3-10 3-3 10-3-10-10-3 10-3z" />
        <path d="m64 423 2 7 7 2-7 2-2 7-2-7-7-2 7-2z" />
        <circle cx="458" cy="311" r="3" />
        <circle cx="277" cy="529" r="3" />
      </g>
    </svg>
  );
}
