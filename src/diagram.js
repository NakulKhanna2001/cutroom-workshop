const svgNamespace = 'http://www.w3.org/2000/svg';
const fills = ['#e6bb83', '#efd0a1', '#e8c496', '#e3b783', '#f0d5ad', '#dab17f'];

function svg(tag, attributes = {}, value) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [name, attr] of Object.entries(attributes)) element.setAttribute(name, attr);
  if (value !== undefined) element.textContent = value;
  return element;
}

function line(x1, y1, x2, y2, className) {
  return svg('line', {x1, y1, x2, y2, class: className});
}

function patternDefinitions(key) {
  const definitions = svg('defs');
  const hatch = svg('pattern', {id: key + '-hatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse'});
  hatch.append(
    svg('rect', {width: 7, height: 7, fill: '#e6e9e7'}),
    svg('path', {d: 'M-2 2 2 -2 M0 7 7 0 M5 9 9 5', fill: 'none', stroke: '#a1afa9', 'stroke-width': 1.05})
  );
  const grain = svg('pattern', {id: key + '-grain', width: 243, height: 93, patternUnits: 'userSpaceOnUse'});
  grain.append(svg('path', {
    d: 'M-12 9c50-4 79 4 133 1s91-2 141 0M15 15c32-2 58 1 73 0m48-11c27-1 47-2 82 0M-6 42c46 1 66 1 98-1s55-3 88-1m12 2 42 1M-9 69c62 1 72-3 100-4s78 4 104 2 47-2 65-1M52 75c31-3 48-3 75-2m34 9c26 2 39 1 53 0',
    fill: 'none', stroke: '#7e522c', 'stroke-width': .8, opacity: .18
  }));
  definitions.append(hatch, grain);
  return definitions;
}

function addDimensions(drawing, x, y, width, height, stock) {
  const dimensions = svg('g', {class: 'dimension-marks'});
  dimensions.append(
    line(x, y - 11, x, y - 26, 'dimension-tick'), line(x + width, y - 11, x + width, y - 26, 'dimension-tick'),
    line(x, y - 19, x + width, y - 19, 'dimension-rule'),
    line(x - 11, y, x - 26, y, 'dimension-tick'), line(x - 11, y + height, x - 26, y + height, 'dimension-tick'),
    line(x - 19, y, x - 19, y + height, 'dimension-rule'),
    svg('text', {x: x + width / 2, y: y - 30, class: 'dimension-text'}, stock.width + ' mm'),
    svg('text', {transform: 'translate(' + (x - 30) + ' ' + (y + height / 2) + ') rotate(-90)', class: 'dimension-text'}, stock.height + ' mm')
  );
  drawing.append(dimensions);
}

function rectFor(item, geometry) {
  return {
    x: geometry.x + item.x * geometry.scale,
    y: geometry.y + item.y * geometry.scale,
    width: item.width * geometry.scale,
    height: item.height * geometry.scale
  };
}

function addPiece(drawing, piece, geometry, info, key) {
  const rect = rectFor(piece, geometry);
  const group = svg('g');
  const dimension = piece.width + ' × ' + piece.height;
  group.append(
    svg('title', {}, info.code + ' · ' + piece.id + ' · ' + dimension + ' mm' + (piece.rotated ? ' · Rotated 90°' : '') + ' · ' + piece.path),
    svg('rect', {...rect, fill: fills[info.index % fills.length]}),
    svg('rect', {...rect, fill: 'url(#' + key + '-grain)', class: 'piece-outline'})
  );
  const center = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
  const vertical = rect.width < 86 && rect.height > rect.width * 2;
  const space = vertical ? rect.height : rect.width;
  const depth = vertical ? rect.width : rect.height;
  if (space > 15 && depth > 12) {
    const textGroup = svg('g', {transform: 'translate(' + center.x + ' ' + center.y + ')' + (vertical ? ' rotate(-90)' : '')});
    const label = info.code + ' · ' + piece.id;
    const fontSize = Math.min(20 * geometry.typeScale, Math.max(15, space / 9), depth * .53);
    const dimensionSize = 14 * geometry.typeScale;
    const fullLabelFits = label.length * fontSize * .56 + 14 < space;
    const displayName = fullLabelFits ? label : info.code;
    const showDimensions = depth >= (fontSize + dimensionSize) * 1.15 && (dimension.length + 2) * dimensionSize * .55 + 8 < space;
    textGroup.append(svg('text', {x: 0, y: showDimensions ? -3 : fontSize * .32, 'font-size': fontSize, class: 'diagram-part-name'}, displayName));
    if (showDimensions) {
      const detail = dimension + (piece.rotated ? ' ↻' : '');
      textGroup.append(svg('text', {x: 0, y: dimensionSize + 3, 'font-size': dimensionSize, class: 'diagram-part-size'}, detail));
    }
    group.append(textGroup);
  }
  drawing.append(group);
}

function addOffcut(drawing, offcut, geometry, key) {
  const rect = rectFor(offcut, geometry);
  const group = svg('g');
  group.append(
    svg('title', {}, 'Offcut · ' + offcut.width + ' × ' + offcut.height + ' mm · ' + offcut.path),
    svg('rect', {...rect, fill: 'url(#' + key + '-hatch)', class: 'offcut-outline'})
  );
  const vertical = rect.width < 75 && rect.height > rect.width * 2;
  const length = vertical ? rect.height : rect.width;
  const depth = vertical ? rect.width : rect.height;
  const typeSize = 13 * geometry.typeScale;
  if (length >= 85 && depth >= typeSize * 1.6) {
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const size = offcut.width + ' × ' + offcut.height;
    const label = size.length * typeSize * .55 + 70 < length ? 'Offcut · ' + size : 'Offcut';
    group.append(svg('text', {
      transform: 'translate(' + x + ' ' + y + ')' + (vertical ? ' rotate(-90)' : ''),
      y: typeSize * .32, 'font-size': typeSize, class: 'diagram-offcut'
    }, label));
  }
  drawing.append(group);
}

function cutLine(cut, geometry) {
  const rect = rectFor(cut, geometry);
  const offset = (cut.at + cut.kerfUsed / 2) * geometry.scale;
  if (cut.axis === 'x') return [rect.x + offset, rect.y, rect.x + offset, rect.y + rect.height];
  return [rect.x, rect.y + offset, rect.x + rect.width, rect.y + offset];
}

function highlightCut(drawing, cut, geometry) {
  const [x1, y1, x2, y2] = cutLine(cut, geometry);
  drawing.append(line(x1, y1, x2, y2, 'cut-highlight'));
  const labelWidth = cut.number >= 100 ? 69 : 61;
  const labelX = Math.min(900 - labelWidth - 5, Math.max(5, (x1 + x2 - labelWidth) / 2));
  const labelY = Math.min(geometry.y + geometry.height - 23, Math.max(geometry.y, (y1 + y2) / 2 - 12));
  drawing.append(svg('rect', {x: labelX, y: labelY, width: labelWidth, height: 24, rx: 3, fill: '#125d9a'}));
  drawing.append(svg('text', {x: labelX + labelWidth / 2, y: labelY + 16, class: 'highlight-label'}, 'Cut ' + cut.number));
}

export function makeDiagram(sheet, stock, partInfo, key, index, selectedCut = null, displayWidth = 900) {
  const width = 900;
  const height = Math.min(620, Math.max(330, Math.round((width - 118) * stock.height / stock.width + 88)));
  const scale = Math.min((width - 118) / stock.width, (height - 88) / stock.height);
  const boardWidth = stock.width * scale;
  const boardHeight = stock.height * scale;
  const typeScale = Math.min(1.75, Math.max(1, (width / displayWidth) ** .62));
  const geometry = {scale, typeScale, x: (width - boardWidth) / 2 + 9, y: (height - boardHeight) / 2 + 12, width: boardWidth, height: boardHeight};
  const drawing = svg('svg', {viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-labelledby': key + '-title ' + key + '-desc', class: 'cut-diagram'});
  drawing.append(
    svg('title', {id: key + '-title'}, 'Cutting diagram for sheet ' + (index + 1)),
    svg('desc', {id: key + '-desc'}, stock.width + ' by ' + stock.height + ' millimetres, with ' + sheet.pieces.length + ' panels and ' + sheet.cuts.length + ' cuts. Coordinates and dimensions are listed below.'),
    patternDefinitions(key)
  );
  addDimensions(drawing, geometry.x, geometry.y, boardWidth, boardHeight, stock);
  const board = {x: geometry.x, y: geometry.y, width: boardWidth, height: boardHeight};
  drawing.append(svg('rect', {...board, fill: '#3e5664'}));
  sheet.offcuts.forEach(offcut => addOffcut(drawing, offcut, geometry, key));
  sheet.pieces.forEach(piece => addPiece(drawing, piece, geometry, partInfo.get(piece.id), key));
  for (const cut of sheet.cuts) drawing.append(line(...cutLine(cut, geometry), 'saw-line'));
  drawing.append(svg('rect', {...board, fill: 'none', class: 'sheet-outline'}));
  if (selectedCut !== null) {
    const cut = sheet.cuts.find(item => item.number === selectedCut);
    if (cut) highlightCut(drawing, cut, geometry);
  }
  return drawing;
}
