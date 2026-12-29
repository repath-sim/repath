//! UF2, the file a Pico is programmed with: blocks of 512 bytes, each saying
//! where its bytes of the flash go
//! (<https://github.com/microsoft/uf2>, and the RP2040 data sheet 2.8.4).

use super::memory::{FLASH_BASE, FLASH_SIZE};

const BLOCK: usize = 512;
/// The two numbers a block begins with, and the one it ends with.
const START: [u32; 2] = [0x0A32_4655, 0x9E5D_5157];
const END: u32 = 0x0AB1_6F30;
/// Flags: not for the flash, and the word at 28 names the chip.
const NOT_FLASH: u32 = 1 << 0;
const HAS_FAMILY: u32 = 1 << 13;
const RP2040: u32 = 0xE48B_FF56;

/// Whether `file` begins as a UF2 file does.
pub fn is_uf2(file: &[u8]) -> bool {
    file.starts_with(&START[0].to_le_bytes()) && file[4..].starts_with(&START[1].to_le_bytes())
}

/// The bytes of base64 text, the form a netlist gives a program in, or `None`
/// if it is not base64.
pub fn from_base64(text: &str) -> Option<Vec<u8>> {
    let digits = text.trim_end_matches('=');
    if !text.len().is_multiple_of(4) || text.len() - digits.len() > 2 {
        return None;
    }
    let mut bytes = Vec::with_capacity(digits.len() * 3 / 4);
    let (mut held, mut bits) = (0u32, 0);
    for digit in digits.bytes() {
        let value = match digit {
            b'A'..=b'Z' => digit - b'A',
            b'a'..=b'z' => digit - b'a' + 26,
            b'0'..=b'9' => digit - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        (held, bits) = (held << 6 | u32::from(value), bits + 6);
        if bits >= 8 {
            bits -= 8;
            bytes.push((held >> bits) as u8);
        }
    }
    Some(bytes)
}

/// The flash a UF2 file writes, from its start to the last byte written, with
/// 0xFF where nothing is. Blocks for other chips are passed over.
pub fn unpack(file: &[u8]) -> Result<Vec<u8>, String> {
    if file.is_empty() || !file.len().is_multiple_of(BLOCK) {
        return Err("a UF2 file is blocks of 512 bytes; this one may be cut short".into());
    }
    let mut image = Vec::new();
    for (number, block) in file.as_chunks::<BLOCK>().0.iter().enumerate() {
        let word = |at: usize| u32::from_le_bytes(std::array::from_fn(|i| block[at + i]));
        if [word(0), word(4)] != START || word(BLOCK - 4) != END {
            return Err(format!("block {number} is not a UF2 block"));
        }
        let (flags, address, size) = (word(8), word(12), word(16) as usize);
        if flags & NOT_FLASH != 0 || flags & HAS_FAMILY != 0 && word(28) != RP2040 {
            continue;
        }
        if size > BLOCK - 36 {
            return Err(format!("block {number} says it holds {size} bytes, more than fit"));
        }
        let offset = address.checked_sub(FLASH_BASE).map(|offset| offset as usize);
        let Some(offset) = offset.filter(|offset| offset + size <= FLASH_SIZE as usize) else {
            return Err(format!("block {number} writes outside the flash, at 0x{address:08X}"));
        };
        if image.len() < offset + size {
            image.resize(offset + size, 0xFF);
        }
        image[offset..offset + size].copy_from_slice(&block[32..32 + size]);
    }
    if image.is_empty() {
        return Err("it has no program for an RP2040".into());
    }
    Ok(image)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SRAM: u32 = 0x2000_0000;

    fn block(flags: u32, address: u32, family: u32, data: &[u8]) -> Vec<u8> {
        let mut block = vec![0; BLOCK];
        let header = [START[0], START[1], flags, address, data.len() as u32, 0, 1, family];
        for (word, bytes) in header.iter().zip(block.as_chunks_mut::<4>().0) {
            *bytes = word.to_le_bytes();
        }
        block[32..32 + data.len()].copy_from_slice(data);
        block[BLOCK - 4..].copy_from_slice(&END.to_le_bytes());
        block
    }

    #[test]
    fn blocks_go_where_they_say_and_those_for_other_chips_are_passed_over() {
        let file = [
            block(HAS_FAMILY, FLASH_BASE + 4, RP2040, &[5, 6]),
            block(HAS_FAMILY, FLASH_BASE, 0xE48B_FF59, &[9, 9]),
            block(NOT_FLASH, SRAM, RP2040, &[9]),
            block(0, FLASH_BASE, 0, &[1, 2]),
        ]
        .concat();
        assert!(is_uf2(&file));
        assert_eq!(unpack(&file), Ok(vec![1, 2, 0xFF, 0xFF, 5, 6]));
    }

    #[test]
    fn base64_is_read_and_what_is_not_is_refused() {
        assert_eq!(from_base64(""), Some(vec![]));
        for (text, bytes) in [("AQ==", &[1][..]), ("AQI=", &[1, 2]), ("+/8A", &[251, 255, 0])] {
            assert_eq!(from_base64(text).as_deref(), Some(bytes), "{text}");
        }
        for wrong in ["AQ=", "A===", "AQ!=", "AQ=A"] {
            assert_eq!(from_base64(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn what_cannot_be_loaded_says_why() {
        let good = block(0, FLASH_BASE, 0, &[1]);
        let why = |file: &[u8]| unpack(file).unwrap_err();
        assert!(why(&good[..100]).contains("cut short"));
        let mut broken = good.clone();
        broken[BLOCK - 1] = 0;
        assert_eq!(why(&[good, broken].concat()), "block 1 is not a UF2 block");
        assert!(why(&block(0, SRAM, 0, &[1])).contains("outside the flash, at 0x20000000"));
        let end = FLASH_BASE + FLASH_SIZE - 1;
        assert!(why(&block(0, end, 0, &[1, 2])).contains("outside the flash"));
        assert!(why(&block(HAS_FAMILY, FLASH_BASE, 1, &[1])).contains("no program"));
        assert!(!is_uf2(&[0; 8]));
    }
}
