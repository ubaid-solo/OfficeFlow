# OfficeFlow

An offline-first personal office/project manager, built with plain HTML, CSS and JavaScript. The web version runs on GitHub Pages without a backend or paid API.

## Features

- Searchable project card dashboard.
- Tasks: To do / Done drag-and-drop, details, priority, due date, edit and reopen.
- Articles: Topic / Doing / Done drag-and-drop, notes and reference URL.
- Research / Competitors: title, URL, notes, searchable file attachments.
- Audit: issue type, severity, status, affected URL, notes and evidence.
- Strategy: category, status, text plans, URL and attachments.
- JSON export/import with attachments. Existing OfficeFlow blog records migrate to Articles.

## Run

Open `index.html` in a modern browser or run `python run.py`. On Windows, double-click `Start OfficeFlow.bat`.

GitHub Pages: under Settings → Pages, choose **Deploy from a branch**, `main`, and `/(root)`. A private repository requires an eligible GitHub plan. The hosted site itself may be public.

## Data

Project records and attachments are stored in this device's browser (localStorage and IndexedDB); no workspace data is uploaded to GitHub. Attachments are limited to 50 MB each and subject to browser quota. Export a backup before switching browsers, devices, or URLs. Localhost data does not automatically transfer to a GitHub Pages origin: export from localhost and import at the hosted URL. This app has no multi-user login or cross-device synchronization.

OfficeFlow was restored from the approved workspace specification and prior source code discussion when the original ZIP was not available.
