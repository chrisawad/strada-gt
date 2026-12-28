import test from 'node:test'
import assert from 'node:assert/strict'
import { placeLabels } from '../src/ui/driverLabels.ts'

test('a distant tag clears a closer car without disturbing a separate name', () => {
  const labels = [
    { name: 'Blair', x: 50, y: 37 },
    { name: 'Casey', x: 52, y: 38 },
    { name: 'Dani', x: 73, y: 39 },
  ]
  const tags = new Map(labels.map(({ name }) => [name, { width: 54, height: 25 }]))
  const [dani, casey, blair] = placeLabels(labels, { tags, width: 1024, height: 600 })
  assert.deepEqual(dani, labels[2])
  assert.deepEqual(casey, labels[1])
  assert.equal(blair.x, labels[0].x)
  assert.ok((casey.y - blair.y) * 6 >= 27.99)
})

test('all three rivals remain apart and on screen in a tight pack, including short landscape', () => {
  for (const [width, height] of [[320, 240], [568, 320], [390, 844], [1280, 800]]) {
    const tags = new Map(['A', 'B', 'C'].map((name) => [name, { width: 130, height: 24 }]))
    for (const x of [9, 27, 48, 69, 91]) {
      for (const y of [16, 27, 39, 64]) {
        const labels = [...tags.keys()].map((name, i) => ({ name, x: x - i / 4, y: y + i / 2 }))
        const placed = placeLabels(labels, { tags, width, height })
        assert.equal(placed.length, 3)
        for (const p of placed) {
          assert.ok((Math.min(p.x, 100 - p.x) * width) / 100 >= 65)
          assert.ok((p.y * height) / 100 >= 24 && p.y <= 100)
          for (const q of placed) {
            if (q === p) continue
            assert.ok(Math.abs(p.x - q.x) * width >= 13000 || Math.abs(p.y - q.y) * height >= 2400)
          }
        }
      }
    }
  }
})
