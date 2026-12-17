const test = require('node:test');
const assert = require('node:assert/strict');
const {check, transitions} = require('../src/direct');
test('unauthenticated health checks and network failure', async () => {
  const r = await check(async url => {
    if (url.includes('feishu')) throw Error();
    return { status:401 };
  });
  assert.deepEqual(r.map(x => x.ok), [true,true,false]);
});
test('debounce, retry and deduplicate bridge alerts', async () => {
  const calls = [];
  const update = transitions(async msg => {
    calls.push(msg);
    if (calls.length === 1) throw Error('offline');
  });
  const bad = [{name:'Codex', ok:false}];
  await update(bad);
  await update(bad);
  assert.equal(calls.length,0);
  await assert.rejects(update(bad));
  await update(bad);
  await update(bad);
  assert.equal(calls.length,2);
  await update([]);
  await update([]);
  assert.equal(calls.length,3);
});
