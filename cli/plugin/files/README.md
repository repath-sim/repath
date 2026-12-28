# repath

[repath](https://repath-lake.vercel.app) is a circuit simulator. With this plugin, Claude can make a circuit from your description, check it, simulate and measure it, and give you a link or a small page that opens it in the app, or an SVG of the schematic or breadboard.

The link or page opens repath-lake.vercel.app, so it needs the internet. Nothing runs until you press Run. While it runs, click a switch to flip it, and press and hold a push-button to work it.

## Install

In Claude Code:

```
/plugin marketplace add https://github.com/repath-sim/repath-plugin.git
/plugin install repath@repath
```

## Try

- "Design a low-pass filter with its corner at 1 kHz, simulate it and give me the link."
- "Wire an LED to a 9 V battery on a breadboard with a safe resistor, and draw it as an SVG."
- "Here is my voltage divider: 5.7k over 3.3k from 9 V. What is the output with 5 % resistors, worst case?"
- "Make a 555 that blinks an LED about twice a second, and check the frequency in a simulation."

## What is in it

- A skill, which runs the program in `skills/repath/scripts`.
- An MCP server, the same program, over stdin and stdout. It serves the circuit files of the project folder. It runs where Claude runs local servers: Claude Code, and Cowork on your computer.

It needs Node.js 18 or later. The MCP server needs `node` on your `PATH`.

## What it cannot do

- It has no Arduino compiler. It runs a compiled HEX file. A sketch goes into the circuit as text: open the circuit, click the Arduino, press Compile, then Run.
- It makes SVG pictures, not PNG, and Claude cannot look at the picture.
- It simulates a model of each part. Check anything that matters against a datasheet and a real circuit.

## What it runs, sends and keeps

It runs `node` on one program, `repath.mjs`, which loads the simulation engine, `repath_bg.wasm`. It reads and writes `.repath` files, and writes the pictures you ask for, in your folder. It makes no network request and collects nothing. See [PRIVACY.md](PRIVACY.md).

## Source and support

The source, the engine in Rust included, is at [github.com/repath-sim/repath](https://github.com/repath-sim/repath). This folder is built from it by `npm run plugin` in `cli/`. Report a problem or ask a question in the [issues](https://github.com/repath-sim/repath/issues).

MIT licence. The licences of the code bundled with it are in `THIRD-PARTY-LICENSES.txt`.
