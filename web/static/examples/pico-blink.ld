/* The program starts 0x100 into the flash, after where a boot stage goes. */
SECTIONS {
  . = 0x10000100;
  .text : { KEEP(*(.vectors)) *(.text*) *(.rodata*) }
  . = 0x20000000;
  .bss : { *(.data*) *(.bss*) *(COMMON) }
  /DISCARD/ : { *(.ARM.exidx*) }
}
