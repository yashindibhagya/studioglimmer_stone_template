# Glimmer Studio

Turns an image into an exact rhinestone placement plan for a physical canvas: where every stone
goes (in millimetres), which size and colour it is, how many to buy, what it costs, and a
true-size template to print.

Everything is measured in millimetres. Pixel sizes are never used as physical sizes, and every
quantity is counted from the stone records themselves, never estimated.

## Run it locally

Requirements: Node 22 or newer, pnpm, PostgreSQL 15 or newer.

```bash
pnpm install
createdb glimmer_studio
cp .env.example .env          # then set DATABASE_URL to your Postgres user
pnpm prisma migrate deploy    # creates the tables
pnpm prisma generate          # generates the database client into src/generated
pnpm dev                      # http://localhost:3000
```

The first request creates the studio account and a starter stone library (six sizes, SS6 to SS30, and
nine colours), which you can edit under Stone Library.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` then `pnpm start` | Production build and server |
| `pnpm test` | Unit tests (97) for the placement engine, calculations, exports and editor |
| `pnpm typecheck` | TypeScript check |
| `pnpm lint` | ESLint |

Uploaded images and thumbnails are stored on disk under `STORAGE_DIR` (default `./storage`).

## What it does

1. **New Design** is a seven-step wizard: upload image, canvas size, stone sizes, colours,
   placement settings, generate, review and export. It saves as you go and can be reopened at
   any step.
2. **Design Editor** shows every stone on a zoomable canvas with rulers. Select, move, add,
   delete, recolour, resize and duplicate stones, with undo and redo. Spacing and canvas-edge
   rules are enforced while editing (and can be switched off). Nothing is written until Save.
3. **Production report** gives quantities by colour, by size and by both, a stock check against
   inventory, purchase quantities with wastage, and a cost and pricing summary.
4. **Exports**: true-size tiled PDF template (rulers, crop marks, overlap, legend), SVG in mm,
   PNG at 150/300/600 dpi, CSV of every stone, Excel report, JSON. SVG, PNG, CSV, PDF and JSON
   can be limited to one colour or one size.
5. **Stone Library**, **Inventory** (with a purchase / production / adjustment history) and
   **Settings** (units, currency, paper size, printer calibration).

## Architecture

```
src/core/        Domain logic. Pure TypeScript, no React, no DOM, no database. All tests target this.
  units.ts         mm / cm / inch conversion, printable area, pixel-to-mm mapping
  image/           crop, rotate, brightness, contrast, grayscale, invert, threshold, edges, background removal
  color.ts         OKLab colour matching to the stone palette
  spatial.ts       uniform-grid spatial index used for every collision test
  placement/       analysis, outline tracing, the placement engine, clearance rules, design validation
  stats.ts         counts and purchase quantities      inventory.ts / cost.ts   stock check and costing
  export/          SVG, CSV, JSON, PDF (pdf-lib), XLSX (exceljs)
src/workers/     Web Worker that runs generation off the main thread
src/server/      Prisma client, the single-user seam, file storage, request validation (zod)
src/app/api/     Route handlers (projects, stones, images, library, inventory, settings)
src/app/         Pages          src/components/   UI, wizard steps, editor canvas and panels
src/lib/         Browser-side glue: API client, editor store and edit operations, renderers, exporters
prisma/          Schema and migrations
```

The placement engine is a function: `generatePlacement(image, config, sizes, colours) → stones`.
It knows nothing about the UI and runs identically in the browser worker and in tests.

### How placement works

1. The adjusted image is resampled to an analysis grid sized from the canvas in mm, and each
   pixel is matched to the nearest enabled stone colour in OKLab space. Rarely used colours are
   dropped until the palette is within the chosen maximum.
2. A colour-region map, an edge map and a distance-to-edge map (in mm) are built.
3. Pixels along the border between two colours are blends of both; they are reassigned to a
   neighbouring colour so they cannot be mistaken for a third stone colour.
4. Thin strokes (lettering, line art, frames too narrow for two rows of stones) are reduced to
   their centre line and get a single continuous row of stones in the stroke's colour.
5. Mixed mode then fills each colour region from its edge inwards with rows that follow its
   outline (the first row sits just inside the edge), fills the background with a honeycomb, and
   sweeps a fine grid for remaining gaps. A stone is only placed where it fits inside the colour
   region under its centre, measured with an exact distance transform, so stones never straddle
   two colours. The other modes use a lattice (and, in detail mode, outlines along edges) with
   the stone colour taken from the majority of the image under the stone.
6. Every candidate is checked for canvas bounds and for collision against already placed
   stones through the spatial index, using the clearance for that pair of sizes.
7. Isolated stray stones are optionally removed, and stones are numbered in reading order.

Modes: grid, honeycomb, outline, detail, mixed, portrait (shading from stone density, `src/core/placement/portrait.ts`) and manual. Sizing: automatic, manual or hybrid
(default). Coordinates are rounded to 0.001 mm and the rounding is accounted for in spacing,
so a generated design never fails its own validation.

### Data model

`User`, `Project`, `StoneSize`, `StoneColor`, `DesignStone` (one row per stone: sequence, x, y,
diameter, size, colour, rotation, active/deleted), `Inventory`, `InventoryTransaction`,
`ProjectExport`. Saving a design replaces its stones in one transaction.

## Differences from the original specification

These were deliberate; the behaviour asked for is implemented, with different parts underneath.

| Specified | Built instead | Why |
| --- | --- | --- |
| Konva.js editor | Custom Canvas 2D renderer | A node per stone is too slow at tens of thousands of stones. Stones are drawn in batches per colour and only the visible ones, found through the spatial index. |
| OpenCV.js | Hand-written pixel operations | Runs in Node (so it is unit tested) and in the worker, with no multi-megabyte download. |
| shadcn/ui CLI | Small hand-written components in the same style | Fewer dependencies. |
| Supabase storage | Local disk behind `src/server/storage.ts` | Runs with no cloud account. One file to replace for cloud storage. |
| Server-side exports | Generated in the browser | No server round trip for large files. The server records that an export happened, not the file. |

## Not implemented

- **Login and multiple users.** There is one built-in studio account. All data is already keyed
  by user, and `getCurrentUser()` in `src/server/user.ts` is the single place to add sign-in.
  Do not expose this app to the internet until that is done: anyone who can reach it can use it.
- **Cloud file storage and deployment configuration.**
- **AI-assisted image preparation** (subject detection, automatic clean-up). Background removal
  is colour-based from the image corners, which suits flat backgrounds only.
- **Stored export files and export history downloads.** Exports are produced on demand.
- **Non-round stones.** The data model has a rotation field, but every stone is treated as round.
- **Touch gestures** in the editor (pinch zoom). Mouse, trackpad and keyboard are supported.
- **Browser end-to-end tests in the repository.** The flows were exercised in headless Chrome
  during development, but only the unit tests are checked in.

## Printing at true size

PDF templates must be printed at 100% ("Actual size"), not "Fit to page". Each page carries a
ruler to check with a real one. If your printer is slightly off, print the calibration page
from Settings, measure it, and enter the measured lengths; exports are then corrected to match.

## Editor shortcuts

`V` select · `M` move · `A` add · `D` delete · `C` colour · `S` size · `H` pan (or hold Space) ·
arrows nudge 0.1 mm (Shift: 1 mm) · Delete · Ctrl/Cmd+Z undo · Ctrl/Cmd+Shift+Z redo ·
Ctrl/Cmd+A select all · Ctrl/Cmd+D duplicate · Ctrl/Cmd+S save · `+` `-` zoom · `0` fit ·
Ctrl/Cmd+scroll zooms at the cursor.
