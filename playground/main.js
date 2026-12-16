import { createStream } from '@opendive/stream'
import { attachVideo, jpeg } from '@opendive/stream/browser'
import { observe } from '@opendive/stream/realtime'

const el = id => document.getElementById(id)
const source = el('input')
const c = source.getContext('2d')
const output = el('output').getContext('2d')
const toggle = el('toggle')
const stop = el('stop')
let session, animation

function draw(ms) {
  c.fillStyle = '#102732'
  c.fillRect(0,0,640,360)
  c.strokeStyle = '#2c4b57'
  for (let x=40;x<=610;x+=56) {
    c.beginPath(); c.moveTo(x,88); c.lineTo(x,290); c.stroke()
  }
  for (let y=88;y<=290;y+=40) {
    c.beginPath(); c.moveTo(40,y); c.lineTo(600,y); c.stroke()
  }
  c.font = '17px monospace'
  c.fillStyle = '#cee8ee'
  c.fillText('BUOY  07    /    WAVE HEIGHT',40,49)
  c.fillStyle = '#ffcb8c'
  c.fillText('ID: 8437',490,49)
  const wave = x => 188 - 58*Math.sin(x/39+ms/700) - 25*Math.cos(x/24+ms/400)
  c.beginPath()
  for (let x=40;x<=600;x++) c.lineTo(x,wave(x))
  c.strokeStyle = '#4adebb';c.lineWidth=3;c.stroke();c.lineWidth=1
  c.lineTo(600,288);c.lineTo(40,288);c.closePath()
  c.fillStyle='#4adebb20';c.fill()
  c.fillStyle='#f6d298'
  c.beginPath();c.arc(445,wave(445),7,0,Math.PI*2);c.fill()
  c.fillText(((288-wave(445))/50).toFixed(2)+' m',40,330)
  c.fillStyle='#a1bfc9';c.fillText('T + '+(ms/1000).toFixed(2)+' s',460,330)
}
draw(0)
el('delay').oninput = () => { el('ms').textContent = el('delay').value+' ms' }
function clear(label) {
  output.clearRect(0,0,640,360)
  el('frame').textContent=label
}
function update(s) {
  const stats=s.stats
  for(const key of ['accepted','delivered','replaced','pending']) {
    el(key).textContent=stats[key]+(key==='pending'?' / 1':'')
  }
}
function end(message) {
  cancelAnimationFrame(animation)
  if (session) {
    const {stream,track,capture}=session
    session=undefined
    stream.close()
    capture?.stop()
    track.stop()
    update(stream)
  }
  toggle.disabled=false
  toggle.textContent='开始实验'
  stop.disabled=true
  clear('已清空')
  el('status').textContent=message
}
async function start() {
  toggle.disabled=true
  el('status').textContent='正在连接'
  el('check').textContent='正在验证'
  const stream=createStream({
    sourceId:'local-canvas',maxFps:5,
    masks:[{x:0.72,y:0,width:0.28,height:0.2}]
  })
  const track=source.captureStream(24).getVideoTracks()[0]
  const current={stream,track}
  session=current
  const startTime=performance.now()
  function tick(now) {
    draw(now-startTime)
    update(stream)
    animation=requestAnimationFrame(tick)
  }
  animation=requestAnimationFrame(tick)
  const capture=await attachVideo(stream,track)
  if (session!==current) return capture.stop()
  current.capture=capture
  toggle.disabled=stop.disabled=false
  toggle.textContent='中断'
  el('status').textContent='运行中'
  const run=observe(stream,async frame=>{
    const pos=(40*frame.width+500)*4
    if (frame.rgba.slice(pos,pos+3).some(Boolean)) throw Error('遮罩校验失败')
    const blob = await jpeg(frame)
    if (!blob.size || blob.type!=='image/jpeg') throw Error('编码校验失败')
    // Simulate a slow host that ignores cancellation.
    await new Promise(resolve=>setTimeout(resolve,Number(el('delay').value)))
    return blob.size
  },(size,frame)=>{
    output.putImageData(new ImageData(frame.rgba,frame.width,frame.height),0,0)
    el('frame').textContent='Epoch '+frame.epoch+' / #'+frame.id
    el('check').textContent='遮罩抽检通过 · JPEG '+Math.round(size/1024)+' KB'
  })
  try {
    await Promise.all([run,capture.done])
    if (session===current) end('已结束')
  } catch (error) {
    if (session===current) end(error.message)
  }
}
toggle.onclick=()=>{
  if (!session) return start().catch(error=>end(error.message))
  const {stream}=session
  if(stream.state==='running'){
    stream.interrupt()
    clear('已中断')
    el('status').textContent='已暂停交付'
    toggle.textContent='恢复'
  }else{
    stream.resume()
    el('status').textContent='运行中'
    toggle.textContent='中断'
  }
}
stop.onclick=()=>end('已结束')
window.addEventListener('pagehide',()=>end('已结束'))
