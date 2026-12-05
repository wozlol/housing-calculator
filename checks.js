/* Required math checks. Run in Node with: node checks.js
   The same checks run in the page on the Math checks tab. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calc.js'), require('./partners.js'))
  else root.HCChecks = factory(root.HC, root.HP)
}(typeof self !== 'undefined' ? self : this, function (HC, HP) {
  'use strict'

  function fixture() { return HC.makeScenario('apartments', true) }
  function near(a, b, tol) { return a !== null && Math.abs(a - b) <= (tol === undefined ? 0.005 : tol) }

  function run() {
    const out = []
    function t(name, pass, detail) { out.push({ name, pass: !!pass, detail: detail || '' }) }

    // Fixture, section 12 of the build instructions
    const r = HC.calc(fixture())
    t('Average residents = 8', near(r.avgRes, 8), String(r.avgRes))
    t('Resident months = 96', near(r.resMonths, 96), String(r.resMonths))
    t('Resident days = 2,920', near(r.resDays, 2920), String(r.resDays))
    t('Rent = $120,000', near(r.amounts['line:rent'], 120000), String(r.amounts['line:rent']))
    t('Staffing = $60,000', near(r.staffTotal, 60000), String(r.staffTotal))
    t('Meal purchase cost = $14,600', near(r.mealCost, 14600), String(r.mealCost))
    t('A = $194,600', near(r.A, 194600), String(r.A))
    t('E = $207,600', near(r.E, 207600), String(r.E))
    t('B = $214,600', near(r.B, 214600), String(r.B))
    t('K = $214,600', near(r.K, 214600), String(r.K))
    t('G = $0', near(r.G, 0), String(r.G))
    t('Unspent repair reserve = $7,000', near(r.unspentReserve, 7000), String(r.unspentReserve))
    t('Funding gap = $14,600', near(r.gap, 14600), String(r.gap))
    t('Spending per occupied resident month = $2,162.50', near(r.perResMonthSpend, 2162.5), String(r.perResMonthSpend))
    t('Spending per resident day is about $71.10', near(r.perResDay, 71.10, 0.005), String(r.perResDay))
    t('Funding requirement per occupied resident month is about $2,235.42', near(r.perResMonthFunding, 2235.42, 0.005), String(r.perResMonthFunding))
    t('Fixture is complete and valid', r.complete && r.ok)
    t('K = E + deposits + unspent reserve + contingency', near(r.K, r.E + r.H + r.unspentReserve + r.C))

    // Check 1
    let s = fixture()
    HC.setV(s, 'line:rent', 1100)
    let r1 = HC.calc(s)
    t('Check 1: rent up $100 raises E by $12,000', near(r1.E - r.E, 12000), String(r1.E - r.E))
    t('Check 1: rent up $100 raises K by $12,000', near(r1.K - r.K, 12000), String(r1.K - r.K))
    t('Check 1: changing rent leaves staffing unchanged', near(r1.staffTotal, r.staffTotal))

    // Check 2
    s = fixture()
    HC.setV(s, 'in:O', 0)
    const r2 = HC.calc(s)
    t('Check 2: zero occupancy keeps rent', near(r2.amounts['line:rent'], 120000))
    t('Check 2: zero occupancy keeps staffing', near(r2.staffTotal, 60000))
    t('Check 2: zero occupancy makes meal cost zero', near(r2.mealCost, 0))
    t('Check 2: per-resident outputs are not applicable', r2.perResMonthSpend === null && r2.perResDay === null && r2.perResMonthFunding === null)
    t('Check 2: no infinity or NaN anywhere in results', [r2.E, r2.K, r2.gap, r2.A].every(x => Number.isFinite(x)))

    // Check 3
    s = fixture()
    HC.setV(s, 'in:X', 15000)
    const r3 = HC.calc(s)
    t('Check 3: X = $15,000 makes G = $5,000', near(r3.G, 5000), String(r3.G))
    t('Check 3: E = $219,600', near(r3.E, 219600), String(r3.E))
    t('Check 3: K = $219,600 (repairs not added twice)', near(r3.K, 219600), String(r3.K))
    t('Check 3: unspent reserve = $0', near(r3.unspentReserve, 0))

    // Check 4
    s = fixture()
    HC.setV(s, 'in:donatedShare', 100)
    HC.setV(s, 'in:supplementsPerDay', 2)
    HC.setV(s, 'in:foodLogisticsMonthly', 300)
    const r4 = HC.calc(s)
    t('Check 4: 100 percent donated makes meal purchase cost zero', near(r4.mealCost, 0))
    t('Check 4: supplements remain ($2 x 2,920 = $5,840)', near(r4.supplements, 5840), String(r4.supplements))
    t('Check 4: food transport and storage remain ($300 x 12 = $3,600)', near(r4.logistics, 3600), String(r4.logistics))

    // Check 5
    const bad = (mod, key) => {
      const c = fixture()
      mod(c)
      const x = HC.calc(c)
      return !x.ok && !!x.errors[key]
    }
    t('Check 5: negative rent rejected', bad(c => HC.setV(c, 'line:rent', -1), 'line:rent'))
    t('Check 5: negative staff salary rejected', bad(c => HC.setV(c, 'staff:support:salary', -5), 'staff:support:salary'))
    t('Check 5: occupancy over 100 rejected', bad(c => HC.setV(c, 'in:O', 120), 'in:O'))
    t('Check 5: negative occupancy rejected', bad(c => HC.setV(c, 'in:O', -1), 'in:O'))
    t('Check 5: donated share over 100 rejected', bad(c => HC.setV(c, 'in:donatedShare', 101), 'in:donatedShare'))
    t('Check 5: contingency over 100 rejected', bad(c => HC.setV(c, 'in:T', 150), 'in:T'))
    t('Check 5: zero duration rejected', bad(c => HC.setV(c, 'in:M', 0), 'in:M'))
    t('Check 5: negative duration rejected', bad(c => HC.setV(c, 'in:M', -3), 'in:M'))
    t('Check 5: zero units rejected', bad(c => HC.setV(c, 'in:U', 0), 'in:U'))
    t('Check 5: fractional units rejected', bad(c => HC.setV(c, 'in:U', 2.5), 'in:U'))
    t('Check 5: text in a number field rejected', bad(c => HC.setV(c, 'line:rent', 'abc'), 'line:rent'))
    s = fixture()
    HC.setV(s, 'line:utilities', 250)
    const r5 = HC.calc(s)
    t('Check 5: changing one cost does not change staffing', near(r5.staffTotal, 60000))
    t('Check 5: changing one cost does not change units or occupancy', r5.cap.U === 10 && r5.cap.O === 80)

    // Check 6
    s = fixture()
    s.lines.find(l => l.id === 'insurance').v = null
    const r6 = HC.calc(s)
    t('Check 6: a blank required cost makes the budget incomplete', !r6.complete && r6.unknown.some(u => u.key === 'line:insurance'))
    const blank = HC.calc(HC.makeScenario('apartments', false))
    t('Check 6: a fully blank scenario is incomplete, not a zero-cost budget', !blank.complete && blank.unknown.length > 10)
    t('Check 6: a blank scenario has no per-resident figures', blank.perResMonthSpend === null)
    t('Check 6: a blank scenario has no funding gap', blank.gap === null)
    s = fixture()
    HC.setV(s, 'in:F', null)
    t('Unknown committed funding gives no gap', HC.calc(s).gap === null)

    // Extra checks
    s = fixture()
    HC.setV(s, 'in:T', 10)
    const rt = HC.calc(s)
    t('Contingency 10 percent = $20,760 and stays out of spending E', near(rt.C, 20760) && near(rt.E, 207600), String(rt.C))
    s = fixture()
    HC.setV(s, 'in:U', 20)
    const ru = HC.calc(s)
    t('Doubling units doubles rent but not staffing', near(ru.amounts['line:rent'], 240000) && near(ru.staffTotal, 60000))
    s = HC.makeScenario('prefab', true)
    const rp = HC.calc(s)
    t('Prefab demo counts capital and furnishings as startup spending S ($255,000)', near(rp.S, 255000), String(rp.S))
    const copy = HC.calc(JSON.parse(JSON.stringify(fixture())))
    t('A saved and reloaded scenario gives the same results', near(copy.K, r.K))
    s = fixture()
    HC.setV(s, 'in:F', 150000)
    const cg = HC.closeGap(s)
    const rentOpt = cg.find(o => o.id === 'rent')
    s = fixture()
    if (rentOpt && rentOpt.reachable) HC.setV(s, 'line:rent', rentOpt.to)
    t('Rent option closes the gap when applied', !!rentOpt && rentOpt.reachable && near(HC.calc(s).gap, 0, 0.5), rentOpt ? String(rentOpt.to) : 'no option')
    // Families
    t('Families housed = homes x occupancy (8)', near(r.avgFamilies, 8), String(r.avgFamilies))
    s = fixture()
    HC.setV(s, 'line:childcare', 500)
    const rc = HC.calc(s)
    t('Childcare $500 per family month adds $48,000 (8 families x 12 months)', near(rc.K - r.K, 48000), String(rc.K - r.K))
    t('Counseling staff rows exist and are free to families', HC.COUNSEL_STAFF.every(c => s.staff.some(x => x.id === c[0])) && HC.COUNSEL_STAFF.every(c => /free, never required/.test(c[1])))

    // Partners, demonstration plan on the demonstration budget
    const plan = () => HP.makePlan(true)
    const sg = HP.calc(plan(), r)
    const party = (res, id) => res.parties.find(q => q.id === id)
    t('Partners: signed money and goods = $169,300', near(sg.covered, 169300), String(sg.covered))
    t('Partners: families gap with signed deals = $45,300', near(sg.gap, 45300), String(sg.gap))
    t('Partners: the books balance (given = received)', near(sg.leftTotal, sg.rightTotal) && sg.rules.find(x => x.id === 'balance').pass, sg.leftTotal + ' vs ' + sg.rightTotal)
    t('Partners: owner A net = +$54,000 with signed deals', near(party(sg, 'ownerA').net, 54000), String(party(sg, 'ownerA').net))
    t('Partners: bank is behind with signed deals only', party(sg, 'bank').state === 'behind')
    const sp = HP.calc(plan(), r, { promised: true })
    t('Partners: with promised deals the gap is $0', near(sp.gap, 0), String(sp.gap))
    t('Partners: owner A net = +$36,000 with promised deals', near(party(sp, 'ownerA').net, 36000), String(party(sp, 'ownerA').net))
    t('Partners: with promised deals every partner is ahead, even or a public funder', sp.everyoneOk)
    t('Partners: demonstration prices fail the prices rule', !sp.rules.find(x => x.id === 'prices').pass)
    t('Partners: the books balance with promised deals', near(sp.leftTotal, sp.rightTotal), sp.leftTotal + ' vs ' + sp.rightTotal)
    s = fixture()
    HC.setV(s, 'line:rent', 1100)
    const sr = HP.calc(plan(), HC.calc(s))
    t('Partners: rent up $100 gives owner A $6,000 more business (half the homes)', near(party(sr, 'ownerA').net - party(sg, 'ownerA').net, 6000))
    let pl = plan()
    pl.buys.find(b => b.party === 'ownerA').share = 100
    const so = HP.calc(pl, r)
    t('Partners: buying rent past 100% fails Nothing counted twice', !so.rules.find(x => x.id === 'once').pass)
    t('Partners: buying rent past 100% breaks the balance', !so.rules.find(x => x.id === 'balance').pass)
    t('Partners: one owner with all the rent fails the cap', !so.rules.find(x => x.id === 'cap').pass)
    pl = plan()
    pl.gifts.find(g => g.kind === 'inkind').amount = 20000
    t('Partners: donated meals worth more than the meal line fail Nothing counted twice', !HP.calc(pl, r).rules.find(x => x.id === 'once').pass)
    pl = plan()
    pl.gifts.find(g => g.party === 'county').note = ''
    const sn = HP.calc(pl, r)
    t('Partners: a signed deal with no document note is not counted', near(sn.covered, 59300) && !sn.rules.find(x => x.id === 'papers').pass, String(sn.covered))
    pl = plan()
    pl.gifts.push({ id: 'big', party: 'resort', kind: 'cash', line: '', amount: 100000, status: 'signed', note: 'test' })
    const ss = HP.calc(pl, r)
    t('Partners: money above the requirement becomes surplus kept for families', near(ss.surplus, 54700), String(ss.surplus))
    t('Partners: surplus does not raise any partner net', ss.parties.every(q => q.id === 'resort' ? near(q.net, party(sg, 'resort').net - 100000) : near(q.net, party(sg, q.id).net)))
    pl = plan()
    pl.gifts[0].amount = -5
    t('Partners: a negative gift is rejected', !HP.calc(pl, r).ok)
    s = fixture()
    HC.setV(s, 'in:O', 0)
    const sz = HP.calc(plan(), HC.calc(s))
    t('Partners: zero occupancy gives no NaN or infinity', [sz.covered, sz.gap, sz.leftTotal, sz.rightTotal].concat(sz.parties.map(q => q.net), sz.parties.map(q => q.capShare)).every(x => Number.isFinite(x)))
    const c1 = HP.planCode(fixture(), plan())
    t('Plan code is the same for the same plan', c1 === HP.planCode(fixture(), plan()), c1)
    pl = plan()
    pl.gifts[0].amount = 110001
    s = fixture()
    HC.setV(s, 'line:rent', 1001)
    t('Plan code changes when a partner amount or a budget number changes', HP.planCode(fixture(), pl) !== c1 && HP.planCode(s, plan()) !== c1)
    return out
  }

  return { run }
}))

if (typeof module === 'object' && module.exports && require.main === module) {
  const res = module.exports.run()
  let fail = 0
  res.forEach(x => {
    if (!x.pass) fail++
    console.log((x.pass ? 'PASS  ' : 'FAIL  ') + x.name + (x.pass ? '' : '  [' + x.detail + ']'))
  })
  console.log('\n' + (res.length - fail) + ' of ' + res.length + ' checks passed')
  process.exit(fail ? 1 : 0)
}
