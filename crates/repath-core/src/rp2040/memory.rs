//! The RP2040's memory as a program sees it: the flash it runs from and the
//! 264 kB of SRAM.
//!
//! The chip is copied every time the circuit lets it run ahead (see `avr`), and
//! copying 264 kB each time would cost more than running it. So the SRAM is in
//! pages that two copies share until one of them writes.

use std::sync::Arc;

/// Where the flash reads from. The three windows above it are the same flash
/// again, with the cache used differently, which makes no difference here.
pub const FLASH_BASE: u32 = 0x1000_0000;
/// The flash on a Pico.
pub const FLASH_SIZE: u32 = 2 * 1024 * 1024;
pub const SRAM_BASE: u32 = 0x2000_0000;
/// The four striped banks and the two 4 kB banks above them.
pub const SRAM_SIZE: u32 = 264 * 1024;

const PAGE: usize = 4096;
const PAGES: usize = SRAM_SIZE as usize / PAGE;

type Page = [u8; PAGE];

/// An access nothing answers to, which the core takes as a HardFault.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BusFault;

/// What a core reads and writes. Addresses are aligned to the size of the
/// access: the core has checked.
pub trait Bus {
    fn read8(&mut self, address: u32) -> Result<u8, BusFault>;
    fn read16(&mut self, address: u32) -> Result<u16, BusFault>;
    fn read32(&mut self, address: u32) -> Result<u32, BusFault>;
    fn write8(&mut self, address: u32, value: u8) -> Result<(), BusFault>;
    fn write16(&mut self, address: u32, value: u16) -> Result<(), BusFault>;
    fn write32(&mut self, address: u32, value: u32) -> Result<(), BusFault>;

    /// The instruction halfword at `address`.
    fn fetch(&mut self, address: u32) -> Result<u16, BusFault> {
        self.read16(address)
    }
}

/// Flash and SRAM. There is no boot ROM: an access to it faults.
#[derive(Clone)]
pub struct Memory {
    /// The program's image. Flash past its end reads as erased.
    flash: Arc<[u8]>,
    sram: Arc<[Arc<Page>; PAGES]>,
}

impl Memory {
    /// Flash holding `image` from its first byte, and SRAM full of zeros.
    pub fn new(image: Arc<[u8]>) -> Self {
        let zeros: Arc<Page> = Arc::new([0; PAGE]);
        Self { flash: image, sram: Arc::new(std::array::from_fn(|_| zeros.clone())) }
    }

    /// The `N` bytes at `address`, which is aligned to `N`.
    #[inline]
    fn read<const N: usize>(&self, address: u32) -> Result<[u8; N], BusFault> {
        match address >> 24 {
            0x10..=0x13 => {
                let at = (address & 0x00FF_FFFF) as usize;
                match self.flash.get(at..at + N) {
                    Some(bytes) => Ok(bytes.try_into().expect("N bytes")),
                    None if at + N <= FLASH_SIZE as usize => {
                        Ok(std::array::from_fn(|i| *self.flash.get(at + i).unwrap_or(&0xFF)))
                    }
                    None => Err(BusFault),
                }
            }
            0x20 => {
                let at = (address - SRAM_BASE) as usize;
                let page = self.sram.get(at / PAGE).ok_or(BusFault)?;
                // Aligned, so it does not cross into the next page.
                Ok(page[at % PAGE..at % PAGE + N].try_into().expect("N bytes"))
            }
            _ => Err(BusFault),
        }
    }

    #[inline]
    fn write<const N: usize>(&mut self, address: u32, bytes: [u8; N]) -> Result<(), BusFault> {
        let at = address.wrapping_sub(SRAM_BASE) as usize;
        if at >= SRAM_SIZE as usize {
            return Err(BusFault);
        }
        let page = Arc::make_mut(&mut Arc::make_mut(&mut self.sram)[at / PAGE]);
        page[at % PAGE..at % PAGE + N].copy_from_slice(&bytes);
        Ok(())
    }
}

impl Bus for Memory {
    fn read8(&mut self, address: u32) -> Result<u8, BusFault> {
        self.read::<1>(address).map(|b| b[0])
    }

    fn read16(&mut self, address: u32) -> Result<u16, BusFault> {
        self.read(address).map(u16::from_le_bytes)
    }

    fn read32(&mut self, address: u32) -> Result<u32, BusFault> {
        self.read(address).map(u32::from_le_bytes)
    }

    fn write8(&mut self, address: u32, value: u8) -> Result<(), BusFault> {
        self.write(address, [value])
    }

    fn write16(&mut self, address: u32, value: u16) -> Result<(), BusFault> {
        self.write(address, value.to_le_bytes())
    }

    fn write32(&mut self, address: u32, value: u32) -> Result<(), BusFault> {
        self.write(address, value.to_le_bytes())
    }
}

impl std::fmt::Debug for Memory {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Memory").field("flash", &self.flash.len()).finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory() -> Memory {
        Memory::new(vec![1, 2, 3, 4, 5].into())
    }

    #[test]
    fn flash_reads_little_endian_in_all_four_windows() {
        for window in [0x1000_0000, 0x1100_0000, 0x1200_0000, 0x1300_0000] {
            assert_eq!(memory().read32(window), Ok(0x0403_0201), "{window:#x}");
        }
    }

    #[test]
    fn flash_past_the_image_reads_erased_to_the_end_of_the_chip() {
        let mut memory = memory();
        assert_eq!(memory.read32(FLASH_BASE + 4), Ok(0xFFFF_FF05));
        assert_eq!(memory.read8(FLASH_BASE + FLASH_SIZE - 1), Ok(0xFF));
        assert_eq!(memory.read8(FLASH_BASE + FLASH_SIZE), Err(BusFault));
    }

    #[test]
    fn flash_and_the_rom_cannot_be_written_or_the_rom_read() {
        let mut memory = memory();
        assert_eq!(memory.write32(FLASH_BASE, 0), Err(BusFault));
        assert_eq!(memory.write8(0, 0), Err(BusFault));
        assert_eq!(memory.read32(0), Err(BusFault));
    }

    #[test]
    fn sram_holds_each_size_up_to_its_last_byte() {
        let mut memory = memory();
        memory.write32(SRAM_BASE, 0x1122_3344).unwrap();
        memory.write16(SRAM_BASE + 2, 0xAABB).unwrap();
        memory.write8(SRAM_BASE + 1, 0xCC).unwrap();
        assert_eq!(memory.read32(SRAM_BASE), Ok(0xAABB_CC44));
        let last = SRAM_BASE + SRAM_SIZE - 4;
        memory.write32(last, 7).unwrap();
        assert_eq!(memory.read32(last), Ok(7));
        assert_eq!(memory.write8(SRAM_BASE + SRAM_SIZE, 0), Err(BusFault));
        assert_eq!(memory.read8(SRAM_BASE + SRAM_SIZE), Err(BusFault));
    }

    #[test]
    fn a_copy_and_its_original_do_not_see_each_others_writes() {
        let mut original = memory();
        original.write32(SRAM_BASE, 1).unwrap();
        let mut copy = original.clone();
        // The same page, then one that neither has written yet.
        copy.write32(SRAM_BASE, 2).unwrap();
        original.write32(SRAM_BASE + 4, 3).unwrap();
        copy.write32(SRAM_BASE + 0x8000, 4).unwrap();
        assert_eq!(original.read32(SRAM_BASE), Ok(1));
        assert_eq!(copy.read32(SRAM_BASE), Ok(2));
        assert_eq!(copy.read32(SRAM_BASE + 4), Ok(0));
        assert_eq!(original.read32(SRAM_BASE + 0x8000), Ok(0));
    }

    #[test]
    fn a_copy_shares_the_pages_nobody_has_written() {
        let mut original = memory();
        original.write8(SRAM_BASE, 1).unwrap();
        let mut copy = original.clone();
        copy.write8(SRAM_BASE + 0x5000, 1).unwrap();
        let shared = (0..PAGES).filter(|&i| Arc::ptr_eq(&original.sram[i], &copy.sram[i]));
        assert_eq!(shared.count(), PAGES - 1);
    }
}
