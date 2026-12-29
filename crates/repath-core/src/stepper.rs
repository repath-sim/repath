//! The rotor of a 28BYJ-48 behind its ULN2003 board: where the shaft is, from
//! which of the four coils have current.
//!
//! From the maker's sheet: four phases round a red common, a stride of
//! 5.625°/64 (4096 half steps a turn of the shaft), and clockwise, seen from the
//! shaft, as orange, yellow, pink and blue are energised in turn. The board puts
//! those on IN4, IN3, IN2 and IN1.
//!
//! A coil is energised while its output of the ULN2003 is low. A change of the
//! coils asks the rotor for one step, the shorter way round to what they pull
//! to. It holds with no coil on, with two opposite ones, and at a jump to the
//! opposite side, which pulls no way more than the other.
//!
//! A step is lost if it comes too soon: the sheet's idle in-traction frequency
//! is the most it starts at from a standstill ([`STARTS_AT`]), and its idle
//! out-traction frequency the most it follows once turning ([`TURNS_AT`]). The
//! sheet does not say how fast it may go from the one to the other: here each
//! step may come in no less than half the time of the one before.
//!
//! Not modelled: the time the rotor takes over a step, what a load does to
//! those rates, and the gearbox's true ratio, 63.68 to 1 where the sheet says
//! 64.

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// Half steps in a turn of the shaft.
pub const TURN: i64 = 4096;

/// Steps a second from a standstill. The sheet gives it as "more than".
pub const STARTS_AT: f64 = 600.0;
/// Steps a second once turning, "more than" as well.
pub const TURNS_AT: f64 = 1000.0;
/// How long a change of the coils waits for the rest of it: a program writes
/// their pins one after another.
const SETTLE: f64 = 50e-6;
/// A clock that counts in microseconds can bring a step a little early.
const SLACK: f64 = 0.99;

#[derive(Debug, Clone)]
pub struct Stepper {
    pub name: String,
    /// The outputs of IN1 to IN4 (blue, pink, yellow and orange), and the net
    /// it wakes itself by.
    nets: [NetId; 5],
    wake_level: Logic,
    /// When the change of the coils that is settling began.
    changing: Option<f64>,
    /// The eighth of an electrical turn the coils last pulled to.
    phase: Option<i64>,
    /// Half steps from where it started, clockwise.
    position: i64,
    /// When the last step was asked for, how long after the one before, and
    /// whether the rotor took it.
    asked_at: f64,
    asked_after: f64,
    followed: bool,
    /// The rate of the first step that was lost, in steps a second.
    too_fast: Option<f64>,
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
    pub fn new(name: impl Into<String>, inputs: [NetId; 4], wake: NetId) -> Self {
        let [blue, pink, yellow, orange] = inputs;
        Self {
            name: name.into(),
            nets: [blue, pink, yellow, orange, wake],
            wake_level: Logic::Low,
            changing: None,
            phase: None,
            position: 0,
            asked_at: f64::NEG_INFINITY,
            asked_after: f64::INFINITY,
            followed: false,
            too_fast: None,
            version: 0,
            changed_at: 0.0,
        }
    }

    /// Half steps from where it started, clockwise.
    pub fn position(&self) -> i64 {
        self.position
    }

    /// The rate of the first step that came too soon to be taken, in steps a
    /// second.
    pub fn too_fast(&self) -> Option<f64> {
        self.too_fast
    }

    /// Changes whenever the position or `too_fast` does.
    pub fn version(&self) -> u64 {
        self.version
    }

    /// The instant of the last such change.
    pub fn changed_at(&self) -> f64 {
        self.changed_at
    }

    /// The coils pull to `to`, as they have since `at`.
    fn step(&mut self, to: i64, at: f64, now: f64) {
        let Some(from) = self.phase else {
            // What the rotor takes hold by starts the clock: a program that
            // goes on at once is stepping from then.
            self.phase = Some(to);
            self.asked_at = at;
            return;
        };
        let ahead = (to - from).rem_euclid(8);
        if ahead == 0 || ahead == 4 {
            return;
        }
        self.phase = Some(to);
        let after = at - self.asked_at;
        self.followed = after * STARTS_AT >= SLACK
            || (self.followed && after * TURNS_AT >= SLACK && self.asked_after <= 2.0 * after);
        self.asked_at = at;
        self.asked_after = after;
        if self.followed {
            self.position += if ahead < 4 { ahead } else { ahead - 8 };
        } else if self.too_fast.is_none() {
            self.too_fast = Some(1.0 / after);
        } else {
            return;
        }
        self.version += 1;
        self.changed_at = now;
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
        &self.nets
    }
    fn output_nets(&self) -> &[NetId] {
        &self.nets[4..]
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let [blue, pink, yellow, orange, wake] = self.nets;
        let to = pulled([blue, pink, yellow, orange].map(|net| ctx.read(net) == Logic::Low));
        match self.changing {
            None if to.is_some() && to != self.phase => {
                self.changing = Some(ctx.now);
                self.wake_level =
                    if self.wake_level == Logic::High { Logic::Low } else { Logic::High };
                ctx.drive_at(0, wake, self.wake_level, ctx.now + SETTLE);
            }
            Some(since) if ctx.now >= since + SETTLE => {
                self.changing = None;
                if let Some(to) = to {
                    self.step(to, since, ctx.now);
                }
            }
            _ => {}
        }
    }

    fn reset(&mut self) {
        let [blue, pink, yellow, orange, wake] = self.nets;
        *self = Self::new(std::mem::take(&mut self.name), [blue, pink, yellow, orange], wake);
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

    /// A motor whose coils are on as said from each instant on, and where it
    /// has come to with the rate it could not follow.
    fn driven(steps: &[(f64, &[usize])]) -> (i64, Option<f64>) {
        let mut domain = DigitalDomain::new();
        let nets = ["blue", "pink", "yellow", "orange"].map(|net| domain.add_net(net));
        let wake = domain.add_net("wake");
        for (coil, &net) in nets.iter().enumerate() {
            let mut level = true;
            let flips = steps
                .iter()
                .filter_map(|&(at, on)| {
                    let next = !on.contains(&coil);
                    let flipped = next != level;
                    level = next;
                    flipped.then_some(at)
                })
                .collect::<Vec<_>>();
            let source = LogicSource::new(format!("S{coil}"), net, Logic::High).operated_at(flips);
            domain.add_device(Box::new(source));
        }
        domain.add_device(Box::new(Stepper::new("M1", nets, wake)));
        domain.initialize();
        domain.settle(1.0);
        let motor = find(&domain, "M1").unwrap();
        (motor.position(), motor.too_fast())
    }

    /// The half steps a motor comes to when these coils are on, one after
    /// another, slowly enough for it.
    fn after(steps: &[&[usize]]) -> i64 {
        let timed: Vec<_> =
            steps.iter().enumerate().map(|(i, &on)| ((i + 1) as f64 * 2e-3, on)).collect();
        driven(&timed).0
    }

    /// The clockwise table, a step after each of `gaps`, in milliseconds. The
    /// first coil only takes hold, a while before.
    fn paced(gaps: &[f64]) -> (i64, Option<f64>) {
        let mut at = 0.01;
        let mut timed = vec![(at, CLOCKWISE[0])];
        for (i, gap) in gaps.iter().enumerate() {
            at += gap * 1e-3;
            timed.push((at, CLOCKWISE[(i + 1) % 8]));
        }
        driven(&timed)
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
        let steps: [&[usize]; 5] =
            [&[BLUE, PINK], &[PINK, YELLOW], &[YELLOW, ORANGE], &[ORANGE, BLUE], &[BLUE, PINK]];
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

    #[test]
    fn from_a_standstill_it_takes_600_steps_a_second_and_no_more() {
        assert_eq!(paced(&[2.0; 6]), (6, None));
        assert_eq!(paced(&[1.7; 6]), (6, None));
        // Every one too soon: it hums where it took hold.
        let (position, rate) = paced(&[1.0; 6]);
        assert_eq!(position, 0);
        assert!((rate.unwrap() - 1000.0).abs() < 1.0, "{rate:?}");
    }

    #[test]
    fn turning_it_can_be_brought_up_to_1000_steps_a_second() {
        assert_eq!(paced(&[2.0, 1.6, 1.4, 1.2, 1.1, 1.0, 1.0]), (7, None));
        let (position, rate) = paced(&[2.0, 1.6, 1.2, 0.9]);
        assert_eq!(position, 3);
        assert!((rate.unwrap() - 1111.0).abs() < 1.0, "{rate:?}");
        // From slow steps it has come to rest between, there is no jump to it.
        assert_eq!(paced(&[10.0, 10.0, 1.1]).0, 2);
    }

    #[test]
    fn having_lost_a_step_it_goes_on_with_slower_ones() {
        assert_eq!(paced(&[2.0, 0.5, 0.5, 4.0, 2.0]).0, 3);
    }

    #[test]
    fn pins_written_one_after_another_are_one_step() {
        // IN1 and IN2, then IN2 and IN3 with 5 µs between the two writes, which
        // for that long leaves one coil, or three.
        let steps: [(f64, &[usize]); 5] = [
            (0.01, &[BLUE, PINK]),
            (0.012, &[PINK]),
            (0.012005, &[PINK, YELLOW]),
            (0.014, &[PINK, YELLOW, ORANGE]),
            (0.014005, &[YELLOW, ORANGE]),
        ];
        assert_eq!(driven(&steps), (-4, None));
    }
}
