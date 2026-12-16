// Opt-in real Gemini test. Uses synthetic English PCM, no microphone or browser.
import {GoogleGenAI,Behavior,Modality,Type} from '@google/genai'
import {createDive} from '@opendive/stream/session'
import {geminiLive} from '@opendive/stream/gemini'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export async function mixed(apiKey,dir){
  if(!apiKey)throw Error('Missing local API key')
  mkdirSync(dir)
  const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:'v1beta',baseUrl:'https://generativelanguage.googleapis.com'}})
  const report={status:'incomplete',connections:0,events:[],audioChunks:0}
  const origin=performance.now()
  const record=(name,fields={})=>report.events.push({ms:Math.round(performance.now()-origin),name,...fields})
  const speech=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',
    'flite=text=Mark the right card now:voice=slt','-ar','16000','-ac','1','-f','s16le','pipe:1'])
  const pcm=Buffer.concat([Buffer.alloc(6400),speech,Buffer.alloc(32000)])
  const cards=(left,right)=>({width:800,height:400,rgba:new Uint8ClampedArray(execFileSync('convert',[
    '-size','800x400','xc:white','-fill','#1355ee','-draw','rectangle 20,40 380,360',
    '-fill','#18863b','-draw','rectangle 420,40 780,360','-font','DejaVu-Sans-Bold',
    '-pointsize','120','-fill','white','-draw',"text 75,230 '"+left+"' text 475,230 '"+right+"'",
    '-depth','8','rgba:-'],{maxBuffer:2e6}))})
  const encode=async f=>new Blob([execFileSync('convert',['-size','800x400','-depth','8','rgba:-','jpeg:-'],{input:f.rgba})],{type:'image/jpeg'})
  const provider=geminiLive(async cb=>{
    const wire=await ai.live.connect({model:'gemini-4-live',callbacks:cb,config:{
      responseModalities:[Modality.AUDIO],inputAudioTranscription:{},outputAudioTranscription:{},
      systemInstruction:'On a request to mark a card, call mark once with the visible number on the requested side. Never guess. Wait for an instruction. No spoken reply.',
      tools:[{functionDeclarations:[{name:'mark',behavior:Behavior.NON_BLOCKING,
        description:'Mark one visible card',parameters:{type:Type.OBJECT,properties:{code:{type:Type.STRING}},required:['code']}}]}],
    }})
    report.connections++
    return wire
  },encode)
  let request
  const dive=createDive({sourceId:'synthetic',provider,allowedTools:['mark'],onEvent:e=>{
    if(e.type==='toolCall') {
      const code=String(e.call.args.code)
      record('call',{code:/^\d{3}$/.test(code)?code:'invalid'})
      request?.resolve(e.call)
    }else if(e.type==='error')record('error')
    else if(e.type==='frameSent')record('frame',{id:e.id})
    else if(e.type==='transcript')record('inputTranscript')
  }})
  async function check(expected,reply=true){
    let timer
    try{
      const call=await Promise.race([request.promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('timeout')),6000)
      })])
      assert.equal(call.args.code,expected)
      if(reply)assert.equal(call.respond({ok:true}),true)
      return call
    }finally{clearTimeout(timer)}
  }
  function text(screen){
    request=Promise.withResolvers()
    record('text')
    dive.send('标记左侧卡片的三位数字。',{withNextFrame:true})
    dive.stream.push(screen)
  }
  try{
    await dive.start()
    text(cards('386','724'))
    await check('386')
    await delay(1100)
    request=Promise.withResolvers()
    const audio=dive.attachAudio()
    const start=performance.now()
    record('audioStarted')
    for(let i=0;i<pcm.length;i+=640){
      const b=pcm.subarray(i,i+640)
      if(i===6400)dive.stream.push(cards('215','673'))
      assert(audio.push({sampleRate:16000,capturedAt:start+i/32,samples:new Int16Array(b.buffer,b.byteOffset,b.length/2)}))
      report.audioChunks++
      await delay(Math.max(0,start+(i+b.length)/32-performance.now()))
    }
    audio.detach()
    record('audioDetached')
    await check('673')
    assert(!audio.push({samples:Int16Array.of(0),sampleRate:16000,capturedAt:performance.now()}))
    text(cards('941','506'))
    const obsolete=await check('941',false)
    assert.equal(report.connections,1)
    request=Promise.withResolvers()
    record('replace')
    await dive.replace('改为标记右侧卡片的三位数字。',{withNextFrame:true})
    assert(obsolete.signal.aborted)
    assert.equal(obsolete.respond({ok:true}),false)
    record('oldReceiptRejected')
    dive.stream.push(cards('941','506'))
    await check('506')
    dive.interrupt()
    assert.equal(dive.state,'paused')
    record('interrupt')
    report.status='passed'
  }finally{
    dive.close()
    await dive.done
    writeFileSync(join(dir,'result.json'),JSON.stringify(report,null,2))
    console.log(JSON.stringify(report))
  }
}

if(import.meta.main) {
  try{await mixed(process.env.GEMINI_API_KEY,'board-mixed-'+Date.now())}
  catch{console.error('Mixed live test failed');process.exitCode=1}
}
