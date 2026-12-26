import { launch } from '../scripts/browser.mjs'

const baseUrl = process.env.CASEAXIS_DEV_URL ?? 'http://127.0.0.1:3000'
const browser = await launch()
const browserPage = await browser.newPage({
  viewport: { width: 1440, height: 940 },
  deviceScaleFactor: 1,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  reducedMotion: 'reduce',
})
const consoleErrors = []
const pageErrors = []
const failedRequests = []
browserPage.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})
browserPage.on('pageerror', error => pageErrors.push(error.message))
browserPage.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()} · ${request.failure()?.errorText ?? 'failed'}`))

try {
  await browserPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await browserPage.locator('.app[data-ready="true"]').waitFor({ timeout: 10000 })
  await browserPage.evaluate(() => document.fonts.ready)
  const favicon = await browserPage.request.get(`${baseUrl}/favicon.ico`)
  const result = {
    url: baseUrl,
    ready: true,
    favicon_status: favicon.status(),
    console_errors: consoleErrors,
    page_errors: pageErrors,
    failed_requests: failedRequests,
  }
  console.log(JSON.stringify(result, null, 2))
  if (favicon.status() !== 200 || consoleErrors.length || pageErrors.length || failedRequests.length) process.exitCode = 1
} finally {
  await browser.close()
}
