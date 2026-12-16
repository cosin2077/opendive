import test from 'node:test'
import assert from 'node:assert/strict'
import { createStream } from '@opendive/stream'
import { observe, bindAudio } from '@opendive/stream/realtime'

const pixels = (v, width = 3, height = 2) => ({
  width, height, rgba: new Uint8ClampedArray(width * height * 4).fill(v)
})
const stream = opts => createStream({sourceId:'tab', maxFps:1000, ...opts})
const next = async s => (await s.frames.next()).value

test('a slow host retains exactly one waiting frame, including after a burst', async () => {
  const s = stream()
  s.push(pixels(0))
  const original = await next(s)
  for (let i=1;i<=2000;i++) s.push(pixels(i%255))
  assert.equal(s.stats.pending, 1)
  assert.equal(s.stats.replaced, 1999)
  assert.equal((await next(s)).id, 2001)
  assert.equal(original.rgba[0], 0)
  s.close()
})

test('mask outward rounding, hidden changes and snapshot ownership', async () => {
  const mask = {x:.49, y:0, width:.01, height:.5}
  const s = stream({masks:[mask]})
  mask.x = 0
  const p = pixels(15)
  s.push(p)
  p.rgba.fill(13)
  const first = await next(s)
  assert.deepEqual([...first.rgba.subarray(4,8)], [0,0,0,255])
  assert.equal(first.rgba[0],15)
  first.rgba.fill(88)
  const secret = pixels(15)
  secret.rgba[4] = 123
  s.push(secret)
  // The pending read should skip this duplicate, even if its hidden data changed.
  const read = next(s)
  await new Promise(resolve=>setTimeout(resolve,10))
  assert.equal(s.stats.unchanged,1)
  secret.rgba[23] = 23
  s.push(secret)
  assert.deepEqual((await read).changed, {x:2,y:1,width:1,height:1})
  s.close()
})

test('rate limit delivers the last frame even if the screen becomes static', async () => {
  const s = stream({maxFps:25})
  s.push(pixels(1))
  const start = performance.now()
  await next(s)
  const read = next(s)
  s.push(pixels(2))
  s.push(pixels(3))
  assert.equal((await read).id,3)
  assert.ok(performance.now()-start >= 39)
  s.close()
})

test('timestamp ordering and geometry changes', async () => {
  const s = stream()
  s.push(pixels(9), 20)
  await next(s)
  assert.equal(s.push(pixels(8),19),false)
  s.push(pixels(9,2,3),21)
  assert.deepEqual((await next(s)).changed, {x:0,y:0,width:2,height:3})
  s.close()
})

test('interrupt during cooldown drops pending data and clears the reference frame', async () => {
  const s = stream({maxFps:.01})
  s.push(pixels(10))
  const first = await next(s)
  const read = next(s)
  s.push(pixels(11))
  s.interrupt()
  assert.equal(first.signal.aborted,true)
  assert.equal(s.push(pixels(12)),false)
  assert.equal(s.stats.discarded,1)
  s.resume()
  assert.equal(s.push(pixels(13),performance.now(),first.signal),false)
  s.push(pixels(10))
  const result = await read
  assert.equal(result.epoch,1)
  assert.equal(result.rgba[0],10)
  s.close()
  s.resume()
  assert.equal(s.state,'closed')
})

test('queued delivery before interrupt does not enter inference', async () => {
  const s = stream()
  const run = observe(s,async()=>assert.fail('stale'),()=>assert.fail('published'))
  s.push(pixels(1))
  s.interrupt()
  s.close()
  await run
})

for (const outcome of ['resolve','reject']) {
  test('late '+outcome+' from a cancelled provider cannot reach host', async () => {
    const s = stream()
    const seen = []
    const entered = Promise.withResolvers()
    const job = Promise.withResolvers()
    const run = observe(s,async f=>{
      if (f.epoch) return f.id
      entered.resolve()
      return job.promise
    },v=>{seen.push(v);s.close()})
    s.push(pixels(1))
    await entered.promise
    s.interrupt()
    s.resume()
    s.push(pixels(1))
    job[outcome](1)
    await run
    assert.deepEqual(seen,[2])
  })
}

test('live provider failure propagates and closes stream', async () => {
  const s = stream()
  s.push(pixels(4))
  await assert.rejects(observe(s,async()=>{throw new Error('offline')},()=>{}),/offline/)
  assert.equal(s.state,'closed')
})

test('close resolves readers, second concurrent read rejected, break releases stream', async () => {
  const s = stream()
  const read = s.frames.next()
  await assert.rejects(s.frames.next(),/outstanding/)
  s.close()
  assert.equal((await read).done,true)
  const other = stream()
  other.push(pixels(7))
  for await (const f of other.frames) { assert.equal(f.id,1); break }
  assert.equal(other.state,'closed')
})

test('PCM sink pressure is explicit, old audio producer stays invalid on resume', () => {
  const s = stream()
  const seen = []
  let ready = false
  const sink = (chunk,signal)=>{
    if(!ready) return false
    seen.push([chunk.samples,signal])
    return true
  }
  const audio = bindAudio(s,sink)
  const chunk = {capturedAt:1,samples:Int16Array.of(42),sampleRate:16000}
  assert.equal(audio(chunk),false)
  ready = true
  assert.equal(audio(chunk),true)
  chunk.samples[0]=0
  assert.equal(seen[0][0][0],42)
  assert.equal(audio(chunk),false)
  s.interrupt()
  s.resume()
  assert.equal(seen[0][1].aborted,true)
  assert.equal(audio({...chunk,capturedAt:9}),false)
  assert.equal(bindAudio(s,sink)({...chunk,capturedAt:9}),true)
  s.close()
})

test('malformed inputs and out-of-bounds masks are rejected',()=>{
  assert.throws(()=>stream({maxFps:0}))
  assert.throws(()=>stream({masks:[{x:0,y:0,width:2,height:1}]}))
  const s = stream()
  assert.throws(()=>s.push({...pixels(1),height:4}))
  assert.throws(()=>s.push(pixels(1),NaN))
  assert.equal(s.stats.accepted,0)
  s.close()
})
