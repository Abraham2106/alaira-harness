/** System time and random identifiers (adapter, ADR-D5); bound only in composition roots. */
import { randomUUID } from 'node:crypto'
import type { Clock, IdSource } from './clock.ts'

export const SYSTEM_CLOCK: Clock = Object.freeze({ now: () => new Date().toISOString() })
export const RANDOM_IDS: IdSource = Object.freeze({ next: () => randomUUID() })
