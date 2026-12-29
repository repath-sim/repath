//! WebAssembly bindings for `repath-core`.
//!
//! Waveforms cross the boundary as `Float64Array` rather than through serde.
//! A 20 000-point run has millions of numbers in it, and serializing those to
//! JSON and back is slower than the simulation that produced them.

use repath_core::adapter::{MOST_READ, Request};
use repath_core::avr::{Check, Mcu, Step, Watchpoint};
use repath_core::circuit::Retune;
use repath_core::digital::Logic;
use repath_core::prelude::*;
use repath_core::tap::AcTap;
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();
}

/// Metadata describing a completed run. Small enough to send as JSON.
#[derive(Serialize)]
struct RunMeta {
    unknown_names: Vec<String>,
    node_count: usize,
    point_count: usize,
    element_names: Vec<String>,
    net_names: Vec<String>,
    digital: Vec<Vec<DigitalTransition>>,
    bursts: Vec<Vec<BurstOut>>,
    failures: Vec<PartFailure>,
    stats: RunStats,
    /// Where a debugger stopped the run, if that is what ended this piece.
    #[serde(skip_serializing_if = "Option::is_none")]
    stopped: Option<StoppedOut>,
}

/// The circuit at the instant a debugger stopped it: to be shown until the run
/// goes on, and then forgotten, since the next piece carries on from before it.
#[derive(Serialize)]
struct StoppedOut {
    time: f64,
    solution: Vec<f64>,
    currents: Vec<f64>,
    /// Where each net has got to that this piece's record does not say.
    digital: Vec<NetChange>,
}

#[derive(Serialize)]
struct NetChange {
    net: usize,
    time: f64,
    state: &'static str,
}

/// A part that did not survive the run. Reported, not raised: the run continued
/// with it open, which is what the circuit itself does.
#[derive(Serialize)]
struct PartFailure {
    name: String,
    time: f64,
    peak: f64,
    rated: f64,
}

#[derive(Serialize)]
struct DigitalTransition {
    time: f64,
    state: &'static str,
}

/// A span in which a net switched too fast for its trace to keep every edge.
#[derive(Serialize)]
struct BurstOut {
    from: f64,
    to: f64,
    edges: usize,
    high: f64,
}

#[derive(Serialize)]
struct RunStats {
    accepted_steps: usize,
    rejected_steps: usize,
    newton_iterations: usize,
    digital_events: usize,
    /// Steps and events together, in units of a step: what a frame's budget is
    /// measured in, since a fast clock spends it on events.
    work: f64,
}

fn logic_name(state: Logic) -> &'static str {
    match state {
        Logic::Low => "low",
        Logic::High => "high",
        Logic::Unknown => "unknown",
        Logic::HighZ => "highz",
    }
}

fn to_js_error(e: impl std::fmt::Display) -> JsError {
    LAST_FAILURE.with(|last| last.borrow_mut().take());
    JsError::new(&e.to_string())
}

/// Where in the circuit a failed solve went wrong, in the names the netlist
/// gave the nodes and the components.
#[derive(Serialize)]
struct FailureOut {
    /// `singular`, `no_convergence`, `timestep`, `non_finite`, or `other`.
    kind: &'static str,
    /// Simulated time it failed at, where the error has one.
    time: Option<f64>,
    nodes: Vec<String>,
    elements: Vec<String>,
    /// The error's own message. The caller matches it against the error it
    /// caught, so a failure kept from an earlier call is never pinned on an
    /// error that did not come from the solve — a trap, or a copy that ran out
    /// of memory — and highlights parts that have nothing to do with it.
    message: String,
}

thread_local! {
    /// The last failure a call raised, for [`last_failure`] to hand over. An
    /// error crosses the boundary as a message and nothing else, so what goes
    /// with it waits here to be asked for.
    static LAST_FAILURE: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

fn sim_js_error(e: SimError) -> JsError {
    let (kind, time) = match &e {
        SimError::Singular { .. } => ("singular", None),
        SimError::NoConvergence { time, .. } => ("no_convergence", Some(*time)),
        SimError::TimestepTooSmall { time, .. } => ("timestep", Some(*time)),
        SimError::NonFinite { time, .. } => ("non_finite", Some(*time)),
        _ => ("other", None),
    };
    let culprits = e.culprits().cloned().unwrap_or_default();
    let message = e.to_string();
    let error = JsError::new(&message);
    let out =
        FailureOut { kind, time, nodes: culprits.nodes, elements: culprits.elements, message };
    let json = serde_json::to_string(&out).ok();
    LAST_FAILURE.with(|last| *last.borrow_mut() = json);
    error
}

/// What the last failed call knew about where it failed, as JSON, or an
/// empty string when it was not a failure of the solve.
///
/// Handed over once: reading it clears it, so a failure is attached to the
/// error it came with and to nothing raised after.
#[wasm_bindgen(js_name = lastFailure)]
pub fn last_failure() -> String {
    LAST_FAILURE.with(|last| last.borrow_mut().take().unwrap_or_default())
}

/// A compiled circuit plus its solver state.
#[wasm_bindgen]
pub struct Simulation {
    circuit: Circuit,
    simulator: Simulator,
    /// The whole run, or — once it is live — the piece solved most recently.
    result: Option<TransientResult>,
    running: Option<Running>,
}

#[wasm_bindgen]
impl Simulation {
    /// Build a simulation from a netlist, given as a JSON string.
    #[wasm_bindgen(constructor)]
    pub fn new(netlist_json: &str) -> Result<Simulation, JsError> {
        let netlist: Netlist = serde_json::from_str(netlist_json).map_err(to_js_error)?;
        let circuit = netlist.compile().map_err(to_js_error)?;
        Ok(Simulation { circuit, simulator: Simulator::default(), result: None, running: None })
    }

    /// Solve the DC operating point. Returns `{ names, values }` as JSON.
    #[wasm_bindgen(js_name = operatingPoint)]
    pub fn operating_point(&mut self) -> Result<String, JsError> {
        let op = self.simulator.operating_point(&mut self.circuit).map_err(sim_js_error)?;
        #[derive(Serialize)]
        struct Op {
            names: Vec<String>,
            values: Vec<f64>,
            node_count: usize,
            iterations: usize,
        }
        serde_json::to_string(&Op {
            names: op.unknown_names,
            values: op.solution,
            node_count: op.node_count,
            iterations: op.iterations,
        })
        .map_err(to_js_error)
    }

    /// Run a transient analysis. The waveforms stay in Rust; fetch them with
    /// [`Simulation::time`] and [`Simulation::signal`].
    #[wasm_bindgen(js_name = runTransient)]
    pub fn run_transient(&mut self, stop: f64, max_step: f64) -> Result<String, JsError> {
        let mut cfg = TransientConfig::new(stop);
        if max_step > 0.0 {
            cfg.max_step = max_step;
            cfg.initial_step = max_step.min(cfg.initial_step);
        }
        let result = self.simulator.transient(&mut self.circuit, cfg).map_err(sim_js_error)?;
        let meta = meta_of(&result, true);
        self.running = None;
        self.result = Some(result);
        serde_json::to_string(&meta).map_err(to_js_error)
    }

    /// Time axis of the last run, as a `Float64Array`.
    pub fn time(&self) -> Vec<f64> {
        self.result.as_ref().map(|r| r.time.clone()).unwrap_or_default()
    }

    /// One unknown from the last run, as a `Float64Array`.
    pub fn signal(&self, index: usize) -> Vec<f64> {
        self.result.as_ref().map(|r| r.signal(index)).unwrap_or_default()
    }

    /// Current through one element across the run, as a `Float64Array`.
    pub fn current(&self, index: usize) -> Vec<f64> {
        self.result.as_ref().map(|r| r.current_signal(index)).unwrap_or_default()
    }

    /// Index of an unknown by label, e.g. `"v(out)"`. Returns -1 if absent.
    #[wasm_bindgen(js_name = indexOf)]
    pub fn index_of(&self, name: &str) -> i32 {
        self.result.as_ref().and_then(|r| r.index_of(name)).map_or(-1, |i| i as i32)
    }

    /// Start a run that will be carried forward a piece at a time.
    ///
    /// Returns the same metadata a whole run does, plus the single timepoint at
    /// t = 0 — so the drawing has something to show the instant it starts rather
    /// than a frame of nothing.
    #[wasm_bindgen(js_name = beginLive)]
    pub fn begin_live(&mut self, max_step: f64) -> Result<String, JsError> {
        let step = if max_step > 0.0 { max_step } else { 1e-6 };
        // `stop` only sets defaults here; a live run has no end, and every limit
        // that used to be derived from it is derived from the step instead.
        let mut cfg = TransientConfig::new(step * 200.0);
        cfg.max_step = step;
        cfg.initial_step = step / 5.0;

        let (run, result) =
            self.simulator.begin_transient(&mut self.circuit, cfg).map_err(sim_js_error)?;
        let meta = meta_of(&result, true);
        self.running = Some(run);
        self.result = Some(result);
        serde_json::to_string(&meta).map_err(to_js_error)
    }

    /// Carry the live run to `until`, in simulated seconds from its start.
    ///
    /// Only the samples solved during this call are kept: the caller holds the
    /// history, and a run that never ends cannot keep all of it here.
    ///
    /// A run that a debugger stops on the way comes back short, with `stopped`
    /// saying where. The next call lets it go on.
    pub fn advance(&mut self, until: f64) -> Result<String, JsError> {
        let Some(run) = self.running.as_mut() else {
            return Err(JsError::new("no live run has been started"));
        };
        let chunk = self
            .simulator
            .advance_transient(&mut self.circuit, run, until)
            .map_err(sim_js_error)?;
        let meta = meta_of(&chunk, false);
        self.result = Some(chunk);
        serde_json::to_string(&meta).map_err(to_js_error)
    }

    /// Most solver steps one `advance` may take before returning early.
    ///
    /// The frame's share of the machine, in steps rather than milliseconds:
    /// the caller measures how fast steps are going and sizes this to fit.
    #[wasm_bindgen(js_name = setFrameBudget)]
    pub fn set_frame_budget(&mut self, steps: u32) -> bool {
        match self.running.as_mut() {
            Some(run) => {
                run.set_budget(steps as usize);
                true
            }
            None => false,
        }
    }

    /// Change the live run's step ceiling from here on, in seconds.
    #[wasm_bindgen(js_name = setLiveMaxStep)]
    pub fn set_live_max_step(&mut self, step: f64) -> bool {
        match self.running.as_mut() {
            Some(run) => {
                run.set_max_step(step);
                true
            }
            None => false,
        }
    }

    /// Record the digital traces at the resolution of this step from here on,
    /// whatever the step ceiling is. See `Running::set_trace_step`.
    #[wasm_bindgen(js_name = setLiveTraceStep)]
    pub fn set_live_trace_step(&mut self, step: f64) {
        if let Some(run) = self.running.as_mut() {
            run.set_trace_step(step);
        }
    }

    /// The nets, by name, whose every edge is to be recorded from now on: the
    /// lines a protocol is read from. Those of no other net are.
    #[wasm_bindgen(js_name = keepEdges)]
    pub fn keep_edges(&mut self, signals: Vec<String>) {
        let nets: Vec<_> = signals.iter().filter_map(|name| self.circuit.net_id(name)).collect();
        if let Some(run) = self.running.as_mut() {
            run.keep_edges(&nets);
        }
    }

    /// Set aside, of each net, the newest `depth` edges folded into bursts from
    /// now on, for `readAside`.
    #[wasm_bindgen(js_name = setEdgesAside)]
    pub fn set_edges_aside(&mut self, depth: usize) {
        if let Some(run) = self.running.as_mut() {
            run.set_edges_aside(depth);
        }
    }

    /// The stretches of I2C transfers not drawn on a net, oldest first: the
    /// instant each began, then the one it ended.
    #[wasm_bindgen(js_name = unseen)]
    pub fn unseen(&self, signal: &str) -> Vec<f64> {
        let Some(net) = self.circuit.net_id(signal) else {
            return Vec::new();
        };
        self.circuit.unseen(net).into_iter().flat_map(|(from, to)| [from, to]).collect()
    }

    /// A net's edges set aside, oldest first: each as its time, then 1 for
    /// high, 0 for low, 2 for unknown or 3 for high impedance.
    #[wasm_bindgen(js_name = readAside)]
    pub fn read_aside(&self, signal: &str) -> Vec<f64> {
        let (Some(net), Some(run)) = (self.circuit.net_id(signal), self.running.as_ref()) else {
            return Vec::new();
        };
        run.read_aside(net)
            .into_iter()
            .flat_map(|(time, state)| {
                let code = match state {
                    Logic::Low => 0.0,
                    Logic::High => 1.0,
                    Logic::Unknown => 2.0,
                    Logic::HighZ => 3.0,
                };
                [time, code]
            })
            .collect()
    }

    /// The signals being looked at, by node or net name, from now on: an I²C
    /// bus among them is drawn on its wires. See `Circuit::watch`.
    pub fn watch(&mut self, signals: Vec<String>) {
        self.circuit.watch(&signals);
    }

    /// How far the live run has got, in seconds.
    #[wasm_bindgen(js_name = liveTime)]
    pub fn live_time(&self) -> f64 {
        self.running.as_ref().map_or(0.0, |r| r.time())
    }

    /// Give a source a new waveform from here on — a hand on a switch.
    ///
    /// The waveform is the JSON the netlist uses, so the caller can hand over a
    /// contact's whole bounce train anchored wherever it likes.
    #[wasm_bindgen(js_name = setSourceWaveform)]
    pub fn set_source_waveform(
        &mut self,
        name: &str,
        waveform_json: &str,
    ) -> Result<bool, JsError> {
        let waveform: Waveform = serde_json::from_str(waveform_json).map_err(to_js_error)?;
        Ok(self.circuit.set_source_waveform(name, waveform))
    }

    /// Give an element a new value from `at` onwards — a hand on a knob.
    ///
    /// `change_json` is one of `{ "resistance": ohms }`, `{ "capacitance":
    /// farads }`, `{ "inductance": henries }` or `{ "waveform": <netlist
    /// waveform> }`. Returns whether the element exists and the change fits it.
    pub fn retune(&mut self, name: &str, change_json: &str, at: f64) -> Result<bool, JsError> {
        let change: Retune = serde_json::from_str(change_json).map_err(to_js_error)?;
        Ok(self.circuit.retune(name, change, at))
    }

    /// Move a logic source to a level, from `at` onwards.
    #[wasm_bindgen(js_name = setLogic)]
    pub fn set_logic(&mut self, name: &str, state: &str, at: f64) -> bool {
        // A name nobody recognises is a caller error, not a request for `X`.
        // Mapping it to unknown meant a typo drove the net to something the
        // circuit then propagated, and the call still answered that it had
        // worked.
        let level = match state {
            "high" => Logic::High,
            "low" => Logic::Low,
            "highz" => Logic::HighZ,
            "unknown" => Logic::Unknown,
            _ => return false,
        };
        self.circuit.operate_logic(name, level, at)
    }

    /// Type `bytes` into a serial monitor: the USB-serial converter by that
    /// name sends them as 8N1 frames at `baud`, from `at` onwards. Returns
    /// whether there is such a converter.
    #[wasm_bindgen(js_name = sendSerial)]
    pub fn send_serial(&mut self, name: &str, bytes: &[u8], baud: u32, at: f64) -> bool {
        self.circuit.send_serial(name, bytes, baud, at).is_some()
    }

    /// Have the bus adapter by that name do a transfer, from `at` onwards: on
    /// I²C `write` to `address` and then read `read` bytes, on SPI `write` in
    /// `mode`. Returns whether there is such an adapter.
    #[wasm_bindgen(js_name = sendBus)]
    #[allow(clippy::too_many_arguments)]
    pub fn send_bus(
        &mut self,
        name: &str,
        address: u8,
        write: &[u8],
        read: usize,
        clock: f64,
        mode: u8,
        at: f64,
    ) -> bool {
        let request = Request {
            address: address & 0x7F,
            write: write.to_vec(),
            read: read.min(MOST_READ),
            clock,
            mode,
        };
        self.circuit.send_bus(name, request, at)
    }

    /// The transfers of a bus adapter as `{ version, transfers }` JSON, the
    /// oldest first, or `null` if there is no adapter by that name or nothing
    /// has changed since the version `seen`.
    pub fn transfers(&self, name: &str, seen: f64) -> Result<Option<String>, JsError> {
        let Some(adapter) = self.circuit.bus_adapter(name) else { return Ok(None) };
        let version = adapter.version() as f64;
        if version == seen {
            return Ok(None);
        }
        let transfers: Vec<_> = adapter.transfers().collect();
        serde_json::to_string(&serde_json::json!({ "version": version, "transfers": transfers }))
            .map(Some)
            .map_err(to_js_error)
    }

    /// What a microcontroller has to report: `{ serial, notices, fault,
    /// fault_time, listening }` as JSON, or `null` if there is no
    /// microcontroller by that name.
    ///
    /// `serial` is every byte it has sent from the `serial_from`-th on, as
    /// `{ time, byte, port }`, `port` being the USART it went out of and left out
    /// for the first, so a caller polling a live run asks only for what it
    /// has not seen; `sent` is how many it has sent in all, the `serial_from`
    /// to ask with next. The engine holds only the newest bytes, so a caller
    /// that falls far behind is handed fewer than `sent` says went out. `notices` is every peripheral the program has used that
    /// is not simulated, as `{ peripheral, time }`, all of them every time:
    /// there are at most a handful. `fault` is why the CPU stopped, if it
    /// has, and `fault_time` when, in seconds from the start of the run.
    /// `listening` is the baud rate each of its receivers is set to, in order, or
    /// `null` for one that is off.
    #[wasm_bindgen(js_name = mcuState)]
    pub fn mcu_state(&self, name: &str, serial_from: usize) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Byte {
            time: f64,
            byte: u8,
            #[serde(skip_serializing_if = "Option::is_none")]
            port: Option<u8>,
        }
        #[derive(Serialize)]
        struct Notice {
            peripheral: &'static str,
            time: f64,
        }
        #[derive(Serialize)]
        struct State {
            serial: Vec<Byte>,
            sent: usize,
            notices: Vec<Notice>,
            fault: Option<String>,
            fault_time: Option<f64>,
            listening: Vec<Option<f64>>,
        }
        let device = self.circuit.digital.device(name);
        let mcu = device.and_then(|device| device.as_any().downcast_ref::<Mcu>());
        let state = mcu.map(|mcu| State {
            serial: mcu
                .serial_from(serial_from)
                .iter()
                .map(|b| Byte { time: b.time, byte: b.byte, port: (b.port != 0).then_some(b.port) })
                .collect(),
            sent: mcu.serial_sent(),
            notices: mcu
                .notices()
                .iter()
                .map(|n| Notice { peripheral: n.peripheral.id(), time: n.time })
                .collect(),
            fault: mcu.fault().map(|f| f.to_string()),
            fault_time: mcu.fault_time(),
            listening: (0..mcu.usarts()).map(|port| mcu.listening(port)).collect(),
        });
        #[cfg(feature = "rp2040")]
        let state = state.or_else(|| {
            let pico = device?.as_any().downcast_ref::<repath_core::rp2040::Pico>()?;
            let fault = pico.fault();
            Some(State {
                serial: pico
                    .serial_from(serial_from)
                    .iter()
                    .map(|b| Byte {
                        time: b.time,
                        byte: b.byte,
                        port: (b.port != 0).then_some(b.port),
                    })
                    .collect(),
                sent: pico.serial_sent(),
                // A sketch that prints on USB would otherwise show nothing at all.
                notices: pico
                    .usb_since()
                    .map(|time| Notice { peripheral: "USB", time })
                    .into_iter()
                    .collect(),
                fault: fault.map(|f| format!("the CPU locked up on a fault at 0x{:08X}", f.pc)),
                fault_time: fault.map(|f| f.cycle as f64 / repath_core::rp2040::FREQUENCY),
                // UART0 is the one the serial monitor is on.
                listening: vec![pico.listening(0)],
            })
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// The pins of a microcontroller that only its circuit holds at a level, as
    /// `{ loose, read, converted }` of names as JSON: the inputs with no
    /// pull-up now, and those the program has read, or converted, so since this
    /// was last asked. `null` if there is no microcontroller by that name.
    #[wasm_bindgen(js_name = takeLoosePins)]
    pub fn take_loose_pins(&mut self, name: &str) -> Result<String, JsError> {
        let pins = self.circuit.take_loose_pins(name);
        serde_json::to_string(&pins.map(
            |p| serde_json::json!({ "loose": p.loose, "read": p.read, "converted": p.converted }),
        ))
        .map_err(to_js_error)
    }

    /// Stop the run before each of these instructions of a microcontroller, given
    /// by word address, in place of the ones it had. Returns whether there is
    /// such a microcontroller.
    #[wasm_bindgen(js_name = setBreakpoints)]
    pub fn set_breakpoints(&mut self, name: &str, words: &[u32]) -> bool {
        self.circuit.set_breakpoints(name, words.to_vec())
    }

    /// Stop the run after an instruction of a microcontroller changes one of
    /// these bytes, in place of the ones it had: data space addresses, each
    /// followed by the mask of the bits looked at. Returns whether there is
    /// such a microcontroller.
    #[wasm_bindgen(js_name = setWatches)]
    pub fn set_watches(&mut self, name: &str, watches: &[u32]) -> bool {
        let (pairs, _) = watches.as_chunks::<2>();
        let watches = pairs
            .iter()
            .map(|&[address, mask]| Watchpoint { address: address as u16, mask: mask as u8 })
            .collect();
        self.circuit.set_watches(name, watches)
    }

    /// Have a microcontroller stop at a breakpoint only where its check holds:
    /// eight numbers to a check, as `Check::decode_all` reads them. Returns
    /// whether there is such a microcontroller.
    #[wasm_bindgen(js_name = setChecks)]
    pub fn set_checks(&mut self, name: &str, checks: &[f64]) -> bool {
        self.circuit.set_checks(name, Check::decode_all(checks))
    }

    /// Stop the run once, at the first of `targets` a microcontroller reaches:
    /// word addresses, each followed by the lowest stack pointer to stop there
    /// with. With `interrupts`, also in an interrupt handler run on the way. Any
    /// stop ends it. Returns whether there is such a microcontroller.
    #[wasm_bindgen(js_name = setStep)]
    pub fn set_step(&mut self, name: &str, targets: &[u32], interrupts: bool) -> bool {
        // A stack pointer is 16 bits, but one array has one type.
        let targets =
            targets.as_chunks().0.iter().map(|&[word, floor]| (word, floor as u16)).collect();
        self.circuit.set_step(name, Some(Step { targets, interrupts }))
    }

    /// Give up the step under way, if there is one.
    #[wasm_bindgen(js_name = clearStep)]
    pub fn clear_step(&mut self, name: &str) -> bool {
        self.circuit.set_step(name, None)
    }

    /// A microcontroller's registers and memory at the instant the run stands at,
    /// as JSON, or `null` if there is none by that name: `{ time, pc, sp, sreg,
    /// data, stopped, changed_by }`.
    ///
    /// `pc` is a word address. `data` is the data space as the program reads it, 2304
    /// bytes or an ATmega2560's 8704: r0 to r31, the I/O registers, RAM. `stopped` is whether
    /// this is the chip a debugger stopped, and `changed_by` the word address of the
    /// instruction that changed a watched value, when that is why.
    #[wasm_bindgen(js_name = mcuSnapshot)]
    pub fn mcu_snapshot(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Out {
            time: f64,
            pc: u32,
            sp: u16,
            sreg: u8,
            data: Vec<u8>,
            stopped: bool,
            changed_by: Option<u32>,
        }
        let out = self.circuit.snapshot(name, self.live_time()).map(|s| Out {
            time: s.time,
            pc: s.pc,
            sp: s.sp,
            sreg: s.sreg,
            data: s.data,
            stopped: s.stopped,
            changed_by: s.changed_by,
        });
        serde_json::to_string(&out).map_err(to_js_error)
    }

    /// What a microcontroller's EEPROM holds at the instant the run stands at.
    #[wasm_bindgen(js_name = mcuEeprom)]
    pub fn mcu_eeprom(&self, name: &str) -> Option<Vec<u8>> {
        self.circuit.snapshot(name, self.live_time()).map(|s| s.eeprom)
    }

    /// What an I2C LCD module shows, as JSON, or `null` if there is none by
    /// that name: `{ time, version, backlight, cells, cursor, blink,
    /// overdriven, blink_interval }`.
    ///
    /// `cells` is the character positions, 32 of a 1602 or 80 of a 2004, line by
    /// line, each eight rows of five dots with the leftmost as bit 4. `cursor` and `blink` are the
    /// cell index of the underline and of the blinking block, which
    /// alternates with the character every `blink_interval` seconds.
    /// `overdriven` is a controller still in 1-line mode, whose driven lines'
    /// unlit dots show dark. `time` is the instant this is as of — the
    /// microcontroller driving it is up to a millisecond behind the run —
    /// or `null` for a module on no bus, which never changes. `version`
    /// changes whenever anything was written to it. `backlight` is the bit a
    /// backpack switches it with; a module with no backpack has an LED on two
    /// pins, which is in the circuit, and is reported as off.
    #[wasm_bindgen(js_name = lcdState)]
    pub fn lcd_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: Option<f64>,
            version: u64,
            backlight: bool,
            cells: Vec<[u8; 8]>,
            cursor: Option<usize>,
            blink: Option<usize>,
            overdriven: bool,
            blink_interval: f64,
        }
        let domain = &self.circuit.digital;
        let found = repath_core::i2c::find_lcd(domain, name)
            .map(|(lcd, time)| (lcd.screen(), lcd.version(), lcd.backlight(), time))
            .or_else(|| {
                let device = domain.device(name)?.as_any();
                let lcd = device.downcast_ref::<repath_core::char_lcd::CharLcd>()?;
                Some((lcd.controller().screen(), lcd.version(), false, Some(domain.now())))
            });
        let state = found.map(|(screen, version, backlight, time)| State {
            time,
            version,
            backlight,
            cells: screen.cells,
            cursor: screen.cursor,
            blink: screen.blink,
            overdriven: screen.overdriven,
            blink_interval: repath_core::i2c::hd44780::BLINK_INTERVAL,
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What an OLED module is doing, as JSON, or `null` if there is none by that name:
    /// `{ time, look, powered, on, pump, contrast }`.
    ///
    /// `look` is a string that is another one whenever `oledPixels` gives another
    /// picture. `time` is the instant this is as of. `on` and `pump` are what the
    /// program asked for: it is dark without both.
    #[wasm_bindgen(js_name = oledState)]
    pub fn oled_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            look: String,
            powered: bool,
            on: bool,
            pump: bool,
            contrast: u8,
        }
        let state = repath_core::i2c::find_oled(&self.circuit.digital, name, self.live_time());
        let state = state.map(|(oled, time)| {
            let look = oled.look(time);
            State {
                time,
                look: format!("{}/{}/{}", look.version, look.lit, look.steps),
                powered: oled.powered(),
                on: oled.on(),
                pump: oled.pump(),
                contrast: oled.contrast(),
            }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// The dots an OLED module has lit, or nothing if there is none by that name: 8
    /// lines of 128 bytes, each byte eight dots down with the top one as bit 0.
    #[wasm_bindgen(js_name = oledPixels)]
    pub fn oled_pixels(&self, name: &str) -> Vec<u8> {
        repath_core::i2c::find_oled(&self.circuit.digital, name, self.live_time())
            .map(|(oled, time)| oled.pixels(time).to_vec())
            .unwrap_or_default()
    }

    /// What a MAX7219 lights, as JSON, or `null` if there is none by that
    /// name: `{ time, version, lit, duty, registers }`.
    ///
    /// `lit` is the eight digits as they are driven, DP as bit 7 and segment
    /// A to G as bits 6 to 0 — on an 8×8 matrix module, rows 0 to 7 with the
    /// leftmost dot as bit 7 — after the display test, shutdown, the scan
    /// limit and Code B decoding have had their say. `duty` is the
    /// brightness, 1/32 to 31/32. `registers` is what the program wrote:
    /// `{ digits, decode, intensity, scan_limit, shutdown, test }`. `time` is
    /// the instant they last changed, and `version` changes with them.
    #[wasm_bindgen(js_name = max7219State)]
    pub fn max7219_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Registers {
            digits: [u8; 8],
            decode: u8,
            intensity: u8,
            scan_limit: u8,
            shutdown: bool,
            test: bool,
        }
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            lit: [u8; 8],
            duty: f64,
            registers: Registers,
        }
        let state = repath_core::spi::find_max7219(&self.circuit.digital, name).map(|chip| {
            let r = chip.registers();
            State {
                time: chip.changed_at(),
                version: chip.version(),
                lit: r.lit(),
                duty: r.duty(),
                registers: Registers {
                    digits: r.digits,
                    decode: r.decode,
                    intensity: r.intensity,
                    scan_limit: r.scan_limit,
                    shutdown: r.shutdown,
                    test: r.test,
                },
            }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What a TM1637 display lights, as JSON, or `null` if there is none by that
    /// name: `{ time, version, lit, duty }`, `lit` a byte a digit from C0H and
    /// `duty` the share of the time a lit segment is driven.
    #[wasm_bindgen(js_name = tm1637State)]
    pub fn tm1637_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            lit: [u8; 6],
            duty: f64,
        }
        let state = repath_core::tm1637::find(&self.circuit.digital, name).map(|chip| {
            let r = chip.registers();
            State { time: chip.changed_at(), version: chip.version(), lit: r.lit(), duty: r.duty() }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// Where a stepper motor's shaft is, as JSON, or `null` if there is none by
    /// that name: `{ time, version, steps, fast }`, `steps` in half steps
    /// clockwise from where it started, and `fast` the rate of the first step
    /// that came too soon for it, in steps a second, or `null`.
    #[wasm_bindgen(js_name = stepperState)]
    pub fn stepper_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            steps: i64,
            fast: Option<f64>,
        }
        let state = repath_core::stepper::find(&self.circuit.digital, name).map(|motor| State {
            time: motor.changed_at(),
            version: motor.version(),
            steps: motor.position(),
            fast: motor.too_fast(),
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What a strip of WS2812B LEDs shows, as JSON, or `null` if there is none
    /// by that name: `{ time, version, colours, powered, doubtful }`.
    ///
    /// `colours` is one number an LED, `0xRRGGBB`, the nearest to DIN first.
    /// `powered` is whether its supply is one it works from, and `doubtful` how
    /// many bits had a high time the datasheet calls neither a 0 nor a 1. `time`
    /// is the instant the colours or the supply last changed, and `version`
    /// changes with them.
    #[wasm_bindgen(js_name = ws2812State)]
    pub fn ws2812_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            colours: Vec<u32>,
            powered: bool,
            doubtful: u64,
        }
        let state = repath_core::ws2812::find(&self.circuit.digital, name).map(|strip| State {
            time: strip.changed_at(),
            version: strip.version(),
            colours: strip
                .colours()
                .iter()
                .map(|&[r, g, b]| u32::from_be_bytes([0, r, g, b]))
                .collect(),
            powered: strip.powered(),
            doubtful: strip.doubtful(),
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What a DHT22 sensor has done, as JSON, or `null` if there is none by that
    /// name: `{ time, version, powered, humidity, temperature, answered, short, soon }`.
    ///
    /// `humidity` in percent and `temperature` in degrees are what its last answer
    /// said, and `null` before one. The last three count the times it was asked: how
    /// many it answered, and how many it did not because DATA was low for too short a
    /// time or because it was too soon. `time` is the instant any of it last changed,
    /// and `version` changes with it.
    #[wasm_bindgen(js_name = dht22State)]
    pub fn dht22_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            powered: bool,
            humidity: Option<f64>,
            temperature: Option<f64>,
            answered: u64,
            short: u64,
            soon: u64,
        }
        let state = repath_core::dht22::find(&self.circuit.digital, name).map(|sensor| {
            let asked = sensor.asked();
            State {
                time: sensor.changed_at(),
                version: sensor.version(),
                powered: sensor.powered(),
                humidity: sensor.sent().map(|r| f64::from(r.humidity) / 10.0),
                temperature: sensor.sent().map(|r| f64::from(r.temperature) / 10.0),
                answered: asked.answered,
                short: asked.short,
                soon: asked.soon,
            }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What a DS18B20 thermometer has done, as JSON, or `null` if there is none by
    /// that name: `{ time, version, powered, parasite, temperature, bits, measuring,
    /// resets, measured, starved }`.
    ///
    /// `temperature` in degrees is what a host reads from it now, 85 before a
    /// measurement. `resets` counts the times it said it was there, and `starved` the
    /// measurements lost because the data wire it lives off was not held high.
    /// `time` is the instant any of it last changed, and `version` changes with it.
    #[wasm_bindgen(js_name = ds18b20State)]
    pub fn ds18b20_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct State {
            time: f64,
            version: u64,
            powered: bool,
            parasite: bool,
            temperature: f64,
            bits: u32,
            measuring: bool,
            resets: u64,
            measured: u64,
            starved: u64,
        }
        let state = repath_core::ds18b20::find(&self.circuit.digital, name).map(|sensor| {
            let tally = sensor.tally();
            State {
                time: sensor.changed_at(),
                version: sensor.version(),
                powered: sensor.powered(),
                parasite: sensor.parasite(),
                temperature: sensor.celsius(),
                bits: sensor.bits(),
                measuring: sensor.measuring(),
                resets: tally.resets,
                measured: tally.measured,
                starved: tally.starved,
            }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// What a buzzer has been driven at, as JSON, or `null` if there is none
    /// by that name: `{ tones, finished, open }`.
    ///
    /// `tones` is every tone finished from the `from`-th of the run on, as
    /// `{ start, end, frequency }` in seconds and hertz, so a caller polling a
    /// live run asks only for what it has not seen; `finished` is how many
    /// there have been in all, the `from` to ask with next. `open` is the
    /// tone still going on, in the same shape: sounding up to its `end`, and
    /// silent after it unless a later poll says it went on.
    #[wasm_bindgen(js_name = buzzerState)]
    pub fn buzzer_state(&self, name: &str, from: usize) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct ToneOut {
            start: f64,
            end: f64,
            frequency: f64,
        }
        #[derive(Serialize)]
        struct State {
            tones: Vec<ToneOut>,
            finished: usize,
            open: Option<ToneOut>,
        }
        let out = |tone: &repath_core::buzzer::Tone| ToneOut {
            start: tone.start,
            end: tone.end,
            frequency: tone.frequency(),
        };
        let state =
            repath_core::buzzer::find_buzzer(&self.circuit.digital, name).map(|buzzer| State {
                tones: buzzer.tones_from(from).iter().map(out).collect(),
                finished: buzzer.finished(),
                open: buzzer.open().as_ref().map(out),
            });
        serde_json::to_string(&state).map_err(to_js_error)
    }

    /// Where a servo's horn is, as JSON, or `null` if there is no servo by
    /// that name: `{ time, angle, target, version, pulse }`.
    ///
    /// `angle` is in degrees from the 0° end at `time`, the instant the
    /// digital side has reached; `target` is where the last pulse taken
    /// asked it to go. A continuous rotation one has `speed`, in degrees a
    /// second, `null` for any other. `pulse` is the last pulse measured, taken or not, as
    /// `{ at, width, taken }` in seconds, or `null` before the first.
    /// `version` changes whenever a pulse is measured.
    #[wasm_bindgen(js_name = servoState)]
    pub fn servo_state(&self, name: &str) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Pulse {
            at: f64,
            width: f64,
            taken: bool,
        }
        #[derive(Serialize)]
        struct State {
            time: f64,
            angle: f64,
            target: f64,
            speed: Option<f64>,
            version: u64,
            pulse: Option<Pulse>,
        }
        let digital = &self.circuit.digital;
        let servo = digital
            .device(name)
            .and_then(|device| device.as_any().downcast_ref::<repath_core::servo::Servo>());
        let state = servo.map(|servo| {
            let time = digital.now();
            State {
                time,
                angle: servo.angle(time),
                target: servo.target(),
                speed: servo.speed(time),
                version: servo.version(),
                pulse: servo.last_pulse().map(|p| Pulse {
                    at: p.at,
                    width: p.width,
                    taken: p.taken,
                }),
            }
        });
        serde_json::to_string(&state).map_err(to_js_error)
    }
}

/// What a run, or one piece of one, has to say for itself.
///
/// Names travel only with the first piece: they are settled when the run is
/// compiled and repeating them on every frame would be the bulk of the traffic.
fn meta_of(result: &TransientResult, with_names: bool) -> RunMeta {
    RunMeta {
        unknown_names: if with_names { result.unknown_names.clone() } else { Vec::new() },
        node_count: result.node_count,
        point_count: result.time.len(),
        element_names: if with_names { result.element_names.clone() } else { Vec::new() },
        net_names: if with_names { result.net_names.clone() } else { Vec::new() },
        digital: result
            .digital
            .iter()
            .map(|trace| {
                trace
                    .iter()
                    .map(|(t, s)| DigitalTransition { time: *t, state: logic_name(*s) })
                    .collect()
            })
            .collect(),
        bursts: result
            .bursts
            .iter()
            .map(|spans| {
                spans
                    .iter()
                    .map(|b| BurstOut { from: b.from, to: b.to, edges: b.edges, high: b.high })
                    .collect()
            })
            .collect(),
        failures: result
            .failures
            .iter()
            .map(|f| PartFailure {
                name: f.name.clone(),
                time: f.time,
                peak: f.peak,
                rated: f.rated,
            })
            .collect(),
        stats: RunStats {
            accepted_steps: result.stats.accepted_steps,
            rejected_steps: result.stats.rejected_steps,
            newton_iterations: result.stats.newton_iterations,
            digital_events: result.stats.digital_events,
            work: result.stats.work(),
        },
        stopped: result.stopped.as_ref().map(|stop| StoppedOut {
            time: stop.time,
            solution: stop.solution.clone(),
            currents: stop.currents.clone(),
            digital: stop
                .digital
                .iter()
                .map(|&(net, time, state)| NetChange { net, time, state: logic_name(state) })
                .collect(),
        }),
    }
}

/// A frequency-domain run, kept separate from the transient one so switching
/// between analyses does not throw away the other's results.
#[wasm_bindgen]
pub struct FrequencyRun {
    result: AcResult,
}

#[wasm_bindgen]
impl FrequencyRun {
    /// Swept frequencies in hertz, as a `Float64Array`.
    pub fn frequencies(&self) -> Vec<f64> {
        self.result.frequencies.clone()
    }

    /// Linear magnitude of one unknown across the sweep.
    pub fn magnitude(&self, index: usize) -> Vec<f64> {
        self.result.magnitude.get(index).cloned().unwrap_or_default()
    }

    /// Phase of one unknown across the sweep, in degrees, already unwrapped.
    pub fn phase(&self, index: usize) -> Vec<f64> {
        self.result.phase.get(index).cloned().unwrap_or_default()
    }

    /// Linear magnitude of one tapped current, empty where there is none.
    #[wasm_bindgen(js_name = currentMagnitude)]
    pub fn current_magnitude(&self, index: usize) -> Vec<f64> {
        let current = self.result.currents.get(index).and_then(Option::as_ref);
        current.map(|c| c.magnitude.clone()).unwrap_or_default()
    }

    /// Phase of one tapped current, in degrees, already unwrapped.
    #[wasm_bindgen(js_name = currentPhase)]
    pub fn current_phase(&self, index: usize) -> Vec<f64> {
        let current = self.result.currents.get(index).and_then(Option::as_ref);
        current.map(|c| c.phase.clone()).unwrap_or_default()
    }

    /// `{ names, node_count, point_count }` as JSON.
    pub fn meta(&self) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Meta<'a> {
            names: &'a [String],
            node_count: usize,
            point_count: usize,
            logic_unread: bool,
        }
        serde_json::to_string(&Meta {
            names: &self.result.unknown_names,
            node_count: self.result.node_count,
            point_count: self.result.frequencies.len(),
            logic_unread: self.result.logic_unread,
        })
        .map_err(to_js_error)
    }
}

/// Sweep a circuit's frequency response.
#[wasm_bindgen(js_name = runFrequencySweep)]
pub fn run_frequency_sweep(
    netlist_json: &str,
    start_hz: f64,
    stop_hz: f64,
    points_per_decade: usize,
    taps_json: Option<String>,
) -> Result<FrequencyRun, JsError> {
    let netlist: Netlist = serde_json::from_str(netlist_json).map_err(to_js_error)?;
    let taps: Vec<AcTap> = match taps_json {
        Some(json) => serde_json::from_str(&json).map_err(to_js_error)?,
        None => Vec::new(),
    };
    let mut circuit = netlist.compile().map_err(to_js_error)?;

    let mut config = AcConfig::new(start_hz, stop_hz);
    if points_per_decade > 0 {
        config.points_per_decade = points_per_decade;
    }
    let result =
        Simulator::default().ac_sweep_tapped(&mut circuit, config, &taps).map_err(sim_js_error)?;
    Ok(FrequencyRun { result })
}

/// A noise analysis: densities over the sweep, and totals over the band.
#[wasm_bindgen]
pub struct NoiseRun {
    result: NoiseResult,
}

#[wasm_bindgen]
impl NoiseRun {
    /// The frequencies, finer than asked for around a peak.
    pub fn frequencies(&self) -> Vec<f64> {
        self.result.frequencies.clone()
    }

    /// V²/Hz at the output.
    pub fn output(&self) -> Vec<f64> {
        self.result.output.clone()
    }

    /// Density at the input, V²/Hz or A²/Hz. Empty without an input.
    pub fn input(&self) -> Vec<f64> {
        self.result.input.clone().unwrap_or_default()
    }

    /// Magnitude of the gain from the input. Empty without one.
    pub fn gain(&self) -> Vec<f64> {
        self.result.gain.clone().unwrap_or_default()
    }

    /// `{ total, input_total, contributions }` as JSON, the totals in V² or
    /// A² over the band and `input_total` null where there is none.
    pub fn meta(&self) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Meta<'a> {
            total: f64,
            input_total: Option<f64>,
            contributions: &'a [Contribution],
            logic_unread: bool,
        }
        serde_json::to_string(&Meta {
            total: self.result.total,
            input_total: self.result.input_total,
            contributions: &self.result.contributions,
            logic_unread: self.result.logic_unread,
        })
        .map_err(to_js_error)
    }
}

/// The noise at a node, or between two, over a band. `input` names the source
/// to refer it back to.
#[wasm_bindgen(js_name = runNoise)]
pub fn run_noise(
    netlist_json: &str,
    start_hz: f64,
    stop_hz: f64,
    points_per_decade: usize,
    output: String,
    output_minus: Option<String>,
    input: Option<String>,
) -> Result<NoiseRun, JsError> {
    let netlist: Netlist = serde_json::from_str(netlist_json).map_err(to_js_error)?;
    let mut circuit = netlist.compile().map_err(to_js_error)?;

    let mut band = AcConfig::new(start_hz, stop_hz);
    if points_per_decade > 0 {
        band.points_per_decade = points_per_decade;
    }
    let config = NoiseConfig { band, output: (output, output_minus), input };
    let result = Simulator::default().noise_sweep(&mut circuit, &config).map_err(sim_js_error)?;
    Ok(NoiseRun { result })
}

/// A DC sweep: the operating point at each value of one source. Kept apart
/// from the other analyses' runs, as [`FrequencyRun`] is.
#[wasm_bindgen]
pub struct DcSweepRun {
    result: DcSweepResult,
}

#[wasm_bindgen]
impl DcSweepRun {
    /// The swept source's value at each point, as a `Float64Array`.
    pub fn values(&self) -> Vec<f64> {
        self.result.values.clone()
    }

    /// One unknown across the sweep.
    pub fn signal(&self, index: usize) -> Vec<f64> {
        self.result.signal(index)
    }

    /// One element's current across the sweep.
    pub fn current(&self, index: usize) -> Vec<f64> {
        self.result.current_signal(index)
    }

    /// `{ source, unknown_names, element_names, node_count, point_count }` as JSON.
    pub fn meta(&self) -> Result<String, JsError> {
        #[derive(Serialize)]
        struct Meta<'a> {
            source: &'a str,
            unknown_names: &'a [String],
            element_names: &'a [String],
            node_count: usize,
            point_count: usize,
        }
        serde_json::to_string(&Meta {
            source: &self.result.source,
            unknown_names: &self.result.unknown_names,
            element_names: &self.result.element_names,
            node_count: self.result.node_count,
            point_count: self.result.values.len(),
        })
        .map_err(to_js_error)
    }
}

/// Sweep the source called `source` through `values` and solve the operating
/// point at each.
#[wasm_bindgen(js_name = runDcSweep)]
pub fn run_dc_sweep(
    netlist_json: &str,
    source: &str,
    values: &[f64],
) -> Result<DcSweepRun, JsError> {
    let netlist: Netlist = serde_json::from_str(netlist_json).map_err(to_js_error)?;
    let mut circuit = netlist.compile().map_err(to_js_error)?;
    let result =
        Simulator::default().sweep_source(&mut circuit, source, values).map_err(sim_js_error)?;
    Ok(DcSweepRun { result })
}

/// Engine version, so the UI can report which build it is running.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}
