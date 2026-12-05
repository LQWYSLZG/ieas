export function DatabaseAvatar() {
  return (
    <svg className="database-avatar" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path d="M32 17V8" stroke="#cab275" strokeWidth="3" />
      <circle className="database-avatar-light" cx="32" cy="8" r="4" fill="#ffe8a0" />
      <path d="M15 25H9v14h6m34-14h6v14h-6" fill="#b69042" stroke="#38301f" strokeWidth="2" />
      <rect x="13" y="16" width="38" height="32" rx="12" fill="#d8af56" stroke="#f0d28b" strokeWidth="2" />
      <path d="M19 25q13-9 26 0v11q-13 9-26 0Z" fill="#322b20" />
      <g className="database-avatar-eyes" fill="#ffe5a0">
        <circle cx="25" cy="30" r="2.5" /><circle cx="39" cy="30" r="2.5" />
      </g>
      <path d="M29 35q3 3 6 0M24 43h16" fill="none" stroke="#fce0a8" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M23 48h18l-3 8H26Z" fill="#8e713c" stroke="#d8af56" strokeWidth="2" />
    </svg>
  );
}
