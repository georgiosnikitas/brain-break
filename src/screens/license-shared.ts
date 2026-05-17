import { select, Separator } from '@inquirer/prompts'
import { ExitPromptError } from '@inquirer/core'
import qrcode from 'qrcode-terminal'
import { header, menuTheme } from '../utils/format.js'
import { clearAndBanner } from '../utils/screen.js'

/**
 * Show a navigation `select` prompt with a single back option. Swallows
 * `ExitPromptError` so Ctrl-C returns naturally instead of crashing the screen.
 */
export async function awaitBackPrompt(label = '↩️  Back'): Promise<void> {
  try {
    await select({
      message: 'Navigation',
      choices: [new Separator(), { name: label, value: 'back' as const }],
      theme: menuTheme,
    })
  } catch (err) {
    if (!(err instanceof ExitPromptError)) throw err
  }
}

/**
 * Render a branded screen containing a QR code for the given URL plus the URL
 * in plain text, then wait for the user to press Back.
 */
export async function renderUrlScreen(title: string, url: string): Promise<void> {
  clearAndBanner()
  console.log(header(title))
  console.log('')
  await new Promise<void>((resolve) => {
    qrcode.generate(url, { small: true }, (code) => {
      const indented = code.split('\n').map((line) => `  ${line}`).join('\n')
      console.log(indented)
      resolve()
    })
  })
  console.log(`\n  ${url}\n`)
  await awaitBackPrompt()
}
