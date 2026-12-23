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
  return { id: uid(), label, amount: null, rate: null, months: 300, start, startDate: null, insurance: null, insuranceBase: 'initial' }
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
  for (const l of p.loans) {
    l.id ??= uid()
    l.insurance ??= null
    l.insuranceBase ??= 'initial'
  }
  return p
}

// ---- assurance emprunteur (hors patrimoine et hors lissage) ----
// « initial » : cotisation fixe calculée sur le capital emprunté (contrats groupe bancaires) ;
// « crd » : cotisation dégressive, proportionnelle au capital restant dû (délégation d'assurance).
// `insurance` est la cotisation mensuelle du 1er mois ; elle court tant que le prêt n'est pas soldé.

/** part de la cotisation par euro de capital restant dû (base « crd ») */
const insRate = (l) => (l.insurance > 0 && l.amount > 0 ? l.insurance / l.amount : 0)

/** cotisation d'assurance du mois pour un capital restant dû `crd` en début de mois */
const premium = (l, crd) => (!(l.insurance > 0) || crd <= 0.005 ? 0 : l.insuranceBase === 'crd' ? insRate(l) * crd : l.insurance)
export const hasInsurance = (l) => l?.insurance > 0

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

/** somme des m premières échéances d'un prêt du bien */
function paidSum(p, l, m) {
  const s = activeSmoothing(p)
  if (s?.loan.id !== l.id) return monthlyPayment(l) * m
  let a = 0
  for (let t = 0; t < m; t++) a += s.pay[t]
  return a
}

/** Situation d'un prêt à la fin du mois k : capital, intérêts versés / restants, échéances… */
export function loanStats(p, l, k) {
  const N = l.months
  const m = paidCount(l, k)
  const crd = loanRemaining(p, l, k)
  const paid = paidSum(p, l, m)
  const total = paidSum(p, l, N)
  const capitalPaid = l.amount - crd
  const interests = total - l.amount
  const interestsPaid = paid - capitalPaid
  // répartition de l'échéance du mois (ou de la prochaine si le prêt n'a pas commencé)
  const km = m > 0 && m < N ? k : m === 0 ? l.start : null
  const payment = km ? loanPaymentAt(p, l, km) : 0
  const capitalMonth = km ? loanRemaining(p, l, addMonths(km, -1)) - loanRemaining(p, l, km) : 0
  const s = activeSmoothing(p)
  const lis = s?.loan.id === l.id ? [Math.min(...s.pay), Math.max(...s.pay)] : null
  // assurance : cotisation de chaque échéance, sur le capital restant dû en début de mois
  let insTotal = 0, insPaid = 0
  if (hasInsurance(l))
    for (let t = 0; t < N; t++) {
      const x = premium(l, loanRemaining(p, l, addMonths(l.start, t - 1)))
      insTotal += x
      if (t < m) insPaid += x
    }
  const insMonth = km && hasInsurance(l) ? premium(l, loanRemaining(p, l, addMonths(km, -1))) : 0
  return {
    paidCount: m,
    leftCount: N - m,
    crd,
    capitalPaid,
    pctPaid: capitalPaid / l.amount,
    interests,
    interestsPaid,
    interestsLeft: interests - interestsPaid,
    leftToPay: total - paid,
    total,
    payment,
    capitalMonth,
    interestMonth: payment - capitalMonth,
    insMonth,
    insTotal,
    insPaid,
    insLeft: insTotal - insPaid,
    started: m > 0,
    done: m >= N,
    lis,
  }
}

/** cotisation d'assurance d'un prêt du bien le mois k (0 hors de la période du prêt) */
export function loanInsuranceAt(p, l, k) {
  if (!hasInsurance(l) || !loanReady(l)) return 0
  const d = monthsDiff(l.start, k)
  return d >= 0 && d < l.months ? premium(l, loanRemaining(p, l, addMonths(k, -1))) : 0
}
export const insuranceAllAt = (p, k) => readyLoans(p).reduce((a, l) => a + loanInsuranceAt(p, l, k), 0)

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

// ---- simulation de remboursement anticipé ----

const EPS = 0.005 // un demi-centime : en dessous, le prêt est soldé

/** taux mensuel qui annule la valeur actuelle : −c0 + Σ flows[t] / (1 + i)^(t+1) */
function irrMonthly(c0, flows) {
  const npv = (i) => flows.reduce((a, f, t) => a + f / (1 + i) ** (t + 1), -c0)
  if (!(c0 > 0) || flows.reduce((a, f) => a + f, 0) <= 0) return null
  let lo = -0.05, hi = 0.2
  if (npv(lo) < 0) return lo
  for (let n = 0; n < 100; n++) {
    const mid = (lo + hi) / 2
    if (npv(mid) > 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** indemnités de remboursement anticipé au plafond légal : min(6 mois d'intérêts sur la somme remboursée, 3 % du capital restant dû) */
export const legalIra = (l, amount, crdBefore) => Math.max(0, Math.min((amount * (l.rate ?? 0)) / 100 / 2, 0.03 * crdBefore))

/** déroule le prêt l de k0 à `until` (inclus) à partir du capital crd, avec les échéances pays[t] × f */
function runLoan(l, crd, pays, f, until) {
  const r = rateOf(l)
  const flows = [], insFlows = []
  let interest = 0, insurance = 0
  for (let t = 0; t < until && crd > EPS; t++) {
    const ins = premium(l, crd)
    const int = crd * r
    const pay = Math.min(pays[t] * f, crd + int)
    crd += int - pay
    interest += int
    insurance += ins
    flows.push(pay)
    insFlows.push(ins)
  }
  return { interest, insurance, flows, insFlows, left: crd > EPS ? crd : 0 }
}

/**
 * Simule un remboursement anticipé de `amount` sur le seul prêt `l`, au début du mois k
 * (après l'échéance du mois précédent). Le prêt garde sa date de fin et chaque échéance restante
 * baisse dans la même proportion (1 − montant / capital restant dû) : c'est l'annuité recalculée
 * pour un prêt classique ; pour un prêt lisseur, l'échéancier garde sa forme. Les autres prêts ne bougent pas.
 * `ira` : indemnités retenues (par défaut, le plafond légal).
 * `sale` : mois de la vente du bien (dernière échéance payée, puis capital restant dû soldé) ; null = prêt mené à terme.
 * `saleIra` : indemnités au plafond légal sur le solde payé à la vente.
 * `placeRate` : taux annuel (%) du placement ; `placeSavings` : les sommes économisées chaque mois y sont placées.
 * `bilan` compare, sans et avec l'opération, le capital remboursé sur ce prêt et le placement, au mois de la vente ou de la fin du prêt.
 */
export function simulatePrepayment(p, l, amount, k, ira = null, { sale = null, saleIra = false, placeRate = null, placeSavings = false } = {}) {
  const crdBefore = loanRemaining(p, l, addMonths(k, -1))
  const amt = Math.max(0, Math.min(amount ?? 0, crdBefore))
  if (!(amt > 0) || crdBefore <= EPS) return null
  const full = amt >= crdBefore - EPS
  const iraUsed = ira ?? legalIra(l, amt, crdBefore)
  const end = loanEnd(l)
  const until = sale && sale >= k && sale < end ? sale : null
  const n = monthsDiff(k, until ?? end) + 1
  const pays = Array.from({ length: monthsDiff(k, end) + 1 }, (_, t) => loanPaymentAt(p, l, addMonths(k, t)))
  const f = full ? 0 : 1 - amt / crdBefore

  const before = runLoan(l, crdBefore, pays, 1, n)
  const after = runLoan(l, crdBefore - amt, pays, f, n)
  const saved = before.interest - after.interest
  const insSaved = before.insurance - after.insurance
  const iraSaleBefore = until ? legalIra(l, before.left, before.left) : 0
  const iraSaleSaved = saleIra && until ? iraSaleBefore - legalIra(l, after.left, after.left) : 0
  // flux économisés chaque mois : échéance + cotisation d'assurance, puis à la vente le solde (et ses IRA) en moins
  const monthly = before.flows.map((x, t) => x + before.insFlows[t] - (after.flows[t] ?? 0) - (after.insFlows[t] ?? 0))
  const diff = [...monthly]
  if (until && diff.length) diff[diff.length - 1] += before.left - after.left + iraSaleSaved
  const i = irrMonthly(amt + iraUsed, diff)

  // bilan au même mois (vente ou fin du prêt), sans et avec l'opération, sur ce prêt :
  //  - capital remboursé : la part du bien constituée par ce prêt (montant emprunté − reste dû) ;
  //  - placement : sans l'opération, le montant remboursé et les IRA restent placés ; avec, les sommes
  //    économisées chaque mois sont placées si `placeSavings`, sinon elles sont dépensées ;
  //  - IRA de revente si elles sont dues.
  // La valeur du bien et les autres prêts sont identiques des deux côtés : l'écart est celui du patrimoine.
  const at = until ?? end
  const j = (placeRate ?? 0) / 100 / 12, m = monthly.length
  const iraAt = (c) => (saleIra && until ? legalIra(l, c, c) : 0)
  const side = (left, deposited, placed) => {
    const s = { repaid: l.amount - left, left, deposited, gains: placed - deposited, placed, iraSale: iraAt(left) }
    s.total = s.repaid + s.placed - s.iraSale
    return s
  }
  const savedPlaced = monthly.reduce((a, x, t) => a + x * (1 + j) ** (m - 1 - t), 0)
  const savedSum = monthly.reduce((a, x) => a + x, 0)
  const sans = side(before.left, amt + iraUsed, (amt + iraUsed) * (1 + j) ** m)
  const avec = placeSavings ? side(after.left, savedSum, savedPlaced) : side(after.left, 0, 0)
  const bilan = { at, rate: placeRate ?? 0, placeSavings, sans, avec, delta: avec.total - sans.total }

  // baisse de ce qui sort du compte chaque mois, dès le mois du remboursement (mensualité + assurance)
  const drop = {
    pay: (before.flows[0] ?? 0) - (after.flows[0] ?? 0),
    ins: (before.insFlows[0] ?? 0) - (after.insFlows[0] ?? 0),
    varies: monthly.slice(0, -1).some((x) => Math.abs(x - monthly[0]) > 0.5),
  }
  drop.total = drop.pay + drop.ins

  return {
    crdBefore,
    amount: amt,
    full,
    ira: iraUsed,
    insured: hasInsurance(l),
    lis: isSmoothed(p, l),
    sale: until,
    end,
    payBefore: pays[0],
    payAfter: pays[0] * f,
    ratio: f,
    saved,
    insSaved,
    saleBefore: before.left,
    saleAfter: after.left,
    iraSaleBefore,
    iraSaleSaved,
    net: saved + insSaved - iraUsed,
    rate: i == null ? null : i * 12,
    drop,
    bilan,
  }
}
