//! # repath-core
//!
//! A mixed-signal circuit simulation engine.
//!
//! The analog side uses modified nodal analysis: every element stamps its
//! contribution into a matrix, Newton-Raphson handles the nonlinear devices, and
//! companion models turn capacitors and inductors into resistors plus a source
//! carrying history. The digital side is event-driven and only runs when
//! something changes. Bridges tie the two together without either side ever
//! seeing a discontinuity.
//!
//! ```
//! use repath_core::prelude::*;
//!
//! let mut circuit = Circuit::new();
//! let vin = circuit.node("vin");
//! let out = circuit.node("out");
//!
//! circuit.add(Box::new(VoltageSource::dc("V1", vin, Circuit::GROUND, 5.0)));
//! circuit.add(Box::new(Resistor::new("R1", vin, out, 1_000.0)));
//! circuit.add(Box::new(Resistor::new("R2", out, Circuit::GROUND, 1_000.0)));
//!
//! let mut sim = Simulator::default();
//! let op = sim.operating_point(&mut circuit).unwrap();
//! let out_index = op.unknown_names.iter().position(|n| n == "v(out)").unwrap();
//! // Not exactly 2.5: gmin puts a 1 pS leak on every node, by design.
//! assert!((op.solution[out_index] - 2.5).abs() < 1e-6);
//! ```

pub mod adapter;
pub mod avr;
pub mod bridge;
pub mod buzzer;
pub mod char_lcd;
pub mod circuit;
pub mod complex;
pub mod dht22;
pub mod digital;
pub mod ds18b20;
pub mod element;
pub mod elements;
pub mod i2c;
pub mod linalg;
pub mod lte;
pub mod netlist;
pub mod noise;
pub mod rp2040;
pub mod servo;
pub mod solver;
pub mod spi;
pub mod stepper;
pub mod tap;
pub mod tm1637;
pub mod ultrasonic;
pub mod ws2812;

/// Everything you need to build and run a circuit.
pub mod prelude {
    pub use crate::bridge::{AdcBridge, DacBridge, LogicFamily};
    pub use crate::circuit::Circuit;
    pub use crate::digital::{
        Clock, DFlipFlop, DigitalDevice, Gate, GateKind, Logic, NetId, TriStateBuffer,
    };
    pub use crate::element::{Element, Integration, Mode, NodeId};
    pub use crate::elements::{
        BenchSupply, Bjt, BjtModel, Capacitor, Cccs, Ccvs, Channel, CurrentSource, Diode,
        DiodeModel, Failure, Fuse, Heat, Inductor, LED_HEATING, Mosfet, MosfetModel, OpAmp,
        OpAmpModel, Polarity, Resistor, Switch, SwitchModel, ThermalModel, Transformer, Vccs, Vcvs,
        VoltageSource, Waveform,
    };
    pub use crate::netlist::{Netlist, NetlistError};
    pub use crate::noise::{Contribution, NoiseConfig, NoiseKind, NoiseResult};
    pub use crate::solver::{
        AcConfig, AcResult, Culprits, DcSweepResult, OperatingPoint, Running, SimError, Simulator,
        SolverConfig, TransientConfig, TransientResult,
    };
}
