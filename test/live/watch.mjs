// Standalone opt-in test of proactive video. No user text or audio is sent.
import {GoogleGenAI,Behavior,Modality,Type} from '@google/genai'
import {createDive} from '@opendive/stream/session'
import {geminiLive} from '@opendive/stream/gemini'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomInt} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

export async function watch(apiKey,dir){
  if(!apiKey)throw Error('Missing local API key')
  mkdirSync(dir)
  const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:'v1beta',baseUrl:'https://generativelanguage.googleapis.com'}})
  const code=String(randomInt(100,1000))
  const report={status:'incomplete',code,pcm:0,userText:0,events:[]}
  const start=performance.now()
  const record=(name,fields={})=>report.events.push({ms:Math.round(performance.now()-start),name,...fields})
  const provider=geminiLive(async cb=>{
    const wire=await ai.live.connect({model:'gemini-4-live',callbacks:cb,config:{
      responseModalities:[Modality.AUDIO],proactivity:{proactiveAudio:true,proactiveVideo:true},
      systemInstruction:'You monitor a status screen. Stay silent on a green OK screen. As soon as a red ALERT appears call notify with its three digit code once, without waiting for any user input. Do not speak.',
      tools:[{functionDeclarations:[{name:'notify',behavior:Behavior.NON_BLOCKING,
        description:'Log the visible red alert number locally',parameters:{type:Type.OBJECT,properties:{code:{type:Type.STRING}},required:['code']}}]}],
    }})
    return {
      sendClientContent(){report.userText++;throw Error('Unexpected text')},
      sendRealtimeInput(packet){
        if(!packet.video){report.pcm++;throw Error('Unexpected audio')}
        wire.sendRealtimeInput(packet)
      },
      sendToolResponse:msg=>wire.sendToolResponse(msg),
      close:()=>wire.close()
    }
  },async frame=>{
    const image=execFileSync('convert',['-size','640x320','-depth','8','rgba:-','jpeg:-'],{input:frame.rgba})
    writeFileSync(join(dir,'frame-'+frame.id+'.jpg'),image)
    return new Blob([image],{type:'image/jpeg'})
  })
  let last=0
  const dive=createDive({sourceId:'status',provider,allowedTools:['notify'],onEvent:e=>{
    if(e.type==='frameSent'){last=e.id;record('frame',{id:last})}
    if(e.type==='error')report.status='error'
    if(e.type==='toolCall'){
      const match=last===2&&e.call.args.code===code
      record('notify',{frame:last,match})
      if(!match)report.status='unexpected call'
      else if(report.status==='incomplete')report.status='passed'
      e.call.respond({ok:match})
    }
  }})
  function show(label,color){
    const rgba=new Uint8ClampedArray(execFileSync('convert',['-size','640x320','xc:'+color,
      '-font','DejaVu-Sans-Bold','-fill','white','-pointsize','86','-gravity','Center',
      '-annotate','0',label,'-depth','8','rgba:-']))
    dive.stream.push({width:640,height:320,rgba})
  }
  try{
    await dive.start()
    show('OK','#148043')
    await delay(2400)
    show('ALERT '+code,'#bd1623')
    for(let i=0;i<75&&report.status==='incomplete';i++)await delay(100)
    if(report.status!=='passed')throw Error('Alert not verified')
  }finally{
    dive.close()
    await dive.done
    writeFileSync(join(dir,'result.json'),JSON.stringify(report,null,2))
    console.log(JSON.stringify(report))
  }
}

if(import.meta.main) {
  try{await watch(process.env.GEMINI_API_KEY,'board-watch-'+Date.now())}
  catch{console.error('Proactive video test incomplete');process.exitCode=1}
}
