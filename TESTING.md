# Unfiltered implementation and testing report

## Implementation

- Local single-user vault with password setup, offline recovery, password changes and recovery-key replacement.
- Encrypted autosave with draft revisions. Atomic commitment with idempotent retries and database triggers guarding updates, deletes and replacements.
- Search, archive, original writing, append-only reflections, and explicitly opted-in writing reviews that preserve the original.
- Transaction-consistent authenticated backup snapshots, encrypted export, and validated restoration into separate vaults.
- Production Express server on IPv4 loopback with an in-memory server session, 15-minute idle expiry, Host and Origin checks, CSRF protection, and a restrictive browser content policy.

## Verification

- Clean dependency installation from the lockfile and a production TypeScript/Vite build on Linux with Node 24.22.3 and Node 26.14.0. Version 1.0.5 passed six integration tests on Node 26.14.0.
- Automated integration tests used temporary vaults and synthetic text to check credentials, throttling, origin and CSRF rejection, inactivity, restart locking, encryption, draft conflicts, immutable entries, idempotent reflection and commit requests, persistence, local search, backup integrity, isolated restoration, Gemini response validation, manual-title requests without title generation, and mocked failure handling. Synthetic Gemini credentials cover both legacy keys and the newer `AQ.` format, including transmission through the mocked Google request.
- Chromium production smoke checked setup, password visibility, Enter-to-submit, autosave across reload, confirmation and Escape, write and search flows, literal HTML-like original and AI text, optional Gemini consent, reflection, responsiveness, local font loading, backup export/restore, and locking.

- Upgrade verification opened a vault created with version 1.0.3 and matched the original entry and review, master password and recovery access, data key, Gemini settings, and existing backup bytes. It also successfully restored that backup.

- Version 1.0.5 verified that the sample vault stays byte-for-byte intact, the new personal vault keeps the same password, recovery key and Gemini settings, and repeating the switch preserves personal writes. Chromium verified the navigation transition and the reduced-motion setting.

- Version 1.0.6 verified that a running sample vault on port 3000 can coexist with an empty Personal vault on port 3030, and that both open with the existing password.

- Version 1.0.7 verifies that the first-launch Personal vault switch works before installing dependencies and keeps the existing Archive and Gemini settings. The packaged prebuilt frontend runs with a production-only dependency installation. Browser checks cover stable button geometry and gradients on hover, stable header alignment across page heights, and typing focus in the editor.

## Boundaries

- Windows batch scripts, desktop shortcut creation, and Brave and default-browser launching on Windows could not be executed in the Linux workspace. The README includes a Windows verification walkthrough.
- Gemini's live API was not called. Google publicly lists `gemini-3.1-flash-lite` on its free standard tier. Quota and regional/project access can vary.
- Restore intentionally creates a separate vault and accepts snapshot files up to 128 MiB. The rolling local backup is one copy; dated exports can be kept on a separate drive.
- Journal content is encrypted at rest. SQLite structural metadata and timestamps remain visible. The application cannot protect data displayed in an unlocked browser from local malware or protect files against direct tampering, deletion, or device failure.
