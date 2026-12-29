//! Noise analysis: what a circuit's own parts put on an output, against
//! frequency.
//!
//! Each noisy part is a set of small independent generators, a current across
//! two nodes or a voltage in a branch, with a density in A²/Hz or V²/Hz.
//! Independent means their powers add, each through its own gain to the output,
//! and all of those gains come out of one solve of the transposed small-signal
//! system (the adjoint): `Aᵀz = c` with `c` picking the output, after which a
//! generator from `p` to `m` reaches the output by `z[m] − z[p]`, and a unit
//! source driving the circuit by the same expression at its own rows. So a
//! frequency costs one factorization, however many parts there are.
//!
//! The total over the band is the integral of the density, taken as a power law
//! between neighbouring frequencies, which is exact for white noise, 1/f and
//! the slopes of a filter. Where that is not good enough — a resonance between
//! two points of the sweep — the sweep is divided until it is.

use crate::circuit::Circuit;
use crate::complex::{C64, ComplexSystem};
use crate::element::{AcCtx, node_index};
use crate::linalg::SolveError;
use crate::solver::{AcConfig, Culprits, FLOATING_HOLD, MAX_AC_POINTS, SimError, Simulator, Stats};
use serde::Serialize;

/// Boltzmann's constant, J/K.
pub const BOLTZMANN: f64 = 1.380_649e-23;

/// The elementary charge, C.
pub const CHARGE: f64 = 1.602_176_634e-19;

/// How far the integral of one interval may move on being divided, as a share
/// of the interval's own noise or of an average interval's, whichever is more.
const TOLERANCE: f64 = 1e-4;

/// How many times an interval of the sweep may be divided in three. Sixteen take
/// half a decade below a part in 10⁷, narrower than the peak of a Q of a million.
const DEPTH: usize = 16;

/// What a generator is, which is how a part's share is broken down.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum NoiseKind {
    /// A resistance, or a MOSFET's channel: 4kT times its conductance.
    Thermal,
    /// Current crossing a junction: 2qI.
    Shot,
    /// The excess that falls as 1/f.
    Flicker,
    /// An op-amp's input noise voltage, as its data sheet gives it.
    Voltage,
    /// An op-amp's input noise current.
    Current,
}

/// One noise generator of a part at one frequency.
#[derive(Debug, Clone, Copy)]
pub struct Generator {
    pub kind: NoiseKind,
    /// The matrix rows it drives: the two ends of a current, or the one branch
    /// row of a voltage and `None`.
    pub from: Option<usize>,
    pub to: Option<usize>,
    /// One-sided power density, A²/Hz or V²/Hz.
    pub density: f64,
}

impl Generator {
    /// The thermal noise of a conductance `g` between two nodes.
    pub fn thermal(from: Option<usize>, to: Option<usize>, g: f64, temp: f64) -> Self {
        Self { kind: NoiseKind::Thermal, from, to, density: 4.0 * BOLTZMANN * temp * g }
    }
}

/// What a part needs to say what noise it makes.
pub struct NoiseCtx<'a> {
    /// The operating point the circuit is linearized at.
    pub x: &'a [f64],
    /// Angular frequency, radians per second.
    pub omega: f64,
    /// Kelvin, for a part that carries no temperature of its own.
    pub temp: f64,
    pub gmin: f64,
}

impl NoiseCtx<'_> {
    pub fn hz(&self) -> f64 {
        self.omega / std::f64::consts::TAU
    }

    /// The voltage of a node at the operating point.
    pub fn voltage(&self, node: usize) -> f64 {
        node_index(node).map_or(0.0, |i| self.x[i])
    }
}

/// What a noise analysis is asked.
#[derive(Debug, Clone, PartialEq)]
pub struct NoiseConfig {
    /// The band, and how finely to sweep it.
    pub band: AcConfig,
    /// The node the noise is measured at, and the one it is measured against.
    /// Ground where the second is `None`.
    pub output: (String, Option<String>),
    /// The voltage or current source to refer the noise back to.
    pub input: Option<String>,
}

/// One part's noise of one kind, over the band.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Contribution {
    pub element: String,
    pub kind: NoiseKind,
    /// V² at the output.
    pub power: f64,
}

/// Result of a noise analysis. Densities and totals are powers; their square
/// roots are the volts per root hertz and volts rms a data sheet quotes.
#[derive(Debug, Clone, Default)]
pub struct NoiseResult {
    pub frequencies: Vec<f64>,
    /// V²/Hz at the output.
    pub output: Vec<f64>,
    /// Magnitude of the gain from the input source to the output, where one was
    /// named: V/V from a voltage source, V/A from a current source.
    pub gain: Option<Vec<f64>>,
    /// Density at the input, V²/Hz or A²/Hz. Infinite where nothing gets
    /// through from the source.
    pub input: Option<Vec<f64>>,
    /// V² at the output over the band.
    pub total: f64,
    /// As [`crate::solver::OperatingPoint::logic_unread`], of the point around.
    pub logic_unread: bool,
    /// The same referred to the input, V² or A². `None` without an input, or
    /// with one the output does not hear at some frequency of the band.
    pub input_total: Option<f64>,
    /// Largest first; they add up to `total`.
    pub contributions: Vec<Contribution>,
}

/// The circuit's noise at one frequency.
struct Point {
    hz: f64,
    /// V²/Hz at the output from each slot of [`Sources`].
    by_slot: Vec<f64>,
    /// Gain squared from the input source.
    gain: f64,
    /// Whether it belongs on the curve handed back: a frequency of the sweep
    /// asked for, or one of an interval that had to be divided.
    shown: bool,
}

impl Point {
    fn output(&self) -> f64 {
        self.by_slot.iter().sum()
    }
}

/// ∫ S df between two frequencies, taking S as a power law between them, or as
/// a straight line where one end is zero.
fn segment(f1: f64, s1: f64, f2: f64, s2: f64) -> f64 {
    if !(s1 > 0.0 && s2 > 0.0) {
        return 0.5 * (s1 + s2) * (f2 - f1);
    }
    let span = (f2 / f1).ln();
    // With S = S1·(f/f1)^b the integral is S1·f1·(e^y − 1)/(b + 1), y = (b+1)·span.
    let y = (s2 / s1).ln() + span;
    let shape = if y.abs() < 1e-8 { 1.0 + 0.5 * y } else { y.exp_m1() / y };
    s1 * f1 * span * shape
}

/// The output noise and the input-referred noise between two points.
fn areas(a: &Point, b: &Point) -> (f64, f64) {
    let output = a.by_slot.iter().zip(&b.by_slot).map(|(&s1, &s2)| segment(a.hz, s1, b.hz, s2));
    let referred = if a.gain > 0.0 && b.gain > 0.0 {
        a.by_slot
            .iter()
            .zip(&b.by_slot)
            .map(|(&s1, &s2)| segment(a.hz, s1 / a.gain, b.hz, s2 / b.gain))
            .sum()
    } else {
        0.0
    };
    (output.sum(), referred)
}

/// Where the circuit's generators are, and the system they are solved in.
struct Sources<'a> {
    circuit: &'a Circuit,
    x: Vec<f64>,
    temp: f64,
    gmin: f64,
    sys: ComplexSystem,
    z: Vec<C64>,
    generators: Vec<Generator>,
    /// The part and kind each slot belongs to, and the slot of each generator,
    /// both fixed by the first frequency.
    slots: Vec<(usize, NoiseKind)>,
    slot_of: Vec<usize>,
    /// The output as the right-hand side of the adjoint, and the input's rows.
    pick: Vec<C64>,
    drive: Option<(Option<usize>, Option<usize>)>,
}

impl Sources<'_> {
    fn at(&mut self, hz: f64, shown: bool) -> Result<Point, SimError> {
        let omega = std::f64::consts::TAU * hz;
        let node_rows = self.circuit.node_count().saturating_sub(1);
        let mut held = Vec::new();
        let solved = loop {
            self.sys.clear();
            self.circuit.ac_stamp_all(&mut self.sys, &AcCtx { omega, gmin: self.gmin });
            for &row in &held {
                self.sys.add(Some(row), Some(row), C64::real(FLOATING_HOLD));
            }
            let solved = self.sys.solve_transposed_into(&self.pick, &mut self.z);
            let free = self.sys.undetermined();
            match free.into_iter().find(|u| *u < node_rows && !held.contains(u)) {
                Some(row) if solved.is_err() => held.push(row),
                _ => break solved,
            }
        };
        solved.map_err(|e| match e {
            SolveError::NonFinite => {
                SimError::NonFinite { time: 0.0, culprits: Culprits::default() }
            }
            SolveError::Singular { row } => {
                let names = self.circuit.unknown_names();
                SimError::Singular {
                    unknown: names.get(row).cloned().unwrap_or_else(|| format!("#{row}")),
                    culprits: Culprits::default(),
                }
            }
        })?;

        let ctx = NoiseCtx { x: &self.x, omega, temp: self.temp, gmin: self.gmin };
        self.generators.clear();
        let first = self.slot_of.is_empty();
        for (index, element) in self.circuit.elements().iter().enumerate() {
            let before = self.generators.len();
            element.noise(&ctx, &mut self.generators);
            if first {
                for generator in &self.generators[before..] {
                    let key = (index, generator.kind);
                    let slot = self.slots.iter().position(|&s| s == key).unwrap_or_else(|| {
                        self.slots.push(key);
                        self.slots.len() - 1
                    });
                    self.slot_of.push(slot);
                }
            }
        }

        let z = &self.z;
        let through = |from: Option<usize>, to: Option<usize>| {
            let at = |row: Option<usize>| row.map_or(C64::ZERO, |i| z[i]);
            (at(to) - at(from)).norm_squared()
        };
        let mut by_slot = vec![0.0; self.slots.len()];
        for (generator, &slot) in self.generators.iter().zip(&self.slot_of) {
            by_slot[slot] += generator.density * through(generator.from, generator.to);
        }
        let gain = self.drive.map_or(0.0, |(from, to)| through(from, to));
        Ok(Point { hz, by_slot, gain, shown })
    }
}

impl Simulator {
    /// The noise at an output over a band, from the thermal, shot and flicker
    /// generators of every part, linearized about the operating point.
    pub fn noise_sweep(
        &mut self,
        circuit: &mut Circuit,
        cfg: &NoiseConfig,
    ) -> Result<NoiseResult, SimError> {
        cfg.band.validate()?;
        let n = self.prepare(circuit)?;
        circuit.reset();
        self.bring_up_digital(circuit)?;
        let mut stats = Stats::default();
        let logic_unread =
            self.solve_bias(circuit, &mut stats).map_err(|e| self.explain(circuit, e))?;

        let names = circuit.unknown_names();
        let mut pick = vec![C64::ZERO; n];
        let row = |node: &str| {
            if crate::netlist::is_ground(node) {
                return Ok(None);
            }
            let label = format!("v({node})");
            names.iter().position(|name| *name == label).map(Some).ok_or_else(|| {
                SimError::Invalid { reason: format!("there is no node called \"{node}\"") }
            })
        };
        if let Some(plus) = row(&cfg.output.0)? {
            pick[plus] += C64::ONE;
        }
        if let Some(minus) = cfg.output.1.as_deref().map(row).transpose()?.flatten() {
            pick[minus] -= C64::ONE;
        }
        if pick.iter().all(|&v| v == C64::ZERO) {
            return Err(SimError::Invalid {
                reason: "the output is one node against itself".to_string(),
            });
        }
        let drive = match &cfg.input {
            None => None,
            Some(name) => Some(
                circuit
                    .elements()
                    .iter()
                    .find(|element| element.name() == name)
                    .and_then(|element| element.drive_rows())
                    .ok_or_else(|| SimError::Invalid {
                        reason: format!("there is no source called \"{name}\""),
                    })?,
            ),
        };

        let mut sources = Sources {
            temp: circuit.temperature,
            gmin: self.config.gmin,
            circuit,
            x: self.x.clone(),
            sys: ComplexSystem::new(n),
            z: Vec::new(),
            generators: Vec::new(),
            slots: Vec::new(),
            slot_of: Vec::new(),
            pick,
            drive,
        };

        let mut points = Vec::new();
        for hz in cfg.band.frequencies() {
            points.push(sources.at(hz, true)?);
        }

        // What an average interval of the sweep holds, below which an interval
        // is not worth dividing for its own sake.
        let mut floor = (0.0, 0.0);
        for pair in points.windows(2) {
            let (output, referred) = areas(&pair[0], &pair[1]);
            floor.0 += output;
            floor.1 += referred;
        }
        let intervals = points.len().saturating_sub(1).max(1) as f64;
        let floor = (floor.0 / intervals, floor.1 / intervals);

        // Each interval against itself in three parts, at its thirds rather
        // than its middle alone: a peak can sit so that one point between two
        // ends lands on the power law through them, but not two.
        let mut waiting: Vec<(usize, usize, usize)> =
            (1..points.len()).rev().map(|i| (i - 1, i, 0)).collect();
        while let Some((a, b, depth)) = waiting.pop() {
            if points.len() + 2 > MAX_AC_POINTS {
                break;
            }
            let ratio = points[b].hz / points[a].hz;
            let p = sources.at(points[a].hz * ratio.cbrt(), false)?;
            let q = sources.at(points[a].hz * ratio.cbrt() * ratio.cbrt(), false)?;
            let whole = areas(&points[a], &points[b]);
            let parts = [areas(&points[a], &p), areas(&p, &q), areas(&q, &points[b])];
            let thirds = parts.iter().fold((0.0, 0.0), |s, v| (s.0 + v.0, s.1 + v.1));
            let moved =
                |new: f64, old: f64, floor: f64| (new - old).abs() > TOLERANCE * new.max(floor);
            let divide = depth < DEPTH
                && (moved(thirds.0, whole.0, floor.0) || moved(thirds.1, whole.1, floor.1));
            let (i, j) = (points.len(), points.len() + 1);
            points.push(p);
            points.push(q);
            if divide {
                points[i].shown = true;
                points[j].shown = true;
                waiting.extend([(j, b, depth + 1), (i, j, depth + 1), (a, i, depth + 1)]);
            }
        }
        points.sort_by(|a, b| a.hz.total_cmp(&b.hz));

        let mut powers = vec![0.0; sources.slots.len()];
        let mut referred = 0.0;
        for pair in points.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            for (power, (&s1, &s2)) in powers.iter_mut().zip(a.by_slot.iter().zip(&b.by_slot)) {
                *power += segment(a.hz, s1, b.hz, s2);
            }
            referred += areas(a, b).1;
        }

        let elements = sources.circuit.elements();
        let mut contributions: Vec<Contribution> = sources
            .slots
            .iter()
            .zip(&powers)
            .filter(|&(_, &power)| power > 0.0)
            .map(|(&(index, kind), &power)| Contribution {
                element: elements[index].name().to_string(),
                kind,
                power,
            })
            .collect();
        contributions.sort_by(|a, b| b.power.total_cmp(&a.power));

        let heard = points.iter().all(|p| p.gain > 0.0);
        let shown: Vec<&Point> = points.iter().filter(|p| p.shown).collect();
        Ok(NoiseResult {
            frequencies: shown.iter().map(|p| p.hz).collect(),
            output: shown.iter().map(|p| p.output()).collect(),
            gain: drive.map(|_| shown.iter().map(|p| p.gain.sqrt()).collect()),
            input: drive.map(|_| {
                shown
                    .iter()
                    .map(|p| if p.gain > 0.0 { p.output() / p.gain } else { f64::INFINITY })
                    .collect()
            }),
            total: powers.iter().sum(),
            input_total: (drive.is_some() && heard).then_some(referred),
            contributions,
            logic_unread,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_segment_integrates_power_laws_exactly() {
        // White, 1/f and 1/f², against their antiderivatives.
        assert!((segment(10.0, 3.0, 1000.0, 3.0) - 2970.0).abs() < 1e-9);
        assert!((segment(10.0, 0.5, 1000.0, 0.005) - 5.0 * 100f64.ln()).abs() < 1e-12);
        assert!((segment(10.0, 1.0, 1000.0, 1e-4) - 100.0 * (0.1 - 0.001)).abs() < 1e-12);
        assert_eq!(segment(1.0, 0.0, 3.0, 2.0), 2.0);
    }
}
