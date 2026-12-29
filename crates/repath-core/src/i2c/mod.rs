//! Devices on an I2C bus, and the bus a microcontroller's TWI talks to them on.
//!
//! The bus is simulated by transaction, not by wire. When the master's TWI
//! clocks out an address or a byte, it hands it to the device at that address
//! here and takes back the acknowledge: the devices hear nothing off SDA and
//! SCL. What a scope or a decoder sees there is the same transfer drawn on the
//! lines by the TWI (`avr::twi`), the device's side of it included.
//!
//! Why not devices on the wires, each a state machine clocked by SCL: a
//! microcontroller here runs ahead of the event queue and only stops for an edge
//! somebody is listening to (`avr::Mcu`). A bus on the wires is three changes a
//! bit, so every bit would cut its run short and throw away what it had run
//! past, whether or not anything looked. Kept inside the chip, the devices are
//! part of what a speculative run copies and throws away, the edges are solved
//! only when something sees them, and one master with these modules gets the
//! same answers either way.
//!
//! What that leaves out is written down in BACKLOG.md: a bus with a second
//! master or a bit-banged one, and anything on those nets disturbing a byte that
//! a level looked at between changes does not show. What it keeps is the part
//! that decides whether a sketch works: a device answers only if its SDA and SCL
//! are on the master's SDA and SCL (see `netlist`), only at its own address, and
//! an address nobody has is NACKed as on an empty bus.
//!
//! Pull-ups: an LCD's backpack carries its own (4.7 kΩ on SDA and SCL), so a bus
//! with one on it is taken for a pulled-up bus. An OLED's are resistors in the
//! circuit, which a module can be without: where the lines are not high when
//! they are let go of, it does not answer. The port pull-ups `Wire.begin()` turns
//! on do hold them high, and that they are too weak for a long or a fast bus is
//! not modelled. A bus without any device is the empty one, held up by those.
//! A line that something else holds low gets no address answered.

mod a00;
pub mod hd44780;
pub mod lcd;
pub mod pcf8574;
pub mod ssd1306;
pub(crate) mod wire;

pub use hd44780::{Hd44780, Screen};
pub use lcd::LcdModule;
pub use pcf8574::Pcf8574;
pub use ssd1306::Ssd1306;

use std::collections::VecDeque;

use crate::adapter::BusAdapter;
use crate::avr::Mcu;
use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// Stretches of transfers that were not drawn on SDA and SCL, in seconds,
/// oldest first. The lines show them as idle, so a record of them has to say
/// that they are not known there.
#[derive(Debug, Clone, Default)]
pub struct Unseen(VecDeque<(f64, f64)>);

/// Transfers closer than this are told as one stretch.
const JOINED: f64 = 50e-6;
const UNSEEN_KEPT: usize = 20_000;

impl Unseen {
    pub fn add(&mut self, from: f64, to: f64) {
        match self.0.back_mut() {
            Some(last) if from - last.1 <= JOINED => last.1 = last.1.max(to),
            _ => self.0.push_back((from, to)),
        }
        // Full, the two oldest become one: better too much not known than too little.
        if self.0.len() > UNSEEN_KEPT
            && let Some((from, _)) = self.0.pop_front()
            && let Some(next) = self.0.front_mut()
        {
            next.0 = from;
        }
    }

    /// Those kept, and then `more`, which are newer.
    pub fn with(&self, more: impl IntoIterator<Item = (f64, f64)>) -> Vec<(f64, f64)> {
        let mut all = self.clone();
        for (from, to) in more {
            all.add(from, to);
        }
        all.0.into()
    }
}

/// The LCD module called `name`, wherever the netlist put it, and the instant
/// its state is as of — `None` for one on no bus, which never changes.
pub fn find_lcd<'a>(domain: &'a DigitalDomain, name: &str) -> Option<(&'a LcdModule, Option<f64>)> {
    if let Some(device) = domain.device(name)
        && let Some(alone) = device.as_any().downcast_ref::<Unattached>()
    {
        return alone.target.as_lcd().map(|lcd| (lcd, None));
    }
    domain.devices().find_map(|device| {
        if let Some(adapter) = device.as_any().downcast_ref::<BusAdapter>() {
            let lcd = adapter.bus().get(name)?.as_lcd()?;
            return Some((lcd, Some(domain.now())));
        }
        #[cfg(feature = "rp2040")]
        if let Some(pico) = device.as_any().downcast_ref::<crate::rp2040::Pico>() {
            return Some((pico.i2c_target(name)?.as_lcd()?, Some(pico.committed_time())));
        }
        let mcu = device.as_any().downcast_ref::<Mcu>()?;
        let lcd = mcu.i2c().get(name)?.as_lcd()?;
        Some((lcd, Some(mcu.committed_time())))
    })
}

/// The OLED module called `name`, and the instant its state is as of: `now` for one
/// nobody can write to, on no bus or with its master asleep for good. It goes on
/// by itself: its light comes a while after it is switched on, and a scroll moves.
pub fn find_oled<'a>(
    domain: &'a DigitalDomain,
    name: &str,
    now: f64,
) -> Option<(&'a Ssd1306, f64)> {
    if let Some(device) = domain.device(name)
        && let Some(alone) = device.as_any().downcast_ref::<Unattached>()
    {
        return alone.target.as_oled().map(|oled| (oled, now));
    }
    domain.devices().find_map(|device| {
        if let Some(adapter) = device.as_any().downcast_ref::<BusAdapter>() {
            return Some((adapter.bus().get(name)?.as_oled()?, now));
        }
        #[cfg(feature = "rp2040")]
        if let Some(pico) = device.as_any().downcast_ref::<crate::rp2040::Pico>() {
            return Some((pico.i2c_target(name)?.as_oled()?, pico.committed_time()));
        }
        let mcu = device.as_any().downcast_ref::<Mcu>()?;
        let oled = mcu.i2c().get(name)?.as_oled()?;
        Some((oled, if mcu.is_idle() { now } else { mcu.committed_time() }))
    })
}

/// A device the master can address.
#[derive(Debug, Clone)]
pub enum Target {
    /// A character LCD behind a PCF8574 backpack.
    Lcd(LcdModule),
    /// A 128×64 OLED with an SSD1306.
    Oled(Ssd1306),
}

impl Target {
    pub fn name(&self) -> &str {
        match self {
            Target::Lcd(lcd) => &lcd.name,
            Target::Oled(oled) => &oled.name,
        }
    }

    /// The 7-bit address it answers to.
    pub fn address(&self) -> u8 {
        match self {
            Target::Lcd(lcd) => lcd.address(),
            Target::Oled(oled) => oled.address(),
        }
    }

    /// Whether it pulls SDA low for its address, on lines that are `floating` or not.
    fn answers(&self, floating: bool) -> bool {
        match self {
            Target::Lcd(_) => true,
            Target::Oled(oled) => oled.powered() && !floating,
        }
    }

    /// Seconds into the run by which it has started up and takes what it is sent.
    fn ready_at(&self) -> f64 {
        match self {
            Target::Lcd(_) => hd44780::POWER_ON_BUSY,
            Target::Oled(_) => 0.0,
        }
    }

    /// Its address was on the bus: a transfer to it begins.
    fn start(&mut self) {
        if let Target::Oled(oled) = self {
            oled.start();
        }
    }

    /// A byte written to it after its address, the transfer ending at `time`
    /// seconds into the run. Whether it acknowledges.
    pub fn write(&mut self, byte: u8, time: f64) -> bool {
        match self {
            Target::Lcd(lcd) => lcd.write(byte, time),
            Target::Oled(oled) => oled.write(byte, time),
        }
    }

    /// The byte it puts on the bus when read, the transfer ending at `time`.
    pub fn read(&self, time: f64) -> u8 {
        match self {
            Target::Lcd(lcd) => lcd.read(time),
            Target::Oled(oled) => oled.read(),
        }
    }

    pub fn as_lcd(&self) -> Option<&LcdModule> {
        match self {
            Target::Lcd(lcd) => Some(lcd),
            Target::Oled(_) => None,
        }
    }

    pub fn as_oled(&self) -> Option<&Ssd1306> {
        match self {
            Target::Oled(oled) => Some(oled),
            Target::Lcd(_) => None,
        }
    }
}

/// The devices on one bus.
#[derive(Debug, Clone, Default)]
pub struct Bus {
    pub targets: Vec<Target>,
    /// Whether SDA or SCL was not high with nobody pulling it low, as the master last saw them.
    floating: bool,
    /// Whether something else held one of them low, so that no START got through.
    held: bool,
    /// Whether another chip is on SDA and SCL, so that everything goes by the
    /// lines: a master samples them and the modules here listen to them.
    shared: bool,
    /// Whether an I2C controller of a Pico is on them: a master this does not
    /// hear.
    pico: bool,
}

impl Bus {
    pub fn new(targets: Vec<Target>) -> Self {
        Self { targets, floating: false, held: false, shared: false, pico: false }
    }

    pub fn set_shared(&mut self, shared: bool) {
        self.shared = shared;
    }

    pub fn is_shared(&self) -> bool {
        self.shared
    }

    #[cfg(any(feature = "rp2040", test))]
    pub fn set_pico(&mut self, pico: bool) {
        self.pico = pico;
    }

    pub fn has_pico(&self) -> bool {
        self.pico
    }

    /// Whether anything but the chip itself is on the lines.
    pub fn is_attached(&self) -> bool {
        self.shared || !self.targets.is_empty()
    }

    /// Whether a module on it brings its own pull-ups, as an LCD's backpack does.
    pub fn has_pull_ups(&self) -> bool {
        self.targets.iter().any(|t| matches!(t, Target::Lcd(_)))
    }

    pub fn set_floating(&mut self, floating: bool) {
        self.floating = floating;
    }

    pub fn set_held(&mut self, held: bool) {
        self.held = held;
    }

    /// The supply of the device at `index` came or went.
    pub fn set_power(&mut self, index: usize, on: bool) {
        if let Some(Target::Oled(oled)) = self.targets.get_mut(index) {
            oled.set_power(on);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.targets.is_empty()
    }

    /// Whether anything answers to `address`.
    pub fn answers(&self, address: u8) -> bool {
        !self.held
            && self.targets.iter().any(|t| t.address() == address && t.answers(self.floating))
    }

    /// The module at `address` that is still starting up at `time`, and when it is ready.
    pub fn starting(&self, address: u8, time: f64) -> Option<(f64, &str)> {
        self.targets
            .iter()
            .filter(|t| t.address() == address && t.ready_at() > time)
            .map(|t| (t.ready_at(), t.name()))
            .max_by(|a, b| a.0.total_cmp(&b.0))
    }

    /// A transfer to `address` begins.
    pub fn start(&mut self, address: u8) {
        self.targets.iter_mut().filter(|t| t.address() == address).for_each(Target::start);
    }

    /// A byte for whatever is at `address`: whether it was acknowledged. Two
    /// devices at one address both take it and both pull SDA down for the
    /// acknowledge, as two modules left on the same jumpers do — they show
    /// the same thing.
    pub fn write(&mut self, address: u8, byte: u8, time: f64) -> bool {
        if self.held {
            return false;
        }
        let mut ack = false;
        let floating = self.floating;
        for target in
            self.targets.iter_mut().filter(|t| t.address() == address && t.answers(floating))
        {
            ack |= target.write(byte, time);
        }
        ack
    }

    /// A byte from whatever is at `address`. Open drain: where two drive, a
    /// zero from either wins, and with nothing there the pull-ups read ones.
    pub fn read(&self, address: u8, time: f64) -> u8 {
        let mut byte = 0xFF;
        if self.held {
            return byte;
        }
        let floating = self.floating;
        for target in self.targets.iter().filter(|t| t.address() == address && t.answers(floating))
        {
            byte &= target.read(time);
        }
        byte
    }

    pub fn get(&self, name: &str) -> Option<&Target> {
        self.targets.iter().find(|t| t.name() == name)
    }
}

/// A device whose SDA and SCL reach no microcontroller's TWI: never spoken to.
/// It stays as it powered up — which, for an LCD module, is something to see: the
/// backlight on and the first line of blocks of a controller nobody initialised.
#[derive(Debug)]
pub struct Unattached {
    target: Target,
    /// For one whose supply is in the circuit: the nets that say whether it is high
    /// enough, and whether it is too high.
    supply: Vec<NetId>,
}

impl Unattached {
    pub fn new(target: Target) -> Self {
        Self { target, supply: Vec::new() }
    }

    pub fn with_supply(mut self, enough: NetId, over: NetId) -> Self {
        self.supply = vec![enough, over];
        self
    }
}

impl DigitalDevice for Unattached {
    fn name(&self) -> &str {
        self.target.name()
    }
    fn kind(&self) -> &'static str {
        "i2c"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.supply
    }
    fn output_nets(&self) -> &[NetId] {
        &[]
    }
    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        if let (Target::Oled(oled), &[enough, over]) = (&mut self.target, &self.supply[..]) {
            oled.set_power(ctx.read(enough) == Logic::High && ctx.read(over) != Logic::High);
        }
    }
}
