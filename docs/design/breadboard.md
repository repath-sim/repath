# Circuits on a breadboard

**Status: stage 1 is done** (#120 to #125, the six steps under "Stage 1, PR
by PR"). Stages 2 and 3 are not started; what is left is in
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
- Later: a schematic generated from a board, then both views kept in step.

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
  Ideal sources, gate symbols, blocks and imported subcircuits have no physical
  shape and stay on the schematic.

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
| Arduino Uno | `ic:ArduinoUno` | none: it holds sockets, see below | Off the board |

Jumpers are not parts; see below.

A resistor's colour bands are worked out from its resistance and tolerance.
Reading bands is half of what a beginner has to learn, and a band that changes
when the value does teaches it.

DIP chips come after stage 1. Their footprint follows from `ChipDef.layout` and
the leg count (legs down one side in e, up the other in f), so every chip in
the catalog gets one at once; that is why it is worth waiting for, not worth
squeezing in.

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
the first one placed is the reference. A battery whose minus net is joined to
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

Every edit is a trace step with hole names (`plug R1 c12 c16`,
`jumper top+3 c10 red`), so a breadboard problem can be reported and replayed
like a schematic one.

## Showing the run

From the same `FlowFrame` and `CompileResult`, mapped through `holeNet`:

- **Voltage.** A strip's holes are tinted with `voltageColour` for its net. A
  jumper keeps the colour its insulation was given, since red for + is
  information the builder chose; its reading is on hover.
- **LEDs** glow from `instanceCurrent` with `brightness`, and a burned-out LED
  is drawn dark and cracked, from `findBurnouts`. An LED with no resistor across
  the Uno's 5 V burns, as it does on the bench.
- **The Uno's L and ON LEDs** light from its `lights`, as now.
- **Buttons** are drawn pressed while held, pots with their wiper turned.
- **Current dots** are not drawn in stage 1. `prepareFlow` spreads currents
  along wire segments; on a board the conductors are strips and jumpers, and
  that is a spanning tree over a different graph. It can come later without
  touching the model.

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

The Nano, which plugs into a board like a DIP, is a later footprint; it is not
needed to show the Uno lesson.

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
  drawing about.
- **Read-only.** The generated schematic is a view, not an editable drawing.
  "Open as schematic" copies it into a new, ordinary schematic document.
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

- **Parts with no footprint.** Probes, ideal sources, clocks, gate symbols,
  blocks and subcircuits exist only on a schematic. They are listed in the
  board's tray as "not on the board", and a document with one of them in its
  circuit cannot have its views agree. That is honest, and it will annoy.
- **Two sources of truth** is the class of bug this editor has had most of:
  what stays connected when things move (CONTRIBUTING, "A note on the editor").
  The ratsnest keeps it one-way at each moment: nothing is ever rewired
  automatically, so nothing can be rewired wrongly.
- **Undo** must undo a change in both views as one step. History stores whole
  documents, so it does, but the cost of a snapshot grows with the board.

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
6. **No scope probes on the board** in stage 1. Traces stay named after nets
   until a probe can clip on a hole, later.
