import assert from 'node:assert/strict';

// Pure JS verification mirror of CLMM invariants (runs in CI via `npm test`)
function computeInit(V0, P0, Pa, Pb) {
  const sP0 = Math.sqrt(P0), sPa = Math.sqrt(Pa), sPb = Math.sqrt(Pb);
  const L = V0 / (2 * sP0 - P0 / sPb - sPa);
  const x0 = L * (1 / sP0 - 1 / sPb);
  const y0 = L * (sP0 - sPa);
  const mult = 1 / (1 - Math.sqrt(Pa / Pb));
  return { L, x0, y0, mult };
}

function evalAt(L, P, Pa, Pb) {
  const sPa = Math.sqrt(Pa), sPb = Math.sqrt(Pb);
  if (P <= Pa) return { x: L * (1 / sPa - 1 / sPb), y: 0, v: L * (1 / sPa - 1 / sPb) * P };
  if (P >= Pb) return { x: 0, y: L * (sPb - sPa), v: L * (sPb - sPa) };
  const sP = Math.sqrt(P);
  const x = L * (1 / sP - 1 / sPb);
  const y = L * (sP - sPa);
  return { x, y, v: x * P + y };
}

// Test 1: Deposit conservation x0 * P0 + y0 === V0
const init = computeInit(10000, 100, 85, 115);
assert.ok(Math.abs(init.x0 * 100 + init.y0 - 10000) < 1e-6, 'Initial value conservation failed');

// Test 2: Zero impermanent loss at entry price
const atEntry = evalAt(init.L, 100, 85, 115);
assert.ok(Math.abs(atEntry.v - 10000) < 1e-6, 'Zero IL at entry failed');

// Test 3: Impermanent loss is strictly <= 0 for any price movement away from entry
for (const p of [50, 75, 85, 92, 108, 115, 140, 200]) {
  const lp = evalAt(init.L, p, 85, 115);
  const hodl = init.x0 * p + init.y0;
  assert.ok(lp.v <= hodl + 1e-6, `IL positivity violation at price ${p}: lp=${lp.v}, hodl=${hodl}`);
}

// Test 4: Out-of-range inventory boundaries (100% base below Pa, 100% quote above Pb)
const below = evalAt(init.L, 70, 85, 115);
assert.equal(below.y, 0, 'Quote qty must be 0 below Pa');
assert.ok(below.x > init.x0, 'Base qty must increase below Pa');

const above = evalAt(init.L, 140, 85, 115);
assert.equal(above.x, 0, 'Base qty must be 0 above Pb');
assert.ok(above.y > init.y0, 'Quote qty must increase above Pb');

// Test 5: Tighter range yields higher capital efficiency multiplier
const tight = computeInit(10000, 100, 95, 105);
const wide = computeInit(10000, 100, 70, 130);
assert.ok(tight.mult > wide.mult, 'Tighter range must have higher capital efficiency');

console.log('ALL 5 CLMM MATH INVARIANT TESTS PASSED!');
console.log(`  Entry $10,000 @ $100 in [$85, $115] -> x0=${init.x0.toFixed(4)} base, y0=$${init.y0.toFixed(2)} quote, Efficiency=${init.mult.toFixed(2)}x`);
