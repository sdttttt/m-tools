// Package mtools holds app-level metadata that the desktop shell reads.
// The web deployment reads the same values from mygo.config.ts (version)
// via a Vite define. Lives at the repository root next to mygo.config.ts,
// the other half of the version sync pair.
package mtools

// AppName is the human-facing app name, matching mygo.config.ts.
const AppName = "M-Tools"

// Version is the app version, kept in sync with mygo.config.ts.
// Date-based (YYYY.MM.DD); bump on release.
const Version = "2026.11.05"
