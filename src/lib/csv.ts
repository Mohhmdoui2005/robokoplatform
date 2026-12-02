import { isValidBadgeCode, normalizeBadgeCode } from '../data/auth'

/**
 * Small dependency-free CSV parser (RFC 4180 style: quoted fields, escaped
 * quotes, CRLF or LF). Returns records with the line number they started on so
 * validation errors can point at the source.
 */
export type CsvRecord = { line: number; values: string[] }

export function parseCsv(text: string): CsvRecord[] {
  const input = text.replace(/^\uFEFF/, '')
  const records: CsvRecord[] = []
  let values: string[] = []
  let field = ''
  let inQuotes = false
  let line = 1
  let recordLine = 1
  let index = 0

  while (index < input.length) {
    const char = input[index]

    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"'
          index += 2
          continue
        }
        inQuotes = false
        index += 1
        continue
      }
      if (char === '\n') line += 1
      field += char
      index += 1
      continue
    }

    if (char === '"') {
      inQuotes = true
      index += 1
      continue
    }
    if (char === ',') {
      values.push(field)
      field = ''
      index += 1
      continue
    }
    if (char === '\r') {
      index += 1
      continue
    }
    if (char === '\n') {
      values.push(field)
      records.push({ line: recordLine, values })
      values = []
      field = ''
      line += 1
      recordLine = line
      index += 1
      continue
    }

    field += char
    index += 1
  }

  if (field.length > 0 || values.length > 0) {
    values.push(field)
    records.push({ line: recordLine, values })
  }

  return records.filter((record) =>
    record.values.some((value) => value.trim() !== ''),
  )
}

export type TeamImportRow = {
  name: string
  code?: string
  line: number
}

export type CsvIssue = {
  line: number
  message: string
}

export type TeamCsvResult = {
  rows: TeamImportRow[]
  issues: CsvIssue[]
}

export type MatchCsvRow = {
  line: number
  teamA: string
  teamB: string
  arena: string
  order: string
}

export type MatchCsvResult = {
  rows: MatchCsvRow[]
  issues: CsvIssue[]
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

/**
 * Reads a Phase 1 match file. The required columns are team_a, team_b, arena,
 * and order. "dohyo" is accepted instead of arena, and "slot" instead of order.
 * Semantic checks (unknown team, rematch, counts) happen against the database.
 */
export function parseMatchCsv(text: string): MatchCsvResult {
  const records = parseCsv(text)
  if (records.length === 0) {
    return { rows: [], issues: [{ line: 0, message: 'The file is empty.' }] }
  }

  const header = records[0].values.map(normalizeHeader)
  const teamAIndex = header.indexOf('team_a')
  const teamBIndex = header.indexOf('team_b')
  const arenaIndex =
    header.indexOf('arena') !== -1 ? header.indexOf('arena') : header.indexOf('dohyo')
  const orderIndex =
    header.indexOf('order') !== -1 ? header.indexOf('order') : header.indexOf('slot')

  if (teamAIndex === -1 || teamBIndex === -1 || arenaIndex === -1 || orderIndex === -1) {
    return {
      rows: [],
      issues: [
        {
          line: records[0].line,
          message:
            'The first row must be a header containing team_a, team_b, arena, and order.',
        },
      ],
    }
  }

  return {
    rows: records.slice(1).map((record) => ({
      line: record.line,
      teamA: (record.values[teamAIndex] ?? '').trim(),
      teamB: (record.values[teamBIndex] ?? '').trim(),
      arena: (record.values[arenaIndex] ?? '').trim(),
      order: (record.values[orderIndex] ?? '').trim(),
    })),
    issues: [],
  }
}

/**
 * Validates a team import file. The header must contain "name"; "code" is
 * optional. Codes are normalized and must be 3–24 letters, digits and inner
 * hyphens. Names and codes must be unique within the file; the Edge Function
 * checks them against the database as well.
 */
export function parseTeamCsv(text: string): TeamCsvResult {
  const records = parseCsv(text)
  if (records.length === 0) {
    return { rows: [], issues: [{ line: 0, message: 'The file is empty.' }] }
  }

  const header = records[0].values.map((value) => value.trim().toLowerCase())
  const nameIndex = header.indexOf('name')
  const codeIndex = header.indexOf('code')

  if (nameIndex === -1) {
    return {
      rows: [],
      issues: [
        {
          line: records[0].line,
          message: 'The first row must be a header containing "name".',
        },
      ],
    }
  }

  const rows: TeamImportRow[] = []
  const issues: CsvIssue[] = []
  const names = new Set<string>()
  const codes = new Set<string>()

  for (const record of records.slice(1)) {
    const line = record.line
    const name = (record.values[nameIndex] ?? '').trim()

    if (!name) {
      issues.push({ line, message: 'Team name is empty.' })
      continue
    }
    if (name.length > 80) {
      issues.push({ line, message: 'Team name is longer than 80 characters.' })
      continue
    }

    const nameKey = name.toLowerCase()
    if (names.has(nameKey)) {
      issues.push({ line, message: `Duplicate team name "${name}".` })
      continue
    }
    names.add(nameKey)

    const rawCode = codeIndex === -1
      ? ''
      : (record.values[codeIndex] ?? '').trim()

    let code: string | undefined
    if (rawCode) {
      code = normalizeBadgeCode(rawCode)
      if (!isValidBadgeCode(code)) {
        issues.push({
          line,
          message: `Code "${rawCode}" must be 3–24 letters, numbers or hyphens.`,
        })
        continue
      }
      if (codes.has(code)) {
        issues.push({ line, message: `Duplicate code "${code}".` })
        continue
      }
      codes.add(code)
    }

    rows.push({ name, code, line })
  }

  return { rows, issues }
}

function escapeCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function toCsv(headers: string[], rows: string[][]): string {
  return [headers, ...rows]
    .map((row) => row.map(escapeCell).join(','))
    .join('\r\n')
}

/** Browser download helper used by the credential export and CSV template. */
export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/csv;charset=utf-8',
) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export const CSV_TEMPLATE = 'name,code\r\nSHOGUN-01,\r\nSAMURAI-02,samurai-02\r\n'

export const MATCH_CSV_TEMPLATE =
  'team_a,team_b,arena,order\r\nTeam A,Team B,Dohyo 1,1\r\nTeam C,Team D,Dohyo 2,2\r\n'
