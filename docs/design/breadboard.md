# Circuits on a breadboard

**Status: stages 1 and 2 are done** (#120 to #125, the six steps under
"Stage 1, PR by PR"; #128, #130 and #132, the three under "Stage 2, PR by
PR"). Stage 3 is in "Two drawings of one circuit", which took the place of the
read-only schematic of stage 2; what is left is in
[BACKLOG.md](../../BACKLOG.md).

Written for review before any of it was built. Every claim about the code as
it stands is about `main` at the time of writing, with the file it comes from;
the code under `web/src/lib/breadboard/` is now the reference for stage 1.

## Why

repath is moving towards Arduino work: the ATmega328P and the Uno run real
programs, and #111 compiles a sketch in the inspector. The people doing that
work learn by building, and what they build on is a breadboard, not a
schematic. Most of what goes wrong for them goes wrong there: a leg one strip
over, an LED the wrong way round, a jumper a hole off, a rail that stops in the
middle of the board. A schematic cannot show any of those, because a schematic
has no strips, no holes and no long leg.

So this is a second way to draw a circuit. Parts are plugged into a board,
wires are jumpers, and the circuit is simulated by the same engine. A board
that is wired wrong still runs, and runs wrong, the way it would on the bench.

Underneath, it is another way of writing down the same netlist. Each connected
strip of holes is a node. A plugged-in part joins its legs to the strips they
sit in. A jumper joins two strips.

## Goals

- Build a circuit on a breadboard, with a small set of real parts, and run it.
- Show the run on the board: a lit LED, a voltage on a strip, a pressed button.
- Make the common beginner mistakes visible, and say what they are, in the
  board's own words ("both legs of R1 are in strip 12 a-e").
- An Uno beside the board, with jumpers to its headers, running a sketch.
- A schematic generated from a board, and a board made from a schematic. Later:
  both views kept in step.

## Non-goals

- **PCB layout.** It stays in "Won't" in [BACKLOG.md](../../BACKLOG.md). A
  breadboard is a teaching view of a netlist; it has no tracks, no clearances
  and no manufacturing output, and it must not grow them.
- **Realistic 3D, or photographs.** The board and parts are drawn flat from
  above, like the Uno already is in `schematic/boards.ts`. Enough to recognise
  the part and read its legs, nothing more.
- **Mechanical truth.** Bodies do not collide, legs do not bend in 3D, a part
  does not fall out. Only where a leg goes in matters.
- **Every part.** A part is offered on the board only once it has a footprint.
  Some have no physical shape; see [A board from a schematic](#a-board-from-a-schematic)
  for what each becomes.

## What the code already gives us

These are the facts the design leans on. Each was checked in the code, not
assumed.

- **Connectivity is pure geometry.** `buildConnectivity` (`schematic/nets.ts`)
  unions grid points: pin positions, wire corners, and `ties`, which are "pairs
  of points that are one conductor without a wire between them". Blocks
  already use ties: `unfoldBlocks` (`schematic/blocks.ts`) parks each block's
  insides far off the page (`PARK = 1e7`) and ties each pin on the box to the
  port inside it. Nothing after that step knows blocks existed. A breadboard
  can be lowered the same way.
- **Everything after connectivity is keyed by net index and instance id.**
  `CompileResult.names`, `FlowFrame.netVoltage` and `instanceCurrent`
  (`schematic/flow.ts`), `LocatedFailure.nets` and `parts`
  (`schematic/culprits.ts`), LED brightness and burnout (`schematic/led.ts`).
  If the breadboard's parts are the same `Instance`s, all of that works on the
  board unchanged; only the drawing is new.
- **Net names are made from pins**, not from geometry (`netLabel` in `nets.ts`:
  `R1.b · D1.a`). They read the same on a board.
- **A part can join its own legs.** `ChipDef.joined` makes the Uno's three GND
  pins one net inside `buildConnectivity`. A four-legged push button needs the
  same idea.
- **The Uno is already drawn from above.** `BoardShape` in `chips.ts` and
  `UNO_ART` in `boards.ts` hold its outline, header positions at a 0.1 in pitch
  of 20 world units, silkscreen and on-board LEDs. Chip legs use the same pitch.
  A breadboard at 20 units per hole puts all three on one lattice.
- **`lib/canvas` knows nothing about circuits.** `CanvasEditor`, `Scene`,
  `SnapIndex`, `Viewport`, `Painter` and the `Tool` protocol are general, and
  pinch, pan and touch tolerance live there. The schematic is one client of it
  (`components/Schematic.svelte`); the breadboard is a second one.
- **The document has a version and migrations** (`format.ts`). A newer
  document is refused whole, with a reason, rather than half read.
- **Two drawings can be compared as circuits.** `pinPartition` in `nets.ts`
  turns a connectivity into one comparable string of which pins share a net.
  That is the test oracle for stage 1 and the sync check for stage 3.
- **Edits are recorded as text steps** (`trace.ts`). Hole names make
  breadboard steps readable: `plug R1 c12 c16`.

## The board

The common 830-hole board. 63 columns, numbered 1 to 63. Ten rows, a to j,
split by a centre channel. Two power rails along each long side.

```text
         1    5    10                                63
  -   o o o o o  o o o o o  ...                           rail: 50 holes, 10 groups of 5
  +   o o o o o  o o o o o  ...                           rail
  j   o o o o o o o o o o o o ...  o
  i   o o o o o o o o o o o o ...  o      f-j of one column: one strip
  h   o o o o o o o o o o o o ...  o
  g   o o o o o o o o o o o o ...  o
  f   o o o o o o o o o o o o ...  o
      ============ channel, 0.3 in ============
  e   o o o o o o o o o o o o ...  o
  d   o o o o o o o o o o o o ...  o      a-e of one column: one strip
  c   o o o o o o o o o o o o ...  o
  b   o o o o o o o o o o o o ...  o
  a   o o o o o o o o o o o o ...  o
  +   o o o o o  o o o o o  ...                           rail
  -   o o o o o  o o o o o  ...                           rail
```

630 terminal holes in 126 strips of five, and 200 rail holes in four rails of
fifty: 830.

- **Pitch.** 0.1 in, 20 world units, the same as the Uno's headers and a
  chip's legs. Rows e and f are three pitches apart, so a DIP straddles the
  channel as on the bench.
- **Rail holes sit on the same lattice** as the columns, in groups of five
  with one empty place between groups. On many real boards they are offset by
  half a pitch. Keeping them on the lattice keeps snapping simple; nobody
  plugs a part across a rail and a column, so nothing electrical changes.
- **Continuous rails only, in stage 1.** Some real boards split each rail in
  two at the middle, and "my rail stops halfway" is a classic bug worth
  showing. It comes later, as a board setting drawn the way those boards
  print it: a gap in the red or blue line.
- **The 830 board only, in stage 1.** A 400-hole half board (30 columns, same
  rows) is the same code with another column count, and comes later.

### Names

Every hole has a printed name, and that name is what the document stores,
what the editor shows on hover and what an error says.

- Terminal hole: row letter and column, `c12`.
- Strip: `12 a-e` or `12 f-j`.
- Rail hole: side, sign and place, `top+7`, `bottom-23`.
- Rail: `top +`, `bottom -`.

Names survive a board being moved, are short in a share link and are what
someone would say out loud.

## Parts: footprints

A footprint says how a catalog part sits in holes. It is a new table beside
the catalog, keyed by `kind`, and a part without one is not offered on the
board.

```ts
interface Footprint {
	/** Each physical leg, in order, and the catalog pin it is. */
	legs: Array<{ name: string; pin: string }>;
	/** Rigid: the legs keep fixed offsets. Flexible: each leg goes where it is put. */
	shape:
		| { kind: 'rigid'; at: Array<{ col: number; row: number }> }
		| { kind: 'flexible'; minSpan: number; maxSpan: number };
}
```

A leg names the pin it is. Two legs naming the same pin are joined inside the
part, as `ChipDef.joined` joins a board's GND pins. That is the push button:
its four legs are two pairs, each pair one pin, and turning the button a
quarter turn on the board is the real mistake it is on the bench.

The first set, chosen for a first Arduino lesson:

| Part | Kind | Legs | Shape |
|---|---|---|---|
| Resistor | `resistor` | a, b | Flexible, 0.3 in to 1 in. Bands from its value |
| LED | `led` | anode (long), cathode (short, flat side) | Flexible, 0.1 in to 0.5 in |
| Capacitor | `capacitor` | a, b | Flexible, 0.1 in to 0.3 in (ceramic disc) |
| Push button | `pushbutton` | 1, 2 to a; 3, 4 to b | Rigid, 0.3 in by 0.2 in, made to straddle the channel |
| Potentiometer | `potentiometer` | a, wiper, b | Rigid, in a row, 0.2 in apart |
| Battery | `battery` | plus (red lead), minus (black lead) | Two flying leads, each end plugged anywhere |
| Diode | `diode` | anode, cathode (the band) | Flexible, 0.3 in to 1 in. Its case, DO-35, DO-41 or DO-201AD, from its preset. The last, a 1N5408, lies across 0.4 in or more and stands on its anode's hole at 0.3 in |
| NPN, PNP | `npn`, `pnp` | emitter, base, collector | Rigid, in a row, 0.1 in apart: TO-92, as a 2N3904 and a 2N3906 |
| NMOS | `nmos` | source, gate, drain | The same, as a 2N7000 |
| Arduino Uno | `ic:ArduinoUno` | none: it holds sockets, see below | Off the board |

Jumpers are not parts; see below.

A resistor's colour bands are worked out from its resistance and tolerance.
Reading bands is half of what a beginner has to learn, and a band that changes
when the value does teaches it.

The chips come in dual in-line packages, all worked out in `dip.ts` from
`ChipDef.layout`: legs from pin 1 along row e, back along row f, so a new chip
in the catalog has a footprint with no more written. Only the row spacing is not
in the pinout: `ChipDef.wide` says 0.6 in, for the four memories, and the rest
are 0.3 in, the 28-pin ATmega328P included. The body sizes are by leg count.

- **Across the channel, always.** A chip is held by its middle and turns end for
  end only. `acrossChannel` puts it on the nearest pair of rows that are on
  different sides, so it cannot be dropped with both rows in the same strips; a
  document that has it so gets a mistake that says it.
- **Its supply is a mistake of its own.** `supplyFaults` in `netlist.ts` is what
  the schematic warns with; the board says the same by pin number and what each
  goes to, once, in place of the compile's warning.
- **An open input counts only for an output in use** (`needed.ts`): the spare
  gates of a 7400 are nobody's mistake. With no output wired yet, every input
  counts. A pin that goes both ways, as on a 74245, is never asked for.
- **Flat, jumpers are drawn over chips and the Nano** (`liesUnder`), and picked
  before them. They were drawn under every part, which hid the middle of each
  jumper from one side of a chip to the other.

The LED displays are packages too (`displays.ts`), and go through all of the
above by `packageOf`. A chip's legs are its pins in order; a display's are
written out, since the symbol has them by name and the part by place:

| Part | Body | Pins, from 1 along the bottom and back along the top |
| --- | --- | --- |
| 7-segment, 0.56 in | 12.6 × 19 × 8 mm | e d common c dp, b a common f g; rows 0.6 in apart |
| 4-digit, 0.56 in | 50.3 × 19 × 8 mm | e d dp c g d4, b d3 d2 f a d1; rows 0.6 in apart |
| Bar graph, 10 bars | 25.4 × 10.16 × 6.1 mm | anodes 1 to 10, cathodes 10 to 1; rows 0.3 in apart |

- **Two legs, one pin.** The digit has two commons and the symbol one. The
  second is the leg `common2` on the same pin, joined as a push button's are.
- **Common anode and common cathode have one pinout**; `polarity` says which.
- **An open segment is a mistake, an open point is not**, nor is a digit or a
  bar that nothing uses.
- **A jumper over a display is drawn again over its light**, in the flat view.

The parts with a case of their own are in `cases.ts`: one frame for each, in
millimetres, with its outline, its height and what is seen from above. The room
it takes, the flat drawing and the 3D model all read from there.

| Part | Package | Legs |
| --- | --- | --- |
| Switch, SPDT | SS-12D00 slide switch, 8.5 × 3.5 mm | 1 2 3 in a row, 2 common; the plain switch does not use 3 |
| Inductor | Radial drum, 8.7 mm across, 12 mm high | 5 mm apart, 2 or 3 holes |
| Photoresistor | GL5528, a 5.1 mm disc cut to 4.3 mm, lying face up 3 mm over the board | 3 mm apart, 1 to 3 holes |
| Thermistor | MF52, a 3.2 mm drop of black epoxy | 2 mm apart, 1 to 4 holes |
| Photodiode | BPW34, 4.3 × 4.65 mm clear, 2 mm high, a tab on its cathode | 5.1 mm apart, 2 or 3 holes |
| Phototransistor | TEPT5600, the 5 mm lens of an LED, clear | Emitter, then collector by the flat side, 1 to 5 holes |
| RGB LED | The 5 mm lens of an LED, clear | red, common, green, blue, 1 hole apart, flat by the red one |
| Crystal | HC-49/U, 11 × 4.7 mm, 13.5 mm high | 4.9 mm apart, 2 or 3 holes |
| Buzzer | Piezo, 12.6 mm across, 6.9 mm high | plus, minus, 2 holes apart |
| Lamp | T1 3/4 on wires, 5.7 mm across | as an LED; the 0.1 in is an estimate, the wires bend |
| Fuse | 5 × 20 mm in an open holder, 22.5 × 9.6 mm | 9 holes apart |
| Variable capacitor | Film trimmer, 10 mm across | a and a2 the rotor, b three rows from them |
| Transformer | EI-14 audio, 15 × 15 mm | 1 to 3 primary, 4 to 6 secondary, across the channel; 1 and 4 have the dots |
| Regulator | TO-220, 10.2 mm wide | 1 2 3 from the left, print to the reader |
| AMS1117 | SOT-223 on an upright board, 8.6 mm wide, on three pins | GND, OUT, IN, print to the reader |
| PMOS | TO-92 | source, gate, drain, as the 2N7000 |
| DS18B20 | TO-92 | GND, DQ, VDD, print to the reader |
| Active buzzer | TMB12A05, 12 mm across, 9.5 mm high | plus, minus, 3 holes apart |
| Tilt switch | SW-520D, 5.2 mm across, 11.5 mm high | 1 hole apart |
| Infrared receiver | TSOP382, 5 × 4.8 mm, 6.95 mm high | OUT, GND, VCC, lens to the reader |
| DIP switch | 4 or 8 positions, 11.7 or 21.8 × 10.2 mm | across the channel, numbered as a chip |

The last four have a case only: `caseKind` does not give them until their parts
are in the catalogue. The same is so of the modules in `kits.ts`.

- **A leg can be on no pin** (`NO_PIN`): the tap of a transformer, the third leg
  of the plain switch. It has a strip to itself. Nothing asks for a wire on it,
  and a wire on it is a mistake.
- **A regulator's pins depend on its `part`**: in com out for a 78xx, com in out
  for a 79xx, com out in for an LM317. The legs are numbers, so a change of part
  leaves them in their holes and changes what is in each. `footprintFor(part)`
  is how a part is asked for; `footprintOf` takes a look, as `regulator-7905`.
- **A part's number can say its case too** (`caseKind`, `diodeCase`). A diode
  keeps its holes when its case gets larger. With no room round it for the larger
  one, the choice is refused.
- **The order is shown**: printed on the case, and beside the pointer for every
  part with more than two legs (`holeTitle`).
- **What a run does to it is a `CaseState`**: thrown, or burnt. A lamp lights as
  an LED does, by `lampLevel`, which the schematic uses too.

What is sold in no package is on a **carrier** (`carriers.ts`): a small circuit
board on pins, with the part's symbol and the names of its pins printed on it.
Gates, NOT, buffer, tri-state, D flip-flop, the ideal op-amp, the four sources,
the clock, the toggle, and every imported subcircuit.

- **Two or three pins are one row**, along the near edge; the board lies back
  over the channel, short of row g. **More are two rows**, in e and g: what is at
  the left of the symbol near, what is at its right far.
- **One pin has a second leg on no pin** (`NC`), so the board stands and says
  which way it lies.
- **A gate's look has its count of inputs**, `nand-3`, two to four. Another count
  is another carrier, and so is a subcircuit imported again. The part is plugged
  in again as near as there is room, and each pin stays joined to what it was, by
  its name, with a jumper where it left the strip (`relay.ts`). With no room,
  the change is refused.
- **Long names are cut** to the width between two holes, to their ends where
  their starts are the same: `PORT_1` and `PORT_2` are `…_1` and `…_2`.
- **There are no supply pins**, as there are none on the symbol. The readout by a
  pin says "ideal, no supply pins".
- **Nothing goes under one**, however thin: it would not be seen.
- **A block is not on a carrier.** It is a drawing that is opened and changed in
  place, which a board has no room for. The breadboard has its parts.

## Placement

A part on the board is the same `Instance` the schematic uses: id, kind, name,
params. The breadboard adds where its legs are.

```ts
/** Where one leg's end is: in a hole, or in the air beside the board. */
type LegEnd = { on: string; hole: string } | { x: number; y: number };

interface Placement {
	/** The instance, by id. */
	part: string;
	/** Every leg's end, by leg name. */
	legs: Record<string, LegEnd>;
	/** For drawing a rigid part, a quarter turn at a time. */
	rotation: Rotation;
}

interface Jumper {
	id: string;
	from: LegEnd;
	to: LegEnd;
	colour: 'red' | 'black' | 'blue' | 'green' | 'yellow' | 'orange' | 'white';
	/** Corners a person put in it, for drawing only. */
	bends?: Point[];
}
```

- **Every leg is stored, rigid part or not.** Connectivity then reads one thing
  and never has to work out a footprint. The editor keeps a rigid part's legs
  in shape; the document does not have to.
- **`on` is a board or the Uno**, by id. A hole name is only unique on its
  holder, and a jumper's end can be in either.
- **A leg in the air is allowed.** It joins nothing and is reported as
  floating. Refusing it would hide exactly the half-plugged part the board is
  there to show.
- **One leg or jumper end per hole.** A second one is refused with the reason
  ("c12 already has R1's leg in it").
- **Bodies may overlap.** Only legs occupy holes. Collision between bodies is
  the 3D problem this is not solving.

## In the document

One document, as now. The parts stay where they are, in `schematic.instances`,
and the breadboard is a new, optional part of the document:

```ts
interface RepathDocument {
	// ...as now...
	schematic: Schematic;
	/** Present for a circuit built on a breadboard. */
	breadboard?: {
		boards: Array<{ id: string; x: number; y: number; size: '830' }>;
		placements: Placement[];
		jumpers: Jumper[];
	};
}
```

Why the instances are shared, rather than a breadboard with parts of its own:

- The inspector, the names (`nextName`, `followRenames`), the sketch from #111,
  the knob, the button press during a run, probes by pin, tolerance samples:
  all of them work on `app.schematic.instances` today. Shared instances get all
  of that for nothing.
- Stage 3 needs the two views to agree on which part is which. With one list
  of instances from the start, identity is never something to reconcile later.

What this costs: in a breadboard document the instances' `x`, `y` and
`rotation` mean nothing until stage 2 gives them a schematic place, and
`schematic.wires` is empty. In stage 1 a document with a `breadboard` is shown
and compiled from the breadboard only, so nothing reads those fields.

**Format version 3.** A version-2 build reading a document with a `breadboard`
would ignore the field and show a pile of unwired parts with no warning.
That is the half-read document the format exists to refuse, so this is a new
version: `migrate_v2_to_v3` is the identity (a v2 document is a v3 one with no
breadboard), and a v2 build refuses a v3 document with the usual reason.
Every saved document is written as format 3, with a board or not, as the
format always writes its current version.

**The other drawing** of a circuit that has both is one more optional field:

```ts
	/** The drawing not in view: the schematic where `breadboard` is present, and the board where it is not. */
	other?: {
		schematic: Schematic;
		breadboard?: Breadboard;
		/** By the id of a part of the board, what it stands for on the schematic: `breadboard/twins.ts`. */
		twins: Record<string, Array<string | null>>;
		/** The logic family the two were last the same in, when it is not the circuit's. */
		logic?: string;
		/** As repath made it: nobody has touched it. */
		made?: boolean;
	};
```

It is no new version: an older build ignores it and opens the drawing in view,
which is the whole circuit. One that is damaged is left out for the same reason.
A part that is the same on both has one id. A link has it too (key `o`), with the
parts the two share written once; not when it is `made`, since it is made again
the same, and not when it alone takes the link past the 8000 characters that
survive being pasted. An embed has only the drawing in view.

## From holes to a netlist

The board is lowered to the flat schematic the compiler already takes, the way
blocks are unfolded:

1. **Holes get points.** Each hole is a point in breadboard space, from its
   board's position and its lattice place. The Uno's sockets are points too.
2. **Strips are ties.** Each strip ties its five holes, each rail its fifty.
3. **Jumpers are ties**, from one end's point to the other's.
4. **Parts are parked.** Each instance is copied to a place of its own far off
   the board, in a region apart from the one blocks park in, so no two pins can
   share a point by accident. Each leg in a hole ties the pin it is to that
   hole's point. Two legs on one pin tie both holes to it, which is how the
   push button's pairs join their strips.
5. **The Uno's sockets tie to its pins.** Its own `joined` list then does the
   rest, as on the schematic.
6. **Compile as now.** `compileSchematic` takes the lowered schematic and the
   ties. It changes in two small ways. It accepts ties from outside as well as
   from `unfoldBlocks`; the cache signature already covers them, since it is
   made from the nets they shape. And `buildConnectivity` puts the ends of
   every tie into `netOfPoint` and the nets' `points`. Today only pin
   positions and wire corners go there (`nets.ts`), so a hole that is only a
   tie end, which on a board is every hole, would have no net to look up. A
   strip with nothing in it is then a net of five points and no pins, which is
   harmless: it has no node and is never handed to the engine.

The lowering also returns `holeNet`: hole, by holder and name, to net index,
read from `connectivity.netOfPoint`. Every result keyed by net is mapped onto
the board through it.

**The reference.** A schematic is refused without a ground symbol or a supply
terminal. A bench has neither; 0 V is wherever the black probe goes. On a
board, the Uno's GND is already a reference pin (`reference: true`). With no
Uno, the lowering adds a ground symbol of its own: a `ground` instance, parked
like the parts and tied to the battery's minus pin itself, not to a hole.
So the reference holds even with the minus lead in the air, and that lead is
still reported as floating, since that check reads legs, not nets. The ground
exists only in the lowered schematic, never in the document, so a battery on
a schematic is untouched and still needs a ground drawn. The board says so on
the strip the lead is in ("0 V: BT1 -"). With several batteries and no Uno,
the first one placed is the reference. With no battery and no generator it is
the minus of the first voltage source on a carrier, then of the first current
source (`referenceSources`). A battery whose minus net is joined to
the reference by no part at all is a board check of its own ("BT2 is not
connected to 0 V"): the compile does not catch it, since its ground check is
for the whole drawing and the solver's gmin gives such a loop a value.

**What compiles the same, and what does not.** The compile's "is not
connected to anything" warning asks whether a pin's net runs through more than
one point. On a board every strip is five points, so that warning never fires
there; the breadboard's own floating-leg check below replaces it. Everything
else the compiler says (floating logic inputs, unpowered modules, the Uno's
caveats) is about nets and parts and reads correctly as it is.

## Drawing and editing

A second canvas component on the same `CanvasEditor`, with its own layers:

- `table`: a plain background, no schematic grid.
- `board`: boards, then jumpers, then parts, drawn flat from above. The Uno
  from its existing `BoardShape` art, with its header sockets as holes.
- `dynamic`: the live layer, as on the schematic.
- `overlay`: tool feedback.

The palette and the inspector are the existing ones. The palette lists only
parts with a footprint while the breadboard is shown; the inspector edits the
selected instance exactly as now. The toolbar, run controls, scope and issues
box do not change.

Gestures, each a `Tool` like the schematic's:

- **Place.** The part follows the pointer with its legs snapped to the nearest
  holes (`SnapIndex` with hole points, at the 20-unit pitch). While it moves,
  the strips each leg would join are lit, so where it connects is seen before
  it is dropped. A flexible part is placed at its usual span, along the
  columns; a resistor at 0.4 in.
- **Move.** Dragging the body moves the whole part, legs keeping their shape.
- **Bend.** Dragging one leg end of a flexible part moves that leg only, kept
  between the footprint's spans. A resistor shorter than its body is drawn
  standing up.
- **Rotate.** `R` and the rotate button turn a rigid part a quarter turn about
  its first leg, and swap the legs of a flexible one.
- **Jumper.** A drag from a hole to a hole, like drawing a wire from a pin.
  Drawn straight; a double-click on it adds a bend. The colour is chosen in the
  inspector, and the last one used is kept, so a run of red rail jumpers is
  quick.
- **Operate.** During a run a press on a button presses it and a drag on a
  pot turns it, as on the schematic (`pressButton`, the knob).
- **Hover a hole.** The whole net it is in is lit (every strip and jumper on
  it), with the hole's name, the net's name and, during a run, its voltage.
  This is the main teaching aid: what is connected to this.
- **Touch and pen.** The tools take the editor's `touchTolerance`, as the
  schematic's do. A hole is 20 units across, too small for a finger at most
  zooms, so a leg end or jumper end being dragged by touch shows a magnified
  inset of the holes under it. Placement by touch snaps from the part's centre,
  not from the fingertip, which is hidden under the finger.

**Several at once.** Shift+click (or Ctrl) adds to the selection or takes out
of it. Shift+drag, or a mouse drag that starts on the empty table, draws a box:
it takes the parts and jumpers wholly inside it, and a jumper between two parts
that are taken goes with them (`breadboard/group.ts`). A drag of any one moves
all, by whole holes, and so do the arrow keys, five with Shift. A move is taken
only where every leg has a free hole, no body meets another and no strip gets
two legs it did not have; else it says which hole or part is in the way.

A finger has no Shift and no box, since a finger on empty table moves the view.
A long press on a part, a jumper or bare table starts picking several: a tap
then adds or takes out, a drag on one that is picked moves them all, and a tap
on nothing changes nothing. A finger that rests and then moves was dragging
all along, and goes on as a drag. A bar over the view counts them and has Copy,
Paste, Duplicate, Delete and Done. A press on a hole is left alone, because a
finger that rests there is about to run a jumper. The drawing does the same,
and pins and labels are not taken hold of while picking. A paste made with a
button goes to the free place nearest the middle of the view.

**Copy and paste.** Copy takes the parts, their values and groups, and the
jumpers among them, with a board's contents when the board is what is selected.
Paste puts them at the nearest offset to where they were, or to the pointer,
that is free and joins nothing: on the same board, another, or the board of
another document. The clipboard of a board and that of a drawing are not the
other's: a drawing's parts have no holes, and a board's have no wires.

Every edit is a trace step with hole names (`plug R1 c12 c16`,
`jumper top+3 c10 red`), so a breadboard problem can be reported and replayed
like a schematic one.

## Showing the run

From the same `FlowFrame` and `CompileResult`, mapped through `holeNet`:

- **Voltage.** A strip's holes are tinted with `voltageColour` for its net. A
  jumper keeps the colour its insulation was given, since red for + is
  information the builder chose; its reading is on hover.
- **LEDs** glow from `instanceCurrent` with `brightness`, and a burned-out LED
  has no colour and the bolt of its symbol across it, from `findBurnouts`. An LED with no resistor across
  the Uno's 5 V burns, as it does on the bench.
- **The Uno's L and ON LEDs** light from its `lights`, as now.
- **Buttons** are drawn pressed while held, pots with their wiper turned.
- **Current dots** go along the jumpers and the legs, with the rules of the dots
  on a drawing's wires (`breadboard/flow.ts`), and follow the Current switch.
  The graph is the strips and the parts' pins, joined by jumpers and legs. A
  jumper or a leg carries what the pins on one side of it take; where another
  way joins its two ends, or a pin beyond it has no figure on both sides, it
  has no dots. A strip has none. Legs show dots where they can be seen: the
  leads of a part that bends to fit, and a battery's. Dots on a jumper that
  passes under a part are not drawn. One row goes on through a bend, a strip
  with two things in it, and a part with two pins.
- **Export as SVG** saves the schematic drawn from the board. The flat board is
  not exported: it is painted on a canvas with paths the page cannot read
  back.

## Mistakes the board shows

Each is found from the lowered connectivity or the run, and reported in the
issues box with the strips and parts marked on the board. Hovering the entry
lights them, as the issues box already does for a failed solve.

| Mistake | How it is found | What it says |
|---|---|---|
| Part shorted by its own strip | Both legs of a two-pin part in the same strip | "Both legs of R1 are in strip 12 a-e, so no current goes through it." |
| Part shorted through other conductors | Both pins of a two-pin part on one net, through different strips | "R1 is shorted: its legs are in 12 a-e and 20 a-e, and the jumper from c12 to c20 joins them." The path between the two legs is named as it is: a jumper, or a part's own joined legs ("S1's legs 1 and 2 join them"). |
| Button turned the wrong way | A push button with a leg of each side in the same strip | "S1 is always closed: a leg of each side is in strip 12 a-e. Turn it a quarter turn." |
| Floating leg | A leg in the air, or a net whose only conductor is one leg with nothing else in any of its strips | "D1's cathode is in strip 14 a-e and nothing else is." |
| Jumper end one hole off | The same check, for a jumper end | "The jumper from top+3 ends in c11, where nothing else is. R1 is in c12." (the nearest occupied strip, when one is a hole away) |
| LED the wrong way round | During a run, the LED's cathode above its anode by more than 1 V at the instant shown | "D1 is the wrong way round: its long leg is at 0 V and its short leg at 5 V." |
| Rail not powered | A rail with legs in it and no path to a source or the Uno's power pins | "The bottom + rail is not connected to anything that powers it." |
| Two legs in one hole | Refused while editing, never stored | "c12 already has R1's leg in it." |

The existing diagnostics need no rewording to land on the board:

- A failed solve's `LocatedFailure` names net indices and part ids; nets are
  drawn as their strips through `holeNet`, parts as their outline.
- `floatingAt` gives net indices; those strips are marked "floating" as the
  schematic marks the wire.
- The compile's warnings are strings today (BACKLOG notes they "still only
  print"). The breadboard checks above return the net and part they are about,
  and the first PR that needs it gives the compile's own warnings the same
  shape. That helps the schematic too.

## The Arduino Uno

The Uno sits beside the board, never on it, as on a desk. It is drawn from its
existing `BoardShape` art, and its header places are sockets: holes a jumper
end goes into, shown as printed (`13`, `5V`, `GND`, `A0`).

- A socket is stored by its catalog pin name (`D13`, `GND`, `GND2`, `GND3`),
  never by its print. Three sockets are printed `GND`; stored by print, two
  jumpers in two of them would be one socket and the second would be refused
  as taken. The print is looked up in `silkscreen` for showing.
- A socket is the Uno's pin, so a jumper into `13` joins the strip at its
  other end to the chip's PB5, through the board's own copper as now.
- The three GND sockets are one net, from `joined`, as on the schematic.
- The 160 mil gap between the digital headers is the one empty place it is in
  `boards.ts`; the Uno sits on the same lattice as the board.
- Its sketch, firmware, serial monitor and caveat are the inspector's, as now.

The Nano plugs into the board instead. Its `BoardShape` says so (`plugs`), and
then its pins are legs of a rigid footprint worked out from the same places, not
sockets: a row on each side of the channel, 0.6 in apart.

The Mega lies beside the board, as the Uno does. The pins of its double header
face the right (`faces: 'x'` on a pin), towards the breadboard, so on the table
they have no leads drawn: those would lie on the board.

The Uno's drawing is in every page. The Nano's and the Mega's are modules of their
own (`board-nano.ts`, `board-mega.ts`): the editor and the command line load them
from the start (`every-board.ts`), an embed only for a circuit that has one
(`board-loader.ts`).

## Modules beside the board

A servo, an LCD, a motor and a relay do not plug into a board: they lie by it and
are joined to it by jumpers, as the Uno is. So they are drawn and joined as the
Uno is, with no new idea in the document: a module on the table is an instance
with no placement, and a jumper's end can be in one of its sockets.

- `breadboard/modules.ts` has a `BoardShape` for each kind, so the table, the
  hit test, the jumpers and the 3D model need nothing of their own.
  `holderShape(kind)` is the shape of any part that holds sockets.
- **Size** is the real one, at 20 units a pitch. The schematic's symbols are
  smaller. `face` says where the symbol is on the module and how much it is
  enlarged, and what a run shows (text, dots, the horn) is drawn there by the
  schematic's own code.
- **Sockets** are named by pin, a pitch apart, along the edge nearest the board.
- **Worked by hand:** a keypad, a joystick, an encoder and a motion sensor.
  `schematic/hands.ts` says what controls each has, where they are on its symbol,
  and what its contacts do from what was done to it and when.
  `schematic/tools/grasp.ts` is the one gesture for the drawing, the flat board,
  the 3D board and the inspector: each says only which control is under the
  pointer. A value on a part that is not a control, light or temperature, is a
  knob (`knobOf`).
- **Instruments:** the multimeter, the signal generator and the bench supply have a `casing` in
  place of a circuit board, and 4 mm jacks 19 mm apart in place of a header.
  `table.jacks` has the height and the radius of each one's jacks: a jack is found
  over the whole of its mouth. `dial` is what a setting turns, in both views;
  a supply has several, `knobs`, and `keys` that a setting lights. Its `posts` are
  red and black in both views, and on its symbol.
- **Place:** a row over the board, from its left, in the document's order. The
  Uno stays on the left and batteries below.
- **Mistakes:** a module joins no nets of its own for "what powers this rail".
  Otherwise a rail with only a servo on it would count as powered through the
  servo's signal wire.

No new format version: an older build refuses a jumper in a socket it does not
know, and says so.

## Stage 2: a schematic from a board

The board's connectivity is a netlist; stage 2 draws it as a schematic. The
instances already exist (shared from stage 1); what is generated is their
schematic `x`, `y`, `rotation` and the wires.

- **Layout.** A simple layered placement: the Uno or the supply on the left,
  parts in order of signal flow from the sources, ground at the bottom. Wires
  by the existing router (`routeWire` in `route.ts`). This is the "Auto-arrange
  a netlist into a readable schematic" item in Could, done for the small
  circuits a board holds.
- **Stable.** Generated again on every board edit, keeping the place of every
  part that was already placed, so one more resistor does not throw the whole
  drawing about. (Changed when stage 2 started: generated whole, in the
  board's order, and stored nowhere. See "Stage 2, PR by PR".)
- **Read-only.** The generated schematic was a view, not an editable drawing.
  It is an ordinary one since "Two drawings of one circuit".
- **Checked.** The generated schematic and the lowered board must group the
  document's own instances' pins into the same nets: `pinPartition` over those
  pins only. Ground symbols are left out of that comparison, since the
  lowering adds one for a battery and the layout adds as many as it draws;
  instead, the net holding the reference is checked to be the same net in
  both. A generated schematic that fails either check is a bug, never shown.

Risks:

- **Power and ground.** Ground symbols are safe to scatter: they are only the
  reference. A supply symbol is not: it is a source, and the 5 V net of a
  board is already held by the Uno's regulator or the battery, so a supply
  symbol on it would be a second source across the first. Net labels are
  what the layout uses instead (#126): every label of one name on a sheet is
  one net, so the 5 V net is a label named `5V` on each pin rather than
  wires across the page, which is the hardest part of any auto layout. A
  label named `GND` is on ground, and could stand for the ground symbols
  too. Labels join on their own sheet only, never into or out of a block,
  which a generated schematic does not have. Labels are the layout's, not
  the document's instances, so the check above already leaves them out.
- **Readability.** Generated schematics are seldom good. A small circuit is
  the case where they can be; past twenty or thirty parts the result is shown
  as it comes, and that is a known limitation, not a goal.

## Stage 3: both ways

What follows is the plan as it was first written. What was built is in "Two
drawings of one circuit": connections are carried, not shown missing, because a
person who goes to the other drawing wants the circuit there, and each carry is
proven by the same check as a new board.

Each view keeps its own geometry. What they share is the instances (from stage
1) and, when they agree, the netlist.

- **Parts.** Adding a part in one view adds it to the other, unplaced: on the
  schematic at a free spot, on the board in a tray beside it. Deleting one
  deletes it from both. A change of value is already shared.
- **Connections are not copied; they are shown missing.** The two views'
  `pinPartition`s are compared. A connection one view has and the other does
  not is drawn in the other as a dashed line between the pins (a ratsnest),
  until someone wires it. A connection that must go is marked on the view that
  has it. Making the board match the schematic by itself would mean the editor
  choosing holes and jumpers for people, which is exactly the skill the board
  is there to teach.
- **Which one runs.** The view in front is the one compiled. When the two
  disagree, the banner says so and names the first difference; it never
  silently runs one and draws the other.

Risks:

- **Parts with no footprint.** The symbols of ground and supply, net labels and
  blocks exist only on a schematic. They are listed in the
  board's tray as "not on the board", and a document with one of them in its
  circuit cannot have its views agree. That is honest, and it will annoy.
- **Two sources of truth** is the class of bug this editor has had most of:
  what stays connected when things move (CONTRIBUTING, "A note on the editor").
  The ratsnest keeps it one-way at each moment: nothing is ever rewired
  automatically, so nothing can be rewired wrongly.
- **Undo** must undo a change in both views as one step. History stores whole
  documents, so it does, but the cost of a snapshot grows with the board.

## Two drawings of one circuit

One control over the canvas, **Schematic | Breadboard**, on every sheet, an
empty one too (`ViewSwitch.svelte`; the key is S). One press goes and one comes
back, and both are edited as any drawing. The one in view is
`app.schematic` with `app.breadboard`; the other is kept beside it
(`AppState.kept`) as it was left.

**Nothing edited, nothing done.** What is kept says which text of the drawing in
view it is the same circuit as. While that is unchanged, going swaps the two.

**An edit is carried when the other is gone to** (`breadboard/pair.ts`), never
before. `translate` says what each part of the schematic is on a board and what
its pins are joined to, as when a board is made; told what the board has
(`Known`), it keeps the gates in their packages, the names and what the
schematic does not say. Then:

- to the board (`boardFollows`): names and values by part, probes by net;
- to the schematic (`sheetFollows`): the same the other way, a battery to all the
  supply symbols it stands for, a generator to its source, a changeover switch to
  its toggle. A part in a block that is placed twice gets a block of its own.

Where the two have other parts or connections, the drawing is mended first:

- the board (`mend-board.ts`): a part that is gone is lifted with the jumpers that
  were for it, a jumper between what is now apart is pulled, and the placer of a
  new board is started on the board as it stands (`PlaceInput.onto`). When a strip
  is full, the part that is easiest to move makes room;
- the schematic (`mend-sheet.ts`): the wires are cut at their joints, each piece
  has the net of the pins it leads to, and a piece between two nets goes. Then
  `placeIn` (`schematic/place-in.ts`) puts each new part in free room by what it is
  joined to, and joins it with a symbol of ground or of the supply, a wire of the
  editor's router, or a name where no clean wire goes. A gate says less than its
  chip: where the board has the chip joined in a way the gate cannot say, the chip
  takes its place.

Each result is checked by `boardMismatch`, the check of a new board. Where it
fails, or where half of the schematic would be drawn another way, the other
drawing is made again whole. If somebody had arranged it, that is said and is a
step of undo.

**Twins** (`breadboard/twins.ts`) are what ties them: parts that are one on both
have one id, and a part of the board that stands for something else lists it.

**Undo.** Going is no step. An entry of the history is the drawing in view and
the one kept, so undoing an edit made on the other side goes there.

**A run** starts again on the drawing gone to, if it was going: a battery has
1.5 Ω inside and a supply symbol none, so the two are not the same netlist. What
is plotted, the math channels, XY, the knobs of each trace, the swept source
and the selection go along by pin; what has nothing to stand for it there is
kept for the way back.

**When it cannot go**, the drawing stays in view and the notice names the part.

## A board from a schematic

The board takes the drawing's parts with their names and values, so a sketch,
a colour or a set fault goes with them.

**All of the circuit or none of it.** A board with a part missing is a wrong
circuit, so a part with no way across is named and nothing changes.

| In the drawing | On the board |
|---|---|
| A part with a footprint, or an Uno, a module, an instrument | itself |
| Ground, net labels, ports | connections |
| A probe, a net label | a probe clipped onto a hole of its net, with its name |
| A supply symbol, or a DC voltage source | a battery of that voltage, one for each net; a negative one is turned round |
| A 5 V or 3.3 V supply beside an Arduino | the Arduino's pin |
| A sine or pulse source the generator can give exactly | the signal generator |
| A logic clock | the signal generator, a square wave between the two levels of the logic family, at its frequency and duty, its first rise when the clock's is |
| A logic toggle | a changeover switch, its common on the net and its throws on the supply and 0 V rails, on the side of the toggle's level |
| Gates, NOT, buffer, tri-state, D flip-flop | 74xx and 4000-series chips, several to a package, powered from the rails, spare inputs tied off |
| A boxed block | its parts, named `B1.R1` |
| What none of these can give: another waveform or a level past the generator's, an op-amp, a controlled source, a subcircuit | itself, on a carrier |
| Anything else with no footprint | refused, by kind with the names after it, until it has one |

A kind goes across by itself once `footprintOf` gives it a footprint: the
placer (`breadboard/place.ts`) reads only shapes.

**More than one board.** When one is not enough, the next is clipped under it,
up to four. A part never lies across two, and each board's rails are jumpered
from the one before, since clipping joins nothing. With no room on four, the
message says how many parts are over.

**The nets are checked before the board is shown** (`boardMismatch`): the
board is lowered as a run lowers it, and its nets must be one to one with the
drawing's, with every part's kind, name and parameters the same. A difference
refuses the whole board. What the check cannot see is a translation that is
wrong in itself, a gate given the wrong chip, which the tests cover by running
both.

**What differs in a run.** A battery has 1.5 Ω inside and the generator 50 Ω,
where a drawing's sources are ideal, and a board's 0 V is an Arduino's GND or
the minus of the first battery or source: a circuit with only a negative source has its
0 V moved, and the message says so.

**Layout.** Power on the rails along the bottom, every other net in column
strips. Parts go in along the signal from left to right, each where it costs
least: a leg in a strip its net already has costs nothing, a jumper by its
length, a body or a wire in another's way most. A wire over a part that is
operated or read (switch, button, potentiometer, trimmer, LED, lamp, display,
light sensor, infrared receiver) costs four times one over another body, and
passing close to it costs too, since an arch leans over what is beside it. A
circuit that fits one board with twelve columns or more to spare is placed
again with room between its parts. It is a function of the drawing, so the same
drawing gives the same board.

**A large drawing.** Placing is a generator that stops before each part.
`boardFromSchematic` runs it through at once, for the command line and the
tests; the app steps it, showing "Making the breadboard…" and letting the page
paint, and drops the board if the drawing changed meanwhile.

## Boards clipped together

A document holds any number of boards, each at its own place on the table. The
app puts them as real ones go: flush, on a long side or a short one, on one
lattice, so a hole of one lines up with the holes of the next
(`breadboard/clip.ts`). A board is 66 pitches by 20, and that is the step.

**Clipping joins nothing.** The rails and strips of each board are its own, as
on a bench, and a jumper goes from any hole to any hole. A rail of a second
board that nothing feeds is a mistake the board shows, named by its board.

A board is added by the "+" at the right and at the bottom of the group, or
from the menu; moved by its number to the nearest free side, with what is
plugged in it; and removed with what is plugged in it, said in the message.
Legs and jumper ends are named by board and hole, so a move changes none of
them; a jumper between two boards whose places change against each other is
given a new path. A part with legs on two boards holds both where they are:
a move or a removal that would part them is refused, and names it.

The group stays one. When a board is taken from between others, by removing or
moving it, those left apart slide to the nearest side of the largest group, with
what is in them; a jumper to a board that stayed loses its corners. Boards a
file has apart are left as they are.

What lies beside (the Uno, modules, instruments, batteries) is laid out about
the whole group. Sockets stay level with the northmost board, so a board added
below or to the right moves none of them.

The command line and the MCP server name a hole of the second board `2/c12`;
naming one adds the board.

## Probes

A probe is clipped onto a hole, beside whatever is in it, or onto a leg's hole.
It joins nothing and takes no room: parts and jumpers go where they would
without it. A probe on a leg's hole goes with that leg when the part is moved,
turned or bent; one elsewhere in the strip stays. A move that would put two
probes in one hole is refused.
Its name names the net, so its trace has that name, and with Trace off it names
the net and plots nothing. It can be clipped on during a run. Its flag stands
between two rows of holes, and flags that would cover each other are stacked.

## Stage 1, PR by PR

Each step is one pull request, usable or at least testable on its own. Tests
go in the private suite (`tests/`); this says what kind each step needs, not
what they are.

1. **Board geometry, footprints and lowering. No UI.**
   `web/src/lib/breadboard/`: the 830 board (holes, names, strips,
   rails), the footprints of the first part set and the Uno's sockets, and
   `lowerBreadboard` returning the schematic, the ties and `holeNet`.
   `compileSchematic` accepts outside ties, and `buildConnectivity` indexes
   tie ends; the lowering adds the battery's ground.
   *Tests:* unit tests in Node. 830 holes, 126 strips of five, four rails of
   fifty; `c12` and `e12` one net, `e12` and `f12` not;
   every hole has a net in `holeNet`, empty strips included. A battery
   board compiles with no "No ground" error, and a battery on a schematic
   still gets it. Two jumpers into two GND sockets are both accepted. A board with a battery, a resistor and an LED lowers to the same
   `pinPartition` as the same circuit drawn as a schematic, and its solved
   current through the engine (wasm) matches hand analysis,
   (V - Vf) / R. The push button's pairs join their strips. The Uno's Blink on
   a board gives the same pin 13 waveform as the Blink example.
2. **Document format 3, and the app holding a breadboard.**
   `breadboard` in `RepathDocument`, `migrate_v2_to_v3`, the app compiling
   from the board when there is one, undo and the draft covering it.
   *Tests:* format tests: every v2 fixture reads as before; a v3 document with
   a board round trips through file, link and draft; a document newer than 3
   is refused. State tests: undo and redo of a placement; a rename in the
   inspector is a rename on the board.
3. **The board drawn, and the run shown on it. Read-only.**
   The canvas component with its layers, a breadboard example opened from the
   examples list, strips tinted, LEDs lit, hover lighting a net.
   *Tests:* drawing tests against a recording painter (holes drawn, LED glow
   from a given current); hit tests in Node (the hole under a point, the net
   lit on hover); a browser check that opens the example, runs it and reads
   the lit LED through the dev handle.
4. **Editing.** Place, move, bend, rotate, jumper, delete, operate, touch,
   trace steps.
   *Tests:* tool tests with synthetic pointers, as the schematic's tools have:
   a placed part's legs are in the holes it was dropped over; a move keeps a
   rigid footprint; a leg cannot be bent past its span; a second leg in a hole
   is refused with the reason; a replayed trace rebuilds the same board.
   Browser checks of the gestures at the three widths, touch included.
5. **Mistakes on the board.** The checks in the table above, failures and
   floating nets mapped onto strips, the issues box entries.
   *Tests:* one fixture per mistake that must be reported, and every
   breadboard example that must report nothing; a failed solve on a board
   marks the strips of the nets it names.
6. **Examples, changelog, limitations.** LED and resistor on a battery; Uno
   Blink on a board; a button with a pull-down read by the Uno; a pot into A0.
   CHANGELOG entry; BACKLOG rows for what is left out (no current dots, no DIP,
   rail holes on the lattice).
   *Tests:* the browser check that opens and runs every example covers them;
   each one's partition against the matching schematic example where there
   is one.

Steps 1 and 2 hold the decisions that are hard to change later (the model,
the names, the format), so they are where review is worth most.

## Stage 2, PR by PR

Written when stage 2 started, after "Net names that join" (#126). Where it
differs from the section above, this is what was decided; the decisions are
listed at the end of it, under "Decided for stage 2". The read-only view and its
"Open as schematic" are gone since: see "Two drawings of one circuit". How the
schematic is laid out and checked is as here.

### How it is seen

A document with a board gets a switch over the canvas: **Board** and
**Schematic**. The board is what opens, as now. The switch is a way of looking,
not part of the document: it is not saved, not undone, and a document opens on
its board.

The schematic is **read-only**. A part can be selected, which selects it in the
inspector as on the board, and the inspector edits it there; during a run a
button is pressed and a knob turned on the schematic as on the board, and a
net lit on hover. Nothing can be moved, wired, placed or deleted on it: while
it is shown the palette is off, the inspector has no Rotate or Delete, the
command list leaves those edits out, and a note at its foot says to edit on
the board. That is the design's "a view, not an
editable drawing", and it is what keeps one source of truth: every change is
made on the board.

**The run is the board's.** What is compiled and run does not change with the
view: it is the board, as in stage 1. The schematic is drawn from the same
`CompileResult`, mapped through its pins the way the board is mapped through
`holeNet`: each net of the drawing is the board's net that holds the same
pins, which the check below makes one to one. So switching views mid-run
changes nothing but the picture, the scope keeps its traces, and an LED that
blinks on the board blinks in the drawing. Compiling the drawing instead
would have been simpler and would restart the run on every switch, with the
scope's traces renamed after the labels.

### The layout

`generateSchematic` (`breadboard/schematic.ts`) draws the board's netlist the
way a person draws a small circuit by hand. It routes nothing: every wire is a
straight line put down on purpose, so no wire can run through a part.

- **Sources on the left.** The Uno, as its own schematic symbol, then any
  battery, upright with + at the top.
- **The Uno's connections are labels.** Each header pin in use gets a label
  named after the pin (`D13`, `A0`, `5V`), on a short lead, and so does the
  place in the circuit it joins. Drawn as wires, every connection would have
  to find its way round a symbol 500 units wide, and they cross. The leads
  step out further from right to left along each header, so no label sits on
  its neighbour's lead. Of pins that are one copper, like the three GND, only
  the one a jumper is in is marked.
- **Supplies are labels, ground is ground symbols.** The 5 V net is a `5V`
  label on each pin it reaches; a battery's + is named after its voltage, `9V`.
  Never a supply symbol: the Uno or the battery already holds that net, and a
  supply symbol would be a second source across it. A ground symbol is only the
  reference, so one goes under every pin on 0 V.
- **Rows, left to right.** The rest is drawn in rows, each along one
  horizontal line, in the order the signal goes. A part between two signal
  nets sits on the line. A part from a signal net to a supply stands on it,
  the supply's label above; a part to ground hangs below it, a ground symbol
  under it. So a pull-down reads as it is drawn in any textbook: `5V`, the
  button, the junction where `D2` comes in, the resistor, ground. A
  potentiometer between a supply and ground stands beside the line with its
  wiper on it.
- **What the line cannot carry is joined by name.** A second branch from one
  net starts a row of its own with a label of that net's name, and so does a
  connection back to a net already drawn. Names the layout makes up are `N1`,
  `N2`, never a name the document's own parts join by.
- **In the board's order.** Rows, and parts along a row, are taken left to
  right as they sit on the board, so the drawing reads in the order the board
  was built, and the same board always gives the same drawing.
- **Beside the Uno**, the rows stand level with its middle.

**Made again, whole, every time; stored nowhere.** The section above wanted
each part kept where it was as the board changes. That needs the drawing's
places stored, in the instances' `x` and `y` that a board document leaves
unused, and patched on each board edit: a second geometry to keep in step
with the first, in every undo and every old document, for a drawing nobody can
edit. Generated from the board alone, the drawing cannot be stale, an old
document needs nothing, and nothing changes in the format. Stability comes from
the layout itself: rows follow the board's own order, so a part added at the
right of the board goes at the end, and one added in the middle moves only the
parts after it in its row. Kept places come back if stage 3 makes the drawing
editable, where they are a person's work and have to be kept.

### Checked against the board

On the document's own pins, as the section above says: `circuitPartition`
groups the document's instances' pins by net, with every net on 0 V as one
group marked so, for the board's connectivity and the drawing's. They must be
equal. Ground symbols are not joined into one net by the connectivity, only by
the netlist, so the 0 V group is how "the same net holds the reference in
both" is checked; the ground the lowering adds for a battery, and the labels
and ground symbols the layout adds, are left out as they are not the
document's. `generatedMismatch` returns why they differ, and a drawing that
fails is not shown: the view says it could not be drawn, and that is a bug.

### Steps

1. **The layout and the check. No UI.** `generateSchematic`,
   `circuitPartition`, `generatedMismatch`, and this plan.
   *Tests:* each of the four examples drawn puts the document's pins on the
   board's nets and the same ones on 0 V; draws its supplies as labels and no
   supply symbol; its labels and ground symbols are the ones a person would
   draw (`5V` on the Uno and on S1, `D2` and `D13` at both ends, a ground under
   the Uno's GND only); compiles on its own with no error or warning; and runs
   the LED at the board's current, which is hand analysis's. The document is
   not changed, its parts are the same but for their place, and the drawing
   is the same every time. Four hundred boards built at random, Uno or
   battery, legs in the air, both legs in one strip, jumpers to sockets, all
   pass the same check, with no symbol on another, no wire through a symbol
   and every point on the grid. A drawing with a wire taken away, or a ground
   symbol, is caught.
2. **The view.** The Board and Schematic switch, the read-only schematic with
   the run mapped onto it, selection shared with the inspector, operating
   parts during a run, hover. CHANGELOG entry.
   *Tests:* the map from the drawing's nets to the board's is one to one and
   gives every net's voltage as on the board; a selection made on one view is
   the selection on the other; nothing on the schematic view edits the
   document; the switch is not in the document or in undo. A browser check
   that opens each board example, switches to the schematic while it runs,
   finds it drawn and the run going on, and switches back.
3. **Open as schematic.** Copies the drawing into a new, ordinary schematic
   document, as one step that can be undone: the labels and ground symbols
   become its own parts, the board is gone. BACKLOG: stage 2 ticked, with what
   is left.
   *Tests:* the copy has no board, keeps every part with its name and values,
   compiles to the same partition with no error and runs the LED at the
   board's current; undo returns to the board and redo to the copy; it is an
   ordinary drawing, edited as any; it replays from the trace; with no board
   or during a run it is refused and changes nothing. A browser check opens
   an example as a schematic and goes back with Ctrl+Z.

### Decided for stage 2

1. **A switch, Board and Schematic, not two panes.** The canvas is the one
   thing on a phone's screen; side by side has no room there.
2. **Read-only.** Every change is made on the board, until stage 3.
3. **The board is what runs**, and the drawing is mapped onto its results, so
   a switch never restarts a run.
4. **Generated whole, stored nowhere**, in place of "keeping the place of every
   part": no format change, nothing to go stale. Order follows the board.
5. **Labels for the Uno's pins and for supplies, ground symbols for 0 V**, and
   only straight wires, along rows.

## Decisions

The maintainer's answers to the questions this design first left open.

1. **Shared instances.** A breadboard document keeps its parts in
   `schematic.instances`. Their schematic positions mean nothing until
   stage 2.
2. **Format 3 for every document.** Every saved document is written as
   format 3, with a board or not; `migrate_v2_to_v3` is the identity. A
   stale tab refuses a new link even when it has no board, as with format 2.
3. **Power without an Uno** is the battery with flying leads in stage 1. The
   plug-in breadboard power module (5 V and 3.3 V onto the rails) comes later.
4. **No split rails and no 400-hole board** in stage 1. Both come later.
5. **"Net names that join" comes before stage 2**, since it is what makes a
   generated schematic readable. Done in #126, as net labels; see "Power and
   ground" under stage 2.
6. **No scope probes on the board** in stage 1. They came later: see "Probes"
   below.
