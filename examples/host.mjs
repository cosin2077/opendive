import { createStream } from '@opendive/stream'
import { observe } from '@opendive/stream/realtime'

// This host's "model" only reads one pixel. Replace it with your own VLM.
const stream = createStream({ sourceId: 'demo' })
const run = observe(stream, async frame => frame.rgba[0], (red, frame) => {
  console.log({ id: frame.id, red, epoch: frame.epoch })
  if (red === 255) stream.close()
})
for (let red = 0; red <= 255; red++) {
  stream.push({ width: 1, height: 1, rgba: Uint8ClampedArray.of(red, 0, 0, 255) })
}
await run
console.log(stream.stats)
