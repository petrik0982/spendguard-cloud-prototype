import test from 'node:test';
import assert from 'node:assert/strict';
test('prototype declares demo-only transaction boundary', async()=>{
  const fs=await import('node:fs/promises');
  const readme=await fs.readFile(new URL('../README.md',import.meta.url),'utf8');
  assert.match(readme,/does not sign transactions/i);
  assert.match(readme,/demo\/test mode only/i);
});
