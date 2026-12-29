//! A serializable circuit description.
//!
//! This is the wire format between the editor and the engine. It refers to nodes
//! and nets by name so the editor never has to know about matrix indices, and it
//! is the only place where a malformed circuit is turned into a readable error
//! rather than a panic deep inside the solver.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

use crate::adapter::{BusAdapter, MOST_READ, Protocol, Request, Wires};
use crate::avr::{self, AnalogPins, Mcu, Model, Pin, PinNets, UsbSerial};
use crate::bridge::{LogicFamily, Rails, SupplyTap};
use crate::buzzer::Buzzer;
use crate::char_lcd::CharLcd;
use crate::circuit::Circuit;
use crate::dht22::{self, Dht22};
use crate::digital::{
    AsyncInputs, Clock, DFlipFlop, Gate, GateKind, Logic, LogicSource, Memory, NetId, Pattern,
    Programming, TriStateBuffer,
};
use crate::ds18b20::{self, Ds18b20};
use crate::element::NodeId;
use crate::elements::semiconductor::TNOM;
use crate::elements::{
    BenchSupply, Bjt, BjtModel, Capacitor, Cccs, Ccvs, Contact, CurrentSource, Diode, DiodeModel,
    Fuse, Inductor, Mosfet, MosfetModel, OpAmp, OpAmpModel, Resistor, Supply, SupplyCurrent,
    Switch, SwitchModel, Transformer, Vccs, Vcvs, VoltageSource, Waveform,
};
use crate::i2c::{self, ClockChip, ClockPin, LcdModule, Rtc, Ssd1306, Target};
use crate::servo::Servo;
use crate::spi::Max7219;
use crate::stepper::Stepper;
use crate::tm1637::Tm1637;
use crate::ultrasonic::Ultrasonic;
use crate::ws2812::{self, Ws2812};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NetlistError {
    Empty,
    DuplicateName(String),
    /// A gate or device was given a terminal list it cannot use.
    BadTerminals {
        component: String,
        reason: String,
    },
    /// A value the device equations cannot be evaluated with.
    BadValue {
        component: String,
        reason: String,
    },
}

impl std::fmt::Display for NetlistError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            NetlistError::Empty => write!(f, "the netlist has no parts"),
            NetlistError::DuplicateName(n) => write!(f, "two parts are named '{n}'"),
            NetlistError::BadTerminals { component, reason }
            | NetlistError::BadValue { component, reason } => {
                write!(f, "{component}: {reason}")
            }
        }
    }
}

impl std::error::Error for NetlistError {}

/// Refuse a model the equations cannot be evaluated with.
///
/// Each of these is divided by, or has its logarithm taken, and the solve that
/// followed came back as infinities, which were reported as a singular matrix
/// at whichever node happened to be first: a confident wrong reason for a
/// failure that was the parameter's.
fn check_values(component: &Component) -> Result<(), NetlistError> {
    let positive = |what: &str, v: f64| -> Option<String> {
        (!(v.is_finite() && v > 0.0)).then(|| format!("{what} must be a positive number, not {v}"))
    };
    let not_negative = |what: &str, v: f64| -> Option<String> {
        (!(v.is_finite() && v >= 0.0)).then(|| format!("{what} cannot be negative ({v})"))
    };
    let finite = |what: &str, v: f64| -> Option<String> {
        (!v.is_finite()).then(|| format!("{what} must be a finite number, not {v}"))
    };
    let first = |checks: Vec<Option<String>>| checks.into_iter().flatten().next();
    let found = match component {
        Component::Diode { model, .. } => first(vec![
            positive("the saturation current", model.is),
            positive("the emission coefficient", model.n),
            not_negative("the series resistance", model.rs),
            model.bv.and_then(|bv| positive("the breakdown voltage", bv)),
        ]),
        Component::Bjt { model, .. } => first(vec![
            positive("the saturation current", model.is),
            positive("the forward gain", model.bf),
            positive("the reverse gain", model.br),
        ]),
        Component::Mosfet { model, .. } => first(vec![
            // The threshold is a magnitude for either channel: a P-channel part
            // that turns on at -2 V is written `vto: 2`. A negative one is a
            // depletion-mode device, which conducts with no gate drive at all;
            // this model has none, and clamping it to zero built a transistor
            // that is always on.
            (!(model.vto.is_finite() && model.vto >= 0.0)).then(|| {
                format!(
                    "the threshold cannot be negative ({}): depletion-mode devices are not modelled",
                    model.vto
                )
            }),
            positive("the transconductance parameter", model.kp),
            positive("the channel width", model.w),
            positive("the channel length", model.l),
            not_negative("lambda", model.lambda),
            not_negative("gamma", model.gamma),
            not_negative("theta", model.theta),
            not_negative("the subthreshold slope factor", model.n),
        ]),
        // Zero is allowed for all three and means what a drawing means by it — a
        // wire, nothing, a wire — but a negative value was folded to its
        // magnitude, which ran a circuit nobody drew.
        Component::Resistor { resistance, .. } => not_negative("the resistance", *resistance),
        Component::Capacitor { capacitance, .. } => not_negative("the capacitance", *capacitance),
        Component::Inductor { inductance, .. } => not_negative("the inductance", *inductance),
        Component::SupplyCurrent { current, .. } => not_negative("the supply current", *current),
        // Any sign is a gain, and zero is a source that does nothing; what is not
        // a number would come back from the solve as a singular matrix.
        Component::Vcvs { gain, .. } | Component::Cccs { gain, .. } => finite("the gain", *gain),
        Component::Vccs { transconductance, .. } => {
            finite("the transconductance", *transconductance)
        }
        Component::Ccvs { transresistance, .. } => {
            finite("the transresistance", *transresistance)
        }
        _ => None,
    };
    match found {
        Some(reason) => {
            Err(NetlistError::BadValue { component: component.name().to_string(), reason })
        }
        None => Ok(()),
    }
}

/// A character LCD with no size given is a 1602.
/// A room, for a part that measures where it is and is not told.
fn room() -> f64 {
    25.0
}

fn lcd_columns() -> usize {
    16
}

fn lcd_lines() -> usize {
    2
}

/// The glasses there is a module for.
fn check_glass(name: &str, columns: usize, lines: usize) -> Result<(), NetlistError> {
    if matches!((columns, lines), (16, 2) | (20, 4)) {
        return Ok(());
    }
    Err(NetlistError::BadValue {
        component: name.to_string(),
        reason: format!("an LCD is 16×2 or 20×4, not {columns}×{lines}"),
    })
}

fn default_gate_delay() -> f64 {
    1e-9
}

fn default_duty() -> f64 {
    0.5
}

/// An analog component.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Component {
    Resistor {
        name: String,
        a: String,
        b: String,
        resistance: f64,
        /// First and second order temperature coefficients, per kelvin.
        ///
        /// Zero is a resistor made of nothing that exists, but zero is also what
        /// a drawing means when nobody said otherwise — so it is the default here
        /// and a deliberate choice in the editor, rather than a number invented
        /// for parts whose tolerance already covers it.
        #[serde(default)]
        tc1: f64,
        #[serde(default)]
        tc2: f64,
    },
    Capacitor {
        name: String,
        a: String,
        b: String,
        capacitance: f64,
        #[serde(default)]
        initial_voltage: Option<f64>,
    },
    Inductor {
        name: String,
        a: String,
        b: String,
        inductance: f64,
        #[serde(default)]
        initial_current: Option<f64>,
    },
    /// Two coupled windings. See `elements::Transformer`.
    Transformer {
        name: String,
        /// Primary winding, dotted end first.
        primary: [String; 2],
        /// Secondary winding, dotted end first.
        secondary: [String; 2],
        l1: f64,
        l2: f64,
        coupling: f64,
        #[serde(default)]
        r1: f64,
        #[serde(default)]
        r2: f64,
    },
    /// A resistance that opens once `i2t` above its rating has gone through it.
    Fuse { name: String, a: String, b: String, resistance: f64, rated: f64, i2t: f64 },
    VoltageSource {
        name: String,
        plus: String,
        minus: String,
        waveform: Waveform,
        /// Small-signal drive for AC analysis. Absent or zero means this source
        /// supplies bias only — a rail should not also inject a signal.
        #[serde(default)]
        ac_magnitude: f64,
        /// Phase of that drive, in degrees.
        #[serde(default)]
        ac_phase: f64,
    },
    /// A bench power supply. See `elements::BenchSupply`.
    BenchSupply {
        name: String,
        plus: String,
        minus: String,
        voltage: f64,
        /// In amperes.
        limit: f64,
        #[serde(default = "yes")]
        on: bool,
    },
    CurrentSource {
        name: String,
        plus: String,
        minus: String,
        waveform: Waveform,
        #[serde(default)]
        ac_magnitude: f64,
        #[serde(default)]
        ac_phase: f64,
    },
    /// A packaged part's quiescent supply current, from its positive supply leg
    /// to its negative one: the datasheet's `I_CC`, in amps.
    SupplyCurrent { name: String, plus: String, minus: String, current: f64 },
    Diode {
        name: String,
        anode: String,
        cathode: String,
        #[serde(default)]
        model: DiodeModel,
    },
    Mosfet {
        name: String,
        drain: String,
        gate: String,
        source: String,
        /// Where the bulk goes; on the source if not given.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bulk: Option<String>,
        #[serde(default)]
        model: MosfetModel,
    },
    Bjt {
        name: String,
        collector: String,
        base: String,
        emitter: String,
        #[serde(default)]
        model: BjtModel,
    },
    OpAmp {
        name: String,
        output: String,
        input_plus: String,
        input_minus: String,
        #[serde(default = "default_opamp_gain")]
        gain: f64,
        #[serde(default = "default_vmax")]
        v_max: f64,
        #[serde(default = "default_vmin")]
        v_min: f64,
        /// Gain-bandwidth product, slew rate, output resistance, input offset and
        /// input bias current. Each defaults to a general-purpose part rather than
        /// to nothing: an op-amp with no bandwidth limit and no slew rate is not a
        /// simpler op-amp, it is one that makes unstable circuits look stable.
        #[serde(default = "default_gbw")]
        gbw: f64,
        #[serde(default = "default_slew")]
        slew: f64,
        #[serde(default = "default_r_out")]
        r_out: f64,
        #[serde(default = "default_v_os")]
        v_os: f64,
        #[serde(default = "default_i_bias")]
        i_bias: f64,
        /// Input noise voltage and current densities, V/√Hz and A/√Hz, and the
        /// frequency below which the voltage one rises as 1/f.
        #[serde(default = "default_v_noise")]
        v_noise: f64,
        #[serde(default)]
        i_noise: f64,
        #[serde(default)]
        noise_corner: f64,
        /// Supply nodes the rails follow, in place of `v_max` and `v_min`.
        #[serde(default)]
        supply_plus: Option<String>,
        #[serde(default)]
        supply_minus: Option<String>,
        /// How far short of each supply the output stops.
        #[serde(default)]
        headroom_high: f64,
        #[serde(default)]
        headroom_low: f64,
    },
    Switch {
        name: String,
        a: String,
        b: String,
        control_plus: String,
        control_minus: String,
        #[serde(default)]
        model: SwitchModel,
    },
    /// A contact worked by hand: open where the waveform is 0, closed where it is 1.
    Contact { name: String, a: String, b: String, waveform: Waveform, r_on: f64, r_off: f64 },
    Vcvs {
        name: String,
        plus: String,
        minus: String,
        control_plus: String,
        control_minus: String,
        gain: f64,
    },
    Vccs {
        name: String,
        plus: String,
        minus: String,
        control_plus: String,
        control_minus: String,
        transconductance: f64,
    },
    /// Current-controlled current source (SPICE `F`): `gain` times the current
    /// through the voltage source named `control`, flowing from `plus` to
    /// `minus` through this one.
    Cccs { name: String, plus: String, minus: String, control: String, gain: f64 },
    /// Current-controlled voltage source (SPICE `H`): `v(plus, minus)` is
    /// `transresistance` times the current through the voltage source named
    /// `control`.
    Ccvs { name: String, plus: String, minus: String, control: String, transresistance: f64 },
}

fn default_opamp_gain() -> f64 {
    1e5
}
fn default_vmax() -> f64 {
    15.0
}
fn default_vmin() -> f64 {
    -15.0
}

// A general-purpose bipolar part, near enough a 741. Kept beside the rails they
// belong with rather than derived from `OpAmpModel::default`, because serde needs
// a function per field and a wrong one here is a silent difference between what a
// caller wrote and what gets built.
fn default_gbw() -> f64 {
    1e6
}

fn default_slew() -> f64 {
    0.5e6
}

fn default_r_out() -> f64 {
    75.0
}

fn default_v_os() -> f64 {
    1e-3
}

fn default_v_noise() -> f64 {
    OpAmpModel::default().v_noise
}

fn default_i_bias() -> f64 {
    80e-9
}

impl Component {
    /// What this component is, in words with its article, for a message about it.
    fn kind_label(&self) -> &'static str {
        match self {
            Component::Resistor { .. } => "a resistor",
            Component::Capacitor { .. } => "a capacitor",
            Component::Inductor { .. } => "an inductor",
            Component::Transformer { .. } => "a transformer",
            Component::Fuse { .. } => "a fuse",
            Component::VoltageSource { .. } => "a voltage source",
            Component::CurrentSource { .. } => "a current source",
            Component::BenchSupply { .. } => "a bench supply",
            Component::SupplyCurrent { .. } => "a supply current",
            Component::Diode { .. } => "a diode",
            Component::Mosfet { .. } => "a MOSFET",
            Component::Bjt { .. } => "a bipolar transistor",
            Component::OpAmp { .. } => "an op-amp",
            Component::Switch { .. } => "a switch",
            Component::Contact { .. } => "a contact",
            Component::Vcvs { .. } => "a voltage-controlled voltage source",
            Component::Vccs { .. } => "a voltage-controlled current source",
            Component::Cccs { .. } => "a current-controlled current source",
            Component::Ccvs { .. } => "a current-controlled voltage source",
        }
    }

    pub fn name(&self) -> &str {
        match self {
            Component::Resistor { name, .. }
            | Component::Capacitor { name, .. }
            | Component::Inductor { name, .. }
            | Component::Transformer { name, .. }
            | Component::Fuse { name, .. }
            | Component::VoltageSource { name, .. }
            | Component::CurrentSource { name, .. }
            | Component::BenchSupply { name, .. }
            | Component::SupplyCurrent { name, .. }
            | Component::Diode { name, .. }
            | Component::Mosfet { name, .. }
            | Component::Bjt { name, .. }
            | Component::OpAmp { name, .. }
            | Component::Switch { name, .. }
            | Component::Contact { name, .. }
            | Component::Vcvs { name, .. }
            | Component::Vccs { name, .. }
            | Component::Cccs { name, .. }
            | Component::Ccvs { name, .. } => name,
        }
    }
}

/// How an EEPROM writes. See `digital::Programming`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProgrammingSpec {
    pub write_time: f64,
    #[serde(default = "one")]
    pub page: usize,
    #[serde(default)]
    pub load_window: f64,
    /// A net of its own, for the device to wake itself with.
    pub timer: String,
}

fn yes() -> bool {
    true
}

fn one() -> usize {
    1
}

/// A program given as its bytes, or as base64 of them: an array of numbers is
/// four times the file, and a UF2 runs to hundreds of kilobytes.
#[cfg(feature = "rp2040")]
fn program<'de, D: serde::Deserializer<'de>>(given: D) -> Result<Vec<u8>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Given {
        Text(String),
        Bytes(Vec<u8>),
    }
    match Given::deserialize(given)? {
        Given::Text(text) => crate::rp2040::uf2::from_base64(&text)
            .ok_or_else(|| serde::de::Error::custom("the program is not base64")),
        Given::Bytes(bytes) => Ok(bytes),
    }
}

/// The nets one microcontroller pin reaches. See `avr::PinNets`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct McuPinSpec {
    #[serde(default)]
    pub input: Option<String>,
    #[serde(default)]
    pub output: Option<String>,
    #[serde(default)]
    pub pullup: Option<String>,
    /// As `pullup`, for a pull to ground: only a Pico's pads have one.
    #[serde(default)]
    pub pulldown: Option<String>,
    /// The analog node the pin is on, for the converter to measure: only a pin
    /// that is an input of it, PC0 to PC5 of an ATmega328P, PF0 to PF7 and PK0 to
    /// PK7 of an ATmega2560.
    #[serde(default)]
    pub analog: Option<String>,
}

fn default_mcu_model() -> String {
    "atmega328p".into()
}

fn default_mcu_frequency() -> f64 {
    avr::DEFAULT_FREQUENCY
}

/// A digital device.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Device {
    Gate {
        name: String,
        kind: GateKind,
        inputs: Vec<String>,
        output: String,
        #[serde(default = "default_gate_delay")]
        delay: f64,
    },
    Clock {
        name: String,
        output: String,
        frequency: f64,
        #[serde(default = "default_duty")]
        duty: f64,
    },
    /// Eight lines and a clock playing stored bytes. See `digital::Pattern`.
    Pattern {
        name: String,
        /// The data lines, bit 0 first.
        data: [String; 8],
        clock: String,
        /// The net whose edge starts it; without one it runs from the start.
        #[serde(default)]
        trigger: Option<String>,
        #[serde(default)]
        falling: bool,
        /// Steps a second.
        rate: f64,
        steps: Vec<u8>,
        #[serde(default)]
        once: bool,
    },
    DFlipFlop {
        name: String,
        clock: String,
        data: String,
        #[serde(default)]
        reset: Option<String>,
        #[serde(default)]
        preset: Option<String>,
        q: String,
        q_not: String,
        #[serde(default = "default_gate_delay")]
        delay: f64,
    },
    TriState {
        name: String,
        input: String,
        enable: String,
        output: String,
        #[serde(default = "default_gate_delay")]
        delay: f64,
    },
    /// Words of memory. See `digital::Memory`.
    Memory {
        name: String,
        /// Address lines, least significant first.
        address: Vec<String>,
        data_in: Vec<String>,
        data_out: Vec<String>,
        /// Writes while high.
        write: String,
        /// Starting contents from word zero; `null` for a word with nothing in it.
        #[serde(default)]
        contents: Vec<Option<u64>>,
        /// What every word past `contents` holds; absent means nothing known.
        #[serde(default)]
        blank: Option<u64>,
        #[serde(default = "default_gate_delay")]
        delay: f64,
        /// How an EEPROM writes; absent for a RAM, which stores while `write` is
        /// high.
        #[serde(default)]
        programming: Option<ProgrammingSpec>,
    },
    /// A level someone set. See `digital::LogicSource`.
    LogicSource {
        name: String,
        output: String,
        state: Logic,
        /// Seconds from the start of the run at which it was operated.
        #[serde(default)]
        flips: Vec<f64>,
    },
    /// A Raspberry Pi Pico. See `rp2040::Pico`. Only in an engine built with it.
    #[cfg(feature = "rp2040")]
    Pico {
        name: String,
        /// The flash image from its first byte, the second boot stage included,
        /// or a UF2 file, whole: the bytes, or base64 of them.
        #[serde(deserialize_with = "program")]
        firmware: Vec<u8>,
        /// Pins by name, `GP0` to `GP29`. A pin on an analog net names a net
        /// for each of its pulls, which the pad drives high while it pulls;
        /// elsewhere its pulls only set what it reads where nothing drives.
        /// GP26 to GP29 may name an analog node, for the ADC.
        #[serde(default)]
        pins: BTreeMap<String, McuPinSpec>,
        /// A net of its own, for the device to wake itself with.
        wake: String,
    },
    /// A microcontroller running a program. See `avr::Mcu`.
    Mcu {
        name: String,
        /// `atmega328p` or `atmega2560`.
        #[serde(default = "default_mcu_model")]
        model: String,
        /// The program, as the Intel HEX text a toolchain writes.
        firmware: String,
        /// Clock, in hertz.
        #[serde(default = "default_mcu_frequency")]
        frequency: f64,
        /// Port pins by name — `PB5`, `PD2` — and the nets each reaches. A
        /// pin left out is connected to nothing. `ADC6` and `ADC7` are the
        /// surface-mount packages' two converter inputs on no port: they have
        /// an analog node and nothing digital.
        #[serde(default)]
        pins: BTreeMap<String, McuPinSpec>,
        /// Holds the chip in reset while low; absent, it runs.
        #[serde(default)]
        reset: Option<String>,
        /// A net of its own, for the device to wake itself with.
        wake: String,
        /// The nodes of the converter's reference and ground legs. One left
        /// out is taken as ground.
        #[serde(default)]
        aref: Option<String>,
        #[serde(default)]
        avcc: Option<String>,
        #[serde(default)]
        agnd: Option<String>,
        /// What runs before the program after a reset: `optiboot`, an Uno's
        /// bootloader, `stk500v2`, a Mega 2560's, or nothing, a bare chip.
        #[serde(default)]
        bootloader: Option<String>,
    },
    /// The serial monitor's end of a serial line: bytes typed into it go out
    /// on `output` as UART frames. See `avr::UsbSerial`.
    UsbSerial { name: String, output: String },
    /// A master of an I²C or SPI bus that is told what to send. See
    /// `adapter::BusAdapter`.
    ///
    /// As an I²C master it takes the modules on its SDA and SCL, unless a
    /// microcontroller's TWI is on them: then they are that board's.
    BusAdapter {
        name: String,
        protocol: Protocol,
        #[serde(default)]
        sda: Option<String>,
        #[serde(default)]
        scl: Option<String>,
        #[serde(default)]
        mosi: Option<String>,
        #[serde(default)]
        miso: Option<String>,
        #[serde(default)]
        sck: Option<String>,
        #[serde(default)]
        cs: Option<String>,
        /// A net of its own, for the device to wake itself with.
        wake: String,
        /// The transfer it does `send_at` seconds into the run, if one is given:
        /// the I²C address, the bytes to send and how many to read after them.
        #[serde(default)]
        send_at: Option<f64>,
        #[serde(default)]
        address: u8,
        #[serde(default)]
        write: Vec<u8>,
        #[serde(default)]
        read: usize,
        /// Hertz.
        clock: f64,
        /// The SPI mode, 0 to 3.
        #[serde(default)]
        mode: u8,
    },
    /// A 16×2 or 20×4 character LCD on an I2C backpack. See `i2c::LcdModule`.
    ///
    /// It is on a microcontroller's bus when its SDA net is on that chip's SDA pin,
    /// PC4 or an ATmega2560's PD1, and its SCL net on its SCL, PC5 or PD0, as the
    /// input or the output side of the pin;
    /// anywhere else nobody talks to it, and it stays as it powered up.
    I2cLcd {
        name: String,
        /// The 7-bit address: 0x27 for a PCF8574 backpack as shipped, 0x3F
        /// for a PCF8574A one.
        address: u8,
        #[serde(default)]
        sda: Option<String>,
        #[serde(default)]
        scl: Option<String>,
        #[serde(default = "lcd_columns")]
        columns: usize,
        #[serde(default = "lcd_lines")]
        lines: usize,
    },
    /// A character LCD on its own header, wired to the HD44780's bus. See
    /// `char_lcd::CharLcd`.
    CharLcd {
        name: String,
        #[serde(default = "lcd_columns")]
        columns: usize,
        #[serde(default = "lcd_lines")]
        lines: usize,
        rs: String,
        rw: String,
        e: String,
        /// D0 to D7.
        data: [String; 8],
    },
    /// A 128×64 OLED with an SSD1306. See `i2c::Ssd1306`. It is on a bus as an
    /// `I2cLcd` is.
    I2cOled {
        name: String,
        /// 0x3C or 0x3D.
        address: u8,
        #[serde(default)]
        sda: Option<String>,
        #[serde(default)]
        scl: Option<String>,
        /// Nets that are high while its supply is high enough, and while it is too high.
        enough: String,
        over: String,
        /// The supply current among the components that is what it draws.
        draws: String,
    },
    /// A clock module with a DS1307 or a DS3231. See `i2c::Rtc`. It is on a bus
    /// as an `I2cLcd` is.
    I2cClock {
        name: String,
        chip: ClockChip,
        #[serde(default)]
        sda: Option<String>,
        #[serde(default)]
        scl: Option<String>,
        /// As an `I2cOled`'s.
        enough: String,
        over: String,
        /// Degrees Celsius around a DS3231, which measures them.
        #[serde(default = "room")]
        temperature: f64,
        /// SQW and 32K, where something is wired to them: open drain.
        #[serde(default)]
        sqw: Option<String>,
        #[serde(default)]
        out_32k: Option<String>,
    },
    /// A MAX7219 LED driver on its three wires, as on the 8×8 matrix
    /// modules. See `spi::Max7219`: an ordinary device on the nets, which
    /// the SPI's pins or anything else can clock.
    Max7219 {
        name: String,
        din: String,
        clk: String,
        /// LOAD, printed CS on the modules.
        load: String,
        #[serde(default)]
        dout: Option<String>,
    },
    /// A TM1637 display driver on CLK and DIO. See `tm1637::Tm1637`: the
    /// pull-ups of its module are among the components.
    Tm1637 {
        name: String,
        clk: String,
        /// DIO as the chip reads it, and as it pulls it low.
        sense: String,
        data: String,
        /// The supply current among the components that is what it draws.
        draws: String,
    },
    /// The rotor of a stepper motor on the four outputs that sink its coils.
    /// See `stepper::Stepper`.
    Stepper { name: String, coils: [String; 4], wake: String },
    /// A passive piezo buzzer's ear: the tones on the logic nets driving its
    /// legs. See `buzzer::Buzzer`; the disc's load is among the components.
    Buzzer {
        name: String,
        #[serde(default)]
        plus: Option<String>,
        #[serde(default)]
        minus: Option<String>,
        /// The pitch of an active buzzer, which sounds it for as long as the
        /// drive is there. None for a passive one, which sounds what drives it.
        #[serde(default)]
        oscillator: Option<f64>,
    },
    /// A hobby servo motor reading the pulses on `signal`. See `servo::Servo`.
    ///
    /// Only the signal: what it draws from its supply is a resistor the
    /// netlist carries beside it, and a servo with no supply is left out.
    Servo {
        name: String,
        #[serde(default)]
        signal: Option<String>,
        /// One made for continuous rotation.
        #[serde(default)]
        continuous: bool,
    },
    /// An HC-SR04 distance sensor. See `ultrasonic::Ultrasonic`.
    ///
    /// The logic only: what it draws from its supply is among the components,
    /// and one with no supply is left out.
    Ultrasonic {
        name: String,
        trigger: String,
        echo: String,
        /// The node with 1 V on it for each metre to what is in front.
        distance: String,
        /// A net of its own, for the device to wake itself with.
        wake: String,
    },
    /// WS2812B addressable LEDs, wired one after another. See `ws2812::Ws2812`.
    Ws2812 {
        name: String,
        count: usize,
        din: String,
        dout: String,
        /// The nodes of its supply, which it does nothing without.
        plus: String,
        minus: String,
        /// The supply current among the components that is what it draws: its
        /// colours decide how much.
        draws: String,
        /// A net of its own, for the device to wake itself with.
        wake: String,
    },
    /// A DHT22 humidity and temperature sensor. See `dht22::Dht22`.
    ///
    /// The logic only: the pull-up on its data wire is among the components.
    Dht22 {
        name: String,
        /// DATA as the sensor reads it, and as it drives it.
        sense: String,
        data: String,
        /// The nodes with 10 mV on them for each percent and for each degree.
        humidity: String,
        temperature: String,
        /// The nodes of its supply, which it does nothing without.
        plus: String,
        minus: String,
        /// The supply current among the components that is what it draws.
        draws: String,
        /// A net of its own, for the device to wake itself with.
        wake: String,
        #[serde(default)]
        model: dht22::Model,
    },
    /// A DS18B20 thermometer on a 1-Wire bus. See `ds18b20::Ds18b20`.
    ///
    /// The logic only: the pull-up the bus needs is among the components.
    Ds18b20 {
        name: String,
        /// The 48 bits that are its own on the bus.
        serial: u64,
        /// What it measures with, 9 to 12.
        bits: u32,
        /// It lives off DQ, with its VDD on GND. `plus` is DQ's node then.
        #[serde(default)]
        parasite: bool,
        /// DQ as the sensor reads it, and as it drives it.
        sense: String,
        data: String,
        /// The node with 10 mV on it for each degree.
        temperature: String,
        /// The nodes of its supply, which it does nothing without.
        plus: String,
        minus: String,
        /// The supply current among the components that is what it draws.
        draws: String,
        /// A net of its own, for the device to wake itself with.
        wake: String,
    },
}

/// Has a part of a device, for `name`, decide the supply current named `draws`.
/// A module of a bus with its supply in the circuit: where it is on the bus, the
/// nets of its supply and the name of the current it draws.
type Supplied<'a> = (usize, NetId, NetId, Option<&'a str>);

fn drawn_by(
    c: &mut Circuit,
    name: &str,
    (device, part): (usize, usize),
    draws: &str,
) -> Result<(), NetlistError> {
    if c.draw_by_part(device, part, draws) {
        return Ok(());
    }
    let reason = format!("there is no supply current named {draws} that only it draws");
    Err(NetlistError::BadValue { component: name.to_string(), reason })
}

/// The I2C controller of a Pico with `pins` whose `SDA` reaches the net `sda`
/// and whose `SCL` reaches `scl`, if one does.
#[cfg(feature = "rp2040")]
fn pico_bus(
    pins: &BTreeMap<String, McuPinSpec>,
    sda: Option<&String>,
    scl: Option<&String>,
) -> Option<usize> {
    let (sda, scl) = (sda?, scl?);
    // The controllers of the pins on `net` with a signal: `SDA` is on the even
    // pins and `SCL` on the odd ones, one controller's pair and then the other's.
    let on = |net: &String, signal: u8| -> Vec<usize> {
        pins.iter()
            .filter(|(_, spec)| {
                spec.input.as_ref() == Some(net) || spec.output.as_ref() == Some(net)
            })
            .filter_map(|(name, _)| name.strip_prefix("GP")?.parse::<u8>().ok())
            .filter(|pin| pin % 2 == signal)
            .map(|pin| usize::from(pin / 2 % 2))
            .collect()
    };
    let clocked = on(scl, 1);
    on(sda, 0).into_iter().find(|n| clocked.contains(n))
}

/// Whether `net` is one of the nets a microcontroller's `pin` reaches.
fn reaches(
    model: Model,
    pins: &BTreeMap<String, McuPinSpec>,
    pin: Pin,
    net: Option<&String>,
) -> bool {
    let Some(net) = net else { return false };
    pins.iter().any(|(name, spec)| {
        model.pin(name) == Some(pin)
            && (spec.input.as_ref() == Some(net) || spec.output.as_ref() == Some(net))
    })
}

impl Device {
    pub fn name(&self) -> &str {
        match self {
            Device::Gate { name, .. }
            | Device::Clock { name, .. }
            | Device::Pattern { name, .. }
            | Device::DFlipFlop { name, .. }
            | Device::TriState { name, .. }
            | Device::Memory { name, .. }
            | Device::LogicSource { name, .. }
            | Device::Mcu { name, .. }
            | Device::UsbSerial { name, .. }
            | Device::BusAdapter { name, .. }
            | Device::I2cLcd { name, .. }
            | Device::CharLcd { name, .. }
            | Device::I2cOled { name, .. }
            | Device::I2cClock { name, .. }
            | Device::Max7219 { name, .. }
            | Device::Tm1637 { name, .. }
            | Device::Stepper { name, .. }
            | Device::Buzzer { name, .. }
            | Device::Servo { name, .. }
            | Device::Ultrasonic { name, .. }
            | Device::Ws2812 { name, .. }
            | Device::Dht22 { name, .. }
            | Device::Ds18b20 { name, .. } => name,
            #[cfg(feature = "rp2040")]
            Device::Pico { name, .. } => name,
        }
    }
}

/// A connection between the two domains.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "direction", rename_all = "snake_case")]
pub enum Bridge {
    /// Analog node drives a digital net.
    ToDigital {
        name: String,
        node: String,
        net: String,
        #[serde(default)]
        family: Option<LogicFamily>,
        #[serde(default)]
        delay: f64,
        /// Two nodes the thresholds are measured between, as fractions: a
        /// threshold of 0.5 is halfway from the second to the first. A Schmitt
        /// input on a CMOS part switches at a share of its supply, so its
        /// thresholds are this rather than volts.
        #[serde(default)]
        reference: Option<[String; 2]>,
    },
    /// Digital net drives an analog node.
    ToAnalog {
        name: String,
        net: String,
        node: String,
        #[serde(default)]
        family: Option<LogicFamily>,
        /// The packages whose outputs drive the net, each with the supply legs
        /// that output's current comes in and goes out on. Empty for outputs
        /// with no supply pins drawn, whose current returns through ground.
        #[serde(default)]
        supplies: Vec<SupplySpec>,
        /// Supply legs the levels follow through a run: `family`'s are then
        /// what they are with the rails at the voltage it was written for.
        #[serde(default)]
        rails: Option<RailsSpec>,
    },
}

/// See [`crate::bridge::Rails`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RailsSpec {
    pub plus: String,
    pub minus: String,
    #[serde(default)]
    pub high_drop: f64,
    #[serde(default)]
    pub low_rise: f64,
}

/// One package driving a bridged net: its supply legs, and the digital devices
/// inside it — named as in `devices` — whose outputs are on that net.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SupplySpec {
    pub plus: String,
    pub minus: String,
    pub devices: Vec<String>,
}

impl Bridge {
    pub fn name(&self) -> &str {
        match self {
            Bridge::ToDigital { name, .. } | Bridge::ToAnalog { name, .. } => name,
        }
    }
}

/// A complete circuit, ready to be compiled and simulated.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Netlist {
    #[serde(default)]
    pub components: Vec<Component>,
    #[serde(default)]
    pub devices: Vec<Device>,
    #[serde(default)]
    pub bridges: Vec<Bridge>,
    /// Logic thresholds used by any bridge that does not override them.
    #[serde(default)]
    pub logic_family: LogicFamily,
    /// What the whole circuit is sitting at, in kelvin.
    ///
    /// One number rather than one per part, because that is the question people
    /// ask: does this still work in a cold car, or in a hot enclosure. Applied to
    /// every device that has an opinion about it, over whatever its own model
    /// said — a part that carried its own temperature would silently ignore the
    /// oven the rest of the circuit is in.
    #[serde(default = "default_temperature")]
    pub temperature: f64,
}

fn default_temperature() -> f64 {
    TNOM
}

/// Written out rather than derived: a derived default put the circuit at zero
/// kelvin, so a netlist built in code with `..Default::default()` ran every
/// junction at absolute zero while the same netlist read from JSON ran at room
/// temperature.
impl Default for Netlist {
    fn default() -> Self {
        Self {
            components: Vec::new(),
            devices: Vec::new(),
            bridges: Vec::new(),
            logic_family: LogicFamily::default(),
            temperature: default_temperature(),
        }
    }
}

/// Names that always mean ground, whatever case the user typed.
pub(crate) fn is_ground(name: &str) -> bool {
    matches!(name.trim().to_ascii_lowercase().as_str(), "0" | "gnd" | "ground" | "vss")
}

impl Netlist {
    /// Turn this description into a solvable [`Circuit`].
    pub fn compile(&self) -> Result<Circuit, NetlistError> {
        if self.components.is_empty() && self.devices.is_empty() {
            return Err(NetlistError::Empty);
        }

        let mut seen = HashSet::new();
        for name in self
            .components
            .iter()
            .map(Component::name)
            .chain(self.devices.iter().map(Device::name))
            .chain(self.bridges.iter().map(Bridge::name))
        {
            if !seen.insert(name.to_string()) {
                return Err(NetlistError::DuplicateName(name.to_string()));
            }
        }

        for component in &self.components {
            check_values(component)?;
            self.check_controller(component)?;
        }
        // At absolute zero there are no carriers and the thermal voltage is zero,
        // which every junction divides by. Refused here, by name, rather than
        // reported as a failure to converge blamed on whichever diode was first.
        if !(self.temperature.is_finite() && self.temperature > 0.0) {
            return Err(NetlistError::BadValue {
                component: "the circuit".into(),
                reason: format!(
                    "a temperature of {} K is at or below absolute zero, where no junction conducts",
                    self.temperature
                ),
            });
        }

        let mut circuit = Circuit::new();
        circuit.temperature = self.temperature;

        for component in &self.components {
            self.add_component(&mut circuit, component)?;
        }
        for device in &self.devices {
            self.add_device(&mut circuit, device)?;
        }
        for bridge in &self.bridges {
            self.add_bridge(&mut circuit, bridge);
        }

        // With nobody looking yet: a bus another device reads is drawn from the start.
        circuit.watch(&[]);
        circuit.build();
        Ok(circuit)
    }

    /// The microcontroller whose TWI an I2C device with these SDA and SCL nets
    /// is on: the first whose PC4 reaches `sda` and PC5 `scl`. With none, an
    /// adapter wired to both. A bus with two masters is not simulated, so a
    /// second is not one of its masters.
    fn i2c_master(&self, sda: Option<&String>, scl: Option<&String>) -> Option<&str> {
        let adapter = || {
            self.devices.iter().find_map(|device| match device {
                Device::BusAdapter {
                    name, protocol: Protocol::I2c, sda: data, scl: clock, ..
                } if sda.is_some()
                    && scl.is_some()
                    && data.as_ref() == sda
                    && clock.as_ref() == scl =>
                {
                    Some(name.as_str())
                }
                _ => None,
            })
        };
        // Among several, one with a TWI: on a shared bus its chip is the one
        // the modules listen from.
        let chips = self.i2c_chips(sda, scl);
        let twi = chips.iter().find(|(_, model)| *model != Model::Attiny85);
        let board = twi.or(chips.first()).map(|(name, _)| *name);
        #[cfg(feature = "rp2040")]
        let board = board.or_else(|| {
            self.devices.iter().find_map(|device| match device {
                Device::Pico { name, pins, .. } => pico_bus(pins, sda, scl).map(|_| name.as_str()),
                _ => None,
            })
        });
        board.or_else(adapter)
    }

    /// The microcontrollers whose own SDA and SCL are on these nets.
    fn i2c_chips(&self, sda: Option<&String>, scl: Option<&String>) -> Vec<(&str, Model)> {
        self.devices
            .iter()
            .filter_map(|device| match device {
                Device::Mcu { name, model, pins, .. } => {
                    let model = Model::parse(model)?;
                    let [data, clock] = model.i2c_pins();
                    (reaches(model, pins, data, sda) && reaches(model, pins, clock, scl))
                        .then_some((name.as_str(), model))
                }
                _ => None,
            })
            .collect()
    }

    /// The nets the SDA and the SCL of the microcontroller called `of` reach.
    fn i2c_wires(&self, of: &str) -> [Option<&String>; 2] {
        let own = self.devices.iter().find_map(|device| match device {
            Device::Mcu { name, model, pins, .. } if name == of => {
                Some((Model::parse(model)?, pins))
            }
            _ => None,
        });
        let Some((model, own)) = own else { return [None, None] };
        model.i2c_pins().map(|pin| {
            let wired = own.iter().find(|(name, _)| model.pin(name) == Some(pin));
            wired.and_then(|(_, spec)| spec.output.as_ref().or(spec.input.as_ref()))
        })
    }

    /// Whether another chip has pins on both the SDA and the SCL of the
    /// microcontroller called `of`, whatever they are to it: a second board's
    /// TWI, or two pins it works in software.
    fn i2c_shared(&self, of: &str) -> bool {
        let nets = self.i2c_wires(of);
        self.devices.iter().any(|device| {
            let Device::Mcu { name, pins, .. } = device else { return false };
            name != of
                && nets.iter().all(|net| {
                    let on = |spec: &McuPinSpec| {
                        spec.input.as_ref() == *net || spec.output.as_ref() == *net
                    };
                    net.is_some() && pins.values().any(on)
                })
        })
    }

    /// Whether an I2C controller of a Pico is on them.
    #[cfg(feature = "rp2040")]
    fn i2c_pico(&self, of: &str) -> bool {
        let [sda, scl] = self.i2c_wires(of);
        self.devices.iter().any(|device| {
            matches!(device, Device::Pico { pins, .. } if pico_bus(pins, sda, scl).is_some())
        })
    }

    /// The I2C devices on the bus of the microcontroller called `master`.
    fn i2c_bus(&self, master: &str) -> i2c::Bus {
        self.i2c_bus_where(master, |_, _| true)
    }

    /// Those of them whose SDA and SCL nets `on` accepts.
    fn i2c_bus_where(
        &self,
        master: &str,
        on: impl Fn(Option<&String>, Option<&String>) -> bool,
    ) -> i2c::Bus {
        let targets = self
            .devices
            .iter()
            .filter_map(|device| match device {
                Device::I2cLcd { name, address, sda, scl, columns, lines }
                    if self.i2c_master(sda.as_ref(), scl.as_ref()) == Some(master)
                        && on(sda.as_ref(), scl.as_ref()) =>
                {
                    Some(Target::Lcd(LcdModule::new(name, *address).with_glass(*columns, *lines)))
                }
                Device::I2cOled { name, address, sda, scl, .. }
                    if self.i2c_master(sda.as_ref(), scl.as_ref()) == Some(master)
                        && on(sda.as_ref(), scl.as_ref()) =>
                {
                    Some(Target::Oled(Ssd1306::new(name, *address)))
                }
                Device::I2cClock { name, chip, sda, scl, temperature, .. }
                    if self.i2c_master(sda.as_ref(), scl.as_ref()) == Some(master)
                        && on(sda.as_ref(), scl.as_ref()) =>
                {
                    Some(Target::Clock(Rtc::new(name, *chip, *temperature)))
                }
                _ => None,
            })
            .collect();
        i2c::Bus::new(targets)
    }

    /// For each module of a bus whose supply is in the circuit: where it is on
    /// the bus, the nets that say what its supply is, and what it draws from it.
    fn i2c_supplies<'a>(&'a self, c: &mut Circuit, bus: &i2c::Bus) -> Vec<Supplied<'a>> {
        bus.targets
            .iter()
            .enumerate()
            .filter_map(|(target, on)| {
                self.devices.iter().find_map(|device| match device {
                    Device::I2cOled { name, enough, over, draws, .. } if name == on.name() => {
                        Some((target, c.net(enough), c.net(over), Some(draws.as_str())))
                    }
                    // A clock draws the same whatever it does.
                    Device::I2cClock { name, enough, over, .. } if name == on.name() => {
                        Some((target, c.net(enough), c.net(over), None))
                    }
                    _ => None,
                })
            })
            .collect()
    }

    /// The wired outputs of the clocks on a bus: where each is on it, which pin,
    /// and its net.
    fn clock_pins(&self, c: &mut Circuit, bus: &i2c::Bus) -> Vec<(usize, ClockPin, NetId)> {
        let mut pins = Vec::new();
        for (target, on) in bus.targets.iter().enumerate() {
            for device in &self.devices {
                if let Device::I2cClock { name, sqw, out_32k, .. } = device
                    && name == on.name()
                {
                    let wired = [(ClockPin::Sqw, sqw), (ClockPin::ThirtyTwoK, out_32k)];
                    pins.extend(wired.into_iter().filter_map(|(pin, net)| {
                        net.as_ref().map(|net| (target, pin, c.net(net)))
                    }));
                }
            }
        }
        pins
    }

    /// Refuse a current-controlled source whose controller is not a voltage
    /// source in this netlist.
    ///
    /// The current it reads is a voltage source's branch unknown, the one thing
    /// in modified nodal analysis that is a current by construction. Anything
    /// else would have to grow a branch to be measured, which is what putting a
    /// 0 V source in series with it does, and SPICE asks for exactly that.
    fn check_controller(&self, component: &Component) -> Result<(), NetlistError> {
        let (Component::Cccs { name, control, .. } | Component::Ccvs { name, control, .. }) =
            component
        else {
            return Ok(());
        };
        let refuse =
            |reason: String| Err(NetlistError::BadTerminals { component: name.clone(), reason });
        if control.trim().is_empty() {
            return refuse("no voltage source is named as the controller".into());
        }
        if control == name {
            return refuse("it cannot be controlled by its own current".into());
        }
        match self.components.iter().find(|c| c.name() == control) {
            Some(Component::VoltageSource { .. }) => Ok(()),
            Some(other) => refuse(format!(
                "{control} is {kind}, not a voltage source; put a 0 V source in series with it and name that source",
                kind = other.kind_label()
            )),
            None => refuse(format!("there is no voltage source called {control}")),
        }
    }

    fn node(&self, circuit: &mut Circuit, name: &str) -> NodeId {
        if is_ground(name) { Circuit::GROUND } else { circuit.node(name) }
    }

    fn add_component(&self, c: &mut Circuit, comp: &Component) -> Result<(), NetlistError> {
        match comp {
            Component::Resistor { name, a, b, resistance, tc1, tc2 } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                let mut r = Resistor::new(name, a, b, *resistance).with_tempco(*tc1, *tc2);
                r.temp = self.temperature;
                c.add(Box::new(r));
            }
            Component::Capacitor { name, a, b, capacitance, initial_voltage } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                let mut cap = Capacitor::new(name, a, b, *capacitance);
                if let Some(v) = initial_voltage {
                    cap = cap.with_ic(*v);
                }
                c.add(Box::new(cap));
            }
            Component::Inductor { name, a, b, inductance, initial_current } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                let mut ind = Inductor::new(name, a, b, *inductance);
                if let Some(i) = initial_current {
                    ind = ind.with_ic(*i);
                }
                c.add(Box::new(ind));
            }
            Component::Transformer { name, primary, secondary, l1, l2, coupling, r1, r2 } => {
                let primary = (self.node(c, &primary[0]), self.node(c, &primary[1]));
                let secondary = (self.node(c, &secondary[0]), self.node(c, &secondary[1]));
                c.add(Box::new(
                    Transformer::new(name, primary, secondary, (*l1, *l2), *coupling)
                        .with_resistance(*r1, *r2),
                ));
            }
            Component::Fuse { name, a, b, resistance, rated, i2t } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                c.add(Box::new(Fuse::new(name, a, b, *resistance, *rated, *i2t)));
            }
            Component::VoltageSource { name, plus, minus, waveform, ac_magnitude, ac_phase } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                let mut source = VoltageSource::new(name, p, m, waveform.clone());
                source.ac_magnitude = *ac_magnitude;
                source.ac_phase = *ac_phase;
                c.add(Box::new(source));
            }
            Component::BenchSupply { name, plus, minus, voltage, limit, on } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                c.add(Box::new(BenchSupply::new(name, p, m, *voltage, *limit, *on)));
            }
            Component::CurrentSource { name, plus, minus, waveform, ac_magnitude, ac_phase } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                let mut source = CurrentSource::new(name, p, m, waveform.clone());
                source.ac_magnitude = *ac_magnitude;
                source.ac_phase = *ac_phase;
                c.add(Box::new(source));
            }
            Component::SupplyCurrent { name, plus, minus, current } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                c.add(Box::new(SupplyCurrent::new(name, p, m, *current)));
            }
            Component::Diode { name, anode, cathode, model } => {
                let (a, k) = (self.node(c, anode), self.node(c, cathode));
                c.add(Box::new(Diode::new(
                    name,
                    a,
                    k,
                    DiodeModel { temp: self.temperature, ..*model },
                )));
            }
            Component::Mosfet { name, drain, gate, source, bulk, model } => {
                let (d, g, s) = (self.node(c, drain), self.node(c, gate), self.node(c, source));
                let b = bulk.as_ref().map(|node| self.node(c, node));
                let model = MosfetModel { temp: self.temperature, ..*model };
                let mosfet = Mosfet::new(name, d, g, s, model);
                c.add(Box::new(match b {
                    Some(b) => mosfet.with_bulk(b),
                    None => mosfet,
                }));
            }
            Component::Bjt { name, collector, base, emitter, model } => {
                let (col, b, e) =
                    (self.node(c, collector), self.node(c, base), self.node(c, emitter));
                c.add(Box::new(Bjt::new(
                    name,
                    col,
                    b,
                    e,
                    BjtModel { temp: self.temperature, ..*model },
                )));
            }
            Component::OpAmp {
                name,
                output,
                input_plus,
                input_minus,
                gain,
                v_max,
                v_min,
                gbw,
                slew,
                r_out,
                v_os,
                i_bias,
                v_noise,
                i_noise,
                noise_corner,
                supply_plus,
                supply_minus,
                headroom_high,
                headroom_low,
            } => {
                let (o, p, n) =
                    (self.node(c, output), self.node(c, input_plus), self.node(c, input_minus));
                let model = OpAmpModel {
                    v_noise: *v_noise,
                    i_noise: *i_noise,
                    noise_corner: *noise_corner,
                    gain: *gain,
                    gbw: *gbw,
                    slew: *slew,
                    r_out: *r_out,
                    v_os: *v_os,
                    i_bias: *i_bias,
                    v_max: *v_max,
                    v_min: *v_min,
                };
                let mut amp = OpAmp::new(name, o, p, n).with_model(model);
                if let (Some(plus), Some(minus)) = (supply_plus, supply_minus) {
                    amp = amp.with_supply(Supply {
                        plus: self.node(c, plus),
                        minus: self.node(c, minus),
                        headroom_high: *headroom_high,
                        headroom_low: *headroom_low,
                    });
                }
                c.add(Box::new(amp));
            }
            Component::Switch { name, a, b, control_plus, control_minus, model } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                let (cp, cm) = (self.node(c, control_plus), self.node(c, control_minus));
                c.add(Box::new(Switch::new(name, a, b, cp, cm, *model)));
            }
            Component::Contact { name, a, b, waveform, r_on, r_off } => {
                let (a, b) = (self.node(c, a), self.node(c, b));
                c.add(Box::new(Contact::new(name, a, b, waveform.clone(), *r_on, *r_off)));
            }
            Component::Vcvs { name, plus, minus, control_plus, control_minus, gain } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                let (cp, cm) = (self.node(c, control_plus), self.node(c, control_minus));
                c.add(Box::new(Vcvs::new(name, p, m, cp, cm, *gain)));
            }
            Component::Vccs {
                name,
                plus,
                minus,
                control_plus,
                control_minus,
                transconductance,
            } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                let (cp, cm) = (self.node(c, control_plus), self.node(c, control_minus));
                c.add(Box::new(Vccs::new(name, p, m, cp, cm, *transconductance)));
            }
            Component::Cccs { name, plus, minus, control, gain } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                c.add(Box::new(Cccs::new(name, p, m, control, *gain)));
            }
            Component::Ccvs { name, plus, minus, control, transresistance } => {
                let (p, m) = (self.node(c, plus), self.node(c, minus));
                c.add(Box::new(Ccvs::new(name, p, m, control, *transresistance)));
            }
        }
        Ok(())
    }

    fn add_device(&self, c: &mut Circuit, device: &Device) -> Result<(), NetlistError> {
        match device {
            Device::Gate { name, kind, inputs, output, delay } => {
                if inputs.is_empty() {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: "a gate needs at least one input".into(),
                    });
                }
                if matches!(kind, GateKind::Not | GateKind::Buffer) && inputs.len() != 1 {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: format!("{kind:?} takes exactly one input, got {}", inputs.len()),
                    });
                }
                let ins: Vec<_> = inputs.iter().map(|n| c.net(n)).collect();
                let out = c.net(output);
                c.add_device(Box::new(Gate::new(name, *kind, ins, out, *delay)));
            }
            Device::Clock { name, output, frequency, duty } => {
                if *frequency <= 0.0 {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: "clock frequency must be positive".into(),
                    });
                }
                let out = c.net(output);
                c.add_device(Box::new(Clock::new(name, out, *frequency, *duty)));
            }
            Device::Pattern { name, data, clock, trigger, falling, rate, steps, once } => {
                if *rate <= 0.0 || rate.is_nan() {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: "pattern rate must be positive".into(),
                    });
                }
                let lines = std::array::from_fn(|bit| c.net(&data[bit]));
                let out = c.net(clock);
                let mut pattern = Pattern::new(name, lines, out, *rate, steps.clone(), *once);
                if let Some(net) = trigger {
                    pattern = pattern.triggered(c.net(net), *falling);
                }
                c.add_device(Box::new(pattern));
            }
            Device::DFlipFlop { name, clock, data, reset, preset, q, q_not, delay } => {
                let clk = c.net(clock);
                let d = c.net(data);
                let rst = reset.as_ref().map(|n| c.net(n));
                let pre = preset.as_ref().map(|n| c.net(n));
                let (q, qn) = (c.net(q), c.net(q_not));
                c.add_device(Box::new(DFlipFlop::new(
                    name,
                    clk,
                    d,
                    AsyncInputs { reset: rst, preset: pre },
                    q,
                    qn,
                    *delay,
                )));
            }
            Device::TriState { name, input, enable, output, delay } => {
                let (i, e, o) = (c.net(input), c.net(enable), c.net(output));
                c.add_device(Box::new(TriStateBuffer::new(name, i, e, o, *delay)));
            }
            Device::Memory {
                name,
                address,
                data_in,
                data_out,
                write,
                contents,
                blank,
                delay,
                programming,
            } => {
                if address.len() > Memory::MAX_ADDRESS_BITS {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: format!(
                            "{} address lines; the maximum is {}",
                            address.len(),
                            Memory::MAX_ADDRESS_BITS
                        ),
                    });
                }
                if data_in.len() != data_out.len() || data_out.is_empty() || data_out.len() > 64 {
                    return Err(NetlistError::BadTerminals {
                        component: name.clone(),
                        reason: "a memory needs as many data inputs as outputs, 1 to 64".into(),
                    });
                }
                let address = address.iter().map(|n| c.net(n)).collect();
                let data_in = data_in.iter().map(|n| c.net(n)).collect();
                let data_out = data_out.iter().map(|n| c.net(n)).collect();
                let write = c.net(write);
                let mut memory = Memory::new(
                    name,
                    (address, write),
                    (data_in, data_out),
                    contents,
                    *blank,
                    *delay,
                );
                if let Some(spec) = programming {
                    memory = memory.programmed(Programming {
                        write_time: spec.write_time.max(0.0),
                        page: spec.page.max(1),
                        load_window: spec.load_window.max(0.0),
                        timer: c.net(&spec.timer),
                    });
                }
                c.add_device(Box::new(memory));
            }
            Device::LogicSource { name, output, state, flips } => {
                let out = c.net(output);
                c.add_device(Box::new(
                    LogicSource::new(name, out, *state).operated_at(flips.iter().copied()),
                ));
            }
            Device::Mcu {
                name,
                model,
                firmware,
                frequency,
                pins,
                reset,
                wake,
                aref,
                avcc,
                agnd,
                bootloader,
            } => {
                let bad_value =
                    |reason: String| NetlistError::BadValue { component: name.clone(), reason };
                let Some(model) = Model::parse(model) else {
                    return Err(bad_value(format!(
                        "'{model}' is not simulated; only atmega328p, atmega2560 and attiny85 are"
                    )));
                };
                if let Some(b) = bootloader
                    && !model.bootloader().is_some_and(|known| b.eq_ignore_ascii_case(known))
                {
                    let known = match model.bootloader() {
                        Some(known) => format!("only {known} is"),
                        None => format!("an {} has none", model.name()),
                    };
                    return Err(bad_value(format!("'{b}' is not a simulated bootloader; {known}")));
                }
                if !(frequency.is_finite() && *frequency > 0.0) {
                    return Err(bad_value(format!(
                        "the clock must be a positive frequency, not {frequency}"
                    )));
                }
                // Parsed against the flash size, so a program for a bigger part
                // is refused on the line that does not fit.
                let image = avr::hex::parse(firmware, model.flash_bytes()).map_err(|e| {
                    bad_value(format!(
                        "not a valid program for {} KB of flash: {e}",
                        model.flash_bytes() / 1024
                    ))
                })?;
                let mut connected = Vec::with_capacity(pins.len());
                let mut analog = AnalogPins {
                    aref: aref.as_ref().map(|n| self.node(c, n)),
                    avcc: avcc.as_ref().map(|n| self.node(c, n)),
                    agnd: agnd.as_ref().map(|n| self.node(c, n)),
                    ..Default::default()
                };
                for (pin_name, spec) in pins {
                    let (pin, channel) = (model.pin(pin_name), model.adc_channel(pin_name));
                    let bad_pin = |reason: String| NetlistError::BadTerminals {
                        component: name.clone(),
                        reason,
                    };
                    if let Some(node) = &spec.analog
                        && (pin.is_some() || channel.is_some())
                    {
                        let Some(channel) = channel else {
                            return Err(bad_pin(format!(
                                "{pin_name} is not an input of the converter; {}",
                                model.describe_channels()
                            )));
                        };
                        analog.channels[channel] = Some(self.node(c, node));
                    }
                    let Some(pin) = pin else {
                        if channel.is_none() {
                            return Err(bad_pin(format!(
                                "an {} has no pin '{pin_name}'; its port pins are {}",
                                model.name(),
                                model.describe_pins()
                            )));
                        }
                        if spec.input.is_some() || spec.output.is_some() || spec.pullup.is_some() {
                            return Err(bad_pin(format!("{pin_name} is an analog input only")));
                        }
                        continue;
                    };
                    let nets = PinNets {
                        input: spec.input.as_ref().map(|n| c.net(n)),
                        output: spec.output.as_ref().map(|n| c.net(n)),
                        pullup: spec.pullup.as_ref().map(|n| c.net(n)),
                    };
                    connected.push((pin, nets));
                }
                let reset = reset.as_ref().map(|n| c.net(n));
                let wake = c.net(wake);
                let mut bus = self.i2c_bus(name);
                bus.set_shared(self.i2c_shared(name));
                #[cfg(feature = "rp2040")]
                bus.set_pico(self.i2c_pico(name));
                let supplies = self.i2c_supplies(c, &bus);
                let clocks = self.clock_pins(c, &bus);
                let mut mcu = Mcu::new(model, name, &image, *frequency, &connected, reset, wake)
                    .with_analog(analog)
                    .with_i2c(bus);
                for &(target, enough, over, _) in &supplies {
                    mcu = mcu.with_i2c_supply(target, enough, over);
                }
                for (target, pin, net) in clocks {
                    mcu = mcu.with_clock_pin(target, pin, net);
                }
                if bootloader.is_some() {
                    mcu = mcu.with_bootloader();
                }
                let device = c.add_device(Box::new(mcu));
                for (part, &(.., draws)) in supplies.iter().enumerate() {
                    if let Some(draws) = draws {
                        drawn_by(c, name, (device, part), draws)?;
                    }
                }
            }
            #[cfg(feature = "rp2040")]
            Device::Pico { name, firmware, pins, wake } => {
                let mut connected = Vec::with_capacity(pins.len());
                let mut analog = Vec::new();
                for (pin_name, spec) in pins {
                    let number = pin_name
                        .strip_prefix("GP")
                        .and_then(|n| n.parse().ok())
                        .filter(|&n| usize::from(n) < crate::rp2040::GPIOS);
                    let Some(number) = number else {
                        return Err(NetlistError::BadTerminals {
                            component: name.clone(),
                            reason: format!(
                                "a Pico has no pin '{pin_name}'; its pins are GP0 to GP29"
                            ),
                        });
                    };
                    let nets = crate::rp2040::PinNets {
                        input: spec.input.as_ref().map(|n| c.net(n)),
                        output: spec.output.as_ref().map(|n| c.net(n)),
                        pullup: spec.pullup.as_ref().map(|n| c.net(n)),
                        pulldown: spec.pulldown.as_ref().map(|n| c.net(n)),
                    };
                    connected.push((number, nets));
                    if let Some(node) = &spec.analog {
                        if number < crate::rp2040::FIRST_ANALOG {
                            return Err(NetlistError::BadTerminals {
                                component: name.clone(),
                                reason: format!("GP{number} of a Pico has no analog input"),
                            });
                        }
                        analog.push((number, self.node(c, node)));
                    }
                }
                let wake = c.net(wake);
                let unfit = |reason| NetlistError::BadValue { component: name.clone(), reason };
                let image = if crate::rp2040::uf2::is_uf2(firmware) {
                    crate::rp2040::uf2::unpack(firmware).map_err(unfit)?.into()
                } else if firmware.len() > crate::rp2040::FLASH_SIZE as usize {
                    return Err(unfit("the program does not fit in the 2 MB of flash".into()));
                } else {
                    firmware.as_slice().into()
                };
                let mut pico = crate::rp2040::Pico::new(
                    name,
                    image,
                    &connected,
                    &analog,
                    self.temperature,
                    wake,
                );
                let mut supplied = Vec::new();
                for n in 0..2 {
                    let bus =
                        self.i2c_bus_where(name, |sda, scl| pico_bus(pins, sda, scl) == Some(n));
                    if bus.is_empty() {
                        continue;
                    }
                    // The nets of the pins the bus can be on.
                    let nets: Vec<NetId> = connected
                        .iter()
                        .filter(|(pin, _)| usize::from(pin / 2 % 2) == n)
                        .flat_map(|(_, nets)| [nets.input, nets.output])
                        .flatten()
                        .collect();
                    let supplies = self.i2c_supplies(c, &bus);
                    let clocks = self.clock_pins(c, &bus);
                    pico = pico.with_i2c(n, bus, &nets);
                    for (target, pin, net) in clocks {
                        pico = pico.with_clock_pin(n, target, pin, net);
                    }
                    for (target, enough, over, draws) in supplies {
                        pico = pico.with_i2c_supply(n, target, enough, over);
                        supplied.push(draws);
                    }
                }
                let device = c.add_device(Box::new(pico));
                for (part, draws) in supplied.into_iter().enumerate() {
                    if let Some(draws) = draws {
                        drawn_by(c, name, (device, part), draws)?;
                    }
                }
            }
            Device::UsbSerial { name, output } => {
                let out = c.net(output);
                c.add_device(Box::new(UsbSerial::new(name, out)));
            }
            Device::BusAdapter {
                name,
                protocol,
                sda,
                scl,
                mosi,
                miso,
                sck,
                cs,
                wake,
                send_at,
                address,
                write,
                read,
                clock,
                mode,
            } => {
                let reason = if *address > 0x7F {
                    Some(format!("an I2C address is seven bits, not {address:#x}"))
                } else if *mode > 3 {
                    Some(format!("an SPI mode is 0 to 3, not {mode}"))
                } else if !(clock.is_finite() && *clock > 0.0) {
                    Some(format!("a clock is a positive number of hertz, not {clock}"))
                } else {
                    None
                };
                if let Some(reason) = reason {
                    return Err(NetlistError::BadValue { component: name.clone(), reason });
                }
                // A wire left open is a net of the adapter's own.
                let mut net = |to: &Option<String>, pin: &str| match to {
                    Some(to) => c.net(to),
                    None => c.net(&format!("{name}.{pin}")),
                };
                let wires = Wires {
                    sda: net(sda, "sda"),
                    scl: net(scl, "scl"),
                    mosi: net(mosi, "mosi"),
                    miso: net(miso, "miso"),
                    sck: net(sck, "sck"),
                    cs: net(cs, "cs"),
                    wake: c.net(wake),
                };
                let mine = self.i2c_master(sda.as_ref(), scl.as_ref()) == Some(name);
                let bus = if mine && *protocol == Protocol::I2c {
                    self.i2c_bus(name)
                } else {
                    i2c::Bus::default()
                };
                let supplies = self.i2c_supplies(c, &bus);
                let clocks = self.clock_pins(c, &bus);
                let mut adapter = BusAdapter::new(name, *protocol, wires, bus);
                for (target, pin, net) in clocks {
                    let wake = c.net(&format!("{name}.clock"));
                    adapter = adapter.with_clock_pin(target, pin, net, wake);
                }
                for &(target, enough, over, _) in &supplies {
                    adapter = adapter.with_supply(target, enough, over);
                }
                if let Some(at) = *send_at {
                    let request = Request {
                        address: *address,
                        write: write.clone(),
                        read: (*read).min(MOST_READ),
                        clock: *clock,
                        mode: *mode,
                    };
                    adapter = adapter.with_transfer(at.max(0.0), request);
                }
                let device = c.add_device(Box::new(adapter));
                for (part, &(.., draws)) in supplies.iter().enumerate() {
                    if let Some(draws) = draws {
                        drawn_by(c, name, (device, part), draws)?;
                    }
                }
            }
            Device::I2cLcd { name, address, sda, scl, columns, lines } => {
                check_glass(name, *columns, *lines)?;
                if *address > 0x7F {
                    return Err(NetlistError::BadValue {
                        component: name.clone(),
                        reason: format!("an I2C address is seven bits, not {address:#x}"),
                    });
                }
                // On a bus, it is built into its master; otherwise it is kept
                // where it can be looked at, as nothing ever spoke to it.
                if self.i2c_master(sda.as_ref(), scl.as_ref()).is_none() {
                    let target =
                        Target::Lcd(LcdModule::new(name, *address).with_glass(*columns, *lines));
                    c.add_device(Box::new(i2c::Unattached::new(target)));
                }
            }
            Device::I2cOled { name, address, sda, scl, enough, over, .. } => {
                if !(0x3C..=0x3D).contains(address) {
                    return Err(NetlistError::BadValue {
                        component: name.clone(),
                        reason: format!("an SSD1306 is at 0x3C or 0x3D, not {address:#x}"),
                    });
                }
                if self.i2c_master(sda.as_ref(), scl.as_ref()).is_none() {
                    let target = Target::Oled(Ssd1306::new(name, *address));
                    let (enough, over) = (c.net(enough), c.net(over));
                    let alone = i2c::Unattached::new(target).with_supply(enough, over);
                    c.add_device(Box::new(alone));
                }
            }
            Device::I2cClock { name, chip, sda, scl, enough, over, temperature, sqw, out_32k } => {
                if self.i2c_master(sda.as_ref(), scl.as_ref()).is_none() {
                    let target = Target::Clock(Rtc::new(name, *chip, *temperature));
                    let (enough, over) = (c.net(enough), c.net(over));
                    let mut alone = i2c::Unattached::new(target).with_supply(enough, over);
                    let wired = [(ClockPin::Sqw, sqw), (ClockPin::ThirtyTwoK, out_32k)];
                    let pins: Vec<_> = wired
                        .into_iter()
                        .filter_map(|(pin, net)| net.as_ref().map(|net| (pin, c.net(net))))
                        .collect();
                    if !pins.is_empty() {
                        alone = alone.with_clock(&pins, c.net(&format!("{name}.clock")));
                    }
                    c.add_device(Box::new(alone));
                }
            }
            Device::CharLcd { name, columns, lines, rs, rw, e, data } => {
                check_glass(name, *columns, *lines)?;
                let control = [c.net(rs), c.net(rw), c.net(e)];
                let data = std::array::from_fn(|bit| c.net(&data[bit]));
                c.add_device(Box::new(CharLcd::new(name, *columns, *lines, control, data)));
            }
            Device::Max7219 { name, din, clk, load, dout } => {
                let (din, clk, load) = (c.net(din), c.net(clk), c.net(load));
                let dout = dout.as_ref().map(|n| c.net(n));
                c.add_device(Box::new(Max7219::new(name, din, clk, load, dout)));
            }
            Device::Tm1637 { name, clk, sense, data, draws } => {
                let (clk, sense, data) = (c.net(clk), c.net(sense), c.net(data));
                let device = c.add_device(Box::new(Tm1637::new(name, clk, sense, data)));
                drawn_by(c, name, (device, 0), draws)?;
            }
            Device::Stepper { name, coils, wake } => {
                let coils = coils.each_ref().map(|net| c.net(net));
                let wake = c.net(wake);
                c.add_device(Box::new(Stepper::new(name, coils, wake)));
            }
            Device::Buzzer { name, plus, minus, oscillator } => {
                let plus = plus.as_ref().map(|n| c.net(n));
                let minus = minus.as_ref().map(|n| c.net(n));
                c.add_device(Box::new(Buzzer::new(name, plus, minus).with_oscillator(*oscillator)));
            }
            Device::Servo { name, signal, continuous } => {
                // Unwired, its signal is a net of its own that nothing drives.
                let net = c.net(signal.as_deref().unwrap_or(&format!("{name}__signal")));
                c.add_device(Box::new(Servo::new(name, net).with_continuous(*continuous)));
            }
            Device::Ultrasonic { name, trigger, echo, distance, wake } => {
                let distance = self.node(c, distance);
                let (trigger, echo, wake) = (c.net(trigger), c.net(echo), c.net(wake));
                c.add_device(Box::new(Ultrasonic::new(name, trigger, echo, wake, distance)));
            }
            Device::Ws2812 { name, count, din, dout, plus, minus, draws, wake } => {
                let refused =
                    |reason: String| NetlistError::BadValue { component: name.clone(), reason };
                if !(1..=ws2812::MOST).contains(count) {
                    return Err(refused(format!("it has 1 to {} LEDs, not {count}", ws2812::MOST)));
                }
                let supply = [self.node(c, plus), self.node(c, minus)];
                let (din, dout, wake) = (c.net(din), c.net(dout), c.net(wake));
                let wiring = ws2812::Wiring { din, dout, wake, supply };
                let device = c.add_device(Box::new(Ws2812::new(name, *count, wiring)));
                drawn_by(c, name, (device, 0), draws)?;
            }
            Device::Dht22 {
                name,
                sense,
                data,
                humidity,
                temperature,
                plus,
                minus,
                draws,
                wake,
                model,
            } => {
                let supply = [self.node(c, plus), self.node(c, minus)];
                let (humidity, temperature) = (self.node(c, humidity), self.node(c, temperature));
                let (sense, data, wake) = (c.net(sense), c.net(data), c.net(wake));
                let wiring = dht22::Wiring { sense, data, wake, supply, humidity, temperature };
                let device = c.add_device(Box::new(Dht22::new(name, *model, wiring)));
                drawn_by(c, name, (device, 0), draws)?;
            }
            Device::Ds18b20 {
                name,
                serial,
                bits,
                parasite,
                sense,
                data,
                temperature,
                plus,
                minus,
                draws,
                wake,
            } => {
                let refused = |reason: &str| NetlistError::BadValue {
                    component: name.clone(),
                    reason: reason.into(),
                };
                if !(9..=12).contains(bits) {
                    return Err(refused("it measures with 9 to 12 bits"));
                }
                if serial >> 48 != 0 {
                    return Err(refused("its serial number has 48 bits"));
                }
                let supply = [self.node(c, plus), self.node(c, minus)];
                let temperature = self.node(c, temperature);
                let (sense, data, wake) = (c.net(sense), c.net(data), c.net(wake));
                let wiring = ds18b20::Wiring { sense, data, wake, supply, temperature };
                let device =
                    c.add_device(Box::new(Ds18b20::new(name, *serial, *bits, *parasite, wiring)));
                drawn_by(c, name, (device, 0), draws)?;
            }
        }
        Ok(())
    }

    fn add_bridge(&self, c: &mut Circuit, bridge: &Bridge) {
        match bridge {
            Bridge::ToDigital { name, node, net, family, delay, reference } => {
                let node = self.node(c, node);
                let net = c.net(net);
                let family = family.unwrap_or(self.logic_family);
                let reference = reference
                    .as_ref()
                    .map(|[plus, minus]| (self.node(c, plus), self.node(c, minus)));
                let index = c.bridge_to_digital(name, node, net, family);
                let adc = &mut c.adcs_mut()[index];
                adc.delay = *delay;
                adc.reference = reference;
            }
            Bridge::ToAnalog { name, net, node, family, supplies, rails } => {
                let node = self.node(c, node);
                let net = c.net(net);
                let family = family.unwrap_or(self.logic_family);
                // Kept in the order given even when a package has no output on
                // this net, so the reported series stay numbered as they were
                // asked for; such a tap only ever carries nothing.
                let taps: Vec<SupplyTap> = supplies
                    .iter()
                    .map(|spec| SupplyTap {
                        plus: self.node(c, &spec.plus),
                        minus: self.node(c, &spec.minus),
                        drivers: spec
                            .devices
                            .iter()
                            .flat_map(|device| c.digital.drivers_of(device, net))
                            .collect(),
                    })
                    .collect();
                for tap in &taps {
                    for driver in &tap.drivers {
                        c.digital.tap_driver(*driver);
                    }
                }
                let index = c.bridge_to_analog(name, net, node, family);
                for tap in taps {
                    c.dacs_mut()[index].add_tap(tap);
                }
                if let Some(spec) = rails {
                    let rails = Rails {
                        plus: self.node(c, &spec.plus),
                        minus: self.node(c, &spec.minus),
                        high_drop: spec.high_drop,
                        low_rise: spec.low_rise,
                    };
                    c.dacs_mut()[index].follow(rails);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn divider() -> Netlist {
        Netlist {
            components: vec![
                Component::VoltageSource {
                    name: "V1".into(),
                    plus: "in".into(),
                    minus: "gnd".into(),
                    waveform: Waveform::Dc { value: 10.0 },
                    ac_magnitude: 0.0,
                    ac_phase: 0.0,
                },
                Component::Resistor {
                    name: "R1".into(),
                    a: "in".into(),
                    b: "out".into(),
                    resistance: 1000.0,
                    tc1: 0.0,
                    tc2: 0.0,
                },
                Component::Resistor {
                    name: "R2".into(),
                    a: "out".into(),
                    b: "0".into(),
                    resistance: 3000.0,
                    tc1: 0.0,
                    tc2: 0.0,
                },
            ],
            ..Default::default()
        }
    }

    #[test]
    fn compiles_a_divider() {
        let circuit = divider().compile().unwrap();
        // Two named nodes plus ground.
        assert_eq!(circuit.node_count(), 3);
        assert_eq!(circuit.element_count(), 3);
    }

    #[test]
    fn every_spelling_of_ground_is_the_same_node() {
        for name in ["gnd", "GND", "0", "ground", "VSS"] {
            let mut nl = divider();
            if let Component::Resistor { b, .. } = &mut nl.components[2] {
                *b = name.into();
            }
            let circuit = nl.compile().unwrap();
            assert_eq!(circuit.node_count(), 3, "'{name}' should have been ground");
        }
    }

    #[test]
    fn duplicate_names_are_rejected() {
        let mut nl = divider();
        if let Component::Resistor { name, .. } = &mut nl.components[2] {
            *name = "R1".into();
        }
        assert_eq!(nl.compile().unwrap_err(), NetlistError::DuplicateName("R1".into()));
    }

    #[test]
    fn an_inverter_with_two_inputs_is_rejected() {
        let nl = Netlist {
            devices: vec![Device::Gate {
                name: "N1".into(),
                kind: GateKind::Not,
                inputs: vec!["a".into(), "b".into()],
                output: "y".into(),
                delay: 1e-9,
            }],
            ..Default::default()
        };
        assert!(matches!(nl.compile(), Err(NetlistError::BadTerminals { .. })));
    }

    #[test]
    fn empty_netlists_are_rejected() {
        assert_eq!(Netlist::default().compile().unwrap_err(), NetlistError::Empty);
    }

    #[test]
    fn a_referenced_bridge_switches_at_a_share_of_its_supply() {
        // A node at 55 % of a 10 V supply against thresholds of 58 % rising and
        // 38 % falling: it has not risen far enough. Raise it to 60 % and it has.
        let read = |node_volts: f64| {
            let json = format!(
                r#"{{"components":[
                    {{"type":"voltage_source","name":"VS","plus":"vdd","minus":"gnd",
                      "waveform":{{"type":"dc","value":10}}}},
                    {{"type":"voltage_source","name":"VI","plus":"a","minus":"gnd",
                      "waveform":{{"type":"dc","value":{node_volts}}}}}
                  ],
                  "bridges":[{{"direction":"to_digital","name":"S1","node":"a","net":"y",
                    "reference":["vdd","gnd"],
                    "family":{{"v_low":0,"v_high":5,"v_il":0.38,"v_ih":0.58,
                               "r_out":50,"rise":1e-9,"fall":1e-9}}}}]}}"#
            );
            let netlist: Netlist = serde_json::from_str(&json).unwrap();
            let mut circuit = netlist.compile().unwrap();
            let run = crate::solver::Simulator::default()
                .transient(&mut circuit, crate::solver::TransientConfig::new(1e-6))
                .unwrap();
            let net = run.net_names.iter().position(|n| n == "y").unwrap();
            run.digital[net].last().map(|(_, level)| *level)
        };
        let undecided = read(5.5);
        assert!(
            !matches!(undecided, Some(crate::digital::Logic::High | crate::digital::Logic::Low)),
            "5.5 V of 10 is inside the band, so nothing is decided: got {undecided:?}"
        );
        assert_eq!(read(6.0), Some(crate::digital::Logic::High));
        assert_eq!(read(3.0), Some(crate::digital::Logic::Low));
    }

    fn run(json: &str, stop: f64) -> crate::solver::TransientResult {
        let netlist: Netlist = serde_json::from_str(json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        crate::solver::Simulator::default()
            .transient(&mut circuit, crate::solver::TransientConfig::new(stop))
            .unwrap()
    }

    /// An output whose levels follow `vcc`, into `load` ohms, high or low, with
    /// the supply `volts` behind `series` ohms.
    fn on_rails(volts: &str, series: f64, high: bool, drop: (f64, f64), load: f64) -> String {
        let state = if high { "high" } else { "low" };
        let (high_drop, low_rise) = drop;
        format!(
            r#"{{"components":[
                {{"type":"voltage_source","name":"V1","plus":"in","minus":"0",
                  "waveform":{volts},"ac_magnitude":1}},
                {{"type":"resistor","name":"RS","a":"in","b":"vcc","resistance":{series}}},
                {{"type":"resistor","name":"RL","a":"y","b":"0","resistance":{load}}}
            ],"devices":[{{"type":"logic_source","name":"A","output":"a","state":"{state}"}}],
            "bridges":[{{"direction":"to_analog","name":"B1","net":"a","node":"y",
                "family":{{"v_low":{low_rise},"v_high":{v_high},"v_il":2,"v_ih":3,"r_out":50,"rise":1e-9,"fall":1e-9}},
                "supplies":[{{"plus":"vcc","minus":"0","devices":["A"]}}],
                "rails":{{"plus":"vcc","minus":"0","high_drop":{high_drop},"low_rise":{low_rise}}}}}]}}"#,
            v_high = 5.0 - high_drop
        )
    }

    fn dc(volts: f64) -> String {
        format!(r#"{{"type":"dc","value":{volts}}}"#)
    }

    fn volts_at(point: &crate::solver::OperatingPoint, node: &str) -> f64 {
        point.solution[point.unknown_names.iter().position(|n| *n == format!("v({node})")).unwrap()]
    }

    fn resting(json: &str) -> crate::solver::OperatingPoint {
        let netlist: Netlist = serde_json::from_str(json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        crate::solver::Simulator::default().operating_point(&mut circuit).unwrap()
    }

    #[test]
    fn an_output_on_rails_follows_a_supply_that_is_swept() {
        let sweep = r#"{"type":"pwl","points":[[0,5],[1e-3,2]]}"#;
        let result = run(&on_rails(sweep, 1e-3, true, (0.0, 0.0), 10e3), 1e-3);
        let y = result.unknown_names.iter().position(|n| n == "v(y)").unwrap();
        let share = 10e3 / 10.05e3;
        let (first, last) = (result.solution[0][y], result.solution.last().unwrap()[y]);
        assert!((first - 5.0 * share).abs() < 1e-3, "{first}");
        assert!((last - 2.0 * share).abs() < 1e-3, "{last}");
    }

    #[test]
    fn what_an_output_draws_sags_the_rail_it_follows() {
        // 5 V behind 100 Ω, into 100 Ω through the output's 50: 20 mA.
        let point = resting(&on_rails(&dc(5.0), 100.0, true, (0.0, 0.0), 100.0));
        assert!((volts_at(&point, "vcc") - 3.0).abs() < 1e-4, "{}", volts_at(&point, "vcc"));
        assert!((volts_at(&point, "y") - 2.0).abs() < 1e-4, "{}", volts_at(&point, "y"));
    }

    #[test]
    fn a_dropped_level_stays_that_far_under_the_rail() {
        for (supply, high, expected) in
            [(5.0, true, 3.4), (4.0, true, 2.4), (5.0, false, 0.25), (1.0, true, 0.25)]
        {
            let point = resting(&on_rails(&dc(supply), 1e-3, high, (1.6, 0.25), 1e9));
            let y = volts_at(&point, "y");
            assert!((y - expected).abs() < 1e-4, "{supply} V, high {high}: {y}");
        }
    }

    #[test]
    fn ripple_on_a_rail_comes_out_of_a_high_output_and_not_a_low_one() {
        // The same divider as above: 100 of the 250 Ω, with the current the
        // output takes moving the rail against the ripple.
        for (high, expected) in [(true, 0.4), (false, 0.0)] {
            let netlist: Netlist =
                serde_json::from_str(&on_rails(&dc(5.0), 100.0, high, (0.0, 0.0), 100.0)).unwrap();
            let mut circuit = netlist.compile().unwrap();
            let cfg = crate::solver::AcConfig { start_hz: 1e3, stop_hz: 1e3, points_per_decade: 1 };
            let run = crate::solver::Simulator::default().ac_sweep(&mut circuit, cfg).unwrap();
            let y = run.unknown_names.iter().position(|n| n == "v(y)").unwrap();
            let gain = run.magnitude[y][0];
            assert!((gain - expected).abs() < 1e-4, "high {high}: {gain}");
        }
    }

    fn fused(volts: f64) -> crate::solver::TransientResult {
        fused_for(volts, 20e-3)
    }

    fn fused_for(volts: f64, stop: f64) -> crate::solver::TransientResult {
        // A 1 A fuse with an I²t of 0.5 A²s feeding a 1 Ω load.
        run(
            &format!(
                r#"{{"components":[
                    {{"type":"voltage_source","name":"V1","plus":"in","minus":"0",
                      "waveform":{{"type":"dc","value":{volts}}}}},
                    {{"type":"fuse","name":"F1","a":"in","b":"out",
                      "resistance":0.01,"rated":1,"i2t":0.5}},
                    {{"type":"resistor","name":"RL","a":"out","b":"0","resistance":1}}
                ]}}"#
            ),
            stop,
        )
    }

    /// An LED matrix with one row and one column wired: the other lines are held
    /// by LEDs alone, which have no capacitance, so no step is short enough to
    /// make the jump out of the burn an easy one. Three lines each way is the
    /// smallest that does not solve in one go.
    #[test]
    fn an_led_burns_beside_nodes_that_only_leds_hold() {
        // The 1088AS's LED: 2.2 V and rated for 20 mA.
        let model = r#"{"is":8.4e-21,"n":2,"rs":0.568,"eg":2.72,"temp":300.15,"rated":0.02}"#;
        for (rows, columns) in [(3, 3), (8, 8)] {
            let size = format!("{rows} by {columns}");
            let mut parts = vec![
                r#"{"type":"voltage_source","name":"V1","plus":"in","minus":"0","waveform":{"type":"dc","value":5}}"#
                    .to_string(),
                r#"{"type":"resistor","name":"R1","a":"in","b":"c1","resistance":100}"#.to_string(),
            ];
            for row in 1..=rows {
                for column in 1..=columns {
                    let cathode = if row == 1 { "0".to_string() } else { format!("r{row}") };
                    parts.push(format!(
                        r#"{{"type":"diode","name":"D{row}{column}","anode":"c{column}","cathode":"{cathode}","model":{model}}}"#
                    ));
                }
            }
            let json = format!(r#"{{"components":[{}]}}"#, parts.join(","));
            let netlist: Netlist = serde_json::from_str(&json).unwrap();
            let mut circuit = netlist.compile().unwrap();
            let run = crate::solver::Simulator::default()
                .transient(&mut circuit, crate::solver::TransientConfig::new(40e-3))
                .unwrap_or_else(|e| panic!("{size}: {e}"));
            let burnt: Vec<&str> = run.failures.iter().map(|f| f.name.as_str()).collect();
            assert_eq!(burnt, ["D11"], "{size}");
            let column = run.unknown_names.iter().position(|n| n == "v(c1)").unwrap();
            let after = run.solution.last().unwrap()[column];
            assert!((after - 5.0).abs() < 1e-3, "{size}: {after} V with the LED open");
        }
    }

    #[test]
    fn a_fuse_carries_its_rating_for_ever() {
        let run = fused(0.99);
        assert!(run.failures.is_empty(), "{:?}", run.failures);
    }

    #[test]
    fn a_fuse_blows_when_its_melting_integral_is_spent() {
        // Ten amps through a 1 A fuse: 99 A² above the rating, so 0.5 A²s is
        // spent in about 5 ms, after which the load sees nothing.
        let run = fused(10.1);
        let failure = run.failures.first().expect("the fuse should have blown");
        assert_eq!(failure.name, "F1");
        assert!((failure.time - 0.5 / 99.0).abs() < 2e-4, "blew at {}", failure.time);
        assert!((failure.peak - 10.0).abs() < 0.1, "peak {}", failure.peak);
        let out = run.unknown_names.iter().position(|n| n == "v(out)").unwrap();
        assert!(run.solution.last().unwrap()[out].abs() < 1e-3);
    }

    #[test]
    fn a_modest_overload_takes_its_time_to_blow_a_fuse() {
        // 2.75 times the rating through a 1 A fuse: IEC 60127-2 gives a type F
        // fuse between 10 ms and 2 s for that. The element alone would never
        // melt, so it waits on the end caps and glass warming behind it.
        let run = fused_for(2.75 * 1.01, 3.0);
        let failure = run.failures.first().expect("2.75 times its rating should blow it");
        assert!(failure.time > 10e-3 && failure.time < 2.0, "blew at {} s", failure.time);
    }

    #[test]
    fn half_as_much_again_as_its_rating_does_not_blow_a_fuse() {
        // IEC 60127-2 has a type F fuse hold 1.5 times its rating for an hour,
        // and UL 248 has one carry 110 % indefinitely. Run for a minute — a
        // hundred and twenty of the slow mass's time constants are not needed
        // to see that it is not on its way: the load sits below the fusing
        // current, which is where it settles.
        for amps in [1.1, 1.35, 1.5] {
            let run = fused_for(amps * 1.01, 60.0);
            assert!(run.failures.is_empty(), "{amps} A blew it: {:?}", run.failures);
        }
    }

    #[test]
    fn a_fuse_follows_the_iec_60127_type_f_table() {
        // The whole curve, read off the thermal model rather than simulated:
        // multiples of the rating against the window IEC 60127-2 sheet 1 allows.
        use crate::elements::Fuse;
        let fuse = Fuse::new("F1", 1, 0, 0.01, 1.0, 0.5);
        assert_eq!(fuse.time_to_blow(1.5), None, "1.5 times must hold for an hour, it never blows");
        for (multiple, lo, hi) in
            [(2.1, 0.0, 30.0 * 60.0), (2.75, 10e-3, 2.0), (4.0, 3e-3, 0.3), (10.0, 0.0, 20e-3)]
        {
            let t = fuse.time_to_blow(multiple).unwrap_or(f64::INFINITY);
            assert!(t > lo && t < hi, "{multiple} times the rating blew it in {t} s");
        }
    }

    fn transformer(load: f64) -> (crate::solver::TransientResult, usize, usize) {
        // 10 V peak at 1 kHz on a 1:2 transformer, tightly coupled, with a
        // magnetising inductance large enough to be no load at all.
        let run = run(
            &format!(
                r#"{{"components":[
                    {{"type":"voltage_source","name":"V1","plus":"p","minus":"0",
                      "waveform":{{"type":"sine","offset":0,"amplitude":10,"frequency":1000}}}},
                    {{"type":"transformer","name":"T1","primary":["p","0"],"secondary":["s","sb"],
                      "l1":1,"l2":4,"coupling":0.9999,"r1":0.01,"r2":0.04}},
                    {{"type":"resistor","name":"RL","a":"s","b":"sb","resistance":{load}}},
                    {{"type":"resistor","name":"RG","a":"sb","b":"0","resistance":1e6}}
                ]}}"#
            ),
            5e-3,
        );
        let s = run.unknown_names.iter().position(|n| n == "v(s)").unwrap();
        let sb = run.unknown_names.iter().position(|n| n == "v(sb)").unwrap();
        (run, s, sb)
    }

    #[test]
    fn a_transformer_steps_up_by_its_turns_ratio() {
        let (run, s, sb) = transformer(1e3);
        let peak = run
            .time
            .iter()
            .zip(&run.solution)
            .filter(|(t, _)| **t > 2e-3)
            .map(|(_, x)| (x[s] - x[sb]).abs())
            .fold(0.0, f64::max);
        assert!((peak - 20.0).abs() < 0.3, "secondary peaked at {peak}");
    }

    #[test]
    fn a_transformer_carries_power_across_its_windings() {
        // Loaded with 100 Ω the secondary draws 200 mA peak; the primary has to
        // supply twice that, and does so in the opposite sense of the dot.
        let (run, s, sb) = transformer(100.0);
        let primary = run.unknown_names.iter().position(|n| n == "i(T1.0)").unwrap();
        let late: Vec<_> = run.time.iter().zip(&run.solution).filter(|(t, _)| **t > 2e-3).collect();
        let i_primary = late.iter().map(|(_, x)| x[primary].abs()).fold(0.0, f64::max);
        let v_secondary = late.iter().map(|(_, x)| (x[s] - x[sb]).abs()).fold(0.0, f64::max);
        assert!((v_secondary - 20.0).abs() < 0.5, "secondary {v_secondary}");
        assert!((i_primary - 0.4).abs() < 0.03, "primary current {i_primary}");
    }

    #[test]
    fn a_transformer_passes_no_dc() {
        let json = r#"{"components":[
            {"type":"voltage_source","name":"V1","plus":"p","minus":"0",
             "waveform":{"type":"dc","value":5}},
            {"type":"resistor","name":"R1","a":"p","b":"q","resistance":10},
            {"type":"transformer","name":"T1","primary":["q","0"],"secondary":["s","0"],
             "l1":1,"l2":1,"coupling":0.99,"r1":1}
        ]}"#;
        let netlist: Netlist = serde_json::from_str(json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        let op = crate::solver::Simulator::default().operating_point(&mut circuit).unwrap();
        let v = |n: &str| {
            let i = op.unknown_names.iter().position(|u| *u == format!("v({n})")).unwrap();
            op.solution[i]
        };
        // The primary is its copper, 1 Ω under 10: a divider, and nothing across.
        assert!((v("q") - 5.0 / 11.0).abs() < 1e-6, "{}", v("q"));
        assert!(v("s").abs() < 1e-6);
    }

    #[test]
    fn a_memory_keeps_what_was_written_and_starts_from_its_contents() {
        // Two address lines, four bits. Word 1 starts at 10; word 2 is written
        // with 5 between 0.5 and 1 µs; the address then goes 2, 1, 2.
        let json = r#"{
            "components":[],
            "devices":[
                {"type":"logic_source","name":"A0","output":"a0","state":"low","flips":[2e-6,3e-6]},
                {"type":"logic_source","name":"A1","output":"a1","state":"high","flips":[2e-6,3e-6]},
                {"type":"logic_source","name":"W","output":"w","state":"low","flips":[0.5e-6,1e-6]},
                {"type":"logic_source","name":"D0","output":"d0","state":"high"},
                {"type":"logic_source","name":"D1","output":"d1","state":"low"},
                {"type":"logic_source","name":"D2","output":"d2","state":"high"},
                {"type":"logic_source","name":"D3","output":"d3","state":"low"},
                {"type":"memory","name":"M1","address":["a0","a1"],
                 "data_in":["d0","d1","d2","d3"],"data_out":["q0","q1","q2","q3"],
                 "write":"w","contents":[0,10]}
            ]}"#;
        let run = run(json, 4e-6);
        let level_at = |name: &str, t: f64| {
            let net = run.net_names.iter().position(|n| n == name).unwrap();
            run.digital[net].iter().take_while(|(when, _)| *when <= t).last().map(|(_, l)| *l)
        };
        let word_at = |t: f64| {
            (0..4).try_fold(0u32, |word, bit| {
                let high = level_at(&format!("q{bit}"), t)?.as_bool()?;
                Some(word | u32::from(high) << bit)
            })
        };
        assert_eq!(word_at(0.2e-6), None, "word 2 holds nothing known before the write");
        assert_eq!(word_at(1.5e-6), Some(5));
        assert_eq!(word_at(2.5e-6), Some(10));
        assert_eq!(word_at(3.5e-6), Some(5), "still holding what was written");
    }

    /// Four bits of every net named `q0`..`q3` at a moment, or `None` while any
    /// of them is undecided.
    /// Every chip pin is logic that reads volts, whose level is known only once
    /// the analog side is solved.
    #[test]
    fn gates_that_read_volts_drive_their_levels_from_the_start() {
        let run = run(
            r#"{"components":[{"type":"voltage_source","name":"V1","plus":"in","minus":"0",
                               "waveform":{"type":"dc","value":5}}],
                "devices":[{"type":"gate","name":"N1","kind":"not","inputs":["a"],"output":"b"},
                           {"type":"gate","name":"N2","kind":"not","inputs":["b"],"output":"c"}],
                "bridges":[{"direction":"to_digital","name":"AD","node":"in","net":"a"}]}"#,
            20e-9,
        );
        let c = &run.digital[run.net_names.iter().position(|n| n == "c").unwrap()];
        assert!(c.iter().all(|(_, level)| *level != Logic::Unknown), "{c:?}");
        assert_eq!(c.last(), Some(&(0.0, Logic::High)));
    }

    #[test]
    fn a_preset_that_reads_volts_is_no_edge_to_what_its_output_clocks() {
        let run = run(
            r#"{"components":[{"type":"voltage_source","name":"V1","plus":"in","minus":"0",
                               "waveform":{"type":"dc","value":5}}],
                "devices":[{"type":"d_flip_flop","name":"F1","clock":"never","data":"never",
                            "preset":"p","q":"q1","q_not":"n1"},
                           {"type":"d_flip_flop","name":"F2","clock":"q1","data":"n2",
                            "q":"q2","q_not":"n2"}],
                "bridges":[{"direction":"to_digital","name":"AD","node":"in","net":"p"}]}"#,
            20e-9,
        );
        let last = |net: &str| {
            let net = run.net_names.iter().position(|n| n == net).unwrap();
            run.digital[net].last().map(|(_, level)| *level)
        };
        assert_eq!(last("q1"), Some(Logic::High));
        assert_eq!(last("q2"), Some(Logic::Low));
    }

    #[test]
    fn the_operating_point_has_what_the_logic_comes_to() {
        let point = resting(
            r#"{"components":[{"type":"resistor","name":"RL","a":"y","b":"0","resistance":1e4}],
                "devices":[{"type":"logic_source","name":"A","output":"a","state":"low"},
                           {"type":"gate","name":"N","kind":"not","inputs":["a"],"output":"b"}],
                "bridges":[{"direction":"to_analog","name":"DA","net":"b","node":"y"}]}"#,
        );
        assert!(volts_at(&point, "y") > 4.0, "{}", volts_at(&point, "y"));
    }

    /// `V1` at `volts`, read into a chain of inverters that is loaded at `y`.
    fn read_from_volts(volts: f64, rest: &str) -> String {
        format!(
            r#"{{"components":[{{"type":"voltage_source","name":"V1","plus":"in","minus":"0",
                    "waveform":{{"type":"dc","value":{volts}}}}},
                    {{"type":"resistor","name":"RL","a":"y","b":"0","resistance":1e6}}{rest}}}"#
        )
    }

    #[test]
    fn the_operating_point_reads_logic_inputs_from_volts() {
        // Two inverters with a resistor between, so that the second reads what
        // the first one's output comes to: one solve and then another.
        let chain = |volts| {
            let point = resting(&read_from_volts(
                volts,
                r#",{"type":"resistor","name":"R1","a":"m","b":"n","resistance":1e3},
                    {"type":"resistor","name":"R2","a":"n","b":"0","resistance":1e6}],
                "devices":[{"type":"gate","name":"N1","kind":"not","inputs":["a"],"output":"b"},
                           {"type":"gate","name":"N2","kind":"not","inputs":["c"],"output":"d"}],
                "bridges":[{"direction":"to_digital","name":"A1","node":"in","net":"a"},
                           {"direction":"to_analog","name":"D1","net":"b","node":"m"},
                           {"direction":"to_digital","name":"A2","node":"n","net":"c"},
                           {"direction":"to_analog","name":"D2","net":"d","node":"y"}]"#,
            ));
            volts_at(&point, "y")
        };
        assert!(chain(5.0) > 4.9, "{}", chain(5.0));
        assert!(chain(0.0) < 0.1, "{}", chain(0.0));
    }

    #[test]
    fn a_chain_longer_than_the_least_rounds_is_read_to_its_end() {
        // A dozen inverters with volts between each: a solve for every one.
        const STAGES: usize = 12;
        let mut parts = String::new();
        let (mut gates, mut bridges) = (Vec::new(), Vec::new());
        for i in 0..STAGES {
            let from = if i == 0 { "in".to_string() } else { format!("n{i}") };
            let to = if i == STAGES - 1 { "y".to_string() } else { format!("n{}", i + 1) };
            if i > 0 {
                parts += &format!(
                    r#",{{"type":"resistor","name":"R{i}","a":"{from}","b":"0","resistance":1e5}}"#
                );
            }
            gates.push(format!(
                r#"{{"type":"gate","name":"N{i}","kind":"not","inputs":["a{i}"],"output":"b{i}"}}"#
            ));
            bridges.push(format!(
                r#"{{"direction":"to_digital","name":"A{i}","node":"{from}","net":"a{i}"}}"#
            ));
            bridges.push(format!(
                r#"{{"direction":"to_analog","name":"D{i}","net":"b{i}","node":"{to}"}}"#
            ));
        }
        let chain = |volts| {
            let rest = format!(
                r#"{parts}],"devices":[{}],"bridges":[{}]"#,
                gates.join(","),
                bridges.join(",")
            );
            resting(&read_from_volts(volts, &rest))
        };
        let (high, low) = (chain(5.0), chain(0.0));
        assert!(volts_at(&high, "y") > 4.9 && !high.logic_unread, "{}", volts_at(&high, "y"));
        assert!(volts_at(&low, "y") < 0.1 && !low.logic_unread, "{}", volts_at(&low, "y"));
    }

    #[test]
    fn an_inverter_fed_its_own_output_is_left_unread_and_the_rest_is_read() {
        // TTL thresholds read half the supply as high, so it has no resting state.
        let point = resting(&read_from_volts(
            0.0,
            r#",{"type":"resistor","name":"R1","a":"y","b":"x","resistance":1e3},
                {"type":"resistor","name":"R2","a":"z","b":"0","resistance":1e6},
                {"type":"voltage_source","name":"V2","plus":"h","minus":"0","waveform":{"type":"dc","value":2.5}},
                {"type":"resistor","name":"R3","a":"h","b":"y","resistance":1e3}],
            "devices":[{"type":"gate","name":"N","kind":"not","inputs":["a"],"output":"b"},
                       {"type":"gate","name":"M","kind":"not","inputs":["c"],"output":"d"}],
            "bridges":[{"direction":"to_digital","name":"B","node":"in","net":"c"},
                       {"direction":"to_analog","name":"E","net":"d","node":"z"},
                       {"direction":"to_digital","name":"A","node":"x","net":"a",
                        "family":{"v_low":0,"v_high":5,"v_il":0.8,"v_ih":2,"r_out":50,"rise":2e-9,"fall":2e-9}},
                       {"direction":"to_analog","name":"D","net":"b","node":"y"}]"#,
        ));
        let (y, z) = (volts_at(&point, "y"), volts_at(&point, "z"));
        // Neither of the gate's levels: its output is released, as if never read.
        assert!((y - 2.5).abs() < 0.1, "{y}");
        assert!(z > 4.9, "{z}");
        assert!(point.logic_unread);
    }

    #[test]
    fn a_frequency_sweep_and_noise_are_taken_around_the_levels_read() {
        // The inverter's input is low, so its output is high and the diode on: it
        // takes the signal at `s` down, and the noise of R1 there with it.
        let netlist: Netlist = serde_json::from_str(&read_from_volts(
            0.0,
            r#",{"type":"voltage_source","name":"V2","plus":"ac","minus":"0",
                    "waveform":{"type":"dc","value":0},"ac_magnitude":1},
                {"type":"resistor","name":"R1","a":"ac","b":"s","resistance":1e4},
                {"type":"capacitor","name":"C1","a":"s","b":"d","capacitance":1e-3},
                {"type":"resistor","name":"R2","a":"y","b":"d","resistance":1e6},
                {"type":"diode","name":"D1","anode":"d","cathode":"0"}],
            "devices":[{"type":"gate","name":"N","kind":"not","inputs":["a"],"output":"b"}],
            "bridges":[{"direction":"to_digital","name":"A","node":"in","net":"a"},
                       {"direction":"to_analog","name":"D","net":"b","node":"y"}]"#,
        ))
        .unwrap();
        let band = crate::solver::AcConfig { start_hz: 1e3, stop_hz: 1e3, points_per_decade: 1 };

        let mut circuit = netlist.compile().unwrap();
        let sweep = crate::solver::Simulator::default().ac_sweep(&mut circuit, band).unwrap();
        let s = sweep.unknown_names.iter().position(|n| n == "v(s)").unwrap();
        assert!(sweep.magnitude[s][0] < 0.7, "{}", sweep.magnitude[s][0]);

        let cfg = crate::noise::NoiseConfig { band, output: ("s".into(), None), input: None };
        let mut circuit = netlist.compile().unwrap();
        let noise = crate::solver::Simulator::default().noise_sweep(&mut circuit, &cfg).unwrap();
        // With the diode off it is 4kT of nearly 10 kΩ: 1.6e-16.
        assert!(noise.output[0] < 1.2e-16, "{}", noise.output[0]);
    }

    fn word_at(run: &crate::solver::TransientResult, t: f64) -> Option<u32> {
        (0..4).try_fold(0u32, |word, bit| {
            let net = run.net_names.iter().position(|n| *n == format!("q{bit}"))?;
            let level = run.digital[net]
                .iter()
                .take_while(|(when, _)| *when <= t)
                .last()
                .map(|(_, l)| *l)?;
            Some(word | u32::from(level.as_bool()?) << bit)
        })
    }

    fn eeprom(
        sources: &str,
        contents: &str,
        programming: &str,
        stop: f64,
    ) -> crate::solver::TransientResult {
        run(
            &format!(
                r#"{{"components":[],"devices":[{sources},
                    {{"type":"logic_source","name":"D0","output":"d0","state":"high"}},
                    {{"type":"logic_source","name":"D1","output":"d1","state":"low"}},
                    {{"type":"logic_source","name":"D2","output":"d2","state":"high"}},
                    {{"type":"logic_source","name":"D3","output":"d3","state":"low"}},
                    {{"type":"memory","name":"M1","address":["a0","a1"],
                      "data_in":["d0","d1","d2","d3"],"data_out":["q0","q1","q2","q3"],
                      "write":"w","contents":{contents},"blank":15,
                      "programming":{programming}}}]}}"#
            ),
            stop,
        )
    }

    #[test]
    fn an_eeprom_takes_its_write_time_and_polls_meanwhile() {
        // Word 0 holds 15; 5 is written into it by a pulse ending at 2 µs, and
        // the array takes a millisecond. Until then the top bit reads back as
        // the complement of what is going in and the rest as nothing.
        let run = eeprom(
            r#"{"type":"logic_source","name":"A0","output":"a0","state":"low"},
               {"type":"logic_source","name":"A1","output":"a1","state":"low"},
               {"type":"logic_source","name":"W","output":"w","state":"low","flips":[1e-6,2e-6]}"#,
            "[15]",
            r#"{"write_time":1e-3,"timer":"m1_timer"}"#,
            1.5e-3,
        );
        assert_eq!(word_at(&run, 0.5e-6), Some(15), "before the write");
        let polled = |bit: usize| {
            let net = run.net_names.iter().position(|n| *n == format!("q{bit}")).unwrap();
            run.digital[net].iter().take_while(|(when, _)| *when <= 0.5e-3).last().map(|(_, l)| *l)
        };
        assert_eq!(polled(3), Some(Logic::High), "bit 3 of 5 is low, so it polls high");
        assert_eq!(polled(0), Some(Logic::Unknown));
        assert_eq!(word_at(&run, 0.9e-3), None, "still writing");
        assert_eq!(word_at(&run, 1.1e-3), Some(5), "written");
    }

    #[test]
    fn an_eeprom_page_takes_words_from_one_page_only() {
        // Pages of two words, loaded within 150 µs of each other. Words 0 and 1
        // go in together; word 3, on the next page, arrives while they are
        // still loading and is not taken. The address then walks back over all
        // three once the write is done.
        let run = eeprom(
            r#"{"type":"logic_source","name":"A0","output":"a0","state":"low","flips":[20e-6,1.3e-3]},
               {"type":"logic_source","name":"A1","output":"a1","state":"low","flips":[40e-6,1.25e-3]},
               {"type":"logic_source","name":"W","output":"w","state":"low",
                "flips":[10e-6,11e-6,30e-6,31e-6,50e-6,51e-6]}"#,
            "[0,0,0,9]",
            r#"{"write_time":1e-3,"page":2,"load_window":150e-6,"timer":"m1_timer"}"#,
            1.4e-3,
        );
        assert_eq!(word_at(&run, 1.2e-3), Some(9), "word 3 was never taken");
        assert_eq!(word_at(&run, 1.27e-3), Some(5), "word 1 written");
        assert_eq!(word_at(&run, 1.35e-3), Some(5), "word 0 written");
        assert_eq!(word_at(&run, 1.0e-3), None, "the page is still being written at 1 ms");
    }

    /// A program as the Intel HEX a toolchain writes: sixteen bytes a
    /// record, each with its checksum, and the end-of-file record.
    fn hex_of(words: &[u16]) -> String {
        let bytes: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        let mut text = String::new();
        for (i, chunk) in bytes.chunks(16).enumerate() {
            let address = (i * 16) as u16;
            let mut record = vec![chunk.len() as u8, (address >> 8) as u8, address as u8, 0];
            record.extend_from_slice(chunk);
            let sum = record.iter().fold(0u8, |a, b| a.wrapping_add(*b));
            record.push(sum.wrapping_neg());
            text.push(':');
            text.extend(record.iter().map(|b| format!("{b:02X}")));
            text.push('\n');
        }
        text + ":00000001FF\n"
    }

    fn mcu_json(firmware: &str, pins: &str) -> String {
        format!(
            r#"{{"components":[],"devices":[{{"type":"mcu","name":"U1",
                "firmware":{},"pins":{pins},"wake":"u1_wake"}}]}}"#,
            serde_json::to_string(firmware).unwrap()
        )
    }

    #[test]
    fn a_microcontroller_runs_its_firmware_through_the_solver() {
        //        sbi  DDRB, 5        ; 0x9A25   2
        // loop:  sbi  PINB, 5        ; 0x9A1D   2
        //        ldi  r24, lo(4000)  ; 0xEA80   1
        //        ldi  r25, hi(4000)  ; 0xE09F   1
        // wait:  sbiw r24, 1         ; 0x9701   2
        //        brne wait           ; 0xF7F1   2 taken, 1 not
        //        rjmp loop           ; 0xCFFA   2
        let firmware = hex_of(&[0x9A25, 0x9A1D, 0xEA80, 0xE09F, 0x9701, 0xF7F1, 0xCFFA]);
        let run = run(&mcu_json(&firmware, r#"{"PB5":{"output":"led"}}"#), 3e-3);
        let net = run.net_names.iter().position(|n| n == "led").unwrap();
        let edges = &run.digital[net];
        // A toggle every 2 + 1 + 1 + (4 * 4000 - 1) + 2 = 16 005 cycles at
        // 16 MHz, the first as the first `sbi PINB` ends at cycle 4; the pin
        // went low as `sbi DDRB` ended at 2. The trace opens with the level the
        // net started at.
        let expected = [
            (0, Logic::HighZ),
            (2, Logic::Low),
            (4, Logic::High),
            (16_009, Logic::Low),
            (32_014, Logic::High),
        ];
        assert_eq!(edges.len(), expected.len(), "{edges:?}");
        for ((t, level), (cycle, want)) in edges.iter().zip(expected) {
            assert!((t * 16e6 - f64::from(cycle)).abs() < 1e-6, "{t} for cycle {cycle}");
            assert_eq!(*level, want);
        }
    }

    /// Which LCD modules end up on U1's bus: only one whose SDA is on PC4's
    /// net and whose SCL is on PC5's. Swapped, half-wired or wired elsewhere,
    /// it is built on its own, on no bus.
    #[test]
    fn an_i2c_device_is_on_the_bus_only_with_sda_on_pc4_and_scl_on_pc5() {
        let pins = r#"{"PC4":{"input":"sda_in","output":"sda"},"PC5":{"output":"scl"},
                       "PB0":{"output":"other"}}"#;
        let lcd = |name: &str, sda: &str, scl: &str| {
            format!(r#",{{"type":"i2c_lcd","name":"{name}","address":39,"sda":{sda},"scl":{scl}}}"#)
        };
        let lcds = [
            lcd("ON", r#""sda""#, r#""scl""#),
            lcd("READ_SIDE", r#""sda_in""#, r#""scl""#),
            lcd("SWAPPED", r#""scl""#, r#""sda""#),
            lcd("NO_SDA", "null", r#""scl""#),
            lcd("ELSEWHERE", r#""other""#, r#""scl""#),
        ]
        .concat();
        let json = mcu_json(&hex_of(&[0xCFFF]), pins)
            .replace(r#""wake":"u1_wake"}"#, &format!(r#""wake":"u1_wake"}}{lcds}"#));
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let c = netlist.compile().unwrap();
        let mcu = c.digital.device("U1").unwrap().as_any().downcast_ref::<Mcu>().unwrap();
        let on: Vec<&str> = mcu.i2c().targets.iter().map(|t| t.name()).collect();
        assert_eq!(on, ["ON", "READ_SIDE"]);
        for alone in ["SWAPPED", "NO_SDA", "ELSEWHERE"] {
            let device = c.digital.device(alone).unwrap();
            assert!(device.as_any().downcast_ref::<i2c::Unattached>().is_some(), "{alone}");
        }
        assert!(c.digital.device("ON").is_none(), "built into its master, not beside it");
    }

    /// An adapter is the master of the modules on its two lines, and stands aside
    /// for a board's.
    #[test]
    fn an_i2c_device_is_an_adapters_only_where_no_board_is_the_master() {
        let parts = r#",{"type":"bus_adapter","name":"A","protocol":"i2c","sda":"sda","scl":"scl",
                         "wake":"a_wake","clock":100000},
                       {"type":"bus_adapter","name":"B","protocol":"i2c","sda":"b_sda","scl":"b_scl",
                         "wake":"b_wake","clock":100000},
                       {"type":"i2c_lcd","name":"SHARED","address":39,"sda":"sda","scl":"scl"},
                       {"type":"i2c_lcd","name":"ALONE","address":39,"sda":"b_sda","scl":"b_scl"}"#;
        let pins = r#"{"PC4":{"output":"sda"},"PC5":{"output":"scl"}}"#;
        let json = mcu_json(&hex_of(&[0xCFFF]), pins)
            .replace(r#""wake":"u1_wake"}"#, &format!(r#""wake":"u1_wake"}}{parts}"#));
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let c = netlist.compile().unwrap();
        let of = |name: &str| {
            let device = c.digital.device(name).unwrap().as_any();
            let bus = match device.downcast_ref::<Mcu>() {
                Some(mcu) => mcu.i2c(),
                None => device.downcast_ref::<BusAdapter>().unwrap().bus(),
            };
            bus.targets.iter().map(|t| t.name().to_string()).collect::<Vec<_>>()
        };
        assert_eq!(of("U1"), ["SHARED"]);
        assert_eq!(of("A"), Vec::<String>::new());
        assert_eq!(of("B"), ["ALONE"]);
    }

    /// Two boards, A4 to A4 and A5 to A5: one writes a byte to the other and
    /// reads one back, and each sends what its TWI says out of its UART. The
    /// one addressed is slow to answer, so the clock has to wait for it. An
    /// LCD on the same lines is then written to by the first.
    #[test]
    fn two_boards_talk_over_i2c() {
        use crate::avr::asm::*;
        const TWSR: u16 = 0xB9;
        const TWBR: u16 = 0xB8;
        const TWAR: u16 = 0xBA;
        const TWDR: u16 = 0xBB;
        const TWCR: u16 = 0xBC;
        const UCSR0B: u16 = 0xC1;
        const UDR0: u16 = 0xC6;
        // TWINT with TWEN, and with TWSTA, TWSTO or TWEA.
        const GO: u8 = 0x84;
        // PC4 and PC5 pulled up, as Wire has them, and the UART sending.
        let setup = |words: &mut Vec<u16>| {
            words.extend([ldi(16, 0x30), out(0x08, 16), ldi(16, 0x08)]);
            words.extend(sts(UCSR0B, 16));
        };
        let put = |words: &mut Vec<u16>, register: u16, value: u8| {
            words.push(ldi(16, value));
            words.extend(sts(register, 16));
        };
        let wait = |words: &mut Vec<u16>| {
            words.extend(lds(17, TWCR));
            words.extend([sbrs(17, 7), rjmp(-4)]);
        };
        let say = |words: &mut Vec<u16>, register: u16| {
            words.extend(lds(18, register));
            words.extend(sts(UDR0, 18));
        };
        // 768 cycles: several bits at 100 kHz.
        let pause = [ldi(24, 0), dec(24), brne(-2)];

        let mut master = Vec::new();
        setup(&mut master);
        put(&mut master, TWBR, 72);
        master.extend(pause);
        let act = |words: &mut Vec<u16>, control: u8, report: &[u16]| {
            put(words, TWCR, control);
            wait(words);
            report.iter().for_each(|&register| say(words, register));
        };
        act(&mut master, GO | 0x20, &[]);
        put(&mut master, TWDR, 8 << 1);
        act(&mut master, GO, &[TWSR]);
        put(&mut master, TWDR, 0x5A);
        act(&mut master, GO, &[TWSR]);
        // STOP, and as `Wire` does, wait for TWSTO to clear: it is out then.
        put(&mut master, TWCR, GO | 0x10);
        master.extend(lds(17, TWCR));
        master.extend([sbrc(17, 4), rjmp(-4)]);
        act(&mut master, GO | 0x20, &[]);
        put(&mut master, TWDR, 8 << 1 | 1);
        act(&mut master, GO, &[TWSR]);
        act(&mut master, GO, &[TWDR]);
        put(&mut master, TWCR, GO | 0x10);
        master.extend(lds(17, TWCR));
        master.extend([sbrc(17, 4), rjmp(-4)]);
        act(&mut master, GO | 0x20, &[]);
        put(&mut master, TWDR, 0x27 << 1);
        act(&mut master, GO, &[TWSR]);
        put(&mut master, TWCR, GO | 0x10);
        master.push(rjmp(-1));

        let mut slave = Vec::new();
        setup(&mut slave);
        put(&mut slave, TWAR, 8 << 1);
        put(&mut slave, TWCR, 0x44);
        let top = slave.len();
        wait(&mut slave);
        say(&mut slave, TWSR);
        say(&mut slave, TWDR);
        slave.extend(pause);
        put(&mut slave, TWDR, 0xC3);
        put(&mut slave, TWCR, GO | 0x40);
        slave.push(rjmp(top as i16 - slave.len() as i16 - 1));

        let board = |name: &str, words: &[u16]| {
            format!(
                r#"{{"type":"mcu","name":"{name}","firmware":{},"wake":"{name}_wake",
                    "pins":{{"PC4":{{"input":"sda","output":"sda"}},
                            "PC5":{{"input":"scl","output":"scl"}}}}}}"#,
                serde_json::to_string(&hex_of(words)).unwrap()
            )
        };
        let lcd = r#"{"type":"i2c_lcd","name":"LCD","address":39,"sda":"sda","scl":"scl"}"#;
        let json = format!(
            r#"{{"components":[],"devices":[{},{},{lcd}]}}"#,
            board("U1", &master),
            board("U2", &slave)
        );
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        crate::solver::Simulator::default()
            .transient(&mut circuit, crate::solver::TransientConfig::new(3e-3))
            .unwrap();
        let said = |name: &str| {
            let device = circuit.digital.device(name).unwrap().as_any();
            let mcu = device.downcast_ref::<Mcu>().unwrap();
            mcu.serial().iter().map(|sent| sent.byte).collect::<Vec<_>>()
        };
        // Acknowledged: the address, the byte, the address again; then what was
        // read, and the LCD's address.
        assert_eq!(said("U1"), [0x18, 0x28, 0x40, 0xC3, 0x18]);
        // Each status with what TWDR held: addressed to be written, the byte,
        // the STOP, addressed to be read, and the master not acknowledging.
        assert_eq!(said("U2"), [0x60, 0x10, 0x80, 0x5A, 0xA0, 0xC3, 0xA8, 0x11, 0xC0, 0xC3]);
    }

    /// A Pico's controller does not hear a board, so the board is told, and only
    /// one whose own SDA and SCL it is on.
    #[cfg(feature = "rp2040")]
    #[test]
    fn a_board_is_told_of_an_rp2040_on_its_i2c_lines() {
        let pico = |sda: &str, scl: &str| {
            format!(
                r#",{{"type":"pico","name":"P1","firmware":[0],"wake":"p1_wake",
                    "pins":{{"GP4":{{"output":"{sda}"}},"GP5":{{"output":"{scl}"}}}}}}"#
            )
        };
        let told = |sda: &str, scl: &str| {
            let pins = r#"{"PC4":{"output":"sda"},"PC5":{"output":"scl"}}"#;
            let json = mcu_json(&hex_of(&[0xCFFF]), pins).replace(
                r#""wake":"u1_wake"}"#,
                &format!(r#""wake":"u1_wake"}}{}"#, pico(sda, scl)),
            );
            let netlist: Netlist = serde_json::from_str(&json).unwrap();
            let c = netlist.compile().unwrap();
            let mcu = c.digital.device("U1").unwrap().as_any().downcast_ref::<Mcu>().unwrap();
            mcu.i2c().has_pico()
        };
        assert!(told("sda", "scl"));
        assert!(!told("scl", "sda"));
        assert!(!told("sda", "other"));
    }

    #[test]
    fn a_microcontroller_with_bad_firmware_or_pins_is_refused() {
        let good = hex_of(&[0xCFFF]);
        let compile = |json: String| {
            let netlist: Netlist = serde_json::from_str(&json).unwrap();
            netlist.compile().map(|_| ())
        };
        assert_eq!(compile(mcu_json(&good, "{}")), Ok(()));

        let corrupt = good.replacen("FF", "FE", 1);
        let err = compile(mcu_json(&corrupt, "{}")).unwrap_err();
        assert!(err.to_string().contains("line 1: checksum"), "{err}");

        // One byte at 0x8000, just past 32 KB, behind an extended address of
        // zero so the line number has something to point past.
        let too_big = ":020000040000FA\n:01800000AAD5\n:00000001FF\n";
        let err = compile(mcu_json(too_big, "{}")).unwrap_err();
        assert!(err.to_string().contains("line 2"), "{err}");

        let err = compile(mcu_json(&good, r#"{"PB9":{"output":"x"}}"#)).unwrap_err();
        assert!(matches!(err, NetlistError::BadTerminals { .. }), "{err}");

        let json = mcu_json(&good, "{}")
            .replace(r#""type":"mcu","#, r#""type":"mcu","model":"attiny13","#);
        assert!(matches!(compile(json), Err(NetlistError::BadValue { .. })));

        // An ATtiny85 has no bootloader to ask for.
        let json = mcu_json(&good, "{}").replace(
            r#""type":"mcu","#,
            r#""type":"mcu","model":"attiny85","bootloader":"optiboot","#,
        );
        let err = compile(json).unwrap_err();
        assert!(err.to_string().contains("an ATtiny85 has none"), "{err}");
    }

    /// Software I2C on PB0 and PB2, onto nets with nothing analog on them: the
    /// module's pull-ups hold the lines, and it acknowledges and takes a byte.
    #[test]
    fn an_attiny85_reaches_an_i2c_module_wired_to_pb0_and_pb2() {
        use crate::avr::asm::*;
        // DDRB, PORTB and PINB at their I/O addresses. A line is pulled by
        // making its pin an output, PORTB holding zero.
        let (ddr, port, pin) = (0x17, 0x18, 0x16);
        let mut words = vec![sbi(ddr, 1), sbi(ddr, 3), sbi(ddr, 4)];
        // To the module at 0x27 an address and a byte, then an address nobody
        // has, which tells a line held high from one that only floats.
        let transfers: [&[(u8, u16)]; 2] = [&[(0x27 << 1, 1), (0x00, 3)], &[(0x3F << 1, 4)]];
        for bytes in transfers {
            words.extend([sbi(ddr, 0), sbi(ddr, 2)]);
            for &(byte, answered) in bytes {
                for n in (0..8).rev() {
                    let sda = if byte >> n & 1 != 0 { cbi(ddr, 0) } else { sbi(ddr, 0) };
                    words.extend([sda, cbi(ddr, 2), sbi(ddr, 2)]);
                }
                // The pin goes high if SDA reads low on the ninth clock.
                words.extend([cbi(ddr, 0), cbi(ddr, 2), nop()]);
                words.extend([sbis(pin, 0), sbi(port, answered), sbi(ddr, 2)]);
            }
            words.extend([sbi(ddr, 0), cbi(ddr, 2), cbi(ddr, 0)]);
        }
        words.push(idle());
        let json = format!(
            r#"{{"components":[],"devices":[{{"type":"mcu","name":"U1","model":"attiny85",
                "firmware":{},"frequency":8e6,"pins":{{
                "PB0":{{"input":"sda","output":"sda"}},"PB1":{{"output":"address"}},
                "PB2":{{"input":"scl","output":"scl"}},"PB3":{{"output":"data"}},
                "PB4":{{"output":"nobody"}}}},
                "wake":"u1_wake"}},
                {{"type":"i2c_lcd","name":"LCD1","address":39,"sda":"sda","scl":"scl"}}]}}"#,
            serde_json::to_string(&hex_of(&words)).unwrap()
        );
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        let run = crate::solver::Simulator::default()
            .transient(&mut circuit, crate::solver::TransientConfig::new(1e-4))
            .unwrap();
        let pins = [("address", Logic::High), ("data", Logic::High), ("nobody", Logic::Low)];
        for (name, level) in pins {
            let net = run.net_names.iter().position(|n| n == name).unwrap();
            assert_eq!(run.digital[net].last().map(|e| e.1), Some(level), "{name}");
        }
        let (lcd, _) = crate::i2c::find_lcd(&circuit.digital, "LCD1").expect("on U1's bus");
        assert!(!lcd.backlight(), "the zero it was written turns the backlight off");
    }

    #[test]
    fn round_trips_through_json() {
        let nl = divider();
        let json = serde_json::to_string(&nl).unwrap();
        let back: Netlist = serde_json::from_str(&json).unwrap();
        assert_eq!(nl, back);
    }
}
