import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

const { outputFiles } = await build({
  entryPoints: ['playground/main.js'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022',
})
const template = await readFile('playground/template.html', 'utf8')
await writeFile('playground/index.html', template.replace('/* bundle */', () => outputFiles[0].text))
console.log('Open playground/index.html in Chrome')
