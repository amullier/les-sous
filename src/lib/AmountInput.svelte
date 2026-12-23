<script>
  import { fmt, parseAmount, parseEntries, sumAmounts } from './utils.js'

  /**
   * Champ montant : accepte un nombre ou une somme "11,2+50+60".
   * Si `onentries` est fourni, chaque montant peut porter un libellé facultatif tapé à la suite
   * ("42,5 carrefour"), et taper "+" (ou "-" après un nombre) bascule en saisie « liste » :
   * chaque montant devient une ligne du détail (`entries` = [{ v, l }]).
   */
  let {
    value = null,
    onchange,
    placeholder = '',
    onediting = () => {},
    dimZero = false,
    entries = null,
    onentries = null,
  } = $props()

  let editing = false
  let cancelled = false
  let el = $state()
  let listMode = $state(false)
  let items = $state([])
  let pending = $state('')
  let pos = $state({})
  const display = $derived(value == null ? '' : fmt(value))
  const listed = $derived(!!onentries && entries?.length > 1)
  const pendingSum = $derived(sumAmounts((parseEntries(pending) ?? []).map((x) => x.v)))
  const total = $derived(sumAmounts(items.map((x) => x.v)) + pendingSum)

  const num = (v) => String(v).replace('.', ',')
  const entryText = (x) => num(x.v) + (x.l ? ' ' + x.l : '')
  const setText = (s) => (el.value = pending = s)
  const portal = (node) => {
    document.body.appendChild(node)
    return () => node.remove()
  }

  function startList(list) {
    items = list
    listMode = true
    place()
  }
  // popover en position fixe sous la case (au-dessus si pas la place)
  function place() {
    const r = el.getBoundingClientRect()
    const right = document.documentElement.clientWidth - r.right
    pos = r.bottom + 240 > window.innerHeight
      ? { right, bottom: window.innerHeight - r.top + 4 }
      : { right, top: r.bottom + 4 }
  }
  $effect(() => {
    if (!listMode) return
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })

  // ajoute la saisie en cours à la liste (false si invalide)
  function pushPending() {
    if (el.value.trim() === '') return true
    const parts = parseEntries(el.value)
    if (!parts) return false
    items.push(...parts)
    setText('')
    return true
  }

  function onfocus() {
    editing = true
    cancelled = false
    onediting(true)
    if (listed) {
      startList(entries.map((x) => ({ ...x })))
      setText('')
    } else {
      const one = onentries && entries?.length === 1 ? entries[0] : null
      el.value = one ? entryText(one) : value == null ? '' : num(value)
      el.select()
    }
  }

  function oninput() {
    pending = el.value
    if (!onentries) return
    if (listMode && el.value === '+') return setText('')
    // "+" tapé après un montant (libellé ou non), ou "-" juste après un nombre : le montant part dans la liste
    const m = el.value.match(/^(.*\d)\s*(-)$/) || el.value.match(/^(.*\S)\s*(\+)$/)
    const parts = m && parseEntries(m[1])
    if (!parts?.length) return
    if (!listMode) startList([])
    items.push(...parts)
    setText(m[2] === '-' ? '-' : '')
  }

  function onkeydown(e) {
    if (e.key === 'Enter') {
      if (listMode && el.value.trim() !== '') {
        e.preventDefault()
        pushPending()
      } else el.blur()
    } else if (e.key === 'Escape') {
      cancelled = true
      el.blur()
    } else if (listMode && e.key === 'Backspace' && el.value === '' && items.length) {
      // retour arrière sur une case vide : on reprend le dernier montant pour le corriger
      e.preventDefault()
      setText(entryText(items.pop()))
    } else if (onentries && !listMode && e.key === '+' && el.value && el.selectionStart === 0 && el.selectionEnd === el.value.length) {
      // montant existant tout sélectionné : "+" ajoute au lieu de remplacer
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }

  function editItem(i) {
    if (!pushPending()) return
    setText(entryText(items.splice(i, 1)[0]))
    el.focus()
  }

  const prevEntries = () =>
    entries?.length ? entries.map((x) => ({ v: x.v, l: x.l ?? '' })) : value == null ? [] : [{ v: value, l: '' }]

  function commit() {
    onediting(false)
    if (!editing) return
    editing = false
    if (listMode) {
      listMode = false
      if (!cancelled) {
        pushPending()
        const next = $state.snapshot(items)
        if (JSON.stringify(next) !== JSON.stringify(prevEntries())) onentries(next)
      }
      items = []
      setText(display)
      return
    }
    if (onentries) {
      const next = cancelled ? undefined : parseEntries(el.value)
      if (next && JSON.stringify(next) !== JSON.stringify(prevEntries())) onentries(next)
      el.value = display
      return
    }
    const v = cancelled ? value : parseAmount(el.value)
    if (v === undefined) {
      // invalide : on revient à la valeur précédente
      el.value = display
      return
    }
    if (v !== value) onchange(v)
    el.value = v == null ? '' : fmt(v)
  }
</script>

<input
  bind:this={el}
  class="amt"
  class:zero={dimZero && value === 0}
  type="text"
  inputmode={onentries ? 'text' : 'decimal'}
  autocomplete="off"
  value={display}
  placeholder={listMode ? '+ montant libellé' : placeholder}
  {onfocus}
  {oninput}
  onblur={commit}
  {onkeydown}
/>

{#if listMode}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="detail"
    {@attach portal}
    style:top={pos.top != null ? pos.top + 'px' : null}
    style:bottom={pos.bottom != null ? pos.bottom + 'px' : null}
    style:right={pos.right + 'px'}
    onmousedown={(e) => e.preventDefault()}>
    {#each items as x, i}
      <div class="it">
        <button class="v" title="Modifier" onclick={() => editItem(i)}>
          {#if x.l}<span class="lab">{x.l}</span>{/if}
          <span class="n">{fmt(x.v)}</span>
        </button>
        <button class="del" title="Supprimer" onclick={() => items.splice(i, 1)}>×</button>
      </div>
    {/each}
    <div class="tot">= {fmt(total)}</div>
    <div class="hint">« 12 boulangerie » · Entrée : ajouter · Entrée à vide : valider · Échap : annuler</div>
  </div>
{/if}

<style>
  .amt {
    width: 100%;
    border: 1px solid transparent;
    background: transparent;
    color: var(--txt);
    text-align: right;
    font: inherit;
    font-variant-numeric: tabular-nums;
    padding: 2px 5px;
    border-radius: 6px;
    min-width: 70px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .amt:hover { border-color: rgba(var(--fg-rgb), 0.18); }
  .amt.zero:not(:focus) { color: var(--muted); }
  .amt:focus {
    outline: none;
    border-color: rgba(var(--cyan-rgb), 0.7);
    background: rgba(var(--cyan-rgb), 0.07);
    box-shadow: 0 0 0 3px rgba(var(--cyan-rgb), 0.15), 0 0 16px rgba(var(--cyan-rgb), 0.25);
  }
  .amt::placeholder { color: var(--faint); }

  .detail {
    position: fixed;
    z-index: 50;
    min-width: 190px;
    max-width: 320px;
    max-height: 220px;
    overflow-y: auto;
    padding: 6px;
    border: 1px solid rgba(var(--cyan-rgb), 0.45);
    border-radius: 10px;
    background: var(--surface);
    box-shadow: 0 10px 30px rgba(var(--shadow-rgb), calc(0.5 * var(--shadow-k))), 0 0 14px rgba(var(--cyan-rgb), 0.2);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .it { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
  .it button {
    font: inherit;
    border: none;
    background: none;
    color: var(--soft);
    cursor: pointer;
    border-radius: 5px;
    padding: 1px 5px;
  }
  .it .v { flex: 1; display: flex; align-items: baseline; gap: 10px; text-align: right; min-width: 0; }
  .it .lab { flex: 1; text-align: left; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .it .n { margin-left: auto; }
  .it .v:hover { color: var(--cyan); background: rgba(var(--cyan-rgb), 0.08); }
  .it .del { color: var(--faint); }
  .it .del:hover { color: var(--red); }
  .tot {
    margin-top: 4px;
    padding: 3px 22px 0 5px;
    border-top: 1px solid var(--border);
    text-align: right;
    font-weight: 700;
    color: var(--cyan-txt);
  }
  .hint { margin-top: 4px; color: var(--faint); font-size: 10.5px; white-space: nowrap; text-align: right; }
</style>
