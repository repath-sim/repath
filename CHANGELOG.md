# What changed, and why you might care

The story of repath from the user's side, newest first. Each entry says what
you can do now that you could not before, or what stopped going wrong, and
points at the pull request that did it. The technical account — what was wrong
underneath, how it was measured, what the tests check — lives in those pull
requests; this file is the tour.

Before 30 August 2026 the project had no pull requests, only commits, so the
early entries point at those instead.

The entries are grouped by version. Versions before 0.6.0 were assigned
afterwards, to the entries by their dates; the project had no version until
then. Each group's date is the day its last entry reached `main`.

---

## Unreleased

### 2 January 2027 — A phone held sideways, and room to type

Held sideways, a phone now has its buttons in a rail at the side, and the scope or a
panel beside the drawing, from the top of the screen to the foot. Before, they took
the little height there was from one another.

With the keyboard open, the bar and the scope give their place to what you type in.

A tap on an Arduino, or another chip that runs a program, offers Code and Serial. Each
has a sheet of its own: the sketch with almost all the screen, the serial port with
the circuit still in view above it.

Back on Android closes the sheet, the list or the menu that is open, and puts down the
part in your hand. Before, it left repath.

A sketch that is stopped in the debugger is shown again when you come back to its
chip. Before, the panel stayed empty.
([#383](https://github.com/repath-sim/repath/pull/383))

### 2 January 2027 — Fewer buttons around the drawing, and a board that fits a phone

Schematic and Breadboard are now at the top, beside the name. How the drawing is
shown is behind one button over its corner: the voltage, current, values and light,
and on a breadboard 3D or flat and the camera. The button says which view is on. The
symbols and the language are in Settings. Copy embed code and Clear circuit are in
the File menu.

On a phone held upright a long breadboard stands upright too, so that it is almost
twice as large. It stays whole when the scope opens, and the buttons do not cover it.
Parts and Scope keep their names after Stop, and the name of the analysis is always
above the time.

The panels that open from a button are reached with `Tab`, and `Esc` goes back to the
button. The commands have the same names as the buttons.
([#383](https://github.com/repath-sim/repath/pull/383))

### 2 January 2027 — One place for what a run is, and a scope that fits a phone

What a run is set to is now behind one button beside Run: the analysis and its
range, the temperature, the logic family and the part tolerances, with Single and
Reset. The button says what is set. On a phone it has the clock too, and opens a
sheet with the speed and the overlays. The bar at the top is left for the document.

After Stop, the blue button is Continue, as `Space` always was; Restart is beside
it.

The tools of the scope have names, in one list called Measure: Measurements,
Cursors, Spectrum, Decoder, Math channel, XY display, Reference, Separate axes and
Export. On a phone the plot has the full width. Under it is one row with that list
and a button for each signal, which opens its gain, its position and the way to
take it off. The rows of every menu there are 44 pixels high.
([#383](https://github.com/repath-sim/repath/pull/383))

### 2 January 2027 — A phone layout for a thumb

On a phone the drawing now has most of the screen. Under it is one bar: Parts,
Scope and Run. What is in your hand has a card at the foot of the drawing: a part
to put down, the wire tool, or the selected part with its value to type over and
Rotate, Flip, Delete and Details beside it. Parts and Details are sheets that come
up from the bar; drag one up for more of it, or down to put it away. The scope
waits for the first run. What a thumb uses there is at least 44 pixels high.

A tap after a quick drag is no longer lost: Chrome took it as the one that stops a
scroll, and the button under it did nothing.

On every screen, an empty sheet offers an example or a part, in place of a warning
that it is empty. What a circuit still lacks, such as a ground, is a note over the
drawing, which no longer moves when the note comes and goes. "Running. Stop to
edit." shows when a run refuses an edit, not through the whole run.
([#380](https://github.com/repath-sim/repath/pull/380))

### 2 January 2027 — One switch between the schematic and the breadboard

**Schematic | Breadboard** is over every drawing, in the same place. One press
goes to the other and one press comes back; the key is **S**. Both are drawings
you edit, and each stays as you left it. A value, a name or a probe changed on
one is on the other when you go there. A part added, removed or wired another way
makes the other drawing again whole: Ctrl+Z takes that back. A circuit that was
running starts again there, and Undo takes you to where the edit was made. Files
keep both. Links do too, unless the other drawing makes the link too long: save a
file to send both. This takes the place of "Make a breadboard", "Open as
schematic" and the schematic of a board that could only be looked at.
([#381](https://github.com/repath-sim/repath/pull/381))

### 2 January 2027 — A drag the browser takes away does nothing

A browser can cancel a finger or a pen in the middle of a drag, for a gesture of
its own. The drawing took that for a release, and kept a move, a wire or a
selection that you did not finish. The drag is now called off and what it changed
goes back, at no cost to undo. A knob turned during a run goes back too, also with
`Esc` or a second finger.
([#379](https://github.com/repath-sim/repath/pull/379))

### 2 January 2027 — One finger moves the view, not your circuit

On a phone or a tablet, a drag that started on a part moved the part, so that
panning rearranged the circuit. One finger now drags only what is selected: tap a
part to select it, then drag it, or rest the finger on it and then drag. From
anything else the drag moves the view. A drag from a pin still draws a wire, from
nearer the pin than before. On a breadboard, a finger draws a jumper with the
jumper tool. A mouse and a pen do what they did.

A push button held with one finger during a run stayed down when a second finger
landed. It comes up now. In an embed, a finger that drags from a switch now
scrolls the page and leaves the switch; a tap throws it.
([#378](https://github.com/repath-sim/repath/pull/378))

### 29 December 2026 — Try again for every view

The XY display, the decoder, the serial plot and the panels of the pattern
generator, the curve tracer, the math channels and the cursors come when they are
first opened. One that does not come now says so and offers to try again, with no
reload; so does the scope of an embed.
([#375](https://github.com/repath-sim/repath/pull/375))

### 29 December 2026 — A parts list

**File → Parts list** says what to have on the bench to build the circuit: each
part with its value and how many, the parts inside blocks counted too. Boards,
jumper wires and test equipment are apart. **Save CSV** puts it in a
spreadsheet. `repath bom <file>` prints the same CSV, and the `read_circuit`
tool of the MCP server gives it with `bom: true`.
([#377](https://github.com/repath-sim/repath/pull/377))

### 29 December 2026 — A link and a file open with their math traces

A share link and a saved file lost the math channels and the XY display on the
way: they name the signals by part, and a part gets a new name each time it is
opened. Both now open as they were left. A link made before this still opens,
without them.
([#373](https://github.com/repath-sim/repath/pull/373))

### 29 December 2026 — The pattern generator and the curve tracer have their screens on a breadboard

On a breadboard their cases said only PATTERN and TRACER. Both now have the
screen of the symbol, in 3D and flat: the steps, the rate and the mode of the
pattern, and the curves with their scales. It is there with no run too, and
follows the settings. The curve tracer's case is as wide as the other, to make
room for it, and the name of an adapter is clear of its USB socket.
([#374](https://github.com/repath-sim/repath/pull/374))

### 29 December 2026 — The 3D board on a phone

**The 3D board no longer flashes.** When the view changed size, one frame was
shown with nothing in it. On a phone that was each time the note about the
speed of a run came or went. Now the board is drawn in the same frame, and the
note leaves the view its size.
([#368](https://github.com/repath-sim/repath/pull/368))

**A probe's flag goes through nothing.** In 3D the flag with a probe's name
could stand inside an LED or across a jumper. It now stands to the left or the
right, further up, or in front of the wires, where it touches nothing and its
name can be read: ten probes on ten pins side by side too.
([#368](https://github.com/repath-sim/repath/pull/368))

### 29 December 2026 — A decoder leaves the run as it is

To choose UART on a stopped run no longer throws the run away: where the pin has
nothing on it, the run did not record it, and the decoder says so and reads it
in the next one. To close the decoder during a run no longer cuts the lines it
had read down to their last edges. On a phone, the note that an I²C bus is not
drawn has a line of its own over the plot and hides no trace.
([#366](https://github.com/repath-sim/repath/pull/366))

### 29 December 2026 — A first board runs at real time

**Put a board on an empty sheet and it can be seen to blink.** The window of the
run was 5 ms, which plays 800 times slower than a clock, so an Uno or a Pico
looked dead. The first board or microcontroller of a drawing now gets the 4 s
window of the examples, unless you have chosen one, and one undo takes both
back. A breadboard made of a board on its own has no jumper to an empty rail,
which the board check then complained of.
([#367](https://github.com/repath-sim/repath/pull/367))

### 29 December 2026 — The page shows before the app

Until the app loads, the page shows its bars and panels where they will be, in
place of a blank screen. On a slow phone line that is after less than a second.
If the app does not load, the page says so and offers to reload, and if nothing
arrives for 30 seconds it says that it is still loading. With 3D chosen before,
the 3D board is fetched ahead, so it opens sooner; not on a connection that asks
to save data.
([#369](https://github.com/repath-sim/repath/pull/369))

### 29 December 2026 — A pin that nothing holds is said, when the program reads it

A push button from D2 to 5 V with no pull-down reads whatever it reads on a real
board. A run of an Uno, Nano, Mega or ATtiny85 now says so, names the pin and
the button, and says which way to pull. The drawing and the scope show the node
as floating instead of a voltage. ([#370](https://github.com/repath-sim/repath/pull/370),
[#376](https://github.com/repath-sim/repath/pull/376) for a Nano's A6 and A7)

### 29 December 2026 — Math traces say what they do not know

In a CSV file, a math trace or a current that comes from an I²C line is empty
over the transfers that a long window does not draw, as the voltages are.
([#371](https://github.com/repath-sim/repath/pull/371))

### 29 December 2026 — IRremote sketches

A sketch with `#include <IRremote.hpp>` now compiles: it is IRremote 4.7.1,
the library the infrared tutorials of the kits use. With an infrared receiver
and remote on the drawing, `IrReceiver` reads each key, and that a key is held,
on the Uno, the Nano and the Mega. What a sketch sends with `IrSender` flashes
its LED, but no receiver hears it.

A drawing with a breadboard supply (MB102) and no ground symbol now runs:
its minus is the 0 V, as an Arduino's GND is. It no longer says that there is
no supply.
([#372](https://github.com/repath-sim/repath/pull/372))

### 29 December 2026 — The decoder on a phone, and files that say what they do not know

On a phone, the decoder no longer squeezes the plot to nothing: the plot, what
was decoded and the signals are one under the other, each the width of the
screen. A CSV or VCD file marks an I²C line x over the transfers that a long
window does not draw, instead of saying that it stayed high, and says so. A
file written during a run no longer takes old frames from a decoder opened
later. A curve tracer's glass shows its curves out of a run, the labels of the
curves no longer print over each other, and a link or a file that leaves a
value out opens with the value a new part has.
([#363](https://github.com/repath-sim/repath/pull/363))

### 29 December 2026 — A motor driver, a continuous rotation servo and a breadboard supply

Three more parts of the kits. **Motor driver (L298N)** is the red board of the
kits: two H-bridges for two DC motors or a stepper, with the drop a real L298
has, enable jumpers that a wire to ENA or ENB takes the place of, and a 5 V
output from the motor supply. **Continuous rotation servo** turns without end:
`servo.write(90)` stops it, and the further from 90 the faster it goes, one
way or the other. **Breadboard supply (MB102)** gives each side 5 V, 3.3 V or
nothing, up to 700 mA. All three go on a breadboard.
([#365](https://github.com/repath-sim/repath/pull/365))

### 29 December 2026 — Two boards on I²C work with pull-up resistors

A board as an I²C slave stopped answering when SDA and SCL had resistors to 5 V,
the ones on an OLED module included: the master read 255 and the slave got
nothing. It now moves its data bit before it lets the clock go, as the chip does.
A master that waits for a clock that stays low now says so.
([#364](https://github.com/repath-sim/repath/pull/364))

### 29 December 2026 — A dead connection does not leave an empty panel

On a connection that is up but carries nothing, the board or a panel could stay
empty with no message. repath now gives up after 30 seconds with no data and says
so. **Try again** asks for it once more, and so does repath by itself when the
connection comes back.
([#360](https://github.com/repath-sim/repath/pull/360))

### 29 December 2026 — The Raspberry Pi Pico

**A Pico runs your own UF2.** Put one in a circuit, open the file the Pico SDK
built, and press Run: its pins drive and read the circuit, with their pulls, the
ADC, PWM, both UARTs, SPI and I²C, and UART0 is in the serial monitor. Its pins
are 3.3 V, and the editor says so before a run when the drawing puts 5 V on one,
which on the bench damages the chip. USB, the second core, PIO and DMA are not
simulated yet: a program that starts USB runs on, with no computer on the port,
and the panel says so. **Raspberry Pi Pico: blink** in the examples tries the
part with no toolchain. The engine for it is a second one, which only a circuit with a
Pico downloads.
([#355](https://github.com/repath-sim/repath/pull/355),
[#367](https://github.com/repath-sim/repath/pull/367))

### 29 December 2026 — Net labels clear of one another

Net labels on neighbouring pins no longer lie on one another. A label put down
on a pin points away from the part; turn it with R as before. Upright labels
side by side, as on the header of an Uno, are drawn narrow with the name
reading upwards. A part with its pins on the right, such as the infrared
receiver, has its name above it and not over its pins. Labels already on a
drawing are not turned. An SVG file now draws an upright label as the screen
does.
([#362](https://github.com/repath-sim/repath/pull/362))

### 29 December 2026 — An LED dimmed by PWM looks dimmed

An LED on an `analogWrite` pin showed fully lit or dark, by the instant at which
a frame ended. A dimmer did not dim, and on a slow device the LED could stay dark
for many seconds. It now shows its mean over the frame.
([#361](https://github.com/repath-sim/repath/pull/361))

### 29 December 2026 — The last drawing you open is the one that stays

A link followed while a file waits for its parts is no longer replaced by the
file. An embed that cannot get the code of a part now has a "Try again" button.
([#361](https://github.com/repath-sim/repath/pull/361))

### 29 December 2026 — Changes while a breadboard is made

A signal that you plot while "Make a breadboard" runs now stays on the board.
It was lost. A new logic family now stops the conversion. The board was made for
the old one.
([#357](https://github.com/repath-sim/repath/pull/357))

### 29 December 2026 — Two more kit examples

Two breadboard examples with their sketches: a keypad that types numbers onto
a TM1637 display, and a stepper motor that turns a quarter turn and back. They
use the Keypad, TM1637Display and Stepper libraries. A pin that a sketch
releases no longer reads 0 A for one sample while its wire is still low.
([#358](https://github.com/repath-sim/repath/pull/358))

### 29 December 2026 — Save the signals as CSV or VCD

The scope saves what it plots: "export", then CSV for a spreadsheet or VCD for
GTKWave and PulseView, and the shown span or the whole record. The names are the
ones on the scope. A file has every edge, also where a lane shows a band.
`repath run` does the same with `--csv` and `--vcd`. On a phone, the protocols
of the decoder are one selector.
([#350](https://github.com/repath-sim/repath/pull/350))

### 29 December 2026 — Run first, decode after

The decoder now reads what the run went past before you opened it. At a window
of seconds a line with fast edges is drawn as a band, and a DHT22 or a WS2812
read "Nothing decoded" after Stop. The engine now keeps the newest 60,000 of
those edges for each line, and opening the decoder puts them back.
([#359](https://github.com/repath-sim/repath/pull/359))

### 29 December 2026 — The keys of the infrared remote

The names of the remote's keys can be read with the whole breadboard in view,
flat and in 3D, and the schematic names all 21: nine had no name until one
zoomed in. In 3D the keys stand out of the case, and the one that is held goes
down and lights up: before, nothing changed on it. The receiver's lens is told
from its body, and a breadboard made from a schematic keeps the jumpers off it.
([#354](https://github.com/repath-sim/repath/pull/354))

### 29 December 2026 — "Make a breadboard" works offline

After a first visit, "Make a breadboard" no longer needs the network. If its
code does not come, you can ask again without a reload.
([#352](https://github.com/repath-sim/repath/pull/352))

### 29 December 2026 — A curve tracer

**See what a transistor does.** Put the curve tracer's C, B and E on a
transistor, a FET or a diode. It draws the family of curves, one for each base
current or gate voltage, and reads hFE, with the collector current and voltage it
was read at. It sweeps up to 12 V through 700 Ω, as a pocket analyzer does.
([#319](https://github.com/repath-sim/repath/pull/319))

### 29 December 2026 — A digital pattern generator

**Feed a chip the inputs you choose.** The pattern generator has eight data
lines and a clock. Tap the steps to draw a pattern, or type it as bytes in hex.
It plays once or in a loop, at the rate you set, and can wait for an edge on
TRG. Its lines take the levels of the drawing or of a logic family you choose.
Data changes as CLK falls, so read it as CLK rises.
([#301](https://github.com/repath-sim/repath/pull/301))

### 29 December 2026 — Keypad, Stepper and TM1637Display sketches

A sketch from a kit's tutorial for the keypad, the stepper motor or the
four-digit display now compiles: `#include <Keypad.h>`, `<Stepper.h>` and
`<TM1637Display.h>` work. They are repath's own libraries with the same names,
and they cover what those tutorials use.
([#353](https://github.com/repath-sim/repath/pull/353))

### 29 December 2026 — ULN2003 and ULN2803 circuits run faster

A drawing that steps coils or switches a relay through a ULN2003 or ULN2803 ran
at under half of real time. It is now several times faster. A channel is a
switch with a diode under its output, which drops what the data sheet says, in
place of two transistors.
([#356](https://github.com/repath-sim/repath/pull/356))

### 29 December 2026 — The infrared remote

An IR receiver and the 21-key remote of the kits. Press a key during a run and
the receiver puts out its NEC frame, with repeats while the key is held. A
sketch reads the pin itself: the IRremote library cannot be compiled here yet.
([#333](https://github.com/repath-sim/repath/pull/333))

### 29 December 2026 — The stepper motor

The 28BYJ-48 with its ULN2003 board, as in the kits. Run a sketch that steps it
and the shaft turns on the drawing and on the breadboard. As the real one, it
hums and does not turn when the steps come too fast, and the app says the rate
it got and the rates the motor can follow.
([#332](https://github.com/repath-sim/repath/pull/332))

### 29 December 2026 — The TM1637 display

The four-digit display module of the kits, on CLK and DIO. Run a sketch that
uses it and the digits and the colon light on the drawing and on the
breadboard, at the brightness the program sets.
([#331](https://github.com/repath-sim/repath/pull/331))

### 29 December 2026 — The speed of a run counts slow frames

The percentage of a run that falls behind now counts the time that a page too
slow to draw lets go, below 20 frames a second. It showed 100% there. The
percentage now shows on a phone too, under the clock.
([#351](https://github.com/repath-sim/repath/pull/351))

### 29 December 2026 — Making a breadboard can be cancelled

"Make a breadboard" now shows how many parts it has placed. Cancel or Escape
stops it and leaves the drawing as it was. A change to the drawing also stops it
at once, not at the end.
([#345](https://github.com/repath-sim/repath/pull/345))

### 29 December 2026 — Less to download before the first circuit

The panel of a microcontroller, the plots of the frequency, noise and DC sweep
analyses and the spectrum now come when you want one, or just after the page
opens.
([#344](https://github.com/repath-sim/repath/pull/344))

### 29 December 2026 — An old page says that it is old

After a new version is published, a page that is still open cannot fetch what it
did not have yet. It now says "repath has a new version. Reload the page.", not
the address of a file and "404".
([#346](https://github.com/repath-sim/repath/pull/346))

### 29 December 2026 — Part names are not cut

The list of parts and the box that finds them show each name in full. A long one
takes more lines, in place of "…".
([#347](https://github.com/repath-sim/repath/pull/347))

### 29 December 2026 — Cut 1-Wire and DHT frames read right

A 1-Wire or DHT line whose record begins while it is low no longer shows a reset
or a start of many seconds, then bytes that were not sent. A ROM code that a
reset cuts short now shows as a part of a frame.
([#348](https://github.com/repath-sim/repath/pull/348))

### 29 December 2026 — A smaller first visit

The kit modules, the sensor boards and the bench instruments now come when you
want one, or just after the page opens. Until a part is in, its icon in the
list is a box with a short word.
([#337](https://github.com/repath-sim/repath/pull/337))

### 29 December 2026 — Large drawings go to a breadboard sooner

"Make a breadboard" takes about half as long for most drawings of 60 parts or
more, and the page stops for a shorter time while it works.
([#343](https://github.com/repath-sim/repath/pull/343))

### 29 December 2026 — A frequency sweep and noise read the logic's inputs

**Logic fed from the rails now counts in a frequency sweep and in noise.** An
input that comes from volts, as a leg wired to a supply or to ground, was not
read there, so a gate or a decoder drove nothing and whatever it switches was
solved as if it were not there. The inputs are read as at the start of a run,
in the app, the CLI and MCP. Logic with no resting state, as an oscillator's,
stays unread, and the sweep says so. A DC sweep still does not read them.
([#340](https://github.com/repath-sim/repath/pull/340))

### 29 December 2026 — The analyzer reads sensors, pixels and servos

**decode** now reads a part's wire as well as I²C, SPI and UART. A 1-Wire bus
gives the reset, the presence, the ROM and function commands by name, the ROM
code and the scratchpad with their CRC, and the temperature. A DHT22 or DHT11
gives the humidity, the temperature and the checksum. WS2812 pixels give each
colour with its number, and the reset. A servo gives each pulse's width and
angle. A time outside the data sheet is an error that says what was measured.
The command line and the MCP server give the same text.
([#342](https://github.com/repath-sim/repath/pull/342))

### 29 December 2026 — A sweep says when a sample did not run

**The band no longer hides what it left out.** A tolerance sweep dropped each
sample that failed and said nothing, so a band of 25 samples could hold none:
a large circuit lost every one to a full memory. Samples now run a piece at a
time, and the sweep says how many ran and why the first did not. It draws no
band from one sample. The worst case does the same with its runs.
([#336](https://github.com/repath-sim/repath/pull/336))

### 29 December 2026 — Two boards talk over I²C

**`Wire.begin(address)` now answers.** Wire two boards SDA to SDA and SCL to SCL:
one can write to the other and read from it, and the one addressed holds the
clock until its program answers. With another board on the lines, the master
takes every acknowledge and byte off the wires, and waits while the clock is
held.
With two boards, **decode** says which board each bus is on; before, it did not open.
([#312](https://github.com/repath-sim/repath/pull/312))

### 29 December 2026 — Modules and big parts laid out clear of each other

"Make a breadboard" keeps the jumpers of several modules between the modules and
the board: before, those of the first one went over its own face. A relay module
stands far enough off for its lower edge to be seen. A large capacitor no longer
lies on a resistor beside it when there are free holes. In 3D the LEDs of the
1088AS matrix light; before, only the flat view showed them.
([#338](https://github.com/repath-sim/repath/pull/338))

### 29 December 2026 — Whole names on the packages in 3D

The name printed on a chip, a regulator or a bridge rectifier had its top edge
cut off, and a thin line of another name under it. It is whole again.
([#339](https://github.com/repath-sim/repath/pull/339))

### 29 December 2026 — Gas, water and touch sensors

The MQ-2 gas board, the water level board and the TTP223 touch key. Set the
gas, the water or the finger on the part or in its settings.
([#324](https://github.com/repath-sim/repath/pull/324))

### 29 December 2026 — Nine sensor boards

Soil moisture, rain, flame, sound, Hall, reed, line, obstacle and vibration:
the boards with a comparator that come in a kit. Set what each one senses, on
the part or in its settings, and its output and its LEDs answer.
([#322](https://github.com/repath-sim/repath/pull/322))

### 29 December 2026 — A bare 8×8 LED matrix

The 1088AS of the kits: eight rows and eight columns of red LEDs with no driver,
for you to scan from an Arduino. Each LED lights by its own current, and burns
out on its own with no resistor. On a breadboard it is a board with two headers.
([#318](https://github.com/repath-sim/repath/pull/318))

### 29 December 2026 — A relay module you can wire, and plugs with room

The relay module lies on its side: its pins on the left, its contacts on the
right, as in the schematic. No jumper crosses the relay any more, so you see the
arm printed on it move, and the names of its pins can be read. The COM label on
the schematic is clear of the arm. In 3D, a transistor or an LED leans out of
the way of a plug beside it. If the 3D view does not load, choosing 3D again
asks for it again; before, only a reload did.
([#300](https://github.com/repath-sim/repath/pull/300))

### 29 December 2026 — A two-colour LED

Two legs and two colours: red with the current one way, green with it the
other, in a white lens, on the drawing and on the breadboard.
([#315](https://github.com/repath-sim/repath/pull/315))

### 29 December 2026 — An infrared LED

The TSAL6200 of remote controls: pick Infrared as an LED's colour, or search
its number. It drops 1.2 V, takes 100 mA, and shows the faint violet a camera
sees. Nothing senses its light yet.
([#314](https://github.com/repath-sim/repath/pull/314))

### 29 December 2026 — ULN2803

Eight darlington drivers in one chip, for the circuits where the seven of a
ULN2003 are one short.
([#313](https://github.com/repath-sim/repath/pull/313))

### 29 December 2026 — Darlingtons: TIP120, TIP122 and TIP127

The power transistors of motor and solenoid circuits: a gain in the
thousands, the diode across them inside, and the TO-220 on the breadboard.
([#310](https://github.com/repath-sim/repath/pull/310))

### 29 December 2026 — Optocouplers

A PC817 and a 4N35: current through the LED on one side switches the
transistor on the other, with no wire between them. Too much current burns
the LED.
([#309](https://github.com/repath-sim/repath/pull/309))

### 29 December 2026 — The bridge rectifier in one piece

A W04M or a KBP206 where there were four diodes: AC in, DC out, and on the
breadboard the round or the flat case with its legs marked.
([#308](https://github.com/repath-sim/repath/pull/308))

### 29 December 2026 — A capacitor with a plus and a minus

**The electrolytic capacitor is a part of its own.** It goes on the breadboard
as a can as large as its value and its voltage make it. Put it in the wrong way
round, or over its rating, with little to hold the current back, and it opens at
the top and says which of the two it was.
([#305](https://github.com/repath-sim/repath/pull/305))

### 29 December 2026 — Logic has its levels from the first instant

**No more glitch as a run starts.** A gate, a flip-flop or a memory had no
level for its first nanoseconds, and then could be half the supply for a
moment. That was enough to count a clock, fire a one-shot or short the output
of a 555. The logic now starts settled. A ring of inverters, or a latch that
nothing has set, starts as before. A capacitor on an output that is high from
the start now begins charged, as one on a supply does.
([#323](https://github.com/repath-sim/repath/pull/323))

### 29 December 2026 — Nothing is drawn under a drawing on its way

While a saved drawing, a link or a file is still loading its parts, the sheet
waits and says so: what you drew in that time was replaced. If the parts do not
come, **Try again** asks for them, and your saved work stays as it was.
([#330](https://github.com/repath-sim/repath/pull/330))

### 29 December 2026 — A quick second press is not lost

On the project's page, a press of S1 that came as the last one was let go was
shown as pressed and not counted, and a click on the 3D board that was over at
once did nothing. A switch worked before the run had moved, in the app or by that
page for a reader who asked for no motion, was left the wrong way round.
([#327](https://github.com/repath-sim/repath/pull/327))

### 29 December 2026 — The last change before a reload is kept

A change made just before a reload, or before the tab was closed, could be lost.
([#326](https://github.com/repath-sim/repath/pull/326))

### 29 December 2026 — A burnt LED in a tangle no longer stops the run

An LED that burned next to wires joined only by other LEDs, as in a matrix with
rows left open, could end the run with "time step became too small". The run now
goes on.

### 29 December 2026 — Monostables

**The 74123, the 4538 and the 4047**, timed by the resistor and the capacitor
you wire to them. The 4047 also runs as an oscillator.
([#317](https://github.com/repath-sim/repath/pull/317))

### 29 December 2026 — Twenty more chips

**An ALU, a small RAM and the rest of the second shelf.** The 74181 and the
74189, which homemade CPUs are built around; the 7442, 74147 and 74155
decoders and encoder; the 7492, 74160, 74162, 74190, 4022 and 4033 counters;
the 74173 and 4035 registers; the 4043 and 4044 latches; the 74241 and 4503
buffers; the 4008 adder, the 4063 comparator and the 4078 gate.
([#316](https://github.com/repath-sim/repath/pull/316))

### 29 December 2026 — A lighter first visit

The editor no longer waits for the tables of the chips before it works, only for
their names, so more chips do not make the page slower to open. The tables come
once it has started, or with a circuit that has a chip.
([#306](https://github.com/repath-sim/repath/pull/306))

### 29 December 2026 — The starter kit's LCD, and a 20×4

**Three more character displays.** The 1602 the kits come with, on its own
sixteen pins, and the 2004 both ways: on its pins and behind an I²C backpack.
Wire one as the tutorials do and `LiquidCrystal`, which the editor now compiles
with, writes to it. The voltage on VO sets how well it shows, so a screen left
with VO open is as blank as on your desk, and the backlight is the LEDs between
A and K. The editor says when VO or RW is left open.
([#302](https://github.com/repath-sim/repath/pull/302))

### 29 December 2026 — Input capture and CLKPR

**An ATmega sketch can time pulses with input capture, and any sketch can
divide its own clock.** An edge on ICPn now copies the timer into ICRn, with
the noise canceller, and CLKPR slows the chip: the timers, the serial ports and
`delay()` with it, while the watchdog and the EEPROM keep their own time. Both
were said to be missing, and are now there. CLKPR divides the clock set in the
inspector; a part set to 1 MHz is taken for a chip as bought, 8 MHz behind the
CKDIV8 fuse.
([#303](https://github.com/repath-sim/repath/pull/303))

### 29 December 2026 — Two more modes that said nothing

**An ATmega sketch that is an I²C slave, or clocks its USART, is now told.**
`Wire.begin(address)` answered no master, and a USART set to synchronous or SPI
mode sent asynchronous frames with no clock. Neither is simulated, and each now
says so.
([#294](https://github.com/repath-sim/repath/pull/294))

### 29 December 2026 — A breadboard opens at once, and offline

What draws a breadboard is now fetched while the page has nothing to do, so the
first one opens at once, in a tab that has gone offline too. It is not fetched
ahead when your browser asks to save data. If it does not come, the next time you
open a board asks for it again; before, only a reload did.
([#293](https://github.com/repath-sim/repath/pull/293))

### 29 December 2026 — 27 more logic chips

Open-collector buffers (7406, 7407), latches and registers (7475, 74174, 74175,
74574, 4015), counters (74191, 74192, 4020, 4024, 4029, 4510, 4516, 4518,
4520), bus and selector parts (74240, 74257), gates (4072, 4073, 4075, 4082),
the 4514 decoder, the 4543 display driver and the 74HC4051, 74HC4052 and
74HC4053 multiplexers. Searching `74hc4051` now gives the HC part, not the
CD4051. ([#298](https://github.com/repath-sim/repath/pull/298))

### 29 December 2026 — Knobs stay on the schematic during a run

A joystick, a rotary encoder and a DIP switch lost their knobs on the schematic
while a circuit ran. They are drawn now, where your hand has them.
([#282](https://github.com/repath-sim/repath/pull/282))

### 28 December 2026 — A relay module and a DIP switch

**Two more parts from the starter kit.** The relay module takes 5 V and a pin of
the board: a high on IN pulls it in, its LEDs show it, and a flyback diode is on
the board already. The DIP switch has four positions or eight; set which are
closed, or click one during a run.
([#282](https://github.com/repath-sim/repath/pull/282))

### 29 December 2026 — Three clocks that ran wrong without a word

**An ATmega sketch is now told when it asks for a part of the chip that is not
simulated.** CLKPR set to divide the clock ran at full speed, Timer2 set to
count a watch crystal (AS2) counted the CPU clock, and an input capture
interrupt never ran; the ATmega328P and 2560 said nothing about any of them.
([#292](https://github.com/repath-sim/repath/pull/292))

### 29 December 2026 — “1,000” is not taken as one

**The command line and the MCP server refuse a number such as `"1,000"`.** An
agent that wrote it for a thousand ohms got one ohm, with nothing said. The
answer names the field and says to write 1000 for a thousand or 1.000 for one.
The inspector is as before: the value it took is on the screen.
([#292](https://github.com/repath-sim/repath/pull/292))

### 29 December 2026 — 4k7 in a file is 4.7 kΩ

**A value written by hand in a file is read as the inspector reads it.**
`"4k7"`, `"4.7k"` and `"4,7 kΩ"` open as 4.7 kΩ, in the app, the command line
and the MCP server, and are saved as 4700. `"1,000"` is left as written and
warned about, since it can mean a thousand or one. Also: Space with a part
still on the pointer no longer starts a run under the move.
([#288](https://github.com/repath-sim/repath/pull/288))

### 28 December 2026 — A damaged file says so

**A file edited by hand could run as another circuit.** A resistance written as
`"4k7"` in the file ran as the default 1 kΩ, with nothing said. The app now
opens such a file as it is and warns on the part; the command line and the MCP
server refuse to run it, and name the part, the field and what it takes. A file
with a part that has no place or no parameters is refused as damaged, a
temperature outside -273 to 1000 °C is refused, and `repath draw` no longer
writes a picture over a circuit.
([#285](https://github.com/repath-sim/repath/pull/285))

### 29 December 2026 — Chips with a family take their time

**A chip with a logic family is as slow as its family.** A CD4069 takes 125 ns
on 5 V and 45 ns on 15 V, a 74HC04 9 ns. Its outputs also follow its supply
while the circuit runs: a battery that sags takes them down with it.

**A TTL output into a CMOS input gets a warning.** It guarantees 2.7 V for a
high, which is less than a CMOS input on 5 V needs.

**A counter clocked at the very start counts.** A flip-flop could get a clock
edge before its data had a level, and then stayed unknown.
([#286](https://github.com/repath-sim/repath/pull/286))

### 28 December 2026 — A frequency counter and a wattmeter

**Read a frequency or a period off a bench counter.** Put IN and GND across the
signal. It counts whole periods for 0.1, 1 or 10 s and gives a digit more for
each tenfold, up to eight. A signal under 15 mV RMS reads 0, as on a GW Instek
GFC-8010H.

**Measure what a load takes.** The wattmeter has V across the load and A in
series with it, and shows watts, volts, amperes, power factor, VA and var, as a
Yokogawa WT310E does: true RMS, over whole cycles. Both lie beside a
breadboard too, and `simulate` reports what they show.
([#289](https://github.com/repath-sim/repath/pull/289))

### 28 December 2026 — Two agents on one folder lose nothing

**Two processes editing a circuit at the same moment could both be told they had
written it**, and one change was gone without a word: two agents on one folder,
or an agent and the command line. Now one of them writes, and the other is told
that its revision is old.
([#281](https://github.com/repath-sim/repath/pull/281))

### 28 December 2026 — repath opens with less to download

Opening repath, or a page with a circuit embedded in it, now fetches about 20 kB
less: what draws a breadboard comes when you open one. On a breadboard, the
**I²C master** and the **SPI master** are now the USB adapters they stand for, with
a light that is on while they send.
([#280](https://github.com/repath-sim/repath/pull/280))

### 28 December 2026 — A logic family for each chip

**A new CD4000 chip follows its supply.** On 12 V a CD4069 gives 12 V, switches
at half of it, and drives an LED as weakly as the real one. Circuits you saved,
and the examples, run as before.

**Pick a family for one chip.** HC, HCT or LS on a 74 chip, or search for
74HCT04 or 74LS00. repath warns of a supply outside the family's range, and of
an output that is more than the next chip's input takes.
([#275](https://github.com/repath-sim/repath/pull/275))

### 28 December 2026 — No stray wires on a converted breadboard

**Make a breadboard** from a bench supply, or another supply, and modules such as
an LCD or a servo ran jumpers to rails that had nothing on them, and then
reported them as mistakes. Those jumpers are gone.
([#276](https://github.com/repath-sim/repath/pull/276))

### 28 December 2026 — Interrupt flags as the chip keeps them

**A sketch that polled `EIFR` or `PCIFR` saw nothing.** A change on a pin raised
its flag only while the interrupt was enabled. It now raises it either way, as on
a real chip, so an edge that came before `attachInterrupt` runs the handler as
soon as it is attached. On an ATtiny85, `sbi` or `cbi` on `ADCSRA` no longer
clears a conversion flag that was waiting.
([#279](https://github.com/repath-sim/repath/pull/279))

### 28 December 2026 — Debug an ATtiny85 sketch by its lines

A sketch compiled for the **ATtiny85** now has the debugger of the other boards:
stop at a line, on a condition or on a change, step, and see its variables,
registers, memory and stack. In a condition `1 << PB3` is bit 3, and `PB3` alone
is the level of the pin. A global the linker dropped is now shown as gone on every
chip, not as a number read from the start of the flash.
([#274](https://github.com/repath-sim/repath/pull/274))

### 28 December 2026 — A sleeping chip stays asleep

**Every sleep mode slept like idle.** A sketch in power-down woke a millisecond
later on the `millis()` timer, so code meant to run on a button press or every
few seconds ran all the time. Each mode now stops the clocks the data sheet says
it stops: the timers hold their count, only what needs no clock wakes the chip,
and ADC noise reduction starts a conversion by itself. `sleep` with interrupts
off now sleeps until a reset. An edge on an interrupt pin still wakes from
power-down, as people find that real chips do, and the run says that the data
sheet promises only a low level.
([#273](https://github.com/repath-sim/repath/pull/273))

### 28 December 2026 — DHT11, an active buzzer and a tilt switch

**Three more parts from the starter kit.** The DHT11 is the humidity sensor's
other part: it wants its own 18 ms start, and answers in whole percent. The
buzzer can now be an active one, which sounds on plain DC, so a `digitalWrite`
is enough. The tilt switch stands closed on the board and opens when a click
tips it over.
([#268](https://github.com/repath-sim/repath/pull/268))

### 28 December 2026 — PWM to 255 and back without a lag

**A phase-correct PWM set to 255 stayed low for one more period.** And brought
down from 255, it stayed high too long. A sketch that writes `OCR0A` and its
like now sees the pin change at the next TOP, as the data sheet draws it, on the
Uno, Nano, Mega and ATtiny85. `analogWrite` was not affected: for 0 and 255 it
does not use the timer.
([#270](https://github.com/repath-sim/repath/pull/270))

### 28 December 2026 — I²C and SPI masters

Try a module before writing a sketch for it. Wire an **I²C master** or an
**SPI master** to it, type the bytes in hexadecimal and press **Send** during a
run; the panel lists each transfer with what came back and where it was not
acknowledged. What the part's settings give is also sent as a run starts, so a
shared link or an agent gets an answer with no button. That goes out 1 ms into
the run. A module still starting then, as an LCD is for its first 10 ms, is
waited for, and the transfer says so.
([#272](https://github.com/repath-sim/repath/pull/272),
[#278](https://github.com/repath-sim/repath/pull/278))

### 28 December 2026 — Compile a sketch for the ATtiny85

The inspector now compiles for the **ATtiny85**, as it does for the Uno: write
`setup()` and `loop()`, number PB0 to PB4 as 0 to 4, and press **Compile**.
`millis`, `delay`, `analogRead` (A1 to A3), `tone()` and `analogWrite` work at
the chip's clock. `analogWrite` gives PWM on pins 0 and 1; on pin 4 too it only
switches the pin. There is no `Serial` on this chip. Nothing more is downloaded
for the other boards.
([#271](https://github.com/repath-sim/repath/pull/271))

### 28 December 2026 — A board in 3D fetches the models it has

**The first 3D board is a smaller download**: the models of modules, and of parts
with a case of their own, come only for a circuit that has them, and the rest
after the board is on the screen. New parts no longer make it larger for
everyone. If 3D does not load, the board says so during a run too.
([#269](https://github.com/repath-sim/repath/pull/269))

### 28 December 2026 — Analog multiplexers

**Four of them.** The CD4051, CD4052 and CD4053, and the 74HC4067 with its
sixteen channels, pass a signal either way through a switch with the data
sheet's on-resistance, on the schematic and on a breadboard. A frequency sweep
and a DC sweep follow the address as a run does.

**A signal beyond the supplies is named.** After a run, repath says which leg of
an analog switch, the CD4066 included, went below or above what the chip can
pass, and to what voltage. The command line and MCP say it too.

**One analog pin, eight potentiometers.** A new example reads them through a
CD4051 and prints the eight readings on one line.
([#262](https://github.com/repath-sim/repath/pull/262))

### 28 December 2026 — Digits, one of sixteen, and an oscillator

**Four more logic chips: 7448, CD4026, 74HC154 and CD4060.** The 7448 and the
4026 drive a common-cathode digit, the first from four bits and the second by
counting on its own. The 74154 takes one of sixteen lines low, in a wide
package. The 4060 runs from a resistor and a capacitor and divides that by up to
16384; a crystal does not set its frequency here.
([#262](https://github.com/repath-sim/repath/pull/262))

### 28 December 2026 — A shift register, two octal registers and a ripple counter

**Four more logic chips: CD4094, 74HC573, 74HC273 and 7493.** Each runs by its
maker's function table, on a schematic and on a breadboard, and answers after
about the delay on its data sheet rather than after a nanosecond.
([#257](https://github.com/repath-sim/repath/pull/257))

### 28 December 2026 — A gate fed from a voltage ends on the right level

**A gate fed from an analog node could end on the wrong level.** If another of
its inputs changed just after a voltage crossed its threshold, the output could
take the older answer and stay there. Gates, three-state buffers, memories and a
flip-flop's reset and preset now end where their inputs say.
([#267](https://github.com/repath-sim/repath/pull/267))

### 28 December 2026 — Debug a .hex without its sketch

A program that came as a `.hex`, or with a file, now has a debugger too, on the
Uno, the Nano, the Mega and the ATtiny85: **Debug .hex** shows its instructions
by address, with the registers and vectors by name. Click an address to stop
there, step one instruction or over a call, or run to an instruction, and see
the pins, registers and memory as they are. With a sketch compiled here, the
debugger shows the sketch as before.
([#264](https://github.com/repath-sim/repath/pull/264))

## 0.8.0 — 28 December 2026

### 28 December 2026 — Type a number, get that part

**The search gives you the part.** Type BC547, 1N5408, AMS1117 or LM35 in the
parts list or in Ctrl+K, and the first answer is that part: place it and it has
its figures, and on a breadboard its own order of legs. There is nothing to set
up afterwards. PN2222, LM7805 and other names of the same part find it too.

**The drawing says which part it is.** A diode, a transistor, a regulator or a
thermistor shows its number beside its symbol, as a resistor shows its value. A
generic transistor shows none, and nor does a zener or a regulator set to
another voltage by hand.

**Agents find numbers too.** The command line's and MCP's part search gives the
type and what to set on it.
([#252](https://github.com/repath-sim/repath/pull/252))

### 28 December 2026 — The parts of an Arduino kit, drawn

**The rest of an Arduino kit has its drawings, flat and in 3D**, at the size of
the makers' data sheets where there is one: DHT11, LCD 1602 and 2004, relay
module, active buzzer, tilt switch, DIP switch, 28BYJ-48 stepper with its board,
infrared receiver and remote, and TM1637 display. The parts themselves are not in
the list yet.
([#265](https://github.com/repath-sim/repath/pull/265))

### 28 December 2026 — Case sizes come from the makers' drawings

**Small diodes and the AMS1117 are nearer to the real ones on a breadboard.** A
glass diode is shorter and thinner, a 1N4007 has thicker leads, and the board of
an AMS1117 is narrower and taller. The other cases were already in the makers'
limits. Each size in the code now names its source.
([#259](https://github.com/repath-sim/repath/pull/259))

### 28 December 2026 — Two ATtiny85 circuits to start from

Two breadboard examples: a LED on PB0 that gets brighter and darker with PWM,
and a potentiometer on PB2 that switches a LED on PB1 from half of the supply
up. Their programs are a few lines of assembly, checked against the GNU
assembler.
([#261](https://github.com/repath-sim/repath/pull/261))

### 28 December 2026 — The ATtiny85

The **ATtiny85**, the 8-pin chip a finished sketch often ends up on, is a part:
place it on the schematic or a breadboard and load the `.hex` another tool
builds, for example the Arduino IDE with ATTinyCore. The inspector does not
compile for it yet, and there is no serial monitor, the chip having no USART.

Its pins, interrupts, both timers with the PLL, the converter with its
differential pairs, the EEPROM, the watchdog, sleep and the USI are simulated,
and the LCD and OLED modules answer on PB0 and PB2 whether the USI or the
program moves them. What a program uses that is not simulated is said.
([#258](https://github.com/repath-sim/repath/pull/258))

### 28 December 2026 — A condition on a busy line no longer stalls the run

A breakpoint condition such as `i == 100`, `count > limit` or `D2`, on a line
that runs thousands of times a second, is now checked by the engine itself, and
the run goes on at speed until it holds. It made the run some 600 times slower.
A condition with a sum or `&&`, on a local variable, or with a hit number is
still checked stop by stop, and the panel says when that slows the run.

### 28 December 2026 — The currents at a node add up on fast edges

**The current of a capacitor, a diode or a transistor is the current at that
instant**, no longer its average over the step before it. On a fast edge the two
could be far apart: in the *CMOS inverter* example the two drains, which are one
wire, read up to 13 mA apart on a peak of 21 mA, and in the RC filters the
capacitor lagged its resistor by 12 %. Now they agree.

Voltages are the same as before, and so is what burns and when. On a few edges,
zoomed to nanoseconds, a current can look fuzzy: that is the step size of the
simulation, which the average used to hide.
([#263](https://github.com/repath-sim/repath/pull/263))

### 28 December 2026 — A serial plotter

**Plot**, beside a board's serial monitor, draws the numbers the sketch prints as
they arrive: one sample on each line, several signals apart by commas or spaces,
named `label:value`, as the Arduino IDE's Serial Plotter reads them. It keeps the
last 500 samples, more than the monitor holds text for.
([#254](https://github.com/repath-sim/repath/pull/254))

### 28 December 2026 — Math channels, XY, cursors and a reference on the scope

**Math channels** add, subtract or multiply two traces: the voltage across a
part, or its power from its voltage and its current. They are measured,
triggered on and taken to the spectrum as any trace is.

**XY** shows one trace against another. **Cursors** are dragged by mouse or by
finger: two instants with Δt and 1/Δt, two levels, and every trace at both
instants. **Ref** keeps what is on the screen, to compare the next run with it.

On the XY display a circle is round: two traces in the same unit share one
scale, unless one of them is too small to see on it. A bright dot is where the
run is now, and a dense figure is brighter where it passes more often. The
reference is a wide pale band behind the thin traces.
([#244](https://github.com/repath-sim/repath/pull/244))

### 28 December 2026 — An assistant is told when a file is too large for it

**A file of more than 1,000 parts gets a short answer from the MCP server**, not
megabytes of one, and the plugin installs from a repository of it with two
commands.
([#245](https://github.com/repath-sim/repath/pull/245))

### 28 December 2026 — Schematics an assistant wrote, made to be read

**A schematic from `write_circuit` is laid out around what the parts join.** A
chip stands among its parts with short wires to them, supplies are above and
grounds below, and names replace wires only where a wire would not do. A divider
stands upright and an output runs to the right where nothing is harder to read
for it. The names stay readable at the size a circuit opens at. The circuit
itself is the same.
([#245](https://github.com/repath-sim/repath/pull/245))

### 28 December 2026 — Numbered parts look like the real ones

**An AMS1117 is the small chip it is.** On a breadboard it is a SOT-223 on a
small board with three pins, GND-OUT-IN, and not a TO-220. A 1N5408 is the large
diode it is, with thick leads. It lies across four holes or more, and stands on
end across three. If there is no room for it, the board says which part it would
hit.

**A DS18B20 has its print in 3D**: DALLAS, and 18B20 under it. Long numbers, such
as IRLZ44N, fit on their case.
([#249](https://github.com/repath-sim/repath/pull/249))

### 28 December 2026 — Pages fetch less before they work

**The editor starts with 29 kB less to fetch, and an embed with 11 kB less.**
The examples now come after the editor has started. An embed fetches the chips,
and the code of a DS18B20, only for a circuit that has one. A first Compile
downloads 0.2 MB less.

([#247](https://github.com/repath-sim/repath/pull/247))

### 28 December 2026 — A serial or SPI line read from the middle of a run

On a long run the oldest edges are let go, and a decoder starts where they end.
That could be the middle of a byte, and it showed a wrong one.

- SPI reads nothing until CS has been high.
- A serial line reads from the first idle of one whole frame and marks what is
  before as **not read**. A line that never idles is read at once, with **may be
  out of step**.

([#250](https://github.com/repath-sim/repath/pull/250))

### 28 December 2026 — A part you have not wired yet no longer stops the run

**Set a part down beside a circuit and the circuit runs as before.** A capacitor
with nothing on its legs stopped the run with "circuit matrix is singular", on a
drawing and on a breadboard. So did a capacitor past an open switch.

- A current source with a leg wired to nothing gives no current.
- A voltage regulator with fewer than two legs wired does nothing.

([#248](https://github.com/repath-sim/repath/pull/248))

### 28 December 2026 — A supply of 0 V goes to a breadboard

**"Make a breadboard" takes a supply set to 0 V** and joins its net to 0 V. It
refused: there was no breadboard part for it.

([#248](https://github.com/repath-sim/repath/pull/248))

### 28 December 2026 — The debugger: conditions, watches and memory

A breakpoint can now have a condition, as `i == 3 && D13`, and a hit number to
stop from. A list of watches shows variables, registers, pins and sums of them,
and any global, pin or port register can stop the run when it changes. The stopped
chip also shows each peripheral register bit by bit, its RAM and EEPROM in hex,
and how much RAM the stack and the heap have taken. A check on a line that runs
very often slows the run, and the panel says so. ([#242](https://github.com/repath-sim/repath/pull/242))

### 28 December 2026 — Parts by their number

**Pick the transistor you have in your hand.** An NPN can be a 2N2222, 2N3904,
BC547 or S8050, a PNP a 2N3906, BC557 or S8550, and an N-channel MOSFET an
IRF520 or IRLZ44N, each with figures from its data sheet. New diodes: the
1N5408, and zeners of 3.3, 9.1 and 12 V beside the 5.1 V one. New regulators:
the AMS1117-3.3 and the 78L05.

**Its legs are in its own order.** A 2N3904 is E-B-C, a BC547 is C-B-E, an
AMS1117 is GND-OUT-IN. On a breadboard the legs go in that order, and another
number in a wired part keeps each wire on its named pin: the part turns round
or takes other holes. Changing a 7805 into a 7905 or an LM317 does the same
now; before, the wires stayed in their holes and changed pins.

**A zener reads its voltage at its test current.** Pick one and it holds its
data sheet voltage at that current, so at 1 mA it reads a little under: the 5.1 V
one about 4.9 V. Circuits you saved are as they were.

A new example, **Logic-level MOSFET**, drives an IRF520 and an IRLZ44N from
the same Uno pin: one lamp comes fully on and the other stays dim.

**The presets of the 7805 and its family now set the current limit too**, so a
part that was a 78L05 goes back to 1.5 A.
([#246](https://github.com/repath-sim/repath/pull/246))

### 28 December 2026 — The first Compile takes seconds

**The first Compile of a sketch is some five times shorter.** The Arduino core
and the libraries come already built, so what your browser compiles is your
sketch. The download is some 11 MB instead of 14, starts when you go to edit a
sketch, shows how far it has got, and your browser keeps it for the next visit.

([#241](https://github.com/repath-sim/repath/pull/241))

### 28 December 2026 — A circuit of thousands of parts no longer holds up an agent

**The command line and the plugin read a large file in a moment.** One of 4,000
parts took 22 seconds to check, and a server for agents answered nothing else
meanwhile. It now takes less than one. ([#243](https://github.com/repath-sim/repath/pull/243))

### 28 December 2026 — A DS18B20 digital thermometer, and the libraries that read it

**The DS18B20 answers on its 1-Wire bus bit by bit**, so a sketch reads it as it
reads a real one. **OneWire** and **DallasTemperature** are now among the
libraries that Compile has.

- Put several on one wire. Each has an address of its own, or the one you give
  it, and the inspector shows it.
- Set 9 to 12 bits. A measurement takes from 94 to 750 ms.
- Put VDD on ground and it lives off the data wire. The inspector counts the
  measurements lost when that wire was not held high.
- With no pull-up on the wire, the issues box tells you to add one.

A new example, **Uno digital thermometer on a breadboard**, prints the
temperature. Turn it while it runs.

([#237](https://github.com/repath-sim/repath/pull/237))

### 28 December 2026 — A bench power supply

**A bench supply.** Set its voltage, up to 30 V, and its current limit, up to
3 A, and its screen says what it gives and which of the two holds it: **CV** or
**CC**. A second channel, isolated from the first, makes a split supply. Both
knobs and the output key work while the circuit runs, a DC sweep can turn each
channel, and agents have it as `psu`.

**It looks like one**, in the drawing and on the breadboard, flat and 3D: bright
digits for volts and amperes, a green lamp for CV and a red one for CC, knobs
turned to what you set, an output key that is lit when it is on, and red and
black posts.

**A breadboard gets a supply where a battery does not do.** A drawing with a
3.3 V or a 7 V source, or with two supplies, now gets a bench supply in place
of batteries that nobody sells.

([#238](https://github.com/repath-sim/repath/pull/238))

### 28 December 2026 — A bus joined in the middle of a transfer

**The decoder reads no error off a transfer it joins half way.** An I²C bus that
began to be drawn during a transfer, as when the window is brought down to 10 ms,
could show dozens of errors: the jump of its lines was read as a start.

### 28 December 2026 — What a first user of the plugin stumbled on

**A share link no longer opens another run in silence.** When `simulate` runs
something the file does not hold, such as a sweep in frequency, it says so and
how to keep it, and `share_link` says what the link runs.

**The plot shows the output.** When you name no probes, a net called `out` or
`q` and the end of the signal path come first, the unused half of a dual op-amp
is left out, and the answer says which named nets are not plotted.

**A sketch goes with the circuit where there is no compiler.** The plugin keeps
its text in the Arduino: open the link, press Compile, then Run. A link also
says what you find on opening it: that it needs the internet, waits for Run, and
how to work a switch or a button.

**There is a `truth_table` tool** for gates and switches, and
**`repath link circuit.repath page.html` writes a page that opens the circuit**,
so that nobody copies a long link by hand.

**Smaller things.** A part search can be paged, and finds some of your words
when nothing has all of them. A field given in the wrong place is told where it
goes. A logic toggle on a breadboard is noted as something you cannot buy. A
tool's name works without `call`. ([#232](https://github.com/repath-sim/repath/pull/232))

### 28 December 2026 — Current you can read in a picture

**Current in 3D looks like light in the wire.** Each dot is now a pulse with a
bright head and a tail behind it, so that you see which way the current goes
also in a still picture. More current is larger, whiter and glows more. A part
or a wire in front of a pulse hides it.

**A probe in 3D looks like a test clip.** Its flag leans to the first camera
and is larger where there is room, so that you can read the name without
zooming in.

([#233](https://github.com/repath-sim/repath/pull/233))

### 28 December 2026 — A trace replays what was done

**A trace reads text back as text.** An I²C address of 0x26 replayed as the
number 38, and a function generator set to a 50 Ω load replayed without it. A
value or a name with several spaces in a row, such as a line of a sketch, keeps
them.

**Copy on a jumper into a socket of a module no longer empties the
clipboard.** There is nothing to copy there, and a trace with that step did not
replay. Cut still removes the jumper.

### 28 December 2026 — Parts you work by hand: keypad, joystick, rotary encoder, motion sensor

**Press, push, turn and move during a run**, on the part itself, in the drawing
and on the breadboard, flat or 3D, with a mouse or a finger:

- **Keypad (4×4).** Hold a key down. With the keypad selected, type it: `0` to
  `9`, `A` to `D`, `*` and `#`.
- **Joystick (KY-023).** Drag the stick; it goes back to the middle when you let
  go. A click is its switch.
- **Rotary encoder (KY-040).** Drag, or use the wheel: 20 detents a turn. A
  click is its switch.
- **Motion sensor (HC-SR501).** Click it: its output is high for the time you
  set, with the repeat jumper at H or at L.

The inspector has the same controls, larger. Each part can also work by itself
at a time you set, so a circuit you share shows what it does. The contacts
bounce, and you can turn that off.

A new example, **Uno keypad on a breadboard**, prints each key on serial with no
library.

([#235](https://github.com/repath-sim/repath/pull/235))

### 28 December 2026 — The logic row of an input pin moves

**The logic row of a pin that reads shows what it reads.** A0 of the night light
stayed at high-Z while its voltage rose and fell, because the row showed what
the pin drives. The decoders read the same level, so a UART or I²C line that a
source drives into a pin, or that comes through analog parts, is read too.

### 28 December 2026 — Your settings stay as you set them

**A circuit opens with the settings you saved.** A switch set to Operates once
with the default times came back as Stays put, from a file or a link, and the
run changed with no warning. An open resistance of 1 GΩ, an LED rating of 20 mA
and a MOSFET with kp 20 µA/V² and W/L 10 changed the same way. Circuits saved
before those defaults changed are still brought up to date.

### 28 December 2026 — Make a breadboard refuses less

**"Make a breadboard" no longer says that the result does not match the
schematic** of circuits it can make: with a fuse, a display or a buzzer whose
leg on 0 V had no hole left for its jumper, with a 4-input gate, with three pins
of a plugged-in Nano on one net, or with a supply on a pin of an Arduino that
holds another voltage. The NC legs of a chip get no jumper any more.

### 28 December 2026 — Light and heat: photoresistor, thermistor, phototransistor, photodiode, RGB LED

**Set the light on a part, and turn it during a run.** The photoresistor
(GL5528), the phototransistor (TEPT5600) and the photodiode (BPW34) each have a
knob in lux, from a hundredth of a lux to 100 klx, with the same turn for each
decade: drag it on the part, use the wheel, or type `10k` in the inspector. The
inspector shows the resistance or the current that light gives.

**An NTC thermistor** as the MF52 of the Arduino kits (10 kΩ, B 3950), as two of
Vishay's by the curve of their datasheet, or by the R25 and B you type. It is at
a temperature of its own, on a knob, or at that of the circuit.

**An RGB LED**, common cathode or common anode. Its lens shows the colours
mixed, flat and in 3D, and a colour with too much current burns by itself.

All five are in the drawing and on the breadboard. A new example, **Uno night
light on a breadboard**, puts an LED on when it gets dark.

([#230](https://github.com/repath-sim/repath/pull/230))

### 28 December 2026 — A plugin for Claude, and pictures as SVG

**`npm run plugin` in `cli/` builds a plugin for Claude** that needs no install
and no network: Claude can make a circuit, run it and give you a share link or a
picture. It compiles no Arduino sketch. It is not in any store yet.

**`repath draw` writes SVG** when the file name ends in `.svg`, of a schematic or
a breadboard, and `repath call` runs the tools of the MCP server from a shell.

**A share link can be made on Node 18.** It is longer, because it is not
compressed there. ([#228](https://github.com/repath-sim/repath/pull/228))

### 28 December 2026 — Current in 3D, and probes that follow

**The current shows in 3D.** Its dots are bright, have a dark rim and keep a
size you can see from any camera, on the jumpers, the battery's leads and the
instruments' leads. From far out there are fewer, farther apart, so that you
see them move.

**A probe goes with its leg.** Move, turn or bend a part, and the probes on its
legs go with them. A move that would take one onto another probe is refused.

**Probe flags in 3D no longer cover each other.**

### 28 December 2026 — Probes, current and SVG on a breadboard

**Clip a probe onto a hole or a leg.** It has a name of its own, and its trace
has that name. A probe or a net label of a drawing keeps its name when the
drawing is made into a board, and a probe keeps it on the way back. A new
Trace setting makes a probe name its net and draw nothing. You can put a probe
on while a run is going.

**The current moves along the jumpers and the legs**, flat and in 3D, the way it
does along the wires of a drawing, and the Current switch turns it off. A strip
shows none, and neither does a jumper that shares its current with another way
round.

**Export as SVG works on a board.** It saves the schematic drawn from the board,
and leaves the board as it is.

**A finger can pick several**, on a board and on a drawing. Press and hold a
part, then tap others to add or take them out, and drag one to move them all. A
bar over the view copies, pastes, duplicates and deletes them, and the phone's
row of buttons has Paste once something is copied.

### 28 December 2026 — Copy and move parts on a breadboard

**Copy, cut, paste and duplicate work on a board.** The jumpers between the
copied parts go with them, and the copy lands at the nearest free place, on this
board, on another or in another document. A drawing and a board do not take each
other's copies, and the message says why.

**Select several.** Shift+click adds one, Shift+drag or a drag from the empty
table draws a box. Drag any of them to move them all, move them one hole with
the arrow keys, delete them or group them.

**"Make a breadboard" keeps wires off what you touch and read.** Switches,
buttons, potentiometers, LEDs and displays are left clear where there is room,
and a small circuit is spread over its board. A large one shows that it is
working, and the page stays live.

Also: Fit takes in the tallest jumpers. A jumper between two boards takes a new
path when one of them is moved. A board cannot be moved or removed from under a
part that reaches onto the next; you are told which part. A short notice, like
what "Make a breadboard" changed, no longer takes the tap meant for a button
under it, stands clear of the buttons and stays no longer than it takes to read.
([#225](https://github.com/repath-sim/repath/pull/225))

### 28 December 2026 — Every part of a schematic has a place on the breadboard

**What no maker sells in a package now comes on a small plug-in board**: a
single gate, an ideal op-amp, voltage, current and controlled sources, a logic
clock, a logic toggle, and the subcircuits you import. The symbol is printed on
it, in the symbol standard you draw in, with a name by each pin. A source and a
clock show what they are set to. It is the same part as in a schematic, with no
supply pins; the hole under the pointer says that it is ideal.

**Flip a logic toggle on the board** with a click or a tap while the circuit
runs. A gate with one more input gets a new board, and what was wired to each
pin stays wired to it, with a jumper where it moved. So does a subcircuit
imported again with other pins.

**Real chips come first.** A search for "nand" on a board shows the 7400 before
the ideal gate.

**Every schematic example now becomes a breadboard**, and so does a drawing
with a source the generator cannot give, or an op-amp with no supply. Gates
still go into real chips, a toggle into a switch and a clock into the
generator; the plug-in boards are for the rest.

Also fixed: on a schematic, the digit of a logic toggle did not change when it
was flipped in a run; on the flat board, a slide switch moved in a run hid the
jumper over it; the command line lost imported subcircuits when it changed a
board; and a subcircuit in use can no longer be replaced in a run.
([#224](https://github.com/repath-sim/repath/pull/224))

### 28 December 2026 — Breadboards that clip together

**Add a second board, or a third, as on a bench.** A "+" at the right and at
the bottom of the board clips another one there, and it is in the File menu and
the command search too. Drag a board by its number to clip it to another side;
what is plugged in it goes with it. Remove one and you are told what went with
it; undo brings all of it back. Boards left apart by either slide together
again.

Clipping connects nothing, as with real boards: a jumper does. A rail on a
second board that nothing feeds is pointed out. A part can reach from one board
to the next, and a jumper goes from any hole to any hole. The Uno, the modules
and the batteries stay beside the boards, never on them.

**"Make a breadboard" uses up to four boards** when one is not enough, with the
rails of each fed from the one before. A jumper that would have run over a chip
now goes round it. The command line and the MCP server read and wire several
boards: `2/c12` is hole c12 of the second one.

**A drawing with a logic clock can become a board**: the clock is the signal
generator, as a square wave. The generator has a new "Delay" for a square, so
it first rises when the clock did. A logic toggle becomes a changeover switch
between the supply and 0 V, in the position the toggle has. A part that has no
board shape is now said by kind with its names, not by the names alone.
([#222](https://github.com/repath-sim/repath/pull/222))

### 28 December 2026 — Switches, coils, regulators and more on the breadboard

**Eleven more parts plug into the board**, each in a real package with the pins
its data sheet gives: a slide switch and a changeover switch, an inductor, a
trimmer capacitor, a small audio transformer, a fuse in its holder, an HC-49
crystal, a filament lamp, a piezo buzzer, a P-channel MOSFET in a TO-92, and the
78xx, 79xx and LM317 regulators in a TO-220.

**They work while the circuit runs.** Click or tap a switch and its knob goes
over; drag a trimmer to turn it. A lamp lights, a blown fuse is dark with its
wire gone, and a buzzer sounds and shows it, in 3D and in the flat view.

**A regulator says which pin is which.** A 7805, a 7905 and an LM317 have the
same three legs in three different orders. The names are printed on the part, and
the hole under the pointer names the leg in it. A leg that is not connected to
anything inside its part is named if you wire to it.

A drawing with one of these parts turns into a board too.
([#223](https://github.com/repath-sim/repath/pull/223))

### 27 December 2026 — LED displays on the breadboard

**The 7-segment digit, the 4-digit display and the LED bar graph now plug into
the board**, in their real packages: a 0.56 in digit on ten pins, four digits on
twelve, and a bar graph on twenty. Each pin is where the data sheet puts it, and
the two common pins of the single digit are one, as inside the part. Common
anode and common cathode are both there.

**Segments light by their current, and burn on their own**, in 3D and in the
flat view. A segment with no wire is named with its pin number.

**A new example, "Digit counter on a breadboard"**: a 555, a 7490 and a 4511
count from 0 to 9 on a digit, with a resistor for each segment. A drawing with a
display turns into a board too, and parts in one row no longer overlap there.
([#221](https://github.com/repath-sim/repath/pull/221))

### 27 December 2026 — Make a breadboard from a schematic

**A drawing turns into a board you can run**: the parts in the holes, the
jumpers laid, power on the rails. "Make a breadboard" is on the canvas, in the
File menu, in the three-dot menu on a phone and in the command search. Undo
brings the drawing back as it was.

The board has to be the same circuit as the drawing, connection for
connection, and it is checked before it is shown. A DC source becomes a
battery, a sine or pulse source the signal generator where it can give that
signal, a boxed block its parts, and gates the chips that hold them. A part with
no board shape yet is named, and nothing changes. Nothing is made with a part
left out, and a circuit too large for the boards says how many parts are over.

A board with no supply now asks for a battery or an Arduino, not for a ground
symbol it has no way to add, and its other notices speak of jumpers, not wires.
([#220](https://github.com/repath-sim/repath/pull/220))

### 27 December 2026 — Chips on the breadboard

**Every chip of the catalog now plugs into the board**: 80 of them, from an
NE555 to an ATmega328P and a 28C256. They were in schematics only, and a search
for "4511" on a board said there was no match. Each is in its real package, 8 to
28 legs, across the channel, with its notch, a dot by pin 1 and its name on the
top. The four memories are 0.6 in wide and leave the holes they leave on a
bench: one row on one side, four on the other.

**The board tells you what a chip still needs.** With no supply it says which
pin goes to the supply and which to 0 V, by number and name. An input left open
under an output you use is named; gates you do not use are not. A chip with both
its rows on one side of the channel is a mistake too, and the board puts it
across for you when you place it.

**A search for a part with no board shape says so**: "Not on a breadboard",
with its name. In the flat view, jumpers go over a chip or a Nano and not under
it, as they do in 3D.
([#219](https://github.com/repath-sim/repath/pull/219))

---

## 0.7.0 — 27 December 2026

### 27 December 2026 — Screens that read right on a flipped part

**A flipped part no longer mirrors what is on its screen.** The multimeter and
the generator read level, or from the bottom up on a part turned a quarter; an
LCD, an OLED, a matrix and a seven-segment display turn with the part. **Pin
names keep apart on turned parts**: on modules, chips and boards they no longer
run into each other or across a case.
([#217](https://github.com/repath-sim/repath/pull/217))

### 27 December 2026 — An LED that burns out looks like it

**You can see an LED burn out, and what is left is still an LED.** It gets
brighter and hotter in colour, flashes, and goes dark with a few sparks and a
wisp of smoke. That takes about a second at every playback speed and in real
time, where it was over before you could see it. Pause it, or drag the timeline
over it in either direction, and it follows.

**The burnt LED has a symbol of its own**: the triangle split by a bolt, the
light arrows cut short, no colour. It was a dark smear over the healthy symbol.
A breadboard has the same bolt across a grey lens, in 3D and flat. With reduced
motion set on your system, the light fades and nothing moves.
([#215](https://github.com/repath-sim/repath/pull/215))

### 27 December 2026 — Names you can read on the multimeter and the generator

**The generator's screen no longer covers its OUT name**, and the multimeter's
jack names keep clear of the jacks, however either is turned or flipped.
([#216](https://github.com/repath-sim/repath/pull/216))

### 27 December 2026 — Current dots on the project's page, and on a turned meter

**The dots on the project's page move as the app's do.** And a multimeter lying
on its side no longer has them over the name of its COM jack.
([#214](https://github.com/repath-sim/repath/pull/214))

### 27 December 2026 — A ringing circuit keeps its time

**An LC tank, a filter or a crystal now rings much closer to its frequency.**
They ran 0.8 to 1.3 % slow; they now run 0.2 % slow or less. After 25 cycles an
LC tank was 20 % of its swing from the truth, and is now within 5 %. A Colpitts
oscillator that was 8.6 % out is 2.1 %. The simulator gives such a circuit more
steps a cycle; every built-in example runs as before.
([#213](https://github.com/repath-sim/repath/pull/213))

### 27 December 2026 — Current dots that do not jump

**The dots that show current run evenly along a circuit.** Wires, corners and
parts in series carry one row of dots, where each piece had its own and they
bunched at every joint. A large current or 4x playback no longer makes them
flicker or seem to run backwards, and they turn with the current at once, also
after you drag the timeline back. Wires that carried a current with no dots now
have them, and so do both halves of a potentiometer, the other side of a
changeover switch or relay, and a transformer's secondary.
([#210](https://github.com/repath-sim/repath/pull/210))

### 27 December 2026 — A multimeter and a signal generator

**There is a multimeter on the bench.** Put its leads on a schematic or a
breadboard: DC and true RMS AC volts and amperes, ohms and continuity. It loads
the circuit as a real one does: 10 MΩ on volts, 2 Ω or 37 mΩ in the current
jacks, a 0.66 V test source on ohms. Ohms on a circuit with power reads wrong,
and it says so.

**And a signal generator.** Sine, square with duty, triangle and ramp from 50 Ω,
with the levels for a high-Z or a 50 Ω load. Turn it while the circuit runs and
it goes on from the same place in its cycle. Put it on a filter and pick
**Frequency** for the Bode plot, with its 50 Ω in it. A noise
analysis refers back to it too. The command line and AI
agents place both, and say what the meter shows. The example **A filter on the
bench** has both on a breadboard: an RC low-pass at its corner, where 1.768 V
goes in and the meter reads 1.250 V.

**Both have a body on the breadboard, in 3D and flat.** The meter's dial points at
the function chosen. The generator has a BNC with a red post for the signal and a
black one for 0 V. A jumper in a jack of either ends in a banana plug.
([#207](https://github.com/repath-sim/repath/pull/207))

### 27 December 2026 — A list stays open while the circuit runs

**You can pick from a list during a run.** A list closed as soon as anything
else on the page scrolled, such as the decoded bytes following the newest, so
the baud rate of the decoder could not be chosen while it read. A list now
closes on a scroll only when that moves what it hangs from.
([#212](https://github.com/repath-sim/repath/pull/212))

### 27 December 2026 — The worst case of your part tolerances

**Find how low and how high a result can go.** A random sweep shows a spread,
and can miss the corner that matters. **worst case**, beside it, takes one
result, such as a voltage, a cut-off frequency, a gain or the noise, and gives
its lowest and highest within the tolerances, the value of each part that takes
it there, and how much each part counts. Where a result does not go one way with
a part, as near a resonance, it says so. Parts given the same **Matched set**
number now move together, in a random sample too. The command line and agents
can hold a limit at the worst case, and a gain or phase read at one frequency is
now worked out there, not read between points of the sweep.
([#211](https://github.com/repath-sim/repath/pull/211))

### 27 December 2026 — Automatic baud finds the right rate

**Decoding a sketch's serial port reads its text again.** Automatic baud took
the microsecond before the sketch drives TX for a bit, picked 1000000 and read
every byte as a break. It now takes the rate that most of what is on the line
fits, so one short pulse does not set it, and it corrects itself as more bytes
arrive.
([#209](https://github.com/repath-sim/repath/pull/209))

### 27 December 2026 — How much noise a circuit makes

**There is a Noise analysis.** Choose it beside Transient and Frequency. For each
plotted net it draws the noise density over the band, and the same referred to
an input source, and it lists the RMS totals and the parts that make the noise.
Resistors, diodes, transistors and op-amps make noise; op-amps have their data
sheet figures, and a part or a SPICE card can set the flicker noise with `KF`
and `AF`. The command line has `--noise`, and an agent can ask for it and hold
a circuit to a noise limit.
([#208](https://github.com/repath-sim/repath/pull/208))

### 27 December 2026 — A drawn bus runs faster

**The OLED example with its bus on the scope runs one and a half to two times as
fast.** The simulator now takes a logic edge in one step where a fall took four,
which also helps other circuits that switch logic all the time. The list of
decoded bytes draws only the rows in sight, and no longer stops the page four
times a second.
([#206](https://github.com/repath-sim/repath/pull/206))

### 27 December 2026 — A 2N7000 from the palette

**A new NMOS behaves like a 2N7000.** It passes over half as much current again at
4 to 5 V of gate drive, and its inspector has the mobility reduction and the
subthreshold slope under More settings, where 0 is off. NMOS parts in saved
files, links and examples keep their old figures.
([#204](https://github.com/repath-sim/repath/pull/204))

### 27 December 2026 — Transistors that match their datasheets

**A MOSFET card can ask for more.** `THETA` bends the square law into the nearly
straight transfer curve of a real part, `KSUBTHRES` or `NFS` adds the current
below threshold, and `GAMMA` gives the body effect where a `.subckt` puts the
bulk on its own node. Such a subcircuit is no longer built with its bulk moved to
the source. Parts and cards that ask for none of this give the same results as
before.
([#203](https://github.com/repath-sim/repath/pull/203))

### 27 December 2026 — Current on the scope

**You can plot a current.** Select a part, a wire or a jumper, on the schematic
or the breadboard, and put the current into a pin on the scope. It is in amperes
on its own axis under the volts, positive into the named pin, with an arrow on
the drawing where it is read. Measurements, the spectrum, both sweeps, links and
saved files take it as they take a voltage, and the command line reads `I(R1.b)`.
A DHT22 or an OLED that is not powered now also shows what its pull-ups take in
at VCC. The fifth trace now has a colour you cannot take for the fourth.
([#202](https://github.com/repath-sim/repath/pull/202))

### 27 December 2026 — The analyzer keeps up with the run

**What is on the plot is decoded as it is drawn.** While a fast bus ran, the lane
under it was mostly empty, a step behind the plot. The list now follows the newest
byte until you scroll back or select one, its times are written to the same number
of places, and the lines of the bus are still drawn for a byte from a while back.
([#201](https://github.com/repath-sim/repath/pull/201))

### 27 December 2026 — A motor at its real speed

**Switching circuits are more accurate.** The motor of the breadboard example
came out a seventh slow, and relays and transformers lost some of their
waveform too: the simulator took the rounding of its own numbers for an
oscillation, and smoothed the whole circuit to stop it. The motor example takes
about a quarter more work to simulate.
([#200](https://github.com/repath-sim/repath/pull/200))

### 27 December 2026 — A logic analyzer in the scope

**The scope reads I²C, SPI and serial for you.** Click *decode* and select the bus
it found by the pins, or select the lines yourself. The bytes are boxes under the
logic lanes and a list beside them; click a byte and the plot goes to it. A byte
that was not acknowledged, and a serial character with a framing or parity error,
are red. An agent gets the same with `decode` in `simulate`, and the command line
with `repath run --decode`.

**The logic lanes keep every edge.** At a short window, a fast bus was sometimes
drawn as one solid band. And with a window over 10 ms, where I²C is not drawn, the
scope now says so and offers to set 10 ms.
([#199](https://github.com/repath-sim/repath/pull/199))

### 27 December 2026 — Nothing lies on the board that is not on it

**The Uno, batteries and modules stay off every board.** With two or three boards
they are laid past all of them. Two transistors in neighbouring rows lean apart,
a trimmer's legs come out from under it, and a transistor carries its type on its
flat face. In the schematics of the examples, names no longer lie on wires, and
no wire runs through a part. At laptop and phone widths, File and Share stay on
screen, a long link wraps, and the names on a plot no longer run into each other,
nor the scope's note about its memory into the times. In an embed, the names of
the signals have a row of their own over the plot, and on a sweep no curve runs
through the name of an axis.
([#196](https://github.com/repath-sim/repath/pull/196))

### 27 December 2026 — A lighter embed

**An embedded circuit appears after a quarter less to download:** 227 kB of
scripts where it took 298. The scope is fetched when there is something to plot,
and the menus of the editor are not fetched for a circuit that has none.
([#197](https://github.com/repath-sim/repath/pull/197))

### 27 December 2026 — A long window keeps its past

**The scope shows the whole of a long window.** It keeps a fixed number of samples,
and a circuit with fast edges fills that in a fraction of a second: the motor on a
breadboard showed about a quarter of a second of its four. What is older is now
drawn as its minimum and maximum, so that a pulse stays visible. A note under the
scope says from where the trace is exact. Cursors and measurements still use the
exact samples only.

The motor on a PWM pin also costs a little less processor, with the same results
to the last bit. It is still several times slower than the clock.
([#198](https://github.com/repath-sim/repath/pull/198))

### 26 December 2026 — An Arduino Mega

**There is a third board: the Arduino Mega 2560.** Place it beside the breadboard,
as the Uno. It has all its pins: 54 digital, 16 analog, and the double header at
the far end. Write a sketch and compile it in the inspector, stop it in the
debugger, or let an agent build with it. The compiler's files for a Mega are
downloaded the first time you compile for one, and never for an Uno or a Nano.

**The serial monitor has all four ports of a Mega.** Select Serial, Serial1,
Serial2 or Serial3; what you type goes to that one. The new example, *Mega and Nano
by serial*, has a knob on a Nano that sets an LED on a Mega.
A list in the monitor, such as the baud rate, now stays open while text arrives,
and you can scroll up to read what came before.

In the debugger, the functions that called the one you stopped in are no longer
lost where the compiler ends a function with a jump to another.
([#194](https://github.com/repath-sim/repath/pull/194))

### 26 December 2026 — Slow pages keep up with the clock

**The PWM dimmer and the LED ring on a breadboard now keep up with the clock.**
The engine had 8 milliseconds of each frame, however long the frame was. With a
scope and a breadboard to draw, a frame can take 30 milliseconds: the dimmer then
ran at little more than half speed while the computer had time to spare. The
engine now gets half of each frame, at most 20 milliseconds, and the scope and the
board cost less to draw. What is simulated does not change.

A motor on a PWM pin, through a transistor, is still much slower than the clock:
each second of it takes several seconds of processor.
([#195](https://github.com/repath-sim/repath/pull/195))

### 26 December 2026 — The servo and the motor have their wires

**A servo and a motor are joined to their plugs.** In 3D the servo now has its
three wires, and the motor its two leads: its can no longer stands through a
plate with pins on it. The relay no longer covers the names of its pins. A
jumper that rises high over something turns over it in a bend and not at a
corner, and the handle of a bend you pull is on the wire.
([#193](https://github.com/repath-sim/repath/pull/193))

### 26 December 2026 — Wires go over what they cross

**A jumper no longer goes through a part or through another wire.** In 3D it
arches higher over what is under it, or bows a little to one side when height
is not enough, and the leg of a resistor or a diode goes up over a part it
crosses. ([#192](https://github.com/repath-sim/repath/pull/192))

### 26 December 2026 — Sketches run twice as fast

**An Arduino takes about half the time to simulate.** Before each instruction the
engine asked every part of the chip if it had an interrupt to serve. It now asks
only after something happened that could make one. What a sketch does is the same,
to the cycle. A circuit where most of the work is in its analog parts gains less.

The engine can also run the ATmega2560 of an Arduino Mega, all 256 KB of its
flash. The board is not in the palette yet.
([#189](https://github.com/repath-sim/repath/pull/189))

### 26 December 2026 — The scope draws only what happened

**A busy logic lane no longer shows a signal that is not there.** Where a net
switches faster than the screen can show, its lane is now a solid band with no
line over it: the line that was there read as a slow square wave. A lane also
stops where the run has got to, as the traces above it do, and with the plot
split each name has a line of its own instead of lying across its trace.
([#191](https://github.com/repath-sim/repath/pull/191))

### 26 December 2026 — Nothing plugs in under a part

**A hole that a part is over now takes nothing.** A potentiometer, a push button
or an LED is wider than its legs, and you could plug a jumper into a hole under
it, or stand one part inside another. The board now refuses both, the layout it
makes for an agent keeps clear of them, and an older circuit that has one says
so. The flat view draws the parts at their real sizes, so you can see which holes
are covered. ([#190](https://github.com/repath-sim/repath/pull/190))

### 26 December 2026 — A link that is too big is refused

**A short link can no longer hang the tab.** Blocks inside blocks could make a
link of a few hundred characters open as a million parts, and a reload opened it
again. repath now counts the parts first, and says so when there are more than it
can open. Files, embeds and the command line do the same. Your own draft always
opens, whatever its size.
([#188](https://github.com/repath-sim/repath/pull/188))

### 26 December 2026 — I²C on the wires

**The scope shows what an LCD or an OLED is being sent.** Put a probe on SDA or
SCL, set the window to 10 ms or less, and it draws the START, the address, each
byte and its acknowledge, the repeated START and the STOP, at the speed the
sketch set with `Wire.setClock`. The module's acknowledge and the bytes read back
from it are on the wire too. They were two flat lines, held high. The sketch runs
as before, to the cycle, and a line that something else holds low now gets no
address answered. Each edge takes time to solve: an OLED that redraws all the
time runs much slower while you look at it this closely.
([#186](https://github.com/repath-sim/repath/pull/186))

### 26 December 2026 — No jumper through a knob

**The potentiometers in the examples no longer sit on a jumper.** In the Nano
dimmer the green jumper went into a hole under the body of the potentiometer, and
in three Uno examples the jumpers touched it. Each one is now further up the
board, and a test keeps every example clear of this.

### 26 December 2026 — An Arduino Nano

**An Arduino Nano is in the palette, and it plugs into the breadboard.** Its two
rows of pins go in on each side of the channel, so each pin has free holes beside
it and a circuit needs no board next to it and no long jumpers. It turns end for
end, and the board says so when some of its pins are off the end.

**It has eight analog inputs.** A6 and A7 are analog only, as on the real one:
`analogRead(A7)` works, and they are not digital pins. A sketch is compiled
for the Nano, with its own `pins_arduino.h`, and a sketch for the Uno runs on it
with no change. The `.hex` file, the serial monitor, the debugger, a link, an
embed and the MCP server work as they do with the Uno.

**It is drawn on the flat board and modelled in 3D,** with its L and PWR lights.
*Nano dimmer on a breadboard*, in the examples, has the full circuit on the
board: a knob on A7 sets the brightness of an LED on pin 9.
([#185](https://github.com/repath-sim/repath/pull/185))

### 26 December 2026 — A DHT22 wired the wrong way

**A DHT22 with its VCC on ground holds its data wire low,** as the module does:
its pull-ups are resistors to VCC, wherever that goes. They were left out of the
circuit, so the pin that reads the wire could read it high.
([#184](https://github.com/repath-sim/repath/pull/184))

### 26 December 2026 — A graphic display

**A 128×64 OLED with an SSD1306,** the 0.96 inch module on I²C, is in the
palette, in white, in blue, or with a yellow band over the blue. It takes the
commands Adafruit's library sends and those of the libraries that draw a page or
a window at a time: addressing, start line, offset, which way up, contrast,
inversion and scrolling. It is dark until the program switches its charge pump
and the display on, and it does not answer at the wrong address, on the wrong
supply or with nothing to hold SDA and SCL high. The more dots are lit, the more
current it draws.

**The displays show their picture on the 3D breadboard too:** the OLED, the 16×2
LCD and the LED matrix, which were dark there.

**A sketch can include `Adafruit_SSD1306.h` and `Adafruit_GFX.h`,** Adafruit's own
libraries, versions 2.5.18 and 2.0.1, in the app and through the MCP server. *Uno
OLED voltmeter on a breadboard*, in the examples, uses them: a knob, the volts it
gives, and the last 128 measurements as bars.
([#183](https://github.com/repath-sim/repath/pull/183))

### 26 December 2026 — Humidity and temperature

**A DHT22, also sold as the AM2302,** is in the palette. A sketch holds its data
wire low and lets go, and it answers with 40 bits by the times in the maker's
manual: humidity, temperature with a sign bit, and a checksum. Turn either one
while the circuit runs. As on the real sensor, an answer gives the measurement
made after the answer before, and a read less than 2 seconds after the last one
fails; the inspector says so. The module has a 5.1 kΩ pull-up, which you can take
away.

**A sketch can include `DHT.h`,** Adafruit's own DHT sensor library, version
1.4.7, with the Adafruit Unified Sensor library it can use, in the app and
through the MCP server. *Uno climate display on a breadboard*, in the examples,
uses it with an LCD.

**A wire that an open-drain or three-state output lets go of rises when it
should.** With only a pull-up on it, the rise could come as late as the next step
of the run.
([#182](https://github.com/repath-sim/repath/pull/182))

### 26 December 2026 — Addressable LEDs

**WS2812B colour LEDs, the ones called NeoPixels,** are in the palette: one, a
strip or a ring, up to 60 on one data wire. They read the bits off the wire by
the times in the datasheet, so a program with the wrong timing gives the wrong
colours, or none. Each takes its own 24 bits and passes the rest on, DOUT chains
one part to the next, and the supply gives the current of the colours shown.
They light on the schematic, on the flat breadboard and in 3D.

**A sketch can include `Adafruit_NeoPixel`,** Adafruit's own library, version
1.16.0, in the app and through the MCP server. *Uno LED ring on a breadboard*, in
the examples, uses it.

**A live run catches up after a burst of work.** A strip of LEDs is sent hundreds
of edges in a millisecond and then nothing for a while; the run now makes up the
time those took, in place of losing it. And an input behind a resistor from a logic
output no longer gives a warning that it floats.
([#181](https://github.com/repath-sim/repath/pull/181))

### 25 December 2026 — Jumpers lie over the holes

**On the flat breadboard, a jumper covers the holes it passes over.** While the
circuit ran, the coloured holes showed through the jumpers and the parts, as if
these went under the board.
([#180](https://github.com/repath-sim/repath/pull/180))

### 23 December 2026 — A debugger for the sketch

**Stop an Arduino sketch at a line, and the whole circuit stops with it.** After
a Compile, **Debug** shows the sketch as it was compiled. Click a line number to
stop there; go on by one line, into a function, or out of it; or pause wherever
the program is. The LEDs, the scope and every voltage stay at that instant, and
when the run goes on it gives the same results as a run that never stopped.

**See what the variables hold.** The global ones, the ones of the function it is
in, structures and arrays, who called whom, the pins and the registers. The
compiler removes some variables and keeps others only for a moment: those say so,
and do not show an old value.
([#179](https://github.com/repath-sim/repath/pull/179))

---

## 0.6.1 — 22 December 2026

### 22 December 2026 — Relays, motors and coils let go cleanly

**A transistor can switch a coil with a diode across it for as long as you
like.** The relay on a breadboard, left running, showed 14 V at the collector on
some releases and stopped the run within twenty seconds: "time step became too
small". A slow 1N4007 across a bare coil stopped it at once. A diode or a
transistor turned off now gives back exactly the charge it stored, so the
collector stays one diode above the supply. The base of a transistor no longer
dips below zero for one sample as it turns off. The motor on a breadboard takes
less than half the work it did, and its winding has the losses of a real one.
([#178](https://github.com/repath-sim/repath/pull/178))

**Also fixed:**

- **A 555 keeps time at high frequency.** At 48 kHz it ran 12 % slow and now runs
  4 % slow, which is about the delay of the real part. An LM393 or an LM339
  answers in the time its datasheet gives.
- **Starting repath never deletes a saved circuit it cannot open.** It said it had
  left one from a newer version where it was, and then deleted it if twenty newer
  drafts were kept.
- **A battery on the 3D board has its own voltage printed on it**, not always 9V.
- **Two coils in series across a charged capacitor share its voltage from the
  first instant.** The point between them started at 0 V.
- **An Arduino timer whose count is written equal to its top runs on to the end**,
  as the datasheet says, where the top is a register.
- **A recorded editing session with copy, paste or duplicate in it plays back
  exactly.**

([#178](https://github.com/repath-sim/repath/pull/178))

---

## 0.6.0 — 22 December 2026

### 22 December 2026 — repath has a version

**repath is at 0.6.0, one number for the app, the command line, the MCP server
and the engine.** The app shows it, with the commit it was built from, at the
bottom of the language menu, where a bug report can quote it. The versions
before it, 0.1.0 to 0.5.0, are the groups below, cut afterwards from the dates
of the entries.
([#177](https://github.com/repath-sim/repath/pull/177))

---

### 22 December 2026 — A page about repath that is a circuit

**The project has a page, at `/about/`, and the page is a circuit.** Press its
switch and the wire rings. A counter counts the ring as three presses, an
Arduino Uno on the same wire does too, and you fix it with a resistor or in the
sketch. All of it is the app's own engine and drawing, running as you read. An
agent's recorded session with the MCP server is played again there, call by
call, and the page's circuit is embedded in it from its own link. Its circuits
open in the app. The app stays where it was, and so does every link.
([#159](https://github.com/repath-sim/repath/pull/159))

---

### 22 December 2026 — A DC motor, and a relay on the breadboard

**The DC motor** is in the palette, from four figures of its datasheet: rated
voltage, no-load speed, no-load current and stall current. It spins up, runs on
when the supply opens, slows under a load, and stalls. The load is a knob on the
part while it runs, and its speed is written beside it.

**The motor and the relay lie beside the breadboard**, with jumpers to them. *Uno
motor on a breadboard* and *Uno relay on a breadboard*, in the examples, drive
each through a transistor. Take out the relay's diode to see the spike of its
coil. A relay's NO or NC left open no longer gives a warning.

**A transistor that switches a relay or a motor runs over a long window.** With a
second or more on screen it stopped with "the time step became too small".
([#175](https://github.com/repath-sim/repath/pull/175))

---

### 22 December 2026 — Diodes and transistors on the breadboard

**The diode, the NPN, the PNP and the NMOS plug into the breadboard**, flat and
in 3D. A diode is glass or black by its preset, with the band at its cathode. The
transistors are in the TO-92 case, with the legs in the order of a 2N3904, a
2N3906 and a 2N7000: from the left, with the flat side to you, emitter, base,
collector, and source, gate, drain.
An embedded circuit no longer downloads the examples, which it never shows.
([#172](https://github.com/repath-sim/repath/pull/172))

---

### 22 December 2026 — A charged capacitor across a coil starts with no current

**A capacitor's initial voltage no longer starts a current in the inductor
across it.** 1 µF charged to 1 V, across 1 mH and 1 Ω, started with 1 A already
flowing and swung to 31 V. An inductor now starts with the current it has at
rest, and that circuit rings down from 1 V as it does on a bench.
([#176](https://github.com/repath-sim/repath/pull/176))

---

### 22 December 2026 — What follows an edge is drawn right

**A circuit that answers an edge in a few steps no longer reads low.** The
first steps after an edge were as long as the run allows, whatever the circuit
did in them. A 1.5 Ω, 1 mH and 2.2 µF ring that peaks at 9.48 V after a 5 V
step read 7.33 V in a 5 ms run and 5.04 V in a 100 ms one, and an RC with a
time constant near the step was up to a fifth of the edge off. Those steps are
now as short as the answer needs: the ring peaks at 9.48 V in all of them, and
the RC is within a hundredth. The time a run takes hardly changes, except in
circuits that are all edges: the Uno's LED matrix takes about 1.6 times as long.
A pin that becomes an output also starts from the voltage it is at, and no longer
gives a pulse of half the supply first.
([#174](https://github.com/repath-sim/repath/pull/174))

---

### 22 December 2026 — Build on the 3D board by finger

**One finger builds, two move the view.** A finger on a part, a leg or a jumper edits,
as a mouse does, and a finger on a hole with the jumper tool in hand starts a jumper.
On bare table it pans, once it moves. Two fingers pinch to zoom about the middle of
them, turn to turn the view about the point under that middle, and move together:
up and down tilts the view, sideways pans it. Whether it is a tilt or a pinch is
decided on the first 12 px and holds until the fingers lift. A second finger that
lands during an edit calls the edit off.

**A magnified view above the finger.** While a finger drags a leg or a jumper end, a
square above it shows the same board from straight above, larger, centred on the end,
with the holes it would take framed. A fingertip hides the hole under it, and at an
angle it hides the ones behind it too.

**A narrow window opens from above.** Where a hole is smallest the board opens on Top.

([#173](https://github.com/repath-sim/repath/pull/173))

---

### 22 December 2026 — An AI agent can work the circuit and hold it to a limit

**Ask an AI agent if the button works, and it presses it.** While a circuit
runs, the agent can now press buttons, throw switches, turn a potentiometer and
change a supply, each at its time. It can sweep a source, for the threshold of a
stage or the curve of a diode.

**And it can say what the circuit has to do.** "D1 between 8 and 12 mA", "a
corner from 0.9 to 1.1 kHz": the answer says which held and what each was. The
same works without an agent: `repath run --question` ends with an error when a
limit is not kept, so a script can test a circuit.

The Arduino core is kept between sessions, so only the first sketch ever waits
for all of it. How to connect Claude Code, Claude Desktop, Cursor and VS Code is
in [cli/README.md](cli/README.md).

Also, on a schematic, a net name on one pin alone is now kept, and a logic
signal whose cycles are not alike is given no frequency.
([#171](https://github.com/repath-sim/repath/pull/171))

---

### 22 December 2026 — An ultrasonic distance sensor

**The HC-SR04** is in the palette, for the schematic and beside the breadboard.
Pulse TRIG for 10 µs and ECHO is high for 58 µs for each centimetre. Turn the
distance on the part itself while it runs, from 2 cm to past the end of its
range, where no echo comes back. *Uno distance sensor on a breadboard*, in the
examples, prints it on serial, and `pulseIn()` reads it in your own sketch.
([#170](https://github.com/repath-sim/repath/pull/170))

---

### 22 December 2026 — A servo, an LCD and an LED matrix beside the breadboard

**The modules go on the breadboard's table.** The servo, the 16×2 LCD and the
8×8 matrix lie over the board at their real size, each with its pins in a row,
and jumpers go from them to the board or straight to the Uno. The text, the dots
and the horn move on the flat board as they do on the schematic. *Uno servo on a
breadboard*, in the examples, turns a servo with a knob.
([#167](https://github.com/repath-sim/repath/pull/167))

---

### 22 December 2026 — Build on the 3D board

**A circuit can be built in 3D.** With the board shown in 3D the palette is on:
drop a part on the hole it is over, move it by its body, bend a leg by its end,
run a jumper from a hole to another, move a jumper's end or its bend, turn a
part with R, delete it with Delete, and undo any of it. They are the tools of the
flat board, so what a gesture does is the same in both, and a circuit built in
one is the same file in the other.

**What you hold is shown where it will land.** A part in the hand is drawn lifted
above the board, with its legs clear of the holes, and the strips and holes its
legs would take are framed. A hole that would refuse a leg is framed in red.
A jumper being run arches from where it starts to the hole under the pointer.

**The camera never fights an edit.** A press on a part, a leg or a jumper edits,
and what you grab stays under the pointer. A press on bare table, the middle
button, Alt, the right button and Ctrl turn or move the view. The wheel zooms,
but not while something is in the hand. Escape calls a gesture off and leaves
nothing behind.

**Four pointer faults are gone from both views.** A finger held back was replayed
when the browser cancelled it. A drag was counted from the last move, so a slow
hand never started one. A pan moved the view before the pointer's place was read.
A pointer the browser took away left a gesture half done.

([#166](https://github.com/repath-sim/repath/pull/166))

---

### 22 December 2026 — No frequency for a trace that has none

A ring that starts again on every edge of a square wave was given one frequency:
the mean of the ring and of the waits between, which belonged to neither. A
3.4 kHz ring on a 100 Hz square read 709 Hz. Now the scope and `repath run` give
a frequency only where the cycles are alike. Zoom in on the ring, or make the
run shorter, to read it.

---

### 22 December 2026 — A temperature sensor

**The TMP36 and the LM35**, the three-legged sensors of a first Arduino kit, are
in the palette, for the schematic and for the breadboard. Turn the temperature
with a knob, on the part itself while it runs, from −40 to 125 °C, and OUT
follows: 10 mV for each degree. It gives as little current as a real one, so an
LED on its output does not light. *Uno thermometer on a breadboard*, in the
examples, prints the temperature on serial.
([#164](https://github.com/repath-sim/repath/pull/164))

---

### 22 December 2026 — In eight languages

**repath speaks Spanish, Brazilian Portuguese, French, German, Japanese, Hindi and
Arabic, besides English.** It starts in the language the browser asks for. The
language menu in the toolbar changes it, and so does the command palette; this
device remembers. The parts, the examples, the inspector, the scope and what the
app says of a circuit are translated, and search finds a part by its name in the
language, by the other names people give it (*condensador*, *resistencia*) and by
its English one. In Arabic the page is mirrored; the drawing, the plots and the
values are not. A saved circuit, a link and a run are the same in any language.

No native speaker has read the translations yet, and the menu says so.
Corrections are welcome, a single word too: CONTRIBUTING says how. What the
engine and the Arduino compiler say is still in English.
([#168](https://github.com/repath-sim/repath/pull/168))

---

### 22 December 2026 — Take the drawing out as an SVG

**File → Export as SVG** writes the schematic as a file that opens as a picture
and reads as text: every part, wire, designator and value in it by name. The
shapes are the ones the editor draws with, so the file and the screen agree, and
it is vector — a print or a rasteriser gets the drawing at any size.

That is the point of it beyond printing. A screenshot needs something that can
see; a drawing in plain text can be read, diffed, and checked against a netlist
by anything that can read a file.

[#114](https://github.com/repath-sim/repath/pull/114)

---

### 22 December 2026 — A live circuit in your own page

**A circuit can go in a web page, and run there.** Copy embed code, beside
Share, makes an iframe to paste in a blog, a lesson or documentation. A reader
runs the circuit, throws its switches, turns its knobs, sees its scope, and
opens it in repath to change it. It pauses when it is scrolled away, does not
take the wheel or the finger from your page, and stores nothing. How it works
and what it can be told: [docs/embed.md](docs/embed.md).
([#148](https://github.com/repath-sim/repath/pull/148))

---

### 22 December 2026 — Currents at the pins of a pasted subcircuit

**A `.subckt` whose elements write a port in other capitals shows its current.**
SPICE reads `in` and `IN` as one node, and the simulation did too, but the
drawing matched the letters: that pin was drawn as carrying nothing.
([#158](https://github.com/repath-sim/repath/pull/158))

---

### 22 December 2026 — A model card keeps its temperature parameters

**`EG`, `XTB` and `TNOM` on a `.model` card are used.** They were dropped without
a word: a Schottky diode with `EG=0.69` followed silicon's 1.11 eV and read
0.095 V at 77 °C where SPICE gives 0.168 V. `XTI`, and the `EG` of a transistor,
are named as not modelled when they differ from the value the engine uses. A
transistor in a pasted `.subckt` has a gain that does not move with temperature
unless its card says so, as in SPICE.
([#157](https://github.com/repath-sim/repath/pull/157))

---

### 22 December 2026 — Currents that agree at any voltage

**A diode, a MOSFET or a transistor carries the current of the parts in series
with it, whatever the voltage.** A run could stop solving a step while a
junction was still some millivolts out, and the higher the supply, the further
out: a diode between two resistors on 300 V read 7.7 mA in a loop of 1.5 mA, and
a high-side switch at that voltage read 14 % low. At 5 V the diode was 0.6 %
out. They now agree to about a tenth of a percent.
([#151](https://github.com/repath-sim/repath/pull/151))

---

### 22 December 2026 — An AI agent can program the Uno

**"Blink an LED with an Uno" now works from start to finish.** An AI agent can
write the sketch, compile it with the same compiler the app has, put it in the
Uno and run it. It sees what the sketch printed, how often each LED blinked and
what the sketch used that is not simulated. A sketch that does not compile
changes nothing, and the agent gets the compiler's messages.
([#152](https://github.com/repath-sim/repath/pull/152))

---

### 22 December 2026 — The 4511 and the 7447 show what the real ones show

**A 6 has no top bar and a 9 has no bottom one**, as the datasheets of both
parts draw them. For the codes 10 to 15 the 4511 goes dark and the 7447 shows
its own signs; before, both lit a mix of bars.

**The blanking pin of a 7447 wins over its lamp test.** With BI low every
segment is off, whatever LT says. On the 4511 it is the other way round, and
stays so.
([#155](https://github.com/repath-sim/repath/pull/155))

---

### 22 December 2026 — Symbols you can tell apart

**Every chip in the palette shows what it does.** Eighty of the eighty-one were
the same empty box. Each now carries its gate, or a word such as CTR, MUX or
RAM, or a shape such as an op-amp or a switch. The gates follow the ANSI, IEC and
GOST selector.

**Palette icons are larger, centred and never cut off.** The seven-segment had
lost two edges and a lead. The LCD, the LED matrix and the bar graph were grey
patches, and the IEC gates were boxes with a mark too small to read.

**Some symbols were wrong, and are right now:**

- The body of an NMOS or a PMOS is tied to its source. It ended in the air. The
  channel is visibly broken, which is what marks an enhancement device.
- The inputs of an XOR or an XNOR stop at the gate instead of running through its
  second curve. The middle input of a three-input OR reaches the gate.
- An IEC three-state buffer has the ▽ that says so, and its EN is clear of the edge.
- A supply is one arrow, not a rail with an arrowhead loose above it.
- A zener's bar is bent at a slant, so it is not taken for a Schottky's.
- The + of a battery is clear of the battery's name, and the text inside boxes is
  centred.

No pin moved: every saved drawing connects as it did.

[#149](https://github.com/repath-sim/repath/pull/149)

---

### 22 December 2026 — An AI agent can build a breadboard, and look at it

**Ask an AI agent for a circuit on a breadboard.** It says what is joined, and
repath chooses the holes and the jumpers: parts along the current, 0 V and the
supply on the rails. It can also put a leg in a hole you name, or copy a board
you have in front of you, jumper by jumper. A later change moves only the parts
it must. The agent can now also see a picture of any circuit, schematic or
breadboard, as the app draws it. `repath draw` saves one from a terminal.
([#146](https://github.com/repath-sim/repath/pull/146))

---

### 21 December 2026 — The 3D preview looks like a real board

**Parts look like the ones on your desk.** You can see into an LED: its die,
its two posts, and which one is the cathode. Lit, it is the brightest thing on
the board. Metal shines, wires are round and bend without corners, holes have
depth, and each part casts a shadow on what it stands on. The battery has its
label, with `+` and `−` at the snap each is by. A ceramic capacitor has its
code: 104 is 100 nF.

**The Uno's pins can be read from the front.** Each name is also on the
outside of its header, and what stands on the board is there: the USB socket
with its opening, the jack, the chip in its socket, the crystal.
([#142](https://github.com/repath-sim/repath/pull/142))

---

### 21 December 2026 — Flip a part over

**H flips the selection left to right, and Shift+H top to bottom**, from the
drawing or the command palette. Turning a symbol reaches four of the eight ways
it can face; the other four are reflections — an LED hung under a rail, a diode
that reads better flipped than turned, the right-hand side of a symmetric
arrangement.

**A flip changes the drawing, never the circuit.** The selection reflects about
its own centre, wires and all, so what comes out is what was on screen seen in a
mirror and every wire stays on the pin it was on. Where the reflection would
rewire something — a transistor's collector and emitter trading nets, a diode's
ends swapping — the flip is undone with a notice rather than kept. A resistor, a
capacitor, an inductor, a fuse or a lamp has the same metal at both ends and
flips freely — unless it starts with a state, which has a sign — and so does any selection taken as one figure with its wires.
Displays do not flip: their digits would read backwards.

Saved files and links carry the flip, in format v4; an older build refuses a file
that has one rather than quietly dropping it. A single wired transistor is the
one part that cannot be flipped on its own yet; that limitation is in
`BACKLOG.md`.

[#113](https://github.com/repath-sim/repath/pull/113)

---

### 21 December 2026 — Circuits by an AI agent

**An AI agent can make, check, run and share a circuit.** repath is now also an
MCP server, for Claude, Cursor and others. The agent names the parts and what
each pin is on, and repath draws the circuit. It measures the run in numbers,
changes values, and gives you a link or a file to open in the app. For now it
makes schematics. Breadboards it can read, run and measure.

It is run from a checkout, and works in one folder that you name. See the README.
([#144](https://github.com/repath-sim/repath/pull/144))

---

### 21 December 2026 — repath from the command line

**A circuit can be checked and run without the browser.** `repath check` lists
what is wrong with a file, and `repath run` simulates it and prints levels,
averages, currents and frequencies, or the corner of a filter. It reads the
files the app saves. For now it is run from a checkout: see the README.

**A circuit can be written as text.** `repath build` takes a description of the
parts and what each pin is on, and makes a file the app opens, drawn and
labelled.

**A label that names a wire is not a mistake.** One label on a wire between two
parts says what the net is called, and no longer warns that it joins nothing.
([#141](https://github.com/repath-sim/repath/pull/141))

---

### 21 December 2026 — A capacitor that can start charged

**A capacitor has an initial voltage, and an inductor an initial current.** Set
either in the inspector and the run starts with that part in that state, as
though it had been charged on the bench. Zero, the default, leaves the start to
the operating point, which is what every circuit got before.

It is the difference between a drawing and a circuit for anything with a still
answer and a moving one. A symmetric astable answers the DC solve with both
transistors conducting and sits there for ever, because the parts on screen are
exactly equal; seed one capacitor at a volt and the same drawing runs. Measured
on the astable in the circuits lab: 210 Hz in the browser, against 211 Hz from
the same netlist run headless and 212 Hz from ngspice.

[#112](https://github.com/repath-sim/repath/pull/112)

---

### 19 December 2026 — Hover and select in the 3D preview

**The 3D preview answers the pointer.** A hole under the pointer says its
name and what is connected to it, and every strip on its net is framed. A
click selects a part or a jumper, and the inspector shows it. A drag still
moves the camera.
([#136](https://github.com/repath-sim/repath/pull/136))

---

### 19 December 2026 — Real parts in the 3D preview

**The 3D preview shows the parts as they are.** A resistor has its colour
bands, an LED its flat side by the short leg, a push button its cap, a trimmer
its slot turned to its value. The Uno has its print, its USB socket, its jack,
its chip and its two lights. A jumper has a sleeve and a pin at each end.

**The 9 V battery is its real size.** It was drawn a quarter of its size
beside the board. It is now 48.5 mm long in both views, with its snaps on one
end. No saved circuit changes: a battery's place was never stored.
([#135](https://github.com/repath-sim/repath/pull/135))

---

### 19 December 2026 — A first look at the breadboard in 3D

**A board can be looked at in 3D.** Over the canvas of a breadboard, 3D
preview shows the board, the Uno, the parts and the jumpers as solids under a
camera you move: drag to move, right drag to turn, wheel to zoom, and Top,
Angle, Low and Fit to go to a set view. It is a preview: the parts are simple
shapes, and the board is built and run in Flat, which stays the default. The
3D code is downloaded only when you choose it.
([#134](https://github.com/repath-sim/repath/pull/134))

---

### 19 December 2026 — Open a breadboard as a schematic

**Turn the schematic of a board into a drawing you can edit.** In the
Schematic view of a breadboard, Open as schematic puts the drawing in place of
the board. It is then an ordinary schematic: its labels and ground symbols are
parts, and everything can be moved, wired and deleted. The board is gone from
the circuit; Ctrl+Z brings it back. The command is also in the File menu and
in the command palette, and it waits for the run to stop.
([#132](https://github.com/repath-sim/repath/pull/132))

---

### 19 December 2026 — See a breadboard as a schematic

**A circuit on a breadboard has a schematic view.** A Board / Schematic switch
sits over the canvas. The schematic is drawn from the board: the parts in the
board's order from left to right, supplies as labels, ground as ground
symbols, and the Uno as its own symbol with a label on each pin that has a
jumper in it. It is only looked at: click a part to see it in the inspector,
and during a run press a push button or turn a knob there as on the board.
The run goes on when you switch, and the voltages, currents and probes are the
board's. Every change is made on the board, and the drawing follows. The view
is not saved and is not a step to undo; a circuit opens on its board.
([#130](https://github.com/repath-sim/repath/pull/130))

---

## 0.5.0 — 18 December 2026

### 13 December 2026 — Write and compile an Arduino sketch in the inspector

**Select an Arduino Uno or an ATmega328P and write its sketch in the
inspector.** A new chip's Sketch box starts with Blink. Compile builds it in
your browser and loads the program onto the chip, so there is no Arduino IDE
and no .hex file to carry across. The sketch is saved with the circuit. Wire,
SPI, Servo, EEPROM, SoftwareSerial and LiquidCrystal_I2C can be included, so
the servo, the LED matrix and the 16×2 LCD can be driven from a sketch. The
first Compile downloads the compiler, about 14 MB, and builds the Arduino core
for the chip's clock. After that, Blink builds in under a second; the libraries
a sketch includes are built again each time, so one with Wire, SPI and the LCD
takes about 4 s.

Each Arduino Uno example carries the sketch it runs, so Compile on an example
builds that example's own program. Set `VITE_COMPILER_URL`
when building to load the compiler from another address than the site's own
`/avr/`; the host must allow cross-origin reads.

[#111](https://github.com/repath-sim/repath/pull/111)

---

### 12 December 2026 — Net labels, and supplies that join by name

**Join two points with a name instead of a wire.** The palette has a net
label. Put one on a pin, give it a name in the inspector, and every label of
that name on the drawing is the same net, as if a wire ran between them: a
clock, a bus line or a 5 V rail no longer has to be drawn across the page. A
new label is named for itself (`NET1`) and joins nothing until it is renamed
or copied. A label named GND is on ground. The net takes the label's name in
the scope's signal list. A label that joins nothing is reported, since that
is most often a name typed two ways.

**Supply symbols of one name are one rail.** Every supply named `VCC` is one
net held by one source, and a supply with no name is named after its voltage,
so three 5 V symbols are one 5 V rail rather than three. Two supplies of one
name at two voltages are refused, naming both: "PWR1 and PWR2 are both named
VCC but set to 5 V and 3.3 V." A label of the same name joins the supply.

**A name stays on its own sheet.** The inside of a block is a sheet of its
own: a label in it joins only the labels in the same copy of the block, and
a port is still the way through the box's edge. Boxing up a label whose
namesake stays outside is refused, since the box would cut the net. Supplies
are the exception, as the rail they stand for reaches everywhere. So a paste
inside a block is refused when its supplies would join two rails of the
drawing or of another block, as one on the drawing is. A wire or a voltage
inside a block that puts a supply on a rail held at another voltage outside
is reported there, as it is on the drawing. A port is not placed where the
new pin it gives every copy of the block would land on a wire outside.

Drawings from before read as they did, with one difference: supplies at the
same voltage in different places are now one net with one source. Every
point is at the voltage it was at, so a run gives the same answer, but the
scope lists that rail once, and the rail's current is read at the first of
its symbols.

[#126](https://github.com/repath-sim/repath/pull/126), [#127](https://github.com/repath-sim/repath/pull/127), [#129](https://github.com/repath-sim/repath/pull/129)

---

### 12 December 2026 — Circuits on a breadboard

**Build a circuit on a breadboard, the way it goes together on the bench,
and run it.** File, New breadboard gives an 830-hole board with its four
rails. The palette then offers what plugs in: resistors, LEDs, ceramic
capacitors, push buttons, potentiometers, a 9 V battery on flying leads,
and an Arduino Uno that sits beside the board. Drop a part and its legs go
into the holes under it, with the strips they join lit before you let go.
Drag it to move it, drag a leg end to bend that leg, press R to turn it.
Drag from a hole to draw a jumper, choose its colour in the inspector, and
double-click it to put a bend in it. A resistor shows its value in colour
bands. Every edit goes into the trace by hole name (`plug R1 c12 c16`), so a
board can be reported and replayed like a drawing.

**The board runs on the same engine as a schematic, and shows the run where
it happens.** Strips are tinted with their voltage, LEDs glow and burn out,
the Uno's L and ON LEDs light, a button is held with a press and a pot turned
with a drag. Hover a hole and everything it connects to lights up, with the
hole's name, the net and its voltage. During a run a click picks a part or a
jumper to read in the inspector, the Uno with its serial output among them.
With no Uno on the board, the battery's minus lead is 0 V, as the black probe
would be.

**The board says what is wrong, in its own words.** Both legs of a part in
one strip, a part shorted through a jumper, a push button turned the wrong
way, a leg alone in its strip or not plugged in, a jumper one hole off, a
rail that nothing powers, a battery with no path to 0 V and an LED the wrong
way round are listed under "Check the board" in the issues box: "Both legs of
R1 are in strip 12 a-e, so no current goes through it." Each one is marked on
its strips; hover it to light it, click it to select the part. A failed run
marks the strips of the nets it names.

**Four examples to start from:** an LED on a battery, and the Arduino Uno
with an LED blinking on pin 13, a button with a pull-down lighting that LED,
and a potentiometer on A0 whose reading goes to the serial monitor as you
turn it.

Files and links are now written as format 3. A board needs it, and a build
from before it would open a board as a pile of unwired parts, so an older
tab refuses every new link and asks for a reload, as it did for format 2.

Not yet: a schematic made from a board, current dots on the board, split
rails, the 400-hole board, the power module, chips on the board and scope
probes on a hole. Traces are named after nets until then.

[#120](https://github.com/repath-sim/repath/pull/120),
[#121](https://github.com/repath-sim/repath/pull/121),
[#122](https://github.com/repath-sim/repath/pull/122),
[#123](https://github.com/repath-sim/repath/pull/123),
[#124](https://github.com/repath-sim/repath/pull/124),
[#125](https://github.com/repath-sim/repath/pull/125)

---

### 11 December 2026 — A MOSFET gate that charges like a real one

**A MOSFET whose `.model` card gives an oxide thickness now has a gate that
follows the operating region.** With `TOX`, `W` and `L` on the card, the
channel's charge moves between the bulk, the source and the drain as the
device turns on, the way SPICE's level 1 model does, with the card's `CGSO`,
`CGDO` and `CGBO` overlaps on top. Drive the gate with a constant current and
the gate charge curve now looks like the one on a datasheet: a Miller plateau
where the drain falls, and a shallower slope after it, because the channel
fully on adds the whole oxide to the gate. A part without oxide data on its
card, and every part placed from the palette, keeps its constant gate
capacitances. Two exceptions, both overlaps that used to be ignored and are
now read as SPICE reads them: a card with `CGBO`, `W` and `L` adds `CGBO·L`
across gate and source even without `TOX`, and a MOSFET inside a pasted
subcircuit with no `W` or `L` anywhere now takes SPICE's default 100 µm for
its `CGSO`, `CGDO` and `CGBO`. Such a drawing can switch a little slower than
it did; remove those parameters from the card to get the old result.

[#118](https://github.com/repath-sim/repath/pull/118)

---

## 0.4.0 — 21 November 2026

### 21 November 2026 — Shorter, plainer interface text

**Every label, hint, toast and error now says what you need and stops.** Text
that repeated what the screen already showed is gone; what is left keeps the
units, limits, pin maps and file formats, uses one word for one thing (a part,
the circuit, a program), and errors still name the part and the reason.

[#108](https://github.com/Agustin-Delgado/repath/pull/108)

---

### 21 November 2026 — A run you can operate but not rearrange, and a knob for the pot

**While a circuit runs, the drawing holds still.** A drag no longer moves a
part, the palette greys out, and a note at the foot of the drawing reads
"Running. Stop to edit." What still works is what you would touch on a
powered bench: throw a switch, hold a button, turn a knob, set a value the
running circuit takes in place, add a probe, pan, zoom and select a part to
read it. Stop gives the drawing back.

**A potentiometer turns with a knob.** In the inspector, drag it, scroll it,
use the arrow keys, or double-click it to type a percentage. It shows the
resistance on each side of the wiper. During a run, drag or scroll the pot
on the drawing itself and the circuit follows. The symbol draws the wiper
where it is set. A variable capacitor turns the same way.

[#107](https://github.com/Agustin-Delgado/repath/pull/107)

---

### 21 November 2026 — A run stays smooth however often you press a button

**Pressing a button again and again during a run no longer makes it lag.**
On the Arduino Uno blink example, every press of the button made each later
frame a little slower, until after a hundred or so frames took three times as
long and the drawing stuttered, and it stayed that way after you stopped
pressing. A run now keeps a steady frame rate through hundreds of presses,
with no pauses. On a machine too busy to keep up, the run goes slightly slower
than real time instead of freezing. The inspector says how many times a part
was operated and lists only the last few, rather than every one. And the
drawing no longer goes blank while you resize the window or drag a panel's
edge.

[#109](https://github.com/Agustin-Delgado/repath/pull/109)

---

### 21 November 2026 — Every control on the same component library

**The buttons, boxes, tabs and folding headings are now all
`@human-kit/ui`, at its first stable line, 1.5.3.** Nothing should look
different. What changes is underfoot: the Parts and Examples tabs are
one stop for Tab, with the arrow keys between them; the shelf headings and
*More settings* say which panel they fold; the search boxes' cross is no
longer a stop of its own, since Escape already empties the box; the
*Symbols* heading in the phone menu names its group for a screen reader; and
closing the Ctrl+K palette with Escape puts the focus back where it was,
rather than at the top of the page.

[#106](https://github.com/Agustin-Delgado/repath/pull/106)

---

### 21 November 2026 — Large circuits run in a fraction of the time

**A circuit of hundreds of parts no longer slows to a crawl.** The engine used
to solve every step as if each node in the drawing were wired to every other
one, so doubling a circuit made each step up to eight times slower. It now
works only with the connections that are actually there, and works out the
order to take them in once per circuit rather than once per step. A ladder of
a thousand resistors and capacitors runs about five times faster, a mesh of
1700 parts eight times, a board of 48 counters lighting LEDs six times, a
chain of 80 transistor stages five times; an AC sweep of that ladder went from
nearly a second to twenty milliseconds. Circuits the size of the examples run
as before, and the answers agree with the old ones to the last figure any plot
shows. A failed solve still names the node and the parts to blame, however
large the circuit around them.

[#103](https://github.com/Agustin-Delgado/repath/pull/103)

---

### 21 November 2026 — Current-controlled sources

**A vendor op-amp model that needs `F` and `H` now builds.** A `.subckt` can
use SPICE's current-controlled current source (`F`) and current-controlled
voltage source (`H`), each reading the current through a voltage source of the
same definition, as SPICE scopes it, in any case and across continuation
lines. Those are what the classic macromodels hang their gain stage and their
output current limit on: a 741 in the structure vendor libraries were built
on imports whole, amplifies by the gain its feedback sets, stops short of its
rails and holds a shorted output to the 40 mA its limiter sets. A line reading
a source the definition does not have, or one written as a polynomial, is
named rather than built.

**Both are parts on the drawing too**, under *Sources*: a diamond with an
arrow for the current, with plus and minus for the voltage. Pick which voltage
source or battery it follows in the inspector, and set its gain or its
transresistance; the drawing prints it as `2 × I(V1)`. The current is read as
SPICE reads it, into the source's + terminal, so a 0 V source in a branch is
an ammeter, and a part that is not a source is refused with that advice. The
choice follows a rename, a copy pasted with its source reads the copy, and
inside a block each copy reads its own.

[#101](https://github.com/Agustin-Delgado/repath/pull/101)

---

### 21 November 2026 — A trigger, and the spectrum of a trace

**A repeating waveform holds still.** The scope has a trigger, beside the
traces under *Trigger*. Auto holds the screen on each rising (or falling) edge
of the trace you pick and rolls as before when there has been none for a
screen; Normal shows only what a trigger caught and keeps the last one; Single
catches one and stops the run, and *arm* waits for the next. The level sits
halfway between the trace's extremes until you type one, and the hysteresis —
how far back past the level the trace has to go before it can fire again, so
noise on a slow edge fires once — is 2% of its swing until you type that. A
holdoff ignores everything for a while after each trigger, which is how a
burst is caught on its first pulse every time, and *pre* says how much of the
screen comes before the trigger. Where it fired is marked at the top of the
plot, and the level on its right edge.

**And the spectrum of a trace, without leaving the app.** *fft* opens it under
the scope: the screen, a whole number of periods, or everything in memory, as
peak volts or dBV, so a 1 V sine reads 1 V and 0 dBV, through a rectangular,
Hann, Blackman-Harris or flat-top window. The strongest tones are marked and
listed with their frequency and level, and the THD of the strongest is given,
counting to the 10th harmonic — or, if the span is too short for its harmonics
to be told apart through that window, how many periods it needs. The DC level
is given on its own rather than spread over the lowest bins. A bar along the
foot of the scope shows the stretch being transformed. Both are kept with the
circuit, in files, links and drafts; a circuit that never used them saves no
differently.

[#99](https://github.com/Agustin-Delgado/repath/pull/99)

---

### 21 November 2026 — One look, everywhere

**The whole app now follows a single design system.** Text comes in four
sizes instead of nine, the smallest a little larger than before, and the dim
grey used for hints and labels is now readable on every surface it sits on,
buttons and highlighted rows included. Buttons, menus, the command palette and
toasts share one set of corners, shadows and a focus ring you can see from
across the room; fields light up while you type in them, and a click gives a
little under the pointer. Wiring warnings are amber rather than the selection's
yellow, so a warning no longer looks like something you selected. Probes get
a new set of eight colours, picked so that every pair stays distinct for
readers with any of the three common kinds of colour blindness, and none of
them is the selection yellow any more. The Bode plot's finer gridlines are
fainter instead of darker, and at exactly 900 px wide the header and the phone
controls now agree on which layout they are in.

[#100](https://github.com/Agustin-Delgado/repath/pull/100)

---

### 21 November 2026 — Every change is now tried in a real browser

**Before anything is published, a browser opens the site and uses it.** Every
example is opened and run, and has to put traces on the scope without an
error. Parts are placed from the palette and from Ctrl+K, wired, edited,
renamed, deleted, copied, undone and boxed into a block that is opened by
double-clicking it. Run, Stop, Resume and Reset are pressed; a probe dropped on
a wire has to show up on the scope, and turning a resistor while the circuit
runs has to move the reading. A share link is opened in a second tab and has to
hold the same circuit; so does a saved file opened again. And the page is
checked at three widths for anything spilling off the side. The three bugs that
were found by hand this way before — the live overlay going dark, a double
click that never registered, a probe that stopped the whole circuit compiling —
each have a check of their own now.

**At exactly 900 pixels wide the toolbar and the panels agree.** The panels
turned into drawers at 900 px while the toolbar still showed its wide layout,
so a window that size had a phone's bottom bar, no *More* menu, and the full
toolbar crammed above it. All of them now count 900 px itself as narrow, and
the browser checks hold the line there: narrow at 900, wide at 901.

[#102](https://github.com/Agustin-Delgado/repath/pull/102)

---

### 21 November 2026 — repath gets a face

**repath has a logo: a lowercase r whose arm is a step response**, rising,
overshooting, ringing and settling, in a stroke that runs from blue to green.
It sits beside the name in the header, in the browser tab, on the home screen
when you add repath to a phone, and on the card a link to repath unfolds into
when you paste it in a chat or a post — which until now showed no picture and
no description at all. The whole kit, with the rules for using it and the
scripts that draw every file, is in the repository under `brand/`.

[#104](https://github.com/Agustin-Delgado/repath/pull/104)

---

### 21 November 2026 — A DC sweep, for I-V curves

**Run can now sweep a source instead of running in time.** Pick *DC sweep* as
the analysis, choose which voltage source, current source, battery or supply
to turn (the first one drawn, unless you say otherwise), and give it a start,
a stop and a step. Run solves the circuit at every value and plots what each
probed net sits at, and what each part you tick under *Currents* carries,
against the swept value, volts above amperes. That is how an I-V curve is
drawn: the new *Diode I-V curve* example walks a diode from 0 to 1.2 V and
shows the current doing almost nothing, then everything. A step of the wrong
sign, a step of zero, or more than 5000 points is refused with the reason,
before anything is solved. The sweep is kept with the circuit, in files, links
and drafts; a circuit that never used it saves no differently.

[#98](https://github.com/Agustin-Delgado/repath/pull/98)

---

### 21 November 2026 — Serial on the chip's own baud clock

**A byte goes out when the chip's baud clock says, not the instant it is
written.** The ATmega328P's serial port runs off a baud-rate generator that
ticks all the time, whether or not anything is being sent. A byte written to
an idle port used to go out at once; now its start bit waits for the next edge
of that clock, up to one bit later, as on the chip. Received bytes are sampled
on the same clock's ticks, so where an incoming start bit falls between two
ticks now shifts its samples the way it does on a real board. Bytes sent back
to back still follow each other with no gap.

[#94](https://github.com/Agustin-Delgado/repath/pull/94)

---

### 21 November 2026 — A step that turns out too long is taken again

**A 555 blinks at the same rate every cycle.** Its capacitor now turns round
within a millivolt of a third and two thirds of the supply, every time. Before,
each comparator trip was crossed in one long step, so the capacitor overshot by
up to 36 mV, and no two periods came out the same length. The same goes for
anything that switches without a source edge or a logic edge to announce it:
a comparator, a transistor coming out of cutoff, a diode starting to conduct.
The solver used to size each step from the steps before it, so it could not
see an onset that started inside the step. Now it checks every solved step
against its own error estimate. When the step was too long, it takes it again
shorter, before anything downstream (the logic, the chip, the screen) has used
it.

**And at the rate its parts give.** The blinker's period now comes out within
a tenth of a percent of what its resistors and capacitor give. It is the same
whatever the timebase and on whatever machine. Before, it ran 1.3 % slow at the
editor's timebase. A capacitor sitting still on the chip's reference was
mistaken for one ringing, and that switched the timing capacitor onto a less
accurate integration rule. How slow it ran then depended on the timebase and on
the computer's rounding.

It costs little where nothing switches. On circuits that do, it pays for the
accuracy. The 555 blinker takes 1.6 times as many steps, the Arduino blink
1.2 times. The LED matrix takes fewer steps than before.

[#95](https://github.com/Agustin-Delgado/repath/pull/95)

---

### 21 November 2026 — A chip's supply legs carry its current

**The VCC wire of a chip now carries what the chip takes.** A 74HC04 lighting
an LED draws the LED's current in at its VCC leg, and an output sinking a load
sends it out by GND; an op-amp in a package does the same through V+ and V−,
and its inputs' bias current returns through them too. On top of that, every
package draws its own quiescent current off its datasheet: 3 mA for a 555,
0.7 mA for an LM358, a couple of microamps for a 74HC gate, milliamps for 74LS,
about 10 mA for an ATmega328P at 16 MHz. So a supply's reading is the sum of
the parts on it, and the current overlay animates the supply wires with the
engine's own figures instead of leaving them still.

Nothing about the outputs changed: they reach the same levels as before. What
one figure cannot say — CMOS switching current, a memory's draw while
selected, a lit LED matrix, an LCD's backlight — is listed in the backlog.
([#96](https://github.com/Agustin-Delgado/repath/pull/96))

---

### 21 November 2026 — One undo takes back everything an edit inside a block did

**Undo reaches the levels underneath.** Leaving a block whose pins moved
re-attaches the wires of its copies everywhere it is placed, the drawing
underneath included. Undo used to take back only the level you were on, so those
copies kept wires re-attached for an edit that, as far as that level knew, had
never happened. Now leaving is one step on every level it changed, and Undo and
Redo put all of them back exactly.

**Ports changed from the inspector, inside another block.** Renaming a port or
moving it to the other side or up the box, with another block open, now moves
the wires of the copies on the levels underneath as well — they used to be left
hanging until you came back down — and one Undo takes all of it back.

**Probes come back with what they were on.** Undoing a port rename used to put
the old name back on the pin but leave its probe on the new name, watching
nothing. The probes are now part of every step, on every level: Undo and Redo
put them back exactly, and picking or dropping a probe — by hand, or Run picking
a few for an empty scope — is a step of its own, so undoing an earlier edit no
longer takes it with it.

[#93](https://github.com/Agustin-Delgado/repath/pull/93)

---

### 21 November 2026 — The chip's timers, pins and serial port, closer to the datasheet

**Phase-correct PWM changes frequency cleanly.** Raising TOP in a phase-correct
mode (Timer0 or Timer2 mode 5, Timer1 mode 11) used to let the counter keep
climbing to the new TOP mid-period, stretching that one period. It now turns at
the old TOP and counts up to the new one on the next slope, as the chip does.
Timer1's modes 8 and 10 no longer toggle OC1A with COM1A = 01: on the chip the
pin stays the port's there.

**A software interrupt works on a pin with nothing wired to it.** Writing a
pin that is an output now raises its INT0/INT1 or pin-change interrupt whether
or not anything is connected to it — the datasheet's way of triggering an
interrupt from code.

**Serial stops cleanly.** Clearing TXEN with bytes still going out lets them
finish on the wire before TX is let go, instead of cutting the line mid-frame.
And a sketch printing in a loop for an hour no longer fills the engine's memory:
it keeps the newest bytes, as the serial monitor already did.

[#84](https://github.com/Agustin-Delgado/repath/pull/84)

---

### 21 November 2026 — Imported parts as their files describe them

**A pasted vendor model behaves like it does in SPICE.**
- **P-channel transistors.** A P-channel MOSFET card writes its threshold as a negative number, the way SPICE does. Those parts used to come in as transistors that were always on. Now they turn on where the datasheet says.
- **Parameters a card leaves out** take SPICE's defaults, not the values of this editor's own diode, transistor and MOSFET. A classic op-amp macromodel's clamp diodes used to drop 1.75 times the voltage they should.
- **Node names** inside a subcircuit are case-insensitive, as in SPICE.
- **A comment between two lines of a card** no longer loses the line after it.
- **Nodes named `sin`, `exp` or `value`** are read as nodes, instead of the whole line being refused.

**Readings and links.**
- **Rise time** is measured on the real edge, not from a smaller pulse just before it.
- **A folded burst** reports its true frequency, which used to be off by one edge.
- **Value fields** show 999.96 as 1 k, matching the label.
- **A link that would be too long** for chat apps now says so when you copy it.
- **A deliberately crafted link** can no longer hang the tab while it unpacks.

**Clear refusals instead of odd results.**
- **Part names.** A part named like one of the converters repath adds itself (`BAD3`) no longer stops the drawing compiling.
- **Error highlights.** An error that has nothing to do with the solve no longer highlights the parts of an old failure.
- **Non-physical values.** A temperature at or below absolute zero, a negative resistance, capacitance or inductance, or a negative MOSFET threshold is refused with the reason, instead of being run as something else.
- **Recorded steps.** "Copy the steps taken" now replays renames to names with spaces in them.
- **Live runs.** A live run that cannot use a frame's results now stops and says why, instead of looking stuck.

[#85](https://github.com/Agustin-Delgado/repath/pull/85)

---

### 21 November 2026 — Parts closer to their datasheets

**An LED lives on 21 mA.** An LED's default rating is now the 30 mA its
absolute maximum allows, not the 20 mA its forward voltage is quoted at, so a
red LED on 9 V through 330 Ω no longer burns out in 43 ms. Its forward voltage
falls as it warms, by the 2 mV a degree datasheets print, instead of rising,
and it drops exactly its quoted voltage at 20 mA. How bright it looks still
goes by the current, so a raised rating does not dim it. A rating you set
yourself stays as you set it; the old default moves.

**A relay holds.** Its contacts move at the pull-in voltage on the way up and
at the drop-out voltage on the way down, and stay put between: a coil at 3 V
no longer half-closes a relay that pulls in at 3.75 V, and one already pulled in
does not let go as its coil sags to 2 V.

**A fuse blows when a fuse would.** It carries one and a half times its rating
without blowing, as IEC 60127 asks of a fast glass fuse, where 1.1 times used
to blow it in 15 seconds; 2.75 times takes about half a second and ten times
a few milliseconds.

**Logic inputs switch where real ones do.** A 74HC input switches near half
its supply rather than at the 1.5 V and 3.5 V its datasheet guarantees, so an
RC delay into a gate lasts the 0.69 RC worked out on paper, not 1.2 RC. TTL
switches near 1.3 V. A microcontroller's port pin is a Schmitt input with its
datasheet's half volt of hysteresis.

**A MOSFET from the palette can switch a load.** The defaults are a small
discrete part's, about a 2N7000 or a BS250 — a few ohms on — rather than a
transistor on a chip at 1.7 kΩ. An LM358's input bias current now flows out of
its inputs, as its PNP inputs push it, so an offset through a source
resistance comes out the right way round.
[#89](https://github.com/Agustin-Delgado/repath/pull/89)

---

### 21 November 2026 — The solver stops stealing energy

**An oscillator keeps ringing next to a clock.** A tank, a crystal or an LC
filter drawn beside a pulse source, a clock or a microcontroller used to die
away within milliseconds: every edge anywhere in the drawing made the whole
circuit take a few heavily damped steps, and a lossless tank paid for each of
them. Now only the parts an edge actually reaches are damped, and a tank on its
own keeps its energy for as long as you run it. A tank started from a charged
capacitor keeps it too, at the default step.

**Turning a capacitor keeps its charge.** Changing a capacitance while a run is
going used to keep the voltage across it, which made charge appear from
nowhere; now the charge stays and the voltage moves, which is what a variable
capacitor does. An inductance keeps its flux the same way. A tank retuned live
rings on at the energy it had, instead of losing a quarter of it.

**Logic is part of every analysis.** The frequency sweep and the operating
point used to treat every logic output as sitting at half the supply, and a
circuit whose operating point was hard to find lost its clocks and logic
levels for the whole run. Both now start from the levels the logic really
settles to.

**Smaller fixes.** A 0 Ω resistor between large ones no longer skews the
voltages around it by several percent. A run played live takes no more steps
than the same run in one go. A single shot with an edge a hair before its end
finishes instead of hanging. A circuit with hundreds of parts that fails to
solve is explained in a moment rather than freezing the tab first.
[#91](https://github.com/Agustin-Delgado/repath/pull/91)

---

### 21 November 2026 — Blocks, pastes and drafts that hold together

**A block can no longer end up inside itself.** Pasting a box into its own
inside, or placing a block inside one you came in through, used to be allowed
and then crashed the editor on every redraw — and the saved draft brought the
crash back on every start. Both are refused now, with a note saying why.

**Nothing you use is deleted from under you.** Inside a block, removing a block
from the palette, or boxing up a group with the same name as one on the
drawing, could delete a definition the drawing underneath still used; an
imported part could be removed while a block was still built from it. The
editor carried on, but the link you then copied would not open for anyone
else, and the file would not load after a reload. Those removals are refused
now, and the ones that go ahead say so, with Ctrl+Z to bring them back — which
matters most on a phone, where a long press on a palette tile is a right-click.

**Copying carries everything the parts need.** An imported part copied into
another circuit brings its definition along, and a paste brings only the blocks
the pasted parts use, instead of every block of the circuit it came from.

**A paste does not join nets by accident.** Pasting a circuit next to itself
used to wire its pins straight onto whatever they landed on. A paste with no
place picked now steps further away until it lands clear; one at the cursor
that would join two nets is refused, the way a move is. A single part dropped
on a wire still goes in series.

**Every copy of a block keeps its wires.** Editing a block, renaming it or
moving its ports re-attaches the wires on every copy — including the copies
inside other blocks and on the drawing underneath, which used to be left with
wires hanging. A probe on a port you renamed stays on it.

**Also:** groups drawn inside a block survive a share link; undoing an opened
example or a cleared drawing brings back the probes and settings with it; a
saved draft that cannot be built is left alone instead of breaking the app on
every start; the app starts in a browser that blocks site data, and says so
when it cannot keep your work; an old draft of a tab still open is no longer
pruned; and coming back up from a draft restored several blocks deep shows
each level whole.
[#88](https://github.com/Agustin-Delgado/repath/pull/88)

---

### 21 November 2026 — Runs that stop when they are told to, and fields that keep their values

**Switching to the frequency sweep stops the run.** It used to only say it had:
the transient sweep kept solving behind the Bode plot, a buzzer kept sounding,
and coming back offered to resume a run that had never stopped. A stopped run
that an edit would no longer match is now put away instead of being started
again, so Stop followed by a change no longer sets the circuit running, and
clearing the drawing no longer puts up "Could not simulate" for an empty sheet.
A finished single shot that you edit is caught again as a single shot.

**Opening a block no longer says "No ground".** The inside of a block was
checked as a circuit of its own, so a block whose ground was outside it — where
a ground belongs — read as broken, and Run failed. The banner now speaks for
the whole circuit, and Run inside a block asks to be pressed from the drawing.

**The inspector stops rewriting values you only looked at.** Tabbing through a
field wrote back the four figures it shows: a 32.768 kHz crystal became
32.77 kHz. Only what you type goes in now. A value with the wrong unit — `5 V`
at a resistor — is refused instead of read as five milliohms, `100
nanofarads` is understood, typing `0.5` into a kilohm field after a pause stays
in kilohms, and a value set in the inspector shows on the drawing at once.
Names with spaces, dots, colons or commas are refused, since those are how the
names inside a part are joined.

**Keyboard and controls.** Ctrl+R reloads the page again instead of rotating
the selection, and Alt+arrow goes back instead of nudging. The × beside a probe
placed on the drawing removes it (one Ctrl+Z brings it back). Undo and Redo are
greyed out when there is nothing to undo or redo. `/` finds a part from the
examples tab too. The command palette's highlight stays on its row while a run
starts or stops, and Run and Stop show Space beside them. On a phone, the
closed side panel is out of the Tab order. Zooming the timebase with the wheel
writes one step into "Copy the steps taken", not one per notch.
[#86](https://github.com/Agustin-Delgado/repath/pull/86)

---

### 21 November 2026 — A scope that fits what it shows, and a header that fits a phone

**Every lane name reads whole.** The scope's left margin widens for long net
names instead of cutting their first letters off, and a name too long even
for that is shortened from the middle, so both ends still tell two lanes apart.

**Many logic lanes no longer crush the plot.** Lanes shrink to make room, the
analog plot keeps at least a third of the height, and lanes there is no room
for at all are counted in a note rather than drawn over the time axis.

**The scope's numbers are what's on screen.** The grid and its volts stay put
when one channel's gain is turned up. Measurements are taken over the window
you are looking at, not everything in memory. A node sitting at zero reads
0 V instead of a few femtovolts of rounding, and the footer says how long the
run really took instead of "0 ms".

**The Bode plot stays in its panels.** A deep notch no longer runs the
magnitude curve down through the phase panel, the phase axis is marked in
divisions of a turn (0°, −90°, −180°), two probes with the same name no longer
break the readout, and the readout has a solid background over the curves.

**A phone or a narrow window can reach everything.** At 900 px and under, the
simulation settings scroll sideways with a fade at the edge that has more, and
File, Share, Undo, Redo, Clear and the symbol standard sit in one menu that
never scrolls away. The transport bar fades the same way. The drawing is
fitted again when the window or the scope changes size, unless you have moved
it yourself, in which case what was in the middle stays in the middle.

**Easier to read and to reach.** Text follows your browser's font size
setting, and nothing is smaller than about ten pixels at the default. Units
are written the same way everywhere ("4.7 mV", "5 ms"). Toasts appear at the
top of the drawing instead of over the scope's time labels. Pressing Tab on a
fresh page offers "Skip to the drawing", past the hundred-odd palette buttons.
The scope stays sharp when the window moves to a screen with a different
scale, and the buzzer no longer clicks when a run stops.
[#87](https://github.com/Agustin-Delgado/repath/pull/87)

---

### 21 November 2026 — Symbols, currents and examples that read right

**Symbols say what the part does.** The PNP's arrow sits on its emitter, not
its collector, and the MOSFET arrows point the right way for each channel. The
plus and minus on an op-amp and a source stay upright however the part is
turned, instead of reading as a bar. In IEC/GOST mode the op-amp is the boxed
symbol those standards draw.

**Current flows the right way.** A current source, a common-anode digit, a
buzzer and a negative regulator (79xx) animate their current in the direction
it actually goes, and a regulator's input and output currents add up.

**Wires behave off the grid.** A wire to a pin that is off the grid gets a
clean right-angle route, you can tap a branch off an off-grid wire, a pin in
the middle of a wire gets its junction dot, and tidying a big drawing no
longer slows down with its size.

**The examples open clean.** No "check the wiring" card about pins nobody
wires (a digit's decimal point, a logic output nothing reads). The RLC
band-pass plots the band-pass node. A source's label shows its offset
("12 V ± 3 V 1 kHz"). A column of identical resistors is labelled once
(R1–R7, 330 Ω) instead of in a pile, probe names point the way the probe does,
and examples that place their own probes plot those and nothing else.

**Smaller things.** The LCD, the LED matrix and the servo have a Modules
shelf, the probe a Measuring one. Warnings name pins as drawn (`V1.+`, not
`V1.plus`), and a net label's count reads `R1.a · R2.a +3`.

[#90](https://github.com/Agustin-Delgado/repath/pull/90)

---

## 0.3.0 — 20 November 2026

### 20 November 2026 — Saving from inside a block keeps the whole circuit

**Save and Share work wherever you are.** With a block open for editing, File
→ Save and Share used to write only what was on screen: the block's inside.
Opening that file or link lost the drawing around it, and the block lost what
you had just changed in it. Now both write the whole circuit, with the edits
inside the open block (or blocks, when one is open inside another) in place,
exactly as if you had closed them first. You stay where you were, inside the
block, with your undo history intact. The file or link opens on the drawing;
which block was open is not part of it.
[#83](https://github.com/Agustin-Delgado/repath/pull/83)

---

### 20 November 2026 — The watchdog bites

**The chip's watchdog works now.** A sketch that calls `wdt_enable()` and then
stops calling `wdt_reset()` — because it hung, or because that is how it means
to restart — is reset when the time-out runs out, 16 ms to 8 s as it asked,
and starts again from `setup()`. Until now the watchdog was registers and
nothing more, and the run only warned that it was armed; that warning is gone.

**It can wake a sleeping chip, too.** With the watchdog's interrupt on, a
sketch that puts the chip to sleep is woken by it every time-out, which is how
battery projects sleep for seconds at a time. Both at once — an interrupt
first, a reset the time after if the sketch does not answer — works as the
datasheet has it.

**The Uno restarts the way a real one does.** Its bootloader clears MCUSR and
switches the watchdog off after every reset before the sketch runs, and that
is done here too, so the usual software reset — `wdt_enable(WDTO_15MS);` and
an endless loop — restarts the sketch once and it runs on. The bare ATmega328P
has no bootloader: there MCUSR says the watchdog reset it, the watchdog is
still on at 16 ms, as the datasheet has it, and a sketch has to switch it off
early in `setup()` — `MCUSR = 0; wdt_disable();` — or be reset again.
[#82](https://github.com/Agustin-Delgado/repath/pull/82)

---

### 20 November 2026 — When a circuit cannot be solved, it says where

**A failed run points at the circuit.** Two batteries straight across each
other, a coil across a source, a source with a wire drawn across it, a diode or
an op-amp the solver cannot settle: instead of "singular matrix near v(n3)",
the parts and the nets to blame turn red on the drawing, and the issues box
lists them — hover a net there to light it up, click a part to select it. The
banner says what went wrong in the names you see on the page, and the engine's
own message is still there on hover.

**The engine names its culprits.** Every failed operating point or transient
step now carries the nodes and the devices responsible, so a script driving
repath-core gets "(V1 and V2, at node a)" rather than a bare error. Working
that out happens only once a run has failed for good; a run that succeeds does
exactly the same work as before.
[#81](https://github.com/Agustin-Delgado/repath/pull/81)

---

### 20 November 2026 — Turn a knob while the circuit runs

**Changing a value no longer starts the run over.** Set a potentiometer's
wiper, a resistor, a capacitor, an inductor, a variable capacitor or a
source's level while a sweep is going, and the change happens at the instant
the run has reached, the way flipping a switch does. Everything before it stays
as it was solved. In **Servo on a knob**, moving the wiper now makes the servo
swing to the new angle from where it is, where before the whole run replayed
from 90°. On a scope, an RC with its resistor changed mid-run bends right at
that moment. Changes to what the circuit is made of still start a new run:
adding, moving or removing parts and wires, loading a program, changing the
temperature, or changing a source's frequency.
[#80](https://github.com/Agustin-Delgado/repath/pull/80)

---

### 20 November 2026 — A file format that says which version it is

**Saved circuits are `.repath` files now,** and they, share links and the draft
a reload comes back to are one document that says which version of the format
it is. Every link and file made before this still opens exactly as it did —
the tests keep a link to every built-in example, made before the change, and
check each one still decodes to the same circuit — and so do drafts left in the
browser by the previous build. Files saved as `.repath.json` open too.

**A circuit from a newer repath says so.** A file saved by a newer version used
to be read as far as this one understood it, and a link said only that it came
from a different version; now either is refused whole, with a message saying
to reload for the latest repath. Links are no longer than before.
[#79](https://github.com/Agustin-Delgado/repath/pull/79)

---

### 20 November 2026 — SPI on the wires, and an LED matrix to drive with it

**The chip's SPI works now.** `SPI.transfer()` clocks the byte out on D13
(SCK) and D11 (MOSI), bit by bit at the rate `SPISettings` asks for, in any of
the four modes and either bit order, and reads D12 (MISO) as it goes, so what
comes back is whatever the other side sent. Until now a transfer finished at
once and brought back nothing. A scope on D11 and D13 shows the clock and the
data — zoom in to a few microseconds, since at a coarse timebase the edges fold
into a burst — and a 74HC595 built from the logic parts takes the bits in.

**An 8×8 LED matrix on a MAX7219 is in the palette,** under Semiconductors with
the other displays: the red module with DIN, CS and CLK down one side. Searching
for max7219, led matrix, 8x8 or ledcontrol finds it. Wire DIN to 11, CLK to 13
and CS to 10, as every LedControl tutorial does, and the dots light the way the
sketch sets them, with the intensity it asks for. The new example **Arduino Uno
and an SPI LED matrix** shows a smiley and a heart in turn.

**When the SPI stops being a master, the run says so.** Making D10 an input and
letting it go low after `SPI.begin()` turns the chip into an SPI slave, as on
the real part, and slave mode is not simulated: the inspector and the issues box
say what happened rather than leaving the matrix dark with no reason given.
[#78](https://github.com/Agustin-Delgado/repath/pull/78)

---

### 20 November 2026 — A buzzer you can hear

**The piezo buzzer is in the palette,** under Passive, found by piezo, buzzer,
tone or speaker. Its + leg goes to a pin, the other to ground, the way the
two-legged ones in Arduino kits are wired.

**It shows what it is being played at.** While a sketch's `tone()` drives it —
or a pin toggled by hand, or a PWM output — the drawing puts the frequency and
the note over it, 523 Hz · C5, and the inspector says the same for the instant
on the screen. Between notes it says nothing, and `noTone()` is silence.

**Turn Sound on and you hear it.** The button sits beside the speeds when the
circuit has a buzzer, and in the buzzer's inspector. It is off until you click
it, as a page has to be. Each note keeps the pitch the circuit drives it at;
the speed sets how long it lasts, so 1:1 plays a tune at its tempo and 0.25×
holds every note four times as long.

**There is an example to start from:** an Uno playing Twinkle, Twinkle, Little
Star on pin 11.
[#77](https://github.com/Agustin-Delgado/repath/pull/77)

---

### 20 November 2026 — A servo for the sketch to turn

**A hobby servo is in the palette,** under Semiconductors beside the displays:
the SG90 seen from above, its three wires GND, VCC and SIG, and a horn on the
output shaft. Searching for servo, sg90 or motor finds it.

**Wire SIG to a pin and a Servo library sketch turns it.** The servo times
each pulse on SIG — 544 µs is 0°, 2400 µs is 180°, so `write(angle)` lands on
that angle — and the horn swings there at an SG90's speed, a tenth of a second
for 60°, drawn where the run has it and scrubbed back with the timeline. With
the pulses gone, after `detach()` or with nothing on the pin, it holds where it
is, and a pulse that is not a position — `analogWrite()` on the same pin, say
— is ignored. Selected, it says its angle, the last pulse and whether that
pulse was taken, and what it draws from its supply: a steady 10 mA.

**Servo on a knob** does what the Servo library's Knob sketch does, on an
Uno, with Timer1 making the pulses: set the
potentiometer's wiper in its inspector and the horn swings to match.
[#76](https://github.com/Agustin-Delgado/repath/pull/76)

---

### 20 November 2026 — An Uno counting on a seven-segment digit

**A new example, Uno counting on a digit:** an Arduino Uno shifting 0 to 9
into a 74HC595, a number every half second, and the 595 lighting a
common-cathode digit through a resistor per segment. Three pins drive all
eight segments, the way most sketches do it.

**A segment burns out on its own now, and says so.** Wire one bar of a digit
straight to a pin with no resistor and that bar goes dark and charred while
the rest stay lit, and the circuit panel names it: "DS1 segment b". The same
goes for each LED of the four-digit display and the bar graph. Before, the
segment went dark with nothing to say why.

**A 74HC595 with QHS left open no longer warns.** That pin is only for
chaining a second 595, so with one chip it is meant to be left unconnected.
[#75](https://github.com/Agustin-Delgado/repath/pull/75)

---

### 13 November 2026 — A 16×2 LCD for the microcontroller to talk to

**The I²C character display is in the palette,** under Semiconductors with the
other displays. It is the blue 16×2 module with the little board on its back,
four pins: GND, VCC, SDA and SCL. Searching for lcd, 1602, i2c lcd, pcf8574 or
hd44780 finds it. Its address is in the inspector, 0x27 unless you choose
otherwise, with 0x3F for the boards that come with the other chip.

**Wire SDA to the ATmega328P's A4 and SCL to A5, or to the SDA and SCL pins of
an Uno, and a LiquidCrystal_I2C sketch writes on it.** The dots light as the
sketch prints, custom characters from `createChar()` included, and the cursor,
the blinking block, scrolling and the backlight all do what the sketch tells
them. It takes the real controller's time over each command, so a sketch that
skips the waits shows what it would on a bench. Scrubbing the timeline back
shows what the glass said then.

**When it stays blank, the editor says why.** A module with SDA and SCL swapped,
on other pins, or with no supply is pointed out before you press Run, and a
sketch addressing 0x3F when the module is set to 0x27 is told, during the run,
that nothing answered. With nothing on the bus at all, the I²C notice now
reads that way too, rather than saying I²C is not simulated.
[#74](https://github.com/Agustin-Delgado/repath/pull/74)

---

### 13 November 2026 — Type to your sketch

**The chip hears serial now.** `Serial.read()` gets what arrives on RX (D0),
read off the pin the way the real chip reads it, so a second chip's TX wired
to it is received too, and a sender at the wrong baud rate arrives as the
garbage it would on the bench.

**The inspector's Serial section has an input box.** While a run goes, type a
line and press Send: it reaches D0 the way an Uno's USB converter sends it,
with the line ending and the baud rate you pick, as in the Arduino IDE's serial
monitor. If the sketch listens at another rate, or has not turned its receiver
on, the inspector says so.
[#73](https://github.com/Agustin-Delgado/repath/pull/73)

---

### 13 November 2026 — The whole Arduino Uno

**An Arduino Uno is on the Microcontrollers shelf,** drawn as the board seen
from above, USB on the left, with its headers where the real ones are and
each pin labelled as printed: 13, ~11, TX→1, A0, 5V, GND. Hovering a pin says
what the chip calls it too, so 13 reads as PB5. Searching for arduino, uno or
board finds it first.

**It needs nothing around it to run.** It powers itself as if plugged into
USB: 5V and 3V3 hold their voltages for anything wired to them, and GND is the
circuit's ground, so no supply or ground symbol is needed. Load the same .hex
as for the bare chip and press Run — it is the same ATmega328P inside, with
the same inspector, serial output and caveats.

**The parts on the board are there too.** The L LED lights when pin 13 is
high, through the buffer the real board has, so pin 13 still works as an
input; the green ON LED is lit while the board is powered; and a button from
RESET to ground restarts the sketch, against the board's own 10 kΩ pull-up.

**A new example, Arduino Uno blink,** runs the Microcontroller blink program on
the board: L blinks once a second, an LED on pin 12 lights while a button is
held, and a second button resets it.
[#72](https://github.com/Agustin-Delgado/repath/pull/72)

---

### 13 November 2026 — `analogRead()` measures the circuit

**A sketch reads the voltage on A0 to A5.** A potentiometer, a divider or a
sensor on one of the chip's analog pins is what `analogRead()` returns, from 0
to 1023 against AVCC as on an Uno, against the internal 1.1 V after
`analogReference(INTERNAL)`, or against the AREF pin after
`analogReference(EXTERNAL)`. Turn the knob between runs and the serial monitor
prints the new number; a ramp or a waveform on the pin is read at the moment
each conversion samples it, so a fast signal shows up as it would on the chip.

**It takes the time it takes.** A conversion lasts 13 clocks of the converter,
25 for the first, which at the Uno's 125 kHz converter clock is 104 µs and
200 µs: a sketch timing its own loop sees the same numbers as on a board. Free-running mode and the
conversion-complete interrupt work too.

**Wire AVCC and AGND.** The converter measures against them, as on the real
chip; with AVCC left unwired every reading above ground is 1023. Reading the temperature
sensor or triggering conversions from a timer is not simulated yet, and the run
says so when a sketch does. [#71](https://github.com/Agustin-Delgado/repath/pull/71)

---

### 12 November 2026 — An Arduino's chip, running your sketch

**The ATmega328P is on a new Microcontrollers shelf.** It is the chip on an
Arduino Uno, in its 28-pin package, and searching for arduino, uno, avr or
328p finds it. Pins keep their datasheet names on the drawing; hovering one
says what the Uno calls it too, so PB5 reads as D13.

**It runs the .hex the Arduino IDE exports.** Select the chip and load the file
in the inspector, or paste it: it says how much of the 32 KB the program uses,
or what is wrong with the file, before you press Run. Sketch → Export Compiled
Binary in the IDE writes one. The program is saved and shared with the drawing.

**Its pins behave like the real ones.** A button from a pin to ground works
with no resistor when the sketch uses INPUT_PULLUP, because the pull-up is
there, and RESET restarts the program when pulled low. Its EEPROM keeps what
the sketch writes through a reset, starts erased on every run, and takes the
real chip's few milliseconds to write.

**What it prints over serial shows in the inspector** while the run goes, and
a program that crashes — one built for another chip, or one that runs off its
end — says where it stopped instead of silently doing nothing. A sketch that
uses a part of the chip not simulated yet, such as `analogRead()` or I²C,
is told so while it runs, rather than handed a 0 that looks measured.

**A new example, Microcontroller blink,** blinks an LED once a second, lights
another while a button is held and counts over serial, from a small program
written for it.
[#70](https://github.com/Agustin-Delgado/repath/pull/70)

---

## 0.2.0 — 11 November 2026

### 1 October 2026 — Editing and operating stop getting in each other's way

**Switches are worked only while a run is going.** Stopped, a click on a switch,
toggle or push-button selects it and a drag moves it, like any other part —
it no longer flips as you pick it up. Running, a click works it and does not
nudge it out of place. Where a switch starts is set in the inspector.

**The relay says which contact is which, and moves.** NO, NC and COM are
printed on the symbol, and during a run the blade is drawn on NO while the coil
holds it in.

**Shorter hints in the inspector.** The notes under each value were trimmed to
a line that helps set it, or removed where the label already says it all.

---

### 30 September 2026 — Labels you can move and type over

**A part's name and value can be dragged.** Pick up "R2" or "100 kΩ" on the
drawing and put it where it does not sit on a wire; the part stays where it is.
The spot is saved with the drawing and travels in a share link.

**Double-click a label to type over it.** The name is renamed in place, and the
value is read the way you would say it: `330` on a resistor is ohms, `330 mohm`
is milliohms, `330 Mohm` megohms, and `4k7`, `2.2 megohms` or `100 nanofarads`
all work too. A unit that does not fit the part — farads typed at a resistor —
is refused with a note rather than guessed at.

**A name typed in the inspector is kept when you click away.** It used to need
Enter: clicking the drawing changed the selection before the field let go, so
what was typed never reached the part.

---

### 29 September 2026 — A push-button, and Run under the drawing

**A push-button you hold down.** It is in the palette with the passive parts.
While a run is playing, press it on the drawing and its contacts close — or
open, if it is a normally-closed one — for exactly as long as you keep the
pointer down, bounce included, and they spring back when you let go. The
switch's timed push-button action is still there for a press at a known
moment.

**Run sits with the rest of the transport.** It moved from the top bar to the
bar under the drawing, first in line before Single and Reset. The top bar lost
its tagline and the engine version on the way.

### 25 September 2026 — Drag the playhead

**The playhead can be dragged.** With the sweep stopped, pick up the blue line
in the scope and move it to walk through the run at whatever pace you like; a
click only ever jumped it. The cursor turns into a left-right arrow over the
line. Dragging anywhere else still slides the view along.

### 23 September 2026 — A workspace you can arrange

**Examples live in the sidebar.** The left panel has two tabs, Components and
Examples. The examples are filed as analog, logic and mixed signal, each says
in a line or two what it shows, and typing finds them by name or description.

**The panels resize, and the scope folds away.** Drag the edge of either side
panel, or the top of the scope, to give the drawing more or less room;
double-click an edge to put it back. The chevron at the end of the transport
bar folds the scope down to that bar. The arrangement is remembered in this
browser.

**Share leaves the address bar alone.** It copies the link and nothing else;
if the clipboard refuses, the link is shown so it can be copied by hand.

**Also:** a button to clear the drawing (one undo brings it back); pointing at
a wire lights its signal in the scope's list, as pointing at the signal already
lit the wire; the interface is set in Geist and Geist Mono.

**On a phone held sideways** the drawing was squeezed to nothing and the
drawers with it. The drawers now take the whole height of the screen, the
scope a third at most, and Fit leaves a margin that suits a small screen.

---

### 23 September 2026 — Heat that takes time, and EEPROMs that write like one

**Parts heat up and cool down the way real ones do.** An LED and a fuse each
have a fast thermal mass and a slow one. A short still kills an LED in a third
of a millisecond, but thirty percent over its rating now takes milliseconds,
and the pulse rating an LED datasheet prints — five times the current at a
tenth duty — is survived. A fuse blows on its `I²t` when shorted and takes
about a second at half again its rating.

**Writing an EEPROM from a circuit works like the real part.** The 28C16 takes
a millisecond per byte and the 28C256 loads up to 64 bytes of a page before
spending ten milliseconds on them; meanwhile I/O7 reads back the complement of
what is going in, so a program can poll for the end of the write. As on the
part, a write needs OE high.
[#64](https://github.com/Agustin-Delgado/repath/pull/64)

---

### 23 September 2026 — Fuses, transformers and memory

**A fuse that blows.** It carries its rating for ever; past that it heats by
the `I²t` its datasheet prints, opens, and stays open for the rest of the run,
charred on the drawing like a burnt LED.

**Transformers and coupled inductors.** Two windings, a turns ratio and how
tightly they are coupled. A sine goes across stepped up or down, DC does not.

**A variable capacitor**, set between its smallest and largest value like a
potentiometer's wiper.

**A four-digit seven-segment display**, twelve pins for thirty-two LEDs, lit
one digit at a time. LEDs now cool down between bursts, so a segment driven at
four times its rating a quarter of the time lives, as it does on a real board,
while one held on at that current still dies.

**Memory.** The 6116 and 62256 static RAMs, and the 28C16 and 28C256 EEPROMs,
whose contents you type in the inspector as hex. The **EEPROM and a scanned
display** example uses one as the lookup table for four digits showing 1 2 3 4.
[#63](https://github.com/Agustin-Delgado/repath/pull/63)

---

### 23 September 2026 — Parts that follow their supply

**A sagging supply sags the parts on it.** An op-amp package's output stops
short of its supply as it is at that moment, not as it was when the run
started, and a Schmitt trigger switches at its share of the supply it has now.
Run an LM358 from a battery going flat and watch its ceiling come down with it.

**Regulators that protect themselves, and ones that go below ground.** Short
a 7805 and about an amp and a half flows rather than as much as the input can
give; the limit is a field of its own. The 7905, 7912 and 7915 hold their
output that far below ground.

**The L293D**, for driving a motor either way round from two logic pins, with
the clamp diodes that give its back-EMF somewhere to go.
[#62](https://github.com/Agustin-Delgado/repath/pull/62)

---

### 23 September 2026 — Chips that are not all logic

**The 555.** Wire it astable and it blinks at the rate the datasheet formula
gives; tie RESET low and it stops. There is a **555 blinker** example to start
from.

**Op-amps and comparators as the parts you buy.** The LM358 and LM324 for a
single supply, the TL072 and TL074 for a split one, and the LM741. Each one
clips where its supply says: a 5 V LM358 will not give you 5 V out. The LM393
and LM339 comparators pull their output down and need a pull-up, as the real
ones do.

**Schmitt triggers.** The 7414, 74132, 40106 and 4093 switch at two
thresholds, so a slow or noisy input gives one clean edge — and one gate with a
resistor and a capacitor is an oscillator.

**Switches, drivers and regulators.** The 4066 analog switch, the ULN2003 for
relays and motors, and a regulator part that is a 7805, 7809, 7812, 7815 or an
LM317 you set with two resistors. It drops out when the input gets too close
to the output, and draws its own few milliamps.

**An op-amp that settled nowhere now settles.** A follower on a single supply —
an op-amp whose lowest output is at ground, with its output wired straight
back to its input — could fail to find its starting point at all. It now gets
there.
[#61](https://github.com/Agustin-Delgado/repath/pull/61)

---

### 23 September 2026 — Sixty chips, and the parts around them

**Chips.** Twenty-seven more, which makes sixty, each on the legs its
datasheet gives it:
- Counters: the 74163 (synchronous clear), the 74193 up/down, the 4017 decade
  counter with ten outputs, and the 4040 twelve-stage ripple counter.
- Shift registers: the 74164 and 74165, the 74194 that shifts both ways, and
  the 74595 that every LED project chains.
- Decoders and friends: the 74139, the 74148 priority encoder, the 4028 and
  the 74153.
- Arithmetic: the 74283 four-bit adder and the 7485 comparator, which chains.
- Parts that let go of a wire, so several can share one: the 74125/74126
  buffers, the 74244 and 74245 bus drivers, the 74373 latch and the 74374
  register.
- Also: JK flip-flops that act on the falling edge (7473, 74107, 74112), the
  7411 and 7430, and the 4049/4050 buffers.
- The Chips shelf is filed by job — gates, flip-flops, counters, shift
  registers and so on — so "a counter" can be found without knowing it is
  called 4017.

**Parts.**
- A potentiometer (search "trimmer" too), set by where its wiper sits.
- A changeover switch that you throw with a click, like the plain one.
- A relay, whose contacts move when enough current runs through its coil.
- A crystal that rings at the frequency on its label, a battery that sags
  under load, a lamp, and a ten-bar LED bar graph.
- The diode's Schottky preset has its own symbol, and the diode answers to
  1N4148, 1N4007, 1N4733 and 1N5819.
[#60](https://github.com/Agustin-Delgado/repath/pull/60)

---

### 22 September 2026 — Finding things by name

The catalog, the commands and the circuit itself all keep growing, and walking
through shelves and lists to find something stops working long before they
stop growing. So everything can now be asked for by name.

**Parts.**
- Press `/` and type — `7400`, `npn`, `cap`, `zener`, `74hc00` — and `Enter`
  puts the part in your hand. Parts answer to their number, their family and
  the words people use when they do not know ours.
- The parts you placed last wait at the top of the palette, and the shelves
  fold away; the chips start folded.

**Everything else.**
- `Ctrl+K` finds any part, any command and any example, with the keyboard
  shortcut written beside each one. `Ctrl+S` and `Ctrl+O` save and open, and
  `W` picks up the wire tool.
- The examples are shelved as analog, logic and mixed signal.

**A calmer screen.**
- One Run button. The transport under the drawing used to have a Run of its
  own that carried on instead of starting over; it now says **Resume**, and
  only when there is a stopped sweep to resume.
- The scope lists what it plots, with its knobs, and finds any other net by
  name under **Add a signal**, instead of listing every net in the circuit.
- The inspector keeps the device-physics values under **More settings**, and
  with nothing selected it shows what the circuit holds and the keys to know.
- Confirmations — a link copied, the steps copied — appear for a moment at
  the bottom instead of relabelling the button that was pressed.
[#59](https://github.com/Agustin-Delgado/repath/pull/59)

---

### 22 September 2026 — An audit, and what it fixed

A read of the whole code base for wrong answers, crashes and what would not
scale. What changed, from your side:

**Answers that were wrong are right.**
- Frequency sweeps of diode and LED circuits include the diode's series
  resistance; the gain was off by up to 2.3×.
- A chip whose supply or ground leg is missing, or tied to the wrong place,
  no longer simulates perfect logic: it says it is not powered, and its
  outputs read as undetermined.
- An imported `.subckt` keeps its DC values, and a line repath cannot read
  (a waveform, an expression, `POLY`) is reported instead of misread.
- Rise time, overshoot and duty cycle read correctly on steep edges and on
  captures that are not whole cycles.
- A shared link or saved file opens at the sender's temperature, logic
  family, tolerance sample and frequency range, not yours.
- A push-button released while still bouncing registers the release on time,
  and a logic input toggled during a run takes effect from that moment.

**Things that froze or crashed don't.**
- A loop of logic gates with no delay shows an error naming the nets instead
  of freezing the tab. An infinite sweep, a circuit too large for the solver
  or a model parameter of zero gets a clear message instead of killing the
  simulator.
- A broken or newer link is refused with a message instead of leaving the
  editor stuck. Two probes with the same name, or two imported parts whose
  names differ only in case, no longer break the scope or the palette.
- A tolerance sweep no longer freezes the page.

**Editing is safer.**
- Picking an example can be undone, and so can edits made inside a block
  after leaving it. Undo can no longer fire in the middle of a drag, and a
  refused edit no longer wipes redo.
- A part pasted onto a wire goes in series instead of being shorted, and two
  wires meeting on a third are never separated by tidying.
- Fields accept units: `5ms`, `10uF`, `4.7kΩ`. Typing a probe name is one
  undo step, not one per letter.
- Keyboard users can press buttons with Space, Ctrl+C copies selected text,
  and toggle buttons say whether they are pressed.

**Big drawings stay fast.** Routing, tidying and dragging on a page of
hundreds of chips and thousands of wires went from seconds to tens of
milliseconds; the scope draws only what it shows, never dropping a spike;
the animation sleeps when nothing is running. Time labels stay readable at
any point of a long run, a trackpad zooms the scope smoothly, and a long wire
crossing a zoomed-in view keeps its live colour.
[#58](https://github.com/Agustin-Delgado/repath/pull/58)

---

### 22 September 2026 — Your work is kept as you go

**Nothing is lost to a reload, a closed tab or a power cut.** Every change is
written to the browser as it happens, and the app opens where it was left:
the drawing, the probes, the run's settings, the scope's knobs, even a block
that was open for editing. After sharing, the changes made since the link
win over the link on a reload — they are newer, and they are yours — and
opening that link again elsewhere offers the link as it was sent, one click
away. Loading an example, a file or a different link starts a fresh draft
rather than writing over the one on screen, and two tabs never overwrite each
other. Nothing leaves your machine: the drafts live in the browser, like
everything else.
[#57](https://github.com/Agustin-Delgado/repath/pull/57)

---

### 21 September 2026 — A pasted box is a block of its own

**Copying a box copies the block.** Pasting or duplicating a box used to put
down a second copy of the same block, so renaming or editing the copy changed
the original too — which is what a copy is for, until it is copied to be
turned into something else. A pasted box now gets a definition of its own,
numbered after the original ("Second Hand 2") and ready to be renamed, with
the wires pasted alongside it still on its pins. Placing a block twice from
the palette is still the same block twice, and **Make its own block** (below)
parts those.
[#56](https://github.com/Agustin-Delgado/repath/pull/56)

---

### 21 September 2026 — A copy of a box can be made a block of its own

**Make its own block, in the inspector, gives one copy of a block a definition
of its own.** A second copy of a box is the same block twice, the way two 7400s
are the same chip — rename it or edit it inside and both change. That is what
a copy is for, until it is copied to be turned into something else: a "Second
Hand" duplicated to draw the minute hand from was renamed, and the second hand
was renamed with it. The inspector now says how many copies a box is one of,
and a copy can be made its own block — numbered after the original, to be
renamed — and edited without the others following.
[#55](https://github.com/Agustin-Delgado/repath/pull/55)

---

### 21 September 2026 — A box on its side wears its name in the middle

**A block's name, and a chip's part number, sit in the middle of a body turned
a quarter.** The name runs along the bottom edge, under the ports, and is
drawn upright whichever way the box is turned — so on a box turned on its
side it straddled a side edge, half of it outside. The middle of the body is
the one place clear of the ports either way, and that is where it goes now,
on a chip too.
[#54](https://github.com/Agustin-Delgado/repath/pull/54)

**Boxing up leaves no wire inside ending in mid-air.** A wire from a part's
pin that ended on the side of a wire leaving the parts came inside with them,
while the wire it met stayed out and was re-attached to the box: a stub
ending on nothing, which is exactly the wire the editor refuses to draw. The
port on that pin is the join now, and the stub is dropped.
[#54](https://github.com/Agustin-Delgado/repath/pull/54)

---

### 20 September 2026 — Boxing up a part wired round its own outside

**A box's pins are planted clear of a wire that loops round the parts.**
Boxing up three flip-flops of a counter was refused with "would put PWR10.v
on the same net as PWR11.v": one of them had its inverted output wired to
its own clock the long way round, past the right of the package, and the
box's right-hand pins were planted a fixed step outside the parts — exactly
the column that leg ran down. Five pins on one wire, five nets as one, and
the check that refuses such a box did its job. The pins now go past
everything wired inside, not just past the parts.
[#53](https://github.com/Agustin-Delgado/repath/pull/53)

Opening that box back up is still refused on that drawing — it was before
this, too — and is written up in the backlog.

---

### 20 September 2026 — Ctrl-click picks parts one at a time

**`Ctrl`-click adds a part to the selection, and takes it out again.** Only
`Shift` did that before, and `Ctrl` — the key every file browser uses for
the same thing — did nothing. Both work now, on a part, on a group's name
and around a box dragged over things; `Cmd` on a Mac too. A `Ctrl`-click
on empty space leaves the selection as it is.
[#52](https://github.com/Agustin-Delgado/repath/pull/52)

---

### 19 September 2026 — Boxing up never rewires the circuit

**Boxing parts up keeps every net apart, and says so if it cannot.** The
wires to a box's pins were routed against a page where the other wires to
the box were still in mid-air, so several inputs fed from the same side came
down the same column beside the box, each with a corner on the last, and
were one net when the box was done. They are routed one after another now,
each around the ones already drawn. And boxing up, like turning or dragging,
is checked afterwards against the circuit it started from: if the box would
join two nets in any way at all, nothing changes and a notice names them.
[#51](https://github.com/Agustin-Delgado/repath/pull/51)

**Opening a box up keeps every net apart too.** Two things could join nets
on the way out: a wire drawn across the box while the parts were away, which
a returning pin came down on, and a wire inside the box whose end happened
to sit exactly where a pin of the box had been, which was re-routed as if it
had been plugged into the box. The first is routed out of the way; the
second is left as it was drawn; and the same check refuses anything else.
[#51](https://github.com/Agustin-Delgado/repath/pull/51)

### 19 September 2026 — Arrange the pins on a box

**A block's pins can be moved from the inspector.** Under each port of a
selected block there are now three buttons: up and down move the pin a step
along its side of the box, and the arrow puts it on the other side (which
is what makes it an input or an output). Until now the only way was to open
the block and move or reconfigure the port parts inside; that still works,
and the order set here wins over where they sit. The wires follow the pins,
and every copy of the block follows.
[#50](https://github.com/Agustin-Delgado/repath/pull/50)

### 19 September 2026 — A longer name grows the box downward, and no wire runs under the outline

**A name on more lines grows the box downward only.** The extra lines go
under the ports, so the top edge and the pins stay where they were: nothing
above the box is covered, and no wire has to move.
[#49](https://github.com/Agustin-Delgado/repath/pull/49)

**A wire no longer runs along the inside of a box's outline.** A block's
outline sits a couple of units off the grid, and the router treated the grid
line just inside it as open — so a wire routed past the box could run right
under its edge, drawn over the outline. That line is the box's now.
[#49](https://github.com/Agustin-Delgado/repath/pull/49)

### 19 September 2026 — The box stops growing

**A long name goes on more lines, and the box has a widest.** A box grew as
wide as whatever it was called, so a block with a sentence for a name was a
box the width of the sheet with its pins a long way from anything. The name
now wraps at twenty characters, on up to three lines under the ports, with an
ellipsis where a longer one is cut short; the whole name is still in the
parts list. A port name is at most twenty characters, since it is printed on
the pin's own line where there is no room to wrap it.
[#48](https://github.com/Agustin-Delgado/repath/pull/48)

### 19 September 2026 — Old drawings meet the wider box

**A drawing saved before the box grew opens with its wires on the pins.** The
box that fits its name was wider than the one every earlier drawing was drawn
to, so a link or a file from before opened with each block's wires ending
inside the box, where its narrower pins had been, and the box drawn over them.
Those wires are now brought out to the pins as the drawing arrives, blocks
inside blocks included, and the drawing is the drawing it was.
[#47](https://github.com/Agustin-Delgado/repath/pull/47)

**A shared link opens on the circuit.** Following a link used to open on an
empty stretch of sheet, with the circuit wherever its author had left it and
nothing to say which way to look; the same for a file. The view now goes to
whatever arrives whole, as it already did for an example.
[#47](https://github.com/Agustin-Delgado/repath/pull/47)

### 19 September 2026 — A box that fits its name

**A block's box grows to fit its name, and its port names stay inside when it
is turned.** "Frequency Divisor" on a box sized for CLK and OUT ran past both
edges, and once the box was turned round the port names ran out through the
edges too — the text stays upright, and its anchor had not turned with it.
The inspector's port list also no longer runs off the side of the panel.
[#46](https://github.com/Agustin-Delgado/repath/pull/46)

### 18 September 2026 — Moving things never rewires them

**Turning or dragging a part cannot join two nets any more.** Turning a boxed
block used to send its wires straight through a chip's row of pins — eight nets
became one, with nothing on the page to say so. The router now treats every pin
and every corner of every other wire as a wall rather than a cost; if it cannot
get there at all it draws one straight leg from pin to pin, which joins nothing
and is plainly waiting to be tidied. What the router cannot prevent — a pin
landing on a wire as a part turns, or grazing one as it is dragged past — is
caught afterwards: what was joined to what is compared before and after, and a
turn or a drop that would change it is put back with a notice saying what it
would have joined. Dropping a pin onto another pin or a wire's end, the join the
snap dot announced, goes through as before.
[#45](https://github.com/Agustin-Delgado/repath/pull/45)

**Deleting a probe takes its wire with it.** A wire that led only to the part
that is gone goes too, back to the last junction still doing something, so a
deletion never leaves a wire with an end in mid-air.
[#45](https://github.com/Agustin-Delgado/repath/pull/45)

### 18 September 2026 — Dots that stood still

**The current dots on a lamp no longer freeze for the rest of the run.** On a
counter with six LEDs, the first lamp's dots stood still while the second's
raced and then settled. A second into the run one lamp was lit and eleven
supply terminals were carrying the picoamp of leakage the solver always has,
so "full speed" was set to a picoamp, and the lit lamp was owed a billion
dot-spacings of travel it then paid off at exactly one spacing a frame — which
looks like nothing moving. Parts that carry nothing no longer get a vote on the
speed, and a wire can never be owed more than a fraction of a second of motion.
[#44](https://github.com/Agustin-Delgado/repath/pull/44)

### 16 September 2026 — Your own chips

**Box up a piece of the drawing and use it as a part.** Select the stage you
have just got working, press `B`, and it becomes one box with a pin for every
signal that crossed its edge. Place as many copies as you like from the new
**Blocks** section of the palette. Rename it, rename its pins, nest blocks inside
blocks; it goes into share links, saved files and the clipboard with the rest of
the drawing. The engine still sees every resistor and gate inside, so nothing
about the answer changes — only how much of it you have to look at.
[#40](https://github.com/Agustin-Delgado/repath/pull/40)

**Open a block and edit it on its own canvas.** Double-click a box (or **Edit
inside** in the inspector) and the screen becomes the inside of that block, with
the main drawing waiting behind a banner. Add parts, add or remove terminals —
the terminals are now little flags called ports that you draw and wire like any
other part — and every copy of the block picks up the change when you come back.
An output nobody has wired up yet still counts as an output, which is what a
decoder with a spare line needed. [#41](https://github.com/Agustin-Delgado/repath/pull/41)

**Going into a block takes the view with it.** Double-clicking used to leave you
staring at an empty corner of the page until you zoomed out. Now the view fits
the inside, and comes back to exactly where you were on the way out. Boxing up a
block whose ports crowded onto the same rows could also quietly join two of them
into one net; each port now keeps to its own.
[#42](https://github.com/Agustin-Delgado/repath/pull/42)

### 16 September 2026 — Groups, and symbols in your standard

**Group parts under a name.** Select a handful of parts, press `G`, and they get
a dashed frame with a label. Drag the label to move them together, double-click
it to rename, drag a part clear of the frame to take it out of the group, `U` to
dissolve the group. Groups travel in links, files and the clipboard.
[#37](https://github.com/Agustin-Delgado/repath/pull/37) ·
[#38](https://github.com/Agustin-Delgado/repath/pull/38) ·
[#39](https://github.com/Agustin-Delgado/repath/pull/39)

**Symbols drawn the way you learnt them.** A selector in the toolbar switches
every symbol between **ANSI** (zigzag resistors, shaped gates), **IEC** (boxes
with `&`, `≥1`, `=1`) and **GOST**. It is your setting, not the drawing's:
a link you share opens in whatever the reader prefers, and no pin moves, so
nothing about the wiring changes. Asked for in issue #26 by someone who could
not read their own circuit in the symbols we had.
[#35](https://github.com/Agustin-Delgado/repath/pull/35)

**Nudging a selection no longer shorts it out.** Moving a row of gates one cell
to the left could run their input wires along the whole row, through every other
pin, and join eight nets into one. A wire that cannot be re-routed in time now
keeps the shape it had, stretched to the new position.
[#36](https://github.com/Agustin-Delgado/repath/pull/36)

**Housekeeping.** The test suite moved to a private repository, mounted as a
submodule; a clone of the public repository still builds and type-checks, and the
contributing guide says what CI checks with and without it.
[#34](https://github.com/Agustin-Delgado/repath/pull/34)

### 14–15 September 2026 — Fast counters in real time

**A sixteen-stage counter now blinks its one-hertz LED once a second.** It used
to take twenty. The digital side of the engine now runs ahead of the analog
solver, so a ripple counter's thousands of gate events per second stop costing
the analog side a step each. Same drawing, same 4 s window: the engine kept 4.8%
of real time before, 100% after.
[#28](https://github.com/Agustin-Delgado/repath/pull/28)

**An LED on a fast net no longer drags the run down.** A net toggling faster
than the screen can show is averaged — the lamp glows at the brightness your eye
would see — and its edges are folded into a band on the scope, marked `busy`.
The four-lamp ripple counter example went from 17% of real time to 94%.
[#29](https://github.com/Agustin-Delgado/repath/pull/29)

**A long run stays fast.** After a minute of simulated time the sweep used to
slow down as its lanes filled with edges. Now the scope keeps only what it can
draw and looks things up instead of walking them.
[#30](https://github.com/Agustin-Delgado/repath/pull/30)

**A `1:1` speed, and a label that says what each speed means.** The speed
buttons were multiples of "a window every four seconds", which meant a 100 s
window ran 25× fast and a 5 ms window ran 800× slow, and nothing said so. `1:1`
is one simulated second per real second whatever the window; the panel now reads
`real time`, `25× real time`, `1/800 real time`.
[#31](https://github.com/Agustin-Delgado/repath/pull/31)

**The LEDs that stopped a counter.** An LED straight across a flip-flop's output
with no resistor clamped the node at 2 V, which the next stage read as "not a
High", and the counter stalled with the lamps glowing faintly. A logic input now
reads the node as it actually is, not the output that is trying to drive it — so
the same drawing behaves as it would on a bench (the LED burns out at 0.8 ms and
the counter carries on), and the compiler names the LED and suggests the
resistor. [#32](https://github.com/Agustin-Delgado/repath/pull/32)

**Right-click rotates.** A part, or the whole selection, or the part you are
about to place. And zooming the scope in at `1:1` no longer slows the sweep:
a 5 ms window went from keeping 45% of the clock to 99.9%.
[#33](https://github.com/Agustin-Delgado/repath/pull/33)

**The scope window holds still, and slow stages get measured.** Zoomed out on a
long run the trace used to jump every few frames as memory compacted; now the
window is the newest samples, steady. And a stage whose period is longer than
the sample memory — the top of a sixteen-stage counter — keeps a history of its
edges, so `measure` reports its 3.3 s period instead of nothing.
[#27](https://github.com/Agustin-Delgado/repath/pull/27)

### 12 September 2026 — Phones, arrow keys, and a scope you can turn

**Usable on a phone.** The drawing takes the whole screen, the palette and the
inspector slide in as drawers, and a row of buttons stands in for the keys. Two
fingers pan and zoom; one finger on empty space pans; a finger on a part drags
it, a finger on a pin draws a wire.
[#21](https://github.com/Agustin-Delgado/repath/pull/21)

**Arrow keys nudge the selection** one grid point, five with Shift. And dragging
a whole drawing — eight chips, 160 wires — went from half a second per frame to
sixteen milliseconds. [#22](https://github.com/Agustin-Delgado/repath/pull/22)

**A fast clock no longer locks the page.** Turning a clock up to 100 MHz used to
freeze the tab, because each frame waited for the engine to finish. Each frame
now gets a time budget; the sweep slows instead of the screen, and the indicator
says how much of the timebase is being kept. When the scope's memory cannot hold
the whole window, it says so in the corner instead of drawing a smear.
[#23](https://github.com/Agustin-Delgado/repath/pull/23)

**Frequency, period and duty for every logic lane** in the `measure` panel, and
`1/Δt` next to the cursors. On the counter: 5 kHz, 2.5 kHz, 1.25 kHz down the
chain, each at 50%. [#24](https://github.com/Agustin-Delgado/repath/pull/24)

**Wheel on the scope turns the timebase.** While running it changes the window
width without restarting the run (it used to wipe the trace); stopped, it zooms
about the pointer and a drag pans. Pinch does the same on a phone.
[#25](https://github.com/Agustin-Delgado/repath/pull/25)

**A Reset button** puts a run away: clock to zero, wires uncoloured, scope
empty, switches back where they are drawn.
[#20](https://github.com/Agustin-Delgado/repath/pull/20)

### 11 September 2026 — Pinouts checked against the datasheets

**Five chips had legs in the wrong place.** The CD4027 had its two halves
swapped; the 4000-series two-input gates, the 4002/4012, the 4023/4025 and the
74266 were written from memory and disagreed with their sheets. All corrected
against the manufacturers' documents, with a test pinning every leg that was
wrong. None of them computed anything different — but which leg does what is the
whole reason a chip is on the drawing.
[#18](https://github.com/Agustin-Delgado/repath/pull/18)

**A wire running along a chip's legs can now be clicked.** Tie J to K on a
flip-flop and the wire runs straight down the row of pins; every click used to
select the chip instead. A click now tests the chip's body, not its legs.
[#18](https://github.com/Agustin-Delgado/repath/pull/18)

**Junction dots stay visible during a run.** They were being painted under the
coloured wires. [#19](https://github.com/Agustin-Delgado/repath/pull/19)

### 2–4 September 2026 — The 74xx and 4000 families

**Real chips, with real pinouts.** Nobody builds with a loose NAND; they build
with a 7400, four of them in fourteen legs with VCC on 14 and GND on 7. A new
**Chips** section in the palette, drawn as DIP packages with the leg numbers
outside and the pin names inside, and the supply pins are pins — a chip you
forgot to power collects a warning like any unconnected pin.

- Eleven 74xx gates: 7400, 7402 (with its famous outputs-first pinout), 7404,
  7408, 7410, 7420, 7421, 7427, 7432, 7486, 74266.
  [#11](https://github.com/Agustin-Delgado/repath/pull/11)
- Eleven from the 4000 family, same gates on different legs, with VDD/VSS as
  their datasheets name them: 4001, 4002, 4011, 4012, 4023, 4025, 4069, 4070,
  4071, 4077, 4081. [#12](https://github.com/Agustin-Delgado/repath/pull/12)
- The four dual flip-flops — 7474, 4013, 7476 and the CD4027 that started the
  whole request — with a divide-by-two example.
  [#13](https://github.com/Agustin-Delgado/repath/pull/13) (the flip-flop first
  needed a preset pin, [#10](https://github.com/Agustin-Delgado/repath/pull/10))
- Chips that decide rather than compute: the 74138 decoder, the 74157 mux and
  the 4511 BCD-to-seven-segment driver, with a `bcd-display` example that reads
  **5**. [#14](https://github.com/Agustin-Delgado/repath/pull/14)
- The 7447 (the 4511 for common-anode digits, ripple blanking included), the
  74151 8-to-1 mux and the 74161 synchronous counter.
  [#15](https://github.com/Agustin-Delgado/repath/pull/15)
- The 7490 decade counter, which clocks on the falling edge and has its supply
  on pins 5 and 10 — not the corners.
  [#16](https://github.com/Agustin-Delgado/repath/pull/16)

Thirty-four chips in all. **The palette scrolls smoothly again** with them in
it: their fine print is skipped at icon size, and the icons finally show the
whole package rather than a clipped sliver.
[#17](https://github.com/Agustin-Delgado/repath/pull/17)

## 0.1.0 — 31 August 2026

### 30–31 August 2026 — Flip-flops, a digit, and a site that deploys itself

**Flip-flop examples.** `flip-flop` (a D flip-flop with a toggle and a clock —
move the input mid-run and nothing happens until the next edge, which is the
lesson) and `ripple-counter` (four stages counting 0 to 15 on lamps).
[#1](https://github.com/Agustin-Delgado/repath/pull/1). Then `d-latch` and
`master-slave`, built from bare NAND gates, because the point is that a
flip-flop is not a part but a feedback loop.
[#6](https://github.com/Agustin-Delgado/repath/pull/6)

**A seven-segment display.** Eight LEDs in a package that spells a number,
common cathode or common anode as the datasheet says, with the current in each
bar shown separately. [#8](https://github.com/Agustin-Delgado/repath/pull/8) ·
[#9](https://github.com/Agustin-Delgado/repath/pull/9)

**Production deploys itself** when CI goes green on `main`, publishing the exact
build the tests ran against — the two flip-flop examples had sat merged and
green for a day without reaching the site.
[#4](https://github.com/Agustin-Delgado/repath/pull/4) ·
[#5](https://github.com/Agustin-Delgado/repath/pull/5) ·
[#7](https://github.com/Agustin-Delgado/repath/pull/7). The Rust toolchain is
pinned so a new compiler release cannot turn the repository red on its own.
[#2](https://github.com/Agustin-Delgado/repath/pull/2) ·
[#3](https://github.com/Agustin-Delgado/repath/pull/3)

### 28 August 2026 — Adders

Three adder examples with one rule: every output drives something and every
input is set by hand. `half-adder`, `adder-4bit` (ripple carry with propagate and
generate), and the `full-adder` that was already there now takes its inputs
from logic toggles.
[`a37b431`](https://github.com/Agustin-Delgado/repath/commit/a37b431). And a
fix for the lamps that sat at half brightness for a second after you flipped an
input mid-run.
[`a153301`](https://github.com/Agustin-Delgado/repath/commit/a153301)

### 14–15 August 2026 — A timeline that is an oscilloscope

**Click a switch mid-run and the waveform shows the step.** A click used to be
written as the switch's resting position and the whole run re-solved from zero,
so the trace came out flat at the new level. Now a click is an event at the
instant you made it.
[`4d5b66b`](https://github.com/Agustin-Delgado/repath/commit/4d5b66b)

**The timeline stopped being a video.** Time only goes forward: each frame asks
the engine for the next stretch and the engine carries on from where it was,
capacitor charges and flip-flop states intact. Nothing is recalculated, so
nothing repeats. [`fb44fae`](https://github.com/Agustin-Delgado/repath/commit/fb44fae)

**A transistor's current leaves by three legs.** The gate charge of a CMOS
inverter was drawn as coming out of the supply and arriving nowhere.
[`5dff112`](https://github.com/Agustin-Delgado/repath/commit/5dff112)

A run of fixes to the moving dots and readings from the reports that followed:
the dots no longer ring at the integrator's step rather than the circuit's
[`bb972be`](https://github.com/Agustin-Delgado/repath/commit/bb972be), they
follow the charge that moved rather than the instant the frame landed on
[`83374b5`](https://github.com/Agustin-Delgado/repath/commit/83374b5), a logic
edge happens when it happens rather than at the end of a step
[`31a3d38`](https://github.com/Agustin-Delgado/repath/commit/31a3d38), a
current reading cannot survive across a contact that has opened
[`3bd7e8b`](https://github.com/Agustin-Delgado/repath/commit/3bd7e8b), and a
reading belongs to the instant it was taken, not to wherever the playhead is
now [`16df6fa`](https://github.com/Agustin-Delgado/repath/commit/16df6fa).

Also: a pasted manufacturer `.model` card keeps the bulk resistance it used
to drop [`25f5d41`](https://github.com/Agustin-Delgado/repath/commit/25f5d41), a probe
survives saving and reloading
[`664152c`](https://github.com/Agustin-Delgado/repath/commit/664152c), an
imported subcircuit shows its current on the wires
[`f78272a`](https://github.com/Agustin-Delgado/repath/commit/f78272a), any net
can be chosen for the scope whether or not a wire hangs off it
[`49a83b7`](https://github.com/Agustin-Delgado/repath/commit/49a83b7), a
MOSFET's threshold drifts with temperature like the datasheet says
[`576e8e6`](https://github.com/Agustin-Delgado/repath/commit/576e8e6), and
every reactive element now asks the step controller for the resolution it needs
[`f45311f`](https://github.com/Agustin-Delgado/repath/commit/f45311f).

### 13 August 2026 — Switches, and somewhere to try it

**A public site.** [repath-lake.vercel.app](https://repath-lake.vercel.app):
nothing to install.
[`5e17ec9`](https://github.com/Agustin-Delgado/repath/commit/5e17ec9)

**A switch you can click** while the run is going, drawn in whatever position
the run has it, and a **logic toggle** that gives a gate a clean High or Low
without a pull-down resistor.
[`3630e17`](https://github.com/Agustin-Delgado/repath/commit/3630e17) ·
[`0120d76`](https://github.com/Agustin-Delgado/repath/commit/0120d76) ·
[`312512b`](https://github.com/Agustin-Delgado/repath/commit/312512b)

**A supply terminal counts as a reference.** A 5 V rail through two switches
into a NAND used to be refused for "no ground"; the supply's other end is the
ground, so the drawing was complete all along.
[`0243539`](https://github.com/Agustin-Delgado/repath/commit/0243539)

**Gates with three and four inputs**, because a three-input AND is a real part
and chaining two-input ones costs a propagation delay that changes the answer.
[`0ba8a9f`](https://github.com/Agustin-Delgado/repath/commit/0ba8a9f)

**The app opens on an empty sheet**, not on somebody else's circuit.
[`335dbb4`](https://github.com/Agustin-Delgado/repath/commit/335dbb4)

### 4 August 2026 — A scope with knobs, and parts you can buy

**Probes.** Drop one on a wire to measure from there, named after what you are
trying to find out. And nets are named after what is attached to them, so a
trace is called `V1.+ · R1.a` rather than `n1`, and pointing at one in the
list lights that net up on the drawing.
[`7077845`](https://github.com/Agustin-Delgado/repath/commit/7077845) ·
[`17fa25d`](https://github.com/Agustin-Delgado/repath/commit/17fa25d)

**A scope you can turn.** Each trace on its own scale, slid clear of the others;
cursors to measure against; and the numbers you would otherwise read by eye —
peak-to-peak, mean, true RMS, frequency, duty, rise time, overshoot — in a
panel. [`31abee2`](https://github.com/Agustin-Delgado/repath/commit/31abee2) ·
[`4682dee`](https://github.com/Agustin-Delgado/repath/commit/4682dee) ·
[`6e2170f`](https://github.com/Agustin-Delgado/repath/commit/6e2170f)

**Parts that are the part you are going to buy.** Paste a manufacturer's
`.model` card onto a diode or transistor, or a `.subckt` for an op-amp, and it
becomes that part — with the vendor's input impedance, output resistance and
pole, so a stage runs out of gain where the real one does.
[`91da75f`](https://github.com/Agustin-Delgado/repath/commit/91da75f) ·
[`ae74266`](https://github.com/Agustin-Delgado/repath/commit/ae74266)

**An op-amp that runs out of bandwidth and slew rate**, instead of an ideal that
made every op-amp circuit work better than the bench.
[`97c8089`](https://github.com/Agustin-Delgado/repath/commit/97c8089). A diode
with bulk resistance, so a rectifier's curve bends away from the exponential at
an amp. [`642f627`](https://github.com/Agustin-Delgado/repath/commit/642f627).
One diode part covering silicon, Schottky, germanium and zener, since they are
one equation with different numbers.
[`746f019`](https://github.com/Agustin-Delgado/repath/commit/746f019)

**Temperature.** One setting for the drawing, beside the run length, reaching
every device that has an opinion — does it still work in a cold car?
[`227bd42`](https://github.com/Agustin-Delgado/repath/commit/227bd42)

**Tolerances.** A 1% resistor is a 1% resistor; run the circuit with the parts
you are going to be sent rather than the ones on the label, and see where every
sample went. [`c536ff5`](https://github.com/Agustin-Delgado/repath/commit/c536ff5) ·
[`837152b`](https://github.com/Agustin-Delgado/repath/commit/837152b)

### 3 August 2026 — Parts that fail, and models worth checking against

**An LED driven past its rating burns out during the run**, not after it, so the
waveforms downstream describe the circuit that would actually exist.
[`a27ecbb`](https://github.com/Agustin-Delgado/repath/commit/a27ecbb) ·
[`9108579`](https://github.com/Agustin-Delgado/repath/commit/9108579)

**Transistors with an Early voltage** (a stage into a high impedance no longer
amplifies without limit), **junction and gate charge** (an amplifier no longer
keeps its gain to infinite frequency), and a diode that stores charge and takes
time to turn off. [`aaae808`](https://github.com/Agustin-Delgado/repath/commit/aaae808) ·
[`a9c5968`](https://github.com/Agustin-Delgado/repath/commit/a9c5968) ·
[`8f1eb74`](https://github.com/Agustin-Delgado/repath/commit/8f1eb74)

**Current arrows mean what they draw**, and a branch carrying one amp reads
`1.00 A`, not `1.00e+3 mA`.
[`5616056`](https://github.com/Agustin-Delgado/repath/commit/5616056)

**A value applies when you stop typing**, not when you press Enter.
[`c293476`](https://github.com/Agustin-Delgado/repath/commit/c293476)

**Two parts placed pin to pin leave a wire behind when you pull them apart**,
instead of disconnecting in silence.
[`2d31ee7`](https://github.com/Agustin-Delgado/repath/commit/2d31ee7)

### 2 August 2026 — Wires that behave

A day of reports about wires, each fixed the same day: a wire goes straight when
straight is available
[`d7055be`](https://github.com/Agustin-Delgado/repath/commit/d7055be), the first
drag settles rather than the second
[`b2d999a`](https://github.com/Agustin-Delgado/repath/commit/b2d999a), a wire
leaves a terminal the way it points
[`a791fa1`](https://github.com/Agustin-Delgado/repath/commit/a791fa1), a wire
that would end in mid-air is refused
[`b7881ed`](https://github.com/Agustin-Delgado/repath/commit/b7881ed), a wire
that ends up running along another is cut back
[`001c30e`](https://github.com/Agustin-Delgado/repath/commit/001c30e), a wire
splits where another one ends on it
[`ef28f52`](https://github.com/Agustin-Delgado/repath/commit/ef28f52), the
circuit no longer comes apart when things move
[`be994cc`](https://github.com/Agustin-Delgado/repath/commit/be994cc), only the
thing you dragged moves
[`65252be`](https://github.com/Agustin-Delgado/repath/commit/65252be), and a
junction stays standing when a pin walks away from it
[`43b08a0`](https://github.com/Agustin-Delgado/repath/commit/43b08a0).

**The wire mode is gone**: dragging off a pin draws a wire, so a mode that only
duplicated that gesture was a mode worth removing.
[`7e39c60`](https://github.com/Agustin-Delgado/repath/commit/7e39c60)

**Edit a value as a number and a scale.** Arrow keys step the number, Shift for
ten at a time, Alt for a tenth; the prefix is its own control.
[`ccb41ac`](https://github.com/Agustin-Delgado/repath/commit/ccb41ac)

**Simulate when asked, then keep up.** Nothing runs on load; press Run once and
the results follow every change to the circuit from then on.
[`dfe7051`](https://github.com/Agustin-Delgado/repath/commit/dfe7051)

Labels sit against their own symbol rather than floating at the height of the
tallest part in the catalogue.
[`8ba05d9`](https://github.com/Agustin-Delgado/repath/commit/8ba05d9)

### 1 August 2026 — The first day

A mixed-signal circuit simulator in the browser: a Rust engine compiled to
WebAssembly, a Svelte front end, nothing sent to any server.
[`ea0d5a7`](https://github.com/Agustin-Delgado/repath/commit/ea0d5a7)

By the end of the day it had a proper canvas with snapping and hit testing
[`da4850d`](https://github.com/Agustin-Delgado/repath/commit/da4850d), wires
coloured by voltage and current animated along them
[`f7594a9`](https://github.com/Agustin-Delgado/repath/commit/f7594a9), AC
analysis with Bode plots
[`b224fff`](https://github.com/Agustin-Delgado/repath/commit/b224fff), wires
that are routed connections rather than loose segments, so dragging a part keeps
it wired [`3127749`](https://github.com/Agustin-Delgado/repath/commit/3127749)
· [`8a608c0`](https://github.com/Agustin-Delgado/repath/commit/8a608c0), a
delete that heals the wire through a two-pin part and rotation that orbits
the selection's centre
[`2e37d00`](https://github.com/Agustin-Delgado/repath/commit/2e37d00), and an
Escape that actually cancels a drag
[`5c3c4e1`](https://github.com/Agustin-Delgado/repath/commit/5c3c4e1).
