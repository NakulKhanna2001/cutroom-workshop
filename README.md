# Sheet Cutting Planner

Enter your cabinet panels, sheet dimensions and blade width. The planner shows where each part goes, which pieces may turn through 90°, and the order of full-length cuts. Select a cut number to highlight it on the sheet. **Print plan** produces diagrams and numbered instructions for every sheet in the order.

![The sample cabinet order on a single plywood sheet](docs/cabinet-preview.png)

## Open the workbench

The [standalone HTML](dist/sheet-cutting-planner.html) contains the complete app. Download it, then open the file in your browser. It works offline. To run the source locally, use Node.js 20 or later.

```sh
npm start
```

Open [the local workbench](http://127.0.0.1:4173/). The server binds to your own machine. The app and tests use the Node and browser standard libraries.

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
