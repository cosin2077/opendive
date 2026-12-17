import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'

export async function verify(page, check = () => {}) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && req.url()!=='https://opendive.test/audio') {
      errors.push('Unexpected request: '+req.url())
    }
  })
  page.setDefaultTimeout(7500)
  async function click(name) {
    await check()
    await page.getByRole('button',{name,exact:true}).click()
  }
  async function snapshot(name) {
    await check()
    if (process.env.SCREENSHOTS) await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png',fullPage:true})
  }
  await check()
  await page.goto(new URL('../playground/index.html',import.meta.url).href)
  await click('开始实验')
  await page.getByText(/遮罩抽检通过/).waitFor()
  await page.getByText(/Epoch 0 .*#/).waitFor()
  await page.locator('#replaced').filter({hasText:/[1-9]/}).waitFor()
  await snapshot('running')
  await click('中断')
  const count=await page.locator('#accepted').innerText()
  // Keep the host paused past the fake provider's 500ms completion.
  await page.waitForTimeout(800)
  assert.equal(await page.locator('#accepted').innerText(),count)
  assert.equal(await page.locator('#frame').innerText(),'已中断')
  await snapshot('paused')
  await click('恢复')
  await page.getByText(/Epoch 1 .*#/).waitFor()
  await snapshot('resumed')
  console.log('Resumed',await page.locator('#frame').innerText(),await page.locator('#check').innerText())
  await click('结束')
  assert.equal(await page.locator('#pending').innerText(),'0 / 1')
  await click('开始实验')
  await page.getByText(/Epoch 0 .*#/).waitFor()
  await click('结束')
  await check()
  // Give AudioWorklet a secure origin. The test embeds the built worklet as
  // a data URL because worklet requests may bypass Playwright interception.
  await page.route('https://opendive.test/audio', route=>route.fulfill({
    path:fileURLToPath(new URL('audio.html',import.meta.url)),contentType:'text/html',
  }))
  await page.goto('https://opendive.test/audio')
  await click('接入合成音轨')
  await page.getByText('已收到 16 kHz PCM').waitFor()
  await snapshot('audio')
  await click('断开音轨')
  await page.getByText('已断开，原音轨由宿主释放').waitFor()
  await snapshot('detached')
  await click('验证录制回放')
  await page.locator('#playback').filter({hasText:'"closed":true'}).waitFor({timeout:24000})
  await snapshot('recording')
  assert.deepEqual(errors,[])
  console.log('PASS: capture, JPEG, replacement, interrupt, resume, restart, PCM, detach')
}

if(import.meta.main) {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true})
  try { await verify(await browser.newPage()) } finally { await browser.close() }
}
