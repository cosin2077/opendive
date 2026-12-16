import {createDive} from '@opendive/stream/session'
import {attachAudioTrack} from '@opendive/stream/browser'
const assertAudio=chunk=>chunk.sampleRate===16000 && chunk.samples.length===320 && chunk.samples instanceof Int16Array

const status=document.querySelector('output')
const start=document.querySelector('#start')
const detach=document.querySelector('#detach')
let chunks=0,ended=0,last=-Infinity,active=false
let ctx,track
const handleError=()=>{ status.textContent='失败' }
const dive=createDive({
  sourceId:'local-audio',onEvent:handleError,
  provider:{async connect(){return {
    video:async()=>{},respond(){},text(){},close(){},
    audio(chunk) {
      if(!active||chunk.capturedAt<=last||!assertAudio(chunk))return false
      last=chunk.capturedAt
      if(chunk.samples.some(s=>s!==0))chunks++
      if(chunks>=6) {
        status.textContent='已收到 16 kHz PCM'
        detach.disabled=false
      }
      return true
    },
    endAudio(){ended++}
  }}},
})
start.onclick=async()=>{
  start.disabled=true
  try{
    ctx=new AudioContext()
    const source=ctx.createOscillator()
    const target=ctx.createMediaStreamDestination()
    source.connect(target)
    source.start()
    track=target.stream.getAudioTracks()[0]
    await dive.start()
    active=true
    const attachment=await attachAudioTrack(dive,track,WORKLET_URL)
    const result=await attachment.done
    if(result!=='detached')throw Error(result)
  }catch(e){console.error(e.message);handleError()}
}
detach.onclick=async()=>{
  detach.disabled=true
  const n=chunks
  active=false
  dive.detachAudio()
  await new Promise(resolve=>setTimeout(resolve,200))
  const ok=ended===1&&chunks===n&&track.readyState==='live'
  track.stop()
  await ctx.close()
  dive.close()
  status.textContent=ok?'已断开，原音轨由宿主释放':'失败'
}
