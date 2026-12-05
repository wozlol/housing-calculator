/* Family Housing Calculator: partners engine.
   Who gives what, who gets what business back, and the fair play rules.
   No page code in this file. It runs in the browser and in Node, so the same math is checked in both. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calc.js'))
  else root.HP = factory(root.HC)
}(typeof self !== 'undefined' ? self : this, function (HC) {
  'use strict'

  const ROLES = ['Public Agency', 'Resort or Business', 'Property Owner', 'Nonprofit', 'Health System', 'Bank or Lender', 'Builder or Vendor', 'Other']
  const DEAL_STATUS = { signed: 'Signed', promised: 'Promised, Not Signed', idea: 'Idea' }
  const GIFT_KIND = { cash: 'Cash', inkind: 'Goods or Services' }
  const DEMO_NOTE = 'Demonstration, invented'

  // ---------- plan data ----------
  function makePlan(demo) {
    // gapFrom: 'partners' counts signed partner deals as committed funding. 'entered' uses the typed Committed funding number.
    const p = { cap: 35, gapFrom: 'partners', promised: false, parties: [], gifts: [], buys: [], deals: [] }
    if (demo) applyDemo(p)
    return p
  }
  function applyDemo(p) {
    const party = (id, name, role, funder) => p.parties.push({ id, name, role, funder: !!funder })
    party('county', 'County Human Services', 'Public Agency', true)
    party('resort', 'Resort Group', 'Resort or Business')
    party('ownerA', 'Apartment Owner A', 'Property Owner')
    party('ownerB', 'Apartment Owner B', 'Property Owner')
    party('counsel', 'Family Counseling Nonprofit', 'Nonprofit')
    party('foodbank', 'Food Bank', 'Nonprofit')
    party('bank', 'Community Bank', 'Bank or Lender')
    party('hospital', 'Hospital System', 'Health System', true)
    party('vendor', 'Furniture and Repair Vendor', 'Builder or Vendor')
    let n = 0
    const gift = (party, kind, amount, status, line) => p.gifts.push({ id: 'g' + (n++), party, kind, line: line || '', amount, status, note: DEMO_NOTE })
    const buy = (line, party, share, status) => p.buys.push({ id: 'b' + (n++), line, party, share, status, note: DEMO_NOTE })
    const deal = (from, to, what, amount, status) => p.deals.push({ id: 'd' + (n++), from, to, what, amount, status, note: DEMO_NOTE })
    gift('county', 'cash', 110000, 'signed')
    gift('resort', 'cash', 25000, 'signed')
    gift('resort', 'inkind', 7300, 'signed', 'in:costPerMeal')
    gift('bank', 'cash', 15000, 'signed')
    gift('ownerA', 'cash', 6000, 'signed')
    gift('ownerB', 'cash', 6000, 'signed')
    gift('hospital', 'cash', 45300, 'promised')
    buy('line:rent', 'ownerA', 50, 'signed')
    buy('line:rent', 'ownerB', 50, 'signed')
    buy('staff:support', 'counsel', 100, 'signed')
    buy('in:costPerMeal', 'foodbank', 50, 'signed')
    buy('line:furnishings', 'vendor', 100, 'signed')
    buy('in:X', 'vendor', 100, 'signed')
    deal('county', 'resort', 'Job training contract for parents in the program', 40000, 'signed')
    deal('resort', 'foodbank', 'Food rescue pickup contract', 6000, 'signed')
    deal('ownerA', 'bank', 'Refinance of the building', 18000, 'promised')
    deal('counsel', 'hospital', 'Clinic hours bought for family health referrals', 22000, 'promised')
  }

  // ---------- plan code: changes when any number in the plan or budget changes ----------
  function hash53(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (2097152 * (h2 >>> 0) + (h1 >>> 0))
  }
  function planCode(scenario, plan) {
    const hex = hash53(JSON.stringify({ s: scenario, p: plan })).toString(16).toUpperCase().padStart(14, '0').slice(-12)
    return hex.slice(0, 4) + '-' + hex.slice(4, 8) + '-' + hex.slice(8, 12)
  }

  // ---------- the calculation ----------
  // r is the budget result from HC.calc. opts.promised counts promised deals too.
  function calc(plan, r, opts) {
    const promised = opts && 'promised' in opts ? !!opts.promised : !!plan.promised
    const errors = {}
    const demoted = []
    const byId = {}
    plan.parties.forEach(x => { byId[x.id] = x })

    const lines = {}
    r.items.filter(i => i.group !== 'deposit').forEach(i => { lines[i.key] = { key: i.key, label: i.label, amount: i.amount, st: i.st, share: 0, bought: 0, inkind: 0 } })

    function amountOf(key, v, rule) {
      const x = HC.read(v)
      if (x.k === 'unknown') { errors[key] = 'Enter an amount.'; return 0 }
      if (x.k === 'bad') { errors[key] = 'Enter a number.'; return 0 }
      const m = HC.check(rule, x.n)
      if (m) { errors[key] = m; return 0 }
      return x.n
    }
    function counted(f, label) {
      if (f.status === 'signed') {
        if (!String(f.note || '').trim()) { demoted.push(label); return promised }
        return true
      }
      return promised && f.status === 'promised'
    }
    const name = id => (byId[id] ? byId[id].name : 'Unknown Partner')

    const parties = {}
    plan.parties.forEach(x => { parties[x.id] = { id: x.id, name: x.name, role: x.role, funder: !!x.funder, gives: 0, gets: 0, gave: [], got: [], bought: 0 } })
    const flows = []

    plan.gifts.forEach(g => {
      const amt = amountOf('gifts:' + g.id + ':amount', g.amount, 'nonneg')
      if (!byId[g.party]) errors['gifts:' + g.id + ':party'] = 'Pick a partner.'
      if (g.kind === 'inkind' && !lines[g.line]) errors['gifts:' + g.id + ':line'] = 'Pick the budget line these goods or services cover.'
      const label = name(g.party) + ' gives ' + (g.kind === 'inkind' ? 'goods or services' : 'cash')
      if (!counted(g, label) || !byId[g.party] || amt <= 0) return
      parties[g.party].gives += amt
      parties[g.party].gave.push({ to: 'Families Program', amount: amt, what: GIFT_KIND[g.kind] })
      if (g.kind === 'inkind' && lines[g.line]) lines[g.line].inkind += amt
      flows.push({ type: g.kind === 'inkind' ? 'inkind' : 'cash', from: g.party, to: 'program', amount: amt, status: g.status, line: g.line })
    })

    plan.buys.forEach(b => {
      const share = amountOf('buys:' + b.id + ':share', b.share, 'pct')
      if (!byId[b.party]) errors['buys:' + b.id + ':party'] = 'Pick a partner.'
      const ln = lines[b.line]
      if (!ln) { errors['buys:' + b.id + ':line'] = 'This budget line is not in the current housing scenario.'; return }
      const label = 'Program buys ' + ln.label + ' from ' + name(b.party)
      if (!counted(b, label) || !byId[b.party]) return
      const amt = ln.amount * share / 100
      ln.share += share
      ln.bought += amt
      if (amt <= 0) return
      parties[b.party].gets += amt
      parties[b.party].bought += amt
      parties[b.party].got.push({ from: 'Families Program', amount: amt, what: ln.label })
      flows.push({ type: 'buy', from: 'program', to: b.party, amount: amt, status: b.status, line: b.line })
    })

    plan.deals.forEach(d => {
      const amt = amountOf('deals:' + d.id + ':amount', d.amount, 'nonneg')
      if (!byId[d.from]) errors['deals:' + d.id + ':from'] = 'Pick a partner.'
      if (!byId[d.to]) errors['deals:' + d.id + ':to'] = 'Pick a partner.'
      if (byId[d.from] && d.from === d.to) errors['deals:' + d.id + ':to'] = 'A partner cannot do business with itself.'
      const label = name(d.from) + ' to ' + name(d.to) + ': ' + (d.what || 'business')
      if (!counted(d, label) || !byId[d.from] || !byId[d.to] || d.from === d.to || amt <= 0) return
      parties[d.from].gives += amt
      parties[d.from].gave.push({ to: name(d.to), amount: amt, what: d.what })
      parties[d.to].gets += amt
      parties[d.to].got.push({ from: name(d.from), amount: amt, what: d.what })
      flows.push({ type: 'deal', from: d.from, to: d.to, amount: amt, status: d.status, what: d.what })
    })

    const capKey = 'plan:cap'
    const cap = amountOf(capKey, plan.cap, 'pct')

    // program money
    const K = r.K
    const E = r.E
    const covered = flows.filter(f => f.to === 'program').reduce((a, f) => a + f.amount, 0)
    const gap = Math.max(0, K - covered)
    const surplus = Math.max(0, covered - K)
    const inkindTotal = flows.filter(f => f.type === 'inkind').reduce((a, f) => a + f.amount, 0)
    const boughtTotal = flows.filter(f => f.type === 'buy').reduce((a, f) => a + f.amount, 0)
    const open = Math.max(0, E - boughtTotal - inkindTotal)
    const held = Math.max(0, K - E)

    // every party, net
    const list = plan.parties.map(x => {
      const q = parties[x.id]
      q.net = q.gets - q.gives
      q.capShare = E > 0 ? q.bought / E * 100 : 0
      q.state = q.funder ? 'funder' : (q.net > 0.5 ? 'ahead' : (q.net < -0.5 ? 'behind' : 'even'))
      return q
    })

    // the books must balance: everything given equals everything received
    const sideTotal = flows.filter(f => f.type === 'deal').reduce((a, f) => a + f.amount, 0)
    const leftTotal = covered + sideTotal + gap
    const rightTotal = boughtTotal + inkindTotal + open + held + surplus + sideTotal
    const netSum = list.reduce((a, q) => a + q.net, 0) + (covered - boughtTotal)

    const lineList = Object.keys(lines).map(k => lines[k])
    lineList.forEach(l => { l.open = Math.max(0, l.amount - l.bought - l.inkind) })
    const over = lineList.filter(l => l.share > 100.0001 || l.bought + l.inkind > l.amount + 0.5)
    const overCap = list.filter(q => q.capShare > cap + 1e-9)
    const unverified = lineList.filter(l => l.bought > 0.5 && HC.STATUS_RANK[l.st] < 3)

    const ok = r.ok && Object.keys(errors).length === 0
    const rules = [
      { id: 'families', label: 'Families First', text: 'Counted partner money and goods cover the full funding required.', pass: ok && gap < 0.5,
        why: gap < 0.5 ? 'Covered.' : 'Short by ' + gap.toFixed(0) },
      { id: 'balance', label: 'The Books Balance', text: 'Every dollar given lands in exactly one place. Total given equals total received.', pass: Math.abs(leftTotal - rightTotal) < 0.5 && Math.abs(netSum) < 0.5,
        why: 'Given ' + leftTotal.toFixed(0) + ', received ' + rightTotal.toFixed(0) },
      { id: 'once', label: 'Nothing Counted Twice', text: 'No budget line is bought or donated past 100 percent.', pass: over.length === 0,
        list: over.map(l => l.label) },
      { id: 'cap', label: 'No Single Partner Takes the Pot', text: 'No partner wins more than the cap share of program spending.', pass: overCap.length === 0,
        list: overCap.map(q => q.name + ' ' + q.capShare.toFixed(1) + '%') },
      { id: 'papers', label: 'Signed Means a Document', text: 'A deal marked signed needs a document note, or it counts as promised.', pass: demoted.length === 0,
        list: demoted },
      { id: 'prices', label: 'Prices Checked', text: 'Every bought line has a local quote or a published reference in the budget.', pass: unverified.length === 0,
        list: unverified.map(l => l.label + ' (' + HC.STATUS_LABEL[l.st] + ')') }
    ]
    const locked = [
      { label: 'Families Never Pay', text: 'There is no way to enter a charge to a family. Counseling of every kind is free and never a condition of housing or of staying housed.' },
      { label: 'Leftover Money Stays with Families', text: 'Money above the funding required goes to housing continuity. It cannot be assigned to a partner.' },
      { label: 'Same Numbers for Everyone', text: 'The plan code changes when any number changes. Partners compare codes before they sign.' }
    ]
    const passCount = rules.filter(x => x.pass).length
    const everyoneOk = list.length > 0 && list.every(q => q.state !== 'behind')
    const win = passCount === rules.length && everyoneOk && r.complete

    // what is still uncounted
    const pending = []
    plan.gifts.forEach(g => { if (g.status !== 'signed' && (!promised || g.status === 'idea')) pending.push({ label: name(g.party) + ' gives ' + GIFT_KIND[g.kind || 'cash'].toLowerCase(), amount: HC.read(g.amount).n || 0, status: g.status, toProgram: true }) })
    plan.deals.forEach(d => { if (d.status !== 'signed' && (!promised || d.status === 'idea')) pending.push({ label: name(d.from) + ' to ' + name(d.to) + ': ' + (d.what || 'business'), amount: HC.read(d.amount).n || 0, status: d.status }) })
    pending.sort((a, b) => b.amount - a.amount)

    return {
      ok, errors, promised, cap, K, E, covered, gap, surplus, inkindTotal, boughtTotal, open, held, sideTotal,
      leftTotal, rightTotal, parties: list, flows, lines: lineList, rules, locked, passCount, everyoneOk, win, pending, demoted,
      ahead: list.filter(q => q.state !== 'behind').length
    }
  }

  return { ROLES, DEAL_STATUS, GIFT_KIND, DEMO_NOTE, makePlan, calc, planCode }
}))
