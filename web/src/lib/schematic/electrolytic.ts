/**
 * A polarised aluminium electrolytic: a capacitor, and what ruins one.
 *
 * It is wrong way round, or over its rating. Neither is a thing a capacitor
 * element does, so the circuit has two diodes beside it that carry nothing in
 * a sound one and fail when the fault drives current through them for long
 * enough: one against the capacitor, and one into a source at its surge voltage.
 * The capacitor itself goes on as it was.
 */

export const ELECTROLYTIC_KIND = 'electrolytic';

/**
 * Volts the wrong way at which it starts to conduct. TDK's application notes
 * bear about 1.5 V for under a second, and nothing continuously.
 */
export const REVERSE_VOLTS = 1.5;

/** The surge voltage, as a share of the rated one: Nippon Chemi-Con's 1.1 to 1.15. */
export const SURGE_RATIO = 1.15;

/**
 * Seconds of heat a fault holds, so that a spike of microseconds, such as a
 * relay's kick, leaves the part alone. No maker says how long one bears a
 * voltage past its surge rating: this is chosen.
 */
export const FAULT_HEATING = 10e-3;

/** Amps through either fault that finish it: below this a resistor saves it. */
export const FAULT_CURRENT = 5e-3;

/** The drop of the diode into the surge source, which comes off the source. */
export const SURGE_DROP = 0.65;
