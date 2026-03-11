import {
  createSqliteConformanceHarness,
  definePublicLifeStoreConformanceSuite,
} from './conformance-fixtures.js';

definePublicLifeStoreConformanceSuite(
  'sqlite public-life store conformance',
  () => createSqliteConformanceHarness(),
);
