# PocketPad

A **mobile-first code editor** that runs entirely in the browser — multi-tab editing, run consoles, GitHub, and a Termux shell — as a zero-build PWA.

**[Open live demo →](https://pocketpad-gilt.vercel.app)**

[![Deploy](https://img.shields.io/badge/deploy-Vercel-black)](https://pocketpad-gilt.vercel.app)
[![Repo](https://img.shields.io/badge/github-Architect--Brad%2Fpocketpad-blue)](https://github.com/Architect-Brad/pocketpad)

---

## Features

| Area | What you get |
|------|----------------|
| **Editor** | Multi-tab CodeMirror, 20+ languages, find/replace, **hybrid autocomplete** (keywords · builtins · snippets · doc words), themes (incl. **N++ Dark** / **N++ Classic**, inspired by Notepad++ — DarkModeDefault palette from their GitHub) |
| **Files** | File tree with filter, drag-and-drop open, open folder (Chromium), save via File System Access, export ZIP |
| **Run** | Remote code execution via **Judge0 CE** (default) + **Piston API** (custom URL/token) · local JS/Python fallback · HTML & Markdown preview |
| **Assistant** | Offline NLP assistant, or an LLM (**Kilo Code free by default** — no key needed; Anthropic / OpenAI / Google AI Studio / Groq / OpenRouter / custom also supported) with **tool calling** — it can create files, insert and replace code, rename symbols, and run the program. Kilo free tier may log prompts for training: a visible warning and one-tap “Turn off” switch to the offline assistant. |
| **GitHub** | Browse repos, open files, commit & push, simple diff |
| **Shell** | xterm + WebSocket (Termux + `ttyd`) |
| **Extras** | Document map, snippets, spell check, command palette, keyboard shortcuts sheet |
| **Session** | Auto-save to IndexedDB (localStorage fallback) |
| **Install** | Full PWA: install prompt (menu + banner, iOS guidance), home-screen shortcuts (New / Run / Assistant / GitHub), **share-to-PocketPad** target, OS “Open with PocketPad” file handling, update prompt with icon badge, navigation preload + stale-while-revalidate modules, offline fallback page |

### Assistant tools

With an LLM provider configured, the assistant can drive the editor instead of
only printing code. Turn it on with **Settings → LLM Assistant → Let the
assistant edit your files**.

| Tool | What it does |
|------|--------------|
| `list_tabs` / `read_file` / `create_file` | See and create files |
| `switch_tab` / `close_tab` | Move between files |
| `insert_code` / `replace_text` / `replace_selection` | Write code into a file |
| `rename_symbol` / `set_language` / `format_code` | Restructure and tidy up |
| `undo` / `redo` | Step changes back |
| `get_selection` / `list_symbols` / `find_definition` / `find_references` / `get_diagnostics` | Inspect the code |
| `search_files` / `run_code` | Find things and run the program |

Every edit goes through the normal editor, so it is undoable and is saved with
the session. The agent loop runs for up to 8 rounds per message.


### Keyboard shortcuts

| Keys | Action |
|------|--------|
| `Ctrl/Cmd + S` | Save |
| `Ctrl/Cmd + O` | Open file |
| `Ctrl/Cmd + F` | Find |
| `Ctrl/Cmd + B` | Toggle file tree |
| `Ctrl/Cmd + M` | Document map |
| `Ctrl/Cmd + N` | New tab |
| `Ctrl/Cmd + W` | Close tab |
| `Ctrl/Cmd + Shift + T` | Reopen closed tab |
| `Ctrl/Cmd + PageUp / PageDown` | Previous / next tab |
| `Ctrl/Cmd + Shift + P` | Command palette |
| `Ctrl/Cmd + \`` | Shell pane |
| `Ctrl/Cmd + Enter` | Run |
| `Ctrl/Cmd + Space` | Autocomplete |
| `F1` | Keyboard shortcuts |

---

## Quick start

### Production

Already deployed on Vercel. Pushes to `main` redeploy automatically.

- **Editor**: `https://pocketpad-gilt.vercel.app`
- **Landing page**: `https://pocketpad-landing.vercel.app` (separate `landing/` project)

### Landing page deployment

The landing page is a separate Vercel project deployed from the `landing/` directory:

```bash
cd landing && vercel --prod
```

### Local

Serve the project root with any static server (service worker needs `http://` or `https://`, not `file://`):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

### Termux shell

```bash
pkg install ttyd
ttyd -p 7681 -W bash
```

In PocketPad: **Shell → Connect** → `ws://localhost:7681`

---

## Notes

- **Code execution** defaults to the public [Piston](https://emkc.org/api/v2/piston) API (`emkc.org`). Requires network. Toggle **Settings → Run via Piston API** off to use the in-browser JS/Python sandboxes instead.
- Optional **stdin** appears in the console when Piston is active.
- The **spell-check dictionary is vendored** (`vendor/jsdelivr/dictionary-en@4/`) and precached, so spell check works offline.
- **Kilo Code free tier is the default LLM provider** (no API key required, shared IP limit of 200 requests/hour). Kilo free models **may log prompts and use them for training**: don't send secrets or sensitive code. A warning is shown on first run and whenever the assistant opens; use **Settings → LLM Assistant → toggle off**, or the **Turn off** button in the assistant panel, to fall back to the offline assistant.
- **GitHub PAT** is stored in the browser for the GitHub panel — use a fine-scoped token and sign out on shared devices.
- **Open folder** and native save need a secure context (HTTPS or localhost) and a Chromium-based browser.

---

## Project layout

```
index.html              # Full app (UI + logic)
manifest.json           # PWA manifest
sw.js                   # Service worker
sw-cache.js             # AUTO-GENERATED precache manifest (scripts/gen-sw-cache.py)
logo.svg                # App icon
vercel.json             # Vercel headers / rewrites
404.html                # SPA-style fallback
landing/                # Separate landing page project (pocketpad-landing.vercel.app)
lib/                    # ES modules
  intelli/              #   core engine · bridge · nlp · assistant · llm · tools · agent
  lang/                 #   per-language analyzers (JS, Python, Go, Rust, C++, HTML/CSS)
vendor/                 # Vendored editor libs (local-first, CDN fallback)
scripts/fetch-vendor.py # Optional: refresh vendor/ from CDN
scripts/gen-sw-cache.py # Regenerate sw-cache.js after changing local assets
```

Libraries load from `vendor/` first; if a file is missing, they fall back to CDN.
The app waits for any in-flight CDN fallback before booting, so a missing local
asset can no longer abort start-up. To re-download vendor assets:

```bash
python3 scripts/fetch-vendor.py
```

After adding or removing a local asset, regenerate the offline precache list:

```bash
python3 scripts/gen-sw-cache.py
```

> **Note:** `sw-cache.js` is only re-installed by the browser when `sw.js`
> changes. Bump `CACHE` in `sw.js` when the precache manifest changes.

---

## License

Use and modify freely unless a separate license file is added.
