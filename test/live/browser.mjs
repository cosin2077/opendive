import { chromium } from 'playwright-core'
import { openBoard } from './board.mjs'
import { runLiveBoard } from './run.mjs'
import { resolve } from 'node:path'

const {GEMINI_API_KEY:apiKey,CHROMIUM:executablePath}=process.env
if(!apiKey||!executablePath)throw Error('Pass GEMINI_API_KEY and CHROMIUM explicitly')
const browser=await chromium.launch({executablePath,chromiumSandbox:true,env:{
  PATH:process.env.PATH,HOME:process.env.HOME,
}})
try{
  const page=await browser.newPage({viewport:{width:920,height:500},offline:true})
  const board=await openBoard(page)
  await runLiveBoard({board,apiKey,mode:process.argv[2]??'proactive',dir:resolve('board-'+Date.now())})
}finally{await browser.close()}
