//! A character LCD on its own 16-pin header: the HD44780's bus straight from the
//! circuit, as a kit's 1602 and 2004 are wired.
//!
//! RS, R/W and D0 to D7 have pull-ups in the controller, so a pin nothing drives
//! reads high; E has none and reads low. It is a 5 V part that answers a read by
//! driving the data pins while E is high.

use crate::digital::{DigitalDevice, EvalCtx, Logic, NetId};
use crate::i2c::Hd44780;

#[derive(Debug, Clone)]
pub struct CharLcd {
    pub name: String,
    lcd: Hd44780,
    /// The glass: how many characters on a line, and how many lines.
    glass: (usize, usize),
    /// RS, R/W, E, then D0 to D7.
    inputs: Vec<NetId>,
    /// D0 to D7 again: it drives them during a read.
    outputs: Vec<NetId>,
    /// Bumped as each E pulse ends, so that whoever draws it can tell a screen
    /// that may have changed from one that cannot have.
    version: u64,
    e: bool,
}

impl CharLcd {
    pub fn new(
        name: impl Into<String>,
        columns: usize,
        lines: usize,
        [rs, rw, e]: [NetId; 3],
        data: [NetId; 8],
    ) -> Self {
        Self {
            name: name.into(),
            lcd: Hd44780::new().with_glass(columns, lines),
            glass: (columns, lines),
            inputs: [rs, rw, e].into_iter().chain(data).collect(),
            outputs: data.to_vec(),
            version: 0,
            e: false,
        }
    }

    pub fn controller(&self) -> &Hd44780 {
        &self.lcd
    }

    pub fn version(&self) -> u64 {
        self.version
    }
}

impl DigitalDevice for CharLcd {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "char_lcd"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }
    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        for (i, &net) in self.outputs.iter().enumerate() {
            ctx.drive(i, net, Logic::HighZ, 0.0);
        }
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        // A pin with a pull-up is low only while something holds it low.
        let pulled_up = |net: NetId| ctx.read(net) != Logic::Low;
        let (rs, rw) = (pulled_up(self.inputs[0]), pulled_up(self.inputs[1]));
        let e = ctx.read(self.inputs[2]) == Logic::High;
        let data =
            (0..8).fold(0u8, |byte, bit| byte | (u8::from(pulled_up(self.inputs[3 + bit])) << bit));
        if e == self.e {
            return;
        }
        self.e = e;
        let was = self.lcd.output();
        self.lcd.set_pins(rs, rw, e, data, ctx.now);
        if !e {
            self.version += 1;
        }
        let answer = self.lcd.output();
        if answer != was {
            // On a 4-bit bus D0 to D3 are left alone.
            let first = if self.lcd.eight_bit() { 0 } else { 4 };
            for bit in 0..8 {
                let level = match answer {
                    Some(byte) if bit >= first => Logic::from_bool(byte >> bit & 1 != 0),
                    _ => Logic::HighZ,
                };
                ctx.drive(bit, self.outputs[bit], level, 0.0);
            }
        }
    }

    fn reset(&mut self) {
        let (columns, lines) = self.glass;
        self.lcd = Hd44780::new().with_glass(columns, lines);
        self.version = 0;
        self.e = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::{DigitalDomain, LogicSource};

    /// The controller's glass after `bytes` are clocked in on an 8-bit bus, a
    /// flag for RS with each, with R/W tied low or left open.
    fn glass(bytes: &[(bool, u8)], rw_low: bool) -> Vec<String> {
        let mut domain = DigitalDomain::new();
        let nets: Vec<NetId> = ["rs", "rw", "e", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"]
            .map(|n| domain.add_net(n))
            .to_vec();
        // Each byte 2 ms after the last, past the longest instruction and the reset.
        let at = |i: usize| 20e-3 + 2e-3 * i as f64;
        let mut drive = |net: usize, level: &dyn Fn(usize) -> bool| {
            let mut edges = Vec::new();
            let mut now = false;
            for i in 0..bytes.len() {
                if level(i) != now {
                    now = level(i);
                    edges.push(at(i));
                }
            }
            domain.add_device(Box::new(
                LogicSource::new(format!("S{net}"), nets[net], Logic::Low).operated_at(edges),
            ));
        };
        drive(0, &|i| bytes[i].0);
        if rw_low {
            drive(1, &|_| false);
        }
        for bit in 0..8 {
            drive(3 + bit, &|i| bytes[i].1 >> bit & 1 != 0);
        }
        let pulses = (0..bytes.len()).flat_map(|i| [at(i) + 0.5e-3, at(i) + 0.6e-3]);
        domain.add_device(Box::new(LogicSource::new("E", nets[2], Logic::Low).operated_at(pulses)));
        let data: [NetId; 8] = std::array::from_fn(|bit| nets[3 + bit]);
        domain.add_device(Box::new(CharLcd::new("LCD1", 16, 2, [nets[0], nets[1], nets[2]], data)));
        domain.initialize();
        domain.settle_until(at(bytes.len()), false, usize::MAX);
        let device = domain.device("LCD1").unwrap();
        device.as_any().downcast_ref::<CharLcd>().unwrap().controller().text()
    }

    const HI: [(bool, u8); 5] =
        [(false, 0x38), (false, 0x0C), (false, 0x06), (true, b'H'), (true, b'i')];

    #[test]
    fn bytes_clocked_in_on_eight_pins_reach_the_glass() {
        assert_eq!(glass(&HI, true)[0].trim_end(), "Hi");
    }

    #[test]
    fn an_open_read_write_pin_reads_high_and_nothing_is_written() {
        assert_eq!(glass(&HI, false)[0].trim_end(), "");
    }
}
