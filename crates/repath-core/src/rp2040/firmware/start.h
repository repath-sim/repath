/* What every image starts with: the vector table, and the data copied to SRAM
 * and the rest of it zeroed before `main`. */
typedef unsigned int u32;
typedef unsigned short u16;

#define R(address) (*(volatile u32 *)(address))

extern u32 data_start, data_end, data_load, bss_start, bss_end;
extern const void *const vectors[48];
int main(void);

void reset(void) {
    u32 *from = &data_load;
    for (u32 *to = &data_start; to < &data_end;) *to++ = *from++;
    for (u32 *to = &bss_start; to < &bss_end;) *to++ = 0;
    main();
    for (;;) __asm__("wfi");
}

/* The ROM's lists and its lookup function are at fixed addresses. */
typedef void *(*lookup_fn)(u16 *, u32);
static inline void *rom_at(u32 at) { return (void *)(u32)*(volatile u16 *)at; }
static inline void *rom_function(char a, char b) {
    return ((lookup_fn)rom_at(0x18))(rom_at(0x14), (u32)a | (u32)b << 8);
}
static inline void *rom_data(char a, char b) {
    return ((lookup_fn)rom_at(0x18))(rom_at(0x16), (u32)a | (u32)b << 8);
}
