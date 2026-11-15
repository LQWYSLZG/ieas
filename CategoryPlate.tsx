function Carton({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 0 28 -14 58 -3 30 12Z" fill="#62543c" stroke="none" />
      <path d="M0 0 30 12V36L0 24Z" fill="#403929" stroke="none" />
      <path d="M30 12 58 -3V21L30 36Z" fill="#302d25" stroke="none" />
      <path d="M0 0 28 -14 58 -3V21L30 36 0 24ZM0 0l30 12L58 -3M30 12v24" />
      <path d="m8 10 9 3.6M8 14l6 2.4" />
    </g>
  );
}

const drawings: Record<string, React.ReactNode> = {
  "inventory-assistant": (
    <>
      <Carton x={48} y={51} />
      <Carton x={92} y={65} />
      <Carton x={92} y={29} />
    </>
  ),
  "operations-assistant": (
    <>
      <path d="m35 87 56 19 70-35-57-17Z" fill="#302d25" />
      <path d="m51 83 20-10 23 8-20 10Z" fill="#615139" />
      <path d="m67 79 13-36 10 4-13 36Z" fill="#6a5a3d" />
      <path d="m83 41 34-17 5 9-34 17Z" fill="#6a5a3d" />
      <g transform="translate(120 29) rotate(34)">
        <path d="M0-4.5H23V4.5H0Z" fill="#453c2c" />
        <path d="M23-5.5h5l2 2v7l-2 2h-5Z" fill="#67583d" />
        <path d="M30-3.5l4-3h4v3h-3l-2 2h-3Z
                 M30 3.5l4 3h4v-3h-3l-2-2h-3Z" fill="#67583d" />
      </g>
      <circle cx="72" cy="81" r="6" fill="#383329" />
      <circle cx="85" cy="45" r="8" fill="#383329" />
      <circle cx="120" cy="29" r="6" fill="#383329" />
    </>
  ),
  "production-assistant": (
    <g transform="rotate(-10 100 62)">
      <rect x="51" y="31" width="98" height="62" rx="2" fill="#393529" />
      <path d="M58 41h84M58 55h84M58 69h84M58 83h84" opacity=".48" />
      <g stroke="none" fill="currentColor">
        <rect x="62" y="46" width="20" height="4" rx="1" />
        <rect x="82" y="60" width="24" height="4" rx="1" />
        <rect x="108" y="74" width="20" height="4" rx="1" />
      </g>
    </g>
  ),
  "quality-assistant": (
    <>
      <path d="M95 97v8h10v-8" fill="#393529" />
      <circle cx="100" cy="62" r="36" fill="#393529" />
      <circle cx="100" cy="62" r="30" fill="#23231f" />
      {Array.from({ length: 11 }, (_, index) => (
        <path key={index} d="M100 37v4" transform={`rotate(${index * 25 - 125} 100 62)`} />
      ))}
      <path d="m97 60 21-16-15 21Z" fill="currentColor" stroke="none" />
      <circle cx="100" cy="62" r="4" fill="#a88a53" />
    </>
  ),
};

export function CategoryPlate({ id }: { id: string }) {
  return (
    <svg className="category-plate" viewBox="0 0 200 120" aria-hidden="true" focusable="false">
      <g stroke="currentColor" fill="none" strokeWidth=".7" opacity=".3">
        <path d="M18 94h164M28 106h144M40 16v88m120-88v88" strokeDasharray="2 5" />
        <path d="M14 25v-8h8m156 86h8v-8" />
      </g>
      <g className="plate-object" stroke="currentColor" strokeWidth="1.35"
        strokeLinejoin="round" strokeLinecap="round" fill="none">
        {drawings[id]}
      </g>
    </svg>
  );
}
