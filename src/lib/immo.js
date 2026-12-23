// Patrimoine immobilier : valeur nette = valeur du bien − capital restant dû (somme des prêts amortissables)
// Prêts à mensualités constantes, ou lissage : le « prêt lisseur » absorbe la fin des autres prêts
// pour que la mensualité totale reste constante.

import { uid, addMonths } from './utils.js'

export const monthsDiff = (a, b) => {
  const [ya, ma] = a.split('-').map(Number)
  const [yb, mb] = b.split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}

export function newLoan(label = 'Prêt principal', start = null) {
  return { id: uid(), label, amount: null, rate: null, months: 300, start, startDate: null }
}

export function newProperty(people) {
  const shares = {}
  for (const p of people) shares[p.id] = Math.round(100 / (people.length || 1))
  return { name: 'Résidence principale', value: null, estimate: null, downPayment: null, shares, loans: [newLoan()], smoothLoanId: null }
}

/** Ancien format (un seul `loan`) → liste `loans`. */
export function migrateProperty(p) {
  if (!p.loans) {
    const l = p.loan
    p.loans = l && (l.amount != null || l.start) ? [{ id: uid(), label: 'Prêt principal', ...l }] : []
  }
  delete p.loan
  p.estimate ??= null
  p.smoothLoanId ??= null
  for (const l of p.loans) l.id ??= uid()
  return p
}

// ---- un prêt à mensualités constantes ----

/** true si le prêt est assez renseigné pour calculer l'amortissement */
export const loanReady = (l) => !!(l?.amount > 0 && l.months > 0 && l.start)

const rateOf = (l) => (l.rate ?? 0) / 100 / 12

/** mensualité constante hors assurance */
export function monthlyPayment(l) {
  const { amount, months } = l
  const r = rateOf(l)
  return r ? (amount * r) / (1 - (1 + r) ** -months) : amount / months
}

/** nombre d'échéances payées à la fin du mois k (la 1re échéance tombe le mois `start`) */
export const paidCount = (l, k) => Math.max(0, Math.min(l.months, monthsDiff(l.start, k) + 1))

/** capital restant dû à la fin du mois k (mensualités constantes) */
export function remaining(l, k) {
  const { amount, months } = l
  const m = paidCount(l, k)
  if (m >= months) return 0
  const r = rateOf(l)
  if (!r) return amount * (1 - m / months)
  const g = (1 + r) ** m
  return Math.max(0, amount * g - (monthlyPayment(l) * (g - 1)) / r)
}

export const loanEnd = (l) => addMonths(l.start, l.months - 1)

/** mensualité constante due le mois k (0 avant la 1re échéance et après la dernière) */
export const paymentAt = (l, k) => {
  const d = monthsDiff(l.start, k)
  return d >= 0 && d < l.months ? monthlyPayment(l) : 0
}

// ---- lissage ----

const cache = new Map()

/**
 * Échéancier du prêt lisseur : la mensualité totale M reste constante pendant toute sa durée,
 * sa propre échéance valant M − (échéances des autres prêts ce mois-là).
 * M = (A + Σ Oₜ·vᵗ) / Σ vᵗ, avec v = 1 / (1 + r) : la somme actualisée de ses échéances rembourse A.
 * null si pas de lissage demandé ; { ok: false } si les autres prêts dépassent M à un moment.
 */
export function smoothing(p) {
  const loans = readyLoans(p)
  const lis = loans.find((l) => l.id === p?.smoothLoanId)
  const others = loans.filter((l) => l !== lis)
  if (!lis || !others.length) return null
  const key = JSON.stringify([lis, others])
  if (cache.has(key)) return cache.get(key)

  const N = lis.months, r = rateOf(lis), v = 1 / (1 + r)
  const O = new Float64Array(N)
  for (let t = 0; t < N; t++) {
    const k = addMonths(lis.start, t)
    O[t] = others.reduce((a, l) => a + paymentAt(l, k), 0)
  }
  let sumV = 0, sumOV = 0, vt = 1
  for (let t = 0; t < N; t++) {
    vt *= v
    sumV += vt
    sumOV += O[t] * vt
  }
  const M = (lis.amount + sumOV) / sumV
  const pay = O.map((o) => M - o)
  const crd = new Float64Array(N + 1)
  crd[0] = lis.amount
  for (let t = 0; t < N; t++) crd[t + 1] = crd[t] * (1 + r) - pay[t]
  crd[N] = 0 // écart d'arrondi flottant
  const res = { loan: lis, total: M, pay, crd, ok: pay.every((x) => x > 0) }
  if (cache.size > 50) cache.clear()
  cache.set(key, res)
  return res
}

/** lissage effectif (demandé et réalisable) */
const activeSmoothing = (p) => {
  const s = smoothing(p)
  return s?.ok ? s : null
}
export const isSmoothed = (p, l) => activeSmoothing(p)?.loan.id === l.id

/** capital restant dû d'un prêt du bien à la fin du mois k (tient compte du lissage) */
export function loanRemaining(p, l, k) {
  const s = activeSmoothing(p)
  if (s?.loan.id !== l.id) return remaining(l, k)
  return Math.max(0, s.crd[paidCount(l, k)])
}

/** échéance d'un prêt du bien le mois k (tient compte du lissage) */
export function loanPaymentAt(p, l, k) {
  const s = activeSmoothing(p)
  if (s?.loan.id !== l.id) return paymentAt(l, k)
  const d = monthsDiff(l.start, k)
  return d >= 0 && d < l.months ? s.pay[d] : 0
}

/** coût total des intérêts d'un prêt du bien */
export function loanInterests(p, l) {
  const s = activeSmoothing(p)
  if (s?.loan.id !== l.id) return monthlyPayment(l) * l.months - l.amount
  return s.pay.reduce((a, x) => a + x, 0) - l.amount
}

/** prêt proposé par défaut comme lisseur : le plus long (à durée égale, le plus gros) */
export const defaultSmoothLoan = (p) =>
  readyLoans(p).reduce((b, l) => (!b || l.months > b.months || (l.months === b.months && l.amount > b.amount) ? l : b), null)

/**
 * Échéancier par paliers : périodes consécutives où chaque prêt garde la même échéance.
 * [{ from, to, total, parts: [{ id, label, amount }] }]
 */
export function paliers(p) {
  const loans = readyLoans(p)
  if (!loans.length) return []
  const out = []
  const end = lastEnd(p)
  for (let k = firstStart(p); k <= end; k = addMonths(k, 1)) {
    const parts = loans.map((l) => ({ id: l.id, label: l.label, amount: loanPaymentAt(p, l, k) })).filter((x) => x.amount > 0.005)
    const sig = parts.map((x) => x.id + ':' + Math.round(x.amount * 100)).join('|')
    const last = out.at(-1)
    if (last && last.sig === sig) last.to = k
    else out.push({ from: k, to: k, sig, total: parts.reduce((a, x) => a + x.amount, 0), parts })
  }
  return out
}

// ---- un bien (plusieurs prêts) ----

export const readyLoans = (p) => (p?.loans ?? []).filter(loanReady)
export const propReady = (p) => readyLoans(p).length > 0
export const borrowed = (p) => readyLoans(p).reduce((a, l) => a + l.amount, 0)
export const remainingAll = (p, k) => readyLoans(p).reduce((a, l) => a + loanRemaining(p, l, k), 0)
export const paymentAllAt = (p, k) => readyLoans(p).reduce((a, l) => a + loanPaymentAt(p, l, k), 0)

/** mois de la 1re échéance la plus ancienne */
export const firstStart = (p) => readyLoans(p).reduce((m, l) => (!m || l.start < m ? l.start : m), null)

/** dernière échéance, tous prêts confondus */
export const lastEnd = (p) =>
  readyLoans(p).reduce((m, l) => {
    const e = loanEnd(l)
    return !m || e > m ? e : m
  }, null)

/** valeur nette du bien à la fin du mois k (null avant l'achat = mois précédant la 1re échéance) */
export function equityAt(p, k) {
  const v = propValue(p)
  if (!propReady(p)) return v
  if (monthsDiff(firstStart(p), k) < -1) return null
  return (v ?? 0) - remainingAll(p, k)
}

/** variation du prix estimé par rapport au prix d'achat (0.12 = +12 %), null si incalculable */
export const gainPct = (p) => (p?.value > 0 && p?.estimate > 0 ? p.estimate / p.value - 1 : null)

/**
 * Valeur retenue pour le bien : le prix estimé s'il est renseigné, sinon le prix d'achat.
 * Elle est constante dans le temps : d'un mois à l'autre, la valeur nette ne varie
 * que du capital remboursé (aucune revalorisation n'est étalée ni supposée).
 */
export const propValue = (p) => (p?.estimate > 0 ? p.estimate : p?.value > 0 ? p.value : null)

/** capital remboursé pendant le mois k, tous prêts confondus (part capital des mensualités) */
export const principalPaidIn = (p, k) => remainingAll(p, addMonths(k, -1)) - remainingAll(p, k)

/** part d'une personne (0..1) */
export const shareOf = (p, pid) => (p?.shares?.[pid] ?? 0) / 100
