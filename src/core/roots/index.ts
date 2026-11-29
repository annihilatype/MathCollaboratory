/** Verified algebraic complex equations. No dependency on the UI or renderer. */
export * from './types';
export { DEFAULT_ROOT_OPTIONS, validateRootOptions } from './options';
export { compileHolomorphic, bindHolomorphic, encloseHolomorphic, type HolomorphicJet, type HolomorphicProgram, type BoundHolomorphic } from './holomorphic';
export { verifyRootBox, inspectRootBox, ROOT_EVIDENCE } from './krawczyk';
export { prepareRootIsolationTask } from './tasks';
