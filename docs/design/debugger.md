# A debugger for the sketch

**Status: built, as described here.** What was left out is under Non-goals and
[Limits](#limits). Claims about the
compiler's output were read off programs built by the toolchain the site serves
(avr-toolchain-wasm 1.1.0, GCC 7.3.0) and checked with `avr-objdump` and
`avr-readelf` from the Arduino IDE.

## Why

A sketch that does the wrong thing is found today with `Serial.println`, which
changes the timing of the program it is looking at and needs a new compile for
every question. A simulator can do what a board cannot: stop the program *and
the circuit around it* at one instant, and look at both.

## Goals

- Breakpoints on lines, pause, continue, step over, into and out, the current
  line, the variables, the call stack.
- A stop is a stop of the whole circuit, at one simulated instant.
- A run that was stopped gives the same results as one that was not.
- A run with no breakpoints costs what it cost before.
- Never a wrong value. A value that is not there says so.

## Non-goals

- Changing a variable or the program counter. It would make the run a different
  one.
- Stepping through the Arduino core, libraries or instructions. The core is
  walked over like an instruction: the sketch is what is being debugged.
- Going back in time.
- The embed, the command line and the MCP server.

## The compiler already says everything

The build is what arduino-cli does, and that passes `-g` to every step. The ELF
is linked with DWARF in it, `avr-objcopy` makes the `.hex` out of it, and it is
then dropped: `buildSketch` returns the `.hex` alone. So:

- **Nothing about the program changes.** Same commands, same flash, byte for
  byte: the debugger reads a file that was made anyway. `-Os` stays, because
  another level would be another program, with other timing and another size.
- **Nothing in the toolchain changes.** The worker hands `buildSketch` a
  toolchain whose `run` notes the ELF that `avr-objcopy` is given.
- There is no `objdump` or `readelf` in the package, so repath reads DWARF
  itself: `.debug_info`, `.debug_abbrev`, `.debug_line`, `.debug_loc`,
  `.debug_ranges`, `.debug_frame`, `.debug_str`. Version 2 to 4, one compiler.

The ELF is kept in the tab, beside the program it was made with, and is not
saved: it is thirty times the size of a sketch, and a Compile brings it back.

## From a line to addresses

At `-Os` with link-time optimisation a small sketch is usually one function:
`setup`, `loop` and what they call are all inlined into the core's `main`. An
address therefore belongs to a *chain* of functions, and a line number alone
says little. For every address of the program the debugger works out the chain
from the inlined-subroutine entries, and for each function of the chain that is
in the sketch, the line it is on: the line table's for the innermost, and the
line of the call for the ones around it. That is how a line such as
`int v = analogRead(A0);`, whose code is all the core's, still has addresses.

A **fragment** is a stretch of addresses on one line in one copy of a function.
The optimiser splits lines, so a line has several fragments, and a stop at each
would stop two or three times for one pass. Those a line does not need are
dropped, by walks over the function's branches:

- one that only loads a register for another, such as a constant put there once,
  before the loop the line is in;
- one that ends a line begun elsewhere: two lines that end alike share the end;
- one that every way to it, from the start of the function and from itself, goes
  through another fragment of the line.

A loop the compiler wrote out pass after pass keeps them all. Its copies are
known by their instructions, which are the same but for registers and constants.
The heading of a loop keeps the one before the loop and the one inside it.

A breakpoint is on the fragments that are left, in every copy of the function.

A line with no code, such as a comment, a brace, or an assignment that the
compiler folded into another line, takes no breakpoint. The breakpoint goes to
the next line that has code, and is shown there.

**The listing is the text that was compiled**, not the text in the editor. So an
edit cannot move the lines under a running program; the panel says that the
sketch has changed. After the next compile the breakpoints follow their lines:
the unchanged lines above and below an edit keep theirs.

A program loaded as `.hex`, or one that came with the file, has no line map, and
the panel asks for a Compile.

## A stop, and the time it is at

Three clocks run in a circuit with a chip in it. The analog solver is at a
timepoint; the digital events are run ahead of it by up to a step; and the chip
runs ahead of both, speculating up to a millisecond past the events (see
`avr/mod.rs`). A stop has to put all three on one instant without disturbing any
of them.

1. The chip's run loop checks the program counter against a set of addresses
   before each instruction. A hit ends the speculation there, as a pin change
   does, and the chip says at which cycle.
2. The digital domain is not run past that instant, exactly as it is not run past
   an instant at which the converter is owed a voltage. Every event up to it is
   applied and none after it, so other chips, clocks and shift registers stand
   at the same instant.
3. The solver returns before it takes the step that would cross it. Its state is
   left alone: the step it was about to take is taken on Continue, with the
   length it would have had. To show the circuit *at* the stop, the solution
   there is worked out on the side, from the last timepoint, as a rejected
   attempt at a step is, and thrown away. What charges a capacitance is known only
   once a step is accepted: copies of the elements accept it. A step the solver
   refuses is taken in shorter ones, on those copies. If none converges, the scope
   stays on the last timepoint, at that one's time.

The one other case is a breakpoint in an interrupt set off by an analog signal.
The solver finds the crossing in a step it has already taken, so the stop is
inside that step. The rest of the exchange with the digital side is then owed,
and is finished on Continue; the voltages shown are the two ends of the step
joined by a line. Another chip may have gone through that step already. It cannot
be taken back, and shows where it has got to, with its own time.

The page asks for a run in slices, and where they end is part of the result: a
step is never longer than what is left of one. What a stop leaves of a frame's
slices is finished before anything else on Continue.

Nothing in the run is rounded, moved or added, so the results are the same bit
for bit, and a test compares them that way. The sample shown at a stop is not
part of the record: the scope drops it when the run goes on.

A stop is the Stop of the transport: the drawing can be looked at, measured and
scrubbed, Resume goes on, and an edit puts the run away, as before.

**Cost.** One test of a pointer per instruction, which is null while a chip has
nothing to stop at. It is lost in the noise of the measurement. A second copy of
the run loop, to spare even that, was tried first: the compiler then no longer
inlined the CPU into either copy, and every run was a quarter slower.

## Stepping

A step is a set of addresses and a condition on the stack pointer, run by the
engine at full speed, then checked by the panel:

- **Over**: the first fragment of another line in this copy of the function, or
  any line of the sketch once it has returned.
- **Into**: the first fragment of another line, wherever it is.
- **Out**: the first instruction after this copy of the function.

Calls that were inlined are calls all the same. Where a line and the first line
of a function inlined into it start on one address, the stop shows the line
first, and Step into then moves into the function without running anything.

An interrupt during a step is run and not shown, unless there is a breakpoint in
it. `delay()` is stepped over like any call, at the speed of the run and no
slower than real time. Several chips: a step belongs to one chip, and all of
them move with it. The first to meet a stop ends it.

**Pause** stops at the next address with frame information, a few cycles away,
usually inside `delay()`. The line shown is the one in the sketch that is waiting.
The middle of a store of several bytes is not a place to stop. A chip that runs
no instructions, asleep or failed, has the run stopped for it after a quarter of
a second.

## Values

Each variable has a location for a range of addresses: a RAM address, registers,
a constant, or an expression. It is worked out against a copy of the chip's
registers and RAM at the stop, by the DWARF rules. In a caller's frame the
registers are the ones it will get back, from the frame information. That leaves
out two things, which are read off the instructions instead: the push in an
interrupt of the status register, and of RAMPZ on a Mega, and the way out of a
function, which is a `ret`, a `reti` or a jump to the function it calls last. An
ATmega2560 keeps three bytes of return address for each call where an ATmega328P
keeps two; the frame information says which.

A variable has a value or a reason for not having one:

| It says | When |
| --- | --- |
| optimised away | It has no location anywhere. A global removed whole is not in the debug information at all: it is found in the text of the sketch, and listed |
| not kept here | It has none at this line, or its register is lost to a call |
| no value yet | The line that gives it its first value has not run, and the location holds something else until then |
| not in memory yet | Its memory is not what the sketch says at this line |
| cannot be read | Its type is one the debugger does not show |

**The last but one is not in the debug information.** RAM is what a global's
location says for the whole program, but the optimiser keeps it in a register
through a loop, merges a write into a later line, or makes one early. So the
debugger follows the function's branches from every statement that assigns to the
variable, by the text, and from every store to its address, by the instructions.
Where a statement has been passed and its store has not, or the store has and the
statement has not, the memory is not shown. It errs on the side of not showing: a
write the two branches of an `if` share is on one line only, and until it has run
both are in doubt.

A constant in the flash (`PROGMEM`) is read from the program and not from RAM,
where the same address holds something else. A pointer kept there is shown as a
number alone: nothing says which of the two memories it is an address of.

An expression DWARF gives from the very first address of a line that assigns to
the variable is the value the line *will* give, worked out by the compiler, so it
is not shown there either.

**How that is checked.** `tests/web/debugger/values.svelte.test.ts` has a model of
five sketches, written from their text, that gives the lines in order and every
variable at each. The debugger steps through the compiled programs beside it. It
may not have a value; any value it shows has to be the model's.

Values are shown by their type: integers, `float`, `bool`, `char`, enums,
pointers, arrays and structures a level at a time.

## Conditions and counts

A breakpoint can have a condition and a hit number. The engine stops as at any
breakpoint, and the page asks the debugger whether to stay. One that is not to
stay is gone through by the same path as "continue", inside the frame, so the
results are those of a run with no stop, and a frame that runs out of time
between two of them leaves the rest of its slices for the next. A step that was
under way ended with that stop, and is sent again.

That costs a stop each time the line runs, which hands the whole chip to the
page: some 600 times slower for a line in a bare `loop()`. So a simple condition
is given to the engine the first time the page finds it false, as a comparison of
two sides, and the engine stops only where it holds (`Check` in `avr/debug.rs`).
Simple is one comparison, or one thing true or false, of numbers, pins, port
registers and variables that stay at one address: a global or a `static`, their
members and elements by a constant index. The first stop is where the names are
resolved, from the frame that is there, and it is why the page need not know the
address of a line ahead of time.

Everything else, and every hit number, stays with the page: a sum, `&&`, a local,
a timer's registers (the program reads those with side effects), and a line with
two breakpoint lines at one address. A check on a pin makes a run ahead of the
circuit depend on that pin, as a read by the program does. A step ends where it
ends whether or not a check there holds. Setting breakpoints drops the checks,
and so does a change of a condition.

A line with no condition set costs nothing more than before.

A condition that cannot be worked out stops the run and says why: it is never
taken to be false.

## Expressions

Conditions and watches are C expressions without calls, casts or assignments.
A name is looked for among the locals of the frame shown, the globals, the
registers, their bits, and the board's pins (`D13`, `A0`). The registers and
their bits are those of avr-libc's headers, and the pins those of the Arduino
core's variants. Whole numbers divide as whole numbers. They are not cut to the
width of a C type: `255 + 1` is 256.

## Watching for a change

A watch of a global variable, a pin or a port register can stop the run when it
changes. This one is in the engine, since the page cannot see between two
stops: before each instruction, while there is something watched, the bytes are
compared with what they held. With nothing watched it is the one test of
whether there are traps at all. The stop is after the instruction that made the
change, and the snapshot says which it was. Two stores to one `int` are seen as
one change: the look waits for the second.

An input from the circuit changes a watched pin while no instruction touches it,
so a run ahead of the circuit is run again when such a pin moves.

## Memory

The peripheral registers, the RAM and the EEPROM are read from the snapshot at
rest. The statics end where the linker's `.data`, `.bss` and `.noinit` do, the
heap at avr-libc's `__brkval`, and the deepest stack is the lowest byte above the
heap that is not zero, as RAM starts at zero. A zero written at the deepest end is
not counted, and bytes a freed block left behind above the heap are.

## Saving

Breakpoints, their conditions and the watches are not saved, not shared, and not
in Undo. They belong to a line map
that is not saved either, so a file could only bring back dots that do nothing
until a Compile; a shared link should not stop in the reader's hands; and the file
format stays as it is. They last as long as the tab, for each chip, whatever is
selected, across runs and compiles.

## A program without its source

A `.hex` another tool built, or one that came with a file, has no lines and no
names. It is debugged by its instructions (`bare.ts`), which is the same
debugger with an address where a line was: the breakpoints are addresses, a step
ends at whatever instruction comes next, or after the call for a step over one,
and there is nothing to say of variables, watches or the call stack.

The listing is a sweep over the flash from address zero (`disasm.ts`), so no
instruction depends on where the list is scrolled to. A word that is no
instruction of that chip is a `.dw`. A sweep can read data as the first half of
an instruction and take the word after it for the second: an address the chip
is seen at is always listed as the start of one. Its text is checked against
what `avr-objdump` says of the same words.

## Where it lives

```text
crates/repath-core   the address check, the stop, a copy of the chip's memory
web/src/lib/debugger ELF, DWARF, line map, stepping, values, disassembly, the panel
```

The panel and everything under `lib/debugger` load on demand, when somebody opens
the debugger. The app's state knows it only as an interface, so neither a first
visit nor the embed has it.

## Limits

- A store by way of a register does not say what it stores to. For an array, for
  what is in a function's frame, and for a variable whose address the sketch
  takes, any of them counts as the store looked for, so a write moved behind
  another of those would be missed. One made early is not looked for there.
- A line whose loop was written out on that line alone stops once for all its
  passes.
- The C library's assembler has no frame information. An interrupt that comes in
  the middle of it is shown without what is under it.
- Only a chip on the sheet, not one inside a block.
- `-Og` would keep more variables and lines. It is another program, larger and with
  other timing, so it would have to be a choice the user sees. It is not offered.
