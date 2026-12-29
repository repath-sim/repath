/* A Pico's flash past the second boot stage, and its SRAM. */
MEMORY {
  FLASH (rx) : ORIGIN = 0x10000100, LENGTH = 2047K
  RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 256K
}
SECTIONS {
  .text : { KEEP(*(.vectors)) *(.text*) *(.rodata*) . = ALIGN(4); } > FLASH
  .data : { data_start = .; *(.data*) . = ALIGN(4); data_end = .; } > RAM AT> FLASH
  data_load = LOADADDR(.data);
  .bss : { bss_start = .; *(.bss*) *(COMMON) . = ALIGN(4); bss_end = .; } > RAM
  /DISCARD/ : { *(.ARM.exidx*) }
}
