# Backlog

Everything known to be missing, wrong, or worth doing, sorted by MoSCoW.

The point of this file is that nothing lives only in someone's head. If a
limitation is not written down here, a user will find it before we do.

**Must** — 1.0 is not credible without it.
**Should** — significant value, not blocking.
**Could** — good if it comes cheap or someone wants it.
**Won't (this time)** — deliberately out of scope, with the reason.

---

## Known limitations

Not bugs — deliberate simplifications that a user could reasonably trip over.
Each one should either move into Must/Should below, or be documented in the UI.

| Area | Limitation | Impact |
|---|---|---|
| Schematic layout | The 55 examples of 28 December 2026 and two test circuits, drawn again from words as for an assistant, have 46 places where print or a name lies over something | Those labels are hard to read |
| MOSFET | A square law, with subthreshold conduction, mobility reduction and body effect only where a `.model` card or the inspector asks for them; a new NMOS is a 2N7000 with mobility reduction, a PMOS and an NMOS saved before are the square law alone | A palette NMOS carries nothing below its threshold until `n` is given, and crosses 1 mA at 2.5 V against a 2N7000's typical 2.1 |
| MOSFET | No `VMAX`, `RD`, `RS`, `VDMOS` cards, or bulk junction capacitances; `THETA` stands in for velocity saturation and series resistance both, and the saturation voltage stays at the overdrive | Fitted to typical curves, a 2N7000 is within 16 % and an IRLZ44N within 30 % |
| MOSFET | Below threshold the drain saturates over `n·Vt` of `Vds`, where a real part and EKV take `Vt` | A stage biased in weak inversion with less than 0.2 V across it reads low |
| MOSFET | Bulk tied to source on a drawn part; only a `.subckt` can put it elsewhere | No four-terminal symbol |
| MOSFET | The gate follows the Meyer model only when a `.model` card gives `TOX` with `W` and `L`; a part from the palette keeps constant gate capacitances | A palette part's gate charge curve has the same slope either side of its plateau |
| Diode | The breakdown knee is drawn at 1 mA whatever a card's `IBV` says, and the card's `IBV` is not reported. A palette zener takes the current of its voltage as **Test current** | A card quoted at 20 mA breaks down about 0.1 V high. The exact shift is `n·Vt·ln(IBV / 1 mA)`, not applied: it would move every pasted diode that gives an `IBV` |
| Diode | A numbered zener has the forward curve and capacitance of a small switching diode and a fixed series resistance | Its dynamic impedance and junction capacitance are far under a real 1 W part's. A 1N5408 takes its stored charge from the 1N4007 |
| BJT | A numbered transistor has no high-current roll-off (`IKF`), low-current leakage (`ISE`) or series resistances (`RB`, `RC`, `RE`) | Its gain is nearly flat from microamperes to amperes and its saturation voltage is under a data sheet's typical one, most of all at high current. The capacitances of the S8050 and S8550 are estimates: their sheets give none |
| Electrolytic capacitor | How long it bears a voltage past its surge rating, or more than 1.5 V the wrong way, is chosen: it heats as one mass of 10 ms. No maker gives a figure | A real one may last far longer, or go sooner |
| Sensor boards | What is sensed is a setting from 0 to 1, not light, sound or water with units of their own, and a sound is a level and not a wave. Sellers differ on which way the sound, Hall and reed boards switch: here they go high | A real board's threshold and polarity can be other |
| Two-colour LED | It burns as one part: when one die goes, the whole LED is drawn burnt. A real one keeps the colour that did not burn | The other colour does not light after the burn |
| TM1637 display | The current is steady and not scanned digit by digit, the keys are not read, and the least times of CLK and DIO are not checked. No maker's drawing was found for the board | A program that drives the two wires faster than the chip takes still works here |
| Stepper motor | A step is taken at once if it is not too soon: up to 600 a second from a standstill and 1000 once turning, the sheet's idle in- and out-traction frequencies. Between the two, each step may come in no less than half the time of the one before, a rule the sheet does not give. The sheet says the motor does more than those figures, so a real one can manage more. No load holds it back. The gearbox is taken as 64 to 1, as the sheet says; the real one is 63.68 to 1. The coils have resistance and no inductance. A channel of the board's ULN2003 is a switch that drops 0.9 V at the coil's current, not two transistors: it drops as much at any current, switches at once, and has no clamp diode. Clockwise is as the maker's table gives it, which some tutorials state the other way round. No maker's drawing was found for where things are on the board | A sketch at the edge of those rates can turn a real motor and not this one. A loaded motor that would stall still turns here |
| Infrared remote | Every receiver hears every remote: light, distance, aim and interference are not modelled, nor the receiver's delay. The remote sends NEC only, one address, and its codes are those of the "car MP3" remote. A key held for more than 10 s stops repeating | A sketch that depends on a weak or noisy signal works here |
| 1088AS matrix | On its header, the columns and the rows R1 to R3 are where the data sheet has them (waveshare.com/w/upload/5/59/MATRIX.pdf, page 2). R4 to R8 (pins 12, 1, 7, 2 and 5) are from memory of the pinout in common use. No maker's drawing was found for the board | A real module may carry R4 to R8 on other pins |
| Part drawings | The sensor boards have the size SunFounder gives and their parts placed by its pictures. The soil fork (60 by 20 mm) and the rain plate (54 by 40 mm) are the sizes shops list, and the can of the SW-420 is measured off a picture. The TCRT5000 is drawn on top, though it looks down from under the real board, and the underside of the gas board is not drawn. The distance between the legs of a capacitor 20 mm across or more is from memory | These drawings are not a mechanical reference |
| MQ-2, water and touch | The MQ-2 does not warm up: it reads at once. Gas is a setting and not a concentration. The water board's S goes in a straight line with the level. The TTP223 answers at once, where a real one takes 60 to 220 ms | A sketch that waits for these still works; one that does not is not caught |
| Numbered parts | No rating of a numbered transistor, MOSFET or regulator is checked: collector or drain current and voltage, package power, second breakdown, or the heat of a regulator. One pinout for each number: the P2N2222A, C-B-E, is not offered | A 2N3904 carries 5 A and nothing says so. An AMS1117 from 12 V at 800 mA runs for ever |
| MOSFET | The IRF520 and IRLZ44N are fitted to typical curves at 25 °C with the level 1 law, and their output capacitance is the same 20 pF as a 2N7000's | Above threshold they are within about 20 %, and an IRLZ44N near 2.5 V carries more than its curve. A fast switching node rings higher and sooner than with the real 150 to 400 pF |
| Unfinished wiring | An RGB LED or a seven-segment display with one leg on the circuit and another on a capacitor whose other leg is on nothing is not solved | The run stops with a singular matrix or at the step limit. Wire the capacitor's other leg, or take it away |
| Analog to logic | A voltage crossing a logic threshold is found once the step that holds it is solved, by which time the logic may have run further. Levels settle right; an edge already taken or missed is not done again | A flip-flop, counter or memory clocked or released from reset by an analog node, within a step of a digital change of its other inputs, can act on the newer data or miss the edge. A smaller step narrows it |
| Switch | AC stamp ignores the control-voltage dependence | Correct for a switch used as a switch, wrong for one used as a modulator |
| Switch | A click during a sweep lands at the newest instant, never in the past | The run only goes forwards; to see an operation at a particular moment, schedule it and sweep through that moment |
| Live edits | A value changed during a sweep — a resistance, a capacitance, an inductance, a source's level, a potentiometer's wiper or a variable capacitor's setting — lands at the newest instant, like a click on a switch, and everything solved before it stays as it was. A capacitor keeps its charge across the change and an inductor its flux, so turning a capacitance down raises the voltage across it, as on the bench. Anything else still starts the run again: a part or wire added, moved or removed, a type changed, a program loaded, the temperature, a source's frequency, timing or waveform shape, a resistor's temperature coefficients, a capacitor's initial voltage, a transformer's or fuse's values | Scrubbing back past an edit shows the samples solved with the old value, but the part's label and inspector show the value as it is now, since the drawing keeps one value per part. The edit instants are kept with the run (`retunes`), not in a `.repath` file, link or draft, so a reopened circuit starts from the newest values rather than replaying the turns. Left out of the versioned format on purpose: a document holds the circuit and how it is run, never a run — the samples and the switch operations are not in it either — and the retunes alone cannot replay one, since the drawing already holds the values they changed to and not the ones they changed from. Saving a run would mean a new format version carrying the starting netlist's values, the operations and the retunes together. A voltage source's frequency changed live would make a sine's phase jump, so it restarts on purpose. The signal generator instead takes a new frequency, waveform, level or load setting in place and keeps its place in the cycle, and the multimeter's function and jack are turned in place |
| Multimeter | It reads in a run in time only, and averages up to the last 100 ms of circuit time, the later half of a run until 200 ms have passed. A reading of a signal slower than about 20 Hz follows the signal. Scrubbed back to before the dial was moved between volts, amperes and ohms, or to the other current jack, it shows no reading | Early in a run, and with a slow signal, the figure moves as a real one does, but not by the same amounts |
| Multimeter | No fuses, hold, min/max or manual range, and continuity is shown on the glass and makes no sound. AC has no bandwidth limit, where the Fluke 175 the figures come from is specified from 45 Hz to 1 kHz | A current jack takes any current and reads `OL`; AC at 100 kHz reads true where a hand meter reads low |
| Multimeter | In ohms, "the circuit has power" is worked out from the drawing: a source on a loop with the two leads, an open switch counted as a way through | It can say so where a real meter would read right |
| Frequency counter | Frequency and period only, in a run in time. No attenuator, low-pass filter or totalise, and the trigger level is fixed at the mean of the signal. It makes the engine solve every edge of what it is on, and its 35 pF is left out on a node a logic output drives | A fast clock with a counter on it runs somewhat slower, and much slower where a resistor stands between them, and a noisy signal is counted as it crosses, with no knob to stop that |
| Wattmeter | No ranges, no overload, no integration to watt-hours, and no harmonics. It averages up to 250 ms, only the second half of a run until half a second has passed, and a signal under about 8 Hz follows its cycle. No series inductance in the current input | A current over 20 A reads as if it were fine |
| Signal generator | No sweep, burst, modulation or noise. A square's edges take a thousandth of its period. In a frequency sweep it drives 1 V behind its 50 Ω, with no phase of its own to set, and adds to any other source with an AC drive. A DC sweep cannot turn it: that takes a voltage source | A square's true RMS reads 0.07 % low, and edges at 1 kHz take 1 µs where a bench generator's take nanoseconds |
| Bench supply | Each output is ideal but for its limit: it goes between constant voltage and constant current at once, with no overshoot, ripple or noise, where a DP832 takes under 50 µs to settle after a change of load. It takes back at most 10 mA from a load above its setting, a figure the data sheet does not give. It has no over-voltage or over-current protection and no series or parallel key. A frequency sweep sees a short while it holds its voltage and an open while it holds its current | A sketch or a converter that counts on the output ringing, or on a supply that folds back and latches off, shows neither |
| I²C and SPI masters | An I²C master talks to the modules only on a bus no board's program drives: two masters are not simulated, and a board that is a slave does not hear it. It waits for no clock stretching and does no 10-bit address, and it is never a slave. With a wire to anything analog, its pull-ups are as strong as a driven output, not the Aardvark's 2.2 kΩ to 3.3 V, and its signals are at the circuit's logic level. A transfer that reads is one write then one read: there is no free-form script of starts and stops, and SPI has no bit order or word size | A multi-master bus, a module that stretches the clock or a part that wants the low byte first cannot be tried; an edge on SDA is squarer on the scope than on a bench |
| Pattern generator | Eight lines and a clock, up to 1,024 steps. No pulse, random or other generated pattern types beyond count and walking one, and no file import. Every line drives: none is open-drain or released. TRG is read at the drawing's levels, not at the levels chosen for the outputs. Its lines are from 0 V wherever its GND lead is; a lead on another net is warned about, not modelled. A change to the pattern starts the run again. |
| Curve tracer | DC only, one operating point per step: no heating, no capacitance loop, no pulsed test. Fixed 700 Ω and at most 12 V, as a pocket analyzer: a power MOSFET is seen only up to about 17 mA. A supply in the circuit stays on. It does not identify the part or its pinout. No thyristor or triac trigger curves. |
| Supply | Supplies of one name, on any sheet, are one net held by one ideal source: the first of them in the drawing. Unnamed, a supply is named after its voltage (`5V`) | The rail's whole current is read at that first symbol and none at the others, though the wires to each show their own run's share. A box's pin reports none of a shared rail's current, since how much of it crosses the pin rather than reaching a load by name is not defined. Two of one name at two voltages are refused; two of different names wired together still build one source and a warning, unless a name then holds another run of wire at a voltage other than its own, which is refused. A DC sweep set to a supply whose rail is held by a supply inside a block turns nothing, since the sweep reaches only the drawing's own sources |
| Logic bridge | A tri-state net switching too fast to resolve is averaged as though it were always driven: its high-impedance intervals count as mid-rail through the bridge's output resistance | An LED or RC fed by a fast tri-state bus sits nearer mid-supply than it should; resolved edge by edge (slower nets, or a narrower window) it is right |
| Op-amp | One pole, and no CMRR, PSRR or output current limit | Bandwidth, slew rate, offset, bias current and output resistance are modelled; a design that fails on common-mode rejection will not fail here |
| 555 | Its two comparators have a 100 MHz gain-bandwidth, so they answer the ramp a fraction of a microsecond late, and the capacitor overshoots both thresholds a little | An astable runs slow against the datasheet's formula, which has no delay in it: 1.6 % at 5 kHz, 4 % at 48 kHz, 7 % at 100 kHz, 9 % at 218 kHz. A real one is late too, by 0.1 to 0.2 us an edge where this is 0.2 |
| Temperature | One number for the whole circuit; no self-heating and no per-part rise | A resistor dissipating a watt is at the same temperature as the air around it |
| Logic analyzer | I²C is drawn on SDA and SCL only while something looks at them and the window is 10 ms or less, and drawing it costs about five times the run without it | A bus opened in the middle of a run is read from the next START, and the OLED voltmeter runs far under real time while its bus is on the scope. The scope says when a bus is not drawn and how to get it, and a file saved then has x over its transfers, not the idle level |
| Logic analyzer | 1-Wire is read at standard speed only, and the function commands are the DS18B20's. The low times of WS2812 bits are not judged, as the Adafruit library's are under the data sheet's and pixels take them. A limit is met within 1 % | A part with other commands gives its bytes with no names; a WS2812 with a low time out of the sheet is not marked |
| Probe | No differential pair | The scope plots each net against ground; a difference is a math channel there, and `V(a,b)` in the command line |
| Scope | A math channel, the cursors and the reference read the samples still in memory, not the minimum and maximum kept of what came before them. The reference is not saved with the circuit. The XY display scales itself and takes no notice of the gain knobs. A math channel is of two traces, not of another math channel | In a long window on a fast circuit a math channel starts part way across; save the reference again after a reload |
| Current probe | It is put on pins of parts. A probe taken from a wire or a jumper is the sum into the pins on one side of it at that moment, and a wire with a second path around it has none | A part added later to that side is not counted until the probe is put on again |
| Current probe | No figure for a net with logic only, an op-amp's input or a gate symbol's pin. In a sweep in frequency, none either for one of two legs of a part on the same net, as in a transistor wired as a diode, or for the supply legs of a logic output. In a long window its past reaches only as far back as the samples still held when it was put on. A manual trigger level keeps its number when the trigger moves between a voltage and a current | A 0 V source in series gives a figure where there is none |
| Noise | Each noise generator is independent and white or 1/f around one operating point. A bipolar transistor has no terminal resistances, so no base-resistance noise; a junction in breakdown has plain shot noise, not avalanche noise; a MOSFET has no induced gate noise; sources, logic outputs and chips' own references are silent; an op-amp is an input voltage and a current at each input, with one corner for the voltage alone, and its figures are data sheet typicals where there are any. Flicker is off until KF is set, and no palette part sets it | A low-noise front end on a low source resistance reads quieter than the bench, and so does a Zener reference. A bench adds hum and pickup, which no analysis here has |
| Monte Carlo | Uniform draws. The parts of a matched set move exactly together | A real pair keeps a small mismatch of its own, which neither a sample nor the worst case shows |
| Worst case | Only resistors, capacitors, inductors and potentiometers have a tolerance: supplies, semiconductors, op-amp figures and temperature stay put. Each part is tried at five points and the corner is checked one part at a time, so it is not every corner tried. The app takes one result at a time and none of a DC sweep | A peak narrower than a quarter of a tolerance can be missed, and so can a corner that only three parts moved at once would show |
| Solver | At the default tolerances a switching circuit carries an error of a percent or two, and nothing tightens them | The motor of the breadboard example turns 1.7 % fast; with tolerances ten times tighter, 0.3 % |
| Current figures | For one sample, the currents at a node do not add up where a part stops being what it was: the sample an LED burns out, which already reads 0 mA in the LED and not yet in what feeds it (81 mA in *LED driver*) | A spike of one sample in a sum of currents, or in a math channel of them. No voltage is wrong |
| Current figures | A capacitance's current is the one the integrator solved. On a few fast edges the trapezoidal rule alternates about the true value for some tens of steps before the step shrinks or the solver damps the branch: up to 1.9 mA on a diode reading 6.9 mA in *Uno switching a relay on a breadboard*, for 35 ns, and 2 % of the peak in the motor example | A fuzzy edge when zoomed to nanoseconds. Charge and average current are right |
| Solver | A ring gets fifty steps a cycle only once it has been seen for a cycle and a half, and only while it lasts: a Q of about 7 or more, a swing over 0.7 % of the state's largest value, and no source corner on it in between. A lighter or shorter ring is stepped by the error of one step, about twenty steps a cycle | An LC tank is 4.9 % out on average after 25 cycles and a 10 MHz crystal 7.7 % after 40, mostly from the phase lost in the first cycle and a half and then 0.15 % of period. 100 steps a cycle gives 2.7 % and 4.1 % for twice the solves. A tighter error tolerance for every circuit is dearer and worse: a seventh of it gives the tank 5 % for 42 % more solves over the built-in examples |
| Solver | A solved step is checked against its own charge-and-flux error estimate and taken again shorter when it was too long, but the heat a fuse or an LED takes is not: its limit is read from the accepted current, so a step into a sudden overload is sized by the current before it | A fuse or an LED meeting a surge with no corner to announce it heats over one step a little longer than the surge warrants, and blows up to that step late |
| Solver | The step controller steers by stored charge, never by a device's conduction | A signal small beside a junction's 26 mV converges at the default step; one that is not is under-resolved and nothing says so. A 10 mV sine into a bipolar base reads 2.29 V at the collector against 1.79 V solved properly, and the drive that binds the step is the waveform's own fifty-points-per-cycle rather than anything the transistor asked for. Tightening that heuristic is not the answer — five hundred points a cycle still reads 2.12 V — so the fix is a step control that watches the nonlinear current. Deliberately not taken: it is a heuristic rather than a truncation error — nothing there is integrated — and it would cost five to twenty times the steps on every nonlinear circuit, which is paid by the live animation. Until it is measured properly across a spread of circuits, a large-signal answer wants its step set by hand |
| Drawing | The live layer shows one number per frame, and a frame covers tens of microseconds of simulated time | An event shorter than a frame is drawn as its average rather than resolved: through a contact bouncing for 266 us, the reading beside the switch stays in the milliamps at 1x playback and falls to 110 uA at 0.25x, where the engine has picoamps. That average is deliberate — sampling one instant per frame drew a CMOS inverter as a dead circuit on almost every frame — but it is never taken across a change of state any more: the mean runs from the last digital transition inside the span, and a frame the playhead crosses an operated part on reads the instant. Before that, flipping an input of the half adder left both lamps at half brightness for about a second. The symbol keeps its actuated position throughout, which is the one thing about it that is stable and true; making the blade follow the frame instead was considered and refused, because at frame rate it would show some transitions and not others, and a symbol flickering four frames reads as a rendering fault rather than as data. The chatter is drawn sharp on the scope, which is where a sub-frame event belongs |
| Digital | An analog load on a net that is also an input of a feedback loop stops the loop settling | The four-NAND D latch with an LED straight off Q and QN sits at unknown on both outputs forever; take the lamps off and the same drawing settles to Q high, QN low in three gate delays. The loop is fine on its own — the engine walks a cross-coupled pair to a fixed point in two delta cycles, verified in `digital.rs` tests for both NAND and NOR — so it is the bridge to the analog side that costs the net its state. Both latch examples drive their lamps through a buffer, which is what a real board would do anyway, and that is a workaround rather than a fix |
| Flip | A flip reflects the selection about its own centre, so a part's pins move with it and the wires on them are re-routed. Where that would swap the nets of two of its leads — a transistor's collector and emitter, a diode's ends, a source's terminals — the flip is undone with a notice rather than allowed to rewire the circuit. It is the same rule a turn keeps, and the same rule a diode's direction deserves. A part whose two ends are the same piece of metal — a resistor, a capacitor, a variable capacitor, an inductor, a fuse, a lamp — flips freely, and so does any selection flipped together with its wires. Displays do not flip at all: a seven-segment's lit bars, a bar graph, a matrix and an LCD read their content from the same frame as their symbol, so a mirrored one shows mirrored digits and backwards letters | A single transistor in a wired circuit cannot be flipped on its own. Select it with its wires, which flips the arrangement as one figure, or move its wires clear first. The alternative — flipping the symbol and leaving its pins where they are — is not available: a transistor's leads are drawn by the same paths as its body, so a pins-still flip tears the symbol apart. Flipping a selection that contains a display is refused whole, because the wires of the other parts would follow a figure the display stayed out of |
| Digital | A flip-flop with preset and clear both active reads as cleared | The 7474, 7476, 74112, 4013 and 4027 drive Q and its complement high together in that state |
| Digital | A folded burst with an even number of edges is measured as though its half cycles were equal | Its frequency and duty are off by about one part in the number of edges: nothing over hundreds, a quarter over four |
| Digital | No setup/hold checking, no X-propagation through timing | A metastable design simulates as if it were fine |
| Digital | A logic input with no pull to either rail is refused rather than guessed | The gate is handed unknown and the node reads "floating"; what it would do on a real board depends on what its input capacitance picked up, which is not a thing to simulate |
| Digital | No fan-out limit. Gate symbols all have the drawing's logic family; a chip can have its own | Every input is free to drive |
| Logic family | A chip's own family needs a supply the drawing knows before the run: a divider or a regulator leaves the drawing's family, with a warning. Its outputs then follow its supply legs through the run; its delays and warnings are those of the set voltage | A chip behind a regulator or a series resistor reads and drives as the drawing does |
| Logic family | An output is one resistance for both levels: HC and HCT 50 Ω at every supply, LS 100 Ω as the drawing's TTL, CD4000B 400 Ω at 5 V and 200 Ω from 10 V, the CD4511 40 Ω | An LS or CD4049/4050 output sinks several times more than it sources, and an HC output is weaker at 2 V |
| Logic family | The sheets give no typical switching point for HCT or LS inputs: 1.5/1.3 V and 1.45/1.25 V, between the guaranteed 0.8 and 2 V. The warning of a TTL high into a CMOS input is for chips that have a family | A 74LS output into a chip As the drawing says nothing |
| Logic family | The number printed on a 3D chip stays SN74 or CD, whatever its family | The schematic and the flat breadboard print the family's number |
| Logic inputs | A DC sweep solves every point around the levels the logic has with nothing read: an input that comes from volts, a supply or ground included, is unknown in it. The frequency and noise analyses and a run do read it | Sweeping the input of a gate drawn on the sheet does not move its output. Reading it needs a rule for hysteresis from one point to the next |
| Digital | Gate delay is one number, the same for a rising and a falling edge | A real part is slower one way than the other, and slower again as it warms |
| Digital | A package's delay is one typical figure from its data sheet, at 5 V or 4.5 V, on the block at its legs. A chip with a family scales it by that family's gate at its set supply: HC 2 to 6 V, HCT 4.5 to 5.5 V, LS 5 V only, CD4000B 5 to 15 V, and the end figure outside those. As the drawing it follows neither, and the chips that say no delay answer after 1 ns a gate | A CD4000B on 3 V is as quick as on 5 V; a ripple of many gates As the drawing arrives sooner than on a real part |
| Digital | A level read off an analog node can arrive after the digital side has gone past that instant. A gate or flip-flop that already answered with the old level then has the last word | Seen where a chip read its own pin back: a 7448 blanked by its ripple output, which now blanks its segments directly. A circuit that changes a logic input and an analog one in the same nanoseconds can be left showing the old level |
| Driver arrays | A channel of the ULN2003 or ULN2803 is an input of 4.1 kΩ, a switch that closes at 2 V and opens at 1.4 V, and a diode with 1 Ω under the output, not the two transistors of its Darlington: it is all on or all off, switches at once, and leaks nothing but the switch's 10 MΩ | An input held between the two levels, or driven through a large resistor, does not turn the output partly on; storage time is not seen |
| Multiplexers | The 4051, 4052, 4053, 74HC4051, 74HC4052, 74HC4053 and 74HC4067 are switches their address legs work directly: no delay from address to channel (450 ns for a CD4000 one and about 20 ns for an HC one on the sheets), no break before make, no protection diodes, leakage or capacitance, one on-resistance at any supply and signal, and thresholds of 30 % and 70 % of the supply read at the start of the run. The 74HC4067 is the bare wide DIP, not the breakout board it is often sold on | A channel read sooner than a bench 4051 settles reads right here. A signal beyond the supplies passes where the real part clamps it: a run in time says so, a sweep does not |
| 4060 | The oscillator is two logic inverters with no linear region, no protection diodes and no Schmitt input, switching at the levels of its family, or of the drawing's | The sheet's resistor and capacitor run at 1 / (2.2 R C). A crystal does not set the frequency: the inverters chatter around it |
| Digital | An input switches at its family's typical threshold, the same for every part: half the supply for CMOS with 0.2 V between rising and falling, 1.25 V and 1.45 V for TTL. The guaranteed V_IL and V_IH a datasheet prints are not checked against | A part whose threshold sits at the far edge of its tolerance is not simulated, and a voltage between the guaranteed limits that a real gate might read either way is read as the typical part would |
| Supply current | A chip's own draw is one static figure off its datasheet at 5 V: typical where the sheet gives one (NE555, op-amps, comparators, L293D logic supply, 74LS parts, the ATmega328P scaled by its clock), the guaranteed maximum for static CMOS (74HC 2/4/8 µA, CD4000B 0.25/1/5 µA by size). It does not follow the supply voltage, and CMOS switching current (C_pd·V²·f) is not modelled | A 74HC counter clocked at 10 MHz draws a few milliamps on the bench and microamps here; a 555 on 15 V draws its 5 V figure. The load current an output delivers is exact either way: it comes in at the package's VCC leg and leaves by its GND leg |
| Supply current | No LS154 figure was read, so a 74154 as a TTL part draws nothing of its own. Memories (6116, 62256, 28C16, 28C256) draw nothing of their own: their current is milliamps selected and microamps not, which follows the chip select rather than being one figure. The MAX7219 draws its 150 µA shutdown figure and none of the LED current it drives, which follows what is on the display | A memory's or a lit matrix's supply wire carries less than on the bench. What their outputs deliver into a load still comes through their supply legs |
| Supply current | A logic output of the drawing's family has that family's level, not its package's VCC: the current it delivers comes through the package's legs, but a chip on a sagging rail still drives a full-height high. Gate symbols with no supply pins drawn take their output current from ground, as before | A 74HC04 on a 3 V rail in a 5 V drawing sources 5 V highs out of 3 V. On a net a package and a bare gate symbol drive at once — contention, or two outputs tied — the package's legs carry the whole of it, the symbol's share included |
| Microcontroller | A port pin reads its net as the ATmega328P's Schmitt input, 0.52 and 0.43 of its supply, only when every input on the net is a port pin. A net a gate also reads is read once, with the drawing's logic family, for both | A slow edge shared by a port pin and a gate reaches the pin at the gate's threshold, without the pin's half volt of hysteresis |
| Microcontroller | The ATmega328P, and in the engine the ATmega2560, for which there is no part yet; and only their CPU, GPIO, external and pin-change interrupts, the timers, the USARTs, the TWI, the SPI as a master, the EEPROM, the ADC and the watchdog. The analog comparator is registers and nothing more, and an ATmega2560 has no external memory interface | What is left out was made to finish rather than hang where a sketch waits on a flag, so the symptom is a wrong value, not a frozen chip — and the first time a program puts the SPI in slave mode, sends an I2C address nothing on the bus answers or reads the comparator, the run says so in the inspector and the issues box. |
| Microcontroller | The ATtiny85 runs a sketch compiled in the inspector with the arduino:avr core, or a `.hex`. There is no serial monitor. The core gives it `pinMode` and `digital*`, `millis`, `delay` and `micros`, `analogRead` of A1 to A3, `analogWrite` on pins 0 and 1, interrupts, and a `tone()` of repath's own on Timer1; it has no `Serial`, `Wire` or `SPI` for it, `analogWrite` on pin 4 only switches it (other ATtiny cores give PWM there, from OC1B), and the libraries are not built ahead for it: one that needs a peripheral the chip has not does not compile. It has the CPU, port B (PB0 to PB4; PB5 is RESET and is not a pin), INT0 and the pin change interrupt, Timer0, Timer1 with its PLL and dead times, the converter, the USI with the I2C modules on its wires, the EEPROM, the watchdog and sleep. Not there: the temperature sensor and the converter's auto-trigger sources other than free running (both said), the USI clocked by Timer0's compare match (said), the analog comparator (said), and the power reduction bits and the fuses, whose registers hold what is written and do nothing. Timer1 clocked by the PLL moves its pins on CPU cycles, so an edge is up to one late, and the delays of its synchronisers are left out. A chip at 16 or 16.5 MHz is taken to run on its PLL, on from reset. The I2C modules hear the chip's own side of SDA (PB0) and SCL (PB2), whether the USI or the program moves them: none stretches the clock, and what another part does to the lines does not reach them. On an ATmega only the TWI reaches a module. RESET is not a pin | CLKPR divides the clock set in the inspector. Fuses are not read: at 1 MHz a chip is taken to have CKDIV8, 8 MHz divided by 8. A PWM of 250 kHz at 8 MHz has its duty in steps of a thirty-second |
| Microcontroller | The watchdog counts its 128 kHz oscillator at exactly 128 kHz, from the CPU cycle that switched it on or ran `wdr`, where the silicon's oscillator runs free and is a few percent off with voltage and temperature. It is the fuses' safety level 1 (WDTON unprogrammed, as on an Uno). On the Uno board, what Optiboot 4.4 (the Arduino AVR core's bootloader for it) does after every reset is done in its place, in no time: MCUSR read and cleared, the watchdog switched off, and the program started — it does not pass the old MCUSR on in r2, as later Optiboots do, and the second it waits for an upload after an external reset is skipped (see the start-up row). The bare ATmega328P has no bootloader, so there WDRF stays in MCUSR and holds the watchdog on at 16 ms until the sketch clears them. Two things the datasheet leaves open are decided here: a second time-out in interrupt and system reset mode, with the first interrupt not yet served, resets the chip, and the reserved prescaler values 10 to 15 never time out | A time-out comes at the datasheet's 16 ms to 8 s to the cycle, where a given chip's is early or late by its oscillator's error. On the Uno a sketch always reads MCUSR as 0, as on the bench, and a software reset through the watchdog (`wdt_enable(WDTO_15MS); while (1);`) comes back once and runs on. On the bare chip it reads WDRF after a watchdog reset, and a sketch that does not clear it and call `wdt_disable()` within 16 ms of starting resets again and again, as a bare chip does |
| Microcontroller | The ADC is the ideal converter, floor(Vin × 1024 / Vref) taken at the datasheet's sample-and-hold instant, with no offset, gain or linearity error, and its inputs draw no current: the sample-and-hold capacitor does not load the source, the internal 1.1 V is exactly 1.1 V and needs no time to settle, and it is not driven out onto AREF. Conversions start from ADSC or run free; auto-triggering from a timer, the comparator or INT0 is not simulated, and neither is the temperature sensor, which reads 0 V. ADC6 and ADC7 are bonded out only on the surface-mount packages, so the part has neither. An ATmega2560 measures its pairs of inputs too, with gains of exactly 10 and 200, a conversion of one taking 13 clocks where the silicon takes 13 or 14, and its 2.56 V is exact as well | A divider of any impedance reads its exact voltage, where on a real chip a source above about 10 kΩ reads low just after the channel changes; a 1.1 V reference reads as nominal, not as the 1.0 to 1.2 V a given chip has. A sketch that triggers conversions from a timer gets only the ones it starts by writing ADSC, and is told so, as is one that reads the temperature sensor |
| Microcontroller | A USART (these are the names of the first) runs off its baud-rate generator as the datasheet draws it — a down-counter reloaded from UBRR0 when it reaches zero or when UBRR0L is written — with the receiver sampling on its ticks and the transmitter starting each frame on the next edge of its bit clock, every sixteenth tick (eighth with U2X0). The datasheet does not say whether that divide-by-16 is cleared when UBRR0L is written; here it is not, and counts every tick since reset. Synchronous and SPI master modes are not simulated, and a program that sets one is told | Where a frame from idle starts, within its bit, depends on that divider's phase after a write to UBRR0L, which the datasheet leaves open: a sketch that sets the rate once, as every Arduino sketch does, sees whole bits either way |
| Microcontroller | The serial plotter holds the last 500 samples of at most 8 signals, on one scale, and only while it is open: opened late, it starts with what the monitor still holds, 8,000 characters. It cannot be paused, zoomed or saved | Signals of very different sizes are best scaled in the sketch |
| Microcontroller | The serial monitor sends through a USB-serial converter on D0, which lets go of the line until the first byte is typed and idles high from then on, as an Uno's does; through the board's 1 kΩ only where D0's net reaches something analog | Typing to a chip whose D0 is also driven by another chip's TX on a net that is only logic makes the net unknown wherever the two disagree, and the chip reads unknown as low; on a real Uno the other TX wins over the 1 kΩ and the typed text is lost. Put a resistor or anything analog on D0 for the two to fight as they would on the bench |
| Microcontroller | The EEPROM is erased, every byte 0xFF, at the start of every run, and kept only through a reset within one: nothing written survives to the next run, and the `.eep` file the toolchain writes for `EEMEM` data is not loaded. Its programming times are the datasheet's typical 3.4 ms and 1.8 ms, with no spread for voltage or temperature | A sketch that counts its boots in EEPROM starts from 255 every run; a write takes as long as on a typical chip |
| Microcontroller | The TWI is a master or a slave, and one master to a bus: arbitration is not there. With no other board on the lines, the devices on its bus, the LCD and OLED modules whose SDA is on the chip's PC4 and SCL on its PC5 (an Uno's A4 or SDA pin and A5 or SCL pin, a Nano's A4 and A5; PD1 and PD0 of an ATmega2560), take each address and byte whole, at the instant its bits are over, not from the levels on the wires. The transfer is drawn on SDA and SCL as open-drain edges at the rate TWBR and TWPS set, with the module's acknowledge and the bytes it sends, only while something looks at those two nets: another part's input on them, or, with a time step of 50 µs or less, a probe (a window of 10 ms or less) or a signal the command line or the MCP server measures (a run of 50 ms or less unless max_step says otherwise). Each edge costs a solve, so an OLED probed in a short window runs *Uno OLED voltmeter on a breadboard* at about a fortieth of real time while it redraws. While nothing looks, the lines stay released through a transfer, also for a program that reads PC4 or PC5 in the middle of one, which sees the edges only while they are drawn. An LCD is taken to bring its pull-ups; an OLED's are resistors in the circuit, and it is not answered for when nothing holds the lines high. With another board on SDA and SCL, whatever its pins are doing, nothing is handed over whole: the master takes the acknowledge and the bytes off the wires and waits while SCL is held low, the modules answer on the wires, and both boards solve every edge. A slave answers on the wires four cycles after an edge. One that stretched the clock moves SDA first and lets SCL go 5 cycles later (tSU;DAT), and a master that waits 400 000 cycles for SCL says so; SDA held low by somebody else is not reported. Not modelled: how long the lines take to rise (they go up at once), other masters and arbitration, and bus errors. A Pico's controller hears no board: it takes its bytes to the modules whole and samples nothing, so a Pico as master with a board as slave does not work, which the board says when its sketch takes an address, and the modules on lines that a board's TWI is on too are the board's. SDA and SCL are looked at as each START, byte and STOP ends, and while drawn at each change on them, and only a line the TWI has let go: one held low then has every address NACKed, where the silicon would wait for a free bus for ever. At 100 kHz the first clock after a START is low for less than the 4.7 µs of the datasheet with a program that answers TWINT by polling in under 2 µs; `Wire` answers by interrupt | With the default window of 4 s a probe on A4 or A5 shows two idle lines; set 10 ms or less to see the transfer from then on. Put the probe on SDA or SCL themselves, as a net behind a series part is not the bus. A heavy load on those nets slows no edge and spoils no byte, a short that comes while the TWI itself pulls the line is noticed when it next lets go, and a sketch that bit-bangs I2C on other pins reaches nothing. A module on other pins, or with SDA and SCL swapped, is never answered, as on a real board, and the editor says why |
| Microcontroller | The SPI is simulated on the wires as a master: SCK (D13) and MOSI (D11) change edge by edge at the rate SPR1:0 and SPI2X set, in all four modes and either bit order, and MISO (D12) is read off its net as a logic level at each sampling edge, with no setup or hold time. Slave mode is not: a program that clears MSTR, or a master whose SS (D10) is an input taken low — the mode fault — drops to a slave that never clocks, and is told so. The first edge comes half an SCK period after the cycle the `SPDR` write lands in, where the silicon's prescaler runs free and starts it up to one period later. The MAX7219 matrix module latches what it is sent and shows it, with no multiplexing: a scan limit below 8 blanks the rows past it and the intensity sets a uniform brightness, but nothing flickers, the segment current set by RSET is not modelled, and the module draws nothing from its supply | A scope on D11 and D13 shows every bit, and a 74HC595 or a module clocked from them takes them in, as on the bench; at a coarse timebase the edges fold into bursts, so zoom in to a few microseconds to see them. A sketch that times its transfers against the SPI clock is off by up to one SCK period per transfer; one that makes the Uno an SPI slave gets nothing. The matrix looks like a photograph of the real one, not like what a camera at a fast shutter speed would catch |
| Microcontroller | Sleep stops the clocks its mode stops, but waking takes idle's four cycles, not the start-up time power-down and power-save wait for. Timer2 is never clocked on its own, so it stops with the others in power-save. A byte a UART, the SPI or the TWI was sending when the chip fell asleep goes out to the end. An edge on INT0 or INT1 (INT7:4 on a Mega, INT0 on an ATtiny85) wakes from power-down, with a notice: the data sheet promises only a low level, and the wake on an edge comes from what people report, not from the sheet | A sketch that sleeps until the watchdog or a pin wakes it resumes about 1 ms (16K clocks, an Uno's fuses) sooner than the real chip |
| Microcontroller | No start-up time after power-on or any reset, no fuses, no bootloader: the program starts from address 0 on the first cycle, and the clock is what the part says, taken at 1 MHz for 8 MHz behind CKDIV8 | Edges come about 65 ms earlier than on an Uno, whose fuses wait that long for the crystal after power-on — and after the reset button, its bootloader listens for an upload first |
| Microcontroller | Timer details not modelled: clocking from the T0/T1 pins (counts as stopped), the analog comparator as the source of an input capture (the ICPn pin is, with its noise canceller), Timer2's asynchronous mode, and the prescaler reset in GTCCR. Timer2's asynchronous mode is said. In the phase-correct modes a flag the datasheet sets on reaching TOP is set on leaving it, one timer clock later | Frequency counting with Timer1 and a 32 kHz watch crystal on Timer2 do not work; PWM periods and duty cycles are exact |
| Microcontroller | A pin is a logic level, with no drive strength, no current limit and no input synchroniser. An input that changes is seen by the first instruction starting in or after the cycle it changed in; a floating input reads the chip's own pull-up or 0, and an unknown one reads 0 | Shorting an output to ground does nothing to it; input latency is a cycle or two shorter than on the silicon, whose synchroniser delays a pin by half a cycle to a cycle and a half |
| Microcontroller | A timer edge that falls inside an instruction which also writes a pin is published after that write, up to four cycles late | A PWM edge that coincides with a pin write is up to four cycles late, and can come out after an edge it preceded; edges that do not coincide are on their cycle |
| Microcontroller | An unknown opcode (erased flash included) stops the CPU with a fault instead of doing what the silicon does | A sketch that runs off the end of its program stops and says where, instead of wandering |
| Microcontroller | An input that comes from the analog side by a crossing nobody scheduled — an RC charging past the threshold, a comparator's input drifting — can reach the chip up to one analog step late. The digital side is run ahead to where the next step could end before that step is solved (never past a corner, so a switch, a button or a pulse is heard on time), and the chip cannot take back cycles it has already run when the step turns up the change | A sketch timing how long an RC takes to charge measures it up to a step ceiling long; buttons, switches and logic driven from the digital side are on their cycle |
| Microcontroller | The pull-ups are fixed resistors: 35 kΩ on a port pin, 45 kΩ on RESET, the middle of the datasheet's ranges. AVCC, AREF and the second ground are measured by the converter and draw no current, and the clock is a value in the inspector rather than a crystal on PB6 and PB7 | A sketch leaning on the pull-up works as on any real chip; one that times how fast it recovers through a capacitor is off by however far that part's resistor is from 35 kΩ. Leaving AVCC unwired is warned about, and `analogRead()` then returns 1023 for anything above ground, where a real chip with no AVCC would not convert at all |
| Microcontroller | A port pin is called floating only during a run, once the program reads it: a `digitalRead`, a PINx, an armed pin interrupt or a conversion, from 50 ms after reset. A port read whole, with no mask in the next instruction, is taken for its pulled-up pins where it has any. The check follows the wires and the contacts, not the volts, and the scope marks a trace for the instant the run has reached, not sample by sample. Not on a Pico, and not in the command line or the MCP server | A pin read only in the first 50 ms, or an input of a Pico that nothing holds, reads 0 with nothing said, where the silicon would read whatever the pin picked up |
| Arduino Uno | The board as it runs from USB: 5V and 3V3 are ideal sources behind 0.5 Ω, GND is the circuit's ground, and VIN, the barrel jack and the regulator behind them do nothing. The 500 mA polyfuse is not modelled | A short across 5V draws whatever the 0.5 Ω allows and nothing trips; a sketch that runs off a battery on VIN runs exactly as on USB |
| Arduino Uno | Of the parts on the board only the L LED (pin 13 through an LMV358 follower and 1 kΩ, typical datasheet figures), the ON LED and the 10 kΩ reset pull-up are there. The TX and RX LEDs, the 16U2 USB-to-serial chip on pins 0 and 1 and AREF's capacitor are not | Pins 0 and 1 are free for anything, where on the real board the 16U2 holds them through 1 kΩ; serial reaches the inspector but blinks nothing |
| Arduino Uno | Pin 13 carries a 10 MΩ to ground that the board does not have, standing in for the pin's leakage and protection diodes, which are not modelled: without it the buffer's bias current alone ran an unwired pin 13 to kilovolts | Half a microamp at 5 V; an unwired pin 13 left as an input reads low with L dark, where a real one floats |
| Arduino Nano | The board as it runs from USB, like the Uno: 5V and 3V3 are ideal sources behind 0.5 Ω, and VIN and its regulator do nothing. The Schottky diode and the fuse between USB and 5V are not modelled, nor the 50 mA that the USB chip's 3V3 can give | 5V reads 5.0 V where a real Nano on USB gives about 4.7 V, so an `analogRead` against the supply agrees and a voltage worked out from it does not; a load too large for 3V3 runs |
| Arduino Nano | Of the parts on the board only the L LED (pin 13 through 1 kΩ, with no buffer), the PWR LED and the 1 kΩ reset pull-up are there. The TX and RX LEDs, the USB chip on pins 0 and 1, AREF's capacitor and the reset by the serial port are not, and the reset button is drawn only | A sketch is reset with a button on RST, or by a new run |
| Arduino Nano | The compiler refuses a sketch over the 32 KB of the flash, not over the 30 720 bytes that the Nano's older bootloader leaves | A sketch between the two compiles here and does not upload to a Nano |
| Arduino Mega | The board as it runs from USB, like the Uno: 5V and 3V3 are ideal sources behind 0.5 Ω, and VIN, the jack and their regulator do nothing. The 500 mA polyfuse is not modelled. Of its parts only the L LED (pin 13 through a follower and 1 kΩ), the ON LED, the 10 kΩ reset pull-up and the 10 kΩ on SDA and SCL are there. The TX and RX LEDs, the 16U2 on pins 0 and 1 and AREF's capacitor are not, and the reset button is drawn only | As for the Uno. A sketch is reset with a button on RESET, or by a new run |
| Arduino Mega | The compiler refuses a sketch over the 256 KB of the flash, not over the 253 952 bytes that the bootloader leaves | A sketch between the two compiles here and does not upload to a Mega |
| Arduino Mega | The serial monitor shows one of the four ports at a time, and keeps the text of each. The NC pin is there and joins nothing | Two ports are not seen side by side in time order; put probes on their TX pins for that |
| LCD | The display is read once a frame of the run, from the chip as far as the engine has committed it | What the glass shows trails the sketch by up to a millisecond of simulated time, and a change is placed in the playback history at the frame it was read, not the instant it was written |
| LCD | The A00 ROM's lower half (0x20–0x7F, with ¥ and the two arrows) is the datasheet's; its upper half shows a hollow box for every katakana and Greek character, except 0xDF (°) and 0xFF (the full block). The 5×10 font is not modelled, and a backpack's contrast pot is not either | A sketch printing Japanese text shows boxes; one choosing the 5×10 font gets 5×8 characters. The glass of an I²C module is always at a readable contrast |
| LCD | On a module with its own pins the contrast is the voltage from VDD to VO alone: nothing shows under 2.5 V and all of it from 3.5 V, for a 1602 and a 2004 alike (their data sheets give 3.7 V and 4.5 V), with a bias ladder of 11 kΩ, five of the 2.2 kΩ many modules carry. Too much contrast darkens nothing, and a voltage under VSS is not looked for | The turn of a potentiometer at which text appears is near a bench module's, not the same |
| LCD | The backlight between A and K is white LEDs and 55 Ω, drawn lit or dark above 0.5 mA, and it does not burn | Its brightness does not follow the current, and 9 V straight on it does no harm here |
| LCD | The pull-ups the HD44780 has on RS, R/W and D0 to D7 are in what it reads and not in the circuit, and E has none | A probe or a meter on a data pin that nothing drives reads no voltage |
| File format | There is no way back: a document from a newer build is refused whole, and a build from before format 2 refuses a format-2 link as made by a different version | Someone on a stale tab who is sent a new link has to reload first |
| LCD | CGRAM starts at zero. A module behind a backpack draws 0.4 mA, one with its own pins 1.2 mA and what its backlight takes | Real CGRAM powers up with whatever is in it, so a custom character used before `createChar()` is blank here and noise on a bench. A backpack's supply sees none of the 20–100 mA its backlight takes, on or off |
| Buzzer | Electrically a resistor, 1 / (2·C·1 kHz) — 25 kΩ for the default 20 nF — not the capacitor a piezo disc is: the mean supply current a disc draws on a 1 kHz square wave, C·V·f, at every frequency, without the spike of charge at each edge. Resolving that microsecond spike at every edge tripled the cost of a run and left an Uno playing a tune at 30–60 % of real time | The supply carries 0.1 mA on average from 5 V whatever the tone (0.2 mA while the pin is high), where a real disc's mean draw is in proportion to the frequency: 0.05 mA at 500 Hz, 0.4 mA at 4 kHz. No resonance, loudness or timbre either: the speaker plays a square wave at a fixed level |
| Buzzer | What it plays is read off the logic nets that drive its legs, as runs of rising edges whose periods agree within 4 %; a lone period is a click and is not shown, and a gap past 50 ms (20 Hz) is silence. A leg driven from the analog side alone (a 555, a source) is read through the logic thresholds against ground | A tone starts two periods after its first edge, a siren that glides is shown in steps of about 4 %, and a buzzer across two analog nodes that are not referenced to ground is not heard |
| Buzzer | Sound keeps the pitch the circuit drives and lets the playback speed set only how long each note lasts; it is scheduled a frame at a time, about 40 ms behind the drawing, and is silent while stopped or looking back through a stopped run | At 0.25× a note sounds four times as long as in the sketch, at a wide window many notes go by in a blink; only 1:1 (or a 4 s window at 1×) plays a melody at its tempo, and only if the run keeps up with real time |
| Temperature sensor | A TMP36 or an LM35 gives exactly 10 mV for each degree: no tolerance, and it takes the temperature at once, with no heating of its own. It works from any supply above its reading and its output stage, 0.65 V for a TMP36 and 1.3 V for an LM35, and no voltage harms it. OUT takes in as much current as it gives | Two real sensors on one bench disagree by a degree or two. A finger on a real one takes some seconds to show. A TMP36 above 5.5 V or an LM35 below 4 V is outside its range, and nothing says so. An LM35's output takes in only 1 µA, so a pull-up on it lifts the reading on the bench and not here |
| Light sensors | The light on a photoresistor, a photodiode or a phototransistor is what its knob says, of an incandescent lamp at 2856 K as their datasheets have it, straight on. No LED or lamp of the circuit lights them, and there is no colour and no angle | An LED facing a photoresistor, or a line sensor, has to be set by hand |
| Light sensors | They follow the light at once. A GL5528 takes 20 to 30 ms, and the resistance of one is anywhere between 10 and 20 kΩ at 10 lx: 15 kΩ here, with one slope from the dark up to 100 klx, where the datasheet gives it between 10 and 100 lx. The 100 mW of a GL5528, and the 6 V and 20 mA of a TEPT5600, are not checked | A light barrier that is too fast for a photoresistor works here. A part past its rating is not hurt |
| Thermistor | It takes the temperature at once and does not warm itself. The figures are the nominal ones, with no tolerance, from −40 to 125 °C | A real MF52 takes up to 12 s in air, and a milliwatt in one warms it by about half a degree |
| RGB LED | The three colours are mixed as light in the lens, with each as bright as the others at the same share of its rated current | On a real one green looks brighter than red, and at a short distance the three are seen apart |
| Keypad | A closed key is 100 Ω and an open one 100 MΩ. The first is an estimate: the datasheet of a 27899 gives the insulation and the 5 ms of bounce, and no contact resistance. Its 24 V and 30 mA are not checked. One pointer or one key of the keyboard holds one key down | Two keys at once, and the third that seems pressed with them, cannot be tried by hand |
| Joystick | Two linear tracks of 10 kΩ with the stick exactly in the middle at rest | A real one rests some percent off, and reaches the end of its track before the end of its travel |
| Rotary encoder | An EC11 on a KY-040: 10 kΩ pull-ups on CLK and DT and none on SW, where some boards have one. It turns no faster than a detent in 16 ms; what is turned faster waits | A sketch that reads SW needs `INPUT_PULLUP`, which also works on a board that has the resistor |
| Motion sensor | An HC-SR501 sees motion when it is clicked, at any distance: no range, no angle, no minute of warm-up, no sensitivity trimmer. After its output falls it sees nothing for 2.5 s | A sketch that waits a minute at the start is not needed here |
| Distance sensor | The HC-SR04 answers for one flat thing straight ahead, at the distance set: no angle, no soft or small target, no temperature in the speed of sound, no echo of the burst before, and no spread in its readings, which the manual puts at 3 mm. ECHO rises when the 8-cycle burst has been sent, 200 µs after TRIG falls. With nothing in range it is high for 38 ms, which the manual does not give: it is the figure usually measured, and some modules stay high for much longer. It draws the manual's 15 mA all the time, and works from any supply | A sketch that reads it is right for the bench. One that filters noise, or that measures too often, has nothing to filter here |
| OLED | An SSD1306 on I²C only, on a 0.96 inch module of 128×64 dots, with its RES tied high: not its SPI, not the 128×32 panels, not an SH1106. The pre-charge (D9h) sets only how long a picture takes and the deselect level (DBh) does nothing, where both change the light a little; fade and blink (23h) and zoom (D6h), which are of later chips, are taken with their argument and do nothing. Its RAM starts at zero | A sketch for an SH1106 shows its picture two columns off, as on the bench. A real one shows noise if it is switched on before a picture is sent |
| OLED | Its current is the panel sheet's typical one at half and at all of the dots lit, 17.3 and 23.1 mA at contrast CFh, with straight lines between. What it draws with none lit (0.5 mA), and switched off (15 µA), and how the light and the current go with the contrast, are estimates from measurements of modules that others published | The supply shows how much is lit to within what one module differs from the next; panels of other colours draw other currents |
| OLED | It works from 3.3 V to 5.5 V, with 0.1 V let pass below, and outside that it does nothing and forgets all. The limits are those of its regulator and are an estimate, as each shop has another. Two at one address both answer and show the same | A real one can work a little lower, dimmer, and is damaged higher |
| OLED | With no pull-ups on the module, the weak ones `Wire.begin()` turns on in the chip are enough here, at any speed. How fast SDA and SCL rise is not simulated | On the bench such a bus works on short wires at 100 kHz, or not at all. Leave the pull-ups on |
| OLED | It is read once a frame of the run, as the LCD is, and the current is worked out once for each picture of its panel, about 11 ms | A picture that is still being sent is seen half new, as through a fast camera |
| Humidity sensor | A DHT22 gives exactly the humidity and the temperature set, in tenths: no error (the manual allows 2 % and 0.5 °C), no spread from one read to the next, and none of the 5 s and 10 s it takes to follow the air. Its times are the typical ones of the AM2302 manual | A program that works only at the typical times works here and may not on every real sensor |
| Humidity sensor | A read less than 2 s after the one before gets no answer. The manual says only that the values may then be wrong or the read may fail | A real one often answers sooner, with the values it had |
| Humidity sensor | It answers from 1 s after power-up, the time in the maker's earlier sheet; the newer manual says to wait 2 s. How long it measures for, 1.2 s, is worked out from the three currents in the manual, and it draws the 500 µA of its work all that time | A sketch that reads between 1 and 2 s after power-up works here |
| Humidity sensor | From 3.3 V to 5.5 V it works, with 0.1 V let pass below, and outside that it does nothing. The supply is read every 10 ms, and a read cannot be stopped by what else is on the data wire. Its lows are 0 V of the drawing, as every logic output's, also where its GND is on another voltage | A real one is damaged above 6 V. A dip shorter than 10 ms can go unseen |
| Humidity sensor | A DHT22 (AM2302) or a DHT11, not the I²C mode of an AM2302's successors. The temperature knob of a DHT11 goes past its −20 to 60 °C and 5 to 95 %; the answer stops at them | The value read can differ from the value set |
| Active buzzer | A 167 Ω load both ways round, and one pitch, 2400 Hz, at one level, from 3 V: no voltage limit, no change of pitch with the supply, no ring after the drive goes. Chopped by PWM it restarts at each pulse | Wired backwards it is silent but draws the same. No damage over 7 V |
| Tilt switch | Upright or tipped, by a click or once on a schedule: no angle, no shake, and no 12 V rating | A sketch that counts vibrations sees only clean changes |
| Relay module | The driver is as the sellers of a KY-019 draw it, not a maker's schematic: 1 kΩ on IN to the base of a transistor that is here a switch and one junction, and each LED a 1.6 kΩ resistor | IN draws 4 mA at 5 V, and a LED has no knee: below about 1.5 V it still conducts |
| DIP switch | A position is 0.1 Ω closed and 100 MΩ open, with no capacitance between its legs or its positions | A fast signal does not cross an open position |
| Digital thermometer | A DS18B20 gives exactly the temperature set, to the nearest step of its bits: no error (the datasheet allows 0.5 °C) and none of the time its case takes to warm. A measurement takes the longest time the datasheet gives, always | A program that waits less than 750 ms at 12 bits fails here, where many real ones are done sooner |
| Digital thermometer | Its answers are at one moment of what the datasheet allows: presence 30 µs after a reset and 120 µs long, a bit looked at after 30 µs. How fast the bus rises through its resistor on a long wire is not simulated | A sketch at the edge of the timing can work here and not on every real sensor, or the other way round |
| Digital thermometer | A sketch that lets DallasTemperature wait asks the sensor some 14 000 times a second, and each question is solved on the wire. It runs about ten times slower than one that waits with `delay` | Use `setWaitForConversion(false)` and `delay(750)`, as the example does |
| Digital thermometer | With VDD on ground it lives off DQ, and loses a measurement if DQ is not driven high all through it. What the capacitor inside it holds is not simulated but by the longest low, 960 µs. No other 1-Wire part: no DS18S20, no iButton | A sketch in parasite mode has to hold the pin high as it measures, as `requestTemperatures` does |
| Logic inputs | An input behind a resistor from a three-state output is said to float and is unknown for the whole run, also while that output drives. Whether it drives is known only as the circuit runs, and the check is made before | Put the input straight on the output, or add a pull-up or a pull-down |
| Addressable LEDs | A WS2812B tells a 1 from a 0 by whether DIN was high for more than 480 ns, halfway between the longest 0 and the shortest 1 of the V5 datasheet. That point is an estimate: the datasheet does not say what a high between 380 and 580 ns is, and the inspector counts those. The low times are not checked, and a low between 1 µs and the 280 µs of a reset does nothing. The older WS2812B latches after 50 µs, and a sketch that counts on that works on those only | A program at the edge of the timing can work here and not on every real LED, or the other way round |
| Addressable LEDs | The current is the mean one, 12 mA for each colour at full and 0.6 mA for each LED at rest, without the 2 kHz of the LED's own PWM. There is no voltage drop along a strip, no heat, and one brightness for every LED | The supply shows the colours, not the ripple; the far end of a long strip is as bright as the near one |
| Addressable LEDs | Where parts on different supplies share one data wire that has an analog side, all of them read it with the thresholds of the first one's supply. Where a gate reads it too, with the drawing's logic family | A level good for one supply and not for the other reads the same at both. Parts on one supply, or chained by DOUT, are not affected |
| Addressable LEDs | Outside 3.7 V to 5.3 V they are dark and forget their colours. The supply is read every 10 ms | A real one may light dimly or with wrong colours below, and is destroyed not far above. A dip shorter than 10 ms can go unseen |
| DC motor | One constant for its voltage and its torque, dry friction at any speed, and a winding that stays cold. No commutator, so its current has no commutator ripple and makes no sparks. The inductance and the spin-up time are typical figures: datasheets of small motors do not give them, nor the losses in its iron, which are a resistor across the winding that overtakes it at 300 kHz. Nothing burns, however long it is held still or whatever drives it | Speed, current and stall come out as the datasheet has them. How warm it gets, and the noise it puts on a supply, do not show |
| Servo | The horn goes where the pulse width says and turns there at a constant 600°/s (the SG90's 0.1 s per 60°), with no inertia, no load on the horn, no deadband and no dependence on the supply voltage; it keeps turning for 25 ms after the last pulse and then holds. Pulses are mapped 544–2400 µs onto 0–180°, the Servo library's defaults; one outside 400–2600 µs, or one starting less than 3 ms after the line last fell, is ignored. The supply sees a fixed 500 Ω, 10 mA at 5 V, whether the horn is still or turning | A real SG90 takes 100–250 mA while it turns and 650 mA stalled, enough to pull a USB-powered Uno's 5 V down and reset it, which is the usual servo bug on a bench; here the rail never moves. The angle is read once a frame of the run, like the LCD, so the drawn horn trails the sketch by up to a millisecond of simulated time. A servo whose real travel is not 544–2400 µs for 0–180° is off by its own difference |
| Continuous rotation servo | An FS90R: still within 45 µs of 1.5 ms, then faster in proportion up to 105 r/min 200 µs from it, at once, with no inertia, no load and no dependence on the supply voltage. No trim screw. Its supply sees the servo's fixed 500 Ω | A real one has its rest and its speed to be found by trial, runs about 30 % faster at 6 V, and takes over 100 mA while it turns |
| Breadboard supply (MB102) | Drawn as fed: no input voltage, and no dropout. On a breadboard it lies beside the board with jumpers to the rails, and does not plug into their end. Each regulator gives 700 mA; the board has no USB output or spare header pins | A real one gives less than 5 V from a low adapter, gets hot and shuts down well under 700 mA at 12 V, and takes the first rows of both pairs of rails |
| Motor driver (L298N) | Each transistor that is on is a junction and a resistance that give ST's typical drops; an output takes and lets go at once, with no dead time, thermal shutdown, current limit or sense resistor. The logic's 24 mA and the motor side's 13 mA do not move with what the outputs do. The 78M05 gives 5 V, at most 500 mA, from 2 V more, at any motor supply, and takes nothing back | A real 78M05 above 12 V gets hot, and the board's maker asks for the jumper to be removed there. A stalled motor here draws what its winding lets, past the 2 A the chip is rated for |
| LED | Reverse breakdown not modelled | A real LED dies a few volts backwards; here it simply blocks |
| LED | Failure is thermal-free: one dose rule, no junction temperature | A part in still air and one on a heatsink fail at the same instant |
| Electrolytic capacitor | It fails through two diodes beside it that conduct from about 1.5 V reversed and from 1.15 times its rated voltage, at 5 mA, and on the LED’s heating times, milliseconds. A failed one opens at its top and is still the same capacitor in the circuit. No ESR, no leakage, no ripple current limit | A real one takes seconds or minutes to vent and ends shorted or open, and one only a little over its rating with a small resistor in series survives here with its voltage held there |
| 7-segment | Each segment is its own LED with its own heat, sharing none of it with the rest of the package; and what drives one, a logic chip's output or a microcontroller pin, is the logic family's 50 Ω with no current limit and no package total | A segment with no resistor off an Uno pin draws 60 mA and burns in about 0.6 ms, where a real pin's output sags harder as the current climbs and the segment may take longer to go, or the pin may go first. A 74HC595 lighting all eight at 20 mA each is 160 mA through a chip rated for 70 mA, and nothing says so |
| Animation | BJT base current approximated as zero when distributing wire current | Base-net current dots are missing rather than wrong |
| Animation | Wires closing a loop show no current | Genuinely undefined for ideal wires in parallel; shown as nothing rather than guessed |
| Animation | Speed is scaled to the 90th percentile of what is on screen, not the peak | A spike ten times everything else is drawn at full speed rather than flattening the rest of the circuit to a standstill |
| Canvas | Layer-level invalidation, no dirty rectangles | A full-screen repaint per interaction on the affected layer |
| Canvas | Labels are placed per part, with no collision avoidance between them | Two parts a symbol's width apart can have a name and a reading land on each other |
| Editor | Net labels that lie level across the pins of a header, on a drawing made before labels turned by themselves, are still over one another. So are two labels that face each other on one line with less than 50 between their pins | Select one and press R, or move a part |
| Editor | Deleting heals a gap only for a two-pin part wired on both sides | Anything with three pins leaves stubs, since no pairing is obviously right |
| Editor | History still stores whole-document snapshots | Bounded now (100 entries or 8 MB, whichever comes first) but not a delta log |
| Breadboard | The rail holes sit on the same 0.1 in lattice as the columns, where many real boards set them half a pitch over; the rails run unbroken end to end, and there is only the 830-hole board | Nothing electrical changes, since nothing is plugged across a rail and a column. A board whose rails stop halfway, the classic "my rail is dead past the middle", cannot be built yet |
| Breadboard | A chip's package is the plastic DIP of its leg count, the middle of what makers' drawings allow, with the name of the part as the catalog has it | A chip from another maker is up to a millimetre longer or shorter. Two 14-pin chips here need a free column between them, where some short ones fit side by side |
| Breadboard | Two jumpers with ends in holes next to each other, each over the other's end, can touch in 3D: about 2 of 90 crowded boards built at random have one | One wire is up to 0.7 mm into another. Nothing electrical is wrong. Bend one of them |
| Breadboard | A jumper in a hole with a body close on both sides has no side to lean to. A transistor or a 5 mm LED leans up to 1.2 mm out of its way; a digit and a trimmer 1 mm apart do not | In 3D its sleeve and wire go up to 1 mm into one of the two. A real one would not go in |
| Breadboard | In 3D a probe's flag stands clear of the parts, the jumpers and the other flags, and is put where its name is read from Angle, then from Top and Low, with the camera not turned | From another turn a jumper may pass in front of a name, and a flag may cover a part behind it. A probe on a header pin that has a jumper in it has the wire in its clip. From the first camera, in a narrow window, the names of probes side by side are read after zooming in |
| Breadboard | A part in a package of its own has one size, whatever its values: every inductor is the same drum, every fuse a 5 x 20 mm one in an open holder. Which side of a slide switch joins which leg, and which way a transformer's pins are numbered, are taken from one maker's part | A real one can be another size, or be numbered from the other end. The leg is named beside the pointer |
| Breadboard | An AMS1117 is on a plain adapter board, with no capacitors: a module on sale usually has some, and can have its pins in another order. The leads of a 1N5408 are 1.22 mm thick, more than the contacts of a breadboard are made for, and it goes in all the same | A circuit needs its own capacitors, as the simulation does. Look at the print on a real module before you copy the wiring |
| Breadboard | A round part of 10 mm or more can cover all five holes of a strip: a buzzer in row c does | No jumper goes in, as on the bench. Move it one row |
| Breadboard | Copied parts keep their shape, and a jumper goes with a copy only when both its ends are on what was copied or on a rail beside it; a copy on a board of its own has to be powered by hand | The board check names the pin with no power |
| Breadboard | The jumpers from the far header of a 1088AS matrix cross its face, in both views | LEDs under them are hidden in part. Bend the jumpers round it |
| Breadboard | A board made from a schematic takes its jumpers round a body with the middle of a jumper and not with its width, so one can lie over the edge of a resistor or a transistor. Only the parts that are operated, read or pointed at get more room (`HANDLED` in `place.ts`). Counting the width for all of them put more jumpers straight over parts on drawings of 60 parts and more | Move the jumper |
| Breadboard | How far the keys of the infrared remote are out of its case, and how far they go in, are estimates: no maker's drawing was found | None: it is only how they look |
| Breadboard | In 3D the glass of the multimeter, the signal generator, the power supply, the frequency counter and the wattmeter is dark with no run. The flat view shows their settings then | Run it, or look at the flat view |
| Breadboard | In the flat view a part's name can be under a wire or a body on a crowded board, and a resistor under a raised KBP206 is drawn over the edge of it | Point at the part to read its name; the 3D view shows which is on top |
| Breadboard | A block is not on the board as one part | "Make a breadboard" opens it out to its parts, named `B1.R1` |
| Breadboard | A module beside the board has its sockets on the edge nearest the board, whatever edge its header is on, but for the relay module, which has them at its two sides; in 3D a servo's horn stays at 90° | The flat board and the schematic show the angle. On the bench an LCD's four pins come out of the left of its backpack |
| Breadboard | The Uno, the modules and a battery's body are laid out beside the boards, not placed by hand; jumpers from the Uno's headers in the examples carry bends that assume that layout | Neither can be moved out of the way. A change to where the Uno is laid out moves its sockets out from under the examples' bends, which still connect but no longer run neatly round the board |
| Breadboard | In 3D a wire or a leg goes over what it crosses, but not in every case. In 300 random crowded boards, a sleeve sat 1 mm into the case of a transistor 7 times, a leg met a sleeve or the body of a diode 24 times (0.8 mm), and two wires touched twice. The banana plug on a meter's or a generator's jack is wider than what a jumper is routed around, so a lead that crosses right beside it can cut into it. The legs of a held part are not raised until it is let go, and a held jumper can arch differently once it is placed | The board is electrically right; something is drawn a little inside something else |
| Interface | The readout at a cursor, and the list of tones of a spectrum, lie over the traces they read; on a phone a readout can cover most of its plot. A part name of some 30 characters lies over what is beside it, on the drawing | Move the pointer off the plot, or widen it with the splitter. Short names |
| AI agents | The placer of `cli/` puts parts along the columns only, its jumpers run straight, over parts where they must, and it does not look for the shortest wiring | A crowded board is right but not pretty; the agent, or the person in the app, can name the holes |
| AI agents | The first sketch ever builds the Arduino core too, which takes from some seconds to a minute or more on a busy machine | It is kept after that. A call that takes more than 50 s is answered with "call again" |
| AI agents | The placer of `cli/` fills the first breadboard, and uses another for a part only when the first is full or a hole of it is named (`2/c12`) | Name a hole of the second board to start one |
| Breadboard | "Make a breadboard" stacks its boards on the long side only, up to four, and keeps each part on one board. The sockets of an Uno are wired to the rails of the first | A wide circuit is a tall stack. Clip the boards another way and redo the jumpers that look long |
| Breadboard | There is no 400-hole half board | A small circuit is on a long board |
| Breadboard | A board is moved by the number on it, to the nearest free side; it cannot be left apart from the others, and a part across two boards has to be lifted first | Boards in a file may lie anywhere; only the app clips them |
| Breadboard | Making a board of a large drawing takes some seconds: about 6 s for 85 parts on two boards. The page says so and lets itself paint between parts | The examples are made at once |
| Router | Widening the search box is a fixed ladder (12 then 40 cells) | An obstacle wider than 40 cells is still routed through rather than around |
| Blocks | A box that grows wider (a longer name, a longer port name) grows over whatever stands beside it | The wires follow the pins; a part under the box has to be moved out by hand. A longer name only grows the box downward, under the ports, for the same reason |
| Subcircuit | An `X` line inside a definition is reported, not expanded | A subcircuit built out of other subcircuits imports as its outer layer only |
| Subcircuit | The polynomial form (`POLY`) of `E`, `G`, `F` and `H` is reported, not built | A macromodel that writes its gain stage as one polynomial source of several currents, as the classic Boyle op-amp files do, has to be rewritten as the sum of linear sources it stands for before it builds; the line is named rather than dropped in silence |
| Controlled sources | An `F` or an `H` reads its current through a voltage source or a battery, never through any other part, and on the drawing only through one on the same sheet | As in SPICE: a branch with no source in it is measured by putting a 0 V source in series. A supply symbol is not offered, since two on one rail are built as one |
| Microcontroller | The sketch editor is a plain text box: no syntax colouring, line numbers, completion or error markers, and compiler messages are shown as text rather than pointed at the line | Errors name the line (`sketch.ino:12:5`) but you find it yourself |
| Microcontroller | The debugger works on the program as the compiler optimised it: some lines have no code to stop at, a loop the compiler wrote out on one line stops once for all its passes, and a variable can be removed, or kept only for a few lines | The listing says which line a stop goes to, and the variable says why it has no value. Making it global and `volatile` keeps it in memory at every line |
| Microcontroller | Debugging by lines needs a Compile in the same tab: a program that came with the file, or as a .hex, is debugged by its instructions, with no lines, variables or watches, and after a reload the sketch is compiled again. A chip inside a block cannot be debugged | Compile the sketch once more; open the block up with `U` |
| Microcontroller | Any breakpoint set, reached or not, slows the run: a sketch of `n++` and a test in `loop()` ran 25.9 million cycles a second with none, 19.9 million with one that is never reached and 18.8 million with a condition the engine checks on every pass (built app, 4×, a PC under full load, medians of 3). With traps set, the engine looks each instruction up before it runs it | Remove the breakpoints for speed |
| Microcontroller | A breakpoint on a line that runs very often makes the run some 600 times slower when it has a hit number, or a condition that is more than one comparison of numbers, pins, port registers and variables of fixed address: each pass stops the engine, which hands the whole chip to the page. The panel says so after a thousand passes. A condition the engine looks at itself reads a global from RAM even on a pass where the page would have said it has no value there, as one a caller holds in a register | Write the condition as one comparison; put it on a line that runs less, or stop on a change of the value |
| Microcontroller | A watch stops the run only for a global variable, a pin or a port register, not for a local or a timer's registers, and a sleeping chip stops for a pin only when it wakes. Expressions have no casts or calls, and are not cut to the width of a C type | Make the local `static`; set a breakpoint with a condition |
| Microcontroller | The deepest stack is read off the RAM that has been written: a zero at the deepest end is not counted, and what a freed `String` left above the heap is | Leave a margin of some tens of bytes |
| Microcontroller | A sketch can include the Arduino core, Wire, SPI, Servo, EEPROM, SoftwareSerial, Adafruit_NeoPixel, Adafruit_SSD1306 (with Adafruit_GFX and its built-in font only), DHT (with Adafruit_Sensor), OneWire, DallasTemperature 3.9.0, IRremote 4.7.1, and repath's own LiquidCrystal_I2C, LiquidCrystal, Keypad, Stepper and TM1637Display, which keep the names of the Arduino ones. Of those, Keypad follows one key at a time (no `getKeys` or `LIST_MAX`), Stepper drives two or four wires and not five, and TM1637Display has no hex numbers or scrolling; which way a positive `step` turns has not been compared with the library it stands for on a real motor. IRremote receives from the infrared remote; what `IrSender` flashes on a LED does not reach a receiver: no library from your own sketchbook, no second file | Anything else stops with "Library not found"; compile it with the Arduino IDE and load the .hex |
| Microcontroller | Three edges of building and editing are not handled: `npm run build -- --mode x` stages the compiler for `production`, not `x`; a build with `VITE_COMPILER_URL` removes `static/avr` even under a running dev server; and closing the tab within 350 ms of the last key loses what was typed in it | Set the variable the same way for every mode, restart the dev server after such a build, and leave the Sketch box before closing |

---

## The direction

Towards a simulator someone would check a design against, not one they would
play with. The bottleneck for that is not the editor — it is how much of a real
device the models know about, and how many real devices there are. In order,
because each step is what makes the next one worth having:

1. **Parasitics in the devices already here.** Early voltage, junction and gate
   capacitances, diode series resistance. Cheapest credibility per line of code,
   and it is what the rows above are mostly complaining about. *(Done: Early
   effect, channel-length modulation, and charge storage in all three devices, so
   an amplifier has a top end and a switch takes time. The MOSFET's body diode came with it — the gate capacitances are what
   first made it possible to drag a drain past its own rail. Series resistance
   included, which is also what stopped a diode across a volt reporting nine
   amps.)*
2. **`.model` import.** A SPICE model card is one line of the parameters step 1
   adds, so a real 1N4148 or 2N3904 becomes a paste from the manufacturer rather
   than a part someone has to hand-write here. *(Done for the diode, BJT and
   MOSFET. What a card carries and this engine does not is named on the part
   rather than dropped in silence.)*
3. **Subcircuits**, then `.subckt` import. This is what turns "has an op-amp"
   into "has the op-amp you are going to buy", with its bandwidth and its slew
   rate, and it is the only way a library grows past what fits in one file.
   *(Both halves are in: a `.subckt` pasted from a vendor's file becomes a
   placeable part, and a piece of the drawing boxes up as a block whose
   terminals are the ports drawn inside it, edited on its own canvas. Either is
   unfolded into the netlist when the drawing compiles.)*
4. **Sparse solver.** Dense LU was fine to a few hundred nodes and quadratic-ish
   past that. It matters once steps 2 and 3 bring circuits big enough to feel it,
   which is why it is fourth and not first. *(In: a sparse LU solves the real
   and the complex systems, and a thousand-part ladder that took over half a
   second runs in a few tens of milliseconds.)*
5. **Measurement.** Parameter sweep, noise, Fourier and THD. *(The scope is
   mostly there: gain and position per channel, split scales, two cursors with
   deltas, and a panel that reads off frequency, duty, RMS, rise time and
   overshoot, a timebase turned from the header, the wheel or a pinch, an edge
   trigger, the FFT of a trace with its THD, and a noise analysis. Parameter
   sweeps are what is left.)*

## Must

### Engine

- [ ] **A bare winding that a transistor opens with no diode across it.** The
      collector rings at megahertz with nothing to damp it, since no transistor
      here breaks down and an inductor has no losses. A motor has them.
- [x] **Subcircuits you draw** — turn a selection into a block, reuse it, nest it.
      `B` boxes the selection up, a port inside is a pin on the box, double-click
      edits the inside on its own canvas for every copy at once, `U` opens it
      back up into the drawing, and the definition lives in the palette and
      travels with the drawing. Since #50 the inspector moves a pin up or down
      its column and across to the other side. *What is left:* ports go on the
      left and right only, never the top or bottom; a symbol of one's own for a
      block.
- [x] **Current-controlled sources** (`F`, `H`), which some vendor macromodels
      need before they will build. Imported inside a `.subckt`, reading a
      source of the same definition, and drawn as parts reading a voltage
      source or battery on the sheet. *What is left:* the `POLY` form, which is
      refused for `E` and `G` as well.
- [x] **Sparse matrix solver** (KLU-style, or at least a sparse LU with Markowitz
      pivoting). The `LinearSystem` interface was kept narrow for this.
      Minimum-degree ordering once per pattern, left-looking LU with threshold
      pivoting, numeric refactoring on the same pivots every Newton iteration
      and a fresh factorization when one of them goes bad; AC solves on the
      same code over complex numbers. *What is left:* block triangular form
      (KLU's first step), which would let a circuit of independent pieces be
      factored piece by piece; nothing drawn by hand needs it yet.
- [x] **Meyer gate capacitance** on the MOSFET — the channel charge split that
      makes `CGS` and `CGD` follow the operating region instead of sitting still.
      What a gate charge curve needs; the constant values are already enough for
      Miller and for a switching time. A card's `TOX` turns it on: `Cox·W·L` to
      the bulk in cutoff, two thirds to the source in saturation, half each in
      the linear region, with `CGSO`, `CGDO` and `CGBO` on top. *What is left:*
      oxide data on the palette parts, so a part placed without a card gets it
      too.
- [x] **Convergence diagnostics** — when a solve fails, say *which node* and *which
      device* stopped converging, not just that it did. A singular matrix names
      the unknowns nothing pins down (two sources fighting, a coil across a
      source, a node fed by nothing), a Newton failure the nodes still moving
      on its last step and the nonlinear devices on them, and a collapsed
      timestep what its last attempt failed on. *What is left:* the AC sweep
      only names the one row its complex solve stopped at; a source shorted by
      a wire has no node of its own in the matrix, so only the part is named
      (the editor marks the net from its pins).

### Editor

- [x] **Touch and pen input.** Pinch to zoom and two-finger pan on the drawing and
      the scope, the palette and inspector as drawers, and a row of buttons for
      the keys a phone does not have (#21).
- [ ] **Keyboard-only editing and screen reader support.** Currently the canvas is
      opaque to assistive technology. At minimum: tab through components, announce
      selection, edit values from the inspector without a mouse.
- [x] **Errors that point at the circuit.** "Singular matrix near v(n3)" should
      highlight that net on the canvas, not just print a name the user never chose.
      A failed solve now marks the parts and nets it blames in the danger colour,
      lists them in the issues box (hover a net to light it, click a part to
      select it), and the banner says it in the drawing's names. *What is left:*
      the "check the wiring" warnings still only print; they could mark the
      canvas the same way.
- [ ] **Wire editing, the rest of it** — splitting a run in two, and deleting a
      single corner. Dragging a leg to reshape a wire is done; these are not.
- [ ] **Opening a box on a crowded page.** On the counter drawing
      (`tests/web/fixtures/counter-with-gates.link`) boxing the three CD4027s
      up works and opening the box is refused — every one of nine selections
      tried is, on `main` as well, with a different pair of pins named each
      time. Two causes, both verified headless. The wires round the box were
      routed through where the parts stood, and the inside wires come back
      *as drawn* (`keep` in `open`): a port wire that went round the parts on
      an empty page now runs over corners of those outside wires, and a
      corner on a wire is a junction. And a port's own spot can be on an
      outside wire that runs past — the guard catches that one, but the
      re-routes then happen in a two-cell gap and come out as diagonal
      `lastResort` legs (seven of them on one selection). Routing the inside
      wires again between their own ends, with the outside wires as
      obstacles, opened four of the nine and left the diagonals; the honest
      fix is to drop the port wires on the way out and put the outside wires
      back on the pins the port was wired to, which is where they came from.

### Product

- [x] **A real file format** with a version field and a migration path. A `.repath`
      file, a share link and a draft are one versioned document (`format.ts`),
      read through an ordered list of migrations; a document from a newer build
      is refused with the reason.
- [x] **Performance budget and benchmarks** — a 500-component circuit that pans at
      60 fps and simulates in under a second, measured in CI rather than assumed.
      The engine half is in: `cargo run --release -p repath-core --example bench`
      times ladders, meshes, transistor chains, banks of counters and editor
      examples, and the suite fails a 738-part mesh that stops simulating
      inside its budget or a grid whose factors fill in. *What is left:* the
      60 fps pan, which is the canvas's budget and needs a browser to measure.

---

## Should

### Analyses

- [x] **DC sweep in the UI.** The engine has `dc_sweep`; nothing exposes it. I-V
      curves are one of the most instructive things a simulator can draw.
- [x] **Noise analysis** (thermal, shot and flicker), reported as spectral
      density, referred to an input source, and integrated over a band with each
      part's share.
- [x] **FFT of a transient trace**, so a distortion question can be answered
      without leaving the app. Under the scope, of the screen, whole periods or
      the whole memory, through a rectangular, Hann, Blackman-Harris or flat-top
      window, in dBV or volts, with the strongest tones marked and the THD of
      the strongest counted to the 10th harmonic.
- [ ] **Parameter sweeps** — run the same analysis across a range of a component
      value and overlay the results.
- [ ] **Operating point display on the schematic** — node voltages and branch
      currents annotated in place, which is how people actually debug bias.
- [ ] **Transfer function / input and output impedance** at a port.

### Components

- [x] Potentiometer and trimmer, and a variable capacitor (the setting is an
      inspector value that a running sweep takes in at the instant it changes;
      there is still no knob to drag on the drawing itself).
- [x] Transformer and coupled inductors: two windings, a turns ratio and a
      coupling. The core never saturates.
- [x] Relay, and an SPDT switch. The relay reads its coil current, pulls in at
      its pull-in voltage and lets go at its drop-out, holding between, and has
      no armature delay or contact bounce.
- [x] Crystal / resonator, as the Butterworth–Van Dyke model.
- [ ] Voltage-controlled oscillator, comparator with hysteresis.
- [x] Counters, shift registers, decoders, encoders, multiplexers, adders,
      comparators and three-state bus parts, as 74xx and 4000-series chips,
      and byte-wide memory: the 6116 and 62256 RAMs, and the 28C16 and 28C256
      EEPROMs programmed as hex in the inspector, which a circuit can also write
      at the part's own pace: page loads, write time, data polling on I/O7.
      *What is left:* the toggle bit and software data protection.
- [x] 7-segment display, a four-digit multiplexed one, and a bar graph, built
      on the LED that already lights; driven from an Uno directly or through a
      74HC595, and each segment burns out on its own.
- [x] A 16×2 character LCD on an I2C backpack (HD44780 behind a PCF8574), the
      first part on a microcontroller's I2C bus.
- [x] A fuse that blows on its `I²t` and stays open. It and the LEDs heat as
      two thermal masses, so a short kills fast, a small overload slowly, and a
      pulse rating from a datasheet is survived.
- [x] Chips with analog insides: the 555, op-amp packages (LM358, LM324,
      TL072, TL074, LM741), comparators (LM393, LM339), the 4066 switch and the
      ULN2003 and L293D, plus a 78xx/79xx/LM317 regulator part with its current
      limit. Amplifier rails and Schmitt thresholds follow the supply legs
      during the run. *What is left:* the control thresholds of the 4066 and
      the multiplexers are still read off the supply once; the regulator has no thermal shutdown.
- [x] Schmitt-trigger inputs (7414, 74132, 40106, 4093), as inputs read against
      two thresholds by the bridge rather than hysteresis in the gate.
- [ ] The Raspberry Pi Pico runs a UF2. *What is left:* USB (so MicroPython), the
      second core, PIO and DMA; a UF2 built by the Pico SDK has not been run, and
      nothing is compared with a board. The half holes at its edge are not cut, and
      its pin names are on top, to be read: the real board has them underneath.
- [ ] The names of the pins of the other modules are too small to read in the
      flat view until it is zoomed in. The sensors have theirs larger
      (`largeNames` in `modules.ts`): give it to the others where there is room.
- [ ] 7483, the 4-bit adder with its supply on pins 5 and 12: no sheet for it
      could be opened, so its pinout stays unwritten. The 74283 is the same adder
      with the supply at the corners.
- [ ] The 74121 monostable: its capacitor goes the other way round from the
      74123's, so the 74123's one-shot is not its circuit.
- [ ] The 4046 phase-locked loop and the 4553 three-digit counter.
- [ ] Ideal transmission line.

### Editor

- [x] **Circuits on a breadboard, stage 1** — parts plugged into an 830-hole
      board and wired with jumpers, the Uno beside it, simulated by the same
      engine, with the beginner's mistakes shown on the strips and four
      examples (#120 to #125). Design in
      [docs/design/breadboard.md](docs/design/breadboard.md). *Open:* a trace
      with an undo past New breadboard, Clear circuit or an opened example
      does not replay, as the trace starts again at each of them.
- [x] **A schematic made from a board** (stage 2 of the breadboard design) —
      drawn from the board, in the board's order, supplies as labels, and
      checked against the board's own partition before it is shown (#128); a
      Board and Schematic switch, read-only, with the board's run drawn on it
      (#130); and Open as schematic, which puts it in place of the board as
      an ordinary drawing (#132). *Open:* the drawing is made again whole on
      each board edit, so a part added in the middle of a row moves the parts
      after it; the Uno's symbol is large beside a small circuit, so a fitted
      view shows the circuit small; a part with three or more pins other than
      a potentiometer is drawn on its own with a label on each pin.
- [x] **A breadboard made from a schematic** — the parts placed and the jumpers
      laid, checked net for net before it is shown; gates packed into chips,
      sources into a battery or the generator, blocks opened out. *Open:* a
      part with no footprint refuses the whole circuit; one board only; the
      drawing is replaced, with undo, not kept beside the board.
- [ ] **Board and schematic kept in step** (stage 3) — a part added in one
      view appears unplaced in the other; a connection one has and the other
      lacks is drawn as a dashed line until someone wires it, never wired for
      them.
- [ ] **More on the board** — split rails as a board setting, the 400-hole
      board, the plug-in power module (5 V and 3.3 V onto the rails), a
      and the Uno and battery moved by hand. The Nano
      plugs in (#185) the Mega lies beside the board (#194) and
      every chip has its DIP package (#219), and the LED displays have theirs
      (#221), and the switches, coils, crystal, fuse, lamp, buzzer, trimmer,
      transformer and regulators theirs (#223). What has no package is on a
      carrier board (#224). Left: a block as one part.
- [ ] **The breadboard in 3D** — real 3D parts under a free camera, built in that view; designed in [docs/design/breadboard-3d.md](docs/design/breadboard-3d.md). Steps 1 to 3 of 10 are done (#134, #135, #136): a 3D preview of a board with the real parts' shapes, behind the 3D preview / Flat switch. A hovered hole lights its net and a click selects a part or a jumper; the board is not built in 3D yet. Flat is the default. Open edge: a part's selection frame is the flat body's box, so it is a little wide of the 3D resistor.
- [x] **Net names that join** — a net label joins every label of its name on
      its sheet (the drawing, or the inside of one placed block), and supplies
      of one name are one rail on every sheet, named after their voltage when
      not named by hand (#126). A label named GND is on ground. An edit inside
      a block cannot join two nets outside it with nothing said (#127, #129).
      *Open:* opening a box whose label meets a namesake outside is refused
      with the advice to move the parts clear, where renaming is what helps.
      A pin that moves on the box — its port turned round or reordered — has
      its own wire re-routed, but is not checked against a wire end already
      where it lands.
- [ ] **Sketch editor: a Compile left behind is not stopped** — select another
      chip while one compiles and it runs on in the worker, and the next Compile
      waits for it (`compile.ts`).
- [ ] **Sketch editor: template functions get no prototype** — a `template <…>`
      function used above its definition must be declared by hand (`signature` in
      `sketch.ts`).
- [ ] **Sketch editor: compile notes kept by part id** — "The sketch changed since
      the last compile" is kept by instance id in a module map, so a part with the
      same id in the next circuit loaded can inherit it.
- [ ] **Sketch editor: typing during a run** — while a run holds the circuit, the
      save 350 ms after each key is refused, and only leaving the box says so; the
      box should keep the text and save it once the run stops.
- [ ] **Sketch editor: prototype edge cases** — a prototype can land above an
      `#include` that declares a type in its signature, or inside a block comment
      that runs on after a declaration; and `const int a` and `int a` are not
      matched when default arguments are split between a declaration and the
      definition.
- [ ] **Text labels** — free text anywhere on the drawing, joining nothing.
- [ ] **Buses** for digital, with `d[7:0]` notation.
- [ ] **Align and distribute** on a multi-selection.
- [x] **Component search** in the palette, by name or part number, and `Ctrl+K`
      for every part, command and example.
- [x] **A trigger**, so a repeating waveform holds still instead of being read
      from wherever the run happened to start. An edge trigger on an analog trace:
      auto, normal and single, level and hysteresis (both automatic until set),
      holdoff and the share of the screen before the trigger. Not yet: triggering
      on a logic lane, on a pulse width or on a pattern.
- [x] **Current probes**: the current into a pin, or through a wire or jumper,
      on the scope, in both sweeps, in measurements and the spectrum, in links
      and files, and as `I(R1.b)` in the command line.
- [ ] **Differential probes**, not just node voltages.
- [ ] **Export** — SVG of the schematic is done, and CSV and VCD of the traces,
      in the scope and as `--csv` and `--vcd` in the command line. Not yet: PNG,
      SPICE netlist out, and a file from an MCP tool.
- [ ] **Print / PDF** of a schematic that looks like a schematic.
- [ ] **Snapshot comparison** — overlay the previous run's traces to see what a
      change did.

### Quality

- [ ] **Dirty-rectangle repaint** in the canvas engine.
- [ ] **Property-based tests** for the router: any two points, any obstacle field,
      the result is connected, lands on both endpoints and joins nothing on the
      way (`joinsSomething`). Orthogonal too, except for the one case where nothing
      orthogonal could be found and it came out as a straight diagonal leg.
- [ ] **A router that never gives up.** When the search, both elbows and the old
      shape all run into something, the wire is drawn as one straight diagonal leg
      from pin to pin — safe, since the drawing's rules only see contact along a
      row or column, but not a drawing anyone wants. A search that widens out to a
      free lane beyond the drawing's extent would nearly always find a real route.
- [ ] **Golden-file regression tests** for the analyses, so a numerical change is
      noticed rather than discovered.
- [x] **Browser checks in CI.** Playwright had found three shipped bugs — a dead
      overlay, a double-click that could not fire, a compiler case that never
      landed — none of which the other tests could see, because none of them opens
      a browser. The `Browser` job now runs `tests/e2e` against the built site
      before every deploy: every example run, the editing gestures, share and
      save round trips, the layout at three widths, and a check for each of those
      three. Its first run found a fourth: at exactly 900 px the panels were
      drawers under the wide toolbar, with no More menu.
- [ ] **Fuzz the netlist compiler** — no input should panic the engine.

---

## Could

- [ ] **Light theme**, and a high-contrast mode.
- [x] **Spanish and other translations.** The audience for a free simulator is not
      only English-speaking. Eight languages are in, English
      included; the way in for another is `docs/i18n/README.md`.
- [ ] **Guided lessons** — a circuit plus a question, for people learning rather
      than designing.
- [ ] **Circuit gallery** with shareable links, seeded with classic circuits.
- [ ] **Assertions** — "v(out) must stay under 5 V", checked during the run, so a
      circuit can have a test bench. `cli/` has them, as `limits` asked beside
      the circuit. *Open:* kept in the document, and shown in the app.
- [ ] **Behavioural sources** with an arbitrary expression (SPICE `B` elements).
- [ ] **Verilog-A-lite** for user-defined devices.
- [ ] **Plugin API** for third-party component libraries.
- [ ] **Real-time collaboration** on a schematic.
- [x] **Local persistence** — the drawing is kept as a draft as you work and
      reopened where you left off (#57). *Open:* a circuit replaced while
      Copy link is still making its link (an example opened, a board opened as
      a schematic) leaves the new circuit's draft under the link's address, so
      the link opened in the same browser shows the new circuit, not the one
      shared. Anyone else gets the one shared.
- [ ] **A list of recent circuits** to go back to, beyond the draft of the one
      you were working on.
- [ ] **Tolerance and tempco shown on the schematic**, rather than only in the
      inspector.
- [ ] **Auto-arrange** a netlist into a readable schematic.
- [ ] **Dark-mode-aware PNG export** — light background for printing.
- [ ] **Engine as a published crate** on crates.io, and as an npm package, for
      people who want the solver without the editor.
- [ ] **Circuits by AI agents** — a local MCP server to describe a circuit by
      names, check it, run it, look at it and hand it over. Designed in
      [docs/design/agents.md](docs/design/agents.md). Schematics, breadboards,
      pictures, programs for the Uno, the Nano and the Mega, buttons and knobs worked during a run, and
      limits work, and agents have been tried on a set of tasks. Next: packaging it
      for people without a checkout.

---

## Won't (this time)

| Item | Why not |
|---|---|
| PCB layout and routing | A different product. KiCad exists and is excellent; competing with it would sink both halves. |
| 3D visualisation | Looks impressive, teaches nothing about circuits. |
| Cloud accounts and server-side storage | The promise is that circuits never leave your machine. Links and files cover sharing. |
| Proprietary/encrypted model formats | Cannot be supported in an MIT project, and encourages exactly the lock-in this exists to avoid. |
| Electromagnetic / field simulation | Different mathematics, different audience, no overlap with the lumped-element engine. |
| Mixed-mode Verilog/VHDL co-simulation | Enormous, and the event-driven domain already covers what a hobbyist needs. |
| Monetisation of any kind | Stated goal: free, all features, no accounts. Worth writing down so it does not drift. |

---

## Recently done

Kept short — it is here to show the direction, not to be a changelog.

- Mixed-signal engine: DC, transient, AC, event-driven digital, automatic bridges.
- Canvas rewritten as an editor engine: layers, spatial index, snapping, tools.
- Live overlay: voltage as colour, current animated from the simulation.
- Orthogonal routing that avoids obstacles; wires as polylines; drag-from-pin to
  connect; moving a component or a wire keeps every connection, with the drag
  preview and the released result computed by the same code.
- Circuits shareable as a link; copy, cut, paste, duplicate.
- Edits that refuse say why; undo restores the selection; a group rotates about
  its own centre; deleting a two-pin part closes the gap; wires reshape by
  dragging a leg.
- Escape cancels whatever gesture is in flight; a link that cannot be read says
  so instead of quietly showing the default circuit.
- A wire that would end in mid-air is turned away, shown as such while it is
  being drawn rather than only after.
- Every operation recorded as replayable text, so a report can be reproduced
  rather than reconstructed from a screenshot and a description.
- Drag routing decided by one cost function with the old path as an input,
  replacing five interacting rules about when to keep a shape and when to redraw.
- Moving a part keeps its connections whether or not they were drawn: two pins
  resting on each other are joined by a wire as a drag pulls them apart, so the
  same picture behaves the same way regardless of how it was built.
- Per-channel gain and vertical position, in the 1-2-5 steps a bench scope uses,
  with automatic still the default — a scope that fits everything for you is
  convenient and is not a scope.
- A measure panel: peak-to-peak, mean, true RMS, frequency, duty, rise time and
  overshoot, read off the trace rather than off two cursors and some arithmetic.
- Each trace can have a scale of its own, so 400 mV of ripple is not flattened by
  the 5 V square wave beside it, and a second cursor gives Δt and ΔV rather than
  two readings to subtract by hand.
- A probe you place where you want to measure, with a name you choose and its
  own colour on the drawing — so telling two traces apart is a matter of looking
  at the schematic rather than holding a legend in your head.
- Signals on the scope are named after what they join — `V1.+ · R1.a` rather than
  `n1` — and pointing at one lights that net up on the drawing.
- A tolerance sweep: many samples at once, shaded on the scope as the band the
  answer moves in, so the question stops being "does it work with these parts"
  and starts being "does it work with the parts I will be sent".
- Parts have a tolerance, and a sample button that draws every one of them from
  inside its band and holds it there for the run. Repeatable from a seed, so a
  sample is a thing you can re-run, share and quote — one run at nominal is the
  circuit nobody has ever built.
- One temperature for the whole circuit, and every junction drop, bipolar gain
  and resistance moves with it. A diode loses two millivolts per degree, leakage
  doubles every ten, and the common-emitter example walks its bias across the
  room — which is the reason nobody biases one that way.
- Diodes have a bulk resistance, so the forward curve bends away from the
  exponential where a real one does instead of climbing forever, and breakdown is
  damped like conduction rather than running off the end of `exp`.
- The op-amp is a macromodel rather than an ideal: gain-bandwidth product, slew
  rate, output resistance, input offset and input bias current, all falling out
  of a transconductance into a compensated gain node. Every op-amp circuit here
  used to look better than the real one.
- A `.subckt` pasted from a vendor's file becomes a part you can place, flattened
  into the circuit it stands for when the drawing compiles — so an op-amp can be
  the one you are going to buy, with a bandwidth of its own, rather than an ideal.
- A part can be a `.model` card pasted from the manufacturer instead of a row of
  numbers transcribed by hand, kept as the text it arrived as so it survives a
  save and a share link. What the card carries and this engine does not model is
  named on the part.
- Devices that store charge: junction capacitances and transit times on the BJT,
  terminal capacitances and a body diode on the MOSFET. An amplifier now runs out
  of gain at the top, a transistor takes time to switch, and a drain cannot be
  dragged past its own rail.
- LEDs in five colours that light from the current through them and blow up when
  driven past their rating — modelled inside the transient loop, so a part that
  fails is open for the rest of the run and the waveforms after it are the circuit
  without it. The current animation stops when playback does.
