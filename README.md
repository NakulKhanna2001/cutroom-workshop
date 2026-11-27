# Cutroom Workshop

Cutroom plans cabinet jobs against the sheets and remnants a workshop actually owns. Save an order, preview its cuts, then record completion. Usable offcuts enter the stockroom with a link to the job that produced them. Open a second job to see where that material goes next.

![Stock history showing a cabinet offcut used for a subsequent drawer job](docs/workshop-stock.png)

## Run the workshop

Use Node.js **22.13 or later**. From the project directory, run:

```sh
npm start
```

Open [the workshop](http://127.0.0.1:4173/). Jobs, inventory, previews and completed cut records live in SQLite on your machine. Its default location is `.workshop/workshop.sqlite`. Set `WORKSHOP_DB` to choose another database, or `PORT` to use another local port. On a fresh database, the sample button creates a separate pair of jobs and matching stock. Opening the sample again reopens the same work.

### Try the two-job example

1. Choose **Try sample workshop** and preview **Entryway cabinet**. The 900 × 500 mm side comes from a full sheet. A 590 × 270 mm shelf comes from a shop remnant.
2. Inspect the diagrams and numbered cuts. Completing the job consumes those two physical items. The stockroom records each returned rectangle with both sides at least 100 mm.
3. Open **Drawer divider** and preview it. Its 220 × 160 mm panel fits a remnant from the first job. Open the stock record to trace the material back to its source job.

The **Jobs** view keeps editable drafts and completed cut records. **Stock** tracks individual sheets and offcuts, with dimensions, material, thickness and source. Previewing leaves inventory available. Completion records the selected stock, final cut plan and returned offcuts in one database transaction. If two jobs preview the same item, only one can consume it. Retrying a successful completion returns the original receipt.

### How real-stock planning works

Material and thickness must match, and panel rotation follows the order's grain settings. The allocator prefers fewer full sheets, then less total stock area, then fewer stock items. It searches exactly when the job has at most seven physical panels and the inventory contains at most twelve matching available items. Larger searches use a deterministic heuristic. Every chosen sheet passes the same independent cut-by-cut geometry replay as the standalone calculator. A preview can fail when the available stock cannot supply an order; heuristic failures carry that qualification.

| Part of the project | Responsibility |
|---|---|
| [Inventory allocator](src/workshop-planner.js) | Assigns panel instances across real stock of different sizes, preserves their identity and verifies their geometry. |
| [SQLite workshop store](workshop/store.js) | Saves revisions and previews, checks stale work, records completed jobs and offcut provenance. |
| [Local HTTP API](workshop/http.js) | Exposes jobs, inventory, previews and completion to the browser. |
| [Workshop screens](workshop.html) | Job editing, stock intake, cutting diagrams, completion receipts and printing. |

Run `npm test` to exercise the geometry, allocation, storage and HTTP paths. The integration tests run in temporary databases and cover a complete two-job offcut transfer.

For the browser regression check, install the development tools and Chromium once:

```sh
npm ci
npx playwright install chromium
npm run test:browser
```

This check opens two independent job views, completes competing previews, recovers from stale stock, imports a calculator order, and prints the completed cut record. All test stock and jobs live in a temporary database.

## Use the separate sheet calculator

The [sheet calculator](http://127.0.0.1:4173/planner) plans against repeated sheets of one size. Its [standalone HTML](dist/sheet-cutting-planner.html) also works by double-clicking the downloaded file. Select a cut number to highlight it and use **Print plan** to print every sheet.

![The calculator's six-panel cabinet order on one plywood sheet](docs/cabinet-preview.png)

The example cabinet has six pieces and uses a **2440 × 1220 mm** sheet with a **3 mm** blade. The generated layout uses **one sheet and ten cuts**. Finished panels cover **85.02%** of the stock. The rest is accounted for as offcuts and material removed by the blade. [View the one-page cut sheet](docs/cabinet-cut-sheet.pdf).

To see why blade width matters, use **Open order** with [the two-door example](examples/kerf-demo.json). Two 600 mm doors would fill a 1200 mm sheet exactly with zero kerf. At 3 mm, they need two sheets. Use **Save order** to keep an edited panel list for later or to run it through the CLI.

## Read the cutting instructions

- Enter finished panel dimensions in whole millimetres. Panel width follows the stock grain. Enable **Allow 90°** for a panel when a quarter-turn is acceptable.
- The numbered steps identify the current workpiece and the measurement from its **left** or **top** edge. Its orientation stays as drawn; the coordinate does not carry over from a previous piece.
- `S1` is the first sheet. After a vertical cut, `.A` is on the left and `.B` is on the right. After a horizontal cut, `.A` is above and `.B` is below. The blade takes material from the B side. When the blade consumes the entire remaining margin, only A remains.
- Panel placements, offcut sizes and stock coordinates appear beneath the cut sequence. The printed diagrams are dimensioned illustrations. Use the measurements in the instructions.

## What the optimizer guarantees

| Order size | Search | Meaning of the result |
|---|---|---|
| 1–7 individual pieces | Exact | Minimum number of identical sheets for the allowed orientations and full-span cuts. |
| 8–60 individual pieces | Heuristic | A feasible cutting plan and a lower bound on the sheets required. If they coincide, the sheet count is proven optimal. |

The exact search constructs two rectangular groups at a time, either beside or above one another with a blade-width gap. Every guillotine layout can be decomposed this way by following its cuts back to its root. For each subset of panels, the solver keeps shapes that can offer a smaller width or height than the alternatives. It then finds the smallest partition into groups that fit on full sheets.

The larger search tries multiple deterministic orders and cutting directions. Its lower bound uses part area, blade spacing and sets of panels that cannot share a sheet. A separate verifier replays the actual cut tree from the stock rectangle, checks every requested instance and orientation, and accounts for the entire sheet as finished material, offcuts or blade loss.

The model covers rectangular panels, identical stock, square factory edges and an edge trim where the blade may overhang. Allowances for damaged edges, finishing and grain-pattern matching belong in the supplied dimensions. The exact objective is the **sheet count**. Cut count and the resale value of offcuts are separate objectives.

## Compare a hand-made layout

```sh
node cli.js compare examples/shelves.json examples/separate-sheets.json
```

The supplied layout cuts two 400 × 300 mm shelves from separate sheets. The generated plan fits both on one 1000 × 300 mm sheet with a 3 mm blade. Both layouts must pass replay before comparison.

```sh
node cli.js example > cabinet.json
node cli.js plan cabinet.json > cabinet-plan.json
node cli.js verify cabinet.json cabinet-plan.json
npm test
```

The tests include exhaustive small-board comparisons, locked and rotatable panels, zero-width and overhanging edge cuts, large orders, invalid inputs and deliberately altered cut plans. The CLI test runs these commands from outside the source directory.

## Export a single HTML file

To regenerate the portable copy, run the optional build tool:

```sh
npm exec --yes --package=esbuild@0.28.2 -- node scripts/standalone.js
```

Open `dist/sheet-cutting-planner.html` directly. The exported file contains its styles, diagrams and solver.
