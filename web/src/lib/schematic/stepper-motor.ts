/**
 * A 28BYJ-48 stepper motor on its ULN2003 board: what it is wired by, how it is
 * drawn, and what a run reports about it.
 *
 * The board is one channel of a ULN2003 per input, sinking its coil from VCC,
 * with an LED across the coil. A channel is a switch: the coils are resistors
 * here, so its clamp diode has nothing to clamp and is left out. Where the shaft is
 * comes from the engine (`stepper` in repath-core), by which coils are on.
 *
 * Figures: 50 Ω a coil and 4096 half steps a turn (the motor's sheet). From the
 * ULN2003A's: 0.93 mA into an input at 3.85 V, on by 2.4 V at the latest, and
 * 0.9 V across an output that sinks 100 mA, about.
 */

import type { Rect } from '$lib/canvas';
import type { MatrixFrame } from './max7219';

export const STEPPER_KIND = 'stepper';
export const STEPPER_LEGS = ['IN1', 'IN2', 'IN3', 'IN4', 'VCC', 'GND'] as const;
/** The board's LEDs, one for each input in turn. */
export const STEPPER_LIGHTS = ['A', 'B', 'C', 'D'] as const;
export const STEPPER_PARTS = { coil: 50, input: 4.1e3, on: 11, threshold: [2, 1.4], led: 1600 } as const;
/**
 * The most steps a second it starts at from a standstill, and follows once
 * turning: the engine's `STARTS_AT` and `TURNS_AT`, from the motor's sheet.
 */
export const STEPPER_STARTS_AT = 600;
export const STEPPER_TURNS_AT = 1000;
/** What a run says of a motor: `fast` is the rate of the first step too fast for it, or null. */
export type StepperFrame = MatrixFrame & { fast: number | null };
/** The engine's device for motor `name`, beside its supply under the name itself. */
export const stepperDevice = (name: string) => `${name}:rotor`;
export const stepperPart = (device: string) => device.replace(/:rotor$/, '');

/** The symbol's box, the motor's shaft in it, and its legs down the left side. */
export const STEPPER_BOARD: Rect = { x: -30, y: -60, w: 90, h: 120 };
export const STEPPER_SHAFT = { x: 20, y: 0, radius: 24 };
export const STEPPER_FACE: Rect = { x: -5, y: -25, w: 50, h: 50 };
export const STEPPER_LEG_X = -40;
export const stepperLegY = (index: number) => -50 + 20 * index;

/** How far the shaft has turned, clockwise, of a frame whose first figure is its half steps. */
export const stepperDegrees = ({ lit }: MatrixFrame): number => (lit[0] * 360) / 4096;
