import { readFile, writeFile, rename, mkdir, readdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { DomainFileSchema, DomainFile, DomainMeta, defaultDomainFile, Result, SettingsFileSchema, SettingsFile, defaultSettings } from './schema.js'
import { forEachSequentially } from '../utils/async.js'

// ---------------------------------------------------------------------------
// DomainListEntry — discriminated union to surface corrupted domains to screens
// ---------------------------------------------------------------------------
export type DomainListEntry =
  | { slug: string; meta: DomainMeta; corrupted: false }
  | { slug: string; corrupted: true }

// ---------------------------------------------------------------------------
// Data directory — overridable in tests via _setDataDir()
// ---------------------------------------------------------------------------
let DATA_DIR = join(homedir(), '.brain-break')

/** @internal — test use only */
export function _setDataDir(path: string): void {
  DATA_DIR = path
}

function domainPath(slug: string): string {
  if (slug.toLowerCase() === 'settings') {
    throw new Error('The "settings" filename is reserved for application settings')
  }
  return join(DATA_DIR, `${slug}.json`)
}

function tmpPath(slug: string): string {
  return join(DATA_DIR, `.tmp-${slug}.json`)
}

// ---------------------------------------------------------------------------
// writeDomain — atomic write-then-rename
// ---------------------------------------------------------------------------
export async function writeDomain(slug: string, domain: DomainFile): Promise<Result<void>> {
  const tmp = tmpPath(slug)
  try {
    await mkdir(DATA_DIR, { recursive: true })
    await writeFile(tmp, JSON.stringify(domain, null, 2), 'utf8')
    await rename(tmp, domainPath(slug))
    return { ok: true, data: undefined }
  } catch (err) {
    try { await unlink(tmp) } catch { /* best-effort cleanup */ }
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: `Failed to write domain "${slug}": ${message}` }
  }
}

// ---------------------------------------------------------------------------
// readDomain — read + Zod validate; ENOENT → defaultDomainFile()
// ---------------------------------------------------------------------------
export async function readDomain(slug: string): Promise<Result<DomainFile>> {
  try {
    const raw = await readFile(domainPath(slug), 'utf8')
    const parsed = JSON.parse(raw)
    const result = DomainFileSchema.safeParse(parsed)
    if (!result.success) {
      return {
        ok: false,
        error: `Domain data for ${slug} appears corrupted and cannot be loaded. Starting fresh.`,
      }
    }
    return { ok: true, data: result.data }
  } catch (err) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ok: true, data: defaultDomainFile() }
    }
    return {
      ok: false,
      error: `Domain data for ${slug} appears corrupted and cannot be loaded. Starting fresh.`,
    }
  }
}

// ---------------------------------------------------------------------------
// deleteDomain — permanently remove a domain file
// ---------------------------------------------------------------------------
export async function deleteDomain(slug: string): Promise<Result<void>> {
  try {
    await unlink(domainPath(slug))
    return { ok: true, data: undefined }
  } catch (err) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ok: true, data: undefined }
    }
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: `Failed to delete domain "${slug}": ${message}` }
  }
}

// ---------------------------------------------------------------------------
// listDomains — all *.json files excluding .tmp-* prefixes; dir missing → []
// ---------------------------------------------------------------------------
export async function listDomains(): Promise<Result<DomainListEntry[]>> {
  try {
    const entries = await readdir(DATA_DIR)
    const domainFiles = entries.filter(
      (entry) => entry.endsWith('.json') && !entry.startsWith('.tmp-') && entry !== 'settings.json',
    )
    const results: DomainListEntry[] = []
    // Read one full history at a time so listing domains doesn't load all histories at once.
    await forEachSequentially(domainFiles, async (entry) => {
      const slug = entry.slice(0, -5)
      const result = await readDomain(slug)
      results.push(result.ok
        ? { slug, meta: result.data.meta, corrupted: false }
        : { slug, corrupted: true })
    })

    return { ok: true, data: results }
  } catch (err) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ok: true, data: [] }
    }
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: `Failed to list domains: ${message}` }
  }
}

// ---------------------------------------------------------------------------
// Settings — read/write ~/.brain-break/settings.json
// ---------------------------------------------------------------------------
let _SETTINGS_PATH: string | null = null

/** @internal — test use only */
export function _setSettingsPath(path: string | null): void {
  _SETTINGS_PATH = path
}

function settingsPath(): string {
  return _SETTINGS_PATH ?? join(DATA_DIR, 'settings.json')
}

function settingsTmpPath(): string {
  return join(dirname(settingsPath()), '.tmp-settings.json')
}

const TONE_MIGRATIONS: Record<string, string> = {
  normal: 'natural',
  enthusiastic: 'expressive',
}

function migrateSettings(parsed: unknown): unknown {
  if (parsed === null || typeof parsed !== 'object') return parsed
  if ('tone' in parsed && typeof parsed.tone === 'string' && parsed.tone in TONE_MIGRATIONS) {
    return { ...parsed, tone: TONE_MIGRATIONS[parsed.tone] }
  }
  return parsed
}

export async function readSettings(): Promise<Result<SettingsFile>> {
  try {
    const raw = await readFile(settingsPath(), 'utf8')
    const parsed = migrateSettings(JSON.parse(raw))
    // The schema strips retired fields (including license) without rewriting the file.
    const result = SettingsFileSchema.safeParse(parsed)
    if (!result.success) {
      return { ok: true, data: defaultSettings() }
    }
    return { ok: true, data: result.data }
  } catch (err) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ok: true, data: defaultSettings() }
    }
    return { ok: true, data: defaultSettings() }
  }
}

export async function writeSettings(settings: SettingsFile): Promise<Result<void>> {
  const tmp = settingsTmpPath()
  const target = settingsPath()
  try {
    await mkdir(dirname(target), { recursive: true })
    await writeFile(tmp, JSON.stringify(settings, null, 2), 'utf8')
    await rename(tmp, target)
    return { ok: true, data: undefined }
  } catch (err) {
    try { await unlink(tmp) } catch { /* best-effort cleanup */ }
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: `Failed to write settings: ${message}` }
  }
}

// ---------------------------------------------------------------------------
// Convenience loaders — read-or-default with optional warning
// ---------------------------------------------------------------------------

export async function loadDomainOrDefault(slug: string, warnOnError = true): Promise<DomainFile> {
  const result = await readDomain(slug)
  if (!result.ok && warnOnError) {
    console.warn(`Domain data for ${slug} appears corrupted and cannot be loaded. Starting fresh.`)
  }
  return result.ok ? result.data : defaultDomainFile()
}

export async function loadSettingsOrDefault(): Promise<SettingsFile> {
  const result = await readSettings()
  return result.ok ? result.data : defaultSettings()
}
