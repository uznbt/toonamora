// Shared back glyph: a rounded, solid bent arrow so every back control reads
// the same across detail, reader, downloads, settings, and auth screens.
export default function BackIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M10.9 5.7 1.9 12l9 6.3Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M10.7 11.3c3.7-.7 6.9.3 8.9 2.4.8.9 1.4 1.8 1.8 2.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
