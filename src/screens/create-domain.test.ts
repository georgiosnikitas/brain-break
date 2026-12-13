import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExitPromptError } from '@inquirer/core'
import { validateDomainName, showCreateDomainScreen } from './create-domain.js'
import { writeDomain, readDomain, listDomains, _setDataDir } from '../domain/store.js'
import { defaultDomainFile } from '../domain/schema.js'
import { clearAndBanner } from '../utils/screen.js'

// ---------------------------------------------------------------------------
// Mock @inquirer/prompts so interactive prompts can be controlled in tests
// ---------------------------------------------------------------------------
vi.mock('@inquirer/prompts', () => ({
  select: vi.fn(),
  input: vi.fn(),
  Separator: vi.fn(),
}))

vi.mock('../utils/screen.js', () => ({ clearScreen: vi.fn(), clearAndBanner: vi.fn() }))

import { select, input } from '@inquirer/prompts'
const mockSelect = vi.mocked(select)
const mockInput = vi.mocked(input)

// ---------------------------------------------------------------------------
// validateDomainName — pure unit tests
// ---------------------------------------------------------------------------
describe('validateDomainName', () => {
  it('returns error string for empty input', () => {
    const result = validateDomainName('')
    expect(typeof result).toBe('string')
    expect(result).toBeTruthy()
  })

  it('returns error string for whitespace-only input', () => {
    const result = validateDomainName('   ')
    expect(typeof result).toBe('string')
    expect(result).toBeTruthy()
  })

  it('returns error string when slug resolves to empty (e.g. "---")', () => {
    const result = validateDomainName('---')
    expect(typeof result).toBe('string')
    expect(result).toBeTruthy()
  })

  it('rejects the reserved settings filename', () => {
    expect(validateDomainName('Settings')).toBe('Domain name is reserved')
  })

  it('returns true for a valid domain name', () => {
    const result = validateDomainName('Spring Boot microservices')
    expect(result).toBe(true)
  })

  it('returns true for a single word', () => {
    expect(validateDomainName('kubernetes')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// showCreateDomainScreen — integration tests with isolated file I/O
// ---------------------------------------------------------------------------
let testDir: string

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'brain-break-create-'))
  _setDataDir(testDir)
  mockInput.mockReset()
  mockSelect.mockReset()
})

afterEach(async () => {
  await rm(testDir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('showCreateDomainScreen', () => {
  it('creates more domains after the first, including when an existing domain is archived', async () => {
    async function create(name: string) {
      mockInput.mockResolvedValueOnce(name)
      mockSelect.mockResolvedValueOnce(2).mockResolvedValueOnce('save')
      await showCreateDomainScreen()
    }

    await create('First topic')
    await create('Second topic')

    const first = await readDomain('first-topic')
    if (!first.ok) throw new Error(first.error)
    expect(await writeDomain('first-topic', {
      ...first.data,
      meta: { ...first.data.meta, archived: true },
    })).toEqual({ ok: true, data: undefined })
    await create('Third topic')

    const list = await listDomains()
    if (!list.ok) throw new Error(list.error)
    expect(list.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug: 'first-topic', meta: expect.objectContaining({ archived: true }) }),
      expect.objectContaining({ slug: 'second-topic', meta: expect.objectContaining({ archived: false }) }),
      expect.objectContaining({ slug: 'third-topic', meta: expect.objectContaining({ archived: false }) }),
    ]))
    expect(list.data).toHaveLength(3)
  })

  it('creates domain file when slug is new', async () => {
    mockInput.mockResolvedValueOnce('Spring Boot microservices')
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    await showCreateDomainScreen()

    const result = await readDomain('spring-boot-microservices')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.meta.score).toBe(0)
    expect(result.data.meta.difficultyLevel).toBe(2)
    expect(result.data.meta.startingDifficulty).toBe(2)
    expect(result.data.history).toEqual([])
  })

  it('creates domain with non-default starting difficulty', async () => {
    mockInput.mockResolvedValueOnce('Advanced topic')
    mockSelect.mockResolvedValueOnce(4)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    await showCreateDomainScreen()

    const result = await readDomain('advanced-topic')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.meta.difficultyLevel).toBe(4)
    expect(result.data.meta.startingDifficulty).toBe(4)
  })

  it('does not overwrite existing domain and warns when slug already exists', async () => {
    // Pre-create with a non-default score to detect overwrites
    const existing = { ...defaultDomainFile(), meta: { ...defaultDomainFile().meta, score: 999 } }
    await writeDomain('my-topic', existing)

    mockInput
      .mockResolvedValueOnce('my-topic')     // first attempt — duplicate
      .mockResolvedValueOnce('other-topic')  // second attempt — unique
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await showCreateDomainScreen()

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('A domain named "my-topic" already exists.'))
    warnSpy.mockRestore()

    // Existing data must be preserved — score still 999, not reset to 0
    const result = await readDomain('my-topic')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.meta.score).toBe(999)

    // Second unique domain should have been created
    const result2 = await readDomain('other-topic')
    expect(result2.ok).toBe(true)
  })

  it('does not create a file when slug matches an archived domain', async () => {
    const archived = { ...defaultDomainFile(), meta: { ...defaultDomainFile().meta, archived: true } }
    await writeDomain('archived-topic', archived)

    mockInput
      .mockResolvedValueOnce('archived-topic')  // first attempt — archived duplicate
      .mockResolvedValueOnce('fresh-topic')     // second attempt — unique
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await showCreateDomainScreen()

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('A domain named "archived-topic" already exists in your archived domains.'))
    warnSpy.mockRestore()

    // listDomains should still show exactly one entry for archived slug (no duplicate written)
    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data.filter((e) => e.slug === 'archived-topic')).toHaveLength(1)

    // Second unique domain should have been created
    const result = await readDomain('fresh-topic')
    expect(result.ok).toBe(true)
  })

  it('detects duplicate via slugified comparison', async () => {
    // Pre-create with slug "python-3"
    await writeDomain('python-3', defaultDomainFile())

    mockInput
      .mockResolvedValueOnce('Python 3')       // slugifies to "python-3" — duplicate
      .mockResolvedValueOnce('python-basics')   // unique
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await showCreateDomainScreen()

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('A domain named "Python 3" already exists.'))
    warnSpy.mockRestore()

    // Unique domain should have been created
    const result = await readDomain('python-basics')
    expect(result.ok).toBe(true)
  })

  it('logs an error and does not write when listDomains fails', async () => {
    // Point DATA_DIR at a file to force readdir to fail with ENOTDIR → { ok: false }
    const fakePath = join(testDir, 'not-a-dir')
    await writeFile(fakePath, 'data')
    _setDataDir(fakePath)

    mockInput.mockResolvedValueOnce('new-topic')
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await showCreateDomainScreen()

    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()

    // Restore real testDir and confirm no domain file was created
    _setDataDir(testDir)
    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data.filter((e) => e.slug === 'new-topic')).toHaveLength(0)
  })

  it('Back: does not create domain and returns without error', async () => {
    mockInput.mockResolvedValueOnce('some-topic')
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('back') // nav

    await expect(showCreateDomainScreen()).resolves.toBeUndefined()

    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data.filter((e) => e.slug === 'some-topic')).toHaveLength(0)
  })

  it('Back at difficulty: does not create domain and returns without error', async () => {
    mockInput.mockResolvedValueOnce('some-topic')
    mockSelect.mockResolvedValueOnce('back') // back at difficulty

    await expect(showCreateDomainScreen()).resolves.toBeUndefined()

    expect(mockSelect).toHaveBeenCalledOnce()
    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data.filter((e) => e.slug === 'some-topic')).toHaveLength(0)
  })

  it('returns silently when ExitPromptError is thrown from input', async () => {
    mockInput.mockRejectedValueOnce(new ExitPromptError())

    await expect(showCreateDomainScreen()).resolves.toBeUndefined()

    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data).toHaveLength(0)
  })

  it('returns silently when ExitPromptError is thrown from nav select', async () => {
    mockInput.mockResolvedValueOnce('some-topic')
    mockSelect.mockResolvedValueOnce(2)
    mockSelect.mockRejectedValueOnce(new ExitPromptError())

    await expect(showCreateDomainScreen()).resolves.toBeUndefined()

    const list = await listDomains()
    expect(list.ok).toBe(true)
    if (!list.ok) return
    expect(list.data).toHaveLength(0)
  })

  it('logs an error when writeDomain fails', async () => {
    mockInput.mockResolvedValueOnce('new-topic')
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav
    const { chmod } = await import('node:fs/promises')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Make the data directory read-only so the atomic tmp write fails
    await chmod(testDir, 0o555)
    try {
      await showCreateDomainScreen()
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to create domain'))
    } finally {
      await chmod(testDir, 0o755)
      errorSpy.mockRestore()
    }
  })

  it('calls clearScreen before the input prompt', async () => {
    mockInput.mockResolvedValueOnce('new domain name')
    mockSelect.mockResolvedValueOnce(2)      // difficulty
    mockSelect.mockResolvedValueOnce('save') // nav

    await showCreateDomainScreen()

    expect(vi.mocked(clearAndBanner)).toHaveBeenCalled()
  })

  it('re-throws non-ExitPromptError from input prompt', async () => {
    const boom = new Error('unexpected input failure')
    mockInput.mockRejectedValueOnce(boom)

    await expect(showCreateDomainScreen()).rejects.toThrow('unexpected input failure')
  })
})
