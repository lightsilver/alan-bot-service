import { buildLocalRegressionContextReport } from '../src/testing/local-regression-context.js';

console.log(JSON.stringify({
  checked_at: new Date().toISOString(),
  report: buildLocalRegressionContextReport(),
}, null, 2));
