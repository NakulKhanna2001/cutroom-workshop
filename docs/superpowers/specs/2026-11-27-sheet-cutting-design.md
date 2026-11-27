# Sheet Cutting Planner

A cabinet maker enters one stock sheet size, one blade width and a list of rectangular parts. They can inspect the sheet diagram, identify the workpiece for each cut and take a printable sequence to the shop. A visitor can compare a hand-authored cut tree with the generated result using the CLI.

## Geometry and scope

- Use integer millimetres, identical sheets of one material, a grain axis along sheet width, and a per-panel permission to rotate by 90 degrees. Stock and part dimensions range from 1 to 10,000 mm. Blade width ranges from 0 to 100 mm.
- A cut crosses the entire current rectangle at a measured distance from its left or top edge. It divides that workpiece into A and B. A blade may overhang the outer edge when trimming away a strip narrower than the blade.
- Each finished rectangle must equal the requested size. The sum of finished area, offcut area and material consumed by the blade must equal stock area. The objective is the number of sheets used.
- Search exhaustively through guillotine arrangements for orders of 1–7 individual pieces. Use deterministic heuristic packing for 8–60. Every returned arrangement goes through a separate geometry replay.

## Delivery

Use a dependency-free browser app so an order stays on the user's machine. A full cut tree makes rotation, tool loss and piece identities independently inspectable; a picture or a list of packed rectangles alone would omit the cutting sequence. The editable screen, printable packet and command line consume the same verified geometry.

## Acceptance

Run the six-piece cabinet order, a layout with a narrow edge trim, a grain-locked order, a multi-sheet order and an invalid order through the appropriate entry points. Compare exact results against independent small-grid enumeration. Print every sheet from the browser, including cut sequences, when viewing a multi-sheet order.
