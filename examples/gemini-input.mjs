import { createStream } from '@opendive/stream'
import { jpeg } from '@opendive/stream/browser'
import { bindAudio, observe } from '@opendive/stream/realtime'
import { pcm16, videoPacket } from '@opendive/stream/gemini'

// Pass the host's already authenticated Gemini Live session. Only this
// example knows the provider wire format. The host owns replies and teardown.
export function geminiInput(session, options, encode = jpeg) {
  const stream = createStream({...options,maxFps:1})
  const done = observe(stream,frame=>videoPacket(frame,encode),async video=>{
    await session.sendRealtimeInput({video})
    // Rate-limit sends, including after a slow encode or immediate resume.
    // While busy, only the newest waiting image is retained.
    await new Promise(resolve=>setTimeout(resolve,1000))
  })
  function audioForCurrentEpoch() {
    return bindAudio(stream,chunk=>{
      session.sendRealtimeInput({audio:pcm16(chunk)})
      return true
    })
  }
  return {stream,done,audioForCurrentEpoch}
}
