//! An ATtiny85's Universal Serial Interface (Atmel-2586, chapter 15): a shift
//! register and a counter of four bits, clocked by software or by USCK, with
//! what two-wire mode needs to find a START and to hold SCL.
//!
//! It moves no pin by itself: the machine asks it what it puts on DO, or on SDA
//! and SCL, and tells it the edges of the pins.
//!
//! Not modelled: the clock from Timer0's compare match, which the device is
//! told and says.

// USICR's.
pub const USISIE: u8 = 1 << 7;
pub const USIOIE: u8 = 1 << 6;
const USIWM1: u8 = 1 << 5;
const USIWM0: u8 = 1 << 4;
const USICS1: u8 = 1 << 3;
const USICS0: u8 = 1 << 2;
pub const USICLK: u8 = 1 << 1;
pub const USITC: u8 = 1 << 0;

// USISR's.
pub const USISIF: u8 = 1 << 7;
pub const USIOIF: u8 = 1 << 6;
pub const USIPF: u8 = 1 << 5;
const USIDC: u8 = 1 << 4;

#[derive(Debug, Clone, Default)]
pub struct Usi {
    pub data: u8,
    pub buffer: u8,
    control: u8,
    /// USISIF, USIOIF and USIPF.
    flags: u8,
    count: u8,
    /// The output latch: what DO or SDA carries while it is closed.
    latch: bool,
    /// SCL as the pin last read.
    clock: bool,
    /// A START was seen and SCL has been low since: the detector holds it.
    held: bool,
    /// A USITC to be counted once the edge it makes has shifted the data in.
    strobed: bool,
}

/// What a write to USICR asks of the pins.
#[derive(Debug, Clone, Copy, Default)]
pub struct Strobe {
    /// USITC: PORTB2 is to be toggled.
    pub toggle: bool,
    /// The clock is Timer0's compare match, which is not simulated.
    pub timer_clock: bool,
}

impl Usi {
    pub fn two_wire(&self) -> bool {
        self.control & USIWM1 != 0
    }

    pub fn three_wire(&self) -> bool {
        self.control & (USIWM1 | USIWM0) == USIWM0
    }

    fn external(&self) -> bool {
        self.control & USICS1 != 0
    }

    /// Whether what the pins do reaches it: in a wire mode, or on their clock.
    pub fn active(&self) -> bool {
        self.two_wire() || self.three_wire() || self.external()
    }

    pub fn counter(&self) -> u8 {
        self.count
    }

    /// The bits of USICR that writing it again would not strobe with.
    pub fn stored_control(&self) -> u8 {
        if self.external() { self.control } else { self.control & !USICLK }
    }

    /// USICR, whose strobes read as zero.
    pub fn control(&self) -> u8 {
        self.control & !(USICLK | USITC)
    }

    /// `scl` and `di` are the levels on the pins, before the write moves them.
    pub fn write_control(&mut self, v: u8, scl: bool, di: bool) -> Strobe {
        self.clock = scl;
        self.control = v & !USITC;
        let timer_clock = v & (USICS1 | USICS0) == USICS0;
        // With no clock selected, USICLK is the clock.
        if v & USICLK != 0 && v & (USICS1 | USICS0) == 0 {
            self.shift(di);
            self.count_one();
        }
        let toggle = v & USITC != 0;
        // With an external one it says that USITC is what is counted.
        self.strobed = toggle && self.external() && v & USICLK != 0;
        Strobe { toggle, timer_clock }
    }

    /// USISR, `sda` being the level on the pin.
    pub fn status(&self, sda: bool) -> u8 {
        let collision = self.two_wire() && (self.data & 0x80 != 0) != sda;
        self.flags | if collision { USIDC } else { 0 } | self.count
    }

    /// A one clears a flag, and the counter takes the low bits.
    pub fn write_status(&mut self, v: u8) {
        self.flags &= !(v & (USISIF | USIOIF | USIPF));
        self.count = v & 0x0F;
        if self.flags & USISIF == 0 {
            self.held = false;
        }
    }

    fn shift(&mut self, di: bool) {
        self.latch = self.data & 0x80 != 0;
        self.data = self.data << 1 | u8::from(di);
    }

    fn count_one(&mut self) {
        self.count = (self.count + 1) & 0x0F;
        if self.count == 0 {
            self.flags |= USIOIF;
            self.buffer = self.data;
        }
    }

    /// The pins of SDA (or DI) and SCL (or USCK) read these now.
    pub fn pins(&mut self, scl: bool, sda: bool, scl_moved: bool, sda_moved: bool) {
        self.clock = scl;
        if self.two_wire() && sda_moved && !scl_moved && scl {
            self.flags |= if sda { USIPF } else { USISIF };
        }
        if !scl_moved {
            return;
        }
        // Out of two-wire mode any edge on SCK raises the start flag.
        if !self.two_wire() {
            self.flags |= USISIF;
        } else if !scl && self.flags & USISIF != 0 {
            self.held = true;
        }
        if self.external() {
            if scl != (self.control & USICS0 != 0) {
                self.shift(sda);
                // On a net, the edge of the USITC that ran the counter over
                // comes back after the count: its bit is of that transfer.
                if self.control & USICLK != 0 && self.count == 0 && self.flags & USIOIF != 0 {
                    self.buffer = self.data;
                }
            }
            // Both edges are counted, unless USITC is what is.
            if self.control & USICLK == 0 {
                self.count_one();
            }
        }
    }

    /// Count a USITC, its edge having been seen.
    pub fn settle(&mut self) {
        if std::mem::take(&mut self.strobed) {
            self.count_one();
        }
    }

    /// The bit on DO or SDA. With an external clock the latch is open for half
    /// of its cycle, the half that ends on the edge that samples.
    pub fn output(&self) -> bool {
        let open = !self.external() || self.clock == (self.control & USICS0 != 0);
        if open { self.data & 0x80 != 0 } else { self.latch }
    }

    /// Whether two-wire mode holds SCL low: after a START, and in mode 3 after
    /// the counter overflows, until the flag is cleared.
    pub fn holds_clock(&self) -> bool {
        self.held || self.control & USIWM0 != 0 && self.flags & USIOIF != 0 && !self.clock
    }

    pub fn start_interrupt(&self) -> bool {
        self.flags & USISIF != 0 && self.control & USISIE != 0
    }

    pub fn overflow_interrupt(&self) -> bool {
        self.flags & USIOIF != 0 && self.control & USIOIE != 0
    }
}
