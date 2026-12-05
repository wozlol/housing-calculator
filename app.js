(function () {
  'use strict'
  const HC = window.HC
  const HP = window.HP
  const KEY = 'hc-v2'
  const SCENS = ['apartments', 'motel', 'prefab']

  const $ = (s, r) => (r || document).querySelector(s)
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s))
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  function money(n, d) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a'
    const dd = d === undefined ? 0 : d
    return (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dd, maximumFractionDigits: dd })
  }
  function num(n, d) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a'
    return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d === undefined ? 1 : d })
  }
  function dispVal(v) { return v === null || v === undefined ? '' : String(v) }
  function parseIn(txt) {
    const r = HC.read(txt)
    if (r.k === 'ok') return r.n
    if (r.k === 'unknown') return null
    return txt
  }
  function delta(d, goodWhenDown) {
    if (!isFinite(d) || Math.abs(d) < 0.5) return ''
    const up = d > 0
    const cls = (up === !!goodWhenDown) ? 'down' : 'up'
    return `<span class="chip ${cls}">${up ? '+' : '-'}${money(Math.abs(d))} vs pinned</span>`
  }

  // ---------- state ----------
  function fresh(demo) {
    const st = { v: 1, active: 'apartments', ref: 'apartments', scen: {}, ws: {}, baselines: {}, plan: HP.makePlan(demo), checklist: HC.defaultChecklist(), test: { who: '', date: '', did: '', hesitated: '', comments: '', change: '' } }
    SCENS.forEach(k => { st.scen[k] = HC.makeScenario(k, demo); st.ws[k] = HC.makeWorksheet() })
    return st
  }
  function normalize(o) {
    if (!o || typeof o !== 'object' || !o.scen) return null
    const st = fresh(false)
    for (const k of SCENS) {
      const s = o.scen[k]
      if (!s || !s.inputs || !Array.isArray(s.lines) || !Array.isArray(s.staff)) return null
      HC.INPUTS.forEach(m => { if (!s.inputs[m.key]) s.inputs[m.key] = HC.newField() })
      const std = HC.makeScenario(k, false)
      std.lines.forEach((l, i) => { if (!s.lines.some(x => x.id === l.id)) s.lines.splice(Math.min(i, s.lines.length), 0, l) })
      std.staff.forEach(r => { if (!s.staff.some(x => x.id === r.id)) s.staff.push(r) })
      s.name = HC.SCEN_NAMES[k]
      s.kind = k
      st.scen[k] = s
      st.ws[k] = Object.assign(HC.makeWorksheet(), (o.ws && o.ws[k]) || {})
    }
    st.active = SCENS.includes(o.active) ? o.active : 'apartments'
    st.ref = SCENS.includes(o.ref) ? o.ref : 'apartments'
    st.baselines = o.baselines || {}
    const pl = o.plan
    if (pl && Array.isArray(pl.parties) && Array.isArray(pl.gifts) && Array.isArray(pl.buys) && Array.isArray(pl.deals)) st.plan = pl
    if (st.plan.gapFrom !== 'entered') st.plan.gapFrom = 'partners'
    if (typeof st.plan.promised !== 'boolean') st.plan.promised = !!(o.view && o.view.promised)
    if (st.plan.cap === undefined) st.plan.cap = 35
    if (Array.isArray(o.checklist)) st.checklist = o.checklist
    if (o.test) st.test = Object.assign(st.test, o.test)
    return st
  }
  function b64enc(str) {
    const bytes = new TextEncoder().encode(str)
    let bin = ''
    bytes.forEach(b => { bin += String.fromCharCode(b) })
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_')
  }
  function b64dec(b) {
    const bin = atob(b.replace(/-/g, '+').replace(/_/g, '/'))
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
  }
  function loadState() {
    try {
      const m = location.hash.match(/^#s=(.+)$/)
      if (m) {
        const st = normalize(JSON.parse(b64dec(m[1])))
        if (st) return { st, from: 'link' }
      }
    } catch (e) { /* ignore a bad link */ }
    try {
      const t = localStorage.getItem(KEY)
      if (t) {
        const st = normalize(JSON.parse(t))
        if (st) return { st, from: 'saved' }
      }
    } catch (e) { /* storage may be blocked */ }
    return { st: fresh(true), from: 'new' }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch (e) { /* storage may be blocked */ }
  }

  const loaded = loadState()
  let state = loaded.st
  let R = {}
  let tab = 'partners'
  let snapshot = null

  function toast(msg) {
    const t = $('#toast')
    t.textContent = msg
    clearTimeout(toast.h)
    toast.h = setTimeout(() => { t.textContent = '' }, 6000)
  }
  function takeSnapshot() {
    snapshot = JSON.stringify(state)
    $('#btn-undo').hidden = false
  }
  const active = () => state.scen[state.active]
  const ar = () => R[state.active]

  // With the default setting, committed funding is what signed partner deals cover, not a typed number.
  const EFF = {}
  const fromPartners = () => state.plan.gapFrom !== 'entered'
  function compute() {
    SCENS.forEach(k => {
      const s = state.scen[k]
      const r0 = HC.calc(s)
      EFF[k] = s
      R[k] = r0
      if (!fromPartners() || !r0.ok) return
      const c = HC.clone(s)
      c.inputs.F = { v: HP.calc(state.plan, r0).covered, st: 'local quote', src: 'Partner deals', dt: '' }
      EFF[k] = c
      R[k] = HC.calc(c)
    })
  }
  const effScen = () => EFF[state.active]
  const fLabel = () => fromPartners() ? (state.plan.promised ? 'Signed and promised partner deals' : 'Signed partner deals') : 'Committed funding, typed in Assumptions'

  // ---------- top strip and banner ----------
  function gapShort(r) {
    if (!r.ok) return 'Fix entries'
    if (r.gap === null) return 'Enter funding'
    return r.gap > 0 ? money(r.gap) : 'None'
  }
  function renderStrip() {
    const r = ar()
    const b = state.baselines[state.active]
    $$('.scen button').forEach(x => x.setAttribute('aria-selected', x.dataset.scen === state.active ? 'true' : 'false'))
    if (!r.ok) {
      $('#strip').innerHTML = '<div class="s"><b>Fix entries</b><span>Some entries are not valid numbers. See the red messages in Assumptions.</span></div>'
      return
    }
    const inc = r.complete ? '' : ' (known costs only)'
    const gapLabel = r.gap === null ? 'Committed funding not entered' : (r.gap > 0 ? 'Funding gap' + inc : (r.headroom > 0.5 ? 'Funding headroom ' + money(r.headroom) : 'Fully covered'))
    $('#strip').innerHTML =
      `<div class="s"><b>${money(r.K)}</b><span>Funding required${inc}${b ? delta(r.K - b.K) : ''}</span></div>` +
      `<div class="s"><b>${r.F === null ? 'Not entered' : money(r.F)}</b><span>${fLabel()}</span></div>` +
      `<div class="s"><b class="${r.gap > 0 ? 'bad' : (r.gap === null ? '' : 'good')}">${gapShort(r)}</b><span>${gapLabel}${b && r.gap !== null && b.gap !== null ? delta(r.gap - b.gap) : ''}</span></div>` +
      `<div class="s"><b>${num(r.avgFamilies)}</b><span>Average families housed, ${num(r.avgRes)} people</span></div>` +
      `<div class="s"><b>${money(r.perResMonthSpend, 0)}</b><span>Spending per resident month</span></div>` +
      `<div class="s"><b class="code">${esc(HP.planCode(active(), state.plan))}</b><span>Plan code</span></div>`
  }
  function renderBanner() {
    const r = ar()
    let h = ''
    if (!r.ok) {
      h += `<div class="b err"><b>${Object.keys(r.errors).length} entries need fixing.</b> Results are hidden until every entry is valid. Open Assumptions and look for the red messages.</div>`
    }
    if (r.demo.length) {
      h += '<div class="b demo"><b>Demonstration values are loaded in this scenario.</b> They are invented test numbers, not Las Vegas prices or staffing advice. Replace them before using any figure.</div>'
    }
    h += '<p class="muted small">No family information is collected. Entries stay in this browser unless you save a file or copy a share link. This tool does not estimate taxpayer savings.</p>'
    $('#banner').innerHTML = h
  }

  // ---------- results tab ----------
  function howtoHTML() {
    return '<b>How to use this</b><ol>' +
      '<li>Load the demonstration to see how it works, or start blank and enter your own numbers in Assumptions.</li>' +
      '<li>Set a source status on each number: local quote, published reference, planning assumption, or demonstration. A blank number means unknown, not zero.</li>' +
      '<li>Read the funding required and the gap here. Use the levers to see what changes when you balance things differently.</li>' +
      '<li>Compare apartments, motel rooms and prefab homes side by side in Compare housing.</li>' +
      '<li>In Partners, enter who puts in what and who gets business back. The flow map and the fair play rules show whether every partner and every family comes out ahead.</li></ol>'
  }

  function actionList(s, r) {
    const a = []
    if (!r.ok) {
      a.push({ t: `Fix ${Object.keys(r.errors).length} invalid entries`, why: 'Results are hidden until every entry is a valid number in range. Open Assumptions and look for the red messages.' })
      return a
    }
    if (r.unknown.length) {
      a.push({ t: `Fill in ${r.unknown.length} required lines that are still blank`, why: `Blank means unknown, not zero. Enter 0 on purpose where a cost does not apply. Until then every total is known costs only. First ones: ${r.unknown.slice(0, 5).map(u => u.label).join(', ')}.` })
    }
    if (r.gap === null) {
      a.push({ t: 'Enter committed funding', why: 'Count only money that is confirmed. Without it there is no funding gap.' })
    } else if (r.gap > 0) {
      a.push({ t: `Decide how to close the ${money(r.gap)} funding gap`, why: 'See Ways to close the gap below. Each option changes one thing and shows what else changes.' })
    } else {
      a.push({ t: `Committed funding covers the requirement with ${money(r.headroom)} to spare`, why: 'Confirm each committed amount in writing before relying on it.' })
    }
    const verify = r.items.filter(i => i.hasValue && i.amount > 0 && HC.STATUS_RANK[i.st] <= 2).sort((x, y) => y.amount - x.amount).slice(0, 3)
    if (verify.length) {
      a.push({ t: 'Get local quotes or published sources for the biggest unverified costs', why: verify.map(i => `${i.label} (${money(i.amount)}, ${HC.STATUS_LABEL[i.st]})`).join('. ') + '.' })
    }
    if (r.noStatus.length) {
      a.push({ t: `Set a source status on ${r.noStatus.length} values`, why: 'These have a number but no source status, so a reader cannot tell where they came from.' })
    }
    if (r.demo.length) {
      a.push({ t: 'Replace demonstration values with real ones', why: `${r.demo.length} values are invented test numbers.` })
    }
    const wsu = HC.wsUnknownCount(state.ws[state.active])
    if (wsu > 0) {
      a.push({ t: `Check ${wsu} of ${HC.WS_ITEMS.length} housing worksheet items for this scenario`, why: 'Cost alone does not decide between housing types. Availability, readiness, approvals, accessibility and fit are still Unknown. See Compare housing.' })
    }
    return a
  }

  function headHTML(r) {
    const b = state.baselines[state.active]
    const inc = r.complete ? '' : '<span class="tag verify">known costs only</span> '
    const gapCls = r.gap === null ? '' : (r.gap > 0 ? 'gapbad' : 'gapgood')
    const gapBig = r.gap === null ? 'Not entered' : (r.gap > 0 ? money(r.gap) : 'None')
    const gapSub = r.gap === null ? 'Enter committed funding to see the gap' : (r.gap > 0 ? 'Funding required minus committed funding' : `Headroom: ${money(r.headroom)}`)
    let h = '<div class="cards">'
    h += `<div class="card"><div class="lab">Funding required (K)</div><div class="big">${money(r.K)}</div><div class="sub">${inc}All cash to be raised for the period, one time and ongoing${b ? '<br>' + delta(r.K - b.K) : ''}</div></div>`
    h += `<div class="card"><div class="lab">Committed funding (F): ${esc(fLabel().toLowerCase())}</div><div class="big">${r.F === null ? 'Not entered' : money(r.F)}</div><div class="sub">Confirmed money only${r.requested !== null ? `<br>Possible, not counted: ${money(r.requested)}` : ''}</div></div>`
    h += `<div class="card ${gapCls}"><div class="lab">Funding gap</div><div class="big">${gapBig}</div><div class="sub">${gapSub}${b && r.gap !== null && b.gap !== null ? '<br>' + delta(r.gap - b.gap) : ''}</div></div>`
    h += `<div class="card"><div class="lab">Average families housed</div><div class="big">${num(r.avgFamilies)}</div><div class="sub">${num(r.avgRes)} people. ${r.cap.U} homes, ${num(r.cap.O)}% occupied, ${num(r.cap.M)} months. ${num(r.resMonths)} resident months, ${num(r.resDays, 0)} resident days.</div></div>`
    h += `<div class="card"><div class="lab">Spending per occupied resident month</div><div class="big">${money(r.perResMonthSpend, 2)}</div><div class="sub">Funding required per resident month: ${money(r.perResMonthFunding, 2)}</div></div>`
    h += `<div class="card"><div class="lab">Spending per resident day</div><div class="big">${money(r.perResDay, 2)}</div><div class="sub">Planned spending divided by resident days</div></div>`
    h += '</div>'

    h += '<div class="panel"><h2>Spending versus funding required</h2>'
    h += '<p class="muted small">Spending is money paid out. Funding required also covers cash that is held and may come back or go unspent.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Line</th><th class="num">Amount for the period</th><th>Note</th></tr></thead><tbody>'
    h += `<tr><td>Recurring operating costs (A)</td><td class="num">${money(r.A)}</td><td class="muted small">About ${money(r.monthlyOperating)} per month on average</td></tr>`
    h += `<tr><td>Startup and capital, one time (S)</td><td class="num">${money(r.S)}</td><td class="muted small">Kept apart from ongoing cost. A short period is not a lifecycle cost.</td></tr>`
    h += `<tr><td>Expected repairs paid from the reserve (X)</td><td class="num">${money(r.X)}</td><td></td></tr>`
    h += `<tr class="total"><td>Planned spending (E)</td><td class="num">${money(r.E)}</td><td></td></tr>`
    h += `<tr class="sub"><td>+ Refundable deposits held (H)</td><td class="num">${money(r.H)}</td><td class="small">Cash held, not spent</td></tr>`
    h += `<tr class="sub"><td>+ Unspent repair reserve at the end</td><td class="num">${money(r.unspentReserve)}</td><td class="small">Opening reserve ${money(r.R)} minus repairs ${money(r.X)}</td></tr>`
    h += `<tr class="sub"><td>+ Contingency allowance (C)</td><td class="num">${money(r.C)}</td><td class="small">${num(r.T)}% of planned spending, held for uncertainty</td></tr>`
    h += `<tr class="total"><td>Funding required (K)</td><td class="num">${money(r.K)}</td><td class="small">${r.G > 0 ? `Includes ${money(r.G)} of extra repair funding because the opening reserve is smaller than expected repairs` : ''}</td></tr>`
    h += '</tbody></table></div>'
    h += `<p class="small muted">Cash needed at the start (startup, deposits and opening reserve): <b>${money(r.upfront)}</b></p>`
    h += '</div>'
    return h
  }

  function actionsHTML(s, r) {
    const a = actionList(s, r)
    return '<div class="panel"><h2>What to do next, in order</h2><ol class="actions">' +
      a.map(x => `<li><b>${esc(x.t)}</b><span class="why">${esc(x.why)}</span></li>`).join('') + '</ol></div>'
  }

  function closeHTML(s, r) {
    const opts = HC.closeGap(effScen())
    if (r.gap === null || r.gap <= 0) {
      return '<div class="panel"><h2>Ways to close the funding gap</h2><p class="muted">There is no funding gap in this scenario right now.</p></div>'
    }
    let h = '<div class="panel"><h2>Ways to close the funding gap</h2>'
    h += `<p class="muted small">Gap to close: ${money(r.gap)}${r.complete ? '' : ' or more, because required lines are still blank'}. Each option changes one thing and holds everything else. These are options with trade-offs, not recommendations.</p>`
    opts.forEach(o => {
      if (o.id === 'fund') {
        let extra = ''
        if (r.requested !== null) extra = ` You entered ${money(r.requested)} as possible funding. If all of it were confirmed the gap would be ${money(Math.max(0, r.gap - r.requested))}.`
        h += `<div class="opt"><b>Raise committed funding by ${money(o.amount)}</b>Nothing else changes. It must be confirmed money, not requests.${extra}</div>`
      } else if (o.id === 'rent') {
        h += o.reachable
          ? `<div class="opt"><b>Lower rent per home from ${money(o.from)} to ${money(o.to, 2)} a month (${num((1 - o.to / o.from) * 100)}% lower)</b>Residents housed and staffing stay the same. It needs owners to agree to the lower rent.</div>`
          : '<div class="opt"><b>Lower rent per home</b>Does not close the gap on its own, even at $0 rent.</div>'
      } else if (o.id === 'units') {
        h += o.reachable
          ? `<div class="opt"><b>Lease ${o.to} homes instead of ${o.from}</b>Fewer families are housed. Average people housed falls from ${num(o.residentsFrom)} to ${num(o.residentsTo)}. Staffing is held the same, so check whether that coverage still makes sense.</div>`
          : '<div class="opt"><b>Lease fewer homes</b>Does not close the gap on its own, even at one home. Staffing and startup costs stay.</div>'
      } else if (o.id === 'donated') {
        h += o.reachable
          ? `<div class="opt"><b>Raise donated meals from ${num(o.from)}% to ${num(o.to)}%</b>Residents get the same number of meals. It needs a food supply that is confirmed. Food rescue is a possible source, not a committed delivery, and storage and handling still cost money.</div>`
          : '<div class="opt"><b>Raise donated meals</b>Does not close the gap on its own, even at 100% donated.</div>'
      } else if (o.id === 'staff') {
        h += o.reachable
          ? `<div class="opt"><b>Cut all staff hours to ${num(o.scale * 100)}% of now (${num(o.from, 2)} FTE down to ${num(o.to, 2)} FTE)</b>Residents get less support. Staffing coverage is a choice to make with the operator.</div>`
          : '<div class="opt"><b>Cut staff hours</b>Does not close the gap on its own, even with no staff.</div>'
      }
    })
    h += '</div>'
    return h
  }

  function costsHTML(r) {
    const items = r.spendItems.filter(i => i.amount > 0.005)
    let h = '<div class="panel"><h2>Largest costs in planned spending</h2>'
    if (!items.length) return h + '<p class="muted">No costs entered yet.</p></div>'
    h += '<div class="tablewrap"><table><thead><tr><th>Cost</th><th class="num">Amount for the period</th><th class="num">Share of spending</th><th></th><th>Source status</th></tr></thead><tbody>'
    items.slice(0, 12).forEach(i => {
      const share = r.E > 0 ? i.amount / r.E * 100 : 0
      h += `<tr><td>${esc(i.label)}</td><td class="num">${money(i.amount)}</td><td class="num">${num(share)}%</td><td><div class="bar"><i style="width:${Math.min(100, share)}%"></i></div></td><td>${statusTag(i.st)}</td></tr>`
    })
    h += '</tbody></table></div>'
    h += `<p class="small muted">Held but not spent: refundable deposits ${money(r.H)}, unspent repair reserve ${money(r.unspentReserve)}, contingency ${money(r.C)}.</p></div>`
    return h
  }
  function statusTag(st) {
    const cls = HC.STATUS_RANK[st] <= 2 ? (st === 'demonstration' ? 'tag demo' : 'tag verify') : 'tag'
    return `<span class="${cls}">${esc(HC.STATUS_LABEL[st] || st)}</span>`
  }

  function sensHTML(s, r) {
    const rows = HC.sensitivity(s).slice(0, 8)
    let h = '<div class="panel"><h2>What moves the funding requirement most</h2>'
    h += '<p class="muted small">Each row nudges one number 10 percent up and 10 percent down and holds everything else. Rows tagged Verify first are large and not yet backed by a local quote or published source. Check those before you rely on the total.</p>'
    if (!rows.length) return h + '<p class="muted">Enter some numbers first.</p></div>'
    h += '<div class="tablewrap"><table><thead><tr><th>Number</th><th class="num">Now</th><th class="num">If 10% higher</th><th class="num">If 10% lower</th><th>Source status</th><th></th></tr></thead><tbody>'
    rows.forEach((x, i) => {
      const verify = i < 5 && HC.STATUS_RANK[x.st] <= 2
      h += `<tr><td>${esc(x.label)}</td><td class="num">${num(x.value, 2)}</td><td class="num">${x.up >= 0 ? '+' : '-'}${money(Math.abs(x.up))}</td><td class="num">${x.down >= 0 ? '+' : '-'}${money(Math.abs(x.down))}</td><td>${statusTag(x.st)}</td><td>${verify ? '<span class="tag verify">Verify first</span>' : ''}</td></tr>`
    })
    h += '</tbody></table></div></div>'
    return h
  }

  function missingHTML(r) {
    let h = '<div class="panel"><h2>Missing inputs and demonstration-only values</h2>'
    if (r.unknown.length) {
      h += `<h3>Required lines still blank (${r.unknown.length})</h3><p class="small muted">These are unknown, not zero. Totals leave them out.</p><ul>` + r.unknown.map(u => `<li>${esc(u.label)}</li>`).join('') + '</ul>'
    } else {
      h += '<p>No required lines are blank.</p>'
    }
    if (r.demo.length) {
      h += `<h3>Demonstration values (${r.demo.length})</h3><p class="small muted">Invented test numbers. They are not prices.</p><ul>` + r.demo.map(u => `<li>${esc(u.label)}</li>`).join('') + '</ul>'
    }
    if (r.noStatus.length) {
      h += `<h3>Values with no source status (${r.noStatus.length})</h3><ul>` + r.noStatus.map(u => `<li>${esc(u.label)}</li>`).join('') + '</ul>'
    }
    if (r.notEntered.length) {
      h += `<h3>Optional lines not entered (${r.notEntered.length})</h3><ul>` + r.notEntered.map(u => `<li>${esc(u.label)}</li>`).join('') + '</ul>'
    }
    return h + '</div>'
  }

  function renderResultsOutputs() {
    const r = ar(), s = active()
    if (!r.ok) {
      $('#r-head').innerHTML = ''
      $('#r-actions').innerHTML = actionsHTML(s, r)
      $('#r-close').innerHTML = ''
      $('#r-costs').innerHTML = ''
      $('#r-sens').innerHTML = ''
      $('#r-missing').innerHTML = ''
      return
    }
    $('#r-head').innerHTML = headHTML(r)
    $('#r-actions').innerHTML = actionsHTML(s, r)
    $('#r-close').innerHTML = closeHTML(s, r)
    $('#r-costs').innerHTML = costsHTML(r)
    $('#r-sens').innerHTML = sensHTML(s, r)
    $('#r-missing').innerHTML = missingHTML(r)
  }

  const LEVERS = [
    { key: 'in:U', label: 'Homes leased', min: 1, max: v => Math.max(50, v * 2), step: 1, fmt: v => num(v, 0) },
    { key: 'in:O', label: 'Average occupancy', min: 0, max: () => 100, step: 1, fmt: v => num(v, 0) + '%' },
    { key: 'line:rent', label: 'Rent per home per month', min: 0, max: v => Math.max(3000, v * 2), step: 10, fmt: v => money(v) },
    { key: 'in:donatedShare', label: 'Share of meals donated', min: 0, max: () => 100, step: 1, fmt: v => num(v, 0) + '%' },
    { key: 'in:M', label: 'Duration in months', min: 1, max: v => Math.max(36, v * 2), step: 1, fmt: v => num(v, 0) }
  ]
  function renderLevers() {
    const s = active()
    const b = state.baselines[state.active]
    let h = '<div class="panel"><h2>Balance the numbers</h2>'
    h += '<p class="muted small">Move one lever at a time. Results and the bar at the top change right away. Each lever edits only its own assumption.</p>'
    LEVERS.forEach(L => {
      const rv = HC.read(HC.getV(s, L.key))
      if (rv.k !== 'ok') {
        h += `<div class="lever"><label>${L.label}</label><span class="muted small">Enter this in Assumptions first</span><output></output></div>`
        return
      }
      const mx = Math.max(L.max(rv.n), rv.n)
      h += `<div class="lever"><label for="lv-${L.key}">${L.label}</label><input type="range" id="lv-${L.key}" data-lever="${L.key}" min="${L.min}" max="${mx}" step="${L.step}" value="${rv.n}"><output id="out-${L.key}">${L.fmt(rv.n)}</output></div>`
    })
    h += '<div style="margin-top:10px">'
    h += '<button type="button" data-act="pin">Pin the current numbers as a baseline</button> '
    if (b) h += `<button type="button" data-act="unpin">Clear baseline</button> <span class="small muted">Baseline: funding required ${money(b.K)}, gap ${b.gap === null ? 'not entered' : money(b.gap)}. Changes are shown against it.</span>`
    else h += '<span class="small muted">Pin first, then change levers, to see the difference from where you started.</span>'
    h += '</div></div>'
    $('#r-levers').innerHTML = h
  }

  function renderResults() {
    $('#howto').innerHTML = howtoHTML()
    renderLevers()
    renderResultsOutputs()
  }

  // ---------- assumptions tab ----------
  function statusSelect(key, st) {
    return `<select data-key="${esc(key)}" data-f="st" aria-label="Source status">` +
      HC.STATUSES.map(x => `<option value="${x}"${x === st ? ' selected' : ''}>${HC.STATUS_LABEL[x]}</option>`).join('') + '</select>'
  }
  function srcCells(key, o) {
    return `<td>${statusSelect(key, o.st)}</td>` +
      `<td><input type="text" class="note" data-key="${esc(key)}" data-f="src" value="${esc(o.src)}" placeholder="Quote, link or note" aria-label="Source link or note"></td>` +
      `<td><input type="date" data-key="${esc(key)}" data-f="dt" value="${esc(o.dt)}" aria-label="Date of source"></td>`
  }
  const SRC_HEAD = '<th>Source status</th><th>Source link or note</th><th>Date</th>'

  function inputRow(s, key, amtKey) {
    const m = HC.INPUT_META[key.split(':')[1]]
    const o = HC.metaObj(s, key)
    const opt = m.req === false ? ' <span class="muted small">(optional)</span>' : ''
    return `<tr><td>${esc(m.label)}${opt}</td><td class="muted small">${esc(m.unit)}</td>` +
      `<td><input type="text" inputmode="decimal" class="v" data-key="${key}" data-f="v" value="${esc(dispVal(o.v))}" aria-label="${esc(m.label)}"><span class="err" data-err="${key}"></span></td>` +
      `<td>${amtKey ? `<span class="calcval" data-amt="${amtKey}"></span>` : ''}</td>${srcCells(key, o)}</tr>`
  }
  function lineRow(l) {
    const key = 'line:' + l.id
    const lab = l.custom
      ? `<input type="text" class="lab" data-key="${key}" data-f="label" value="${esc(l.label)}" aria-label="Line name"> <button type="button" class="linkish" data-act="rmline" data-id="${esc(l.id)}">Remove</button>`
      : esc(l.label) + (l.req ? '' : ' <span class="muted small">(optional)</span>')
    const basis = `<select data-key="${key}" data-f="basis" aria-label="Basis">` + Object.keys(HC.BASES).map(b => `<option value="${b}"${b === l.basis ? ' selected' : ''}>${HC.BASES[b]}</option>`).join('') + '</select>'
    return `<tr><td>${lab}</td><td>${basis}</td>` +
      `<td><input type="text" inputmode="decimal" class="v" data-key="${key}" data-f="v" value="${esc(dispVal(l.v))}" aria-label="${esc(l.label)}"><span class="err" data-err="${key}"></span></td>` +
      `<td><span class="calcval" data-amt="${key}"></span></td>${srcCells(key, l)}</tr>`
  }
  function lineSection(s, title, groups, addGroup, note) {
    const lines = s.lines.filter(l => groups.includes(l.group))
    let h = `<div class="panel"><h2>${title}</h2>${note ? `<p class="muted small">${note}</p>` : ''}<div class="tablewrap"><table><thead><tr><th>Cost</th><th>Basis</th><th>Value in dollars</th><th>Amount for the period</th>${SRC_HEAD}</tr></thead><tbody>`
    h += lines.map(lineRow).join('')
    h += '</tbody></table></div>'
    if (addGroup) h += `<div class="addrow"><button type="button" data-act="addline" data-group="${addGroup}">Add a cost line</button></div>`
    return h + '</div>'
  }
  function staffRow(r) {
    const key = 'staff:' + r.id
    const role = r.custom
      ? `<input type="text" class="lab" data-key="${key}" data-f="role" value="${esc(r.role)}" aria-label="Role"> <button type="button" class="linkish" data-act="rmstaff" data-id="${esc(r.id)}">Remove</button>`
      : esc(r.role)
    const f = (fld, label) => `<td><input type="text" inputmode="decimal" class="v" data-key="${key}:${fld}" data-f="v" value="${esc(dispVal(r[fld]))}" aria-label="${esc(r.role + ' ' + label)}"><span class="err" data-err="${key}:${fld}"></span></td>`
    return `<tr><td>${role}</td>${f('fte', 'FTE')}${f('salary', 'annual salary')}${f('burden', 'payroll burden percent')}<td><span class="calcval" data-amt="${key}"></span></td>${srcCells(key, r)}</tr>`
  }

  function renderAssume() {
    const s = active()
    let h = `<p class="muted">Editing: <b>${esc(s.name)}</b>. White boxes are yours to edit. Gray boxes are calculated. Blank means unknown, not zero. Enter 0 on purpose where a cost truly does not apply, and say why in the note.</p>`

    h += '<div class="panel"><h2>Capacity and duration</h2><div class="tablewrap"><table><thead><tr><th>Input</th><th>Unit</th><th>Value</th><th>Result</th>' + SRC_HEAD + '</tr></thead><tbody>'
    h += inputRow(s, 'in:U') + inputRow(s, 'in:P') + inputRow(s, 'in:O') + inputRow(s, 'in:M')
    h += '<tr><td>Planning days (D)</td><td class="muted small">days, 365 x months / 12, an approximation</td><td></td><td><span class="calcval" data-amt="D"></span></td><td colspan="3"></td></tr>'
    h += '<tr><td>Average families housed</td><td class="muted small">homes x occupancy</td><td></td><td><span class="calcval" data-amt="avgFamilies"></span></td><td colspan="3"></td></tr>'
    h += '<tr><td>Average people housed</td><td class="muted small">homes x people per family x occupancy</td><td></td><td><span class="calcval" data-amt="avgRes"></span></td><td colspan="3"></td></tr>'
    h += '<tr><td>Resident months</td><td class="muted small">average residents x months</td><td></td><td><span class="calcval" data-amt="resMonths"></span></td><td colspan="3"></td></tr>'
    h += '<tr><td>Resident days</td><td class="muted small">average residents x planning days</td><td></td><td><span class="calcval" data-amt="resDays"></span></td><td colspan="3"></td></tr>'
    h += '</tbody></table></div></div>'

    h += lineSection(s, 'Housing and other recurring costs', ['housing', 'other'], 'other', 'Rent applies to every leased unit, including empty ones. Fixed costs do not shrink with occupancy. If there is no rent, enter 0 on purpose and say why in the note.')
    h += lineSection(s, 'Startup and capital, one time', ['startup'], 'startup', s.kind === 'prefab' ? 'Prefab homes need land, delivery, site work, foundations, utility connections and approvals. None of these is assumed to be zero. Keep any recurring land lease or financing cost above, and never count the same financing principal as a purchase too. If the land is provided, enter 0 on purpose.' : 'For owned or prefab options, add purchase, delivery, site work, land, foundations, utility connections and approvals as separate lines.')
    h += lineSection(s, 'Refundable deposits (cash held)', ['deposit'], null, 'Held, not spent. They count toward funding required but not toward planned spending.')

    h += '<div class="panel"><h2>Staffing</h2><p class="muted small">Staffing is an explicit assumption. It does not rise or fall with occupancy. Food handling labor goes here, not in meal cost.</p><div class="tablewrap"><table><thead><tr><th>Role</th><th>Full-time equivalents</th><th>Annual salary in dollars</th><th>Payroll burden in percent</th><th>Amount for the period</th>' + SRC_HEAD + '</tr></thead><tbody>'
    h += s.staff.map(staffRow).join('')
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="addstaff">Add a staff role</button></div></div>'

    h += '<div class="panel"><h2>Meals</h2><div class="tablewrap"><table><thead><tr><th>Input</th><th>Unit</th><th>Value</th><th>Amount for the period</th>' + SRC_HEAD + '</tr></thead><tbody>'
    h += inputRow(s, 'in:mealsPerDay') + inputRow(s, 'in:donatedShare') + inputRow(s, 'in:costPerMeal', 'mealCost') + inputRow(s, 'in:supplementsPerDay', 'supplements') + inputRow(s, 'in:foodLogisticsMonthly', 'logistics')
    h += '<tr><td>Meals required</td><td class="muted small">resident days x meals per day</td><td></td><td><span class="calcval" data-amt="mealsRequired"></span></td><td colspan="3"></td></tr>'
    h += '<tr><td>Meals purchased</td><td class="muted small">meals required x (1 - donated share)</td><td></td><td><span class="calcval" data-amt="purchasedMeals"></span></td><td colspan="3"></td></tr>'
    h += '</tbody></table></div><p class="small muted">A donated meal is not a guaranteed delivery. Storage, transport and handling still cost money.</p></div>'

    h += lineSection(s, 'Family services and counseling', ['family'], 'family', 'Childcare, school transport and outside counseling, per family housed. Counseling of every kind is free to families and never a condition of housing or of staying housed. Counseling staff are in Staffing.')
    h += lineSection(s, 'Housing continuity', ['transition'], null, 'A funding period is not a deadline for residents to lose housing. Enter what it takes to keep residents housed or moved safely when the period ends.')

    h += '<div class="panel"><h2>Repairs, contingency and funding</h2><div class="tablewrap"><table><thead><tr><th>Input</th><th>Unit</th><th>Value</th><th>Result</th>' + SRC_HEAD + '</tr></thead><tbody>'
    h += inputRow(s, 'in:X', 'X') + inputRow(s, 'in:R', 'R') + inputRow(s, 'in:T', 'C')
    h += fromPartners()
      ? `<tr><td>Committed funding</td><td class="muted small">dollars for the period</td><td></td><td><span class="calcval">${money(ar().F)}</span></td><td colspan="3" class="small muted">Set by ${fLabel().toLowerCase()} in Partners. To type it here instead, change the Funding gap setting in Partners.</td></tr>`
      : inputRow(s, 'in:F')
    h += inputRow(s, 'in:requested')
    h += '</tbody></table></div><p class="small muted">A repair reserve lowers some risk. It does not mean zero landlord risk, instant repayment, or zero downtime. Keep possible funding out of committed funding.</p></div>'

    $('#tab-assume').innerHTML = h
    refreshAssume()
  }

  const AMT_NUM = { D: 1, avgRes: 1, avgFamilies: 1, resMonths: 1, resDays: 0, mealsRequired: 0, purchasedMeals: 0 }
  function refreshAssume() {
    const r = ar()
    $$('#tab-assume [data-amt]').forEach(el => {
      const k = el.dataset.amt
      const v = k in r.amounts ? r.amounts[k] : r[k]
      el.textContent = (k in AMT_NUM) ? num(v, AMT_NUM[k]) : money(v)
    })
    $$('#tab-assume [data-err]').forEach(el => {
      const m = r.errors[el.dataset.err] || ''
      el.textContent = m
      const inp = el.parentNode.querySelector('input[data-f="v"]')
      if (inp) inp.classList.toggle('bad', !!m)
    })
  }

  // ---------- compare tab ----------
  function cmpRows() {
    const rs = SCENS.map(k => R[k])
    const ref = R[state.ref]
    const cell = (r, fn) => r.ok ? fn(r) : 'n/a'
    const diff = (r, k) => {
      if (!r.ok || !ref.ok || r === ref || r[k] === null || ref[k] === null) return ''
      const d = r[k] - ref[k]
      return Math.abs(d) < 0.5 ? '' : ` <span class="small muted">(${d > 0 ? '+' : '-'}${money(Math.abs(d))})</span>`
    }
    const rows = [
      ['Homes leased', rs.map(r => cell(r, x => num(x.cap.U, 0)))],
      ['Average occupancy', rs.map(r => cell(r, x => num(x.cap.O, 0) + '%'))],
      ['Average families housed', rs.map(r => cell(r, x => num(x.avgFamilies)))],
      ['Average people housed', rs.map(r => cell(r, x => num(x.avgRes)))],
      ['Recurring operating costs (A)', rs.map(r => cell(r, x => money(x.A) + diff(r, 'A')))],
      ['Startup and capital, one time (S)', rs.map(r => cell(r, x => money(x.S) + diff(r, 'S')))],
      ['Expected repairs from the reserve (X)', rs.map(r => cell(r, x => money(x.X)))],
      ['Planned spending (E)', rs.map(r => cell(r, x => money(x.E) + diff(r, 'E'))), true],
      ['Cash held: deposits, unspent reserve, contingency', rs.map(r => cell(r, x => money(x.H + x.unspentReserve + x.C)))],
      ['Funding required (K)', rs.map(r => cell(r, x => money(x.K) + diff(r, 'K'))), true],
      ['Committed funding (F): ' + fLabel().toLowerCase(), rs.map(r => cell(r, x => x.F === null ? 'Not entered' : money(x.F)))],
      ['Funding gap', rs.map(r => cell(r, x => x.gap === null ? 'Unknown' : (x.gap > 0 ? money(x.gap) : 'None'))), true],
      ['Spending per occupied resident month', rs.map(r => cell(r, x => money(x.perResMonthSpend, 2)))],
      ['Spending per resident day', rs.map(r => cell(r, x => money(x.perResDay, 2)))],
      ['Funding required per occupied resident month', rs.map(r => cell(r, x => money(x.perResMonthFunding, 2)))],
      ['Budget status', rs.map(r => !r.ok ? 'Entries need fixing' : (r.complete ? 'All required lines entered' : `Incomplete: ${r.unknown.length} required lines blank`))],
      ['Demonstration values', rs.map(r => r.demo.length ? `Yes, ${r.demo.length} values` : 'None')],
      ['Housing worksheet items still unknown', rs.map((r, i) => `${HC.wsUnknownCount(state.ws[SCENS[i]])} of ${HC.WS_ITEMS.length}`)],
      ['Ready to recommend?', rs.map((r, i) => {
        const u = HC.wsUnknownCount(state.ws[SCENS[i]])
        if (!r.ok || !r.complete || u > 0) return 'Not yet. Budget or worksheet is incomplete.'
        return 'Data is complete. Decide with partners.'
      })]
    ]
    return rows
  }
  function renderCompareTop() {
    let h = '<div class="panel"><h2>Side by side, same duration and stated assumptions</h2>'
    h += '<p class="muted small">Differences in units, occupancy, services and staffing are shown, not hidden. No winner is picked, because launch speed, readiness and sanitation depend on actual sites that must be checked first.</p>'
    h += `<p class="small">Show differences against: <select id="refsel" aria-label="Compare against">${SCENS.map(k => `<option value="${k}"${k === state.ref ? ' selected' : ''}>${HC.SCEN_NAMES[k]}</option>`).join('')}</select></p>`
    h += '<div class="tablewrap"><table><thead><tr><th></th>' + SCENS.map(k => `<th>${HC.SCEN_NAMES[k]}</th>`).join('') + '</tr></thead><tbody>'
    cmpRows().forEach(r => {
      h += `<tr${r[2] ? ' class="total"' : ''}><td>${esc(r[0])}</td>` + r[1].map(c => `<td>${c}</td>`).join('') + '</tr>'
    })
    h += '</tbody></table></div></div>'
    $('#cmp-top').innerHTML = h
  }
  function renderCompare() {
    let h = '<div id="cmp-top"></div>'
    h += '<div class="panel"><h2>Housing worksheet</h2><p class="muted small">Everything starts as Unknown. Change an item only after it has been checked, and note how and when in the box. This is a checklist of facts, not a score.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Check</th>' + SCENS.map(k => `<th>${HC.SCEN_NAMES[k]}</th>`).join('') + '</tr></thead><tbody>'
    HC.WS_ITEMS.forEach(it => {
      h += `<tr><td>${esc(it.label)}</td>` + SCENS.map(k => {
        const w = state.ws[k][it.id]
        return `<td><select data-ws="${k}:${it.id}" data-f="v" aria-label="${esc(it.label + ', ' + HC.SCEN_NAMES[k])}">` +
          Object.keys(HC.WS_VALUES).map(v => `<option value="${v}"${v === w.v ? ' selected' : ''}>${HC.WS_VALUES[v]}</option>`).join('') +
          `</select><br><input type="text" class="note" data-ws="${k}:${it.id}" data-f="note" value="${esc(w.note)}" placeholder="Source and date" aria-label="Note"></td>`
      }).join('') + '</tr>'
    })
    h += '</tbody></table></div></div>'
    $('#tab-compare').innerHTML = h
    renderCompareTop()
  }

  // ---------- sources tab ----------
  function renderSources() {
    const src = [
      ['Community Preventive Services Task Force', 'Review of 26 studies supports permanent supportive housing with Housing First for people experiencing homelessness who have disabling conditions.', 'It supports the service model. It does not support a particular unit count, inspection schedule, or guaranteed result for this pilot.', 'https://thecommunityguide.cdc.gov/pages/tffrs-social-determinants-health-housing-first-programs.html'],
      ['Urban Institute, Denver Supportive Housing evaluation', 'Randomized trial reported 27 percent fewer jail days. Cost offsets covered about half of the program\'s annual cost.', 'The difference in emergency medical service use was not statistically significant. Not a prediction for Las Vegas. Reduced demand is not the same as cash available to fund a pilot.', 'https://www.urban.org/policy-centers/metropolitan-housing-and-communities-policy-center/projects/denver-supportive-housing-social-impact-bond-initiative/what-we-learned-evaluation'],
      ['Three Square, Food Rescue and Distribution', 'Documents rescue of prepared, unserved resort food.', 'Not a committed delivery, guaranteed daily meals, or zero logistics and staffing cost. Availability for a new pilot needs confirmation.', 'https://www.threesquare.org/learn/programs/food-rescue-distribution'],
      ['Canadian Housing First Toolkit, Working with Landlords', 'Operating guidance on landlord contact, repairs, mitigation funds, support and tenant rights.', 'Not a substitute for local legal requirements.', 'https://housingfirsttoolkit.ca/implement/supplemental-resources/working-with-landlords/'],
      ['City of Las Vegas, Data on the Cost of Homelessness, September 18, 2019', 'A historical estimate of about $39,510 a year. The community estimate includes public and private spending.', 'Not today\'s avoidable government cost per person. It is not entered anywhere in this calculator.', 'https://www.lasvegasnevada.gov/News/Blog/Detail/data-on-the-cost-of-homelessness'],
      ['MGM Resorts, 2024 Corporate Responsibility Report, printed page 11', 'Separates five million donated meals from 2.2 million rescued through the prepared-food method.', 'Do not describe all five million as rescued banquet meals.', 'https://filecache.investorroom.com/mr5ir_mgmresorts/653/download/2024-corporate-responsibility-report.pdf'],
      ['FDA, Key Steps for Donating Food', 'Relevant to budgeting transport, safe storage, trained handling, labeling and recordkeeping.', 'Guidance, not a quote. Local health rules still apply.', 'https://www.fda.gov/food/retail-food-industryregulatory-assistance-training/key-steps-donating-food-retail-food-establishments']
    ]
    let h = '<div class="panel"><h2>Starting references</h2><p class="muted small">These are starting references, not current local price inputs.</p><div class="tablewrap"><table><thead><tr><th>Source</th><th>What it reports</th><th>What it does not show</th></tr></thead><tbody>'
    src.forEach(x => {
      h += `<tr><td><a href="${esc(x[3])}" target="_blank" rel="noopener">${esc(x[0])}</a></td><td>${esc(x[1])}</td><td>${esc(x[2])}</td></tr>`
    })
    h += '</tbody></table></div></div>'

    h += '<div class="panel"><h2>Open questions</h2><ul>' +
      '<li>No operator, property, funding source or food partnership has been secured. Nothing here claims otherwise.</li>' +
      '<li>Local quotes are needed for rent, deposits, utilities, insurance, furnishings, and repair costs in each housing type.</li>' +
      '<li>Figures from the original proposal for jail, ambulance, UMC, high-utilizer and Courtyard costs still need traceable, dated sources. Charges, payments, avoidable costs and broad social costs must be kept apart.</li>' +
      '<li>A room and meals do not mean emergency calls stop right away. The calculator makes no such assumption.</li>' +
      '<li>Eligibility and the support needed need local review. Families need homes with enough bedrooms, childcare and school stability. Families needing intensive clinical care may need added services.</li>' +
      '<li>No partner deal in the demonstration is real. Every partner, amount and contract there is invented.</li>' +
      '<li>Lease terms, tenant rights and landlord agreements need review under local law. This tool writes no legal clauses.</li>' +
      '<li>Prefab homes need a real site, land, approvals and utilities. Apartments and motels are not assumed to launch fastest, and prefab is not assumed easier to sanitize. Compare actual sites.</li></ul></div>'

    h += '<div class="panel"><h2>Design rules this tool follows</h2><ul>' +
      '<li>Housing First with ongoing support is the direction. Treatment or sobriety is never a condition of housing.</li>' +
      '<li>Counseling of every kind, drug and alcohol, mental health, family, money and jobs, is offered free. It never costs a family anything and is never required to get or keep housing.</li>' +
      '<li>Partner business counts only as real contracts, orders or bookings. Estimated savings are never counted as business won.</li>' +
      '<li>Residents keep tenant rights. Staff help residents complete required paperwork. The tool does not promise to remove leases, consent or eligibility records.</li>' +
      '<li>A 12-month funding period is not a deadline for residents to lose housing. Housing continuity has its own cost line.</li>' +
      '<li>A repair reserve lowers some risk. It does not give zero risk, instant repayment, or zero downtime.</li>' +
      '<li>The tool holds aggregate planning numbers only. No names, medical records, criminal histories or other personal information.</li>' +
      '<li>Helping people get food and a safe, stable place to live is the goal. The cost figures describe what the pilot needs. They are not the reason it matters.</li></ul></div>'

    h += '<div class="panel"><h2>Left out on purpose</h2><p>There is no taxpayer savings figure. Subtracting a housing cost from $39,510 would be a false claim. A later service-offset module would need a matching population, a comparison period, sourced service-use estimates, avoidable unit costs, no double counting of overlapping services, and a clear line between reduced demand and cash a specific budget holder can recover. Denver\'s percentage reductions are not used as a prediction.</p></div>'
    $('#tab-sources').innerHTML = h
  }

  // ---------- checklist tab ----------
  function renderCheck() {
    let h = '<div class="panel"><h2>Operator checklist</h2><p class="muted small">Name who is responsible, set where each item stands, and note the evidence. Nothing is confirmed until you say so. This list holds no family information.</p><div class="tablewrap"><table><thead><tr><th>Area</th><th>Item</th><th>Responsible</th><th>Status</th><th>Evidence needed or seen</th><th></th></tr></thead><tbody>'
    state.checklist.forEach(c => {
      const st = ['Not started', 'In progress', 'Confirmed']
      h += `<tr><td>${esc(c.area)}</td><td>${esc(c.item)}</td>` +
        `<td><input type="text" data-ck="${esc(c.id)}" data-f="who" value="${esc(c.who)}" aria-label="Responsible"></td>` +
        `<td><select data-ck="${esc(c.id)}" data-f="status" aria-label="Status">${st.map(x => `<option${x === c.status ? ' selected' : ''}>${x}</option>`).join('')}</select></td>` +
        `<td><input type="text" class="note" data-ck="${esc(c.id)}" data-f="evidence" value="${esc(c.evidence)}" aria-label="Evidence"></td>` +
        `<td><button type="button" class="linkish" data-act="rmck" data-id="${esc(c.id)}">Remove</button></td></tr>`
    })
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="addck">Add an item</button></div></div>'

    const t = state.test
    h += '<div class="panel"><h2>Test with one person outside the course</h2>'
    h += '<p class="muted small">Ask them to: load the demonstration, change the rent, explain the difference between spending and funding required, find the funding gap, and point to an assumption that is not verified. Write down what they actually do. This is a usability test only. It is not a clinical, legal or operational check. Do not record resident information. These notes are saved in this browser and in a saved file, never in a share link.</p>'
    const f = (k, label, area) => `<p><label>${label}<br>${area ? `<textarea data-test="${k}">${esc(t[k])}</textarea>` : `<input type="text" data-test="${k}" value="${esc(t[k])}">`}</label></p>`
    h += f('who', 'Who they are (role, not a full name needed)') + f('date', 'Date') + f('did', 'What they did', true) + f('hesitated', 'Where they hesitated', true) + f('comments', 'What they said', true) + f('change', 'What I changed because of it', true)
    h += '</div>'
    $('#tab-check').innerHTML = h
  }

  // ---------- math checks tab ----------
  function renderMath() {
    const res = window.HCChecks.run()
    const fails = res.filter(x => !x.pass).length
    let h = `<div class="panel"><h2>Math checks</h2><p>${fails === 0 ? '<span class="pass">All ' + res.length + ' checks passed.</span>' : `<span class="fail">${fails} of ${res.length} checks failed.</span>`} These run the required test cases against the same calculation code used on this page, including the invented demonstration fixture.</p>`
    h += '<div class="tablewrap"><table><thead><tr><th>Check</th><th>Result</th><th>Value seen</th></tr></thead><tbody>'
    res.forEach(x => {
      h += `<tr><td>${esc(x.name)}</td><td class="${x.pass ? 'pass' : 'fail'}">${x.pass ? 'Pass' : 'Fail'}</td><td class="muted small">${esc(x.detail)}</td></tr>`
    })
    h += '</tbody></table></div></div>'
    $('#tab-math').innerHTML = h
  }

  // ---------- partners tab ----------
  const KIND_COLOR = { cash: '#2f6fbf', inkind: '#2e8b57', buy: '#d9822b', deal: '#8a4fbf', gap: '#b42318' }
  const KIND_NAME = { cash: 'Cash to the families program', inkind: 'Goods or services to the families program', buy: 'Business the program buys from a partner', deal: 'Business one partner gives another', gap: 'Not covered yet' }
  let PR = null
  function pcalc() { PR = HP.calc(state.plan, ar()); return PR }
  function pname(id) { const q = state.plan.parties.find(x => x.id === id); return q ? q.name : 'Unknown partner' }
  function short(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '...' : t }
  function signed(n) { return (n > 0.5 ? '+' : (n < -0.5 ? '-' : '')) + money(Math.abs(n)) }
  function stateTag(q) {
    if (q.state === 'funder') return '<span class="tag">Public funder</span>'
    if (q.state === 'ahead') return '<span class="chip down">Ahead</span>'
    if (q.state === 'even') return '<span class="chip">Even</span>'
    return `<span class="chip up">Behind ${money(-q.net)}</span>`
  }

  function pHeadHTML(p, r) {
    const pct = p.K > 0 ? Math.min(100, (p.K - p.gap) / p.K * 100) : 0
    let h = ''
    if (p.win) h += '<div class="win"><b>Everyone wins.</b> Families are fully covered, every partner is ahead, even or a public funder, and every fair play rule passes. Sign, file each document, and write this plan code on each one.</div>'
    h += '<div class="cards">'
    h += `<div class="card"><div class="lab">Families housed</div><div class="big">${num(r.avgFamilies)}</div><div class="sub">Average, in ${num(r.cap.U, 0)} homes. ${num(r.avgRes)} people.</div></div>`
    h += `<div class="card ${p.gap > 0.5 ? 'gapbad' : 'gapgood'}"><div class="lab">Families covered</div><div class="big">${num(pct, 0)}%</div><div class="sub">${money(p.K - p.gap)} of ${money(p.K)} funding required. ${p.gap > 0.5 ? 'Gap ' + money(p.gap) : (p.surplus > 0.5 ? 'Surplus ' + money(p.surplus) + ' kept for families' : 'No gap')}</div><div class="bar"><i style="width:${pct}%"></i></div></div>`
    h += `<div class="card ${p.everyoneOk ? 'gapgood' : 'gapbad'}"><div class="lab">Partners ahead or even</div><div class="big">${p.ahead} of ${p.parties.length}</div><div class="sub">Public funders count as even. They give by mission.</div></div>`
    h += `<div class="card ${p.passCount === p.rules.length ? 'gapgood' : 'gapbad'}"><div class="lab">Fair play rules</div><div class="big">${p.passCount} of ${p.rules.length}</div><div class="sub">Plus 3 rules locked into the math</div></div>`
    h += `<div class="card"><div class="lab">Plan code</div><div class="big code">${esc(HP.planCode(active(), state.plan))}</div><div class="sub">Changes when any number changes. Same code means same numbers.</div></div>`
    h += '</div>'
    return h
  }
  function pSetHTML() {
    const pl = state.plan
    let h = '<div class="panel settings"><h2>Settings</h2>'
    h += `<p><b>Funding gap counts</b><br><label><input type="radio" name="p-gapfrom" value="partners"${pl.gapFrom !== 'entered' ? ' checked' : ''}> Partner deals (default)</label><br><label><input type="radio" name="p-gapfrom" value="entered"${pl.gapFrom === 'entered' ? ' checked' : ''}> The Committed funding number typed in Assumptions</label><br><span class="muted small">Default because every partner dollar is named, documented and checked by the rules. A typed number has no trail.</span></p>`
    h += `<p><label><input type="checkbox" id="p-promised"${pl.promised ? ' checked' : ''}> <b>Count promised deals too</b></label><br><span class="muted small">Off by default: only signed deals count. Ideas never count.</span></p>`
    h += `<p><b>Cap</b>: no single partner may win more than ${pTxt('plan:cap', pl.cap, 'v', 'Cap percent')} percent of program spending.</p></div>`
    return h
  }

  function flowMapSVG(p) {
    const W = 1180, LX = 210, NW = 14, MX = 556, MW = 44, RX = 900, pad = 8, SLOT = 30
    const parts = p.parties
    const outOf = id => p.flows.filter(f => f.from === id).reduce((a, f) => a + f.amount, 0)
    const inTo = id => p.flows.filter(f => f.to === id).reduce((a, f) => a + f.amount, 0)
    const L = parts.filter(q => outOf(q.id) > 0.5).map(q => ({ id: q.id, label: q.name, amount: outOf(q.id), q }))
    if (p.gap > 0.5) L.push({ id: 'gap', label: 'Not covered yet', amount: p.gap, kind: 'gap' })
    const Rn = parts.filter(q => inTo(q.id) > 0.5).map(q => ({ id: q.id, label: q.name, amount: inTo(q.id), q }))
    const extra = [['inkind', 'Delivered as goods or services', p.inkindTotal], ['open', 'Open business, not yet bought from a partner', p.open], ['held', 'Held for families, not spent', p.held], ['surplus', 'Surplus kept for housing continuity', p.surplus]]
    extra.forEach(x => { if (x[2] > 0.5) Rn.push({ id: x[0], label: x[1], amount: x[2], kind: x[0] }) })
    const prog = p.covered + p.gap
    const tl = L.reduce((a, n) => a + n.amount, 0), tr = Rn.reduce((a, n) => a + n.amount, 0)
    if (tl < 0.5 || tr < 0.5) return '<p class="muted">Add partners and deals below to draw the flow map.</p>'
    // every node gets at least room for a two-line label, so small partners stay readable
    const H = Math.max(460, (Math.max(L.length, Rn.length)) * (SLOT + pad) + 120)
    const sc = Math.min(H / tl, H / tr)
    function fit(list) {
      let k = sc
      for (let i = 0; i < 40; i++) {
        const tot = list.reduce((a, n) => a + Math.max(SLOT, n.amount * k) + pad, 0) - pad
        if (tot <= H) return k
        k *= 0.95
      }
      return k
    }
    const sk = Math.min(fit(L), fit(Rn))
    function place(list) {
      const tot = list.reduce((a, n) => a + Math.max(SLOT, n.amount * sk) + pad, 0) - pad
      let y = 40 + (H - tot) / 2
      list.forEach(n => { n.h = n.amount * sk; const slot = Math.max(SLOT, n.h); n.y = y + (slot - n.h) / 2; n.cur = n.y; y += slot + pad })
    }
    place(L)
    place(Rn)
    const ph = prog * sk
    const py = 40 + (H - ph) / 2
    let pin = py, pout = py
    const rib = (x0, y0, x1, y1, h) => {
      const xm = (x0 + x1) / 2
      return `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}L${x1},${y1 + h}C${xm},${y1 + h} ${xm},${y0 + h} ${x0},${y0 + h}Z`
    }
    const ribs = []
    const addRib = (d, kind, a, b, title, col) => ribs.push(`<path class="rib" d="${d}" fill="${col || KIND_COLOR[kind]}" data-a="${a}" data-b="${b}"><title>${esc(title)}</title></path>`)
    const EXTRA_COLOR = { inkind: KIND_COLOR.inkind, open: '#aab4be', held: '#7d8a97', surplus: '#1a7f37' }
    const st = s => s === 'signed' ? 'Signed.' : 'Promised, not signed.'
    const Lm = {}, Rm = {}
    L.forEach(n => { Lm[n.id] = n })
    Rn.forEach(n => { Rm[n.id] = n })
    // into the program
    L.forEach(n => {
      if (n.id === 'gap') {
        addRib(rib(LX + NW, n.cur, MX, pin, n.h), 'gap', 'gap', 'program', `Not covered yet: ${money(n.amount)}`)
        n.cur += n.h; pin += n.h
        return
      }
      p.flows.filter(f => f.from === n.id && f.to === 'program').forEach(f => {
        const h = f.amount * sk
        addRib(rib(LX + NW, n.cur, MX, pin, h), f.type, n.id, 'program', `${n.label} gives ${money(f.amount)} ${f.type === 'inkind' ? 'in goods or services' : 'cash'} to the families program. ${st(f.status)}`)
        n.cur += h; pin += h
      })
    })
    // out of the program
    Rn.forEach(n => {
      if (n.kind) {
        addRib(rib(MX + MW, pout, RX, n.cur, n.h), 'buy', 'program', n.id, `${n.label}: ${money(n.amount)}`, EXTRA_COLOR[n.kind])
        pout += n.h; n.cur += n.h
        return
      }
      p.flows.filter(f => f.from === 'program' && f.to === n.id).forEach(f => {
        const h = f.amount * sk
        const ln = p.lines.find(l => l.key === f.line)
        addRib(rib(MX + MW, pout, RX, n.cur, h), 'buy', 'program', n.id, `The families program buys ${ln ? ln.label : 'a budget line'} from ${n.label}: ${money(f.amount)}. ${st(f.status)}`)
        n.cur += h; pout += h
      })
    })
    // partner to partner, drawn last so it sits on top
    L.forEach(n => {
      p.flows.filter(f => f.type === 'deal' && f.from === n.id).forEach(f => {
        const t = Rm[f.to]
        if (!t) return
        const h = f.amount * sk
        addRib(rib(LX + NW, n.cur, RX, t.cur, h), 'deal', n.id, f.to, `${n.label} gives ${t.label} business: ${f.what || 'deal'}, ${money(f.amount)}. ${st(f.status)}`)
        n.cur += h; t.cur += h
      })
    })
    let g = `<svg class="flowmap" viewBox="0 0 ${W} ${H + 60}" role="img" aria-label="Flow map of who gives and who gets business back">`
    g += ribs.join('')
    L.forEach(n => {
      const col = n.id === 'gap' ? '#b42318' : '#3a4450'
      const two = true
      g += `<g class="node" tabindex="0" data-node="${n.id}"><title>${esc(n.label)} gives ${money(n.amount)}</title><rect x="${LX}" y="${n.y}" width="${NW}" height="${Math.max(1.5, n.h)}" fill="${col}"/>`
      g += `<text x="${LX - 8}" y="${n.y + n.h / 2 + (two ? -3 : 4)}" text-anchor="end" class="nl${n.id === 'gap' ? ' bad' : ''}">${esc(short(n.label, 26))}${two ? '' : ' ' + money(n.amount)}</text>`
      let lsub = 'gives ' + money(n.amount), lcls = ''
      if (n.q && n.q.funder) lsub += ', public funder'
      else if (n.q && !Rm[n.id]) { lsub += ', net ' + signed(n.q.net); lcls = n.q.state === 'behind' ? ' bad' : '' }
      if (two) g += `<text x="${LX - 8}" y="${n.y + n.h / 2 + 12}" text-anchor="end" class="na${lcls}">${lsub}</text>`
      g += '</g>'
    })
    Rn.forEach(n => {
      const two = true
      const q = n.q
      const col = n.kind ? (n.kind === 'surplus' ? '#1a7f37' : '#8a96a3') : '#3a4450'
      const sub = q ? `gets ${money(n.amount)}, net ${signed(q.net)}` : money(n.amount)
      const cls = q ? (q.state === 'behind' ? ' bad' : (q.state === 'funder' ? '' : ' good')) : ''
      g += `<g class="node" tabindex="0" data-node="${n.id}"><title>${esc(n.label)}: ${sub}</title><rect x="${RX}" y="${n.y}" width="${NW}" height="${Math.max(1.5, n.h)}" fill="${col}"/>`
      g += `<text x="${RX + NW + 8}" y="${n.y + n.h / 2 + (two ? -3 : 4)}" class="nl">${esc(short(n.label, 40))}${two ? '' : ' <tspan class="na' + cls + '">' + sub + '</tspan>'}</text>`
      if (two) g += `<text x="${RX + NW + 8}" y="${n.y + n.h / 2 + 12}" class="na${cls}">${sub}</text>`
      g += '</g>'
    })
    g += `<g class="node" tabindex="0" data-node="program"><title>Families program: ${money(p.K)} funding required</title><rect x="${MX}" y="${py}" width="${MW}" height="${ph}" rx="4" fill="#1b1f24"/></g>`
    g += `<text x="${MX + MW / 2}" y="${py - 22}" text-anchor="middle" class="nl big">Families program</text>`
    g += `<text x="${MX + MW / 2}" y="${py - 6}" text-anchor="middle" class="na">needs ${money(p.K)}</text>`
    g += `<text x="${LX + NW}" y="22" text-anchor="end" class="hd">Partners give</text><text x="${RX}" y="22" class="hd">Partners get business back</text>`
    g += '</svg>'
    return g
  }

  function pMapHTML(p) {
    let h = '<div class="panel"><h2>Who helps whom</h2>'
    h += '<p class="muted small">Left: what each partner puts in. Right: the business each partner gets back, and their net. Both sides add up to the same total. Point at or tab to a partner to light up only their deals.</p>'
    h += '<div class="legend">' + ['cash', 'inkind', 'buy', 'deal', 'gap'].map(k => `<span><i style="background:${KIND_COLOR[k]}"></i>${KIND_NAME[k]}</span>`).join('') + '<span><i style="background:#aab4be"></i>Open business</span></div>'
    h += `<div class="mapwrap">${flowMapSVG(p)}</div></div>`
    return h
  }

  function pCardsHTML(p) {
    let h = '<div class="panel"><h2>Partner scorecards</h2><p class="muted small">Net is business back minus what the partner put in, counting only the deals shown on the map.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Partner</th><th class="num">Puts in</th><th class="num">Gets back</th><th class="num">Net</th><th>Where</th><th class="num">Share of program spending</th><th>Details</th></tr></thead><tbody>'
    p.parties.forEach(q => {
      const det = q.gave.map(x => `Gives ${money(x.amount)} to ${esc(x.to)}${x.what ? ' (' + esc(x.what) + ')' : ''}`).concat(q.got.map(x => `Gets ${money(x.amount)} from ${esc(x.from)}${x.what ? ' (' + esc(x.what) + ')' : ''}`)).join('<br>')
      h += `<tr><td><b>${esc(q.name)}</b><br><span class="muted small">${esc(q.role)}</span></td><td class="num">${money(q.gives)}</td><td class="num">${money(q.gets)}</td><td class="num"><b>${signed(q.net)}</b></td><td>${stateTag(q)}</td><td class="num">${num(q.capShare)}%</td><td class="small muted">${det || 'No counted deals yet'}</td></tr>`
    })
    h += '</tbody></table></div></div>'
    return h
  }

  function pRulesHTML(p) {
    let h = '<div class="panel"><h2>Fair play rules</h2><p class="muted small">These are checked by the math every time a number changes. Nobody can switch them off.</p><ul class="rules">'
    p.rules.forEach(x => {
      let why = ''
      if (x.id === 'families') why = x.pass ? 'Covered.' : `Short by ${money(p.gap)}.`
      else if (x.id === 'balance') why = `Given ${money(p.leftTotal)}. Received ${money(p.rightTotal)}.`
      else if (x.id === 'cap') why = `Cap: ${num(p.cap)}% of program spending.` + (x.list.length ? ' Over: ' + esc(x.list.join(', ')) + '.' : '')
      else if (x.list && x.list.length) why = esc(x.list.slice(0, 6).join(', ')) + (x.list.length > 6 ? `, and ${x.list.length - 6} more` : '') + '.'
      h += `<li><span class="${x.pass ? 'pass' : 'fail'}">${x.pass ? 'Pass' : 'Fail'}</span> <b>${esc(x.label)}.</b> ${esc(x.text)} <span class="muted small">${why}</span></li>`
    })
    p.locked.forEach(x => { h += `<li><span class="lock">Locked</span> <b>${esc(x.label)}.</b> ${esc(x.text)}</li>` })
    h += '</ul></div>'
    return h
  }

  function pMovesHTML(p) {
    const a = []
    if (!p.ok) a.push({ t: 'Fix the entries marked in red', why: 'Results count only valid numbers. Look in the budget Assumptions and in the deal tables below.' })
    if (p.gap > 0.5) {
      const waiting = p.pending.filter(x => x.toProgram && x.status === 'promised')
      const sum = waiting.reduce((s, x) => s + x.amount, 0)
      a.push({ t: `Close the families gap of ${money(p.gap)}`, why: waiting.length ? `Promised gifts not yet signed: ${waiting.slice(0, 3).map(x => x.label + ' ' + money(x.amount)).join(', ')}. Signing them covers ${money(Math.min(sum, p.gap))}.` : 'Bring in a new partner or a larger gift. Then come back and see who it helps.' })
    }
    const openLines = p.lines.filter(l => l.open > 0.5).sort((x, y) => y.open - x.open)
    p.parties.filter(q => q.state === 'behind').forEach(q => {
      a.push({ t: `Bring ${q.name} even. They are behind ${money(-q.net)}`, why: openLines.length ? 'Open business they could win: ' + openLines.slice(0, 3).map(l => `${l.label} ${money(l.open)}`).join(', ') + '. Or a deal from another partner.' : 'All program business is taken. A deal from another partner is the way to bring them even.' })
    })
    if (p.open > 0.5) a.push({ t: `Give ${money(p.open)} of open business to partners`, why: openLines.slice(0, 5).map(l => `${l.label} ${money(l.open)}`).join(', ') + '.' })
    const deals = p.pending.filter(x => !x.toProgram && x.status === 'promised')
    if (deals.length) a.push({ t: `Get ${deals.length} promised partner deals signed`, why: deals.slice(0, 3).map(x => `${x.label} ${money(x.amount)}`).join(', ') + '.' })
    p.rules.filter(x => !x.pass && (x.id === 'cap' || x.id === 'prices' || x.id === 'papers' || x.id === 'once')).forEach(x => {
      const what = { cap: 'Spread business across more partners', prices: 'Get a local quote or published reference for each bought line', papers: 'Add the document note to each signed deal', once: 'Take back the part of a line that is bought or donated twice' }[x.id]
      a.push({ t: what, why: (x.list || []).slice(0, 4).join(', ') + '.' })
    })
    if (p.win) a.push({ t: 'Everyone wins. Sign it.', why: `Write plan code ${HP.planCode(active(), state.plan)} on every agreement so each partner can see they signed the same numbers.` })
    return '<div class="panel"><h2>Next best moves</h2><ol class="actions">' + a.map(x => `<li><b>${esc(x.t)}</b><span class="why">${esc(x.why)}</span></li>`).join('') + '</ol></div>'
  }

  // editors
  function pSel(path, val, opts, label) {
    return `<select data-pp="${path}" aria-label="${esc(label)}"><option value="">Pick one</option>` + opts.map(o => `<option value="${esc(o[0])}"${o[0] === val ? ' selected' : ''}>${esc(o[1])}</option>`).join('') + '</select>'
  }
  function pTxt(path, val, cls, label, ph) {
    return `<input type="text" class="${cls || ''}" data-pp="${path}" value="${esc(dispVal(val))}" aria-label="${esc(label)}"${ph ? ` placeholder="${esc(ph)}"` : ''}${cls === 'v' ? ' inputmode="decimal"' : ''}><span class="err" data-perr="${path}"></span>`
  }
  function pStatus(path, val) {
    return pSel(path, val, Object.keys(HP.DEAL_STATUS).map(k => [k, HP.DEAL_STATUS[k]]), 'Status').replace('<option value="">Pick one</option>', '')
  }
  function pRm(coll, id) { return `<button type="button" class="linkish" data-act="prm" data-coll="${coll}" data-id="${esc(id)}">Remove</button>` }

  function pEditHTML() {
    const pl = state.plan
    const po = pl.parties.map(q => [q.id, q.name])
    const lo = ar().items.filter(i => i.group !== 'deposit').map(i => [i.key, `${i.label} (${money(i.amount)})`])
    const note = (coll, x) => pTxt(`${coll}:${x.id}:note`, x.note, 'note', 'Document note', 'Agreement name, date, who signed')
    let h = '<div class="panel"><h2>Partners</h2><p class="muted small">Use roles or organization names only. No family information goes anywhere in this tool. A public funder gives by mission and counts as even.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Name</th><th>Role</th><th>Public funder</th><th></th></tr></thead><tbody>'
    pl.parties.forEach(q => {
      h += `<tr><td>${pTxt(`parties:${q.id}:name`, q.name, 'lab', 'Partner name')}</td><td>${pSel(`parties:${q.id}:role`, q.role, HP.ROLES.map(x => [x, x]), 'Role')}</td>` +
        `<td><input type="checkbox" data-pp="parties:${q.id}:funder"${q.funder ? ' checked' : ''} aria-label="Public funder"></td><td>${pRm('parties', q.id)}</td></tr>`
    })
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="padd" data-coll="parties">Add a partner</button></div></div>'

    h += '<div class="panel"><h2>What partners put in</h2><p class="muted small">Cash or goods and services for the families program, for the same period as the budget. Goods and services must name the budget line they replace, so nothing is counted twice.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Partner</th><th>Kind</th><th>Budget line it replaces</th><th>Amount for the period</th><th>Status</th><th>Document note</th><th></th></tr></thead><tbody>'
    pl.gifts.forEach(x => {
      h += `<tr><td>${pSel(`gifts:${x.id}:party`, x.party, po, 'Partner')}<span class="err" data-perr="gifts:${x.id}:party"></span></td><td>${pSel(`gifts:${x.id}:kind`, x.kind, Object.keys(HP.GIFT_KIND).map(k => [k, HP.GIFT_KIND[k]]), 'Kind').replace('<option value="">Pick one</option>', '')}</td>` +
        `<td>${x.kind === 'inkind' ? pSel(`gifts:${x.id}:line`, x.line, lo, 'Budget line') + `<span class="err" data-perr="gifts:${x.id}:line"></span>` : '<span class="muted small">Not needed for cash</span>'}</td>` +
        `<td>${pTxt(`gifts:${x.id}:amount`, x.amount, 'v', 'Amount')}</td><td>${pStatus(`gifts:${x.id}:status`, x.status)}</td><td>${note('gifts', x)}</td><td>${pRm('gifts', x.id)}</td></tr>`
    })
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="padd" data-coll="gifts">Add what a partner puts in</button></div></div>'

    h += '<div class="panel"><h2>Business the program buys from partners</h2><p class="muted small">A share of a budget line goes to a partner as paid work. The dollar amount follows the budget, so a price change moves it.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>Budget line</th><th>Partner</th><th>Share of the line, percent</th><th>Amount</th><th>Status</th><th>Document note</th><th></th></tr></thead><tbody>'
    pl.buys.forEach(x => {
      const ln = PR ? PR.lines.find(l => l.key === x.line) : null
      const v = HC.read(x.share)
      const amt = ln && v.k === 'ok' ? money(ln.amount * v.n / 100) : 'n/a'
      h += `<tr><td>${pSel(`buys:${x.id}:line`, x.line, lo, 'Budget line')}<span class="err" data-perr="buys:${x.id}:line"></span></td><td>${pSel(`buys:${x.id}:party`, x.party, po, 'Partner')}<span class="err" data-perr="buys:${x.id}:party"></span></td>` +
        `<td>${pTxt(`buys:${x.id}:share`, x.share, 'v', 'Share percent')}</td><td><span class="calcval" data-pamt="${x.id}">${amt}</span></td><td>${pStatus(`buys:${x.id}:status`, x.status)}</td><td>${note('buys', x)}</td><td>${pRm('buys', x.id)}</td></tr>`
    })
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="padd" data-coll="buys">Add business the program buys</button></div></div>'

    h += '<div class="panel"><h2>Business partners give each other</h2><p class="muted small">This is how a partner who gives makes it back. Enter real contracts, orders or bookings between partners. Not estimated savings.</p>'
    h += '<div class="tablewrap"><table><thead><tr><th>From</th><th>To</th><th>What</th><th>Amount for the period</th><th>Status</th><th>Document note</th><th></th></tr></thead><tbody>'
    pl.deals.forEach(x => {
      h += `<tr><td>${pSel(`deals:${x.id}:from`, x.from, po, 'From partner')}<span class="err" data-perr="deals:${x.id}:from"></span></td><td>${pSel(`deals:${x.id}:to`, x.to, po, 'To partner')}<span class="err" data-perr="deals:${x.id}:to"></span></td>` +
        `<td>${pTxt(`deals:${x.id}:what`, x.what, 'lab', 'What the business is', 'Contract, order or booking')}</td><td>${pTxt(`deals:${x.id}:amount`, x.amount, 'v', 'Amount')}</td><td>${pStatus(`deals:${x.id}:status`, x.status)}</td><td>${note('deals', x)}</td><td>${pRm('deals', x.id)}</td></tr>`
    })
    h += '</tbody></table></div><div class="addrow"><button type="button" data-act="padd" data-coll="deals">Add business between partners</button></div></div>'

    return h
  }

  function renderPartnersOut() {
    const p = pcalc(), r = ar()
    if (!r.ok) { $('#p-out').innerHTML = '<div class="panel"><p>Fix the budget entries marked in red in Assumptions first. Partner results use the budget.</p></div>'; return }
    $('#p-out').innerHTML = pHeadHTML(p, r) + pMapHTML(p) + pCardsHTML(p) + pRulesHTML(p) + pMovesHTML(p)
    $$('#p-edit [data-perr], #p-set [data-perr]').forEach(el => {
      const m = p.errors[el.dataset.perr] || ''
      el.textContent = m
      const inp = el.parentNode.querySelector('input, select')
      if (inp) inp.classList.toggle('bad', !!m)
    })
    $$('#p-edit [data-pamt]').forEach(el => {
      const x = state.plan.buys.find(b => b.id === el.dataset.pamt)
      const ln = x && p.lines.find(l => l.key === x.line)
      const v = x && HC.read(x.share)
      el.textContent = ln && v.k === 'ok' ? money(ln.amount * v.n / 100) : 'n/a'
    })
  }
  function renderPartners() {
    const was = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.pp : null
    pcalc()
    $('#tab-partners').innerHTML = '<div id="p-out"></div><div id="p-set"></div><div id="p-edit"></div>'
    $('#p-set').innerHTML = pSetHTML()
    $('#p-edit').innerHTML = pEditHTML()
    renderPartnersOut()
    if (was) { const el = document.querySelector(`[data-pp="${was}"]`); if (el) el.focus() }
  }
  function pField(el, type) {
    const path = el.dataset.pp.split(':')
    let o
    if (path[0] === 'plan') o = state.plan
    else o = state.plan[path[0]].find(x => x.id === path[1])
    if (!o) return
    const f = path[0] === 'plan' ? path[1] : path[2]
    if (el.type === 'checkbox') o[f] = el.checked
    else if (f === 'amount' || f === 'share' || f === 'cap') o[f] = parseIn(el.value)
    else o[f] = el.value
    save()
    compute()
    if (el.tagName === 'SELECT' || (f === 'name' && type === 'change')) { renderPartners(); renderStrip(); return }
    renderPartnersOut()
    renderStrip()
  }
  function mapFocus(e, on) {
    const g = e.target.closest && e.target.closest('.flowmap .node')
    const svg = $('.flowmap')
    if (!svg) return
    if (!on || !g) { svg.classList.remove('focus'); $$('.flowmap .rib.on').forEach(x => x.classList.remove('on')); return }
    const id = g.dataset.node
    svg.classList.add('focus')
    $$('.flowmap .rib').forEach(x => x.classList.toggle('on', x.dataset.a === id || x.dataset.b === id))
  }
  document.addEventListener('mouseover', e => mapFocus(e, true))
  document.addEventListener('focusin', e => { if (e.target.closest && e.target.closest('.flowmap')) mapFocus(e, true) })
  document.addEventListener('mouseout', e => { if (e.target.closest && e.target.closest('.flowmap .node')) mapFocus(e, false) })
  document.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('.flowmap')) mapFocus(e, false) })

  // ---------- about ----------
  function renderAbout() {
    const roles = [
      ['Program operator or nonprofit', 'Builds and runs the plan.', 'Start blank. Enter every cost in Assumptions with its source. Enter partners and deals in Partners. Work the Next best moves list until the page says Everyone wins. Print the summary for each partner meeting.'],
      ['Public agency: city, county, state', 'Funds by mission. Checks that public money reaches families.', 'Tick Public funder if you expect no business back. Follow your blue ribbons on the flow map to where each dollar lands. Confirm the Families first rule passes before you commit.'],
      ['Resort, casino or other business', 'Gives cash or goods. Wins business from other partners.', 'Enter cash, or goods such as meals. Goods must name the budget line they replace. Enter business you receive from other partners only as signed contracts, orders or bookings. Your scorecard shows your net.'],
      ['Property owner', 'Rents homes to the program.', 'Your business is a share of the rent line, so your amount follows the rent price in the budget. Back that price with a local quote, or the Prices checked rule fails. No owner may pass the cap.'],
      ['Vendor or service provider: food, furniture, repairs, childcare, counseling', 'Sells to the program.', 'Same as a property owner. Your business is a share of a budget line, priced from the budget, and needs a quote behind it.'],
      ['Bank or lender', 'Gives cash. Wins lending or account business from partners.', 'Enter your gift and any business from partners, such as a refinance, as a partner deal. Regulatory credit is not cash and is not entered as business.'],
      ['Health system', 'Gives cash or services. May sell services to partners.', 'Give cash, or services against a budget line. Avoided emergency room costs are never counted. Tick Public funder for community benefit giving with no business back.'],
      ['Funder, board or reviewer', 'Checks the plan before money moves.', 'Compare the plan code on the agreement with the code on screen. Read the Fair play rules. Check the source status of every large number in Budget results.']
    ]
    const back = '<button type="button" class="primary" data-act="aboutback">Back</button>'
    let h = '<div class="about">'
    h += `<p>${back}</p><h1>Las Vegas Family Housing and Partners Calculator</h1><p class="muted">About and how to use</p>`
    h += '<h2>What this is</h2>'
    h += '<p><b>One shared calculator that shows how a group of Las Vegas organizations can house unhoused families together, with each partner either coming out ahead in business or giving by choice. Every dollar is named, sourced and checked by fixed rules, so no single partner can quietly take more than its share.</b></p>'
    h += '<p>It covers the full cost of a family housing program: homes, meals, staff, childcare, school transport, repairs, reserves, and counseling of every kind. Then it shows who pays for each part and who gets the business.</p>'

    h += '<h2>What it makes happen</h2><ol>'
    h += '<li>Every partner sees the same numbers. The plan code proves it.</li>'
    h += '<li>Every partner sees what it puts in, what it gets back, and its net.</li>'
    h += '<li>The group sees what is still missing and which move closes it.</li>'
    h += '<li>When families are fully covered, every partner is ahead, even or a public funder, and every rule passes, the page says <b>Everyone wins</b>. That plan is ready to take to signing.</li></ol>'

    h += '<h2>How it works</h2><ol>'
    h += '<li><b>Budget.</b> Assumptions holds every cost and its source. The calculator turns them into Funding required: all the cash the program needs for the period.</li>'
    h += '<li><b>Partners put in.</b> Cash, or goods and services. Goods and services must name the budget line they replace.</li>'
    h += '<li><b>Partners get back.</b> The program buys a share of a budget line from a partner, such as rent or meals. Partners also give each other business. This is how a partner that gives earns it back.</li>'
    h += '<li><b>Flow map.</b> Left side: what each partner puts in. Right side: the business each partner gets back and its net. Both sides always add up to the same total. Red means not covered yet.</li>'
    h += '<li><b>Rules.</b> Six fair play rules are checked on every change. Three more are built into the math and cannot be turned off.</li>'
    h += '<li><b>Plan code.</b> A 12-character code made from every number in the budget and the plan. Change one dollar and the code changes.</li></ol>'

    h += '<h2>The rules</h2><table><tbody>'
    const rules = [
      ['Families first', 'Partner deals must cover the full Funding required.'],
      ['The books balance', 'Total given equals total received. A dollar cannot appear in two places.'],
      ['Nothing counted twice', 'No budget line can be bought or donated past 100 percent.'],
      ['No single partner takes the pot', 'No partner may win more than the cap share of program spending. Default 35 percent.'],
      ['Signed means a document', 'A deal marked Signed with no document note counts as promised.'],
      ['Prices checked', 'Every bought line needs a local quote or published reference.'],
      ['Built in: Families never pay', 'There is no field for charging a family. Counseling of every kind is free and is never a condition of getting or keeping housing.'],
      ['Built in: Leftover money stays with families', 'Money above Funding required goes to housing continuity. It cannot be assigned to a partner.'],
      ['Built in: Same numbers for everyone', 'The plan code changes when any number changes.']
    ]
    rules.forEach(x => { h += `<tr><td><b>${x[0]}</b></td><td>${x[1]}</td></tr>` })
    h += '</tbody></table>'

    h += '<h2>What counts</h2><ul>'
    h += '<li>Only deals marked Signed, with a document note, count. Promised deals count only when the Count promised deals too setting is on. Ideas never count.</li>'
    h += '<li>Business back means real contracts, orders or bookings. Estimated savings, such as fewer emergency visits or fewer jail days, are never counted as business.</li></ul>'

    h += '<h2>How to use it, by stakeholder</h2><div class="tablewrap"><table><thead><tr><th>Stakeholder</th><th>Role in the plan</th><th>What to do</th></tr></thead><tbody>'
    roles.forEach(x => { h += `<tr><td><b>${x[0]}</b></td><td>${x[1]}</td><td>${x[2]}</td></tr>` })
    h += '</tbody></table></div>'

    h += '<h2>Settings</h2><p>All settings are in Partners.</p><ul>'
    h += '<li><b>Funding gap counts:</b> partner deals (default), or a Committed funding number typed in Assumptions. Partner deals are the default because each dollar is named, documented and checked by the rules. A typed number has no trail.</li>'
    h += '<li><b>Count promised deals too:</b> off by default.</li>'
    h += '<li><b>Cap:</b> the largest share of program spending one partner may win. Default 35 percent.</li></ul>'

    h += '<h2>Limits</h2><ul>'
    h += '<li>This is a planning tool. It is not a contract, an offer, legal advice or financial advice. It is not proof that any partner has committed anything.</li>'
    h += '<li>Results are only as true as the numbers entered. The tool shows the source status of each number. It does not check prices against the market.</li>'
    h += '<li>Each deal needs its own written agreement, reviewed by each party. Tenant rights and local law apply.</li>'
    h += '<li>The demonstration partners and numbers are invented.</li>'
    h += '<li>No family names or personal information are entered or stored. Entries stay in this browser unless you save a file or copy a share link.</li></ul>'
    h += `<p>${back}</p></div>`
    $('#tab-about').innerHTML = h
  }

  // ---------- print summary ----------
  function summaryHTML() {
    const r = ar()
    let h = '<h1>Las Vegas Family Housing and Partners Calculator: summary</h1>'
    h += `<p>Printed ${new Date().toLocaleDateString('en-US')}. Plan code ${esc(HP.planCode(active(), state.plan))}. Planning numbers only. No family information. No taxpayer savings claim.</p>`
    if (SCENS.some(k => R[k].demo.length)) h += '<p><b>Some values are Demonstration values. They are invented test numbers, not prices.</b></p>'
    h += '<h2>Housing scenarios side by side</h2><table><thead><tr><th></th>' + SCENS.map(k => `<th>${HC.SCEN_NAMES[k]}</th>`).join('') + '</tr></thead><tbody>'
    cmpRows().forEach(x => { h += `<tr><td>${esc(x[0])}</td>` + x[1].map(c => `<td>${c}</td>`).join('') + '</tr>' })
    h += '</tbody></table>'
    h += `<h2>${esc(active().name)}: largest costs</h2><table><thead><tr><th>Cost</th><th>Amount for the period</th><th>Source status</th></tr></thead><tbody>`
    if (r.ok) r.spendItems.filter(i => i.amount > 0.005).slice(0, 10).forEach(i => { h += `<tr><td>${esc(i.label)}</td><td>${money(i.amount)}</td><td>${esc(HC.STATUS_LABEL[i.st])}</td></tr>` })
    h += '</tbody></table>'
    if (r.unknown.length) h += `<h2>Required lines still blank in ${esc(active().name)}</h2><ul>` + r.unknown.map(u => `<li>${esc(u.label)}</li>`).join('') + '</ul>'
    if (r.ok && state.plan.parties.length) {
      const p = pcalc()
      h += `<h2>Partners, ${esc(active().name)}, ${p.promised ? 'signed and promised deals' : 'signed deals only'}</h2>`
      h += `<p>Families covered: ${money(p.K - p.gap)} of ${money(p.K)}. ${p.gap > 0.5 ? 'Gap ' + money(p.gap) + '.' : 'No gap.'} Partners ahead or even: ${p.ahead} of ${p.parties.length}. Fair play rules passed: ${p.passCount} of ${p.rules.length}.</p>`
      h += '<table><thead><tr><th>Partner</th><th>Puts in</th><th>Gets back</th><th>Net</th></tr></thead><tbody>'
      p.parties.forEach(q => { h += `<tr><td>${esc(q.name)}${q.funder ? ' (public funder)' : ''}</td><td>${money(q.gives)}</td><td>${money(q.gets)}</td><td>${signed(q.net)}</td></tr>` })
      h += '</tbody></table><ul>' + p.rules.map(x => `<li>${x.pass ? 'Pass' : 'Fail'}: ${esc(x.label)}</li>`).join('') + '</ul>'
    }
    return h
  }

  // ---------- rendering control ----------
  let aboutFrom = 'partners', aboutY = 0
  function showTab(t) {
    if (t === 'about' && tab !== 'about') { aboutFrom = tab; aboutY = window.scrollY }
    document.body.classList.toggle('about-open', t === 'about')
    tab = t
    $$('nav#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === t ? 'true' : 'false'))
    $$('.tab').forEach(x => { x.hidden = x.id !== 'tab-' + t })
    if (t === 'about') { renderAbout(); window.scrollTo(0, 0) }
    else if (t === 'partners') renderPartners()
    else if (t === 'results') renderResults()
    else if (t === 'assume') renderAssume()
    else if (t === 'compare') renderCompare()
    else if (t === 'sources') renderSources()
    else if (t === 'check') renderCheck()
    else if (t === 'math') renderMath()
  }
  function renderAll() {
    compute()
    renderStrip()
    renderBanner()
    showTab(tab)
  }
  function update() {
    compute()
    renderStrip()
    renderBanner()
    if (tab === 'results') renderResultsOutputs()
    else if (tab === 'partners') renderPartnersOut()
    else if (tab === 'assume') refreshAssume()
    else if (tab === 'compare') renderCompareTop()
  }

  // ---------- events ----------
  function onField(el) {
    const s = active()
    const key = el.dataset.key, f = el.dataset.f
    if (f === 'v') HC.setV(s, key, parseIn(el.value))
    else HC.metaObj(s, key)[f] = el.value
    save()
    update()
    if (f === 'basis') refreshAssume()
  }
  function onInput(e) {
    const el = e.target
    if (el.matches('[data-pp]')) pField(el, e.type)
    else if (el.id === 'p-promised') { state.plan.promised = el.checked; save(); compute(); renderStrip(); renderPartners() }
    else if (el.name === 'p-gapfrom') { if (e.type === 'change') { state.plan.gapFrom = el.value; save(); compute(); renderStrip(); renderPartners() } }
    else if (el.matches('[data-key]')) onField(el)
    else if (el.matches('[data-lever]')) {
      const L = LEVERS.find(x => x.key === el.dataset.lever)
      const v = Number(el.value)
      HC.setV(active(), L.key, v)
      document.getElementById('out-' + L.key).textContent = L.fmt(v)
      save()
      update()
    } else if (el.matches('[data-ws]')) {
      const p = el.dataset.ws.split(':')
      state.ws[p[0]][p[1]][el.dataset.f] = el.value
      save()
      update()
    } else if (el.matches('[data-ck]')) {
      const c = state.checklist.find(x => x.id === el.dataset.ck)
      if (c) c[el.dataset.f] = el.value
      save()
    } else if (el.matches('[data-test]')) {
      state.test[el.dataset.test] = el.value
      save()
    } else if (el.id === 'refsel') {
      state.ref = el.value
      save()
      renderCompareTop()
      const sel = $('#refsel')
      if (sel) sel.focus()
    }
  }
  document.addEventListener('input', onInput)
  document.addEventListener('change', onInput)

  function uid() { return 'x' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36) }

  document.addEventListener('click', e => {
    const el = e.target.closest('button, [data-act]')
    if (!el) return
    if (el.dataset.scen) {
      state.active = el.dataset.scen
      save()
      renderAll()
      return
    }
    if (el.dataset.tab) { showTab(el.dataset.tab); return }
    const act = el.dataset.act
    if (!act) return
    if (act === 'aboutback') { showTab(aboutFrom); window.scrollTo(0, aboutY); return }
    const s = active()
    if (act === 'pin') {
      const r = ar()
      if (r.ok) { state.baselines[state.active] = { K: r.K, E: r.E, gap: r.gap, avgRes: r.avgRes }; save(); renderLevers(); update() }
    } else if (act === 'unpin') {
      delete state.baselines[state.active]; save(); renderLevers(); update()
    } else if (act === 'addline') {
      const g = el.dataset.group
      const l = HC.mkLine(uid(), g, 'New cost line', g === 'startup' ? 'once' : 'month', false)
      l.custom = true
      s.lines.push(l)
      save(); renderAssume(); update()
    } else if (act === 'rmline') {
      s.lines = s.lines.filter(l => l.id !== el.dataset.id); save(); renderAssume(); update()
    } else if (act === 'addstaff') {
      const r = HC.mkStaff(uid(), 'New role')
      r.custom = true
      s.staff.push(r)
      save(); renderAssume(); update()
    } else if (act === 'rmstaff') {
      s.staff = s.staff.filter(r => r.id !== el.dataset.id); save(); renderAssume(); update()
    } else if (act === 'padd') {
      const c = el.dataset.coll, id = uid(), pl = state.plan
      const first = pl.parties[0] ? pl.parties[0].id : ''
      if (c === 'parties') pl.parties.push({ id, name: 'New partner', role: 'Other', funder: false })
      else if (c === 'gifts') pl.gifts.push({ id, party: first, kind: 'cash', line: '', amount: null, status: 'idea', note: '' })
      else if (c === 'buys') pl.buys.push({ id, line: '', party: first, share: null, status: 'idea', note: '' })
      else if (c === 'deals') pl.deals.push({ id, from: first, to: '', what: '', amount: null, status: 'idea', note: '' })
      save(); compute(); renderPartners(); renderStrip()
    } else if (act === 'prm') {
      const c = el.dataset.coll, id = el.dataset.id, pl = state.plan
      if (c === 'parties') {
        takeSnapshot()
        const before = pl.gifts.length + pl.buys.length + pl.deals.length
        pl.parties = pl.parties.filter(q => q.id !== id)
        pl.gifts = pl.gifts.filter(g => g.party !== id)
        pl.buys = pl.buys.filter(b => b.party !== id)
        pl.deals = pl.deals.filter(d => d.from !== id && d.to !== id)
        toast(`Partner removed with ${before - pl.gifts.length - pl.buys.length - pl.deals.length} of its deals. Undo is available.`)
      } else pl[c] = pl[c].filter(x => x.id !== id)
      save(); compute(); renderPartners(); renderStrip()
    } else if (act === 'addck') {
      state.checklist.push({ id: uid(), area: 'Other', item: 'New item', who: '', status: 'Not started', evidence: '' }); save(); renderCheck()
    } else if (act === 'rmck') {
      state.checklist = state.checklist.filter(c => c.id !== el.dataset.id); save(); renderCheck()
    }
  })

  $('#btn-demo').addEventListener('click', () => {
    takeSnapshot()
    SCENS.forEach(k => { state.scen[k] = HC.makeScenario(k, true); state.ws[k] = HC.makeWorksheet() })
    state.plan = HP.makePlan(true)
    state.baselines = {}
    save(); renderAll()
    toast('Demonstration loaded. The numbers and partners are invented. Undo is available.')
  })
  $('#btn-blank').addEventListener('click', () => {
    takeSnapshot()
    SCENS.forEach(k => { state.scen[k] = HC.makeScenario(k, false); state.ws[k] = HC.makeWorksheet() })
    state.plan = HP.makePlan(false)
    state.baselines = {}
    save(); renderAll()
    toast('Blank planning scenarios started. Everything is unknown until you enter it. Undo is available.')
  })
  $('#btn-undo').addEventListener('click', () => {
    if (!snapshot) return
    const st = normalize(JSON.parse(snapshot))
    if (st) { state = st; save(); renderAll(); toast('Undone.') }
    snapshot = null
    $('#btn-undo').hidden = true
  })
  $('#btn-print').addEventListener('click', () => {
    $('#printOnly').innerHTML = summaryHTML()
    window.print()
  })
  $('#btn-link').addEventListener('click', () => {
    const share = { v: 1, active: state.active, ref: state.ref, scen: state.scen, ws: state.ws, plan: state.plan }
    const url = location.href.split('#')[0] + '#s=' + b64enc(JSON.stringify(share))
    const done = () => toast('Share link copied. It holds the budget, the housing worksheet and the partner deals, not checklist or test notes.')
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => { location.hash = '#s=' + url.split('#s=')[1]; toast('Copy the address bar. It now holds the share link.') })
    else { location.hash = '#s=' + url.split('#s=')[1]; toast('Copy the address bar. It now holds the share link.') }
  })
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'family-housing-plan-' + new Date().toISOString().slice(0, 10) + '.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    toast('File saved to your downloads.')
  })
  $('#file-import').addEventListener('change', e => {
    const f = e.target.files[0]
    if (!f) return
    const rd = new FileReader()
    rd.onload = () => {
      try {
        const st = normalize(JSON.parse(rd.result))
        if (!st) throw new Error('bad')
        takeSnapshot()
        state = st
        save(); renderAll()
        toast('File opened. Undo is available.')
      } catch (err) { toast('That file is not a calculator file.') }
    }
    rd.readAsText(f)
    e.target.value = ''
  })

  // ---------- start ----------
  renderAll()
  if (loaded.from === 'link') toast('Opened from a share link.')
  window.__hc = { get state() { return state }, R: () => R }
})()
