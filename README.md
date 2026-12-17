# SPL 7 Ahmedabad — Cricket Auction Management Portal

**Sol Gaam Leva Patidar Unity**

A live, responsive cricket auction management portal built with **HTML5, CSS3, Vanilla JavaScript**, **Google Apps Script**, and **Google Sheets** — designed for zero-cost static hosting on **GitHub Pages** or **Netlify**.

## Features
- **Executive Dashboard**: Primary focus on **JS COMPANY** (`100 CR` purse, `Akshay (Captain)` & `Vishwa (Vice Captain)` fixed players, `2/12` starting squad), plus tournament-wide stats, latest auction activity, all-team spending comparison, and category-wise breakdown.
- **Live Auction Entry**: Searchable player combobox (`P001 – Player Name (Village)`), auto-filled player metadata, `Sold To` team dropdown with live remaining purse/slots, CR & Lakh dual-unit input (`1 CR = 100 Lakh`, `0.25 Lakh = 0.0025 CR`, `0.75 Lakh = 0.0075 CR`), quick-bid chips, and full client + server validation.
- **Player Register**: Searchable & filterable 170-player pool with dynamically calculated `Auction Status`, `Sold To`, and `Sold Price`.
- **Team Comparison**: Auto-calculated standings, remaining budgets, remaining squad slots, category mix, sorting, and interactive charts.
- **Team Detail**: Per-franchise squad roster, fixed players, purchased players table, and cumulative budget burn-down history.
- **Near-Live Sync**: Lightweight 4-second polling with visibility-aware pause/resume and `LockService` atomic server writes.

## Project Structure
```
SPL7/
├── index.html                  # App shell, hero header, sidebar & mobile nav
├── config.js                   # Paste your Google Apps Script Web App URL here
├── css/
│   └── styles.css              # Deep navy & gold executive sports theme
├── js/
│   ├── currency.js             # Exact micro-CR arithmetic & CR/Lakh formatters
│   ├── api.js                  # Google Apps Script GET/POST client
│   ├── store.js                # Central state calculator & 4s polling engine
│   ├── charts.js               # Pure SVG comparison & budget burn-down charts
│   ├── ui.js                   # Toasts, modals, skeletons, connection indicator
│   ├── app.js                  # Hash router & app initialization
│   └── pages/
│       ├── dashboard.js
│       ├── auction-entry.js
│       ├── player-register.js
│       ├── team-comparison.js
│       └── team-detail.js
├── apps-script/
│   └── Code.gs                 # Google Apps Script Web App backend
└── docs/
    └── SETUP_AND_DEPLOYMENT.md # Sheets schema, deployment & test checklist
```

## Quick Start
Follow [`docs/SETUP_AND_DEPLOYMENT.md`](docs/SETUP_AND_DEPLOYMENT.md) to set up Google Sheets, deploy `apps-script/Code.gs`, paste your Web App `/exec` URL into `config.js`, and publish on GitHub Pages or Netlify.
