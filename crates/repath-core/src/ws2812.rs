//! Addressable RGB LEDs, the WS2812B: one, or a strip of them wired DOUT to DIN.
//!
//! Figures from Worldsemi's WS2812B-V5/W datasheet, V6.1:
//!
//! - A bit is a high pulse: 220 to 380 ns is a 0, 580 ns to 1 µs is a 1.
//! - An LED takes the first 24 bits, green, red and blue, the high bit first, and
//!   passes the rest on, reshaped, no more than 300 ns later.
//! - DIN low for more than 280 µs shows what was sent, all LEDs at once. The
//!   first WS2812B asked for 50 µs, and a sketch that waits only that long does
//!   not work with the new one.
//! - 0.6 mA with the LED dark, and 12 mA more for each colour fully on.
//! - 3.7 to 5.3 V, with a reset at power-on and at power-lost.
//!
//! Where the datasheet is silent, and these are choices and not its figures:
//!
//! - Between 380 and 580 ns a pulse is neither. The nearer one is taken, the line
//!   being [`DECISION`], and [`Ws2812::doubtful`] counts it, as it does a pulse
//!   that is too short or too long. A real part can take it either way.
//! - Low times are not judged. The Arduino library's own 1 is low for less than
//!   the datasheet's least, and every part takes it.
//! - A line with no level gives no bits, and none count again until it has been
//!   low for the reset time. A real input picks up noise and shows it.
//! - An LED that got fewer than its 24 bits keeps its colour.
//! - Outside 3.7 to 5.3 V nothing is promised: here the LEDs are dark. A real one
//!   may well light under it, and may be destroyed over it.
//! - The supply is looked at every [`SUPPLY_CHECK`], and not continuously.
//!
//! The brightness is a 2 kHz PWM on the real part. What is modelled is its
//! average: the current drawn from the supply is a level that changes when the
//! colours do, with none of the PWM's ripple on it.

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// The high times of a 0 and of a 1, in seconds: the least and the most.
pub const ZERO_HIGH: (f64, f64) = (220e-9, 380e-9);
pub const ONE_HIGH: (f64, f64) = (580e-9, 1e-6);
/// A longer high is taken as a 1: halfway between the longest 0 and the shortest 1.
pub const DECISION: f64 = (ZERO_HIGH.1 + ONE_HIGH.0) / 2.0;
/// How long DIN is low before the colours sent are shown.
pub const RESET: f64 = 280e-6;
/// DIN to DOUT for one LED. The datasheet gives only this, the most it can be.
pub const FORWARD_DELAY: f64 = 300e-9;
/// The supply it works from, in volts.
pub const SUPPLY: (f64, f64) = (3.7, 5.3);
/// What one LED draws dark, and what each colour adds fully on, in amps.
pub const QUIESCENT: f64 = 0.6e-3;
pub const PER_COLOUR: f64 = 12e-3;
/// How often the supply is measured.
pub const SUPPLY_CHECK: f64 = 10e-3;
/// Edge times are cycle counts over a frequency: a pulse of exactly a limit is within it.
const ROUNDING: f64 = 1e-12;

const BITS: usize = 24;
/// The longest strip there is a use for: an Uno has memory for fewer.
pub const MOST: usize = 1024;

/// Red, green and blue.
pub type Colour = [u8; 3];

/// The nets and nodes of a strip.
#[derive(Debug, Clone, Copy)]
pub struct Wiring {
    pub din: NetId,
    pub dout: NetId,
    /// A net nobody else drives, for the strip to wake itself with.
    pub wake: NetId,
    /// The analog nodes of the supply, plus and minus.
    pub supply: [usize; 2],
}

#[derive(Debug, Clone)]
pub struct Ws2812 {
    pub name: String,
    din: NetId,
    dout: NetId,
    wake: NetId,
    inputs: Vec<NetId>,
    outputs: Vec<NetId>,
    supply: [usize; 2],
    /// What each LED shows, the nearest to DIN first.
    colours: Vec<Colour>,
    /// What each has been sent since the last reset.
    sent: Vec<Colour>,
    /// Bits since the last reset, those passed on included.
    bits: usize,
    level: Logic,
    /// When DIN rose, while it is high.
    rose: Option<f64>,
    /// DOUT has been sent high, and not yet low again.
    passing: bool,
    /// When DIN fell, while it is low.
    fell: Option<f64>,
    /// Whether a wake is on its way, and the level the net was last driven to.
    waking: bool,
    wake_level: Logic,
    /// DIN had no level at some point since the last reset.
    lost: bool,
    powered: bool,
    next_check: f64,
    doubtful: u64,
    version: u64,
    changed_at: f64,
    /// The current drawn since the last of `draws`, its changes that nobody has taken yet.
    drawn: f64,
    draws: Vec<(f64, f64)>,
}

impl Ws2812 {
    /// A strip of `count` LEDs.
    pub fn new(name: impl Into<String>, count: usize, wiring: Wiring) -> Self {
        let Wiring { din, dout, wake, supply } = wiring;
        Self {
            name: name.into(),
            din,
            dout,
            wake,
            inputs: vec![din, wake],
            outputs: vec![dout, wake],
            supply,
            colours: vec![[0; 3]; count],
            sent: vec![[0; 3]; count],
            bits: 0,
            level: Logic::Unknown,
            rose: None,
            passing: false,
            fell: None,
            waking: false,
            wake_level: Logic::Low,
            lost: false,
            powered: false,
            next_check: 0.0,
            doubtful: 0,
            version: 0,
            changed_at: 0.0,
            drawn: count as f64 * QUIESCENT,
            draws: Vec::new(),
        }
    }

    pub fn colours(&self) -> &[Colour] {
        &self.colours
    }

    /// Whether the supply was one it works from when last measured.
    pub fn powered(&self) -> bool {
        self.powered
    }

    /// How many bits had a high time the datasheet calls neither a 0 nor a 1.
    pub fn doubtful(&self) -> u64 {
        self.doubtful
    }

    /// Changes whenever the colours or the supply do.
    pub fn version(&self) -> u64 {
        self.version
    }

    /// The instant of the last such change.
    pub fn changed_at(&self) -> f64 {
        self.changed_at
    }

    fn current(&self) -> f64 {
        let on: u32 = self.colours.iter().flatten().map(|&c| u32::from(c)).sum();
        self.colours.len() as f64 * QUIESCENT + f64::from(on) / 255.0 * PER_COLOUR
    }

    fn changed(&mut self, now: f64) {
        self.version += 1;
        self.changed_at = now;
        let current = self.current();
        if current != self.drawn {
            self.drawn = current;
            self.draws.push((now, current));
        }
    }

    fn start_over(&mut self) {
        self.bits = 0;
        self.lost = false;
        self.sent.copy_from_slice(&self.colours);
    }

    /// Bits past the strip's own come out of DOUT once each LED has passed them on.
    fn forwards(&self) -> bool {
        self.bits >= self.colours.len() * BITS && !self.lost && self.powered
    }

    fn through(&self) -> f64 {
        self.colours.len() as f64 * FORWARD_DELAY
    }

    fn rise(&mut self, ctx: &mut EvalCtx) {
        self.rose = Some(ctx.now);
        self.fell = None;
        if self.forwards() {
            ctx.drive(0, self.dout, Logic::High, self.through());
            self.passing = true;
        }
    }

    /// A bit on its way out has to end, though what sent it was cut off.
    fn cut_short(&mut self, ctx: &mut EvalCtx) {
        if std::mem::take(&mut self.passing) {
            ctx.drive(0, self.dout, Logic::Low, self.through() + ONE_HIGH.0);
        }
    }

    /// The end of a high that began at `rose` is a bit.
    fn bit(&mut self, ctx: &mut EvalCtx, rose: f64) {
        if self.lost || !self.powered {
            return;
        }
        let high = ctx.now - rose;
        let within = |(least, most): (f64, f64)| high > least - ROUNDING && high < most + ROUNDING;
        if !within(ZERO_HIGH) && !within(ONE_HIGH) {
            self.doubtful += 1;
        }
        let one = high > DECISION;
        if self.forwards() {
            // The middle of what the datasheet allows, whatever came in.
            let (least, most) = if one { ONE_HIGH } else { ZERO_HIGH };
            let fall = rose + self.through() + (least + most) / 2.0;
            ctx.drive_at(0, self.dout, Logic::Low, fall.max(ctx.now));
            self.passing = false;
        } else {
            // Green, red, blue on the wire.
            let channel = [1, 0, 2][self.bits % BITS / 8];
            let byte = &mut self.sent[self.bits / BITS][channel];
            *byte = *byte << 1 | u8::from(one);
        }
        self.bits += 1;
    }

    fn wake_in(&mut self, ctx: &mut EvalCtx, delay: f64) {
        self.waking = true;
        self.wake_level = self.wake_level.invert();
        ctx.drive(1, self.wake, self.wake_level, delay);
    }

    /// DIN has been low for the reset time: show what was sent.
    fn show(&mut self, now: f64) {
        // An LED cut off partway through its bits keeps what it had.
        let whole = (self.bits / BITS).min(self.colours.len());
        if self.powered && !self.lost && self.colours[..whole] != self.sent[..whole] {
            self.colours[..whole].copy_from_slice(&self.sent[..whole]);
            self.changed(now);
        }
        self.start_over();
    }
}

/// The strip of a circuit by this name.
pub fn find<'a>(domain: &'a DigitalDomain, name: &str) -> Option<&'a Ws2812> {
    domain.device(name)?.as_any().downcast_ref::<Ws2812>()
}

impl DigitalDevice for Ws2812 {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "ws2812"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }
    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        ctx.drive(0, self.dout, Logic::Low, 0.0);
        ctx.drive(1, self.wake, Logic::Low, 0.0);
        self.evaluate(ctx);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let level = ctx.read(self.din);
        if level != self.level {
            self.level = level;
            match level {
                Logic::High => self.rise(ctx),
                Logic::Low => {
                    if let Some(rose) = self.rose.take() {
                        self.bit(ctx, rose);
                    }
                    self.cut_short(ctx);
                    self.fell = Some(ctx.now);
                    // One wake at a time: when it comes it sees how long the low has been.
                    if !self.waking {
                        self.wake_in(ctx, RESET);
                    }
                }
                Logic::Unknown | Logic::HighZ => {
                    self.cut_short(ctx);
                    self.lost = true;
                    self.rose = None;
                    self.fell = None;
                }
            }
        }
        if self.waking && ctx.read(self.wake) == self.wake_level {
            self.waking = false;
            if let Some(fell) = self.fell {
                let left = fell + RESET - ctx.now;
                if left > ROUNDING { self.wake_in(ctx, left) } else { self.show(ctx.now) }
            } else if self.passing {
                // DIN is held high, and DOUT with it for as long as there is a supply.
                if self.rose.is_none() { self.cut_short(ctx) } else { self.wake_in(ctx, RESET) }
            }
        }
    }

    fn reset(&mut self) {
        let [din, dout, wake] = [self.din, self.dout, self.wake];
        let wiring = Wiring { din, dout, wake, supply: self.supply };
        *self = Self::new(std::mem::take(&mut self.name), self.colours.len(), wiring);
    }

    fn analog_nodes(&self) -> &[usize] {
        &self.supply
    }

    fn sample_due(&self) -> Option<f64> {
        Some(self.next_check)
    }

    fn take_sample(&mut self, voltages: &[f64]) {
        let now = self.next_check;
        self.next_check += SUPPLY_CHECK;
        let [plus, minus] = voltages else { return };
        let volts = plus - minus;
        let powered = volts >= SUPPLY.0 && volts <= SUPPLY.1;
        if powered == self.powered {
            return;
        }
        self.powered = powered;
        // Reset by the power going, and by it coming. A high that spans it is no bit.
        self.rose = None;
        self.colours.fill([0; 3]);
        self.start_over();
        self.changed(now);
    }

    fn draw(&self) -> Option<f64> {
        Some(self.current())
    }

    fn take_draws(&mut self) -> Vec<(f64, f64)> {
        std::mem::take(&mut self.draws)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::{Halt, LogicSource};
    use crate::netlist::Netlist;
    use crate::solver::{Simulator, TransientConfig, TransientResult};

    /// The middle of the datasheet's times.
    const ZERO: (f64, f64) = (300e-9, 800e-9);
    const ONE: (f64, f64) = (800e-9, 800e-9);

    /// When DIN changes, starting low.
    #[derive(Clone)]
    struct Line {
        now: f64,
        flips: Vec<f64>,
    }

    impl Line {
        fn new() -> Self {
            Self { now: 1e-3, flips: Vec::new() }
        }
        fn pulse(mut self, high: f64, low: f64) -> Self {
            self.flips.extend([self.now, self.now + high]);
            self.now += high + low;
            self
        }
        /// Bytes as they are on the wire, each bit with the times given for it.
        fn bytes_as(mut self, bytes: &[u8], zero: (f64, f64), one: (f64, f64)) -> Self {
            for byte in bytes {
                for bit in (0..8).rev() {
                    let (high, low) = if byte >> bit & 1 == 1 { one } else { zero };
                    self = self.pulse(high, low);
                }
            }
            self
        }
        fn bytes(self, bytes: &[u8]) -> Self {
            self.bytes_as(bytes, ZERO, ONE)
        }
        fn wait(mut self, seconds: f64) -> Self {
            self.now += seconds;
            self
        }
    }

    /// Strips of these lengths, one after another, on a supply of `volts(t)`.
    fn strips(line: Line, counts: &[usize], volts: impl Fn(f64) -> f64) -> DigitalDomain {
        let mut domain = DigitalDomain::new();
        let mut din = domain.add_net("din");
        domain.add_device(Box::new(
            LogicSource::new("SRC", din, Logic::Low).operated_at(line.flips.iter().copied()),
        ));
        for (k, &count) in counts.iter().enumerate() {
            let dout = domain.add_net(format!("dout{k}"));
            let wake = domain.add_net(format!("wake{k}"));
            let wiring = Wiring { din, dout, wake, supply: [1, 0] };
            domain.add_device(Box::new(Ws2812::new(format!("LED{k}"), count, wiring)));
            din = dout;
        }
        domain.initialize();
        run(&mut domain, line.now, volts);
        domain
    }

    fn run(domain: &mut DigitalDomain, until: f64, volts: impl Fn(f64) -> f64) {
        domain.deliver_samples(0.0, |at, node| if node == 1 { volts(at) } else { 0.0 });
        loop {
            let settled = domain.settle_until(until, false, usize::MAX);
            if settled.halt != Halt::Sample {
                break;
            }
            domain
                .deliver_samples(settled.time, |at, node| if node == 1 { volts(at) } else { 0.0 });
        }
    }

    fn led<'a>(domain: &'a DigitalDomain, name: &str) -> &'a Ws2812 {
        domain.device(name).unwrap().as_any().downcast_ref().unwrap()
    }

    fn colours(line: Line, count: usize) -> Vec<Colour> {
        led(&strips(line, &[count], |_| 5.0), "LED0").colours().to_vec()
    }

    #[test]
    fn a_colour_is_sent_green_first_and_the_high_bit_first() {
        assert_eq!(
            colours(Line::new().bytes(&[0x12, 0x80, 0x01]).wait(1e-3), 1),
            [[0x80, 0x12, 0x01]]
        );
    }

    #[test]
    fn every_time_the_datasheet_allows_is_read_right() {
        for zero in [ZERO_HIGH.0, ZERO_HIGH.1] {
            for one in [ONE_HIGH.0, ONE_HIGH.1] {
                for low in [580e-9, 1e-6] {
                    let line = Line::new()
                        .bytes_as(&[0xA5, 0x3C, 0x0F], (zero, low), (one, low))
                        .wait(1e-3);
                    let domain = strips(line, &[1], |_| 5.0);
                    assert_eq!(led(&domain, "LED0").colours(), [[0x3C, 0xA5, 0x0F]]);
                    assert_eq!(led(&domain, "LED0").doubtful(), 0, "{zero} {one}");
                }
            }
        }
    }

    #[test]
    fn a_time_that_is_neither_is_counted() {
        for high in [150e-9, 450e-9, 550e-9, 1.2e-6] {
            let line = Line::new().pulse(high, 800e-9).bytes(&[0; 3]).wait(1e-3);
            assert_eq!(led(&strips(line, &[1], |_| 5.0), "LED0").doubtful(), 1, "{high}");
        }
    }

    #[test]
    fn colours_show_280_microseconds_after_the_last_bit_and_not_before() {
        let line = Line::new().bytes(&[1, 2, 3]).wait(1e-3);
        let fell = *line.flips.last().unwrap();
        let domain = strips(line, &[1], |_| 5.0);
        assert!((led(&domain, "LED0").changed_at() - (fell + 280e-6)).abs() < 1e-9);

        // Low for 200 µs is not a reset: what follows goes on to the next LED.
        let line = Line::new().bytes(&[1, 2, 3]).wait(200e-6).bytes(&[4, 5, 6]).wait(1e-3);
        assert_eq!(colours(line, 2), [[2, 1, 3], [5, 4, 6]]);
        let line = Line::new().bytes(&[1, 2, 3]).wait(300e-6).bytes(&[4, 5, 6]).wait(1e-3);
        assert_eq!(colours(line, 2), [[5, 4, 6], [0, 0, 0]]);
    }

    #[test]
    fn an_led_sent_part_of_its_bits_or_none_keeps_its_colour() {
        let line =
            Line::new().bytes(&[1, 2, 3, 4, 5, 6]).wait(1e-3).bytes(&[7, 8, 9, 10, 11]).wait(1e-3);
        assert_eq!(colours(line, 2), [[8, 7, 9], [5, 4, 6]]);
    }

    #[test]
    fn strips_one_after_another_are_one_long_strip() {
        let wire: Vec<u8> = (1..=15).collect();
        let whole = colours(Line::new().bytes(&wire).wait(1e-3), 5);
        let domain = strips(Line::new().bytes(&wire).wait(1e-3), &[2, 1, 2], |_| 5.0);
        let parts: Vec<Colour> = ["LED0", "LED1", "LED2"]
            .iter()
            .flat_map(|n| led(&domain, n).colours().to_vec())
            .collect();
        assert_eq!(parts, whole);
        assert_eq!(whole[4], [14, 13, 15]);
    }

    #[test]
    fn what_comes_out_has_good_times_whatever_went_in() {
        // The edges of what is allowed in, on the second LED's bits.
        let line =
            Line::new().bytes(&[0; 3]).bytes_as(&[0b0101_0101; 3], (220e-9, 1e-6), (1e-6, 580e-9));
        let rises: Vec<f64> = line.flips.iter().copied().step_by(2).skip(24).collect();
        let mut domain = strips(line.wait(1e-3), &[1], |_| 5.0);
        let dout = led(&domain, "LED0").dout;
        let out: Vec<f64> = domain
            .take_log()
            .iter()
            .filter(|t| t.net == dout && t.time > 0.0)
            .map(|t| t.time)
            .collect();
        assert_eq!(out.len(), 48);
        for (k, edge) in out.chunks(2).enumerate() {
            assert!((edge[0] - rises[k] - 300e-9).abs() < 1e-12);
            let (least, most) = if k % 2 == 1 { ONE_HIGH } else { ZERO_HIGH };
            assert!(edge[1] - edge[0] >= least && edge[1] - edge[0] <= most, "bit {k}");
        }
    }

    #[test]
    fn a_line_with_no_level_shows_nothing_until_it_has_been_low_again() {
        let mut domain = DigitalDomain::new();
        let nets = ["din", "dout", "wake"].map(|n| domain.add_net(n));
        let drive = domain.add_external_driver(nets[0]);
        let wiring = Wiring { din: nets[0], dout: nets[1], wake: nets[2], supply: [1, 0] };
        domain.add_device(Box::new(Ws2812::new("LED0", 1, wiring)));
        domain.initialize();
        let send = |domain: &mut DigitalDomain, line: Line, at: f64| {
            for (k, flip) in line.flips.iter().enumerate() {
                domain.schedule(at + flip, drive, nets[0], Logic::from_bool(k % 2 == 0));
            }
        };
        // Lost in the middle of a colour, then low, then all of one.
        domain.schedule(0.0, drive, nets[0], Logic::Low);
        send(&mut domain, Line::new().bytes(&[9, 9]), 0.0);
        domain.schedule(1.1e-3, drive, nets[0], Logic::HighZ);
        domain.schedule(1.2e-3, drive, nets[0], Logic::Low);
        send(&mut domain, Line::new().bytes(&[9, 9, 9]), 0.21e-3);
        run(&mut domain, 2e-3, |_| 5.0);
        assert_eq!(led(&domain, "LED0").colours(), [[0; 3]]);
        send(&mut domain, Line::new().bytes(&[1, 2, 3]), 1e-3);
        run(&mut domain, 3e-3, |_| 5.0);
        assert_eq!(led(&domain, "LED0").colours(), [[2, 1, 3]]);
    }

    #[test]
    fn it_works_from_3v7_to_5v3_and_is_dark_outside() {
        for (volts, lit) in [
            (3.3, false),
            (3.7, true),
            (5.0, true),
            (5.3, true),
            (6.0, false),
            (0.0, false),
            (-5.0, false),
        ] {
            let domain = strips(Line::new().bytes(&[1, 2, 3]).wait(1e-3), &[1], |_| volts);
            assert_eq!(led(&domain, "LED0").powered(), lit, "{volts}");
            assert_eq!(led(&domain, "LED0").colours() == [[2, 1, 3]], lit, "{volts}");
        }
    }

    #[test]
    fn a_supply_that_goes_and_comes_back_leaves_it_dark() {
        let volts = |t: f64| if (0.015..0.035).contains(&t) { 0.0 } else { 5.0 };
        let sent = || Line::new().bytes(&[1, 2, 3]);
        assert_eq!(led(&strips(sent().wait(0.01), &[1], volts), "LED0").colours(), [[2, 1, 3]]);
        assert_eq!(led(&strips(sent().wait(0.06), &[1], volts), "LED0").colours(), [[0; 3]]);
    }

    /// Two LEDs on 5 V, sent red and half of blue, then nothing.
    #[test]
    fn a_supply_that_goes_in_the_middle_of_a_bit_does_not_leave_dout_high() {
        // The first LED passes a high on, and has no supply from before that high ends.
        let mut line = Line::new().bytes(&[0; 3]);
        let rise = line.now;
        line = line.pulse(20e-3, 1e-3);
        for back in [f64::INFINITY, rise + 12e-3] {
            let off = |t: f64| t > rise && t < back;
            // With DIN low again, and with DIN still high.
            for short in [0.0, 5e-3] {
                let mut line = line.clone();
                line.now -= short;
                let domain = strips(line, &[1, 1], |t| if off(t) { 0.0 } else { 5.0 });
                let dout = led(&domain, "LED0").dout;
                assert_eq!(domain.state(dout), Logic::Low, "supply back at {back}, {short}");
            }
        }
        // With its supply it holds DOUT high for as long as DIN is.
        line.now -= 5e-3;
        let domain = strips(line, &[1, 1], |_| 5.0);
        assert_eq!(domain.state(led(&domain, "LED0").dout), Logic::High);
    }

    fn supplied() -> TransientResult {
        let flips: Vec<f64> = Line::new().bytes(&[0, 255, 0, 0, 0, 128]).flips;
        let json = format!(
            r#"{{"components":[
                {{"type":"voltage_source","name":"VS","plus":"vdd","minus":"gnd",
                  "waveform":{{"type":"dc","value":5}}}},
                {{"type":"supply_current","name":"LED1","plus":"vdd","minus":"gnd","current":0.0012}}],
               "devices":[
                {{"type":"logic_source","name":"SRC","output":"din","state":"low","flips":{flips:?}}},
                {{"type":"ws2812","name":"LED1:logic","count":2,"din":"din","dout":"dout",
                  "plus":"vdd","minus":"gnd","draws":"LED1","wake":"wake"}}]}}"#
        );
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        Simulator::default().transient(&mut circuit, TransientConfig::new(3e-3)).unwrap()
    }

    #[test]
    fn the_supply_current_is_the_colours_from_when_they_show() {
        let run = supplied();
        let amps = run.current_signal(run.element_index("LED1").unwrap());
        // 1.03 ms of data from 1 ms on, and then the reset.
        let shown = 1e-3 + 48.0 * 1.1e-6 + 280e-6;
        let at = |t: f64| amps[run.time.iter().position(|&s| s >= t).unwrap()];
        assert!((at(shown - 50e-6) - 1.2e-3).abs() < 1e-9);
        let lit = 1.2e-3 + 12e-3 * (1.0 + 128.0 / 255.0);
        assert!((at(shown + 50e-6) - lit).abs() < 1e-9, "{}", at(shown + 50e-6));
    }
}
