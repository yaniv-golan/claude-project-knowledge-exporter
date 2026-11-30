# Claude Project Knowledge Exporter

Back up the Context files, instructions, memory, and scheduled task definitions from a classic Claude project at `claude.ai/project/<uuid>` or `claude.ai/cowork/project/<uuid>` into one ZIP. The bookmarklet runs on demand in your signed-in Claude tab. This fork replaces the exporter originally published by [withLinda](https://github.com/withLinda/claude-project-knowledge-exporter).

## Install and export

1. Download [the offline installer](https://github.com/yaniv-golan/claude-project-knowledge-exporter/releases/latest/download/index.html) and open the downloaded HTML file in your browser. You can also open `index.html` directly from a local checkout.
2. Drag **Back up Claude project** to your bookmarks bar. The page also includes the bookmark address for manual installation.
   If upgrading, replace your old bookmark. Each bookmark stores its own copy of the exporter.
3. Open your project's main page on claude.ai. Click the bookmark. The backup starts automatically when the exporter finds one clear count in the visible **Context** header. If the page hides the count or shows conflicting totals, enter the expected count and choose **Start backup**. The centered dialog shows the current stage, filename, and processed count. Cancel or Escape stops the operation.
4. Wait for the results in the dialog. Expand the issue list for a partial backup. Choose **Download ZIP** and let your browser finish saving. The dialog keeps the download link available until you close it. A partial ZIP can still contain recoverable files.
5. In the saved ZIP, open `manifest.json` and compare the inventory with the Context list. Each item's outputs have a path, representation, byte length and SHA-256 digest. The optional local verifier checks the ZIP, counts and payload hashes with Python 3.

```sh
python3 tools/verify.py "$HOME/Downloads/My Project - Backup - 2026-12-01.zip" --expected 57
```

The verifier exits unsuccessfully for a partial export, a damaged archive or a count mismatch. These hashes check consistency within the downloaded archive. To establish that a served file is byte-identical to a pre-upload original, compare its digest with that original.

## What's inside

| Member | Contents |
| --- | --- |
| `files/0001/…` | One numbered directory per inventory entry. Safe Unicode filenames and separate directories preserve the mapping even for duplicate names. The manifest keeps each exact API name. |
| `served-file` output | Bytes obtained through Claude's file-content route or PDF route. The exporter checks available size and type metadata. |
| `stored-text` output | The string stored for a recognized text document, encoded as UTF-8 with its original line breaks, without generated headings or footers. |
| `extracted-text` output | A text representation of an upload or a document of uncertain original format. A text-only substitute marks the archive partial. |
| `documents.json` | The document records returned by Claude, with their text and metadata. |
| `overview.md` | A combined reading copy of available text entries. |
| `project/instructions.md` | The project's custom instructions, verbatim. |
| `project/memory.md` | The current project memory text returned by Claude. |
| `project/scheduled-tasks.json` | Project-linked tasks with their names, user prompts, cron schedules, enabled state, model and next run where available. |
| `manifest.json` | Expected and observed counts, project ID, members, checksums, and per-item or inventory problems. |

The exporter reads both document and file inventories and follows recognized continuation fields. It checks the project ID on the owning workspace, compares counts with server metadata when supplied, and joins records only when identifiers agree. An unsupported response or an inaccessible original is reported in the manifest. Linked sources that Claude omits from both endpoints can only be detected by reconciliation with Context. Matching counts alone cannot prove matching identities.

This version targets classic projects. Newer projects opened under `/code` use a different interface. The manifest records each project section as included, empty, or unavailable. Empty sections have no ZIP member. An unavailable section marks the backup partial while preserving recovered Context files. The filename uses the local date, for example `My Project - Backup - 2026-12-01.zip` or `My Project - Partial Backup - 2026-12-01.zip`.

The exporter requests project-specific memory. Claude lists Cowork scheduled tasks at workspace scope, so the exporter filters the response in memory by project UUID or its encoded task identifier. Only matching task definitions are archived. Restoring a schedule requires creating it separately. Run history, account memory, connector credentials, and server-generated system prompts are outside the export. The archive is assembled in browser memory using uncompressed ZIP32, so very large projects can exceed browser or ZIP limits. If the API changes or Claude blocks a download or redirect, check the partial manifest.

## Privacy and installation integrity

All API requests are same-origin GETs to Claude. The script uses the browser's normal authenticated session, verifies project ownership via metadata, and builds the download locally. It does not read cookie values or browser storage, inject network hooks, load external code, write to Claude, or log private content. Retain the downloaded installer if you want to keep using that version. The archive itself contains your private project data in unencrypted form.

## Development

Edit `claude_project_export_script.js` and regenerate the offline installer. The bookmark carries that exact script, URL-encoded. The generation check catches drift.

```sh
python3 tools/build.py
python3 tools/build.py --check
```

Browser regression tests use Node.js, Playwright Chromium, Python 3 and unzip. Install Playwright in a development environment, then run `node tests/export.cjs`. Alternatively set `PLAYWRIGHT_PATH` to an installed Playwright module and `CHROME_BIN` to a Chromium executable. Tests intercept network requests, exercise the installable bookmark URL, save the real ZIP and verify its contents. No Claude login is needed.
