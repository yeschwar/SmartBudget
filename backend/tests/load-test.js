const { calculateP95 } = require('../services/performanceService');

const TARGET_URL = process.env.LOAD_TEST_URL || 'http://localhost:5000/health';
const CONCURRENT_USERS = 200;

async function runLoadTest() {
  console.log(`Starting load test: ${CONCURRENT_USERS} concurrent requests -> ${TARGET_URL}`);
  const latencies = [];
  let successCount = 0;
  let failureCount = 0;

  const startAll = performance.now();

  const tasks = Array.from({ length: CONCURRENT_USERS }, async (_, idx) => {
    const t0 = performance.now();
    try {
      const res = await fetch(TARGET_URL, {
        headers: { 'x-request-id': `load-user-${idx + 1}` },
      });
      if (res.ok) successCount++;
      else failureCount++;
    } catch (err) {
      failureCount++;
    } finally {
      latencies.push(performance.now() - t0);
    }
  });

  await Promise.all(tasks);
  const totalTimeMs = Math.round(performance.now() - startAll);
  const p95Ms = calculateP95(latencies);
  const avgMs = Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2));
  const maxMs = Number(Math.max(...latencies).toFixed(2));

  console.log('--- Load Test Summary (200 Concurrent Users) ---');
  console.log(`Total Requests: ${CONCURRENT_USERS}`);
  console.log(`Succeeded: ${successCount} | Failed: ${failureCount}`);
  console.log(`Total Wall Time: ${totalTimeMs} ms`);
  console.log(`Average Latency: ${avgMs} ms`);
  console.log(`P95 Latency: ${p95Ms} ms (SLA Target: <= 2000 ms)`);
  console.log(`Max Latency: ${maxMs} ms`);

  if (failureCount > 0 || p95Ms > 2000) {
    console.error('LOAD TEST FAILED: SLA or stability threshold violated.');
    process.exit(1);
  }

  console.log('LOAD TEST PASSED: 200 concurrent users handled with 0 failures and P95 <= 2s.');
}

runLoadTest();