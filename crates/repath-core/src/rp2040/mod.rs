//! The RP2040, the microcontroller on a Raspberry Pi Pico, so far as it is
//! simulated: one of its two Cortex-M0+ cores with its NVIC and SysTick, the
//! flash and SRAM, the SIO, the pins, the PWM, the ADC, the UARTs, the SPI and I2C ports, the timer, what start-up code sets up and
//! the functions a program calls in the ROM. A netlist holds one only in an engine
//! built with the `rp2040` feature.
//!
//! Not there: the second core, the USB boot loader and every peripheral not
//! named above; a program that reaches for one of those gets a HardFault. The core
//! runs at 125 MHz from reset whatever the clocks are set to, and the watchdog
//! only makes the timer's tick.

mod adc;
#[cfg(test)]
mod adc_tests;
#[cfg(test)]
mod asm;
mod chip;
mod clocks;
mod cpu;
#[cfg(feature = "rp2040")]
mod device;
#[cfg(all(test, feature = "rp2040"))]
mod device_tests;
#[cfg(test)]
mod firmware_tests;
mod gpio;
mod i2c;
#[cfg(test)]
mod i2c_tests;
mod machine;
#[cfg(test)]
mod machine_tests;
mod memory;
mod ppb;
mod pwm;
#[cfg(test)]
mod pwm_tests;
mod rom;
#[cfg(test)]
mod rom_tests;
mod sio;
mod spi;
#[cfg(test)]
mod spi_tests;
#[cfg(test)]
mod system_tests;
#[cfg(test)]
mod tests;
mod timer;
mod uart;
#[cfg(test)]
mod uart_tests;
pub mod uf2;

pub use adc::{CONVERSION, REFERENCE as ADC_REFERENCE};
pub use cpu::{Cpu, ENTRY_CYCLES, LR, PC, SP, Trap};
#[cfg(feature = "rp2040")]
pub use device::{FIRST_ANALOG, Pico, PinNets};
pub use gpio::{GPIOS, Pins};
pub use machine::{Fault, Machine, Stop};
pub use memory::{Bus, BusFault, FLASH_BASE, FLASH_SIZE, Memory, SRAM_BASE, SRAM_SIZE};

/// The clock the SDK and MicroPython set.
pub const FREQUENCY: f64 = 125e6;
