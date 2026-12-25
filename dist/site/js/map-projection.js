export function toPx(wx, wz, block) {
  const sc = block.scale;
  const px = block.center_x + wx * sc;
  if (block.pd_pieces?.length) {
    // Piecewise-linear projection for procedural dungeons (stacked deepest=top, entrance=bottom).
    // Tuple: [connect_z, rangeSize, pixel_y_start, pixel_y_entrance, pixel_y_entrance_v]
    const pieces = block.pd_pieces;
    // Ranges descend from the entrance. A connector gap still belongs
    // to the preceding image segment until the next connect_z. Project
    // from its virtual entrance, then clamp to that segment's own bounds.
    let piece = pieces[0];
    for (const p of pieces) {
      if (wz > p[0]) break;
      piece = p;
      if (wz >= p[0] + p[1]) break;
    }
    const localZ = wz - piece[0];
    const py = Math.max(piece[2], Math.min(piece[3], piece[4] + localZ * sc));
    return [px, py];
  }
  const scz = block.scale_z || sc;
  return [px, block.center_y + wz * scz];
}

export function fromPx(px, py, block) {
  const sc = block.scale;
  const wx = (px - block.center_x) / sc;
  if (block.pd_pieces?.length) {
    for (const piece of block.pd_pieces) {
      if (py < piece[2] || py > piece[3]) continue;
      const wz = piece[0] + (py - piece[4]) / sc;
      // Some image margins have no inverse. Never show a world position
      // that would place the cursor on a different floor.
      if (Math.abs(toPx(wx, wz, block)[1] - py) <= 0.5) return [wx, wz];
    }
    return null;
  }
  const scz = block.scale_z || sc;
  return [wx, (py - block.center_y) / scz];
}
