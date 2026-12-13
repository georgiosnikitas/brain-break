import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defaultSettings } from './domain/schema.js'

vi.mock('./router.js', () => ({
  showHome: vi.fn(),
  showProviderSetup: vi.fn(),
  showWelcome: vi.fn(),
}))

vi.mock('./domain/store.js', () => ({
  readSettings: vi.fn(),
}))

vi.mock('./domain/schema.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./domain/schema.js')>()
  return { ...actual }
})

import { showHome, showProviderSetup, showWelcome } from './router.js'
import { readSettings } from './domain/store.js'

const mockReadSettings = vi.mocked(readSettings)
const mockShowHome = vi.mocked(showHome)
const mockShowProviderSetup = vi.mocked(showProviderSetup)
const mockShowWelcome = vi.mocked(showWelcome)

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  mockReadSettings.mockReset()
})

afterEach(() => vi.restoreAllMocks())

describe('startup flow', () => {
  it('shows provider setup, welcome, then home when provider is null and setup is not skipped', async () => {
    const settings = defaultSettings() // provider: null
    mockReadSettings.mockResolvedValueOnce({ ok: true, data: settings })
    mockShowProviderSetup.mockResolvedValueOnce(false)

    await import('./index.js')

    expect(mockShowProviderSetup).toHaveBeenCalledWith(settings)
    expect(mockShowWelcome).toHaveBeenCalledOnce()
    expect(mockShowHome).toHaveBeenCalledWith()
  })

  it('skips welcome and shows home directly when provider setup is skipped', async () => {
    const settings = defaultSettings() // provider: null
    mockReadSettings.mockResolvedValueOnce({ ok: true, data: settings })
    mockShowProviderSetup.mockResolvedValueOnce(true)

    await import('./index.js')

    expect(mockShowProviderSetup).toHaveBeenCalledWith(settings)
    expect(mockShowWelcome).not.toHaveBeenCalled()
    expect(mockShowHome).toHaveBeenCalledWith()
  })

  it('skips provider setup and shows home directly when provider is set', async () => {
    const settings = { ...defaultSettings(), provider: 'openai' as const }
    mockReadSettings.mockResolvedValueOnce({ ok: true, data: settings })

    await import('./index.js')

    expect(mockShowProviderSetup).not.toHaveBeenCalled()
    expect(mockShowHome).toHaveBeenCalledWith()
  })

  it('calls showWelcome when showWelcome setting is true', async () => {
    const settings = { ...defaultSettings(), provider: 'openai' as const, showWelcome: true }
    mockReadSettings.mockResolvedValueOnce({ ok: true, data: settings })

    await import('./index.js')

    expect(mockShowWelcome).toHaveBeenCalledOnce()
  })

  it('skips showWelcome when showWelcome setting is false', async () => {
    const settings = { ...defaultSettings(), provider: 'openai' as const, showWelcome: false }
    mockReadSettings.mockResolvedValueOnce({ ok: true, data: settings })

    await import('./index.js')

    expect(mockShowWelcome).not.toHaveBeenCalled()
    expect(mockShowHome).toHaveBeenCalledWith()
  })

  it('reaches home offline without a licensing request even if old settings contain an active license', async () => {
    const settings = {
      ...defaultSettings(),
      provider: 'openai' as const,
      showWelcome: false,
      license: { status: 'active' as const, key: 'obsolete', instanceId: 'old-instance' },
    }
    mockReadSettings.mockResolvedValue({ ok: true, data: settings })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))

    await import('./index.js')

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(mockShowHome).toHaveBeenCalledWith()
  })
})
