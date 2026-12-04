import type { Floor, GroupScore } from './types.ts';
export declare function requiredFloor(tasksPerWeek: number, absorbableErrors: number): number;
export declare function isFloorAttainable(floor: Floor, cases: number): boolean;
export declare function meetsFloor(score: GroupScore, floor: Floor): boolean;
