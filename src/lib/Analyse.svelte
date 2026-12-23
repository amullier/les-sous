<script>
  import { store } from './store.svelte.js'
  import { fmt, fmt0, pct, addMonths, todayKey, monthLabel, entriesOf } from './utils.js'
  import Icon from './Icon.svelte'

  const S = $derived(store.settings)
  const startMonth = $derived(S.startMonth || todayKey())

  // ---- période analysée ----
  const RANGES = [
    ['6', '6 mois'],
    ['12', '12 mois'],
    ['24', '24 mois'],
    ['tout', 'Tout'],
  ]
  let range = $state('12')
  let selectedCat = $state('all')

  const allMonths = $derived.by(() => {
    const end = todayKey()
    const list = []
    let k = startMonth
    while (k <= end && list.length < 240) {
      list.push(k)
      k = addMonths(k, 1)
    }
    return list
  })
  const months = $derived(range === 'tout' ? allMonths : allMonths.slice(-Number(range)))
  // période précédente de même durée (pour comparer)
  const prevMonths = $derived(months.length ? months.map((k) => addMonths(k, -months.length)) : [])

  const EMPTY = { expenses: {} }
  const md = (k) => store.months[k] ?? EMPTY
  const expVal = (k, e) => md(k).expenses[e.id] ?? null
  function catTotal(k, cat) {
    let t = null
    for (const e of cat.expenses) {
      const v = expVal(k, e)
      if (v != null) t = (t ?? 0) + v
    }
    return t
  }
  const sumOver = (list, get) => list.reduce((a, k) => a + (get(k) ?? 0), 0)
  const filled = (list, get) => list.filter((k) => get(k) != null).length

  const COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#fb923c', '#f472b6', '#facc15', '#60a5fa', '#f87171']
  const color = (i) => COLORS[i % COLORS.length]
  const shortLabel = (k) => `${k.slice(5)}/${k.slice(2, 4)}`

  // ---- par catégorie sur la période ----
  const cats = $derived(
    S.categories.map((cat, i) => {
      const get = (k) => catTotal(k, cat)
      const sum = sumOver(months, get)
      const prev = sumOver(prevMonths, get)
      return {
        cat,
        color: color(i),
        sum,
        prev,
        hasPrev: filled(prevMonths, get) > 0,
        evo: evo(sum, filled(months, get), prev, filled(prevMonths, get)),
        pts: months.map(get),
      }
    })
  )
  const grand = $derived(cats.reduce((a, x) => a + x.sum, 0))
  const grandPrev = $derived(cats.reduce((a, x) => a + x.prev, 0))
  const hasPrev = $derived(cats.some((c) => c.hasPrev))
  const sorted = $derived([...cats].sort((a, b) => b.sum - a.sum))
  const top = $derived(sorted[0]?.sum > 0 ? sorted[0] : null)
  const filledMonths = $derived(months.filter((k) => cats.some((c) => catTotal(k, c.cat) != null)).length)
  const avgMonth = $derived(filledMonths ? grand / filledMonths : null)
  const anyFilled = (list) => list.filter((k) => cats.some((c) => catTotal(k, c.cat) != null)).length
  const prevFilled = $derived(anyFilled(prevMonths))
  const delta = $derived(evo(grand, filledMonths, grandPrev, prevFilled))
  const maxSum = $derived(Math.max(1, ...cats.map((c) => c.sum)))

  // évolution de la moyenne mensuelle (mois renseignés) d'une période à l'autre
  function evo(cur, n, prev, pn) {
    if (!n || !pn || prev <= 0) return null
    return cur / n / (prev / pn) - 1
  }

  // ---- graphique : courbes lissées (monotones, sans dépassement) ----
  const series = $derived(cats.filter((s) => selectedCat === 'all' || s.cat.id === selectedCat))
  const isolated = $derived(selectedCat !== 'all')

  function niceMax(m) {
    const p = 10 ** Math.floor(Math.log10(m))
    const f = m / p
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
  }
  const maxY = $derived(niceMax(Math.max(10, ...series.flatMap((s) => s.pts.filter((v) => v != null)))))

  const W = 860, H = 300, PL = 62, PR = 16, PT = 16, PB = 36
  const x = (i) => PL + (i * (W - PL - PR)) / Math.max(1, months.length - 1)
  const y = (v) => PT + (1 - v / maxY) * (H - PT - PB)

  /** courbe monotone (Fritsch–Carlson) passant par les points, sans creux ni pic inventé */
  function smooth(p) {
    const n = p.length
    if (n === 0) return ''
    if (n === 1) return `M ${p[0][0]} ${p[0][1]}`
    const d = [], m = []
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]))
    m[0] = d[0]
    m[n - 1] = d[n - 2]
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b
      if (h > 9) {
        const t = 3 / Math.sqrt(h)
        m[i] = t * a * d[i]
        m[i + 1] = t * b * d[i]
      }
    }
    const f = (v) => v.toFixed(1)
    let s = `M ${f(p[0][0])} ${f(p[0][1])}`
    for (let i = 0; i < n - 1; i++) {
      const dx = (p[i + 1][0] - p[i][0]) / 3
      s += ` C ${f(p[i][0] + dx)} ${f(p[i][1] + m[i] * dx)} ${f(p[i + 1][0] - dx)} ${f(p[i + 1][1] - m[i + 1] * dx)} ${f(p[i + 1][0])} ${f(p[i + 1][1])}`
    }
    return s
  }
  // segments continus (coupés aux mois sans donnée)
  function segments(pts, X, Y) {
    const segs = []
    let cur = []
    pts.forEach((v, i) => {
      if (v == null) {
        if (cur.length) segs.push(cur)
        cur = []
      } else cur.push([X(i), Y(v)])
    })
    if (cur.length) segs.push(cur)
    return segs
  }
  const linePath = (pts) => segments(pts, x, y).map(smooth).join(' ')
  const areaPath = (pts) =>
    segments(pts, x, y)
      .filter((s) => s.length > 1)
      .map((s) => `${smooth(s)} L ${s.at(-1)[0].toFixed(1)} ${y(0).toFixed(1)} L ${s[0][0].toFixed(1)} ${y(0).toFixed(1)} Z`)
      .join(' ')

  const gridVals = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY))
  const labelStep = $derived(Math.max(1, Math.ceil(months.length / 12)))

  // mini-courbe de tendance d'une catégorie
  const SW = 96, SH = 26
  function spark(pts) {
    const max = Math.max(1, ...pts.map((v) => v ?? 0))
    const n = Math.max(1, pts.length - 1)
    return smooth(pts.map((v, i) => [2 + (i * (SW - 4)) / n, SH - 3 - ((v ?? 0) / max) * (SH - 6)]))
  }

  // ---- survol (crosshair) et mois épinglé ----
  let svgEl = $state(null)
  let hover = $state(null)
  let pinned = $state(null) // 'YYYY-MM'
  function idxAt(e) {
    const r = svgEl.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - PL) / (W - PL - PR)) * Math.max(1, months.length - 1))
    return i >= 0 && i < months.length ? i : null
  }
  const onmove = (e) => svgEl && (hover = idxAt(e))
  function onclick(e) {
    const i = idxAt(e)
    if (i == null) return
    pinned = pinned === months[i] ? null : months[i]
  }
  const focusIdx = $derived(hover ?? (pinned ? months.indexOf(pinned) : null))
  const hoverVals = $derived.by(() => {
    if (focusIdx == null || focusIdx < 0) return null
    const vals = series
      .map((s) => ({ s, v: s.pts[focusIdx] }))
      .filter((d) => d.v != null)
      .sort((a, b) => b.v - a.v)
    return { i: focusIdx, k: months[focusIdx], vals, total: vals.reduce((a, d) => a + d.v, 0) }
  })

  // ---- détail (second temps) : catégories dépliées, mois épinglé ----
  let open = $state({})
  const toggle = (id) => (open[id] = !open[id])

  const pinnedData = $derived.by(() => {
    if (!pinned) return null
    const groups = series
      .map((s) => ({
        ...s,
        total: catTotal(pinned, s.cat),
        rows: s.cat.expenses
          .map((e) => ({ e, v: expVal(pinned, e), entries: entriesOf(store.months[pinned], e.id) }))
          .filter((r) => r.v != null)
          .sort((a, b) => b.v - a.v),
      }))
      .filter((g) => g.rows.length)
      .sort((a, b) => b.total - a.total)
    return { k: pinned, groups, total: groups.reduce((a, g) => a + g.total, 0) }
  })
  let openRow = $state({})
  const rowKey = (k, id) => `${k}:${id}`
</script>

{#snippet evoBadge(r, goodDown = true)}
  {#if r == null}
    <span class="evo flat">—</span>
  {:else if Math.abs(r) < 0.02}
    <span class="evo flat">≈ stable</span>
  {:else}
    <span class="evo" class:good={(r < 0) === goodDown} class:bad={(r < 0) !== goodDown}>{r > 0 ? '+' : '−'}{Math.round(Math.abs(r) * 100)} %</span>
  {/if}
{/snippet}

<div class="analyse">
  <div class="toolbar">
    <div class="seg" role="group" aria-label="Période analysée">
      {#each RANGES as [v, l] (v)}
        <button class:on={range === v} onclick={() => ((range = v), (pinned = null))}>{l}</button>
      {/each}
    </div>
    <span class="period">{months.length ? `${monthLabel(months[0])} → ${monthLabel(months.at(-1))}` : ''}</span>
  </div>

  <section class="kpis" aria-label="Synthèse de la période">
    <div class="kpi main">
      <span class="klabel">Dépensé sur la période</span>
      <span class="kval">{fmt0(grand)}</span>
      <span class="ksub">{months.length} mois · {filledMonths} renseigné{filledMonths > 1 ? 's' : ''}</span>
    </div>
    <div class="kpi">
      <span class="klabel">Moyenne mensuelle</span>
      <span class="kval">{avgMonth != null ? fmt0(avgMonth) : '—'}</span>
      <span class="ksub">sur les mois renseignés</span>
    </div>
    <div class="kpi">
      <span class="klabel">Vs période précédente</span>
      <span class="kval">{@render evoBadge(delta)}</span>
      <span class="ksub">{prevFilled ? `moyenne de ${fmt0(grandPrev / prevFilled)}/mois sur ${prevFilled} mois avant` : 'pas de données avant'}</span>
    </div>
    <div class="kpi">
      <span class="klabel">Premier poste</span>
      <span class="kval cat" style="--c:{top?.color}">{top ? top.cat.name : '—'}</span>
      <span class="ksub">{top ? `${fmt0(top.sum)} · ${pct(top.sum / grand)} du total` : ''}</span>
    </div>
  </section>

  <section>
    <div class="sechead">
      <h2>Évolution par catégorie</h2>
      {#if isolated}
        <button class="reset" onclick={() => (selectedCat = 'all')}><Icon name="x" size={12} /> Toutes les catégories</button>
      {/if}
    </div>
    {#if grand > 0}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
      <svg
        viewBox="0 0 {W} {H}"
        class="chart"
        role="img"
        aria-label="Évolution mensuelle des dépenses par catégorie"
        bind:this={svgEl}
        onpointermove={onmove}
        onpointerleave={() => (hover = null)}
        {onclick}>
        <defs>
          {#each series as s (s.cat.id)}
            <linearGradient id="g-{s.cat.id}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color={s.color} stop-opacity={isolated ? 0.28 : 0.1} />
              <stop offset="1" stop-color={s.color} stop-opacity="0" />
            </linearGradient>
          {/each}
        </defs>
        {#each gridVals as gv (gv)}
          <line x1={PL} y1={y(gv)} x2={W - PR} y2={y(gv)} class="grid" />
          <text x={PL - 8} y={y(gv) + 4} class="ylab">{fmt0(gv)}</text>
        {/each}
        {#each months as k, i (k)}
          {#if i % labelStep === 0}
            <text x={x(i)} y={H - 10} class="xlab">{shortLabel(k)}</text>
          {/if}
        {/each}
        {#if pinned && months.includes(pinned)}
          <rect x={x(months.indexOf(pinned)) - 10} y={PT} width="20" height={H - PT - PB} rx="6" class="pinband" />
        {/if}
        {#each series as s (s.cat.id)}
          <path d={areaPath(s.pts)} fill="url(#g-{s.cat.id})" class="area" />
        {/each}
        {#each series as s (s.cat.id)}
          <path d={linePath(s.pts)} stroke={s.color} class="line" class:thick={isolated} />
        {/each}
        {#if hoverVals}
          <line x1={x(hoverVals.i)} y1={PT} x2={x(hoverVals.i)} y2={H - PB} class="cross" />
          {#each hoverVals.vals as d (d.s.cat.id)}
            <circle cx={x(hoverVals.i)} cy={y(d.v)} r="4" class="crossdot" style="fill:{d.s.color}" />
          {/each}
          <rect x={x(hoverVals.i) - 26} y={H - PB + 4} width="52" height="16" rx="4" class="tagbox" />
          <text x={x(hoverVals.i)} y={H - PB + 15.5} class="tagx">{shortLabel(hoverVals.k)}</text>
        {/if}
      </svg>

      <div class="readout" aria-live="polite">
        {#if hoverVals}
          <b class="rm">{monthLabel(hoverVals.k)}</b>
          {#each hoverVals.vals.slice(0, isolated ? 1 : 5) as d (d.s.cat.id)}
            <span class="rv"><i class="dot" style="background:{d.s.color}"></i>{d.s.cat.name} <b>{fmt0(d.v)}</b></span>
          {/each}
          {#if !isolated && hoverVals.vals.length > 1}<span class="rv tot">Total <b>{fmt0(hoverVals.total)}</b></span>{/if}
          {#if hover != null}<span class="rhint">cliquer pour le détail</span>{/if}
        {:else}
          <span class="rhint">Survolez le graphique pour lire un mois, cliquez pour en voir le détail. Cliquez une catégorie ci-dessous pour l'isoler.</span>
        {/if}
      </div>

      {#if pinnedData}
        <div class="pinned">
          <div class="phead">
            <b>{monthLabel(pinnedData.k)}</b>
            <span class="ptot">{fmt(pinnedData.total)}</span>
            <button class="close" title="Fermer le détail" onclick={() => (pinned = null)}><Icon name="x" size={13} /></button>
          </div>
          {#if pinnedData.groups.length}
            <div class="pgroups">
              {#each pinnedData.groups as g (g.cat.id)}
                <div class="pgroup" style="--c:{g.color}">
                  <div class="pgh"><i class="dot"></i>{g.cat.name}<span>{fmt(g.total)}</span></div>
                  <ul>
                    {#each g.rows as r (r.e.id)}
                      {@const many = r.entries.length > 1 || r.entries.some((x) => x.l)}
                      <li>
                        {#if many}
                          <button class="pr" aria-expanded={!!openRow[rowKey(pinnedData.k, r.e.id)]} onclick={() => (openRow[rowKey(pinnedData.k, r.e.id)] = !openRow[rowKey(pinnedData.k, r.e.id)])}>
                            <Icon name={openRow[rowKey(pinnedData.k, r.e.id)] ? 'chevron-down' : 'chevron-right'} size={11} />
                            <span class="pn">{r.e.name}</span>
                            <span class="pc">{r.entries.length} saisie{r.entries.length > 1 ? 's' : ''}</span>
                            <span class="pv">{fmt(r.v)}</span>
                          </button>
                          {#if openRow[rowKey(pinnedData.k, r.e.id)]}
                            <ul class="entries">
                              {#each r.entries as x, j (j)}
                                <li><span class:nolab={!x.l}>{x.l || 'sans libellé'}</span><span>{fmt(x.v)}</span></li>
                              {/each}
                            </ul>
                          {/if}
                        {:else}
                          <div class="pr static">
                            <span class="spacer"></span>
                            <span class="pn">{r.e.name}</span>
                            <span class="pv" class:zero={r.v === 0}>{fmt(r.v)}</span>
                          </div>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </div>
          {:else}
            <p class="empty">Aucune dépense saisie ce mois-ci.</p>
          {/if}
        </div>
      {/if}
    {:else}
      <p class="empty">Aucune dépense saisie sur la période.</p>
    {/if}
  </section>

  <section>
    <h2>Catégories</h2>
    {#if grand > 0}
      <div class="sharebar" role="img" aria-label="Part de chaque catégorie dans le total">
        {#each sorted.filter((c) => c.sum > 0) as c (c.cat.id)}
          <button
            style="flex:{c.sum}; background:{c.color}"
            class:dim={isolated && selectedCat !== c.cat.id}
            title="{c.cat.name} : {fmt0(c.sum)} ({pct(c.sum / grand)})"
            onclick={() => (selectedCat = selectedCat === c.cat.id ? 'all' : c.cat.id)}
            aria-label="Isoler {c.cat.name}"></button>
        {/each}
      </div>
    {/if}
    <table>
      <thead>
        <tr>
          <th class="cn">Catégorie</th>
          <th>Total</th>
          <th>Part</th>
          <th>Moy./mois</th>
          <th>Vs avant</th>
          <th class="sp">Tendance</th>
        </tr>
      </thead>
      <tbody>
        {#each sorted as c (c.cat.id)}
          {@const isOn = selectedCat === c.cat.id}
          <tr class="crow" class:on={isOn} class:dim={isolated && !isOn} class:empty={c.sum === 0}>
            <td class="cn"><div class="cwrap">
              <button class="fold" aria-expanded={!!open[c.cat.id]} title={open[c.cat.id] ? 'Masquer le détail' : 'Voir le détail des dépenses'} onclick={() => toggle(c.cat.id)}>
                <Icon name={open[c.cat.id] ? 'chevron-down' : 'chevron-right'} size={12} />
              </button>
              <button class="cname" style="--c:{c.color}" onclick={() => (selectedCat = isOn ? 'all' : c.cat.id)} title={isOn ? 'Afficher toutes les catégories' : 'Isoler dans le graphique'}>
                <i class="dot"></i>{c.cat.name}
              </button>
            </div></td>
            <td class="n strong">{fmt0(c.sum)}</td>
            <td class="n">
              <span class="pbar"><span style="width:{(c.sum / maxSum) * 100}%; background:{c.color}"></span></span>
              <span class="pp">{grand > 0 ? pct(c.sum / grand) : ''}</span>
            </td>
            <td class="n muted">{filledMonths ? fmt0(c.sum / filledMonths) : '—'}</td>
            <td class="n">{@render evoBadge(c.evo)}</td>
            <td class="sp">
              <svg viewBox="0 0 {SW} {SH}" width={SW} height={SH} class="spark" aria-hidden="true">
                <path d={spark(c.pts)} stroke={c.color} />
              </svg>
            </td>
          </tr>
          {#if open[c.cat.id]}
            {#each c.cat.expenses
              .map((e) => {
                const get = (k) => expVal(k, e)
                const sum = sumOver(months, get)
                return { e, sum, evo: evo(sum, filled(months, get), sumOver(prevMonths, get), filled(prevMonths, get)), pts: months.map(get) }
              })
              .sort((a, b) => b.sum - a.sum) as r (r.e.id)}
              <tr class="erow">
                <td class="cn"><span class="ename">{r.e.name}</span></td>
                <td class="n">{fmt0(r.sum)}</td>
                <td class="n muted">{c.sum > 0 ? pct(r.sum / c.sum) : ''} <small>de la cat.</small></td>
                <td class="n muted">{filledMonths ? fmt0(r.sum / filledMonths) : '—'}</td>
                <td class="n">{@render evoBadge(r.evo)}</td>
                <td class="sp">
                  <svg viewBox="0 0 {SW} {SH}" width={SW} height={SH} class="spark thin" aria-hidden="true">
                    <path d={spark(r.pts)} stroke={c.color} />
                  </svg>
                </td>
              </tr>
            {/each}
          {/if}
        {/each}
      </tbody>
    </table>
  </section>
</div>

<style>
  .analyse { max-width: 1100px; width: 100%; margin: 0 auto; display: grid; gap: 20px; }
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
  .sechead { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .sechead h2 { margin: 0; }

  /* --- période --- */
  .toolbar { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .period { color: var(--muted); font-size: 12.5px; text-transform: capitalize; }
  .seg { display: inline-flex; padding: 3px; border: 1px solid var(--border); border-radius: 999px; background: var(--glass); }
  .seg button {
    font: inherit;
    font-size: 13px;
    padding: 5px 15px;
    border: none;
    border-radius: 999px;
    background: none;
    color: var(--muted);
    cursor: pointer;
    transition: color 0.18s, background 0.18s;
  }
  .seg button:hover { color: var(--txt); }
  .seg button.on {
    background: linear-gradient(135deg, rgba(var(--cyan-rgb), 0.22), rgba(var(--violet-rgb), 0.28));
    color: var(--strong);
    font-weight: 600;
  }
  button:focus-visible { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 1px; }

  /* --- synthèse --- */
  .kpis {
    display: grid;
    grid-template-columns: 1.3fr 1fr 1fr 1fr;
    padding: 0;
    overflow: hidden;
  }
  .kpi { display: grid; gap: 3px; align-content: start; padding: 16px 20px; border-left: 1px solid var(--border); min-width: 0; }
  .kpi:first-child { border-left: none; }
  .kpi.main { background: rgba(var(--cyan-rgb), 0.05); }
  .klabel { color: var(--muted); font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.08em; }
  .kval { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kpi.main .kval { font-size: 28px; color: var(--cyan-txt); }
  .kval.cat { color: var(--c, var(--txt)); }
  .kval :global(.evo) { font-size: 22px; }
  .ksub { color: var(--dim); font-size: 12px; }
  @media (max-width: 760px) {
    .kpis { grid-template-columns: 1fr 1fr; }
    .kpi:nth-child(3) { border-left: none; }
    .kpi:nth-child(n + 3) { border-top: 1px solid var(--border); }
  }

  .evo { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 12.5px; }
  .evo.good { color: var(--green); }
  .evo.bad { color: var(--red); }
  .evo.flat { color: var(--muted); font-weight: 400; }

  /* --- graphique --- */
  .reset {
    font: inherit;
    font-size: 12.5px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--glass);
    color: var(--muted);
    cursor: pointer;
  }
  .reset:hover { color: var(--txt); }
  .chart { width: 100%; height: auto; touch-action: none; cursor: crosshair; display: block; }
  .grid { stroke: rgba(var(--fg-rgb), 0.07); }
  .ylab { fill: var(--muted); font-size: 10.5px; text-anchor: end; font-variant-numeric: tabular-nums; }
  .xlab { fill: var(--muted); font-size: 10.5px; text-anchor: middle; }
  .area { pointer-events: none; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }
  .line.thick { stroke-width: 2.8; }
  .pinband { fill: rgba(var(--cyan-rgb), 0.08); stroke: rgba(var(--cyan-rgb), 0.35); stroke-dasharray: 2 3; pointer-events: none; }
  .cross { stroke: rgba(var(--fg-rgb), 0.4); stroke-width: 1; stroke-dasharray: 3 4; pointer-events: none; }
  .crossdot { stroke: var(--surface); stroke-width: 1.5; pointer-events: none; }
  .tagbox { fill: rgba(var(--bg-rgb), 0.92); stroke: rgba(var(--fg-rgb), 0.25); stroke-width: 0.8; pointer-events: none; }
  .tagx { fill: var(--txt); font-size: 10px; text-anchor: middle; pointer-events: none; }

  .readout {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 18px;
    min-height: 24px;
    margin-top: 6px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .rm { color: var(--txt); text-transform: capitalize; }
  .rv { display: inline-flex; align-items: center; gap: 6px; }
  .rv b { color: var(--txt); font-variant-numeric: tabular-nums; }
  .rv.tot b { color: var(--cyan-txt); }
  .rhint { color: var(--dim); }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--c); flex: none; }

  /* --- détail d'un mois --- */
  .pinned {
    margin-top: 14px;
    border: 1px solid rgba(var(--cyan-rgb), 0.3);
    border-radius: 14px;
    padding: 14px 18px 16px;
    background: rgba(var(--cyan-rgb), 0.03);
  }
  .phead { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
  .phead b { text-transform: capitalize; }
  .ptot { margin-left: auto; font-weight: 700; color: var(--cyan-txt); font-variant-numeric: tabular-nums; }
  .close {
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
    padding: 4px;
    border-radius: 6px;
    display: inline-flex;
  }
  .close:hover { color: var(--txt); background: rgba(var(--fg-rgb), 0.06); }
  .pgroups { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px 26px; }
  .pgh {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 13px;
    color: var(--c);
    padding-bottom: 5px;
    margin-bottom: 4px;
    border-bottom: 1px solid color-mix(in srgb, var(--c) 35%, transparent);
  }
  .pgh span { margin-left: auto; font-variant-numeric: tabular-nums; }
  .pgroup ul { list-style: none; margin: 0; padding: 0; }
  .pr {
    font: inherit;
    font-size: 13px;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 4px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--soft);
    cursor: pointer;
    text-align: left;
  }
  button.pr:hover { background: rgba(var(--fg-rgb), 0.04); color: var(--txt); }
  .pr.static { cursor: default; }
  .spacer { width: 11px; flex: none; }
  .pn { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pc { color: var(--dim); font-size: 11.5px; }
  .pv { font-variant-numeric: tabular-nums; }
  .pv.zero { color: var(--muted); }
  .entries { margin: 2px 0 6px 21px !important; padding-left: 10px !important; border-left: 1px dashed rgba(var(--fg-rgb), 0.15); }
  .entries li { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; padding: 1px 4px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .entries li span:first-child { color: var(--soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .entries .nolab { color: var(--dim) !important; font-style: italic; }

  /* --- catégories --- */
  .sharebar { display: flex; gap: 2px; height: 10px; margin-bottom: 18px; border-radius: 999px; overflow: hidden; }
  .sharebar button { border: none; padding: 0; min-width: 3px; cursor: pointer; opacity: 0.85; transition: opacity 0.18s; }
  .sharebar button:hover { opacity: 1; }
  .sharebar button.dim { opacity: 0.2; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th {
    text-align: right;
    color: var(--muted);
    font-weight: 600;
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
  }
  td { padding: 5px 10px; text-align: right; border-bottom: 1px solid rgba(var(--fg-rgb), 0.05); }
  .cn { text-align: left; }
  .sp { width: 110px; text-align: right; }
  .n { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .strong { font-weight: 600; }
  .muted { color: var(--muted); }
  td small { color: var(--dim); font-size: 11px; }
  .cwrap { display: flex; align-items: center; gap: 2px; }
  .fold, .cname {
    font: inherit;
    border: none;
    background: none;
    color: var(--soft);
    cursor: pointer;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
  }
  .fold { padding: 4px; color: var(--muted); }
  .fold:hover { color: var(--txt); background: rgba(var(--fg-rgb), 0.06); }
  .cname { gap: 9px; padding: 3px 6px; font-weight: 600; }
  .cname:hover { color: var(--c); }
  .crow { transition: opacity 0.2s; }
  .crow.on { background: rgba(var(--fg-rgb), 0.035); }
  .crow.on .cname { color: var(--c); }
  .crow.dim { opacity: 0.45; }
  .crow.empty .cname, .crow.empty td { color: var(--dim); }
  .crow:hover { background: rgba(var(--fg-rgb), 0.025); }
  .pbar { display: inline-block; width: 60px; height: 4px; border-radius: 999px; background: rgba(var(--fg-rgb), 0.07); overflow: hidden; vertical-align: middle; margin-right: 8px; }
  .pbar span { display: block; height: 100%; border-radius: 999px; }
  .pp { display: inline-block; min-width: 36px; color: var(--muted); font-size: 12.5px; }
  .erow td { font-size: 13px; padding-top: 3px; padding-bottom: 3px; background: rgba(var(--fg-rgb), 0.015); }
  .ename { padding-left: 42px; color: var(--soft); }
  .spark { display: inline-block; vertical-align: middle; overflow: visible; }
  .spark path { fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .spark.thin path { stroke-width: 1.2; opacity: 0.7; }
  .empty { color: var(--muted); font-size: 13.5px; }
</style>
