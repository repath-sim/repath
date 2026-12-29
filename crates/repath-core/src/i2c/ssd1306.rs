//! A 128×64 OLED module on I2C: an SSD1306 and its panel, on a board with a
//! 3.3 V regulator and pull-ups, as the 0.96 inch ones with four pins are.
//!
//! The controller is as its datasheet has it (Solomon Systech, rev 1.1, with
//! the application note on its charge pump), and the panel as the UG-2864HSWEG01
//! sheet has it (Univision), which is the panel on those modules:
//!
//! - After the address each transfer has control bytes, which say whether what
//!   follows is commands or picture data (8.1.5).
//! - The picture is in 128×64 bits of RAM, written through a pointer that moves
//!   in one of three ways (10.1.3), and shown through the start line, the
//!   offset, the multiplex ratio, the scan direction and the way the panel's
//!   rows are joined to the chip (tables 10-1 to 10-3).
//! - Nothing is lit without the display on, the charge pump on (the module has
//!   no other source of the panel's 7.25 V), and 100 ms for the panel's supply
//!   to come (8.9).
//!
//! What those sheets leave open, and these are choices and not their figures:
//!
//! - RAM is zero at power-up. In a real one it is noise until it is written.
//! - The oscillator is at its typical 370 kHz whatever D5h asks for: there is no
//!   table of the other fifteen. It is only the pace of a scroll.
//! - "Right" in a scroll is towards the higher column addresses.
//! - In page mode a column past the last one is column 0, as figure 10-1 has it.
//! - What the module draws, between two of the panel's figures and by contrast,
//!   and the supply it works from: see [`current`] and [`SUPPLY`].
//!
//! Not modelled: what the pre-charge (D9h) and the deselect level (DBh) do to
//! the brightness, the fade and zoom of later chips (23h, D6h), and the ramp of
//! the panel's supply. Their bytes are taken, so what comes after is understood.

use std::sync::Arc;

pub const COLUMNS: usize = 128;
pub const ROWS: usize = 64;
const PAGES: usize = ROWS / 8;
/// The size of the picture, a bit a dot.
pub const BYTES: usize = COLUMNS * PAGES;

/// From the display on to its first light, in seconds: tAF.
pub const LIGHT_DELAY: f64 = 0.1;
/// The display's own clock, typical, in hertz.
const OSCILLATOR: f64 = 370e3;
/// Clocks a row is driven for, after the two phases of pre-charge.
const DRIVE_CLOCKS: f64 = 50.0;

/// The supply a module works from, in volts: 3.3 V and 5 V are what they are sold
/// for. The upper end is an estimate, from a 5 V supply and its tolerance.
pub const SUPPLY: (f64, f64) = (3.3, 5.5);

/// What the module draws, in amps. Off, it is a measurement of a module, with its
/// regulator (preamp.org, 15 µA): the chip and panel are 2 µA of it.
pub const ASLEEP: f64 = 15e-6;
/// The logic, with the display on: the panel sheet's I_DD, typical.
pub const LOGIC: f64 = 180e-6;
/// On, and no dot lit. The sheets give none: 0.47 mA was measured on a 0.96 inch
/// module (bitbanksoftware, 2019), and 0.4 to 1.7 mA on another (preamp.org).
pub const BLANK: f64 = 0.5e-3;
/// The panel sheet's I_BAT, typical, with half the dots lit and with all, at
/// the contrast it is specified at.
pub const HALF_LIT: f64 = 17.3e-3;
pub const ALL_LIT: f64 = 23.1e-3;
pub const RATED_CONTRAST: u8 = 0xCF;
/// How much of a dot's light and current at that contrast is left at contrast 0.
/// An estimate, from the current of a module at three contrasts (bitbanksoftware,
/// 2019: 10.3, 15.1 and 20.7 mA at 31, 127 and 255): the pre-charge lights a dot too.
const CONTRAST_FLOOR: f64 = 0.48;

/// How bright a lit dot is by contrast, 1 at [`RATED_CONTRAST`].
pub fn brightness(contrast: u8) -> f64 {
    CONTRAST_FLOOR + (1.0 - CONTRAST_FLOOR) * f64::from(contrast) / f64::from(RATED_CONTRAST)
}

/// What a module with this share of its dots lit draws: a line from none to half and
/// one from half to all, through the figures above, by the light and not the dots.
pub fn current(lit: f64, contrast: u8) -> f64 {
    let load = lit * brightness(contrast);
    let panel = if load <= 0.5 {
        (HALF_LIT - (BLANK - LOGIC)) * load / 0.5 + (BLANK - LOGIC)
    } else {
        HALF_LIT + (ALL_LIT - HALF_LIT) * (load - 0.5) / 0.5
    };
    LOGIC + panel
}

/// What the next byte of a transfer is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Expect {
    /// A control byte: whether more of them follow, and what comes after.
    Control,
    /// A command or data: one byte and then a control byte, or the rest of the transfer.
    Command {
        once: bool,
    },
    Data {
        once: bool,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Addressing {
    Horizontal,
    Vertical,
    Page,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Scroll {
    left: bool,
    pages: (u8, u8),
    /// Frames from one step to the next.
    frames: u16,
    /// Rows up at each step.
    rows: u8,
    /// When it was started, while it goes on.
    since: Option<f64>,
}

/// The registers, as the chip comes out of its reset.
#[derive(Debug, Clone)]
struct Registers {
    addressing: Addressing,
    column: u8,
    page: u8,
    columns: (u8, u8),
    pages: (u8, u8),
    start_line: u8,
    offset: u8,
    /// Rows driven, 16 to 64.
    mux: u8,
    /// Column 0 on SEG127. It acts on what is written after it.
    remapped: bool,
    /// Rows from the last COM to the first.
    reversed: bool,
    com_pins: u8,
    contrast: u8,
    inverse: bool,
    all_on: bool,
    /// When the display and the pump were both on, while they are.
    since: Option<f64>,
    on: bool,
    pump: bool,
    /// Clocks a row takes, and what the oscillator is divided by.
    row_clocks: f64,
    divide: f64,
    scroll: Scroll,
    /// The rows a vertical scroll leaves at the top, and how many it moves.
    area: (u8, u8),
    /// A command waiting for its arguments, and how many bytes of it there are.
    command: [u8; 7],
    have: usize,
}

impl Registers {
    fn new() -> Self {
        Self {
            addressing: Addressing::Page,
            column: 0,
            page: 0,
            columns: (0, 127),
            pages: (0, 7),
            start_line: 0,
            offset: 0,
            mux: 64,
            remapped: false,
            reversed: false,
            com_pins: 0x12,
            contrast: 0x7F,
            inverse: false,
            all_on: false,
            since: None,
            on: false,
            pump: false,
            row_clocks: 4.0 + DRIVE_CLOCKS,
            divide: 1.0,
            scroll: Scroll { left: false, pages: (0, 7), frames: 5, rows: 0, since: None },
            area: (0, 64),
            command: [0; 7],
            have: 0,
        }
    }
}

impl Registers {
    /// All of it that the panel shows, or that is told beside the picture. Sending a
    /// picture again changes none of it, nor the RAM: it is still the same picture.
    fn shown(&self) -> impl PartialEq + use<> {
        let rows = (self.start_line, self.offset, self.mux, self.reversed, self.com_pins);
        let light = (self.contrast, self.inverse, self.all_on, self.on, self.pump);
        (rows, light, self.scroll, self.area, self.row_clocks, self.divide)
    }
}

/// The picture on the panel: see [`Ssd1306::pixels`].
pub type Pixels = [u8; BYTES];

/// What a picture is of: two that are equal are of the same picture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Look {
    pub version: u64,
    pub lit: bool,
    pub steps: u64,
}

#[derive(Debug, Clone)]
pub struct Ssd1306 {
    /// Shared, as the picture is: the module is copied with the machine on every
    /// speculation, and most of them write to neither.
    pub name: Arc<str>,
    address: u8,
    powered: bool,
    /// By page and then by segment, the top row of a page as bit 0.
    ram: Arc<Pixels>,
    registers: Registers,
    expect: Expect,
    version: u64,
    /// Commands the datasheet does not have.
    unknown: u64,
}

/// How many arguments a command has.
fn arguments(command: u8) -> usize {
    match command {
        0x26 | 0x27 => 6,
        0x29 | 0x2A => 5,
        0x21 | 0x22 | 0xA3 => 2,
        0x20 | 0x81 | 0x8D | 0xA8 | 0xD3 | 0xD5 | 0xD9 | 0xDA | 0xDB => 1,
        // Of later chips: fade and blink, and zoom.
        0x23 | 0xD6 => 1,
        _ => 0,
    }
}

impl Ssd1306 {
    /// A module on a supply, before anything is sent to it: dark.
    pub fn new(name: impl Into<String>, address: u8) -> Self {
        Self {
            name: name.into().into(),
            address,
            powered: true,
            ram: Arc::new([0; BYTES]),
            registers: Registers::new(),
            expect: Expect::Control,
            version: 0,
            unknown: 0,
        }
    }

    pub fn address(&self) -> u8 {
        self.address
    }

    pub fn powered(&self) -> bool {
        self.powered
    }

    /// Whether the display was told to be on, lit or not.
    pub fn on(&self) -> bool {
        self.registers.on
    }

    pub fn pump(&self) -> bool {
        self.registers.pump
    }

    pub fn contrast(&self) -> u8 {
        self.registers.contrast
    }

    pub fn unknown(&self) -> u64 {
        self.unknown
    }

    /// Give it a supply or take it away. Without one it forgets everything.
    pub fn set_power(&mut self, on: bool) {
        if on == self.powered {
            return;
        }
        self.powered = on;
        self.ram = Arc::new([0; BYTES]);
        self.registers = Registers::new();
        self.expect = Expect::Control;
        self.version += 1;
    }

    /// Addressed for a new transfer. A command cut off by the end of the last one
    /// still waits for its arguments: libraries send them one a transfer.
    pub fn start(&mut self) {
        self.expect = Expect::Control;
    }

    /// The status register, the one thing it gives: whether the display is off.
    pub fn read(&self) -> u8 {
        if self.registers.on { 0 } else { 0x40 }
    }

    /// A byte after the address, ending at `time`. Whether it is acknowledged.
    pub fn write(&mut self, byte: u8, time: f64) -> bool {
        if !self.powered {
            return false;
        }
        match self.expect {
            Expect::Control => {
                let once = byte & 0x80 != 0;
                self.expect =
                    if byte & 0x40 != 0 { Expect::Data { once } } else { Expect::Command { once } };
                return true;
            }
            Expect::Command { once } => {
                let before = self.registers.shown();
                self.command(byte, time);
                if self.registers.shown() != before {
                    self.version += 1;
                }
                if once {
                    self.expect = Expect::Control;
                }
            }
            Expect::Data { once } => {
                self.data(byte);
                if once {
                    self.expect = Expect::Control;
                }
            }
        }
        true
    }

    fn data(&mut self, byte: u8) {
        let r = &mut self.registers;
        let segment = if r.remapped { 127 - r.column } else { r.column };
        let at = usize::from(r.page) * COLUMNS + usize::from(segment);
        if self.ram[at] != byte {
            Arc::make_mut(&mut self.ram)[at] = byte;
            self.version += 1;
        }
        let next = |at: u8, (first, last): (u8, u8), most: u8| {
            if at == last { (first, true) } else { ((at + 1) & most, false) }
        };
        match r.addressing {
            Addressing::Page => r.column = (r.column + 1) & 127,
            Addressing::Horizontal => {
                let (column, over) = next(r.column, r.columns, 127);
                r.column = column;
                if over {
                    r.page = next(r.page, r.pages, 7).0;
                }
            }
            Addressing::Vertical => {
                let (page, over) = next(r.page, r.pages, 7);
                r.page = page;
                if over {
                    r.column = next(r.column, r.columns, 127).0;
                }
            }
        }
    }

    fn command(&mut self, byte: u8, time: f64) {
        let r = &mut self.registers;
        r.command[r.have] = byte;
        r.have += 1;
        if r.have <= arguments(r.command[0]) {
            return;
        }
        r.have = 0;
        let paged = r.addressing == Addressing::Page;
        let [command, a, b, c, d, e, _] = r.command;
        match command {
            0x00..=0x0F if paged => r.column = r.column & 0x70 | command,
            0x10..=0x1F if paged => r.column = (command & 0x07) << 4 | r.column & 0x0F,
            0xB0..=0xB7 if paged => r.page = command & 7,
            // For the other two ways to address only.
            0x00..=0x1F | 0xB0..=0xB7 => {}
            0x20 => match a & 3 {
                0 => r.addressing = Addressing::Horizontal,
                1 => r.addressing = Addressing::Vertical,
                2 => r.addressing = Addressing::Page,
                _ => {}
            },
            0x21 => {
                r.columns = (a & 127, b & 127);
                if !paged {
                    r.column = r.columns.0;
                }
            }
            0x22 => {
                r.pages = (a & 7, b & 7);
                if !paged {
                    r.page = r.pages.0;
                }
            }
            0x26 | 0x27 | 0x29 | 0x2A => {
                self.stop_scroll(time);
                let frames = [5, 64, 128, 256, 3, 4, 25, 2][usize::from(c & 7)];
                let diagonal = command >= 0x29;
                self.registers.scroll = Scroll {
                    left: matches!(command, 0x27 | 0x2A),
                    pages: (b & 7, d & 7),
                    frames,
                    rows: if diagonal { e & 63 } else { 0 },
                    since: None,
                };
            }
            0x2E => self.stop_scroll(time),
            0x2F => r.scroll.since = r.scroll.since.or(Some(time)),
            0x40..=0x7F => r.start_line = command & 63,
            0x81 => r.contrast = a,
            0x8D => {
                r.pump = a & 4 != 0;
                self.light(time);
            }
            0xA0 | 0xA1 => r.remapped = command & 1 != 0,
            0xA3 => r.area = (a & 63, (b & 127).min(64)),
            0xA4 | 0xA5 => r.all_on = command & 1 != 0,
            0xA6 | 0xA7 => r.inverse = command & 1 != 0,
            0xA8 if a & 63 >= 15 => r.mux = (a & 63) + 1,
            0xAE | 0xAF => {
                r.on = command & 1 != 0;
                self.light(time);
            }
            0xC0 | 0xC8 => r.reversed = command & 8 != 0,
            0xD3 => r.offset = a & 63,
            0xD5 => r.divide = f64::from(a & 15) + 1.0,
            0xD9 => r.row_clocks = f64::from(a & 15) + f64::from(a >> 4) + DRIVE_CLOCKS,
            0xDA => r.com_pins = a,
            // The deselect level, a ratio out of range, what later chips have, and no operation.
            0xDB | 0xA8 | 0x23 | 0xD6 | 0xE3 => {}
            _ => self.unknown += 1,
        }
    }

    /// The display or the pump was switched.
    fn light(&mut self, time: f64) {
        let r = &mut self.registers;
        r.since = if r.on && r.pump { r.since.or(Some(time)) } else { None };
    }

    /// How long the panel takes to show one picture, in seconds.
    pub fn frame(&self) -> f64 {
        let r = &self.registers;
        r.divide * r.row_clocks * f64::from(r.mux) / OSCILLATOR
    }

    /// When its dots light, if they are to.
    pub fn lights_at(&self) -> Option<f64> {
        self.registers.since.map(|since| since + LIGHT_DELAY)
    }

    fn steps(&self, time: f64) -> u64 {
        let scroll = &self.registers.scroll;
        let Some(since) = scroll.since else { return 0 };
        ((time - since) / (f64::from(scroll.frames) * self.frame())).max(0.0) as u64
    }

    /// What it shows at `time`, for whoever has a picture of it already.
    pub fn look(&self, time: f64) -> Look {
        Look {
            version: self.version,
            lit: self.lights_at().is_some_and(|at| time >= at),
            steps: self.steps(time),
        }
    }

    /// The segment whose data is on `segment` after `steps` of the scroll, on a page of it.
    fn scrolled(&self, page: usize, segment: usize, steps: u64) -> usize {
        let Registers { scroll, remapped, .. } = &self.registers;
        if steps == 0 || !(scroll.pages.0..=scroll.pages.1).contains(&(page as u8)) {
            return segment;
        }
        let by = (steps % COLUMNS as u64) as usize;
        // Right is up the columns, and on a remapped one that is down the segments.
        if scroll.left == *remapped {
            (segment + COLUMNS - by) % COLUMNS
        } else {
            (segment + by) % COLUMNS
        }
    }

    /// The picture stays where the scroll left it sideways, and goes back up or down.
    fn stop_scroll(&mut self, time: f64) {
        let steps = self.steps(time);
        self.registers.scroll.since = None;
        if steps == 0 {
            return;
        }
        let ram = self.ram.clone();
        // Asked before the RAM changes, with the registers as they are.
        let from = |at: usize| {
            let (page, segment) = (at / COLUMNS, at % COLUMNS);
            ram[page * COLUMNS + self.scrolled(page, segment, steps)]
        };
        let moved: Pixels = std::array::from_fn(from);
        self.ram = Arc::new(moved);
    }

    /// The row of the RAM that is on row `y` of the panel, from its top, or none for one
    /// that is not driven.
    ///
    /// The panel's rows are joined to the chip's pins from the bottom up, the even ones
    /// to COM0 to COM31 and the odd ones to COM32 to COM63. That is its wiring; DAh says
    /// which row each pin carries, and only 12h agrees with it.
    fn ram_row(&self, y: usize, steps: u64) -> Option<usize> {
        let r = &self.registers;
        let up = ROWS - 1 - y;
        let pin = up / 2 + 32 * (up % 2);
        let pin = if r.com_pins & 0x20 != 0 { pin ^ 32 } else { pin };
        let com = match r.com_pins & 0x10 != 0 {
            true => (pin % 32) * 2 + pin / 32,
            false => pin,
        };
        let (mux, offset) = (usize::from(r.mux), usize::from(r.offset));
        let row = if r.reversed { ROWS + mux - 1 - com } else { com } + offset;
        let row = row % ROWS;
        if row >= mux {
            return None;
        }
        let row = (row + usize::from(r.start_line)) % ROWS;
        let (top, area) = (usize::from(r.area.0), usize::from(r.area.1));
        if steps == 0 || r.scroll.rows == 0 || row < top || row >= top + area {
            return Some(row);
        }
        let by = (steps % area as u64) as usize * usize::from(r.scroll.rows);
        Some((top + (row - top + by) % area) % ROWS)
    }

    /// The dots lit at `time`, as the panel is looked at with its pins at the top:
    /// eight lines of 128 bytes, each byte eight dots down with the top one as bit 0.
    pub fn pixels(&self, time: f64) -> Pixels {
        let mut out = [0; BYTES];
        let look = self.look(time);
        if !look.lit {
            return out;
        }
        let r = &self.registers;
        for y in 0..ROWS {
            let Some(row) = self.ram_row(y, look.steps) else { continue };
            let page = row / 8;
            for x in 0..COLUMNS {
                // SEG127 is the left one.
                let segment = self.scrolled(page, COLUMNS - 1 - x, look.steps);
                let set = self.ram[page * COLUMNS + segment] >> (row % 8) & 1 != 0;
                if r.all_on || set != r.inverse {
                    out[y / 8 * COLUMNS + x] |= 1 << (y % 8);
                }
            }
        }
        out
    }

    /// What it draws from its supply at `time`, in amps.
    pub fn draws(&self, time: f64) -> f64 {
        if !self.powered || !self.registers.on {
            return ASLEEP;
        }
        if !self.look(time).lit {
            return LOGIC;
        }
        let lit: u32 = self.pixels(time).iter().map(|byte| byte.count_ones()).sum();
        current(f64::from(lit) / (COLUMNS * ROWS) as f64, self.registers.contrast)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::avr::asm;
    use crate::digital::Logic;
    use crate::i2c::{Bus, Target, find_oled};
    use crate::netlist::Netlist;
    use crate::solver::{Simulator, TransientConfig, TransientResult};

    /// What Adafruit's `begin()` sends to a 128×64 module with the pump, each `ssd1306_command1`
    /// a transfer of its own as the library has it, and the lists one transfer each.
    const BEGIN: [&[u8]; 15] = [
        &[0xAE, 0xD5, 0x80, 0xA8],
        &[63],
        &[0xD3, 0x00, 0x40, 0x8D],
        &[0x14],
        &[0x20, 0x00, 0xA1, 0xC8],
        &[0xDA],
        &[0x12],
        &[0x81],
        &[0xCF],
        &[0xD9],
        &[0xF1],
        &[0xDB, 0x40, 0xA4, 0xA6, 0x2E, 0xAF],
        &[0x22, 0, 0xFF, 0x21],
        &[0],
        &[127],
    ];

    fn send(oled: &mut Ssd1306, control: u8, bytes: &[u8], time: f64) {
        oled.start();
        assert!(oled.write(control, time));
        for &byte in bytes {
            assert!(oled.write(byte, time));
        }
    }

    fn commands(oled: &mut Ssd1306, bytes: &[u8]) {
        send(oled, 0x00, bytes, 0.0);
    }

    fn begun() -> Ssd1306 {
        let mut oled = Ssd1306::new("U2", 0x3C);
        for list in BEGIN {
            commands(&mut oled, list);
        }
        oled
    }

    /// A time by when a display switched on at zero is lit.
    const LATER: f64 = 0.2;

    fn dots(oled: &Ssd1306, time: f64) -> Vec<(usize, usize)> {
        let pixels = oled.pixels(time);
        (0..ROWS)
            .flat_map(|y| (0..COLUMNS).map(move |x| (x, y)))
            .filter(|(x, y)| pixels[y / 8 * COLUMNS + x] >> (y % 8) & 1 != 0)
            .collect()
    }

    /// The library's picture, sent 31 bytes a transfer as the 32 byte buffer of `Wire` has
    /// it, is upright: its first byte is at the top left, its lowest bit the highest dot.
    #[test]
    fn the_librarys_picture_is_upright() {
        let mut oled = begun();
        let mut picture = [0u8; BYTES];
        picture[0] = 0x01;
        picture[127] = 0x02;
        picture[7 * 128] = 0x80;
        picture[BYTES - 1] = 0xC0;
        for part in picture.chunks(31) {
            send(&mut oled, 0x40, part, 0.0);
        }
        assert_eq!(dots(&oled, LATER), [(0, 0), (127, 1), (127, 62), (0, 63), (127, 63)]);
        assert_eq!(oled.unknown(), 0);
        // Sent again it is the same picture, for whoever has one already.
        let look = oled.look(LATER);
        BEGIN[12..].iter().for_each(|list| commands(&mut oled, list));
        send(&mut oled, 0x40, &picture, 0.0);
        assert_eq!(oled.look(LATER), look);
        // And the pointer is back at the first byte.
        send(&mut oled, 0x40, &[0x03], 0.0);
        assert_eq!(dots(&oled, LATER)[..3], [(0, 0), (0, 1), (127, 1)]);
    }

    /// Tables 10-1 and 10-2 of the datasheet: the RAM row on a COM, by the multiplex
    /// ratio, the scan direction, the offset and the start line.
    #[test]
    fn the_rows_are_where_the_tables_have_them() {
        type Case = (u8, u8, u8, u8, &'static [(usize, Option<usize>)]);
        let cases: [Case; 13] = [
            (64, 0xC0, 0, 0, &[(0, Some(0)), (63, Some(63))]),
            (64, 0xC0, 8, 0, &[(0, Some(8)), (55, Some(63)), (56, Some(0)), (63, Some(7))]),
            (64, 0xC0, 0, 8, &[(0, Some(8)), (55, Some(63)), (56, Some(0)), (63, Some(7))]),
            (56, 0xC0, 0, 0, &[(0, Some(0)), (55, Some(55)), (56, None), (63, None)]),
            (
                56,
                0xC0,
                8,
                0,
                &[(0, Some(8)), (47, Some(55)), (48, None), (55, None), (56, Some(0))],
            ),
            (56, 0xC0, 0, 8, &[(0, Some(8)), (55, Some(63)), (56, None)]),
            (64, 0xC8, 0, 0, &[(0, Some(63)), (63, Some(0))]),
            (64, 0xC8, 8, 0, &[(0, Some(7)), (7, Some(0)), (8, Some(63)), (63, Some(8))]),
            (64, 0xC8, 0, 8, &[(0, Some(7)), (7, Some(0)), (8, Some(63)), (63, Some(8))]),
            (48, 0xC8, 0, 0, &[(0, Some(47)), (47, Some(0)), (48, None)]),
            (48, 0xC8, 8, 0, &[(0, None), (7, None), (8, Some(47)), (55, Some(0)), (56, None)]),
            (48, 0xC8, 0, 8, &[(0, Some(55)), (47, Some(8)), (48, None)]),
            (48, 0xC8, 8, 16, &[(7, None), (8, Some(63)), (55, Some(16)), (56, None)]),
        ];
        for (mux, direction, offset, start, rows) in cases {
            let mut oled = begun();
            commands(&mut oled, &[0xA8, mux - 1, direction, 0xD3, offset, 0x40 | start]);
            for &(com, row) in rows {
                // With the pins as the panel is wired, a COM is a row from the bottom.
                assert_eq!(
                    oled.ram_row(63 - com, 0),
                    row,
                    "{mux} {direction:x} {offset} {start}: COM{com}"
                );
            }
        }
    }

    /// Table 10-3: the row on the first and the last pin of each side, by DAh and the scan.
    #[test]
    fn the_pins_carry_the_rows_the_table_gives_them() {
        // COM0, COM31, COM32 and COM63.
        let cases = [
            (0x02, 0xC0, [0, 31, 32, 63]),
            (0x22, 0xC0, [32, 63, 0, 31]),
            (0x02, 0xC8, [63, 32, 31, 0]),
            (0x22, 0xC8, [31, 0, 63, 32]),
            (0x12, 0xC0, [0, 62, 1, 63]),
            (0x32, 0xC0, [1, 63, 0, 62]),
            (0x12, 0xC8, [63, 1, 62, 0]),
            (0x32, 0xC8, [62, 0, 63, 1]),
        ];
        for (pins, direction, rows) in cases {
            let mut oled = begun();
            commands(&mut oled, &[0xDA, pins, direction]);
            // Where the panel has the row it takes from each pin, from its bottom.
            for (up, row) in [0, 62, 1, 63].into_iter().zip(rows) {
                assert_eq!(oled.ram_row(63 - up, 0), Some(row), "{pins:x} {direction:x}: {up}");
            }
        }
    }

    /// Figure 10-5: a window of columns 2 to 125 and pages 1 to 6, and round again.
    #[test]
    fn a_window_is_filled_along_its_rows_or_down_its_columns() {
        for (mode, second, last_of_first_line) in [(0u8, (3, 1), 124), (1, (2, 2), 6)] {
            let mut oled = begun();
            commands(&mut oled, &[0x20, mode, 0x21, 2, 125, 0x22, 1, 6]);
            assert_eq!((oled.registers.column, oled.registers.page), (2, 1));
            send(&mut oled, 0x40, &[0xFF], 0.0);
            assert_eq!((oled.registers.column, oled.registers.page), second);
            send(&mut oled, 0x40, &vec![0xFF; last_of_first_line - 1], 0.0);
            let next = if mode == 0 { (2, 2) } else { (3, 1) };
            assert_eq!((oled.registers.column, oled.registers.page), next);
            send(&mut oled, 0x40, &vec![0xFF; 124 * 6 - last_of_first_line], 0.0);
            assert_eq!((oled.registers.column, oled.registers.page), (2, 1), "round again");
            let lit = dots(&oled, LATER);
            assert_eq!(lit.len(), 124 * 48);
            assert!(lit.iter().all(|&(x, y)| (2..=125).contains(&x) && (8..56).contains(&y)));
        }
    }

    /// Figure 10-2: page B2h, columns 03h and 10h, and the pointer that stays on its page.
    #[test]
    fn page_addressing_stays_on_its_page() {
        let mut oled = begun();
        commands(&mut oled, &[0x20, 0x02, 0xB2, 0x03, 0x10]);
        send(&mut oled, 0x40, &[0x01], 0.0);
        assert_eq!(dots(&oled, LATER), [(3, 16)]);
        commands(&mut oled, &[0x0F, 0x17]);
        send(&mut oled, 0x40, &[0x01, 0x01], 0.0);
        assert_eq!(dots(&oled, LATER), [(0, 16), (3, 16), (127, 16)]);
        // The window is for the other two ways.
        commands(&mut oled, &[0x21, 10, 20, 0x22, 5, 6]);
        assert_eq!((oled.registers.column, oled.registers.page), (1, 2));
    }

    #[test]
    fn a_control_byte_can_go_before_each_byte() {
        let mut oled = begun();
        oled.start();
        for byte in [0x80, 0x81, 0x80, 0x20, 0xC0, 0x01, 0x80, 0xA7, 0x40, 0x02, 0x03] {
            assert!(oled.write(byte, 0.0));
        }
        assert_eq!(oled.contrast(), 0x20);
        assert_eq!(oled.ram[127 - 2..], [vec![3, 2, 1], vec![0; BYTES - 128]].concat());
        assert_eq!(dots(&oled, LATER).len(), 8192 - 4, "inverse");
    }

    #[test]
    fn it_is_dark_without_the_display_the_pump_and_the_time() {
        let mut oled = begun();
        commands(&mut oled, &[0xA5]);
        assert_eq!(dots(&oled, 0.099).len(), 0);
        assert_eq!(dots(&oled, 0.101).len(), 8192, "every dot, whatever is in the RAM");
        assert_eq!(oled.draws(0.05), LOGIC);
        assert_eq!(oled.read(), 0);
        send(&mut oled, 0x00, &[0x8D, 0x10], 0.3);
        assert_eq!((dots(&oled, 1.0).len(), oled.draws(1.0)), (0, LOGIC));
        send(&mut oled, 0x00, &[0x8D, 0x14], 1.0);
        assert_eq!((dots(&oled, 1.09).len(), dots(&oled, 1.11).len()), (0, 8192));
        send(&mut oled, 0x00, &[0xAE], 2.0);
        assert_eq!((dots(&oled, 3.0).len(), oled.draws(3.0)), (0, ASLEEP));
        assert_eq!(oled.read(), 0x40);
    }

    /// Out of its reset: off, and with column 0 on the other side and row 0 at the bottom.
    #[test]
    fn without_the_librarys_remap_the_picture_is_upside_down() {
        let mut oled = Ssd1306::new("U2", 0x3C);
        commands(&mut oled, &[0x8D, 0x14, 0xAF]);
        send(&mut oled, 0x40, &[0x01], 0.0);
        assert_eq!(dots(&oled, LATER), [(127, 63)]);
        // The column remap is for what is written after it, the scan is for what is there.
        commands(&mut oled, &[0xA1, 0xC8]);
        assert_eq!(dots(&oled, LATER), [(127, 0)]);
    }

    #[test]
    fn what_it_draws_is_the_panels_figures() {
        assert_eq!(current(0.0, RATED_CONTRAST), BLANK);
        assert!((current(0.5, RATED_CONTRAST) - LOGIC - HALF_LIT).abs() < 1e-12);
        assert!((current(1.0, RATED_CONTRAST) - LOGIC - ALL_LIT).abs() < 1e-12);
        // The most the sheet gives, 28.9 mA, is not passed at the highest contrast.
        assert!(current(1.0, 0xFF) > ALL_LIT && current(1.0, 0xFF) < 28.9e-3);
        assert!(current(1.0, 0) > BLANK && current(1.0, 0) < HALF_LIT);
        let mut oled = begun();
        send(&mut oled, 0x40, &[0xFF; BYTES / 2], 0.0);
        assert!((oled.draws(LATER) - LOGIC - HALF_LIT).abs() < 1e-12);
    }

    /// 370 kHz over 1 × 66 × 64, with the 1 and 15 clocks of pre-charge the library sets:
    /// 87.6 frames a second, and a step of the scroll each 5 of them.
    #[test]
    fn a_scroll_goes_round_at_the_displays_own_pace() {
        let mut oled = begun();
        let frame = 66.0 * 64.0 / 370e3;
        assert!((oled.frame() - frame).abs() < 1e-12);
        send(&mut oled, 0x40, &[0x01], 0.0);
        send(&mut oled, 0x40, &[0x01; 128], 0.0);
        // Right, page 0 alone, from 1 s on.
        send(&mut oled, 0x00, &[0x26, 0, 0, 0, 0, 0, 0xFF, 0x2F], 1.0);
        let row =
            |oled: &Ssd1306, time: f64| dots(oled, time).iter().filter(|(_, y)| *y == 0).count();
        assert_eq!(row(&oled, 1.0), 128);
        // One dark column, to see it move.
        send(&mut oled, 0x00, &[0x2E, 0x21, 5, 5, 0x22, 0, 0], 1.0);
        send(&mut oled, 0x40, &[0x00], 1.0);
        send(&mut oled, 0x00, &[0x2F], 1.0);
        let dark = |oled: &Ssd1306, time: f64| {
            let lit = dots(oled, time);
            (0..128).find(|x| !lit.contains(&(*x, 0))).unwrap()
        };
        assert_eq!(dark(&oled, 1.0 + 4.9 * frame), 5);
        assert_eq!(dark(&oled, 1.0 + 5.1 * frame), 6);
        assert_eq!(dark(&oled, 1.0 + 615.5 * frame), 0);
        assert_ne!(oled.look(1.0), oled.look(1.0 + 5.1 * frame));
        // It stays where it was stopped, and left is the other way.
        let stop = 1.0 + 10.1 * frame;
        send(&mut oled, 0x00, &[0x2E], stop);
        assert_eq!(dark(&oled, stop + 1.0), 7);
        send(&mut oled, 0x00, &[0x27, 0, 0, 7, 0, 0, 0xFF, 0x2F], stop);
        assert_eq!(dark(&oled, stop + 6.1 * frame), 4, "every two frames");
        assert_eq!(oled.unknown(), 0);
    }

    #[test]
    fn a_diagonal_scroll_moves_the_rows_of_its_area_too() {
        let mut oled = begun();
        send(&mut oled, 0x40, &[0x01], 0.0);
        // The first dot is in the area of 16 rows at the top, and goes round in it, up a row a step.
        commands(&mut oled, &[0xA3, 0, 16, 0x29, 0, 0, 7, 7, 1]);
        send(&mut oled, 0x00, &[0x2F], 1.0);
        let step = 2.0 * oled.frame();
        assert_eq!(dots(&oled, 1.0 + 1.1 * step), [(1, 15)]);
        assert_eq!(dots(&oled, 1.0 + 3.1 * step), [(3, 13)]);
        // Also after more steps than the panel has rows: 70 are 22 round an area of 48.
        commands(&mut oled, &[0x2E, 0xA3, 0, 48, 0x29, 0, 0, 7, 7, 1]);
        let (from, _) = dots(&oled, 2.0)[0];
        send(&mut oled, 0x00, &[0x2F], 2.0);
        assert_eq!(dots(&oled, 2.0 + 70.1 * step), [((from + 70) % 128, 48 - 22)]);
    }

    #[test]
    fn without_a_supply_it_answers_nothing_and_forgets() {
        let mut oled = begun();
        send(&mut oled, 0x40, &[0xFF; BYTES], 0.0);
        oled.set_power(false);
        assert!(!oled.write(0x00, 1.0));
        oled.set_power(true);
        assert_eq!((oled.on(), oled.contrast()), (false, 0x7F));
        commands(&mut oled, &[0x8D, 0x14, 0xAF]);
        assert_eq!(dots(&oled, LATER).len(), 0);
    }

    /// A module on a supply `volts` as points of time, with the lines as `lines` has them,
    /// and a program that switches it on with every dot lit. PB0 goes high if the last byte
    /// was acknowledged.
    fn on_a_wire(
        volts: &str,
        lines: &str,
        port_pull_ups: bool,
        stop: f64,
    ) -> (End, TransientResult) {
        then(volts, lines, port_pull_ups, stop, &[asm::rjmp(-1)])
    }

    /// The same, with what the program does after that.
    fn then(
        volts: &str,
        lines: &str,
        port_pull_ups: bool,
        stop: f64,
        end: &[u16],
    ) -> (End, TransientResult) {
        let bytes = [0x78, 0x00, 0x8D, 0x14, 0xA5, 0xAF];
        let wait = [asm::lds(16, 0xBC)[0], 0x00BC, asm::sbrs(16, 7), asm::rjmp(-4)];
        let mut program = vec![asm::sbi(4, 0)];
        if port_pull_ups {
            program.extend([asm::sbi(8, 4), asm::sbi(8, 5)]);
        }
        program.extend([asm::ldi(16, 72), asm::sts(0xB8, 16)[0], 0x00B8]);
        program.extend([asm::ldi(16, 0xA4), asm::sts(0xBC, 16)[0], 0x00BC]);
        program.extend(wait);
        for byte in bytes {
            program.extend([asm::ldi(16, byte), asm::sts(0xBB, 16)[0], 0x00BB]);
            program.extend([asm::ldi(16, 0x84), asm::sts(0xBC, 16)[0], 0x00BC]);
            program.extend(wait);
        }
        // TWSR is 0x28 after an acknowledged byte, 0x30 after one that was not.
        program.extend([asm::lds(20, 0xB9)[0], 0x00B9, asm::sbrc(20, 3), asm::sbi(5, 0)]);
        program.extend(end);
        let mut hex = String::new();
        for (i, words) in program.chunks(8).enumerate() {
            let mut record = vec![2 * words.len() as u8, 0, 16 * i as u8, 0];
            record.extend(words.iter().flat_map(|w| w.to_le_bytes()));
            let sum = record.iter().fold(0u8, |a, b| a.wrapping_add(*b));
            record.push(sum.wrapping_neg());
            hex += ":";
            record.iter().for_each(|b| hex += &format!("{b:02X}"));
            hex += "\\n";
        }
        hex += ":00000001FF\\n";
        let level = |name: &str, net: &str, high: f64| {
            format!(
                r#"{{"direction":"to_digital","name":"{name}","node":"vdd","net":"{net}","family":
                {{"v_low":0,"v_high":5,"v_il":{},"v_ih":{high},"r_out":50,"rise":1e-8,"fall":1e-8}}}}"#,
                high - 0.05
            )
        };
        let json = format!(
            r#"{{"components":[
            {{"type":"voltage_source","name":"VS","plus":"vdd","minus":"gnd","waveform":{volts}}},
            {{"type":"supply_current","name":"U2","plus":"vdd","minus":"gnd","current":0.000015}}{lines}],
           "devices":[
            {{"type":"mcu","name":"U1","firmware":"{hex}","wake":"wake","pins":{{"PB0":{{"output":"ok"}},
             "PC4":{{"input":"sda_in","output":"sda_out"}},"PC5":{{"input":"scl_in","output":"scl_out"}}}}}},
            {{"type":"i2c_oled","name":"U2:oled","address":60,"sda":"sda_in","scl":"scl_in",
             "enough":"enough","over":"over","draws":"U2"}}],
           "bridges":[{},{}{}]}}"#,
            level("E", "enough", 3.2),
            level("O", "over", 5.5),
            if lines.is_empty() {
                ""
            } else {
                r#",{"direction":"to_digital","name":"D","node":"sda","net":"sda_in"},
                   {"direction":"to_digital","name":"C","node":"scl","net":"scl_in"}"#
            }
        );
        let netlist: Netlist = serde_json::from_str(&json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        let run = Simulator::default().transient(&mut circuit, TransientConfig::new(stop)).unwrap();
        let (oled, time) = find_oled(&circuit.digital, "U2:oled", stop).unwrap();
        let ok = run.net_names.iter().position(|n| n == "ok").unwrap();
        let acknowledged = run.digital[ok].last().unwrap().1 == Logic::High;
        (End { oled: oled.clone(), time, acknowledged }, run)
    }

    struct End {
        oled: Ssd1306,
        time: f64,
        acknowledged: bool,
    }

    const PULL_UPS: &str = r#",{"type":"resistor","name":"R1","a":"vdd","b":"sda","resistance":4700},
        {"type":"resistor","name":"R2","a":"vdd","b":"scl","resistance":4700}"#;
    const FIVE: &str = r#"{"type":"dc","value":5}"#;

    #[test]
    fn it_answers_with_a_supply_and_lines_that_are_held_high() {
        let dc = |volts: f64| format!(r#"{{"type":"dc","value":{volts}}}"#);
        let to_ground = PULL_UPS.replace(r#""a":"vdd","b":"sda""#, r#""a":"gnd","b":"sda""#);
        for (volts, lines, port, answers) in [
            (5.0, PULL_UPS, false, true),
            (3.3, PULL_UPS, false, true),
            (3.0, PULL_UPS, false, false),
            (6.0, PULL_UPS, false, false),
            (5.0, "", false, false),
            (5.0, "", true, true),
            (5.0, &to_ground, true, false),
        ] {
            let (end, _) = on_a_wire(&dc(volts), lines, port, 2e-3);
            assert_eq!(
                (end.acknowledged, end.oled.on()),
                (answers, answers),
                "{volts} {lines} {port}"
            );
        }
    }

    #[test]
    fn its_supply_current_follows_the_light_and_the_supply() {
        // The supply goes at 200 ms and is back at 220 ms: nobody switches it on again.
        let volts = r#"{"type":"pwl","points":[[0,5],[0.2,5],[0.201,0],[0.22,0],[0.221,5]]}"#;
        let (end, run) = on_a_wire(volts, PULL_UPS, false, 0.24);
        assert!((end.time - 0.24).abs() < 1.1e-3);
        assert!(end.oled.powered() && !end.oled.on());
        let amps = run.current_signal(run.element_index("U2").unwrap());
        let at = |t: f64| amps[run.time.iter().position(|&s| s >= t).unwrap()];
        let full = current(1.0, 0x7F);
        for (time, want) in
            [(50e-3, LOGIC), (90e-3, LOGIC), (0.115, full), (0.19, full), (0.235, ASLEEP)]
        {
            assert!((at(time) - want).abs() < 1e-7, "{} at {time}, not {want}", at(time));
        }
        // On a steady supply it is lit to the end.
        let (end, _) = on_a_wire(FIVE, PULL_UPS, false, 0.12);
        assert_eq!(dots(&end.oled, end.time).len(), 8192);
    }

    #[test]
    fn its_current_follows_a_program_that_sleeps_for_good() {
        let sleep = [asm::ldi(16, 1), asm::sts(0x53, 16)[0], 0x0053, asm::sleep(), asm::rjmp(-2)];
        let amps_at = |volts: &str, time: f64| {
            let (_, run) = then(volts, PULL_UPS, false, 0.13, &sleep);
            let amps = run.current_signal(run.element_index("U2").unwrap());
            amps[run.time.iter().position(|&s| s >= time).unwrap()]
        };
        assert!((amps_at(FIVE, 0.09) - LOGIC).abs() < 1e-7);
        assert!((amps_at(FIVE, 0.12) - current(1.0, 0x7F)).abs() < 1e-7);
        // Switched off before it lit: it does not light, nor draw as if it did.
        let gone = r#"{"type":"pwl","points":[[0,5],[0.05,5],[0.051,0],[0.06,0],[0.061,5]]}"#;
        assert!((amps_at(gone, 0.12) - ASLEEP).abs() < 1e-7);
    }

    #[test]
    fn a_byte_is_lost_when_the_lines_are_not_held() {
        let mut bus = Bus::new(vec![Target::Oled(begun())]);
        bus.start(0x3C, 0.0);
        assert!(bus.write(0x3C, 0x00, 0.0));
        bus.set_floating(true);
        assert!(!bus.write(0x3C, 0xAE, 0.0));
        assert_eq!(bus.read(0x3C, 0.0), 0xFF);
        assert!(bus.targets[0].as_oled().unwrap().on());
    }

    #[test]
    fn one_on_no_bus_has_a_supply_or_not() {
        for (volts, powered) in [("5", true), ("3", false), ("6", false)] {
            let json = format!(
                r#"{{"components":[
                {{"type":"voltage_source","name":"VS","plus":"vdd","minus":"gnd","waveform":{{"type":"dc","value":{volts}}}}},
                {{"type":"resistor","name":"R","a":"vdd","b":"gnd","resistance":1000}},
                {{"type":"supply_current","name":"U2","plus":"vdd","minus":"gnd","current":0.000015}}],
               "devices":[{{"type":"i2c_oled","name":"O","address":60,"enough":"enough","over":"over","draws":"U2"}}],
               "bridges":[
                {{"direction":"to_digital","name":"E","node":"vdd","net":"enough","family":
                 {{"v_low":0,"v_high":5,"v_il":3.15,"v_ih":3.2,"r_out":50,"rise":1e-8,"fall":1e-8}}}},
                {{"direction":"to_digital","name":"X","node":"vdd","net":"over","family":
                 {{"v_low":0,"v_high":5,"v_il":5.5,"v_ih":5.55,"r_out":50,"rise":1e-8,"fall":1e-8}}}}]}}"#
            );
            let netlist: Netlist = serde_json::from_str(&json).unwrap();
            let mut circuit = netlist.compile().unwrap();
            Simulator::default().transient(&mut circuit, TransientConfig::new(1e-3)).unwrap();
            let (oled, _) = find_oled(&circuit.digital, "O", 1e-3).unwrap();
            assert_eq!(oled.powered(), powered, "{volts} V");
        }
    }
}
