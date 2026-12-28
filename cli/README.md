# repath without a browser

The catalog, checks, engine and drawing of the repath app, as one program: a
command line, and an [MCP](https://modelcontextprotocol.io) server for AI agents.
How it is made, and why: [docs/design/agents.md](../docs/design/agents.md).

## Build it

It is run from a checkout for now. Node 22 or later.

```sh
# The engine, once, and again after a change in crates/. Needs Rust and wasm-pack.
cd web && npm ci && npm run wasm
# The Arduino compiler, once. Leave it out if you need no sketches.
npm run avr

cd ../cli && npm ci && npm run build
```

`node dist/repath.mjs --help` lists the commands. `draw` writes a PNG, or an SVG where the name ends
in `.svg`, which needs no native package. `link` prints the share link of a circuit, or writes a
small page that opens it, for a link too long to copy by hand. A link opens the circuit in
repath-lake.vercel.app, so it needs the internet, and nothing runs until Run is pressed; while it runs, a
click flips a switch, and you press and hold a push-button. `tools` and `call` run the tools of the
MCP server from a shell, for an agent with no MCP client; a tool's name alone does the same as `call`.

## The plugin for Claude

```sh
# It builds the engine itself, with the Rust of ci.yml. The result is in dist/plugin.
npm run plugin
```

The folder holds a skill, the program and the engine, an MCP server entry, the licences, a
privacy text and a marketplace file, so that a repository of it installs with two commands. It needs Node.js 18 or later, no install and no network. It has no Arduino compiler and
no canvas, so pictures are SVG, and a sketch is kept in the circuit as text for the app to compile. It is built from this checkout
and never committed. `claude --plugin-dir dist/plugin` loads it for one session of Claude Code.
The sources of its own texts are in `plugin/files/`.

Nothing in the folder says who built it. The engine is built by `web/scripts/wasm.mjs`, which
rewrites the paths Rust leaves in a binary, and the build then reads every file for a home folder,
your login name and email addresses. When it finds one, it deletes the folder and fails.

## Connect an agent

The client starts the program and talks to it over stdin and stdout. Two things
are yours to fill in, both as **absolute paths**: where `repath.mjs` is, and one
folder for the circuits, which has to exist. repath reads and writes `.repath`
files in that folder and nowhere else.

In JSON, `\` is written `\\`. On Windows `/` works too: `C:/Users/me/circuits`.

### Claude Code

```sh
claude mcp add --scope user repath -- node /path/to/repath/cli/dist/repath.mjs mcp --dir /path/to/circuits
```

`--scope user` is for all your projects. Without it, it is for the one you are in.
`claude mcp list` says if it connects, and `/mcp` inside a session shows its
tools. `claude mcp remove repath` takes it out.
([documentation](https://code.claude.com/docs/en/mcp))

### Claude Desktop

Settings, Developer, Edit Config opens `claude_desktop_config.json`. Add:

```json
{
  "mcpServers": {
    "repath": {
      "command": "node",
      "args": ["/path/to/repath/cli/dist/repath.mjs", "mcp", "--dir", "/path/to/circuits"]
    }
  }
}
```

Quit Claude Desktop and start it again. The tools are under **+**, Connectors. If they
are not, read `mcp-server-repath.log` in `~/Library/Logs/Claude` or
`%APPDATA%\Claude\logs`.
([documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers))

### Cursor

`~/.cursor/mcp.json` for all projects, or `.cursor/mcp.json` in one:

```json
{
  "mcpServers": {
    "repath": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/repath/cli/dist/repath.mjs", "mcp", "--dir", "/path/to/circuits"]
    }
  }
}
```

The log is in the Output panel, under MCP Logs.
([documentation](https://cursor.com/docs/mcp))

### VS Code

`.mcp.json` in the root of the workspace, or `~/.copilot/mcp-config.json` for all of
them, with the same JSON as for Cursor. **MCP: List Servers** in the Command Palette
starts it and shows its output.

A VS Code that does not read those has `.vscode/mcp.json`. There the outer key is
`servers` and not `mcpServers`.
([documentation](https://code.visualstudio.com/docs/agents/reference/mcp-configuration))

### Any other client

The command is `node`, with the arguments `<repath.mjs> mcp --dir <folder>`, over
stdio. There is no HTTP, and no option for it.

## When it does not work

- **It does not start.** Run the same command in a terminal. It should say
  `repath: serving the circuits in …` and wait. Ctrl+C ends it. A client that is
  not started from a terminal may not find `node`: give its full path.
- **`no_compiler`.** Run `npm run avr` in `web/`.
- **The first sketch is slow.** The first one ever builds the Arduino core, and
  takes up to a minute or so. That is kept in your user's cache folder, and later
  sessions load it. `--warm` after `mcp` builds it when the server starts.
- **`still_compiling`.** Nothing is wrong. The same call again gets the result.
