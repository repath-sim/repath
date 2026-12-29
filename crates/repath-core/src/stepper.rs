//! The rotor of a 28BYJ-48 behind its ULN2003 board: where the shaft is, from
//! which of the four coils have current.
//!
//! From the maker's sheet: four phases round a red common, a stride of
//! 5.625°/64 (4096 half steps a turn of the shaft), and clockwise, seen from the
//! shaft, as orange, yellow, pink and blue are energised in turn. The board puts
//! those on IN4, IN3, IN2 and IN1.
//!
//! A coil is energised while its output of the ULN2003 is low. The rotor takes
//! the way of the energised coils at once, the shorter way round. It holds with
//! no coil on, with two opposite ones, and at a jump to the opposite side,
//! which pulls no way more than the other.
//!
//! Not modelled: the time the rotor takes, so that no rate is too fast for it,
//! and the gearbox's true ratio, 63.68 to 1 where the sheet says 64.

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// Half steps in a turn of the shaft.
pub const TURN: i64 = 4096;

#[derive(Debug, Clone)]
pub struct Stepper {
    pub name: String,
    /// The outputs of IN1 to IN4: blue, pink, yellow and orange.
    inputs: [NetId; 4],
    /// The eighth of an electrical turn the rotor is at, once a coil has pulled it.
    phase: Option<i64>,
    /// Half steps from where it started, clockwise.
    position: i64,
    version: u64,
    changed_at: f64,
}

/// The eighth of a turn the coils that are on pull to, if they pull to one.
fn pulled([blue, pink, yellow, orange]: [bool; 4]) -> Option<i64> {
    match (i8::from(orange) - i8::from(pink), i8::from(yellow) - i8::from(blue)) {
        (1, 0) => Some(0),
        (1, 1) => Some(1),
        (0, 1) => Some(2),
        (-1, 1) => Some(3),
        (-1, 0) => Some(4),
        (-1, -1) => Some(5),
        (0, -1) => Some(6),
        (1, -1) => Some(7),
        _ => None,
    }
}

impl Stepper {
    pub fn new(name: impl Into<String>, inputs: [NetId; 4]) -> Self {
        Self {
            name: name.into(),
            inputs,
            phase: None,
            position: 0,
            version: 0,
            changed_at: 0.0,
        }
    }

    /// Half steps from where it started, clockwise.
    pub fn position(&self) -> i64 {
        self.position
    }

    /// Changes whenever the position does.
    pub fn version(&self) -> u64 {
        self.version
    }

    /// The instant of the last such change.
    pub fn changed_at(&self) -> f64 {
        self.changed_at
    }
}

/// The motor of a circuit by this name.
pub fn find<'a>(domain: &'a DigitalDomain, name: &str) -> Option<&'a Stepper> {
    domain.device(name)?.as_any().downcast_ref::<Stepper>()
}

impl DigitalDevice for Stepper {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "stepper"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }
    fn output_nets(&self) -> &[NetId] {
        &[]
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let on = self.inputs.map(|net| ctx.read(net) == Logic::Low);
        let Some(to) = pulled(on) else {
            return;
        };
        let Some(from) = self.phase else {
            self.phase = Some(to);
            return;
        };
        let ahead = (to - from).rem_euclid(8);
        if ahead == 0 || ahead == 4 {
            return;
        }
        self.phase = Some(to);
        self.position += if ahead < 4 { ahead } else { ahead - 8 };
        self.version += 1;
        self.changed_at = ctx.now;
    }

    fn reset(&mut self) {
        *self = Self::new(std::mem::take(&mut self.name), self.inputs);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::LogicSource;

    /// The lead of each coil, by its colour in the maker's sheet, as the input
    /// of the board it is on.
    const BLUE: usize = 0;
    const PINK: usize = 1;
    const YELLOW: usize = 2;
    const ORANGE: usize = 3;

    /// The half steps a motor comes to when these coils are on, one after another.
    fn after(steps: &[&[usize]]) -> i64 {
        let mut domain = DigitalDomain::new();
        let nets = ["blue", "pink", "yellow", "orange"].map(|net| domain.add_net(net));
        for (coil, &net) in nets.iter().enumerate() {
            let mut level = true;
            let flips = steps
                .iter()
                .enumerate()
                .filter_map(|(i, on)| {
                    let next = !on.contains(&coil);
                    let flipped = next != level;
                    level = next;
                    flipped.then_some((i + 1) as f64 * 1e-3)
                })
                .collect();
            let source = LogicSource::new(format!("S{coil}"), net, Logic::High).operated_at(flips);
            domain.add_device(Box::new(source));
        }
        domain.add_device(Box::new(Stepper::new("M1", nets)));
        domain.initialize();
        domain.settle(1.0);
        find(&domain, "M1").unwrap().position()
    }

    /// The sheet's clockwise table, eight steps of one and two coils.
    const CLOCKWISE: [&[usize]; 8] = [
        &[ORANGE],
        &[ORANGE, YELLOW],
        &[YELLOW],
        &[YELLOW, PINK],
        &[PINK],
        &[PINK, BLUE],
        &[BLUE],
        &[BLUE, ORANGE],
    ];

    #[test]
    fn the_sheets_table_turns_it_clockwise_a_half_step_at_a_time() {
        let twice: Vec<&[usize]> = CLOCKWISE.iter().chain(&CLOCKWISE).copied().collect();
        // Sixteen rows, and the first of them only takes hold.
        assert_eq!(after(&twice), 15);
    }

    #[test]
    fn the_table_backwards_turns_it_back() {
        let back: Vec<&[usize]> = CLOCKWISE.iter().rev().copied().collect();
        assert_eq!(after(&back), -7);
    }

    #[test]
    fn two_coils_at_a_time_take_full_steps() {
        // IN1 and IN2, then IN2 and IN3, and on: what `Stepper` sends by (1, 3, 2, 4).
        let steps: [&[usize]; 5] = [
            &[BLUE, PINK],
            &[PINK, YELLOW],
            &[YELLOW, ORANGE],
            &[ORANGE, BLUE],
            &[BLUE, PINK],
        ];
        assert_eq!(after(&steps), -8);
    }

    #[test]
    fn it_holds_with_no_coil_and_with_opposite_ones_and_at_a_jump_across() {
        assert_eq!(after(&[&[ORANGE], &[YELLOW], &[]]), 2);
        assert_eq!(after(&[&[ORANGE], &[ORANGE, PINK], &[YELLOW, BLUE]]), 0);
        assert_eq!(after(&[&[ORANGE], &[PINK]]), 0);
        // Having held, it goes on from where it was.
        assert_eq!(after(&[&[ORANGE], &[PINK], &[YELLOW]]), 2);
    }
}
