type Label = { name: string; x: number; y: number }
type Size = { width: number; height: number }
export type LabelSizes = Size & { tags: Map<string, Size> }

// The anchor is the projected centre of a car's roof in percentages.
// Work in CSS pixels so changing the racing resolution has no effect.
export function placeLabels(labels: Label[], screen: LabelSizes) {
  const { width, height, tags } = screen
  if (!width || !height || labels.some((l) => !tags.has(l.name))) return labels
  const placed: { left: number; top: number; right: number }[] = []
  const gap = 3
  // Give the nearest car its anchor. Move a farther tag just high enough
  // to clear it. Beside the mirror, also consider either side of the pack.
  const order = [...labels].sort((a, b) => b.y - a.y)
  const result = order.map(({ name, x, y }) => {
    const { width: w, height: h } = tags.get(name)!
    const anchor = Math.max(gap, Math.min(width - w - gap, (x * width) / 100 - w / 2))
    const bottom = (y * height) / 100
    const candidates = [anchor, ...placed.flatMap((p) => [p.left - gap - w, p.right + gap])]
    let best = { left: anchor, bottom, cost: Infinity }
    for (const left of candidates) {
      if (left < gap || left + w > width - gap) continue
      let edge = bottom
      for (const p of placed)
        if (left + w + gap > p.left && left < p.right + gap) edge = Math.min(edge, p.top - gap)
      const underHud = edge - h < height * 0.18
      const cost = Math.abs(left - anchor) * 2 + bottom - edge + (underHud ? width : 0)
      if (cost < best.cost) best = { left, bottom: edge, cost }
      if (!cost) break
    }
    placed.push({ left: best.left, top: best.bottom - h, right: best.left + w })
    return { name, x: ((best.left + w / 2) * 100) / width, y: (best.bottom * 100) / height }
  })
  // A short landscape screen may have no free space left above the pack.
  const shift = Math.max(0, ...placed.map((p) => gap - p.top))
  if (shift) for (const label of result) label.y += (shift * 100) / height
  return result
}
