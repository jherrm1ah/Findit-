"use client";

// The welcome screen's logo, drawn in code: no image files, sharp at any size.
// (The illustration that used to sit under it was removed.)

// "FindIt" with a location pin standing on the "I". Real text, so it's crisp and readable.
export function FindItLogo({ className = "" }) {
  return (
    <div className={`relative inline-flex items-end font-bold leading-none tracking-[-0.03em] ${className}`} aria-label="FindIt" role="img">
      <span style={{ color: "#1E1265" }}>Find</span>
      <span className="relative" style={{ color: "#6D34FF" }}>
        {/* The pin sits on top of the "I". */}
        <svg viewBox="0 0 24 32" aria-hidden className="absolute left-[0.02em] top-[-0.52em] h-[0.62em] w-auto">
          <path d="M12 1C6 1 1.5 5.4 1.5 11.2 1.5 18.6 12 30 12 30s10.5-11.4 10.5-18.8C22.5 5.4 18 1 12 1z" fill="#6D34FF" />
          <circle cx="12" cy="11" r="4.2" fill="#F9F8FE" />
        </svg>
        It
      </span>
    </div>
  );
}
