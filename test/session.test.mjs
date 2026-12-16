import test from 'node:test'
import assert from 'node:assert/strict'
import {createDive} from '@opendive/stream/session'
import {geminiLive} from '@opendive/stream/gemini'

const image={width:1,height:1,rgba:Uint8ClampedArray.of(7,8,9,255)}
const pcm={sampleRate:16000,capturedAt:1,samples:Int16Array.of(0x1234,-1)}
const jpg=()=>Promise.resolve(new Blob(['encoded'],{type:'image/jpeg'}))
const tick=()=>new Promise(resolve=>setImmediate(resolve))

function setup({open,encode=jpg}={}) {
  const events=[],wires=[]
  const provider=geminiLive(async cb=>{
    const wire={
      messages:[], closed:false,cb,
      sendClientContent(m){ this.messages.push(m) },
      sendRealtimeInput(m){ this.messages.push(m) },
      sendToolResponse(m){ this.messages.push(m) },
      tool(id,args={code:'237'},name='mark'){
        cb.onmessage({toolCall:{functionCalls:[{id,name,args}]}})
      },
      close(){ this.closed=true;cb.onclose() }
    }
    wires.push(wire)
    if(open)await open(wires.length)
    return wire
  },encode)
  const dive=createDive({sourceId:'test',provider,allowedTools:['mark'],onEvent:e=>events.push(e)})
  return {dive,events,wires}
}

test('text + video without a microphone and explicit continuation after feedback',async()=>{
  const {dive,wires,events}=setup()
  assert.equal(dive.stream.push(image),false)
  await dive.start()
  const [wire]=wires
  dive.stream.push(image)
  await tick()
  assert.equal(events[0].type,'frameSent')
  dive.send('标记绿卡')
  wire.tool('a')
  const call=events[1].call
  assert.equal(call.frameId,1)
  assert.throws(()=>dive.send('继续'),/pending/)
  assert.equal(call.respond({ok:true}),true)
  assert.equal(call.respond({ok:true}),false)
  dive.send('追加要求')
  assert.deepEqual(wire.messages.map(m=>Object.keys(m)[0]),['video','turns','functionResponses','turns'])
  assert.deepEqual(wire.messages[1],{turns:[{role:'user',parts:[{text:'标记绿卡'}]}],turnComplete:true})
  assert.equal(wire.messages[2].functionResponses[0].scheduling,'SILENT')
  assert.ok(wire.messages.every(m=>!m.audio && !m.audioStreamEnd))
  dive.close()
  await dive.done
})

test('tool allowlist, repeated IDs and same-intent calls with reordered fields',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  const [w]=wires
  w.tool('1',{},'arbitrary')
  w.tool('2',{a:1,b:2})
  w.tool('2',{a:1,b:2})
  w.tool('3',{b:2,a:1})
  assert.deepEqual(events.map(x=>x.reason??x.type),['unknown','toolCall','duplicate'])
  assert.equal(w.messages.length,2)
  events[1].call.respond({ok:true})
  dive.send('again')
  w.tool('4',{a:1,b:2})
  assert.equal(events.at(-1).call.id,'4')
  dive.close()
})

test('cancel by id and remote barge-in revoke outstanding replies',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  const [w]=wires
  w.tool('a')
  w.tool('b',{code:'100'})
  w.cb.onmessage({toolCallCancellation:{ids:['a']}})
  assert.equal(events[0].call.signal.aborted,true)
  assert.equal(events[1].call.signal.aborted,false)
  assert.equal(events[0].call.respond({ok:true}),false)
  w.cb.onmessage({serverContent:{interrupted:true}})
  assert.equal(events[1].call.signal.aborted,true)
  assert.equal(w.messages.length,0)
  dive.close()
})

test('replace closes the prior session, fences late events and invalidates old handlers',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  const [old]=wires
  dive.send('left')
  old.tool('1')
  const oldCall=events[0].call
  const oldAudio=dive.attachAudio()
  await dive.replace('right')
  const fresh=wires[1]
  assert.equal(old.closed,true)
  assert.equal(oldCall.signal.aborted,true)
  old.tool('old')
  old.cb.onmessage({serverContent:{turnComplete:true}})
  old.cb.onerror(Error('late'))
  assert.equal(events.length,1)
  assert.equal(oldAudio.push(pcm),false)
  fresh.tool('1')
  assert.equal(oldCall.respond({ok:true}),false)
  assert.equal(fresh.messages[0].turns[0].parts[0].text,'right')
  assert.equal(events[1].call.respond({ok:true}),true)
  dive.close()
})

test('pause during JPEG encoding and close of capture stop outbound traffic',async()=>{
  const job=Promise.withResolvers()
  const {dive,wires,events}=setup({encode:()=>job.promise})
  await dive.start()
  dive.stream.push(image)
  await tick()
  dive.interrupt()
  assert.equal(dive.state,'paused')
  assert.throws(()=>dive.send('stale'))
  await dive.start()
  job.resolve(await jpg())
  await tick()
  assert.deepEqual(wires.map(w=>w.messages.length),[0,0])
  assert.equal(events.length,0)
  dive.stream.close()
  await dive.done
  assert.equal(wires[1].closed,true)
  await assert.rejects(dive.start())
})

test('out-of-order connect results cannot steal a newer connection',async()=>{
  const job=Promise.withResolvers()
  const {dive,wires}=setup({open:i=>i===1?job.promise:undefined})
  const slow=dive.start()
  await dive.replace('new intent')
  job.resolve()
  await assert.rejects(slow,/superseded/)
  assert.equal(wires[0].closed,true)
  assert.equal(wires[1].messages.length,1)
  assert.equal(dive.state,'running')
  dive.close()
})

test('text, audio, detach, text in one session with no automatic playback',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  dive.send('first')
  const a=dive.attachAudio()
  assert.throws(()=>dive.attachAudio())
  assert.equal(a.push(pcm),true)
  dive.detachAudio()
  assert.equal(a.push({...pcm,capturedAt:2}),false)
  const b=dive.attachAudio()
  a.detach()
  assert.equal(b.push(pcm),true)
  b.detach()
  dive.send('last')
  const [w]=wires
  assert.deepEqual(w.messages.map(m=>Object.keys(m)[0]),['turns','audio','audioStreamEnd','audio','audioStreamEnd','turns'])
  w.cb.onmessage({serverContent:{outputTranscription:{text:'reply'},inputTranscription:{text:'heard'},turnComplete:true}})
  assert.deepEqual(events.map(e=>e.type),['transcript','text','turnComplete'])
  dive.close()
})

test('remote disconnect fails closed and never forwards exception payloads',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  wires[0].tool('a')
  wires[0].cb.onerror(new Error('secret'))
  await dive.done
  assert.equal(dive.state,'closed')
  assert.equal(events[0].call.signal.aborted,true)
  assert.equal(events[1].type,'error')
  assert.doesNotMatch(events[1].error.message,/secret/)
  assert.equal(wires[0].closed,true)
})

test('paired text waits for a new masked frame and never dispatches early calls',async()=>{
  const {dive,wires,events}=setup()
  await dive.start()
  const [wire]=wires
  dive.send('select',{withNextFrame:true})
  assert.throws(()=>dive.send('more'),/waiting/)
  wire.tool('premature')
  assert.equal(events[0].reason,'waiting-for-frame')
  dive.stream.push(image)
  await tick()
  assert.equal(wire.messages.length,2)
  assert.deepEqual(wire.messages[1].turns[0].parts,[
    {inlineData:{data:'ZW5jb2RlZA==',mimeType:'image/jpeg'}},{text:'select'},
  ])
  assert.equal(events.at(-1).type,'frameSent')
  wire.tool('right-time')
  assert.equal(events.at(-1).call.frameId,1)
  dive.close()
})

test('keyframe request discards pre-command input and delivers even unchanged pixels',async()=>{
  const sent=[]
  const dive=createDive({sourceId:'x',maxFps:1000,provider:{async connect(){return {
    video:async(f,t)=>sent.push([f.id,t]),text(){},close(){},respond(){},pairedInput:true,
  }}},onEvent(){}})
  await dive.start()
  dive.stream.push(image)
  await tick()
  dive.stream.push(image)
  await tick()
  dive.send('same screen',{withNextFrame:true})
  dive.stream.push(image)
  await new Promise(resolve=>setTimeout(resolve,10))
  assert.deepEqual(sent,[[1,undefined],[3,'same screen']])
  dive.close()
})

test('a stalled encoder cannot block replacement or leak the previous command',async()=>{
  const old=Promise.withResolvers()
  let n=0
  const {dive,wires}=setup({encode:()=>++n===1?old.promise:jpg()})
  await dive.start()
  dive.send('old',{withNextFrame:true})
  dive.stream.push(image)
  await tick()
  await dive.replace('corrected',{withNextFrame:true})
  dive.stream.push(image)
  await tick()
  assert.deepEqual(wires[1].messages[0].turns[0].parts[1],{text:'corrected'})
  old.resolve(await jpg())
  await tick()
  assert.equal(wires[0].messages.length,0)
  dive.close()
})

test('a text-only provider needs no audio, and rejects unsupported pairing explicitly',async()=>{
  const messages=[]
  const dive=createDive({sourceId:'x',provider:{async connect(){return {
    text:t=>messages.push(t),video:async()=>{},respond(){},close(){},
  }}},onEvent(){}})
  await dive.start()
  assert.throws(()=>dive.attachAudio(),/audio/)
  assert.throws(()=>dive.send('view',{withNextFrame:true}),/paired/)
  dive.send('only text')
  assert.deepEqual(messages,['only text'])
  dive.close()
})
