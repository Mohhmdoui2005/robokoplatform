import { downloadTextFile, toCsv } from '../../lib/csv'
import { Button } from '../ui/Button'

export type CredentialRow = {
  name: string
  code: string
  pin: string
}

type CredentialSheetProps = {
  title: string
  rows: CredentialRow[]
  note?: string
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] as string,
  )
}

/**
 * Prints from a clean window so the modal and its scrolling container cannot
 * clip a long sheet. Falls back to the page print styles if the popup is
 * blocked.
 */
function printCredentialSheet(
  title: string,
  rows: CredentialRow[],
  note: string,
) {
  const printWindow = window.open('', '_blank', 'width=820,height=900')
  if (!printWindow) {
    window.print()
    return
  }

  const tableRows = rows
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.name)}</td><td class="mono">${escapeHtml(
          row.code,
        )}</td><td class="mono">${escapeHtml(row.pin)}</td></tr>`,
    )
    .join('')

  printWindow.document.write(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root { --ink: #1b1512; --ink-soft: #5a4c42; --cream: #f7f0e1; --rule: #dccdb0; }
      body { font-family: system-ui, sans-serif; color: var(--ink); padding: 24px; }
      h1 { font-size: 22px; text-transform: uppercase; letter-spacing: .04em; }
      p { font-size: 12px; color: var(--ink-soft); }
      table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
      th, td { border: 1px solid var(--rule); padding: 8px; text-align: left; }
      th { background: var(--cream); text-transform: uppercase; letter-spacing: .06em; font-size: 11px; }
      .mono { font-family: ui-monospace, Consolas, monospace; text-transform: uppercase; }
      caption { caption-side: top; text-align: left; font-size: 11px; color: var(--ink-soft); padding-bottom: 6px; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(title)}</h1>
    <p>Roboko 2026 · badge login details</p>
    <table>
      <caption>Team login credentials</caption>
      <thead><tr><th scope="col">Team</th><th scope="col">Code</th><th scope="col">PIN</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
    <p>${escapeHtml(note)}</p>
  </body>
</html>`)
  printWindow.document.close()
  printWindow.focus()
  printWindow.print()
}

/**
 * A printable credential sheet. On screen it also offers CSV download.
 * The `.print-area` class makes only this block visible when printing.
 */
const DEFAULT_NOTE =
  'Each team signs in with its code and 6-digit PIN. Keep this sheet away from public view.'

export function CredentialSheet({ title, rows, note }: CredentialSheetProps) {
  const csv = toCsv(
    ['team', 'code', 'pin'],
    rows.map((row) => [row.name, row.code, row.pin]),
  )
  const resolvedNote = note ?? DEFAULT_NOTE

  return (
    <div>
      <div className="print-area">
        <h3 className="font-display text-2xl uppercase tracking-tight text-ink-900">
          {title}
        </h3>
        <p className="mt-1 text-sm font-semibold text-gold-700">
          Roboko 2026 · badge login details
        </p>

        {rows.length === 0 ? (
          <p className="mt-4 text-sm text-ink-600">There are no logins to show.</p>
        ) : (
          <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">Individual credential cards</caption>
            <thead>
              <tr>
                <th scope="col" className="border border-cream-300 bg-cream-100 px-3 py-2 font-bold uppercase tracking-wide">
                  Team
                </th>
                <th scope="col" className="border border-cream-300 bg-cream-100 px-3 py-2 font-bold uppercase tracking-wide">
                  Code
                </th>
                <th scope="col" className="border border-cream-300 bg-cream-100 px-3 py-2 font-bold uppercase tracking-wide">
                  PIN
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.code}>
                  <td className="border border-cream-300 px-3 py-2">{row.name}</td>
                  <td className="border border-cream-300 px-3 py-2 font-mono uppercase">
                    {row.code}
                  </td>
                  <td className="border border-cream-300 px-3 py-2 font-mono">
                    {row.pin}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <p className="mt-3 text-xs leading-relaxed text-ink-600">
          {resolvedNote}
        </p>
      </div>

      <div className="no-print mt-5 flex flex-wrap gap-2">
        <Button
          onClick={() => printCredentialSheet(title, rows, resolvedNote)}
          disabled={rows.length === 0}
        >
          Print
        </Button>
        <Button
          variant="secondary"
          onClick={() => downloadTextFile('roboko-credentials.csv', csv)}
          disabled={rows.length === 0}
        >
          Download CSV
        </Button>
      </div>
    </div>
  )
}
