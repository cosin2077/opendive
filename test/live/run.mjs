import { createDive } from '@opendive/stream/session'
import { geminiLive } from '@opendive/stream/gemini'
import { GoogleGenAI, Behavior, Modality, Type } from '@google/genai'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const config = {
  responseModalities:[Modality.AUDIO], outputAudioTranscription:{},
  systemInstruction:'You receive screenshots of an isolated visual test. Follow the user request. On each NEW screen with three numbered buttons call choose once using the visible three-digit label. Do not speak or guess. After a successful action wait for the next screenshot. Never repeat a previous code.',
  tools:[{functionDeclarations:[{
    name:'choose',behavior:Behavior.NON_BLOCKING,
    description:'Select one visible button by its current label.',
    parameters:{type:Type.OBJECT,properties:{code:{type:Type.STRING}},required:['code']},
  }]}],
}

const command='依次点击绿色按钮，每次根据新画面调用 choose，只传按钮上的三位数字，一共三次。'
const convert=(args,input)=>execFileSync('convert',args,{input,maxBuffer:8*1024*1024})
const encode=async frame=>new Blob([convert(['-size',frame.width+'x'+frame.height,
  '-depth','8','rgba:-','-quality','90','jpeg:-'],frame.rgba)],{type:'image/jpeg'})

// Input is restricted to the bundled fixture by openBoard(). This trial has a
// hard time limit, three actions, no PCM, and no retry on invalid model output.
export async function runLiveBoard({board,apiKey,mode,dir}) {
  if(!['proactive','explicit'].includes(mode)||!apiKey)throw Error('Missing test settings')
  mkdirSync(dir)
  const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:'v1beta',baseUrl:'https://generativelanguage.googleapis.com'}})
  const start=performance.now()
  const report={started:new Date().toISOString(),mode,paired:true,model:'gemini-4-live',commands:0,
    continuations:0,video:0,pcm:0,verified:0,status:'incomplete',events:[]}
  const record=(name,fields={})=>report.events.push({ms:Math.round(performance.now()-start),name,...fields})
  const provider=geminiLive(async callbacks=>{
    const wire=await ai.live.connect({
      model:report.model,config:{...config,...(mode==='proactive'?{
        proactivity:{proactiveAudio:true,proactiveVideo:true}
      }:{})},
      callbacks:{...callbacks,onmessage(message){
        const u=message.usageMetadata
        if(u)report.lastUsageTokens=u.totalTokenCount
        callbacks.onmessage(message)
      }},
    })
    function saveFrame(video) {
      writeFileSync(join(dir,'sent-'+(++report.video)+'.jpg'),Buffer.from(video.data,'base64'))
    }
    return {
      sendClientContent(msg){
        for(const part of msg.turns[0].parts)if(part.inlineData)saveFrame(part.inlineData)
        wire.sendClientContent(msg)
      },
      sendRealtimeInput(msg){
        if(!msg.video){report.pcm++;throw Error('Unexpected non-video input')}
        saveFrame(msg.video)
        wire.sendRealtimeInput(msg)
      },
      sendToolResponse:msg=>wire.sendToolResponse(msg),
      close:()=>wire.close(),
    }
  },encode)

  const failure=Promise.withResolvers()
  let expectFrame,expectCall
  const stop=reason=>failure.resolve(reason)
  const guard=p=>Promise.race([p,failure.promise.then(reason=>{throw Error(reason)})])
  const dive=createDive({sourceId:'offline-board',provider,allowedTools:['choose'],onEvent:e=>{
    if(e.type==='turnComplete')record('turnComplete')
    if(e.type==='error')stop('connection or capture failed')
    if(e.type==='frameSent') {
      record(e.type,{id:e.id})
      expectFrame?.resolve(e.id)
    }
    if(e.type==='skipped')record(e.type,{reason:e.reason})
    if(e.type==='toolCall'){
      const {code}=e.call.args
      if(!expectCall||typeof code!=='string'||!/^\d{3}$/.test(code)){
        e.call.respond({ok:false})
        stop('unexpected tool proposal')
        return
      }
      record('proposal',{code,frame:e.call.frameId})
      expectCall.resolve(e.call)
      expectCall=undefined
    }
  }})
  const deadline=setTimeout(()=>stop('session deadline'),30000)
  try {
    await guard(dive.start())
    record('connected')
    for(let i=1;i<=3;i++){
      const png=await guard(board.capture())
      writeFileSync(join(dir,'board-'+i+'.png'),png)
      const rgba=new Uint8ClampedArray(convert(['png:-','-depth','8','rgba:-'],png))
      const [width,height]=[png.readUInt32BE(16),png.readUInt32BE(20)]
      const frame=expectFrame=Promise.withResolvers()
      const request=expectCall=Promise.withResolvers()
      if(i===1||mode==='explicit'){
        if(i===1)report.commands++
        else report.continuations++
        record(i===1?'userText':'hostContinuation')
        dive.send(i===1?command:'画面已更新，请按之前的指令继续。',{withNextFrame:true})
      }
      if(!dive.stream.push({width,height,rgba}))throw Error('Frame rejected')
      const id=await guard(frame.promise)
      const limit=setTimeout(()=>stop('proposal deadline'),6500)
      let call
      try {call=await guard(request.promise)} finally {clearTimeout(limit)}
      if(call.frameId!==id||call.signal.aborted)throw Error('Stale proposal')
      const n=await guard(board.choose(call.args.code,call.signal))
      if(n!==i)throw Error('Incomplete DOM transition')
      record('verified',{step:n})
      report.verified=n
      if(!call.respond({ok:true,finished:i===3}))throw Error('Stale receipt')
    }
    writeFileSync(join(dir,'finished.png'),await guard(board.capture()))
    report.status='passed'
  } catch(error) {
    // No serialized SDK errors, credentials, page content or raw model output.
    const msg=String(error.message)
    if(msg.includes('Unknown or stale target'))record('unknownTarget')
    if(msg.includes('Wrong color'))record('wrongColor')
    report.reason=['proposal deadline','session deadline','Stale proposal','Stale receipt',
      'connection or capture failed','unexpected tool proposal'].includes(msg)?msg:'setup or host assertion failed'
    try{writeFileSync(join(dir,'failure.png'),await board.capture())}catch{}
    throw Error(report.reason)
  } finally {
    clearTimeout(deadline)
    dive.close()
    await dive.done
    report.elapsedMs=Math.round(performance.now()-start)
    writeFileSync(join(dir,'result.json'),JSON.stringify(report,null,2))
    console.log(JSON.stringify(report))
  }
}
