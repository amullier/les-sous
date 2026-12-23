<script>
  import { store } from './store.svelte.js'
  import { fmt0, monthLabel, addMonths, todayKey } from './utils.js'
  import AmountInput from './AmountInput.svelte'
  import Icon from './Icon.svelte'
  import { loanStats, loanEnd, loanRemaining, legalIra, simulatePrepayment, hasInsurance, monthsDiff } from './immo.js'

  /** Bouton « Simuler le remboursement » (ou (i) pour un prêt soldé) + fenêtre de détail du prêt avec la simulation de remboursement anticipé. */
  let { prop, loan: l, now } = $props()

  const st = $derived(loanStats(prop, l, now))
  const id = $derived(`loan-pop-${l.id}`)
  let btn = $state()
  let pop = $state()

  const rate = (x) => (x ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' %'
  const pct = (x) => (Math.round(x * 1000) / 10).toLocaleString('fr-FR') + ' %'
  const signed = (x) => (x >= 0 ? '+' : '−') + fmt0(Math.abs(x))
  const months = (n) => `${n} mois` + (n >= 12 ? ` (${inTime(n)})` : '')

  // ---- position : sous le bouton, au-dessus s'il manque de place, sinon en haut de l'écran ----
  function place() {
    if (!pop || !btn || !pop.matches(':popover-open')) return
    // simulation ouverte : la fenêtre est centrée à l'écran par le CSS (.wide)
    if (simOpen) {
      pop.style.left = pop.style.top = ''
      return
    }
    const r = btn.getBoundingClientRect()
    const w = pop.offsetWidth, h = pop.offsetHeight
    const vw = document.documentElement.clientWidth, vh = window.innerHeight
    const top = r.bottom + 8 + h <= vh ? r.bottom + 8 : r.top - 8 - h >= 8 ? r.top - 8 - h : 8
    pop.style.left = Math.max(8, Math.min(vw - w - 8, r.right - w)) + window.scrollX + 'px'
    pop.style.top = top + window.scrollY + 'px'
  }
  function ontoggle(e) {
    if (e.newState === 'open') place()
    else simOpen = false
  }

  // ---- simulation de remboursement anticipé ----
  let simOpen = $state(false)
  let amount = $state(null)
  let iraOverride = $state(null)
  const nextMonth = addMonths(todayKey(), 1)
  let date = $state(nextMonth + '-01')
  const k = $derived(date ? date.slice(0, 7) : nextMonth)
  const crdAt = $derived(loanRemaining(prop, l, addMonths(k, -1)))
  const amt = $derived(Math.min(amount ?? 0, crdAt))
  const legal = $derived(amt > 0 ? legalIra(l, amt, crdAt) : 0)
  const S = $derived(store.settings)
  const placeRate = $derived(S.placementRate ?? 1.7)
  const sim = $derived(simOpen && amt > 0 && crdAt > 0.005 ? simulatePrepayment(prop, l, amt, k, iraOverride, { sale, saleIra, placeRate, placeSavings: !!S.placeSavings }) : null)
  const tooSmall = $derived(amt > 0 && amt < crdAt - 0.005 && amt < 0.1 * l.amount)

  // ---- horizon : jusqu'à quand le prêt court (vente du bien avant la fin, ou terme) ----
  const today = todayKey()
  let saleIn = $state(null) // mois entre aujourd'hui et la vente ; null = prêt mené à terme
  let saleIra = $state(false)
  const planEnd = $derived(loanEnd(l))
  const minOff = $derived(monthsDiff(today, k))
  const maxOff = $derived(Math.max(minOff, monthsDiff(today, planEnd)))
  const saleOff = $derived(saleIn == null ? maxOff : Math.max(minOff, Math.min(maxOff, saleIn)))
  const sale = $derived(saleOff >= maxOff ? null : addMonths(today, saleOff))
  const presets = $derived([3, 5, 10].map((y) => y * 12).filter((n) => n > minOff && n < maxOff))
  /** IRA au plafond légal sur le solde du prêt à la vente, sans remboursement anticipé */
  const saleIraBase = $derived.by(() => {
    if (!sale) return 0
    const c = loanRemaining(prop, l, sale)
    return c > 0.005 ? legalIra(l, c, c) : 0
  })
  const inTime = (n) => {
    const y = Math.floor(n / 12), m = n % 12
    const ys = y ? `${y} an${y > 1 ? 's' : ''}` : ''
    return [ys, m ? `${m} mois` : ''].filter(Boolean).join(' ') || '0 mois'
  }
  function setSale(n) {
    saleIn = n == null || n >= maxOff ? null : n
  }

  function repayAll() {
    amount = Math.round(crdAt * 100) / 100
  }
</script>

{#if st.done}
  <button bind:this={btn} class="infobtn" popovertarget={id} title="Détails du prêt" aria-label="Détails du prêt {l.label}">
    <Icon name="info" size={15} />
  </button>
{:else}
  <button bind:this={btn} class="simlink" popovertarget={id} aria-label="Simuler le remboursement du prêt {l.label}" onclick={() => (simOpen = true)}>
    Simuler le remboursement
  </button>
{/if}

<div bind:this={pop} {id} popover class="loanpop" class:wide={simOpen} {ontoggle}>
  <div class="lphead">
    <b>{l.label}</b>
    <span class="lptag">{rate(l.rate)}</span>
    {#if st.lis}<span class="smtag">lisseur</span>{/if}
    <span class="lpstate">{st.done ? 'remboursé' : st.started ? `${Math.round(st.pctPaid * 100)} % remboursé` : 'pas encore commencé'}</span>
  </div>
  <div class="lpbar" role="img" aria-label="{Math.round(st.pctPaid * 100)} % du capital remboursé">
    <div style="width:{Math.max(0, Math.min(100, st.pctPaid * 100))}%"></div>
  </div>

  <div class="lpbody">
    <div class="lpcol">
      <dl class="lpgrid">
        <div><dt>Capital restant dû</dt><dd>{fmt0(st.crd)}</dd></div>
        <div><dt>Capital remboursé</dt><dd>{fmt0(st.capitalPaid)} <small>/ {fmt0(l.amount)}</small></dd></div>
        <div class="hl"><dt>Intérêts restant à verser</dt><dd>{fmt0(st.interestsLeft)}</dd></div>
        <div><dt>Intérêts déjà versés</dt><dd>{fmt0(st.interestsPaid)}</dd></div>
        {#if hasInsurance(l)}
          <div class="hl"><dt>Assurance restant à verser</dt><dd>{fmt0(st.insLeft)}</dd></div>
          <div><dt>Coût total de l'assurance</dt><dd>{fmt0(st.insTotal)}</dd></div>
        {/if}
        <div><dt>Reste à payer</dt><dd>{fmt0(st.leftToPay + st.insLeft)} <small>{hasInsurance(l) ? 'assurance comprise' : 'capital + intérêts'}</small></dd></div>
        <div><dt>Coût total des intérêts</dt><dd>{fmt0(st.interests)}</dd></div>
      </dl>

      {#if !st.done}
        <div class="lpmonth">
          <span>{st.started ? 'Échéance de ce mois' : `1re échéance (${monthLabel(l.start)})`}</span>
          <b>{fmt0(st.payment + st.insMonth)}</b>
          <span class="split">
            <span><i class="sw own"></i>{fmt0(st.capitalMonth)} de capital</span>
            <span><i class="sw int"></i>{fmt0(st.interestMonth)} d'intérêts</span>
            {#if st.insMonth > 0}<span><i class="sw ins"></i>{fmt0(st.insMonth)} d'assurance</span>{/if}
          </span>
          {#if st.lis}<small>Échéance lissée hors assurance : de {fmt0(st.lis[0])} à {fmt0(st.lis[1])} selon les autres prêts en cours.</small>{/if}
        </div>
      {/if}

      <ul class="lpfacts">
        <li><span>Montant emprunté</span><b>{fmt0(l.amount)}</b></li>
        <li><span>Durée</span><b>{months(l.months)}</b></li>
        <li><span>Échéances</span><b>{st.paidCount} payées · {st.leftCount} restantes</b></li>
        <li><span>Période</span><b>{monthLabel(l.start)} → {monthLabel(loanEnd(l))}</b></li>
        <li>
          <span>Assurance</span>
          <b>{hasInsurance(l) ? `${fmt0(l.insurance)} / mois, ${l.insuranceBase === 'crd' ? 'sur le capital restant dû' : 'sur le capital emprunté'}` : 'non renseignée'}</b>
        </li>
      </ul>

      {#if !st.done}
        <button class="simbtn" onclick={() => pop.hidePopover()}>
          <Icon name="x" size={14} />
          Fermer
        </button>
      {/if}
    </div>

    {#if simOpen}
      <section class="ra" aria-label="Simulation de remboursement anticipé">
        <h4>Remboursement anticipé</h4>
        <div class="rafields">
          <div class="amtfld">
            <label class="fld">
              <span>Montant remboursé</span>
              <span class="in"><AmountInput value={amount} onchange={(v) => (amount = v)} placeholder="—" /></span>
            </label>
            <button class="allbtn" onclick={repayAll}>Tout rembourser <small>{fmt0(crdAt)}</small></button>
          </div>
          <label class="fld">
            <span>Date du remboursement</span>
            <input class="in" type="date" min={nextMonth + '-01'} max={loanEnd(l) + '-28'} bind:value={date} />
          </label>
          <label class="fld">
            <span>Indemnités (IRA) <small>plafond légal {fmt0(legal)}</small></span>
            <span class="in"><AmountInput value={iraOverride} onchange={(v) => (iraOverride = v)} placeholder={fmt0(legal)} /></span>
          </label>
          <label class="fld">
            <span>Placement <small>Livret A : 1,7 %</small></span>
            <span class="in sfx"><input type="number" step="0.1" min="0" value={placeRate} oninput={(e) => (S.placementRate = e.currentTarget.valueAsNumber || 0)} /><i>%</i></span>
          </label>
        </div>

        <div class="horizon">
          <div class="hzhead">
            <span>Prêt soldé</span>
            <b>{sale ? `à la vente en ${monthLabel(sale)}` : `à la fin du prêt, en ${monthLabel(planEnd)}`}</b>
            <small>{sale ? `dans ${inTime(saleOff)}` : `dans ${inTime(maxOff)}`}</small>
          </div>
          <input
            class="hzrange"
            type="range"
            min={minOff}
            max={maxOff}
            step="1"
            value={saleOff}
            style="--p:{maxOff > minOff ? ((saleOff - minOff) / (maxOff - minOff)) * 100 : 100}%"
            oninput={(e) => setSale(e.currentTarget.valueAsNumber)}
            aria-label="Date à laquelle le prêt est soldé"
            aria-valuetext={sale ? `Vente en ${monthLabel(sale)}` : 'À la fin du prêt'}
          />
          <div class="hzchips">
            {#each presets as n (n)}
              <button class="chip" class:on={saleOff === n} onclick={() => setSale(n)}>Vente dans {n / 12} ans</button>
            {/each}
            <button class="chip" class:on={!sale} onclick={() => setSale(null)}>Jusqu'à la fin</button>
            {#if sale}
              <label class="chk">
                <input type="checkbox" bind:checked={saleIra} />
                IRA dues à la revente <b>{fmt0(saleIraBase)}</b> <small>sans remboursement anticipé</small>
              </label>
            {/if}
          </div>
        </div>
        {#if crdAt <= 0.005}
          <p class="ranote">Le prêt est déjà soldé à cette date.</p>
        {:else if !(amt > 0)}
          <p class="ranote">Saisissez un montant, ou « Tout rembourser » pour solder le prêt ({fmt0(crdAt)} restant dû en {monthLabel(addMonths(k, -1))}).</p>
        {:else if sim}
          {@const d = sim.drop}
          {@const b = sim.bilan}
          {@const good = b.delta >= 0}
          {#if tooSmall}
            <p class="rawarn">Moins de 10 % du montant emprunté ({fmt0(0.1 * l.amount)}) : la banque peut refuser un remboursement partiel aussi petit.</p>
          {/if}

          <section class="impact" aria-labelledby="{id}-impact">
            <h5 id="{id}-impact">Ce que ça change</h5>
            <div class="impgrid">
              <div class="dropcol">
                <p class="drop">
                  <span class="dropamt">−{fmt0(d.total)}</span>
                  <span class="dropunit">par mois{d.varies ? ' au départ' : ''}<br />dès {monthLabel(k)}</span>
                </p>
                <p class="dropsplit">
                  {#if sim.full}
                    Prêt soldé : {fmt0(d.pay)} de mensualité{d.ins > 0.5 ? ` et ${fmt0(d.ins)} d'assurance` : ''} en moins.
                  {:else}
                    {sim.lis ? 'Échéance lissée' : 'Mensualité'} {fmt0(sim.payBefore)} → <b>{fmt0(sim.payAfter)}</b>{d.ins > 0.5 ? `, assurance −${fmt0(d.ins)}` : ''}, même fin en {monthLabel(sim.end)}.
                    {#if sim.lis}Toutes ses échéances lissées baissent de {pct(1 - sim.ratio)}.{/if}
                  {/if}
                </p>
              </div>
              <dl class="tally">
                <div><dt>Intérêts économisés</dt><dd>{fmt0(sim.saved)}</dd></div>
                {#if sim.insured}<div><dt>Assurance économisée</dt><dd>{fmt0(sim.insSaved)}</dd></div>{/if}
                <div><dt>Indemnités (IRA)</dt><dd>{sim.ira > 0 ? '−' + fmt0(sim.ira) : '0 €'}</dd></div>
                <div class="sum"><dt>Économies nettes <small>d'ici {monthLabel(b.at)}</small></dt><dd>{signed(sim.net)}</dd></div>
              </dl>
            </div>
            <label class="savechk">
              <input type="checkbox" checked={!!S.placeSavings} onchange={(e) => (S.placeSavings = e.currentTarget.checked)} />
              <span>J'épargne ces <b>{fmt0(d.total)}</b> par mois sur le placement à {rate(placeRate)}</span>
            </label>
          </section>

          <section class="bilan" class:good class:bad={!good} aria-labelledby="{id}-bilan">
            <h5 id="{id}-bilan">Bilan en {monthLabel(b.at)} <small>{sim.sale ? 'à la vente du bien' : 'à la fin du prêt'}</small></h5>
            <table class="biltab">
              <thead>
                <tr><td></td><th scope="col">Sans l'opération</th><th scope="col">Avec l'opération</th></tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Capital remboursé sur ce prêt <small>sur {fmt0(l.amount)} empruntés : la part du bien constituée</small></th>
                  <td>{fmt0(b.sans.repaid)}</td><td>{fmt0(b.avec.repaid)}</td>
                </tr>
                <tr class="sub"><th scope="row">reste dû sur ce prêt</th><td>{b.sans.left > 0.5 ? fmt0(b.sans.left) : '0 €'}</td><td>{b.avec.left > 0.5 ? fmt0(b.avec.left) : '0 €'}</td></tr>
                <tr>
                  <th scope="row">Sommes placées <small>{fmt0(sim.amount + sim.ira)} gardés / {S.placeSavings ? 'économies mensuelles placées' : 'économies dépensées'}</small></th>
                  <td>{fmt0(b.sans.deposited)}</td><td>{fmt0(b.avec.deposited)}</td>
                </tr>
                <tr>
                  <th scope="row">Intérêts du placement <small>plus-value à {rate(placeRate)} par an</small></th>
                  <td>+{fmt0(b.sans.gains)}</td><td>{b.avec.gains > 0.5 ? '+' + fmt0(b.avec.gains) : '0 €'}</td>
                </tr>
                {#if b.sans.iraSale > 0.5}
                  <tr><th scope="row">IRA de revente</th><td>−{fmt0(b.sans.iraSale)}</td><td>{b.avec.iraSale > 0.5 ? '−' + fmt0(b.avec.iraSale) : '0 €'}</td></tr>
                {/if}
              </tbody>
              <tfoot>
                <tr><th scope="row">Total <small>capital remboursé + sommes placées + intérêts{b.sans.iraSale > 0.5 ? ' − IRA de revente' : ''}</small></th><td>{fmt0(b.sans.total)}</td><td>{fmt0(b.avec.total)}</td></tr>
              </tfoot>
            </table>
            <p class="verdict">
              <span class="delta">{signed(b.delta)}</span>
              <span class="vtext">
                {good ? "L'opération augmente votre patrimoine" : "L'opération réduit votre patrimoine"} en {monthLabel(b.at)}.
                <small>
                  {#if S.placeSavings}
                    {sim.rate == null ? 'Aucun gain sur le prêt.' : `Rembourser rapporte l'équivalent de ${rate(sim.rate * 100)} par an, contre ${rate(placeRate)} pour le placement.`}
                  {:else}
                    Les {fmt0(d.total)} par mois économisés sont considérés comme dépensés : cochez « J'épargne » pour les placer.
                  {/if}
                </small>
              </span>
            </p>
          </section>

          <p class="ranote">
            Seul ce prêt est concerné : les autres prêts du bien gardent leurs échéances.
            {#if !sim.insured}Hors assurance emprunteur : renseignez-la dans « Modifier le bien » pour voir aussi l'économie de cotisations.{:else if l.insuranceBase !== 'crd' && !sim.full}Assurance sur le capital emprunté : la cotisation reste la même jusqu'à la fin du prêt.{/if}
            {#if sim.sale} À la vente, le capital restant dû de ce prêt est remboursé{saleIra ? ', avec les IRA au plafond légal' : ' sans IRA'}.{/if}
          </p>
        {/if}
      </section>
    {/if}
  </div>
</div>

<style>
  .infobtn {
    display: inline-flex;
    padding: 4px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
  }
  .infobtn:hover { color: var(--cyan); border-color: rgba(var(--cyan-rgb), 0.4); background: rgba(var(--cyan-rgb), 0.08); }
  .simlink {
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 3px 10px;
    border: 1px solid rgba(var(--cyan-rgb), 0.35);
    border-radius: 999px;
    background: none;
    color: var(--cyan);
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.15s, border-color 0.15s;
  }
  .simlink:hover { background: rgba(var(--cyan-rgb), 0.1); border-color: rgba(var(--cyan-rgb), 0.6); }
  .infobtn:focus-visible, button:focus-visible { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 1px; }

  .loanpop {
    position: absolute;
    inset: auto;
    margin: 0;
    width: 380px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 14px 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    color: var(--txt);
    box-shadow: 0 16px 44px rgba(var(--shadow-rgb), calc(0.55 * var(--shadow-k)));
    font-size: 13px;
    font-weight: 400;
    text-align: left;
    text-transform: none;
    letter-spacing: normal;
    white-space: normal;
    font-variant-numeric: tabular-nums;
    opacity: 1;
    transform: none;
    transition: opacity 0.18s, transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), display 0.22s allow-discrete, overlay 0.22s allow-discrete;
  }
  .loanpop.wide {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 980px;
    height: fit-content;
    max-height: calc(100dvh - 32px);
  }
  .loanpop::backdrop { background: rgba(0, 0, 0, 0); transition: background 0.25s; }
  .loanpop.wide::backdrop { background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px); }
  .loanpop:not(:popover-open) { opacity: 0; transform: translateY(-4px); }
  @starting-style { .loanpop:popover-open { opacity: 0; transform: translateY(-4px); } }
  @media (prefers-reduced-motion: reduce) { .loanpop { transition: none; } }

  .lphead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .lphead b { font-size: 14px; }
  .lptag { font-size: 11px; color: var(--muted); border: 1px solid var(--border); border-radius: 999px; padding: 0 7px; }
  .smtag { font-size: 10.5px; font-weight: 600; color: var(--violet-txt); border: 1px solid rgba(var(--violet-rgb), 0.45); border-radius: 999px; padding: 0 7px; }
  .lpstate { margin-left: auto; color: var(--green-txt); font-size: 12px; font-weight: 600; }
  .lpbar { height: 6px; margin: 10px 0 12px; border-radius: 999px; background: rgba(var(--fg-rgb), 0.1); overflow: hidden; }
  .lpbar div { height: 100%; border-radius: 999px; background: var(--green); }

  .lpbody { display: flex; gap: 20px; align-items: flex-start; }
  .lpcol { flex: 0 0 346px; min-width: 0; }
  .wide .lpcol { flex-basis: 330px; }
  .lpgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; margin: 0; }
  .lpgrid div { display: grid; gap: 1px; align-content: start; }
  .lpgrid dt { color: var(--muted); font-size: 11.5px; }
  .lpgrid dd { margin: 0; font-weight: 700; font-size: 14px; }
  .lpgrid dd small { font-weight: 400; color: var(--dim); font-size: 11.5px; }
  .lpgrid .hl dd { color: var(--orange-txt); }
  .lpmonth {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 10px;
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(var(--fg-rgb), 0.04);
  }
  .lpmonth > span:first-child { color: var(--muted); }
  .lpmonth > b { font-size: 14px; }
  .lpmonth .split { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--soft); font-size: 12px; }
  .lpmonth .split > span { display: inline-flex; align-items: center; gap: 6px; }
  .lpmonth small { grid-column: 1 / -1; color: var(--violet-txt); font-size: 11.5px; }
  .sw { width: 10px; height: 10px; border-radius: 3px; flex: none; }
  .sw.own { background: var(--green); }
  .sw.int { background: var(--orange); }
  .sw.ins { background: var(--pink); }
  .lpfacts { list-style: none; margin: 12px 0 0; padding: 10px 0 0; border-top: 1px solid var(--border); display: grid; gap: 5px; }
  .lpfacts li { display: flex; justify-content: space-between; gap: 12px; }
  .lpfacts span { color: var(--muted); white-space: nowrap; }
  .lpfacts b { font-weight: 600; text-align: right; }

  .simbtn {
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    width: 100%;
    margin-top: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 14px;
    border: 1px solid rgba(var(--violet-rgb), 0.45);
    border-radius: 999px;
    background: rgba(var(--violet-rgb), 0.1);
    color: var(--violet-txt);
    cursor: pointer;
    transition: background 0.18s;
  }
  .simbtn:hover { background: rgba(var(--violet-rgb), 0.2); }

  /* --- simulation --- */
  .ra { flex: 1; min-width: 0; padding-left: 20px; border-left: 1px solid var(--border); }
  h4 { margin: 0 0 10px; font-size: 13.5px; font-weight: 700; }
  .rafields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; align-items: end; }
  .fld { display: grid; gap: 4px; min-width: 0; }
  .fld > span:first-child { color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .fld small { font-weight: 400; color: var(--dim); margin-left: 4px; }
  .in {
    font: inherit;
    font-size: 13.5px;
    color: var(--txt);
    background: rgba(var(--bg-rgb), 0.6);
    border: 1px solid rgba(var(--fg-rgb), 0.12);
    border-radius: 9px;
    padding: 5px 9px;
    width: 100%;
    box-sizing: border-box;
    color-scheme: inherit;
  }
  span.in { display: flex; align-items: center; }
  .in:focus, .in:focus-within { outline: none; border-color: rgba(var(--cyan-rgb), 0.7); box-shadow: 0 0 0 3px rgba(var(--cyan-rgb), 0.14); }
  .in :global(.amt) { border: none; background: none; box-shadow: none; padding: 1px 0; text-align: left; min-width: 0; font-size: 13.5px; }
  .in :global(.amt:focus) { background: none; box-shadow: none; }
  .sfx input { font: inherit; color: inherit; background: none; border: none; outline: none; width: 100%; padding: 1px 0; }
  .sfx i { font-style: normal; color: var(--muted); padding-left: 4px; }
  .amtfld { position: relative; min-width: 0; }
  .allbtn {
    position: absolute;
    top: -3px;
    right: 0;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    padding: 1px 8px;
    border: 1px solid rgba(var(--cyan-rgb), 0.35);
    border-radius: 999px;
    background: none;
    color: var(--cyan);
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.15s;
  }
  .allbtn small { color: var(--muted); font-weight: 400; margin-left: 3px; }
  .allbtn:hover { background: rgba(var(--cyan-rgb), 0.1); }

  .ranote { margin: 10px 0 0; color: var(--dim); font-size: 12px; }

  /* --- horizon : vente ou terme --- */
  .horizon { margin-top: 12px; padding: 10px 12px 8px; border-radius: 10px; background: rgba(var(--fg-rgb), 0.04); }
  .hzhead { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .hzhead > span { color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .hzhead b { font-size: 13.5px; }
  .hzhead small { color: var(--dim); margin-left: auto; }
  .hzrange {
    --p: 100%;
    appearance: none;
    width: 100%;
    height: 22px;
    margin: 4px 0 2px;
    background: transparent;
    cursor: pointer;
  }
  .hzrange::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--violet) var(--p), rgba(var(--fg-rgb), 0.12) var(--p));
  }
  .hzrange::-moz-range-track { height: 6px; border-radius: 999px; background: rgba(var(--fg-rgb), 0.12); }
  .hzrange::-moz-range-progress { height: 6px; border-radius: 999px; background: var(--violet); }
  .hzrange::-webkit-slider-thumb {
    appearance: none;
    width: 16px;
    height: 16px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--surface);
    border: 2px solid var(--violet);
    box-shadow: 0 1px 4px rgba(var(--shadow-rgb), 0.4);
  }
  .hzrange::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--surface); border: 2px solid var(--violet); }
  .hzrange:focus-visible { outline: none; }
  .hzrange:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px rgba(var(--violet-rgb), 0.3); }
  .hzchips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .chip {
    font: inherit;
    font-size: 12px;
    padding: 3px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: none;
    color: var(--soft);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s, color 0.15s;
  }
  .chip:hover { color: var(--txt); background: var(--glass); }
  .chip.on { color: var(--violet-txt); border-color: rgba(var(--violet-rgb), 0.5); background: rgba(var(--violet-rgb), 0.12); }
  .chk { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--soft); cursor: pointer; }
  .chk input { accent-color: var(--violet); margin: 0; }
  .chk small { color: var(--dim); }
  .rawarn { margin: 12px 0 0; color: var(--orange-txt); font-size: 12px; }

  /* --- résultats : ce que ça change, puis bilan --- */
  .impact { margin-top: 18px; }
  .impact h5, .bilan h5 { margin: 0 0 10px; font-size: 13px; font-weight: 700; color: var(--txt); }
  .bilan h5 small { font-weight: 400; color: var(--dim); margin-left: 6px; }
  .impgrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px 28px; align-items: start; }
  .drop { margin: 0; display: flex; align-items: center; gap: 12px; }
  .dropamt { font-size: 30px; font-weight: 800; letter-spacing: -0.02em; line-height: 1; color: var(--green-txt); font-variant-numeric: tabular-nums; }
  .dropunit { font-size: 12px; line-height: 1.35; color: var(--muted); }
  .dropsplit { margin: 8px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--soft); }
  .dropsplit b { color: var(--txt); }
  .tally { margin: 0; display: grid; gap: 4px; }
  .tally div { display: flex; justify-content: space-between; gap: 12px; }
  .tally dt { color: var(--muted); }
  .tally dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tally .sum dt small { display: block; font-weight: 400; font-size: 11px; color: var(--dim); }
  .tally .sum { margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--border); }
  .tally .sum dt { color: var(--soft); font-weight: 600; }
  .tally .sum dd { font-weight: 800; font-size: 14px; }
  .savechk {
    margin-top: 12px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    font-size: 12.5px;
    color: var(--soft);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }
  .savechk:hover { border-color: rgba(var(--violet-rgb), 0.45); }
  .savechk:has(input:checked) { border-color: rgba(var(--violet-rgb), 0.5); background: rgba(var(--violet-rgb), 0.08); color: var(--txt); }
  .savechk input { accent-color: var(--violet); margin: 0; width: 15px; height: 15px; flex: none; }
  .savechk:has(input:focus-visible) { outline: 2px solid rgba(var(--cyan-rgb), 0.7); outline-offset: 1px; }

  .bilan { margin-top: 18px; padding: 14px 16px; border-radius: 12px; background: rgba(var(--fg-rgb), 0.04); border: 1px solid var(--border); }
  .bilan.good { border-color: rgba(var(--green-rgb), 0.4); }
  .bilan.bad { border-color: rgba(var(--orange-rgb), 0.4); }
  .biltab { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .biltab th, .biltab td { padding: 4px 0; font-weight: 400; }
  .biltab thead th { font-size: 11.5px; font-weight: 600; color: var(--muted); text-align: right; padding-bottom: 6px; }
  .biltab tbody th { text-align: left; color: var(--muted); }
  .biltab th small { display: block; font-size: 11px; font-weight: 400; color: var(--dim); }
  .biltab td { text-align: right; width: 26%; color: var(--txt); }
  .biltab tr.sub th { padding-left: 12px; font-size: 12px; color: var(--dim); }
  .biltab tr.sub td { font-size: 12px; color: var(--muted); }
  .biltab tfoot th, .biltab tfoot td { padding-top: 8px; border-top: 1px solid var(--border); font-weight: 700; color: var(--txt); }
  .biltab tfoot td { font-size: 14px; }
  .verdict { margin: 12px 0 0; display: flex; align-items: center; gap: 14px; }
  .delta { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .good .delta { color: var(--green-txt); }
  .bad .delta { color: var(--orange-txt); }
  .vtext { font-size: 12.5px; color: var(--soft); line-height: 1.4; }
  .vtext small { display: block; margin-top: 2px; font-size: 11.5px; color: var(--dim); }

  @media (max-width: 900px) {
    .lpbody { flex-direction: column; }
    .lpcol { flex-basis: auto; width: 100%; }
    .ra { padding-left: 0; border-left: none; border-top: 1px solid var(--border); padding-top: 12px; width: 100%; }
    .impgrid { grid-template-columns: 1fr; }
  }
</style>
