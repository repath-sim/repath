#!/bin/sh
# Rebuild the two images the tests run, with any clang that targets Arm and its
# lld and llvm-objcopy: CLANG_BIN=/path/to/bin sh build.sh
set -e
cd "$(dirname "$0")"
bin=${CLANG_BIN:+$CLANG_BIN/}
for name in blink compute; do
	"${bin}clang" --target=thumbv6m-none-eabi -mcpu=cortex-m0plus -mfloat-abi=soft \
		-ffreestanding -fno-builtin -Os -c "$name.c" -o "$name.o"
	"${bin}ld.lld" -T link.ld --entry=reset "$name.o" -o "$name.elf"
	"${bin}llvm-objcopy" -O binary "$name.elf" "$name.bin"
	rm "$name.o" "$name.elf"
done
