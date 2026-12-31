# Bathroom Collection — Product Catalogue

Multi-brand sanitaryware e-catalogue built from manufacturer PDF catalogues and official technical drawings.

**Live site:** https://fuchow9579.github.io/bathroom-catalog/

## Current Contents
- **TOTO** — 161 products
  - **Toilets (59):** Smart Toilet (9), Close Coupled (18), Wall Hung (13), Back to Wall (8), One Piece (6), WASHLET Seat (5)
  - **Basins (93):** Countertop (48), Under-Counter (18), Semi-Recessed (10), Wall Hung (9), Self-Rimming (4), Pedestal (3), Floor Standing (1)
  - **Bathtubs (9):** Free-Standing (6), Apron (3)
- **Technical Drawings:** 154 / 161 official drawings sourced from TOTO Hong Kong (`hk.toto.com/en`)
- **Features:**
  - Browse by category or by brand
  - Hierarchical **Brand → Series → Sub-series** filter tree (e.g. `TOTO → NEOREST → NEOREST AS / LS / NX / RS / WX`)
  - Collapsible spec filter accordions, active filter chips, search, and sort
  - Product detail pages with specs, zoomable photos & technical drawings
  - Custom **Replace image / Replace drawing** buttons (stored locally in IndexedDB)

## Structure
- `index.html`, `assets/`, `data/catalog.js`, `images/` — Static website served directly by GitHub Pages
- `raw-data/` — Extracted JSON datasets & official TOTO HK metadata
- `tools/` — Python scripts used to extract PDFs, fetch official drawings, and rebuild `data/catalog.js`
