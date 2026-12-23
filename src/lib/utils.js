export const uid = () => Math.random().toString(36).slice(2, 10)

export function fmt(n, dec = 2) {
  if (n == null || isNaN(n)) return ''
  return n.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + ' €'
}
export const fmt0 = (n) => fmt(n, 0)

export function pct(n) {
  if (n == null || isNaN(n) || !isFinite(n)) return ''
  return Math.round(n * 100) + ' %'
}

export const sumAmounts = (list) => Math.round(list.reduce((a, b) => a + b, 0) * 100) / 100

// Découpe "11,2+50-60" en [11.2, 50, -60] (undefined si invalide)
export function splitAmounts(s) {
  s = String(s).replace(/[\s€]/g, '').replace(/,/g, '.')
  if (!/^[-+]?\d+(\.\d+)?([+-]\d+(\.\d+)?)*$/.test(s)) return undefined
  return s.match(/[-+]?\d+(\.\d+)?/g).map((x) => Math.round(parseFloat(x) * 100) / 100)
}

// Accepte "12", "12,5", "1 200", "11,2+50+60", "100-20"…
export function parseAmount(s) {
  if (String(s).replace(/[\s€]/g, '') === '') return null
  const parts = splitAmounts(s)
  return parts && sumAmounts(parts)
}

// ---- Montants libellés : "42,5 carrefour", "12 boulangerie + 30 pharmacie - 5" ----

// "+" sépare toujours ; "-" seulement devant un nombre (pour garder les libellés « pain-choco »)
function splitSegments(s) {
  const segs = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const nextDigit = /^\s*\d/.test(s.slice(i + 1))
    const afterNum = /(\d|\s)$/.test(cur) || cur.trim() === ''
    if ((ch === '+' || (ch === '-' && nextDigit && afterNum)) && cur.trim() !== '') {
      segs.push(cur)
      cur = ch === '-' ? '-' : ''
    } else cur += ch
  }
  segs.push(cur)
  return segs
}

const ENTRY_RE = /^\s*([+-]?)\s*(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d+))?\s*€?\s*(.*?)\s*$/

/** Analyse une saisie en liste de { v, l } (l = libellé, '' si absent). undefined si invalide. */
export function parseEntries(s) {
  s = String(s ?? '')
  if (s.trim() === '') return []
  const out = []
  for (const seg of splitSegments(s)) {
    if (seg.trim() === '') return undefined
    const m = seg.match(ENTRY_RE)
    if (!m) return undefined
    const n = parseFloat(m[2].replace(/\D/g, '') + (m[3] ? '.' + m[3] : ''))
    out.push({ v: Math.round((m[1] === '-' ? -n : n) * 100) / 100, l: m[4] })
  }
  return out
}

/** Entrées d'une dépense pour un mois : [{ v, l }] (détail liste ou montant unique, avec libellés). */
export function entriesOf(m, id) {
  if (!m || m.expenses?.[id] == null) return []
  const vals = m.details?.[id]?.length > 1 ? m.details[id] : [m.expenses[id]]
  const labels = m.labels?.[id] ?? []
  return vals.map((v, i) => ({ v, l: labels[i] ?? '' }))
}

export function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
}

// Tendance vs mois précédent
export function trend(cur, prev) {
  if (cur == null && prev == null) return { s: '–', c: 'flat' }
  if (prev == null) return { s: '→', c: 'flat' }
  if (cur == null) return { s: '–', c: 'flat' }
  const d = cur - prev
  if (Math.abs(d) < 1) return { s: '≈', c: 'flat' }
  const r = d / Math.max(Math.abs(prev), 1)
  if (r >= 0.25) return { s: '↗↗', c: 'up' }
  if (r > 0) return { s: '↗', c: 'up' }
  if (r <= -0.25) return { s: '↘↘', c: 'down' }
  return { s: '↘', c: 'down' }
}
