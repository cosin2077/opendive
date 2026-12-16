import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
const result=await build({entryPoints:['test/audio-page.js'],write:false,bundle:true,format:'iife',
  define:{WORKLET_URL:JSON.stringify('data:text/javascript;base64,'+await readFile('dist/pcm-worklet.js','base64'))},
})
await writeFile('test/audio.html',`<!doctype html><meta charset="utf-8"><title>OpenDive · 音频回归</title>
<style>body{font:18px system-ui;margin:60px;color:#163f42}button{padding:10px;font:inherit}output{display:block;padding:18px 0}</style>
<h2>OpenDive · 可选音轨</h2><p>离线合成音轨，未采集麦克风</p>
<button id="start">接入合成音轨</button> <button disabled id="detach">断开音轨</button>
<output>待开始</output><script>${result.outputFiles[0].text}</script>`)
