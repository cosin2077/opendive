/**
 * Playwright/CDP BrowserBackend for OpenDive MCP.
 * Dynamically loads `playwright-core` so `@opendive/stream` core stays 100% zero-dependency.
 */
import { decodePngToRgba, encodeRgbaToPng } from './png.mjs'

const KEY_MAP = {
  control: 'Control',
  ctrl: 'Control',
  cmd: 'Meta',
  meta: 'Meta',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  enter: 'Enter',
  return: 'Enter',
  esc: 'Escape',
  escape: 'Escape',
  tab: 'Tab',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  delete: 'Backspace',
  backspace: 'Backspace',
  forwarddelete: 'Delete',
}

export async function createPlaywrightBackend(options = {}) {
  const {
    executablePath = process.env.CHROMIUM || undefined,
    headless = process.env.OPENDIVE_HEADLESS !== '0',
    width = 1280,
    height = 840,
    noSandbox = process.env.OPENDIVE_NO_SANDBOX === '1',
  } = options

  let playwright
  try {
    playwright = await import('playwright-core')
  } catch {
    throw new Error('playwright-core is required to run opendive-mcp. Install it with: pnpm add playwright-core')
  }

  const args = ['--disable-blink-features=AutomationControlled']
  if (noSandbox) args.push('--no-sandbox')

  const browser = await playwright.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless,
    args,
  })
  const context = await browser.newContext({ viewport: { width, height } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)

  async function navigate(url) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 })
    await page.waitForTimeout(800)
    return { url: page.url(), title: await page.title() }
  }

  async function surface() {
    return page.evaluate(() => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      const canvases = [...document.querySelectorAll('canvas')]
      const canvasRects = []
      for (const c of canvases) {
        const r = c.getBoundingClientRect()
        if (r.width >= 40 && r.height >= 40 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw) {
          canvasRects.push({
            x: Math.max(0, Math.round(r.left)),
            y: Math.max(0, Math.round(r.top)),
            width: Math.min(vw, Math.round(r.width)),
            height: Math.min(vh, Math.round(r.height)),
          })
        }
      }

      const roleOf = el => {
        const r = (el.getAttribute('role') || '').toLowerCase()
        if (r === 'button') return 'AXButton'
        if (r === 'link') return 'AXLink'
        if (r === 'checkbox') return 'AXCheckBox'
        if (r === 'tab') return 'AXTab'
        if (r === 'textbox' || r === 'searchbox') return 'AXTextField'
        const tag = el.tagName.toLowerCase()
        if (tag === 'a') return 'AXLink'
        if (tag === 'button') return 'AXButton'
        if (tag === 'textarea') return 'AXTextArea'
        if (tag === 'input') {
          const t = (el.type || '').toLowerCase()
          if (t === 'checkbox') return 'AXCheckBox'
          if (t === 'radio') return 'AXRadioButton'
          if (t === 'search') return 'AXSearchField'
          if (t === 'submit' || t === 'button') return 'AXButton'
          return 'AXTextField'
        }
        return 'AXButton'
      }

      const selector = 'a,button,input,textarea,select,[role="button"],[role="link"],[role="checkbox"],[role="tab"],[role="menuitem"]'
      const elements = []
      let visibleCount = 0
      let labeledCount = 0
      for (const el of document.querySelectorAll(selector)) {
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden') continue
        // Preserve opacity:0 interactive controls (like React TodoMVC .toggle checkboxes) when pointer-events are active!
        if (Number(cs.opacity) === 0 && cs.pointerEvents === 'none') continue
        const r = el.getBoundingClientRect()
        if (r.width < 6 || r.height < 6 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue
        visibleCount++
        const labelEl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label')
        const siblingLabel =
          el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')
            ? el.parentElement?.querySelector('label')
            : null
        const baseLabel = (
          el.getAttribute('aria-label') ||
          el.getAttribute('title') ||
          labelEl?.textContent ||
          el.textContent ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
        const sibText = (siblingLabel?.textContent || '').replace(/\s+/g, ' ').trim()
        const title = (sibText && !baseLabel.includes(sibText) ? `${baseLabel} ${sibText}`.trim() : baseLabel).slice(0, 80)
        const placeholder = (el.getAttribute('placeholder') || '').trim().slice(0, 60)
        if (title || placeholder || el.id) labeledCount++
        if (elements.length < 160) {
          elements.push({
            n: elements.length + 1,
            role: roleOf(el),
            x: Math.round(r.left),
            y: Math.round(r.top),
            w: Math.round(r.width),
            h: Math.round(r.height),
            ...(title ? { title } : {}),
            ...(placeholder ? { placeholder } : {}),
            ...(el.id ? { id: el.id } : {}),
            ...(el.disabled ? { enabled: false } : {}),
          })
        }
      }

      const domCoverage = visibleCount > 0 ? Math.min(1, labeledCount / visibleCount) : 0
      const domSignature = `${location.href}|${elements.length}|${elements
        .slice(0, 40)
        .map(e => `${e.role}:${e.title || e.placeholder || e.id}`)
        .join(';')}`
      return {
        url: location.href,
        title: document.title,
        width: vw,
        height: vh,
        hasCanvas: canvasRects.length > 0,
        canvasRects,
        domCoverage: +domCoverage.toFixed(3),
        domSignature,
        elements,
      }
    })
  }

  async function captureRgba() {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    return decodePngToRgba(Buffer.from(data, 'base64'))
  }

  async function encodeImage(pixels) {
    const png = encodeRgbaToPng(pixels)
    return { base64: png.toString('base64'), mimeType: 'image/png' }
  }

  async function click(x, y) {
    await page.mouse.click(x, y)
    await page.waitForTimeout(250)
  }

  async function type(text) {
    await page.keyboard.insertText(text)
    await page.waitForTimeout(120)
  }

  async function press(keys) {
    const mapped = keys.map(k => KEY_MAP[k.toLowerCase()] ?? k)
    await page.keyboard.press(mapped.join('+'))
    await page.waitForTimeout(150)
  }

  async function scroll(dx, dy) {
    await page.evaluate(({ x, y }) => window.scrollBy(x, y), { x: dx, y: dy })
    await page.waitForTimeout(150)
  }

  async function close() {
    await browser.close().catch(() => {})
  }

  return { navigate, surface, captureRgba, encodeImage, click, type, press, scroll, close, page }
}
