import type { Floor, GroupScore } from './types.ts'
import { wilsonInterval } from './stats.ts'

export function requiredFloor(tasksPerWeek: number, absorbableErrors: number): number {
  if (
    !Number.isSafeInteger(tasksPerWeek)
    || tasksPerWeek <= 0
    || !Number.isSafeInteger(absorbableErrors)
    || absorbableErrors < 0
    || absorbableErrors > tasksPerWeek
  ) {
    throw new RangeError('required-floor-input-invalid')
  }
  return 1 - absorbableErrors / tasksPerWeek
}

export function isFloorAttainable(floor: Floor, cases: number): boolean {
  if (
    !Number.isFinite(floor.floor)
    || floor.floor < 0
    || floor.floor > 1
    || (floor.mode !== 'point' && floor.mode !== 'lower')
  ) {
    throw new RangeError('floor-invalid')
  }
  if (!Number.isSafeInteger(cases) || cases < 0) {
    throw new RangeError('floor-cases-invalid')
  }
  if (cases === 0) return false
  return floor.mode === 'point' || wilsonInterval(1, cases).lower >= floor.floor
}

export function meetsFloor(score: GroupScore, floor: Floor): boolean {
  if (
    !Number.isFinite(floor.floor)
    || floor.floor < 0
    || floor.floor > 1
    || (floor.mode !== 'point' && floor.mode !== 'lower')
  ) {
    throw new RangeError('floor-invalid')
  }
  const observed = floor.mode === 'point' ? score.rate : score.interval.lower
  return observed + 1e-12 >= floor.floor
}
