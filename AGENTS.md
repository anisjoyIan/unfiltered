# Unfiltered

- Private, offline-first, single-user journal. Node 24 or 26 LTS, Express, built-in SQLite, React, TypeScript, Vite and Tailwind CSS.
- Run `npm ci`, `npm test`, and `npm run build`. Use only synthetic text and mock Gemini in automated tests.
- Keep production binding on IPv4 loopback. Keep every secret and request payload out of logs. Preserve server-side session, Host, Origin and CSRF checks.
- All user writing and credentials must remain encrypted on disk. Keep the draft revision check, atomic commit, database immutability triggers, and separate-vault restore intact.
- Send a committed original to Gemini only after explicit consent. Keep the original independent of tutor output.
- Preserve user data outside the project and keep the interface keyboard-accessible, black, and free of marketing content.
