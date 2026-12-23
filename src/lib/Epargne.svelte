<script>
  import { store } from './store.svelte.js'
  import { fmt, fmt0, addMonths, todayKey, monthLabel } from './utils.js'
  import AmountInput from './AmountInput.svelte'
  import Icon from './Icon.svelte'
  import PropertyDialog from './PropertyDialog.svelte'
  import LoanPopover from './LoanPopover.svelte'
  import {
    newProperty, propReady, readyLoans, loanStats, smoothing, remainingAll, borrowed, paymentAllAt,
    equityAt, shareOf, lastEnd, propValue, principalPaidIn, gainPct, insuranceAllAt,
  } from './immo.js'

  const S = $derived(store.settings)
  const startMonth = $derived(S.startMonth || todayKey())

  // ---- sélection : une personne ou tout le foyer ----
  let who = $state('all') // 'all' | personId

  // ---- bien immobilier (un seul bien, plusieurs lignes de prêt) ----
  const prop = $derived(S.properties?.[0] ?? null)
  const hasProp = $derived(!!prop && equityAt(prop, todayKey()) != null)
  let dialog = $state(null) // { property, isNew } pendant la saisie
  const openNew = () => (dialog = { property: newProperty(S.people), isNew: true })
  const openEdit = () => (dialog = { property: prop, isNew: false })
  function saveProperty(p) {
    S.properties ??= []
    if (dialog.isNew) S.properties.push(p)
    else S.properties[0] = p
  }
  function removeProperty() {
    if (confirm(`Supprimer le bien « ${prop.name} » et ses prêts ?`)) S.properties.splice(0, 1)
  }
  const immoAt = (pid, k) => {
    if (!prop) return null
    const eq = equityAt(prop, k)
    return eq == null ? null : eq * shareOf(prop, pid)
  }
  const pct = (f) => (Math.round(f * 1000) / 10).toLocaleString('fr-FR') + ' %'

  // ---- accès aux données : sv(k)[pid] = montant AJOUTÉ à l'épargne ce mois-ci ----
  const sv = (k) => store.months[k]?.savings ?? {}
  function ensure(k) {
    if (!store.months[k]) store.months[k] = { incomes: {}, real: {}, expenses: {}, savings: {} }
    if (!store.months[k].savings) store.months[k].savings = {}
    return store.months[k].savings
  }
  function setSaving(k, pid, v) {
    const s = ensure(k)
    if (v == null) delete s[pid]
    else s[pid] = v
  }

  // liste des mois : du début du suivi au mois courant + 12 mois à venir (planification)
  const FUTURE_MONTHS = 12
  const pastMonths = $derived.by(() => {
    const end = todayKey()
    const list = []
    let k = startMonth
    while (k <= end && list.length < 240) {
      list.push(k)
      k = addMonths(k, 1)
    }
    return list
  })
  const months = $derived.by(() => {
    const list = [...pastMonths]
    let k = list[list.length - 1]
    for (let i = 0; i < FUTURE_MONTHS; i++) {
      k = addMonths(k, 1)
      list.push(k)
    }
    return list
  })
  const todayIdx = $derived(pastMonths.length - 1)
  const isFuture = (k) => k > todayKey()

  const COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#fb923c', '#f472b6', '#facc15']
  const personColor = (pid) => COLORS[Math.max(0, S.people.findIndex((p) => p.id === pid)) % COLORS.length]

  // ---- séries : solde cumulé = épargne de départ + versements ----
  const initOf = (pid) => S.savingsInit?.[pid] ?? null
  function setInit(pid, v) {
    if (!S.savingsInit) S.savingsInit = {}
    if (v == null) delete S.savingsInit[pid]
    else S.savingsInit[pid] = v
  }

  // pts[i] = solde à la fin de months[i] (null avant la 1re donnée)
  // Mois futurs : versement saisi s'il existe, sinon rythme moyen.
  function buildSeries(pid) {
    const init = initOf(pid)
    const pts = []
    let bal = init
    let contribs = 0
    let firstContribIdx = -1

    // 1) passé : solde réel + rythme moyen
    for (let i = 0; i <= todayIdx; i++) {
      const c = sv(months[i])[pid]
      if (c != null && firstContribIdx < 0) firstContribIdx = i
      if (c != null || bal != null) bal = (bal ?? 0) + (c ?? 0)
      if (firstContribIdx >= 0) contribs += c ?? 0
      pts.push(bal)
    }
    const span = firstContribIdx >= 0 ? todayIdx - firstContribIdx + 1 : 0
    const rate = span > 0 ? contribs / span : null // versement moyen / mois
    const atToday = bal

    // 2) futur : versement prévu saisi, sinon rythme moyen
    for (let i = todayIdx + 1; i < months.length; i++) {
      const c = sv(months[i])[pid]
      if (c != null || bal != null) bal = (bal ?? 0) + (c ?? rate ?? 0)
      pts.push(bal)
    }
    return { pid, pts, current: atToday, end: bal, rate }
  }

  const allSeries = $derived(S.people.map((p) => ({ ...buildSeries(p.id), name: p.name, color: personColor(p.id) })))
  const visible = $derived(who === 'all' ? allSeries : allSeries.filter((s) => s.pid === who))

  // ---- indicateurs (cumul de la sélection) ----
  const sumOf = (vals) => {
    const vs = vals.filter((v) => v != null)
    return vs.length ? vs.reduce((a, v) => a + v, 0) : null
  }
  const current = $derived(sumOf(visible.map((s) => s.current)))
  const immoNow = $derived(hasProp ? sumOf(visible.map((s) => immoAt(s.pid, todayKey()))) : null)
  const totalNow = $derived(current == null && immoNow == null ? null : (current ?? 0) + (immoNow ?? 0))
  const monthlyRate = $derived.by(() => {
    const rs = visible.filter((s) => s.rate != null)
    return rs.length ? rs.reduce((a, s) => a + s.rate, 0) : null
  })
  const hasData = $derived(current != null || hasProp)

  // ---- graphique : historique + 12 mois planifiés + projection jusqu'à l'horizon choisi ----
  const HORIZONS = [
    { m: 12, label: '1 an' },
    { m: 60, label: '5 ans' },
    { m: 120, label: '10 ans' },
  ]
  const horizon = $derived(HORIZONS.find((h) => h.m === S.projectionMonths) ?? HORIZONS[1])
  const chartMonths = $derived.by(() => {
    const end = todayIdx + horizon.m
    const list = months.slice(0, end + 1)
    let k = list.at(-1)
    while (list.length <= end) {
      k = addMonths(k, 1)
      list.push(k)
    }
    return list
  })
  const projStartIdx = $derived(months.length - 1)

  /** épargne d'une série à l'index i du graphe (historique, planifié ou projeté) */
  function savingsAt(s, i) {
    if (i <= projStartIdx) return s.pts[i]
    if (s.end == null || s.rate == null) return null
    return s.end + s.rate * (i - projStartIdx)
  }

  /** patrimoine de la sélection à chaque mois du graphe, par type (null tant qu'il n'y a rien) */
  const stack = $derived(
    chartMonths.map((k, i) => {
      const sav = sumOf(visible.map((s) => savingsAt(s, i)))
      const immo = sumOf(visible.map((s) => immoAt(s.pid, k)))
      if (sav == null && immo == null) return null
      return { sav, immo, total: (sav ?? 0) + (immo ?? 0) }
    }),
  )
  const proj = $derived(stack[todayIdx + horizon.m]?.total ?? null)
  const projGain = $derived(proj != null && stack[todayIdx] ? proj - stack[todayIdx].total : null)

  function niceMax(m) {
    const p = 10 ** Math.floor(Math.log10(m))
    const f = m / p
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
  }
  const maxY = $derived(niceMax(Math.max(100, ...stack.map((d) => (d ? hi(d) : 0)))))

  const W = 860, H = 300, PL = 70, PR = 16, PT = 16, PB = 36
  const x = $derived((i) => PL + (i * (W - PL - PR)) / Math.max(1, chartMonths.length - 1))
  const y = $derived((v) => PT + (1 - Math.max(0, v) / maxY) * (H - PT - PB))

  // empilement : immobilier net en bas, épargne au-dessus (une épargne négative n'est pas dessinée)
  const lo = (d) => Math.max(0, d.immo ?? 0)
  const hi = (d) => lo(d) + Math.max(0, d.sav ?? 0)
  const stackIdx = $derived(stack.flatMap((d, i) => (d ? [i] : [])))
  const pt = (i, v) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`
  function band(top, bottom) {
    if (stackIdx.length < 2) return ''
    const up = stackIdx.map((i) => pt(i, top(stack[i])))
    const down = [...stackIdx].reverse().map((i) => pt(i, bottom(stack[i])))
    return `M ${up.join(' L ')} L ${down.join(' L ')} Z`
  }
  const edge = (top) => (stackIdx.length < 2 ? '' : 'M ' + stackIdx.map((i) => pt(i, top(stack[i]))).join(' L '))
  const hasImmoLayer = $derived(stack.some((d) => d?.immo > 0))
  const immoBand = $derived(band(lo, () => 0))
  const savBand = $derived(band(hi, lo))
  const immoEdge = $derived(edge(lo))
  const savEdge = $derived(edge(hi))

  const gridVals = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY))
  const labelStep = $derived(Math.max(1, Math.ceil(chartMonths.length / 12)))
  const shortLabel = (k) => `${k.slice(5)}/${k.slice(2, 4)}`

  // repères aujourd'hui / 1 an / 5 ans / 10 ans (dans la limite de l'horizon)
  const marks = $derived(HORIZONS.filter((h) => h.m <= horizon.m).map((h) => ({ i: todayIdx + h.m, label: h.label })))

  // ---- survol : réticule + détail du mois ----
  let svgEl = $state(null)
  let hover = $state(null) // index dans chartMonths
  function onmove(e) {
    if (!svgEl) return
    const r = svgEl.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - PL) / (W - PL - PR)) * (chartMonths.length - 1))
    hover = i >= 0 && i < chartMonths.length ? i : null
  }
  const hoverData = $derived.by(() => {
    if (hover == null || !stack[hover]) return null
    const k = chartMonths[hover]
    const paid = hover <= projStartIdx ? sumOf(visible.map((s) => sv(k)[s.pid] ?? null)) : null
    // capital remboursé ce mois, au prorata des quotes-parts de la sélection
    const share = visible.reduce((a, s) => a + shareOf(prop, s.pid), 0)
    const principal = propReady(prop) ? principalPaidIn(prop, k) * share : null
    return { i: hover, k, d: stack[hover], paid, principal, phase: hover <= todayIdx ? null : hover <= projStartIdx ? 'prévu' : 'projection' }
  })
  const signed = (v) => (v >= 0 ? '+' : '−') + fmt0(Math.abs(v))

  // ---- tableau de saisie : mois du plus récent au plus ancien ----
  const rows = $derived([...months].reverse())
</script>

<div class="epargne">
  <div class="toolbar">
    <div class="chips">
      <button class="chip" class:on={who === 'all'} onclick={() => (who = 'all')}>
        <Icon name="wallet" size={13} /> Foyer
      </button>
      {#each S.people as p (p.id)}
        <button class="chip" class:on={who === p.id} style="--c:{personColor(p.id)}" onclick={() => (who = p.id)}>{p.name}</button>
      {/each}
    </div>
    <div class="seg" role="radiogroup" aria-label="Horizon de projection">
      <span class="seglabel">Projection</span>
      {#each HORIZONS as h (h.m)}
        <button role="radio" aria-checked={horizon.m === h.m} class:on={horizon.m === h.m} onclick={() => (S.projectionMonths = h.m)}>{h.label}</button>
      {/each}
    </div>
  </div>

  <section class="cards">
    <div class="card">
      <span class="clabel">Épargne cumulée</span>
      <span class="cval">{current != null ? fmt(current) : '—'}</span>
      <span class="csub">{who === 'all' ? 'foyer' : (S.people.find((p) => p.id === who)?.name ?? '')}</span>
    </div>
    {#if hasProp}
      <div class="card immo">
        <span class="clabel">Immobilier net</span>
        <span class="cval">{immoNow != null ? fmt0(immoNow) : '—'}</span>
        <span class="csub">valeur estimée − capital restant dû</span>
      </div>
      <div class="card total">
        <span class="clabel">Patrimoine total</span>
        <span class="cval">{totalNow != null ? fmt0(totalNow) : '—'}</span>
        <span class="csub">épargne + immobilier net</span>
      </div>
    {:else}
      <div class="card">
        <span class="clabel">Versement moyen</span>
        <span class="cval" class:neg={monthlyRate != null && monthlyRate < 0}>
          {monthlyRate != null ? (monthlyRate >= 0 ? '+' : '') + fmt0(monthlyRate) : '—'}
        </span>
        <span class="csub">par mois</span>
      </div>
    {/if}
    <div class="card proj">
      <span class="clabel">Projection à {horizon.label}</span>
      <span class="cval">{proj != null ? fmt0(proj) : '—'}</span>
      <span class="csub">
        {#if projGain != null}{signed(projGain)} par rapport à aujourd'hui{:else}{hasProp ? 'épargne + prêts amortis' : 'au rythme moyen'}{/if}
      </span>
    </div>
  </section>

  <section>
    <h2>Patrimoine {who === 'all' ? 'du foyer' : 'de ' + (S.people.find((p) => p.id === who)?.name ?? '')}</h2>
    {#if hasData}
      <div class="chartwrap">
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <svg
          viewBox="0 0 {W} {H}"
          class="chart"
          role="img"
          aria-label="Patrimoine empilé : immobilier net et épargne, historique et projection"
          bind:this={svgEl}
          onpointermove={onmove}
          onpointerleave={() => (hover = null)}
        >
          <defs>
            <linearGradient id="ep-g-sav" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style="stop-color: rgb(var(--cyan-rgb)); stop-opacity: 0.42" />
              <stop offset="1" style="stop-color: rgb(var(--cyan-rgb)); stop-opacity: 0.14" />
            </linearGradient>
            <linearGradient id="ep-g-immo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style="stop-color: rgb(var(--green-rgb)); stop-opacity: 0.38" />
              <stop offset="1" style="stop-color: rgb(var(--green-rgb)); stop-opacity: 0.1" />
            </linearGradient>
            <clipPath id="ep-past"><rect x="0" y="0" width={x(todayIdx)} height={H} /></clipPath>
            <clipPath id="ep-fut"><rect x={x(todayIdx)} y="0" width={W - x(todayIdx)} height={H} /></clipPath>
          </defs>

          {#each gridVals as gv (gv)}
            <line x1={PL} y1={y(gv)} x2={W - PR} y2={y(gv)} class="grid" />
            <text x={PL - 8} y={y(gv) + 4} class="ylab">{fmt0(gv)}</text>
          {/each}
          {#each chartMonths as k, i (k)}
            {#if i % labelStep === 0}
              <text x={x(i)} y={H - 10} class="xlab">{shortLabel(k)}</text>
            {/if}
          {/each}

          {#each ['past', 'fut'] as part (part)}
            <g clip-path="url(#ep-{part})" class={part}>
              {#if hasImmoLayer}
                <path d={immoBand} class="band" fill="url(#ep-g-immo)" />
                <path d={immoEdge} class="edge immo" />
              {/if}
              <path d={savBand} class="band" fill="url(#ep-g-sav)" />
              <path d={savEdge} class="edge sav" />
            </g>
          {/each}

          <line x1={x(todayIdx)} y1={PT} x2={x(todayIdx)} y2={H - PB} class="marknow" />
          <text x={x(todayIdx)} y={PT + 10} class="marklabnow">aujourd'hui</text>
          {#each marks as mk (mk.i)}
            <line x1={x(mk.i)} y1={PT} x2={x(mk.i)} y2={H - PB} class="mark" />
            <text x={x(mk.i)} y={PT + 10} class="marklab" class:atend={mk.i === chartMonths.length - 1}>{mk.label}</text>
          {/each}

          {#if hoverData}
            {@const d = hoverData.d}
            <line x1={x(hoverData.i)} y1={PT} x2={x(hoverData.i)} y2={H - PB} class="cross" />
            <rect x={x(hoverData.i) - 26} y={H - PB + 4} width="52" height="16" rx="4" class="tagbox" />
            <text x={x(hoverData.i)} y={H - PB + 15.5} class="tagx">{shortLabel(hoverData.k)}</text>
            <line x1={PL} y1={y(hi(d))} x2={x(hoverData.i)} y2={y(hi(d))} class="cross" />
            <rect x={2} y={y(hi(d)) - 8.5} width={PL - 6} height="17" rx="4" class="tagbox" />
            <text x={PL - 10} y={y(hi(d)) + 3.5} class="tagy">{fmt0(d.total)}</text>
            {#if d.immo != null && hasImmoLayer}
              <circle cx={x(hoverData.i)} cy={y(lo(d))} r="4" class="crossdot immo" />
            {/if}
            <circle cx={x(hoverData.i)} cy={y(hi(d))} r="4.4" class="crossdot sav" />
          {/if}
        </svg>

        {#if hoverData}
          {@const d = hoverData.d}
          <div class="tip" class:flip={hoverData.i > chartMonths.length * 0.6} style="left:{(x(hoverData.i) / W) * 100}%">
            <div class="tiphead">
              <b>{monthLabel(hoverData.k)}</b>
              {#if hoverData.phase}<span class="projtag">{hoverData.phase}</span>{/if}
            </div>
            {#if d.sav != null}
              <div class="tiprow"><i class="sw sav"></i><span>Épargne</span><b>{fmt0(d.sav)}</b></div>
              {#if hoverData.paid != null}
                <div class="tipsub">{signed(hoverData.paid)} {hoverData.phase ? 'prévus' : 'versés'} ce mois</div>
              {:else if hoverData.phase && monthlyRate != null}
                <div class="tipsub">{signed(monthlyRate)} / mois au rythme moyen</div>
              {/if}
            {/if}
            {#if d.immo != null && hasImmoLayer}
              <div class="tiprow"><i class="sw own"></i><span>Immobilier net</span><b>{fmt0(d.immo)}</b></div>
              {#if hoverData.principal > 0}
                <div class="tipsub">+{fmt0(hoverData.principal)} de capital remboursé ce mois</div>
              {/if}
            {/if}
            <div class="tiprow total"><span>Total</span><b>{fmt0(d.total)}</b></div>
          </div>
        {/if}
      </div>

      <div class="legendline">
        <span><i class="sw sav"></i> Épargne</span>
        {#if hasImmoLayer}<span><i class="sw own"></i> Immobilier net</span>{/if}
        <span><span class="lswatch dashed"></span> après aujourd'hui : versements prévus, puis rythme moyen{hasImmoLayer ? ' et prêts amortis' : ''}</span>
      </div>
    {:else}
      <p class="empty">Aucun versement saisi. Renseignez ce que vous avez mis de côté chaque mois dans le tableau ci-dessous.</p>
    {/if}
  </section>

  <section class="immosec">
    <div class="sechead">
      <h2>Bien immobilier</h2>
      {#if prop}
        <div class="headbtns">
          <button class="editbtn" onclick={openEdit}><Icon name="pencil" size={13} /> Modifier le bien et les prêts</button>
          <button class="iconbtn" title="Supprimer le bien" onclick={removeProperty}><Icon name="trash" size={14} /></button>
        </div>
      {/if}
    </div>
    {#if !prop}
      <div class="immoempty">
        <p>Ajoutez votre bien et ses prêts (prêt principal, prêt à taux zéro…) pour suivre le capital remboursé chaque mois et l'inclure dans votre patrimoine. Le remboursement est calculé à partir des prêts : rien à saisir ensuite.</p>
        <button class="addbtn" onclick={openNew}><Icon name="plus" size={14} /> Ajouter un bien</button>
      </div>
    {:else}
      {@const now = todayKey()}
      {@const val = propValue(prop)}
      {@const gain = gainPct(prop)}
      <div class="immoprices">
        <span class="pname">{prop.name}</span>
        <span class="price">Prix d'achat <b>{prop.value > 0 ? fmt0(prop.value) : '—'}</b></span>
        <label class="price est">
          Prix estimé
          <span class="estin"><AmountInput value={prop.estimate} onchange={(v) => (prop.estimate = v)} placeholder={prop.value > 0 ? fmt0(prop.value) : '—'} /></span>
          {#if gain != null}<b class="gain" class:down={gain < 0}>({gain >= 0 ? '+' : '−'}{pct(Math.abs(gain))})</b>{/if}
        </label>
      </div>

      {#if propReady(prop) && val > 0}
        {@const crd = remainingAll(prop, now)}
        {@const net = val - crd}
        {@const loans = readyLoans(prop)}
        {@const paidPct = 1 - crd / borrowed(prop)}
        <div class="immosum">
          <div class="immofig">
            <span class="clabel">Capital remboursé</span>
            <span class="big">{Math.round(paidPct * 100)} %</span>
            <span class="csub">{loans.length > 1 ? `${loans.length} prêts · ` : ''}dernière échéance {monthLabel(lastEnd(prop))}</span>
          </div>
          <div class="immobar" role="img" aria-label="Part détenue {fmt0(net)}, capital restant dû {fmt0(crd)}">
            <div class="own" style="width:{Math.max(0, Math.min(100, (net / val) * 100))}%"></div>
          </div>
          <div class="immolegend">
            <span><i class="sw own"></i>À vous <b>{fmt0(net)}</b></span>
            <span><i class="sw bank"></i>Capital restant dû <b>{fmt0(crd)}</b></span>
            <span class="muted">{smoothing(prop)?.ok ? 'Mensualité lissée' : 'Mensualité actuelle'} hors assurance <b>{fmt0(paymentAllAt(prop, now))}</b></span>
            {#if insuranceAllAt(prop, now) > 0}
              <span class="muted">Assurance <b>{fmt0(insuranceAllAt(prop, now))}</b> / mois</span>
            {/if}
          </div>
        </div>

        <table class="loantab">
          <thead>
            <tr><th class="l">Prêt</th><th>Taux</th><th>Restant dû</th><th>Mensualité</th><th>Assurance</th><th class="more"><span class="sr">Simulation</span></th></tr>
          </thead>
          <tbody>
            {#each loans as l (l.id)}
              {@const st = loanStats(prop, l, now)}
              <tr class:done={st.done}>
                <td class="l">{l.label}{#if st.lis}<span class="smtag">lisseur</span>{/if}</td>
                <td>{(l.rate ?? 0).toLocaleString('fr-FR')} %</td>
                <td>{fmt0(st.crd)}</td>
                <td>{st.done ? '—' : fmt0(st.payment)}</td>
                <td>{st.insMonth > 0 ? fmt0(st.insMonth) : '—'}</td>
                <td class="more"><LoanPopover {prop} loan={l} {now} /></td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p class="hint">Renseignez le prix du bien et au moins un prêt complet (montant, durée, date du 1er prélèvement) pour calculer l'amortissement. <button class="linkbtn" onclick={openEdit}>Compléter</button></p>
      {/if}
    {/if}
  </section>

  {#if dialog}
    <PropertyDialog
      property={dialog.property}
      isNew={dialog.isNew}
      people={S.people}
      {personColor}
      onsave={saveProperty}
      onclose={() => (dialog = null)}
    />
  {/if}

  <section>
    <h2>Épargne</h2>
    <table>
      <thead>
        <tr>
          <th class="mcol">Mois</th>
          {#each S.people as p (p.id)}
            <th class:dim={who !== 'all' && who !== p.id} style="color:{personColor(p.id)}">{p.name}</th>
          {/each}
          <th class="tcol">Foyer</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as k (k)}
          <tr class:future={isFuture(k)}>
            <td class="mcol">{monthLabel(k)}</td>
            {#each S.people as p (p.id)}
              <td class:dim={who !== 'all' && who !== p.id}>
                <AmountInput value={sv(k)[p.id] ?? null} onchange={(v) => setSaving(k, p.id, v)} placeholder="—" />
              </td>
            {/each}
            <td class="tcol">
              {#if S.people.some((p) => sv(k)[p.id] != null)}
                {fmt(S.people.reduce((a, p) => a + (sv(k)[p.id] ?? 0), 0))}
              {:else}
                <span class="none">—</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr>
          <td class="mcol">Épargne de départ <small>avant {monthLabel(startMonth)}</small></td>
          {#each S.people as p (p.id)}
            <td class:dim={who !== 'all' && who !== p.id}>
              <AmountInput value={initOf(p.id)} onchange={(v) => setInit(p.id, v)} placeholder="0 €" />
            </td>
          {/each}
          <td class="tcol">
            {#if S.people.some((p) => initOf(p.id) != null)}
              {fmt(S.people.reduce((a, p) => a + (initOf(p.id) ?? 0), 0))}
            {:else}
              <span class="none">—</span>
            {/if}
          </td>
        </tr>
      </tfoot>
    </table>
  </section>
</div>

<style>
  .epargne { max-width: 1100px; width: 100%; margin: 0 auto; display: grid; gap: 20px; }
  section {
    border: 1px solid var(--border);
    border-radius: 18px;
    background: var(--panel);
    backdrop-filter: blur(16px) saturate(1.3);
    -webkit-backdrop-filter: blur(16px) saturate(1.3);
    box-shadow: 0 18px 50px rgba(var(--shadow-rgb), calc(0.5 * var(--shadow-k))), inset 0 1px 0 rgba(var(--fg-rgb), 0.06);
    padding: 20px 24px;
  }
  h2 {
    margin: 0 0 16px;
    font-size: 15px;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--cyan);
    text-shadow: 0 0 16px rgba(var(--cyan-rgb), 0.5);
  }
  .toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .chips { display: flex; gap: 8px; flex-wrap: wrap; }
  .chip {
    font: inherit;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 17px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--glass);
    color: var(--muted);
    cursor: pointer;
    transition: all 0.2s;
  }
  .chip:hover { color: var(--txt); background: var(--glass2); }
  .chip.on {
    background: linear-gradient(135deg, rgba(var(--cyan-rgb), 0.22), rgba(var(--violet-rgb), 0.28));
    color: var(--strong);
    font-weight: 600;
    border-color: var(--c, rgba(var(--cyan-rgb), 0.45));
    box-shadow: 0 0 18px rgba(var(--cyan-rgb), 0.3), inset 0 0 14px rgba(var(--violet-rgb), 0.15);
  }

  /* --- cartes indicateurs --- */
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 14px;
    background: none;
    border: none;
    box-shadow: none;
    padding: 0;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .card {
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--panel);
    padding: 15px 18px;
    display: grid;
    gap: 3px;
  }
  .card.proj { border-color: rgba(var(--violet-rgb), 0.35); box-shadow: 0 0 18px rgba(var(--violet-rgb), 0.12); }
  .clabel { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; }
  .cval { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cval.neg { color: var(--red); }
  .csub { color: var(--dim); font-size: 12px; }

  /* --- graphique --- */
  .chartwrap { position: relative; }
  .chart { width: 100%; height: auto; touch-action: none; display: block; }
  .grid { stroke: rgba(var(--fg-rgb), 0.07); }
  .ylab { fill: var(--muted); font-size: 10.5px; text-anchor: end; font-variant-numeric: tabular-nums; }
  .xlab { fill: var(--muted); font-size: 10.5px; text-anchor: middle; }
  .band { stroke: none; pointer-events: none; }
  .edge { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }
  .edge.sav { stroke: var(--cyan); }
  .edge.immo { stroke: var(--green); stroke-width: 1.6; }
  .fut .band { opacity: 0.5; }
  .fut .edge { stroke-dasharray: 5 4; opacity: 0.8; }
  .mark { stroke: rgba(var(--violet-rgb), 0.4); stroke-dasharray: 2 4; }
  .marklab { fill: var(--violet); font-size: 10.5px; text-anchor: middle; }
  .marklab.atend { text-anchor: end; }
  .marknow { stroke: rgba(var(--fg-rgb), 0.4); stroke-dasharray: 2 4; }
  .marklabnow { fill: var(--soft); font-size: 10.5px; text-anchor: middle; }

  /* --- survol --- */
  .cross { stroke: rgba(var(--fg-rgb), 0.45); stroke-width: 1; stroke-dasharray: 3 4; pointer-events: none; }
  .crossdot { pointer-events: none; stroke: var(--surface); stroke-width: 1.5; }
  .crossdot.sav { fill: var(--cyan); }
  .crossdot.immo { fill: var(--green); }
  .tagbox { fill: rgba(var(--bg-rgb), 0.92); stroke: rgba(var(--fg-rgb), 0.25); stroke-width: 0.8; pointer-events: none; }
  .tagx { fill: var(--txt); font-size: 10px; text-anchor: middle; pointer-events: none; }
  .tagy { fill: var(--txt); font-size: 10px; text-anchor: end; font-variant-numeric: tabular-nums; font-weight: 700; pointer-events: none; }

  .tip {
    position: absolute;
    top: 22px;
    transform: translateX(16px);
    min-width: 210px;
    padding: 10px 12px;
    display: grid;
    gap: 4px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: rgba(var(--bg-rgb), 0.94);
    box-shadow: 0 10px 28px rgba(var(--shadow-rgb), calc(0.5 * var(--shadow-k)));
    font-size: 12.5px;
    color: var(--muted);
    pointer-events: none;
  }
  .tip.flip { transform: translateX(calc(-100% - 16px)); }
  .tiphead { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
  .tiphead b { color: var(--txt); text-transform: capitalize; }
  .tiprow { display: flex; align-items: center; gap: 8px; }
  .tiprow b { margin-left: auto; padding-left: 16px; color: var(--txt); font-variant-numeric: tabular-nums; }
  .tiprow.total { margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--border); color: var(--soft); font-weight: 600; }
  .tipsub { padding-left: 18px; color: var(--dim); font-size: 11.5px; font-variant-numeric: tabular-nums; margin-top: -2px; }
  .projtag {
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--violet);
    border: 1px solid rgba(var(--violet-rgb), 0.45);
    border-radius: 999px;
    padding: 1px 9px;
  }

  .legendline {
    display: flex;
    gap: 20px;
    align-items: center;
    margin-top: 8px;
    color: var(--muted);
    font-size: 12.5px;
    min-height: 20px;
    flex-wrap: wrap;
  }
  .legendline > span { display: inline-flex; align-items: center; gap: 7px; }
  .lswatch { width: 22px; height: 0; border-top: 2px dashed var(--muted); }
  .empty { color: var(--muted); font-size: 13.5px; }

  .card.immo { border-color: rgba(var(--green-rgb), 0.3); }
  .card.total .cval { color: var(--green-txt); }

  /* --- horizon de projection --- */
  .toolbar { justify-content: space-between; }
  .seg { display: inline-flex; align-items: center; padding: 3px; border: 1px solid var(--border); border-radius: 999px; background: var(--glass); }
  .seglabel { padding: 0 8px 0 12px; color: var(--muted); font-size: 12.5px; }
  .seg button {
    font: inherit;
    font-size: 13px;
    padding: 5px 14px;
    border: none;
    border-radius: 999px;
    background: none;
    color: var(--muted);
    cursor: pointer;
    font-variant-numeric: tabular-nums;
    transition: color 0.18s, background 0.18s;
  }
  .seg button:hover { color: var(--txt); }
  .seg button.on { background: rgba(var(--violet-rgb), 0.2); color: var(--violet-txt); font-weight: 600; }
  .seg button:focus-visible { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 1px; }

  /* --- bien immobilier --- */
  .sechead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
  .sechead h2 { margin: 0; }
  .iconbtn {
    border: 1px solid transparent;
    background: none;
    color: var(--muted);
    border-radius: 8px;
    padding: 5px 7px;
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }
  .iconbtn:hover { color: var(--red); border-color: rgba(var(--red-rgb), 0.4); }
  .immoempty { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
  .immoempty p { margin: 0; color: var(--muted); font-size: 13.5px; max-width: 62ch; flex: 1; }
  .addbtn {
    font: inherit;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 18px;
    border: 1px solid rgba(var(--green-rgb), 0.5);
    border-radius: 999px;
    background: rgba(var(--green-rgb), 0.1);
    color: var(--green-txt);
    font-weight: 600;
    cursor: pointer;
    transition: background 0.18s, box-shadow 0.18s;
  }
  .addbtn:hover { background: rgba(var(--green-rgb), 0.18); box-shadow: 0 4px 16px rgba(var(--green-rgb), 0.2); }
  .immosum { display: grid; gap: 10px; margin-bottom: 22px; }
  .immofig { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
  .big { font-size: 28px; font-weight: 700; color: var(--green-txt); font-variant-numeric: tabular-nums; }
  .immobar {
    height: 12px;
    border-radius: 999px;
    background: repeating-linear-gradient(135deg, rgba(var(--fg-rgb), 0.08) 0 6px, rgba(var(--fg-rgb), 0.03) 6px 12px);
    border: 1px solid var(--border);
    overflow: hidden;
  }
  .immobar .own { height: 100%; background: linear-gradient(90deg, rgba(var(--green-rgb), 0.55), var(--green)); border-radius: 999px; transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
  .immolegend { display: flex; gap: 22px; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
  .immolegend span { display: inline-flex; align-items: center; gap: 7px; }
  .immolegend b { color: var(--txt); font-variant-numeric: tabular-nums; }
  .immolegend .muted { margin-left: auto; }
  .sw { width: 10px; height: 10px; border-radius: 3px; }
  .sw.own { background: var(--green); }
  .sw.sav { background: var(--cyan); }
  .sw.bank { background: rgba(var(--fg-rgb), 0.18); }
  .headbtns { display: flex; align-items: center; gap: 6px; }
  .editbtn {
    font: inherit;
    font-size: 13px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 14px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--glass);
    color: var(--soft);
    cursor: pointer;
    transition: color 0.18s, background 0.18s, border-color 0.18s;
  }
  .editbtn:hover { color: var(--txt); background: var(--glass2); border-color: rgba(var(--green-rgb), 0.45); }
  .editbtn:focus-visible, .iconbtn:focus-visible, .linkbtn:focus-visible { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 2px; }
  .immoprices { display: flex; align-items: center; gap: 8px 26px; flex-wrap: wrap; margin-bottom: 18px; font-size: 13px; color: var(--muted); }
  .pname { font-size: 15px; font-weight: 700; color: var(--txt); margin-right: auto; }
  .price { display: inline-flex; align-items: center; gap: 8px; }
  .price b { color: var(--txt); font-variant-numeric: tabular-nums; }
  .estin {
    display: inline-flex;
    width: 120px;
    border: 1px solid rgba(var(--fg-rgb), 0.12);
    border-radius: 8px;
    background: rgba(var(--bg-rgb), 0.5);
  }
  .estin :global(.amt) { font-weight: 700; text-align: right; }
  .gain, .price .gain { font-weight: 700; color: var(--green-txt); font-variant-numeric: tabular-nums; }
  .gain.down, .price .gain.down { color: var(--red); }
  .loantab { margin-top: -4px; }
  .loantab th.l, .loantab td.l { text-align: left; }
  .loantab td { padding: 6px 10px; font-variant-numeric: tabular-nums; }
  .loantab td.l { color: var(--txt); font-weight: 600; }
  .smtag {
    margin-left: 8px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--violet-txt);
    border: 1px solid rgba(var(--violet-rgb), 0.45);
    border-radius: 999px;
    padding: 0 7px;
  }
  .loantab .more { width: 1%; text-align: right; white-space: nowrap; padding-left: 12px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .loantab tr.done td { color: var(--dim); }
  .linkbtn { font: inherit; border: none; background: none; padding: 0; color: var(--cyan); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }

  /* --- épargne de départ (dernière ligne du tableau) --- */
  tfoot td { padding-top: 9px; padding-bottom: 9px; border-top: 1px solid var(--border); border-bottom: none; background: rgba(var(--fg-rgb), 0.025); }
  tfoot .mcol { text-transform: none; font-weight: 600; color: var(--txt); }
  tfoot .mcol small { margin-left: 6px; font-weight: 400; color: var(--muted); }

  /* --- tableau --- */
  .hint { color: var(--muted); font-size: 13px; margin: -6px 0 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th {
    text-align: right;
    color: var(--muted);
    font-weight: 600;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
  }
  td { padding: 3px 10px; border-bottom: 1px solid rgba(var(--fg-rgb), 0.05); text-align: right; }
  .mcol { text-align: left; color: var(--soft); white-space: nowrap; text-transform: capitalize; }
  .tcol { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--cyan); width: 130px; }
  .dim { opacity: 0.35; }
  .none { color: var(--muted); font-weight: 400; }
  tbody tr:hover { background: rgba(var(--fg-rgb), 0.025); }
  tr.future { background: rgba(var(--violet-rgb), 0.045); }
  tr.future .mcol { color: var(--muted2); font-style: italic; border-left: 3px solid rgba(var(--violet-rgb), 0.65); }
  td.mcol { border-left: 3px solid transparent; }
</style>
