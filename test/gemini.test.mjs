import test from 'node:test'
import assert from 'node:assert/strict'
import { geminiInput } from '../examples/gemini-input.mjs'

const image = {width:1,height:1,rgba:Uint8ClampedArray.of(9,8,7,255)}
const audio = {capturedAt:5,samples:Int16Array.of(0x1234,-1),sampleRate:16000}

test('existing live session receives PCM16LE and encoded masked pixels only',async()=>{
  const sent=[]
  const session={sendRealtimeInput(packet){sent.push(packet)}}
  const {stream,done,audioForCurrentEpoch}=geminiInput(session,{
    sourceId:'local',masks:[{x:0,y:0,width:1,height:1}]
  },async frame=>{
    assert.deepEqual([...frame.rgba],[0,0,0,255])
    return new Blob([Uint8Array.of(255,216,255,217)],{type:'image/jpeg'})
  })
  const pushAudio=audioForCurrentEpoch()
  assert.throws(()=>pushAudio({...audio,sampleRate:8000}),/16 kHz/)
  assert.equal(pushAudio(audio),true)
  stream.push(image)
  await new Promise(resolve=>setImmediate(resolve))
  stream.close()
  await done
  assert.deepEqual(sent,[
    {audio:{mimeType:'audio/pcm;rate=16000',data:'NBL//w=='}},
    {video:{mimeType:'image/jpeg',data:'/9j/2Q=='}}
  ])
})

test('interruption during encoding prevents sending even if encoder ignores abort',async()=>{
  const sent=[]
  const job=Promise.withResolvers()
  const entered=Promise.withResolvers()
  const {stream,done}=geminiInput({sendRealtimeInput:p=>sent.push(p)},{
    sourceId:'local'
  },async()=>{entered.resolve();return job.promise})
  stream.push(image)
  await entered.promise
  stream.interrupt()
  job.resolve(new Blob(['x'],{type:'image/jpeg'}))
  stream.close()
  await done
  assert.deepEqual(sent,[])
})
