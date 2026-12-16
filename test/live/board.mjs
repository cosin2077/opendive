import assert from 'node:assert/strict'

// Fixed, offline HTML only. No model-supplied selectors, JS, URLs or coordinates.
export async function openBoard(page, check = () => {}) {
  const url = new URL('../../playground/board.html', import.meta.url).href
  await check()
  await page.goto(url)
  const verify = async () => {
    await check()
    assert.equal(page.url(), url)
  }
  async function waitFor(text) {
    await verify()
    await page.getByText(text, {exact:true}).waitFor({timeout:4000})
  }
  await waitFor('等待选择')
  const history = []
  return {
    async capture() {
      await verify()
      return page.screenshot({type:'png'})
    },
    async choose(code, signal) {
      assert.match(code, /^[0-9]{3}$/)
      await verify()
      // The DOM is an independent judge. No answer goes to the model.
      const target = page.getByRole('button',{name:code,exact:true})
      assert.equal(await target.count(),1,'Unknown or stale target')
      assert.equal(await target.getAttribute('data-correct'),'true','Wrong color')
      await verify()
      signal.throwIfAborted()
      await target.click({timeout:1500})
      history.push(code)
      await waitFor(history.length===3?'已完成':'等待选择')
      assert.equal(await page.locator('#history').innerText(),history.join(' → '))
      return history.length
    },
  }
}
