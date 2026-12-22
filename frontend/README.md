# frontend

The web UI: React + TypeScript + Vite, plain CSS, no other runtime dependencies.

```powershell
npm install
npm run build    # type check, then build to dist/, which `uv run diary web` serves
npm test         # unit tests
```

To work on it with live reload, run `uv run diary web --no-open` and `npm run dev` side by side. `--no-open` still needs one earlier build.

- `src/App.tsx`: which view is open (kept in the address), and the turn in progress
- `src/Chat.tsx`, `src/Calendar.tsx`: the two main views
- `src/pages.tsx`: the pages in the sidebar menu (Entries, People). Add one to `PAGES` to add a menu item
- `src/SettingsPanel.tsx`, `src/settings.ts`: the settings behind the logo, kept in the browser
- `src/api.ts`: calls to `backend/src/diary_agent/api/`
