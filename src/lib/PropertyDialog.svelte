<script>
  import { fmt0, monthLabel } from './utils.js'
  import AmountInput from './AmountInput.svelte'
  import Icon from './Icon.svelte'
  import {
    newLoan, loanReady, monthlyPayment, loanEnd, readyLoans, borrowed, gainPct, monthsDiff,
    smoothing, isSmoothed, loanInterests, defaultSmoothLoan, paliers, hasInsurance,
  } from './immo.js'

  /**
   * Saisie d'un bien et de ses lignes de prêt, sur un brouillon :
   * rien n'est modifié tant qu'on n'a pas cliqué sur « Enregistrer ».
   */
  let { property, people, isNew = false, personColor, onsave, onclose } = $props()

  // copie figée à l'ouverture : la saisie n'affecte pas le bien avant « Enregistrer »
  const snapshot = () => $state.snapshot(property)
  let draft = $state(snapshot())
  let dlg = $state()

  const LABELS = ['Prêt principal', 'Prêt à taux zéro', 'Prêt Action Logement', 'Prêt employeur', 'Prêt relais', 'Prêt familial']

  const sharesTotal = $derived(people.reduce((a, p) => a + (draft.shares?.[p.id] ?? 0), 0))
  const ready = $derived(readyLoans(draft))
  const totalBorrowed = $derived(borrowed(draft))
  const years = (m) => Math.round((m / 12) * 10) / 10
  const gain = $derived(gainPct(draft))
  const pct = (f) => (Math.round(f * 1000) / 10).toLocaleString('fr-FR') + ' %'

  // ---- lissage et paliers ----
  const smooth = $derived(smoothing(draft)) // null si non demandé, { ok: false } si irréalisable
  const smoothOn = $derived(ready.some((l) => l.id === draft.smoothLoanId))
  const steps = $derived(paliers(draft))
  const totals = $derived(steps.map((s) => s.total))
  const payMin = $derived(totals.length ? Math.min(...totals) : null)
  const payMax = $derived(totals.length ? Math.max(...totals) : null)
  function toggleSmooth(on) {
    draft.smoothLoanId = on ? (defaultSmoothLoan(draft)?.id ?? null) : null
  }
  /** échéances min / max du prêt lisseur */
  const lisRange = (s) => [Math.min(...s.pay), Math.max(...s.pay)]
  /** intérêts payés en plus sur le prêt lisseur, par rapport à des mensualités constantes */
  const smoothCost = $derived(smooth?.ok ? loanInterests(draft, smooth.loan) - (monthlyPayment(smooth.loan) * smooth.loan.months - smooth.loan.amount) : null)

  function open(node) {
    node.showModal()
  }

  function addLoan() {
    const used = new Set(draft.loans.map((l) => l.label))
    const label = LABELS.find((x) => !used.has(x)) ?? `Prêt ${draft.loans.length + 1}`
    const first = draft.loans[0]
    draft.loans.push({ ...newLoan(label, first?.start ?? null), startDate: first?.startDate ?? null })
    // focus sur le libellé de la nouvelle ligne
    queueMicrotask(() => dlg?.querySelector('.loan:last-of-type .lab')?.select())
  }
  // date complète conservée pour l'affichage ; le calcul se fait au mois (start = 'YYYY-MM')
  function setStart(l, v) {
    l.startDate = v || null
    l.start = v ? v.slice(0, 7) : null
  }
  function removeLoan(i) {
    draft.loans.splice(i, 1)
  }

  function save() {
    for (const l of draft.loans) {
      if (!l.start) l.start = null
      l.label = l.label?.trim() || 'Prêt'
    }
    draft.name = draft.name?.trim() || 'Bien immobilier'
    onsave($state.snapshot(draft))
    dlg.close()
  }
</script>

<dialog
  bind:this={dlg}
  {@attach open}
  class="box"
  aria-labelledby="pd-title"
  onclose={onclose}
>
  <header>
    <span class="ico"><Icon name="home" size={18} /></span>
    <h2 id="pd-title">{isNew ? 'Ajouter un bien' : 'Modifier le bien'}</h2>
    <button class="x" title="Fermer sans enregistrer" onclick={() => dlg.close()}><Icon name="x" size={16} /></button>
  </header>

  <div class="body">
    <section class="blk">
      <h3>Le bien</h3>
      <div class="grid prop">
        <label class="fld name">
          <span>Nom</span>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="in" bind:value={draft.name} autofocus />
        </label>
        <label class="fld">
          <span>Prix d'achat</span>
          <span class="in"><AmountInput value={draft.value} onchange={(v) => (draft.value = v)} placeholder="—" /></span>
        </label>
        <label class="fld">
          <span>
            Prix estimé aujourd'hui
            {#if gain != null}
              <b class="gain" class:down={gain < 0}>({gain >= 0 ? '+' : '−'}{pct(Math.abs(gain))})</b>
            {/if}
          </span>
          <span class="in"><AmountInput value={draft.estimate} onchange={(v) => (draft.estimate = v)} placeholder="= prix d'achat" /></span>
        </label>
        <label class="fld">
          <span>Apport</span>
          <span class="in"><AmountInput value={draft.downPayment} onchange={(v) => (draft.downPayment = v)} placeholder="—" /></span>
        </label>
      </div>
      <div class="shares">
        <span class="slabel">Quotes-parts</span>
        {#each people as p (p.id)}
          <label class="share" style="--c:{personColor(p.id)}">
            <span>{p.name}</span>
            <span class="in sfx"><input type="number" min="0" max="100" bind:value={draft.shares[p.id]} /><i>%</i></span>
          </label>
        {/each}
        {#if sharesTotal !== 100}
          <span class="warn">Total {sharesTotal} % au lieu de 100 %</span>
        {/if}
      </div>
    </section>

    <section class="blk">
      <h3>Prêts <small>{draft.loans.length}</small></h3>
      {#if draft.loans.length}
        <div class="loans" role="table" aria-label="Lignes de prêt">
          <div class="lhead" role="row">
            <span role="columnheader">Libellé</span>
            <span role="columnheader">Montant emprunté</span>
            <span role="columnheader">Taux nominal</span>
            <span role="columnheader">Durée</span>
            <span role="columnheader">1er prélèvement <em>jj/mm/aaaa</em></span>
            <span role="columnheader" class="r">Mensualité</span>
            <span></span>
          </div>
          {#each draft.loans as l, i (l.id)}
            <div class="loan" class:incomplete={!loanReady(l)} role="row">
              <input class="in lab" bind:value={l.label} list="pd-labels" aria-label="Libellé du prêt" placeholder="Libellé" />
              <span class="in"><AmountInput value={l.amount} onchange={(v) => (l.amount = v)} placeholder="—" /></span>
              <span class="in sfx"><input type="number" step="0.01" min="0" bind:value={l.rate} placeholder="0" aria-label="Taux nominal" /><i>%</i></span>
              <span class="in sfx"><input type="number" min="1" bind:value={l.months} aria-label="Durée en mois" /><i>mois</i></span>
              <input
                class="in"
                type="date"
                value={l.startDate ?? (l.start ? l.start + '-01' : '')}
                onchange={(e) => setStart(l, e.currentTarget.value)}
                title="Date du premier prélèvement de la mensualité (jj/mm/aaaa)"
                aria-label="Date du premier prélèvement (jj/mm/aaaa)"
              />
              {#if loanReady(l) && isSmoothed(draft, l)}
                {@const [a, b] = lisRange(smooth)}
                <span class="pay r lis" title="Échéance variable : le prêt lisseur absorbe la fin des autres prêts">{fmt0(a).replace(' €', '')} à {fmt0(b)}</span>
              {:else}
                <span class="pay r">{loanReady(l) ? fmt0(monthlyPayment(l)) : '—'}</span>
              {/if}
              <button class="del" title="Supprimer ce prêt" onclick={() => removeLoan(i)}><Icon name="trash" size={14} /></button>
              <div class="insrow">
                <span class="inslabel">Assurance</span>
                <span class="in insamt"><AmountInput value={l.insurance} onchange={(v) => (l.insurance = v)} placeholder="—" /></span>
                <span class="insunit">/ mois, calculée sur</span>
                <select class="in insbase" bind:value={l.insuranceBase} aria-label="Base de calcul de l'assurance">
                  <option value="initial">le capital emprunté (cotisation fixe)</option>
                  <option value="crd">le capital restant dû (cotisation dégressive)</option>
                </select>
                {#if l.insuranceBase === 'crd' && hasInsurance(l)}<span class="insunit">montant du 1er mois</span>{/if}
              </div>
              <span class="meta">
                {#if loanReady(l)}
                  {#if isSmoothed(draft, l)}<b class="lisb">prêt lisseur</b>{' · '}{/if}{years(l.months)} ans · dernière échéance {monthLabel(loanEnd(l))} · intérêts {fmt0(loanInterests(draft, l))}
                {:else}
                  Montant, durée et date du 1er prélèvement requis : ce prêt n'est pas encore compté.
                {/if}
              </span>
            </div>
          {/each}
        </div>
      {:else}
        <p class="none">Aucun prêt : le bien compte pour sa valeur entière dans le patrimoine.</p>
      {/if}
      <datalist id="pd-labels">
        {#each LABELS as x (x)}<option value={x}></option>{/each}
      </datalist>
      <button class="add" onclick={addLoan}><Icon name="plus" size={14} /> Ajouter un prêt</button>
    </section>

    {#if ready.length >= 2}
      <section class="blk">
        <h3>Remboursement</h3>
        <label class="switch">
          <input type="checkbox" checked={smoothOn} onchange={(e) => toggleSmooth(e.currentTarget.checked)} />
          <span class="track" aria-hidden="true"><span class="knob"></span></span>
          <span class="swtxt">
            <b>Lisser les mensualités</b>
            <small>La mensualité totale reste constante : le prêt lisseur, en général le plus long, rembourse moins tant que les autres prêts courent, puis prend le relais quand ils se terminent.</small>
          </span>
        </label>

        {#if smoothOn}
          <div class="smoothopts">
            <label class="fld lisfld">
              <span>Prêt lisseur</span>
              <select class="in" bind:value={draft.smoothLoanId}>
                {#each ready as l (l.id)}<option value={l.id}>{l.label} · {years(l.months)} ans</option>{/each}
              </select>
            </label>
            {#if smooth?.ok}
              <p class="smoothinfo">
                Mensualité lissée <b>{fmt0(smooth.total)}</b> jusqu'en {monthLabel(loanEnd(smooth.loan))}.
                {#if smoothCost > 0.5}Le lissage coûte <b>{fmt0(smoothCost)}</b> d'intérêts en plus sur ce prêt, remboursé plus lentement au début.{/if}
              </p>
            {:else if smooth}
              <p class="warn">Lissage impossible avec ce prêt : les autres mensualités dépassent la mensualité lissée. Choisissez un prêt plus long ou plus gros. En attendant, le calcul se fait sans lissage.</p>
            {/if}
          </div>
        {/if}

        <div class="steps" role="table" aria-label="Échéancier par paliers">
          <div class="step shead" role="row">
            <span role="columnheader">Période</span>
            <span role="columnheader">Détail</span>
            <span role="columnheader" class="r">Mensualité</span>
          </div>
          {#each steps as s (s.from)}
            <div class="step" role="row">
              <span class="when">{monthLabel(s.from)} → {monthLabel(s.to)} <small>{monthsDiff(s.from, s.to) + 1} mois</small></span>
              <span class="parts">{s.parts.map((x) => `${x.label} ${fmt0(x.amount)}`).join(' + ')}</span>
              <b class="r">{fmt0(s.total)}</b>
            </div>
          {/each}
        </div>
      </section>
    {/if}
  </div>

  <footer>
    <div class="totals">
      <span>Total emprunté <b>{ready.length ? fmt0(totalBorrowed) : '—'}</b></span>
      <span>
        {#if smooth?.ok}Mensualité lissée <b>{fmt0(smooth.total)}</b>
        {:else if payMin != null && payMax - payMin > 0.5}Mensualité totale <b>{fmt0(payMin).replace(' €', '')} à {fmt0(payMax)}</b>
        {:else}Mensualité totale <b>{payMax != null ? fmt0(payMax) : '—'}</b>{/if}
        <small>hors assurance</small>
      </span>
      {#if ready.some(hasInsurance)}
        <span>Assurance <b>{fmt0(ready.reduce((a, l) => a + (l.insurance ?? 0), 0))}</b> <small>/ mois au départ</small></span>
      {/if}
    </div>
    <div class="actions">
      <button class="ghost" onclick={() => dlg.close()}>Annuler</button>
      <button class="ok" onclick={save}><Icon name="check" size={14} /> Enregistrer</button>
    </div>
  </footer>
</dialog>

<style>
  .box {
    width: min(960px, calc(100vw - 32px));
    max-height: calc(100vh - 48px);
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 22px;
    background: var(--surface);
    color: var(--txt);
    box-shadow: 0 24px 70px rgba(var(--shadow-rgb), calc(0.6 * var(--shadow-k))), inset 0 1px 0 rgba(var(--fg-rgb), 0.07);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .box[open] { animation: rise 0.32s cubic-bezier(0.16, 1, 0.3, 1); }
  .box::backdrop {
    background: rgba(var(--bg-rgb), 0.65);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
  @keyframes rise {
    from { opacity: 0; transform: translateY(14px) scale(0.985); filter: blur(3px); }
  }
  @media (prefers-reduced-motion: reduce) { .box[open] { animation: none; } }

  header { display: flex; align-items: center; gap: 12px; padding: 18px 22px 14px; border-bottom: 1px solid var(--border); }
  .ico { color: var(--green-txt); display: inline-flex; }
  h2 { margin: 0; font-size: 17px; font-weight: 700; flex: 1; }
  .x { border: 1px solid transparent; background: none; color: var(--muted); border-radius: 8px; padding: 5px 7px; cursor: pointer; }
  .x:hover { color: var(--txt); border-color: var(--border); }

  .body { overflow-y: auto; padding: 8px 22px 18px; display: grid; gap: 6px; }
  .blk { padding: 14px 0 6px; min-width: 0; }
  .blk + .blk { border-top: 1px solid var(--border); margin-top: 8px; padding-top: 18px; }
  h3 {
    margin: 0 0 12px;
    font-size: 13px;
    font-weight: 700;
    color: var(--soft);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h3 small {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0 7px;
    font-variant-numeric: tabular-nums;
  }

  /* --- champs --- */
  .grid.prop { display: grid; grid-template-columns: 1.5fr 1fr 1.25fr 1fr; gap: 12px; }
  .gain { font-weight: 700; color: var(--green-txt); font-variant-numeric: tabular-nums; margin-left: 2px; }
  .gain.down { color: var(--red); }
  .fld { display: grid; gap: 5px; min-width: 0; }
  .fld > span:first-child, .lhead span, .slabel { color: var(--muted); font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em; }
  .in {
    font: inherit;
    font-size: 14px;
    color: var(--txt);
    background: rgba(var(--bg-rgb), 0.6);
    border: 1px solid rgba(var(--fg-rgb), 0.12);
    border-radius: 10px;
    padding: 6px 10px;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
    color-scheme: inherit;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  span.in { display: flex; align-items: center; padding-top: 4px; padding-bottom: 4px; }
  .in:hover { border-color: rgba(var(--fg-rgb), 0.22); }
  .in:focus, .in:focus-within {
    outline: none;
    border-color: rgba(var(--cyan-rgb), 0.7);
    box-shadow: 0 0 0 3px rgba(var(--cyan-rgb), 0.14);
  }
  .in :global(.amt) { border: none; background: none; box-shadow: none; padding: 2px 0; text-align: left; font-size: 14px; min-width: 0; }
  .in :global(.amt:focus) { background: none; box-shadow: none; }
  .sfx input {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    outline: none;
    width: 100%;
    min-width: 0;
    padding: 2px 0;
    font-variant-numeric: tabular-nums;
  }
  .sfx i { font-style: normal; color: var(--muted); font-size: 12.5px; padding-left: 4px; }

  .shares { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap; margin-top: 14px; }
  .share { display: inline-flex; align-items: center; gap: 8px; }
  .share > span:first-child { color: var(--c); font-weight: 600; font-size: 13px; }
  .share .in { width: 84px; }
  .warn { color: var(--orange-txt); font-size: 12.5px; }

  /* --- lignes de prêt --- */
  .loans { display: grid; gap: 4px; }
  .lhead, .loan {
    display: grid;
    grid-template-columns: minmax(150px, 1.6fr) minmax(120px, 1.1fr) 96px 104px 150px 116px 34px;
    gap: 8px;
    align-items: center;
  }
  .lhead { padding: 0 2px 2px; align-items: end; }
  .lhead em { display: block; font-style: normal; font-weight: 400; color: var(--dim); }
  .loan { padding: 8px 2px 6px; border-top: 1px solid rgba(var(--fg-rgb), 0.06); }
  .loan:first-of-type { border-top: none; }
  .r { text-align: right; }
  .pay { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--green-txt); padding-right: 2px; }
  .loan.incomplete .pay { color: var(--muted); font-weight: 400; }
  .pay.lis { color: var(--violet-txt); font-size: 13px; white-space: nowrap; }
  .lisb { color: var(--violet-txt); font-weight: 600; }
  .insrow { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); }
  .inslabel { font-weight: 600; color: var(--soft); }
  .insamt { width: 120px; }
  .insbase { width: auto; font-size: 13px; padding-top: 4px; padding-bottom: 4px; }
  .insunit { color: var(--muted); }

  /* --- lissage --- */
  .switch { display: flex; align-items: flex-start; gap: 12px; cursor: pointer; }
  .switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .track {
    flex: none;
    width: 36px;
    height: 20px;
    margin-top: 1px;
    border-radius: 999px;
    background: rgba(var(--fg-rgb), 0.14);
    border: 1px solid rgba(var(--fg-rgb), 0.16);
    position: relative;
    transition: background 0.2s, border-color 0.2s;
  }
  .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--soft);
    transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s;
  }
  .switch input:checked + .track { background: rgba(var(--violet-rgb), 0.35); border-color: rgba(var(--violet-rgb), 0.7); }
  .switch input:checked + .track .knob { transform: translateX(16px); background: var(--violet-txt); }
  .switch input:focus-visible + .track { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 2px; }
  .swtxt { display: grid; gap: 2px; font-size: 13.5px; }
  .swtxt small { color: var(--muted); font-size: 12.5px; max-width: 75ch; }
  .smoothopts { display: flex; align-items: flex-end; gap: 10px 22px; flex-wrap: wrap; margin: 14px 0 0 48px; }
  .lisfld { width: 280px; }
  select.in { cursor: pointer; }
  .smoothinfo { margin: 0 0 6px; flex: 1; min-width: 260px; color: var(--muted); font-size: 13px; }
  .smoothinfo b { color: var(--txt); font-variant-numeric: tabular-nums; }
  .blk .warn { display: block; margin: 0 0 6px; flex: 1; min-width: 260px; }

  .steps { display: grid; margin-top: 16px; font-size: 13px; }
  .step {
    display: grid;
    grid-template-columns: minmax(210px, auto) 1fr 110px;
    gap: 14px;
    align-items: baseline;
    padding: 6px 2px;
    border-top: 1px solid rgba(var(--fg-rgb), 0.06);
    font-variant-numeric: tabular-nums;
  }
  .step.shead { border-top: none; padding-bottom: 2px; color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .when { color: var(--soft); white-space: nowrap; }
  .when small { margin-left: 6px; color: var(--dim); }
  .parts { color: var(--muted); }
  .step b { color: var(--txt); }
  .meta { grid-column: 1 / -1; color: var(--dim); font-size: 12px; padding-left: 2px; font-variant-numeric: tabular-nums; }
  .loan.incomplete .meta { color: var(--orange-txt); }
  .del { border: 1px solid transparent; background: none; color: var(--muted); border-radius: 8px; padding: 5px 7px; cursor: pointer; }
  .del:hover { color: var(--red); border-color: rgba(var(--red-rgb), 0.4); }
  .none { color: var(--muted); font-size: 13px; margin: 0 0 6px; }
  .add {
    font: inherit;
    font-size: 13px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    margin-top: 10px;
    padding: 7px 16px;
    border: 1px dashed rgba(var(--green-rgb), 0.5);
    border-radius: 999px;
    background: none;
    color: var(--green-txt);
    font-weight: 600;
    cursor: pointer;
    transition: background 0.18s;
  }
  .add:hover { background: rgba(var(--green-rgb), 0.1); }

  /* --- pied --- */
  footer {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding: 14px 22px;
    border-top: 1px solid var(--border);
    background: rgba(var(--fg-rgb), 0.025);
  }
  .totals { display: flex; gap: 22px; flex-wrap: wrap; flex: 1; color: var(--muted); font-size: 13px; }
  .totals b { color: var(--txt); font-variant-numeric: tabular-nums; margin-left: 4px; }
  .totals small { color: var(--dim); }
  .actions { display: flex; gap: 10px; }
  .actions button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font: inherit;
    padding: 8px 18px;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.2s;
  }
  .ghost { border: 1px solid var(--border); background: var(--glass); color: var(--muted); }
  .ghost:hover { color: var(--txt); background: var(--glass2); }
  .ok {
    border: 1px solid rgba(var(--green-rgb), 0.55);
    background: rgba(var(--green-rgb), 0.14);
    color: var(--green-txt);
    font-weight: 600;
  }
  .ok:hover { background: rgba(var(--green-rgb), 0.22); box-shadow: 0 4px 16px rgba(var(--green-rgb), 0.2); }
  button:focus-visible { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 2px; }

  @media (max-width: 760px) {
    .grid.prop { grid-template-columns: 1fr 1fr; }
    .fld.name { grid-column: 1 / -1; }
    .lhead { display: none; }
    .loan { grid-template-columns: 1fr 1fr; }
    .loan .lab { grid-column: 1 / -1; }
  }
</style>
