//! The RP2040, the microcontroller on a Raspberry Pi Pico, so far as it is
//! simulated: a Cortex-M0+ core, the flash and the SRAM. No circuit holds one
//! yet.

#[cfg(test)]
mod asm;
mod cpu;
mod memory;
#[cfg(test)]
mod tests;

pub use cpu::{Cpu, ENTRY_CYCLES, LR, PC, SP, Trap};
pub use memory::{Bus, BusFault, FLASH_BASE, FLASH_SIZE, Memory, SRAM_BASE, SRAM_SIZE};
