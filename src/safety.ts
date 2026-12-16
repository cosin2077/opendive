export { normalizeForDeny, normalizeSafetyText } from "./safety/normalize.js"
export { isRiskyText, isSafeBackOut } from "./safety/rules.js"
export { createSafetyGate, elementLabel, hitTestElement, type SafetyGateOptions } from "./safety/gate.js"
export type { SafetyVerdict } from "./orchestration/types.js"
