// A failed build alone is not proof of a functioning gate. Require each
// isolated change to be rejected by the intended check.
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

for(const [probe, reason] of [
  ['field', 'Changed component signature'],
  ['status', 'Domain type or enum changed'],
  ['literal', 'UI strings and field names must reference resources or constants'],
]) {
  const run = spawnSync(process.execPath, ['tests/contracts.mjs',probe], {encoding:'utf8'})
  assert.equal(run.status,1,probe)
  assert.ok(run.stderr.includes(reason),probe + ' must fail for ' + reason)
  console.log('PASS Web rejected simulated',probe,'drift')
}
