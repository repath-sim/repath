//! The current a frequency sweep is asked for: what flows into some elements at
//! one node.
//!
//! No element reports a small-signal current, but its stamp says it: stamped
//! alone, a node's row of `A·x − b` is what leaves the node into the element.

use crate::circuit::Circuit;
use crate::complex::{C64, ComplexSystem};
use crate::element::{AcCtx, NodeId, node_index};
use crate::netlist::is_ground;

/// What to read: the current into `elements`, together, at the node called `node`.
/// An element is named as its current is in a run, so `M1:s` is `M1`.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AcTap {
    pub elements: Vec<String>,
    pub node: String,
}

/// One [`AcTap`] across a sweep, as a magnitude and a phase in degrees.
#[derive(Debug, Clone, Default)]
pub struct AcCurrent {
    pub magnitude: Vec<f64>,
    pub phase: Vec<f64>,
}

/// An [`AcTap`] found in a circuit.
pub(crate) struct Tapped {
    elements: Vec<usize>,
    node: NodeId,
    alone: ComplexSystem,
}

impl Tapped {
    /// `None` where the node or one of the elements is not in the circuit: part
    /// of a sum is not the current that was asked for.
    pub(crate) fn find(circuit: &Circuit, tap: &AcTap, size: usize) -> Option<Self> {
        // A netlist may call ground by any of its names; the circuit knows one.
        let node =
            if is_ground(&tap.node) { Circuit::GROUND } else { circuit.node_id(&tap.node)? };
        let mut elements = Vec::new();
        for name in &tap.elements {
            let index = circuit.elements().iter().position(|element| {
                element.name() == name
                    || name.rsplit_once(':').is_some_and(|(base, terminal)| {
                        element.name() == base && element.terminal_names().contains(&terminal)
                    })
            })?;
            // Two terminals of one device are one stamp.
            if !elements.contains(&index) {
                elements.push(index);
            }
        }
        Some(Self { elements, node, alone: ComplexSystem::new(size) })
    }

    pub(crate) fn read(&mut self, circuit: &Circuit, ctx: &AcCtx, x: &[C64]) -> C64 {
        self.alone.clear();
        for &index in &self.elements {
            circuit.elements()[index].ac_stamp(&mut self.alone, ctx);
        }
        match node_index(self.node) {
            Some(row) => self.alone.residual(row, x),
            // Ground has no row. What an element takes at its terminals adds to
            // nothing, so ground takes what the others give.
            None => {
                let mut sum = C64::ZERO;
                for row in 0..circuit.node_count().saturating_sub(1) {
                    sum -= self.alone.residual(row, x);
                }
                sum
            }
        }
    }
}
