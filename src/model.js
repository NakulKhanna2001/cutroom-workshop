/**
 * One homogeneous stock material. All dimensions are integer millimetres.
 * Width follows the stock grain. Disabling rotation preserves that axis.
 */
export function exampleJob() {
  return {
    sheet: { width: 2440, height: 1220 },
    kerf: 3,
    parts: [
      { id: 'Cabinet side', width: 1120, height: 560, quantity: 2, canRotate: false },
      { id: 'Shelf', width: 740, height: 540, quantity: 2, canRotate: true },
      { id: 'Cabinet base', width: 740, height: 560, quantity: 1, canRotate: false },
      { id: 'Toe kick', width: 740, height: 85, quantity: 1, canRotate: false }
    ]
  };
}

function integer(value, name, low, high) {
  if (!Number.isSafeInteger(value) || value < low || value > high) {
    throw new Error(`${name} must be a whole number from ${low} to ${high}.`);
  }
  return value;
}

export function expandJob(job) {
  const sheetWidth = integer(job?.sheet?.width, 'Sheet width (mm)', 1, 10000);
  const sheetHeight = integer(job.sheet.height, 'Sheet height (mm)', 1, 10000);
  integer(job.kerf, 'Blade width (mm)', 0, 100);
  if (!Array.isArray(job.parts) || job.parts.length < 1 || job.parts.length > 60) {
    throw new Error('Enter between 1 and 60 panel rows.');
  }
  const ids = new Set();
  const pieces = [];
  for (const [index, row] of job.parts.entries()) {
    const label = `Panel ${index + 1}`;
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    if (!id || id.length > 60 || /[\u0000-\u001f\u007f]/u.test(id)) {
      throw new Error(`${label} needs a single-line name of 1 to 60 characters.`);
    }
    if (ids.has(id)) throw new Error(`The panel name "${id}" appears twice. Combine quantities or use distinct names.`);
    ids.add(id);
    const width = integer(row.width, `${id} width (mm)`, 1, 10000);
    const height = integer(row.height, `${id} height (mm)`, 1, 10000);
    const quantity = integer(row.quantity, `${id} quantity`, 1, 60);
    if (typeof row.canRotate !== 'boolean') throw new Error(`${id} needs a true/false rotation setting.`);
    const fits = width <= sheetWidth && height <= sheetHeight;
    const fitsRotated = row.canRotate && height <= sheetWidth && width <= sheetHeight;
    if (!fits && !fitsRotated) throw new Error(`"${id}" will not fit on this sheet in any allowed orientation.`);
    if (pieces.length + quantity > 60) throw new Error('A cutting order can have at most 60 pieces in total.');
    for (let instance = 1; instance <= quantity; instance++) {
      pieces.push({ id, instance, width, height, canRotate: row.canRotate });
    }
  }
  return pieces;
}
