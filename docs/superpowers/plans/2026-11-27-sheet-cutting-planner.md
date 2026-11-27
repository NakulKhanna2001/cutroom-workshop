# Sheet Cutting Planner implementation plan

**Goal** — Turn a cabinet cut list into verified, printable guillotine cuts. [Design and geometry contract](../specs/2026-11-27-sheet-cutting-design.md)

**Architecture** — An input model expands quantities. The optimizer produces cut trees. A separate replay walks them from full stock down to finished pieces. Browser and CLI use the same verified result.

| Deliverable | Implementation | Acceptance check |
|---|---|---|
| Job model and workshop example | `src/model.js`, `tests/model.test.js` | Fresh sample orders are independent. Oversize, ambiguous and invalid rows get an actionable error before planning. |
| Small-order exact search and large-order estimate | `src/solver.js`, `tests/solver.test.js` | Run independent exhaustive checks on tiny boards, test kerf and rotation toggles, and exercise the 60-piece limit. |
| Independent replay and measurements | `src/verify.js`, `tests/verify.test.js` | Reject incorrect dimensions, duplicate pieces and illegal cuts. All areas balance and each cut references an existing workpiece. |
| Editable layout and print packet | `index.html`, browser modules and CSS | In a browser, edit stock and parts, read errors, recover, change sheets and print. Verify all sheets and their cuts make it into the printout. |
| Runnable CLI and example comparison | `cli.js`, `examples/`, `tests/cli.test.js` | Plan and replay the default order, then compare the supplied two-sheet layout with the best one-sheet plan. |
| Final verification | Node test runner and isolated Chromium | Run the whole suite and check desktop, narrow-screen and printed output against the source geometry. |
