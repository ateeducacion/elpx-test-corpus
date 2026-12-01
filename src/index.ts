// Library entry: read packages the way the corpus does, and compare them semantically.
export { CASES } from './cases.ts';
export { buildAll, type Entry, type Expected, SCHEMA_VERSION } from './corpus.ts';
export {
  compare,
  detectVariant,
  fingerprint,
  openPackage,
  type Summary,
  summarize,
  type Variant,
  VOLATILE_METADATA,
} from './summary.ts';
