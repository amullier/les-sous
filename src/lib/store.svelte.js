import { uid, todayKey, addMonths } from './utils.js'
import { askCode } from './codePrompt.svelte.js'
import { migrateProperty } from './immo.js'

const KEY = 'lessous-v1'

/** true si aucune donnée n'existait au lancement (premier démarrage / données vides) */
export const startedFresh = !localStorage.getItem(KEY)

export function defaultState() {
  const pa = uid(), pc = uid()
  const cat = (name, expenses) => ({ id: uid(), name, expenses })
  const exp = (name, locked = false) => ({ id: uid(), name, locked, incomeLineId: null, equalSplit: false })
  return {
    settings: {
      people: [
        { id: pa, name: 'Personne 1' },
        { id: pc, name: 'Personne 2' },
      ],
      incomeLines: [
        { id: uid(), name: 'Salaire personne 1', personId: pa },
        { id: uid(), name: 'Salaire personne 2', personId: pc },
        { id: uid(), name: 'Recettes exceptionnelles', personId: null },
      ],
      budgetMode: 'proportional', // 'proportional' | 'equalRemaining'
      monthsToShow: 4,
      startMonth: null, // 'YYYY-MM' — par défaut : mois courant
      tutorialDone: false,
      lockCode: null, // code de masquage d'écran (confidentialité, pas de vraie sécurité)
      savingsInit: {}, // épargne de départ par personne : { [personId]: n }
      projectionMonths: 60, // horizon de projection du graphique Épargne : 12, 60 ou 120 mois
      placementRate: 1.7, // taux de placement comparé dans la simulation de remboursement anticipé (Livret A)
      placeSavings: false, // simulation : placer les sommes économisées à ce taux et comparer les patrimoines
      properties: [], // biens immobiliers : { name, value, downPayment, shares: {pid: %}, loans: [{ id, label, amount, rate, months, start }] }
      categories: [
        cat('Maison', [
          exp('Prêt + assurance', true),
          exp('Électricité + Gaz', true),
          exp('Eau', true),
          exp('Assurance habitation', true),
          exp('Travaux'),
        ]),
        cat('Alimentation', [
          exp('Courses'),
          exp('Restaurant & Café'),
          exp('Autres (goûter, épices…)'),
        ]),
        cat('Abonnements', [
          exp('Internet / Mobile', true),
          exp('Streaming', true),
        ]),
        cat('Transport', [exp('Essence'), exp('Train / Transports en commun')]),
        cat('Loisirs & Sorties', [exp('Activités'), exp('Bars'), exp('Vacances')]),
        cat('Autres', [exp('Cadeaux'), exp('Frais bancaires'), exp('Frais santé')]),
      ],
    },
    // 'YYYY-MM': { incomes: {lineId: n}, real: {personId: n}, expenses: {expId: n}, savings: {personId: n},
    //             budget?: n — budget prévisionnel du mois,
    //             details?: {expId: [n, n…]} — détail d'une dépense saisie en liste (expenses = somme),
    //             labels?: {expId: [s, s…]} } — libellés facultatifs, alignés sur details (ou sur le montant unique)
    months: {},
  }
}

/** Migrations légères : ajoute les champs manquants aux anciennes données (localStorage ou fichier importé). */
function migrate(d) {
  if (d.settings.startMonth === undefined) d.settings.startMonth = null
  if (d.settings.lockCode === undefined) d.settings.lockCode = null
  if (d.settings.savingsInit === undefined) d.settings.savingsInit = {}
  if (d.settings.properties === undefined) d.settings.properties = []
  for (const p of d.settings.properties) migrateProperty(p)
  for (const c of d.settings.categories)
    for (const e of c.expenses) {
      if (e.incomeLineId === undefined) e.incomeLineId = null
      if (e.equalSplit === undefined) e.equalSplit = false
    }
  for (const k of Object.keys(d.months)) if (d.months[k].savings === undefined) d.months[k].savings = {}
  // ancien budget prévisionnel unique : recopié sur chaque mois suivi (jusqu'au mois courant au moins)
  if ('monthlyBudget' in d.settings) {
    const b = d.settings.monthlyBudget
    delete d.settings.monthlyBudget
    if (b != null && b !== '') {
      const keys = Object.keys(d.months).sort()
      const today = todayKey()
      const last = keys.length && keys.at(-1) > today ? keys.at(-1) : today
      for (let k = d.settings.startMonth || keys[0] || today; k <= last; k = addMonths(k, 1)) {
        d.months[k] ??= { incomes: {}, real: {}, expenses: {}, savings: {} }
        d.months[k].budget ??= Number(b)
      }
    }
  }
  return d
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const d = JSON.parse(raw)
      if (d && d.settings && d.months) return migrate(d)
    }
  } catch {}
  return defaultState()
}

export const store = $state(load())

export function save() {
  localStorage.setItem(KEY, JSON.stringify(store))
}

export function replaceAll(data) {
  migrate(data)
  store.settings = data.settings
  store.months = data.months
}

// ---- Format de sauvegarde : "SOUS1:" + base64(gzip(JSON)) ----
// gzip (CompressionStream natif) = compression réelle (~-80 %), base64 = obfuscation ;
// le tout parfaitement réversible. Fallback sans gzip si l'API n'est pas dispo.

const MAGIC = 'SOUS1:'
// Format chiffré : "SOUS2:" + base64(sel(16) + iv(12) + AES-GCM(gzip(JSON))),
// clé dérivée du code de masquage via PBKDF2 (SHA-256, 100 000 itérations).
const MAGIC2 = 'SOUS2:'

function bytesToB64(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}
function b64ToBytes(b64) {
  return Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0))
}
async function pipeBytes(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
const gzip = (bytes) => pipeBytes(bytes, new CompressionStream('gzip'))
const gunzip = (bytes) => pipeBytes(bytes, new DecompressionStream('gzip'))
const hasGzip = typeof CompressionStream !== 'undefined'

async function deriveKey(code, salt, usage) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  )
}

async function encryptBytes(bytes, code) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(code, salt, 'encrypt')
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  const out = new Uint8Array(salt.length + iv.length + ct.length)
  out.set(salt), out.set(iv, salt.length), out.set(ct, salt.length + iv.length)
  return out
}

async function decryptBytes(bytes, code) {
  const key = await deriveKey(code, bytes.slice(0, 16), 'decrypt')
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28) }, key, bytes.slice(28)))
}

/** Importe un fichier de sauvegarde (tous formats : chiffré, gzip+base64, base64 seul, JSON en clair). */
export async function importSaveFile(file) {
  const raw = (await file.text()).trim()
  let json
  if (raw.startsWith('{')) {
    // très ancien format : JSON en clair
    json = raw
  } else {
    let bytes
    if (raw.startsWith(MAGIC2)) {
      // fichier chiffré : demander le code jusqu'à réussite (ou annulation)
      const enc = b64ToBytes(raw.slice(MAGIC2.length))
      let wrong = false
      for (;;) {
        const code = await askCode(wrong)
        if (code === null) throw new Error('import annulé')
        try {
          bytes = await decryptBytes(enc, code.trim())
          break
        } catch {
          wrong = true
        }
      }
    } else {
      bytes = b64ToBytes(raw.startsWith(MAGIC) ? raw.slice(MAGIC.length) : raw)
    }
    // magic bytes gzip : 0x1f 0x8b
    const packed = bytes[0] === 0x1f && bytes[1] === 0x8b
    json = new TextDecoder().decode(packed ? await gunzip(bytes) : bytes)
  }
  const d = JSON.parse(json)
  if (!d.settings || !d.months) throw new Error('format invalide')
  replaceAll(d)
}

/** Télécharge un fichier de sauvegarde compressé (gzip), chiffré avec le code de masquage s'il existe. */
export async function exportSave() {
  const json = JSON.stringify({ settings: store.settings, months: store.months })
  let bytes = new TextEncoder().encode(json)
  if (hasGzip) bytes = await gzip(bytes)
  const code = store.settings.lockCode
  const payload = code ? MAGIC2 + bytesToB64(await encryptBytes(bytes, code)) : MAGIC + bytesToB64(bytes)
  const blob = new Blob([payload], { type: 'application/octet-stream' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  a.download = `${stamp}.ls`
  a.click()
  URL.revokeObjectURL(a.href)
}
