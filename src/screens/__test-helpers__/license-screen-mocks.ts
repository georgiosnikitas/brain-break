/**
 * Shared hoisted mock factories for license screen tests.
 *
 * `activate-license.test.ts` and `license-info.test.ts` both need an `ora` spinner
 * mock that records `start`/`stop` ordering plus a `qrcode-terminal` mock. The
 * duplication of those ~28 lines is consolidated here.
 *
 * Usage (inside a test file):
 *   const oraMocks = vi.hoisted(async () => {
 *     const { createLicenseScreenOraMocks } = await import('./__test-helpers__/license-screen-mocks.js')
 *     return createLicenseScreenOraMocks()
 *   })
 */
import { vi } from 'vitest'

export interface LicenseScreenOraMocks {
  order: string[]
  ora: ReturnType<typeof vi.fn>
  spinner: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
}

export function createLicenseScreenOraMocks(): LicenseScreenOraMocks {
  const order: string[] = []
  const spinner = {
    start: vi.fn(),
    stop: vi.fn(),
  }
  spinner.start.mockImplementation(() => {
    order.push('start')
    return spinner
  })
  spinner.stop.mockImplementation(() => {
    order.push('stop')
  })
  return {
    order,
    ora: vi.fn(() => spinner),
    spinner,
  }
}

export function createLicenseScreenQrMocks(): { generate: ReturnType<typeof vi.fn> } {
  return {
    generate: vi.fn((_url: string, _opts: unknown, cb: (code: string) => void) => cb('QR\nCODE')),
  }
}
