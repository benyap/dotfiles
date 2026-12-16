import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { folderLabel, formatTokens, renderFooter, sanitize, summarizeUsage } from "../packages/ai/.pi/agent/extensions/friendly-ui/footer.ts";

const strip = text => text.replace(/\x1b\[[0-9;]*m/g, "");
// Unit tests inject width helpers. The optional host test uses Pi's real helpers.
const tools = {
  visibleWidth: text => [...strip(text)].reduce((sum, char) => sum + (/\p{Mark}/u.test(char) ? 0 : /[\u3000-\u9fff]/u.test(char) ? 2 : 1), 0),
  truncateToWidth(text, width, ellipsis = "…") {
    if (this.visibleWidth(text) <= width) return text;
    if (width <= 0) return "";
    let result = "";
    for (const char of strip(text)) {
      if (this.visibleWidth(result + char + ellipsis) > width) break;
      result += char;
    }
    return result + ellipsis;
  },
};
// Production destructures helpers, so test helpers must not depend on `this`.
const widths = { visibleWidth: tools.visibleWidth, truncateToWidth: tools.truncateToWidth.bind(tools) };
const theme = { fg: (role, text) => `\x1b[${role === "error" ? 31 : role === "warning" ? 33 : role === "accent" ? 34 : 37}m${text}\x1b[0m` };
const usage = (input = 3, output = 13, cacheRead = 0, cacheWrite = 6200, cost = 0.016) => ({ input, output, cacheRead, cacheWrite, cost: { total: cost } });
const assistant = value => ({ type: "message", message: { role: "assistant", usage: value } });
const state = (extra = {}) => ({
  folder: ".dotfiles", branch: "main",
  contextPercent: 0.6, contextWindow: 1_100_000, autoCompact: true,
  usage: summarizeUsage([assistant(usage())]), statuses: [], ...extra,
});

test("compact token formatting and portable folder labels", () => {
  assert.deepEqual([3, 6200, 25000, 1100000].map(formatTokens), ["3", "6.2k", "25k", "1.1M"]);
  assert.equal(folderLabel("/home/user", "/home/user"), "~");
  assert.equal(folderLabel("/tmp/project/", "/home/user"), "project");
  assert.equal(sanitize("hello\n\x1b[31mworld\t"), "hello [31mworld");
});

test("totals include all usage-bearing entries but cache hit uses only latest assistant", () => {
  const result = summarizeUsage([
    assistant(usage()),
    { type: "usage", usage: usage(1, 2, 3, 4, 0.1) },
    { type: "compaction", usage: usage(1, 2, 3, 4, 0.1) },
    { type: "branch_summary", usage: usage(1, 2, 3, 4, 0.1) },
    { type: "message", message: { role: "toolResult", usage: usage(1, 2, 3, 4, 0.1) } },
    { type: "message", message: { role: "toolResult" } },
    assistant(usage(20, 10, 80, 0, 0.1)),
  ]);
  assert.deepEqual({ ...result, cost: Number(result.cost.toFixed(3)) }, { input: 27, output: 31, cacheRead: 92, cacheWrite: 6216, cost: 0.516, cacheHit: 80 });
  assert.equal(summarizeUsage([assistant(usage(0, 0, 0, 0, 0))]).cacheHit, undefined);
});

test("two-column footer labels every metric and keeps misses neutral", () => {
  const lines = renderFooter(state(), 140, theme, widths);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], "", "unshaded spacing separates input from footer");
  const output = strip(lines.join("\n"));
  for (const value of [".dotfiles", "main", "Context 0.6% / 1.1M", "Auto compact", "Cost $0.016", "Tokens: in 3", "out 13", "Cache: read 0", "write 6.2k", "hit 0.0%"])
    assert.ok(output.includes(value), value);
  assert.ok(!lines.join("").includes("\x1b[31m"));
  assert.ok(strip(lines[1]).indexOf("Tokens:") > 65);
  assert.ok(strip(lines[2]).indexOf("Cache:") > 90);
  assert.ok(strip(lines[1]).includes("Cost $0.016 · Tokens: in 3 · out 13"));
  assert.ok(strip(lines[2]).startsWith("Context"));
  assert.ok(!strip(lines[2]).includes("Cost"));
  assert.ok(strip(lines[2]).trimEnd().endsWith("hit 0.0%"));
  assert.ok(!strip(lines[1]).includes("read"));
  assert.ok(!strip(lines[2]).includes("Tokens:"));
  assert.ok(lines.slice(1).every(line => strip(line).endsWith(" ")), "footer reserves the right margin");
  assert.ok(output.includes(" • Auto compact"));
  assert.ok(!output.includes("gpt-6.1-sol"));
  for (const width of [80, 100, 140]) {
    const rendered = strip(renderFooter(state(), width, theme, widths).join("\n"));
    for (const value of ["Context 0.6% / 1.1M", "Auto compact", "write 6.2k", "Cost $0.016"])
      assert.ok(rendered.includes(value), `${width}: ${value}`);
  }
});

test("context colors, unknown usage, and compaction off",  () => {
  assert.ok(renderFooter(state({ contextPercent: 75 }), 140, theme, widths)[2].includes("\x1b[33m"));
  assert.ok(renderFooter(state({ contextPercent: 95 }), 140, theme, widths)[2].includes("\x1b[31m"));
  const text = strip(renderFooter(state({ contextPercent: null, autoCompact: false, usage: summarizeUsage([]) }), 140, theme, widths).join("\n"));
  assert.ok(text.includes("Context ? / 1.1M"));
  assert.ok(text.includes("Auto compact off"));
  assert.ok(text.includes("hit ?"));
});

test("narrow widths and wide characters never overflow", () => {
  for (const width of [0, 1, 8, 20, 40, 60, 80, 100, 140]) {
    const lines = renderFooter(state({ folder: "界界é".repeat(30), sessionName: "long session".repeat(10) }), width, theme, widths);
    for (const line of lines) assert.ok(widths.visibleWidth(line) <= width, `${width}: ${strip(line)}`);
  }
  const text = strip(renderFooter(state(), 60, theme, widths).join("\n"));
  assert.ok(text.includes("write 6.2k"));
  assert.ok(text.includes("hit 0.0%"));
  assert.ok(!text.includes("azure/"));
});

test("existing extension statuses retain colors and wrap", () => {
  const statuses = [theme.fg("warning", "Pending review"), "Another status\nsecond line"];
  const lines = renderFooter(state({ statuses }), 40, theme, widths);
  assert.ok(lines.some(line => line.includes("\x1b[33m")));
  assert.ok(strip(lines.join("\n")).includes("Another status second line"));
  assert.ok(lines.every(line => !line.includes("\n")));
});

test("optional real Pi loader, lifecycle, and ANSI width integration", { skip: !process.env.PI_UI_TEST_HOST }, async () => {
  const require = createRequire(join(process.env.PI_UI_TEST_HOST, "package.json"));
  const loader = await import(pathToFileURL(join(process.env.PI_UI_TEST_HOST, "dist/core/extensions/loader.js")));
  const extensionPath = new URL("../packages/ai/.pi/agent/extensions/friendly-ui/index.ts", import.meta.url).pathname;
  const loaded = await loader.loadExtensions([extensionPath], process.cwd());
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.extensions.length, 1);
  assert.ok(loaded.extensions[0].handlers.has("session_start"));
  const { createJiti } = require("jiti");
  const tui = await import(pathToFileURL(require.resolve("@earendil-works/pi-tui")));
  const jiti = createJiti(import.meta.url, { alias: {
    "@earendil-works/pi-tui": require.resolve("@earendil-works/pi-tui"),
    "@earendil-works/pi-coding-agent": join(process.env.PI_UI_TEST_HOST, "dist/index.js"),
  } });
  const extension = await jiti.import(new URL("../packages/ai/.pi/agent/extensions/friendly-ui/index.ts", import.meta.url).pathname, { default: true });
  const api = await import(pathToFileURL(join(process.env.PI_UI_TEST_HOST, "dist/modes/interactive/theme/theme.js")));
  const handlers = new Map();
  const registeredCommands = new Map();
  let factory, editorFactory, expanded, disposed = 0, requests = 0, scans = 0, branchChange;
  const entries = [assistant(usage())];
  let leaf = "one";
  extension({ on: (name, handler) => handlers.set(name, handler),
    registerCommand: (name, command) => registeredCommands.set(name, command),
    getThinkingLevel: () => "medium", getSettings: () => ({ compaction: { enabled: false } }) });
  assert.equal(registeredCommands.get("exit").description, "Quit Pi cleanly");
  let shutdowns = 0;
  await registeredCommands.get("exit").handler("", { shutdown: () => shutdowns++ });
  assert.equal(shutdowns, 1, "/exit requests graceful shutdown without UI dependencies");
  const ctx = { mode: "tui", cwd: "/home/test/project", model: { id: "model", provider: "test", reasoning: true, contextWindow: 100000 },
    getContextUsage: () => ({ percent: null, contextWindow: 100000 }),
    sessionManager: { getLeafId: () => leaf, getEntries: () => { scans++; return entries; }, getSessionName: () => "Session" },
    ui: { setToolsExpanded: value => expanded = value, setFooter: value => factory = value,
      theme: api.getThemeByName("dark"),
      getEditorComponent: () => undefined, setEditorComponent: value => editorFactory = value } };
  handlers.get("session_start")({}, { ...ctx, mode: "print" });
  assert.equal(factory, undefined);
  handlers.get("session_start")({}, ctx);
  assert.equal(expanded, false);
  const component = factory({ requestRender: () => requests++ }, theme, {
    onBranchChange: callback => { branchChange = callback; return () => disposed++; },
    getGitBranch: () => "main", getExtensionStatuses: () => new Map([["b", "B status"], ["a", "A status"]]),
  });
  for (const width of [1, 5, 20, 40, 80, 140]) {
    for (const line of component.render(width)) assert.ok(tui.visibleWidth(line) <= width);
  }
  assert.equal(scans, 1);
  entries.push({ type: "usage", usage: usage(1, 2, 0, 0, 0.1) });
  leaf = "two";
  let rendered = strip(component.render(140).join("\n"));
  assert.equal(scans, 2);
  assert.ok(rendered.includes("Cost $0.116"));
  assert.ok(rendered.includes("Auto compact off"));
  assert.ok(rendered.indexOf("A status") < rendered.indexOf("B status"));
  component.invalidate();
  branchChange();
  assert.equal(requests, 1);
  component.dispose();
  assert.equal(disposed, 1);

  const editorTheme = { borderColor: text => theme.fg("accent", text), selectList: {
    selectedPrefix: text => text, selectedText: text => text, description: text => text,
    scrollInfo: text => text, noMatch: text => text,
  } };
  const terminal = { rows: 40, columns: 80 };
  const keybindings = { matches: (data, action) =>
    (action === "app.interrupt" && data === "\x1b") || (action === "app.exit" && data === "\x04") };
  const editor = editorFactory({ terminal, requestRender() {} }, editorTheme, keybindings);
  editor.focused = true;
  let editorLines = editor.render(40);
  assert.equal(editorLines.length, 5);
  assert.equal(strip(editorLines[0]).trim(), "┃");
  assert.equal(strip(editorLines[2]).trim(), "┃");
  assert.equal(strip(editorLines[4]).trim(), "┃");
  assert.ok(strip(editorLines[3]).includes("model · medium · test"));
  assert.ok(editorLines[1].includes(tui.CURSOR_MARKER));
  const panelBackground = ctx.ui.theme.getBgAnsi("userMessageBg");
  assert.ok(editorLines.every(line => line.indexOf(panelBackground) > line.indexOf("┃")), "background begins after the border on every panel row");
  assert.ok(editorLines.every(line => !line.includes("▀") && !line.includes("╹")), "no uneven half-block bottom edge");
  assert.ok(editorLines.every(line => tui.visibleWidth(line) === 40));
  assert.ok(editorLines.every(line => line.endsWith("\x1b[49m ")), "input has one unshaded column on the right");
  assert.ok(editorLines.every(line => !line.includes("friendly-ui-bottom-border")));
  ctx.ui.theme = api.getThemeByName("light");
  assert.ok(editor.render(40)[0].includes(ctx.ui.theme.getBgAnsi("userMessageBg")), "shading follows theme changes");
  ctx.model = { id: "new-model", provider: "other", reasoning: false, contextWindow: 100000 };
  const changedModel = strip(editor.render(40)[3]);
  assert.ok(changedModel.includes("new-model · other"));
  assert.ok(!changedModel.includes("medium"));
  assert.ok(!strip(component.render(140).join("\n")).includes("new-model"), "model details are not duplicated in the footer");
  ctx.model = { id: "model", provider: "test", reasoning: true, contextWindow: 100000 };

  editor.setText("hello\nworld");
  editorLines = editor.render(40);
  assert.equal(editorLines.length, 6);
  assert.ok(strip(editorLines[1]).includes("hello"));
  assert.ok(strip(editorLines[2]).includes("world"));
  assert.deepEqual(editor.handleMouse({ type: "click", button: "left", x: 4, y: 2, width: 40, height: 5 }), { handled: true, focus: true });
  assert.deepEqual(editor.getCursor(), { line: 1, col: 1 });
  editor.handleMouse({ type: "click", button: "left", x: 3, y: 0, width: 40, height: 5 });
  assert.deepEqual(editor.getCursor(), { line: 0, col: 0 });
  editor.handleMouse({ type: "click", button: "left", x: 3, y: 3, width: 40, height: 5 });
  assert.deepEqual(editor.getCursor(), { line: 1, col: 0 });

  for (const width of [1, 4, 8, 20, 40, 80]) {
    editor.setText("界界é".repeat(30));
    editorLines = editor.render(width);
    assert.ok(editorLines.every(line => tui.visibleWidth(line) <= width));
    assert.ok(editorLines.every(line => !line.includes("friendly-ui-bottom-border")));
  }
  terminal.rows = 10;
  editor.setText("");
  assert.equal(editor.render(40).length, 5);
  editor.setText(Array.from({ length: 30 }, (_, i) => `Line ${i}`).join("\n"));
  let scrollLines = editor.render(40);
  assert.ok(strip(scrollLines.at(-2)).includes("↑"), "hidden lines above stay visible in the model row");
  editor.handleMouse({ type: "click", button: "left", x: 3, y: 0, width: 40, height: scrollLines.length });
  editor.handleInput("\x1b[H");
  scrollLines = editor.render(40);
  assert.ok(scrollLines.every(line => tui.visibleWidth(line) <= 40));
  terminal.rows = 40;
  editor.setText("");
  let exits = 0, interrupts = 0, submitted;
  editor.onCtrlD = () => exits++;
  editor.onEscape = () => interrupts++;
  editor.handleInput("\x04");
  editor.handleInput("\x1b");
  assert.equal(exits, 1);
  assert.equal(interrupts, 1);
  editor.onSubmit = text => submitted = text;
  editor.setText("Submit this");
  editor.handleInput("\r");
  assert.equal(submitted, "Submit this");

  // The dropdown shares the input surface without changing native list geometry.
  const commands = ["hello", "help", "history", "hotkeys", "model", "name", "session"]
    .map(name => ({ value: `/${name}`, label: `/${name}`, description: `Description for ${name}` }));
  editor.setAutocompleteProvider({
    getSuggestions: (lines, line, col) => {
      const prefix = lines[line].slice(0, col);
      return { prefix, items: commands.filter(item => item.value.startsWith(prefix)) };
    },
    applyCompletion: (_lines, _line, _col, item) => ({ lines: [item.value], cursorLine: 0, cursorCol: item.value.length }),
  });
  editor.setText("/");
  editor.handleInput("\t");
  await new Promise(resolve => setImmediate(resolve));
  const menuStart = 5;
  editorLines = editor.render(80);
  assert.equal(editorLines.length, menuStart + 7, "five native entries, scroll count, and bottom padding");
  const dropdown = editorLines.slice(menuStart);
  assert.ok(dropdown.every(line => strip(line).startsWith("┃")), "menu uses the same left edge");
  assert.ok(dropdown.slice(1).every(line => line.indexOf(ctx.ui.theme.getBgAnsi("userMessageBg")) > line.indexOf("┃")), "menu background excludes border");
  assert.ok(dropdown.every(line => line.endsWith("\x1b[49m ")), "menu preserves unshaded right margin");
  assert.ok(dropdown.every(line => tui.visibleWidth(line) === 80), "every menu row fills the input width");
  assert.equal(strip(dropdown.at(-1)).trim(), "┃", "bottom padding is a blank shaded row");
  const selectedBackground = () => tui.backgroundAnsi(
    tui.mixColors(ctx.ui.theme.colors.selectedBg, ctx.ui.theme.colors.text, 0.12, "srgb"), ctx.ui.theme.getColorMode());
  assert.ok(dropdown[0].indexOf(selectedBackground()) > dropdown[0].indexOf("┃"), "selected background excludes border");
  assert.ok(dropdown[0].includes("\x1b[1m"), "selected command is bold");
  assert.ok(dropdown[1].includes(ctx.ui.theme.getFgAnsi("muted")), "descriptions are secondary text");
  assert.ok(strip(dropdown[1]).includes("Description for help"));
  assert.ok(!strip(dropdown.join("\n")).includes("..."), "fitting text has no truncation dots");
  assert.ok(strip(dropdown.at(-2)).includes("(1/7)"));
  const backgroundColumns = text => {
    const columns = [];
    let background = "default", last = 0;
    const append = chunk => {
      for (const char of chunk) for (let i = 0; i < tui.visibleWidth(char); i++) columns.push(background);
    };
    for (const match of text.matchAll(/\x1b\[([0-9;]*)m/g)) {
      append(text.slice(last, match.index));
      const codes = match[1].split(";").map(Number);
      for (let i = 0; i < codes.length; i++) {
        if (codes[i] === 0 || codes[i] === 49) background = "default";
        else if (codes[i] === 48 && codes[i + 1] === 2) {
          background = `\x1b[48;2;${codes.slice(i + 2, i + 5).join(";")}m`; i += 4;
        } else if (codes[i] === 48 && codes[i + 1] === 5) {
          background = `\x1b[48;5;${codes[i + 2]}m`; i += 2;
        } else if ((codes[i] === 38 || codes[i] === 58) && codes[i + 1] === 2) i += 4;
        else if ((codes[i] === 38 || codes[i] === 58) && codes[i + 1] === 5) i += 2;
      }
      last = match.index + match[0].length;
    }
    append(text.slice(last));
    return columns;
  };
  const selectedCells = backgroundColumns(dropdown[0]);
  assert.equal(selectedCells.length, 80);
  assert.equal(selectedCells[0], "default", "left border is unshaded");
  assert.ok(selectedCells.slice(1, -1).every(color => color === selectedBackground()), `selection fills the full interior, including right padding: ${JSON.stringify(selectedCells.map((color, column) => [column, color]).filter(([, color]) => color !== selectedBackground()))}`);
  assert.equal(selectedCells.at(-1), "default", "right margin is unshaded");
  const blankCells = backgroundColumns(dropdown.at(-1));
  assert.ok(blankCells.slice(1, -1).every(color => color === ctx.ui.theme.getBgAnsi("userMessageBg")), "bottom padding is evenly shaded");
  editor.handleInput("\x1b[B");
  editorLines = editor.render(80);
  assert.ok(editorLines[menuStart + 1].includes(selectedBackground()), "keyboard navigation moves highlight");
  assert.ok(!editorLines[menuStart].includes(selectedBackground()));
  ctx.ui.theme = api.getThemeByName("dark");
  assert.ok(editor.render(80)[menuStart + 1].includes(selectedBackground()), "menu follows active theme changes");
  for (const width of [8, 20, 40, 80]) {
    assert.ok(editor.render(width).every(line => tui.visibleWidth(line) <= width), `menu fits ${width} columns`);
  }
  editorLines = editor.render(80);
  editor.handleMouse({ type: "click", button: "left", x: 4, y: editorLines.length - 1, width: 80, height: editorLines.length });
  assert.equal(editor.getText(), "/", "clicking bottom padding does not choose a command");
  editor.handleMouse({ type: "click", button: "left", x: 4, y: menuStart + 1, width: 80, height: editorLines.length });
  assert.equal(editor.getText(), "/help");
  editor.setText("/mo");
  editor.handleInput("\t");
  await new Promise(resolve => setImmediate(resolve));
  const filteredMenu = strip(editor.render(80).slice(menuStart).join("\n"));
  assert.ok(filteredMenu.includes("/model"));
  assert.ok(!filteredMenu.includes("/hello"), "native filtering removes unmatched commands");
  editor.handleInput("\t");
  assert.equal(editor.getText(), "/model", "native completion remains intact");

  // Truncated descriptions emit an ANSI reset before native right padding.
  // Check actual cell backgrounds, not just line widths or presence of a color.
  const longCommands = [
    "review-loop", "review-long-command", "parallel-research", "parallel-review",
    "subagents-refine", "subagents-refresh-provider-models",
    "skill:inventory-manager", "skill:knowledge-base", "skill:pi-subagents",
  ].map(name => ({ value: `/${name}`, label: `/${name}`,
    description: `[u:npm:pi-subagents] ${"Long description 界 é 👩‍💻 ".repeat(20)}` }));
  editor.setAutocompleteProvider({
    getSuggestions: (lines, line, col) => {
      const prefix = lines[line].slice(0, col);
      return { prefix, items: longCommands.filter(item => item.value.startsWith(prefix)) };
    },
    applyCompletion: (_lines, _line, _col, item) => ({ lines: [item.value], cursorLine: 0, cursorCol: item.value.length }),
  });
  for (const themeName of ["dark", "light"]) {
    ctx.ui.theme = api.getThemeByName(themeName);
    for (const prefix of ["/", "/re", "/ski"]) {
      editor.setText(prefix);
      editor.handleInput("\t");
      await new Promise(resolve => setImmediate(resolve));
      for (const width of [8, 20, 40, 80, 140]) {
        const count = longCommands.filter(item => item.value.startsWith(prefix)).length;
        const menuRows = Math.min(count, 5) + (count > 5 ? 1 : 0) + 1;
        const rows = editor.render(width).slice(-menuRows);
        assert.equal(rows.length, menuRows, `${prefix}: dropdown is open`);
        for (const [index, line] of rows.entries()) {
          const cells = backgroundColumns(line);
          const expected = index === 0 ? selectedBackground() : ctx.ui.theme.getBgAnsi("userMessageBg");
          assert.equal(tui.visibleWidth(line), width);
          if (width >= 80 && index < Math.min(count, 5)) {
            assert.ok(strip(line).trimEnd().endsWith("..."), "clipped descriptions end in three dots");
            assert.ok(!strip(line).includes("…"), "menu uses ASCII dots, not the ellipsis character");
            if (index > 0) {
              const beforeDots = line.slice(0, line.lastIndexOf("..."));
              assert.ok(beforeDots.lastIndexOf(ctx.ui.theme.getFgAnsi("muted")) > beforeDots.lastIndexOf("\x1b[0m"), "description dots retain the muted foreground");
            }
          }
          assert.equal(cells[0], "default");
          assert.equal(cells.at(-1), "default");
          assert.ok(cells.slice(1, -1).every(color => color === expected),
            `${themeName} ${prefix} width ${width} row ${index}: full interior shading ${JSON.stringify(line)}`);
        }
      }
      editor.handleInput("\x1b[B");
      const moved = editor.render(80).slice(menuStart);
      assert.ok(backgroundColumns(moved[0]).slice(1, -1).every(color => color === ctx.ui.theme.getBgAnsi("userMessageBg")));
      assert.ok(backgroundColumns(moved[1]).slice(1, -1).every(color => color === selectedBackground()));
    }
  }

  const { fitMenuItem, truncateMenuText, withMenuEllipses } = await jiti.import(new URL("../packages/ai/.pi/agent/extensions/friendly-ui/menu.ts", import.meta.url).pathname);
  assert.equal(truncateMenuText("long description", 10), "long de...", "dots do not insert a style reset");
  assert.equal(truncateMenuText("long", 2), "..", "tiny widths clip the dots safely");
  assert.equal(truncateMenuText("long", 0), "");
  assert.equal(truncateMenuText("short", 5), "short");
  const muted = ctx.ui.theme.getFgAnsi("muted");
  const styled = ctx.ui.theme.fg("muted", truncateMenuText("long description", 10));
  assert.ok(styled.startsWith(muted));
  assert.ok(!styled.slice(0, styled.indexOf("...")).includes("\x1b[0m"), "description color stays active through the dots");
  const item = { value: "/subagents-refresh-provider-models", label: "/subagents-refresh-provider-models", description: "Long description ".repeat(20) };
  const fittedItem = fitMenuItem(item, 74, item.description, 32);
  assert.ok(strip(fittedItem.item.label).endsWith("..."), "clipped command names have three dots");
  assert.ok(strip(fittedItem.description).endsWith("..."));
  assert.equal(fittedItem.item.value, item.value, "completion values are never shortened");
  assert.ok(strip(fitMenuItem(item, 34, item.description, 32).item.label).endsWith("..."), "name-only layout has three dots");
  assert.equal(item.label, item.value, "source items remain untouched");
  const originalRenderItem = () => "native";
  const list = { renderItem: originalRenderItem };
  assert.throws(() => withMenuEllipses({ autocompleteList: list }, () => { throw new Error("render failure"); }), /render failure/);
  assert.equal(list.renderItem, originalRenderItem, "adapter restores the renderer after errors");
  assert.equal(withMenuEllipses({}, () => "fallback"), "fallback", "unknown hosts retain native rendering");
  editor.setText("/subagents-refresh");
  editor.handleInput("\t");
  await new Promise(resolve => setImmediate(resolve));
  editor.handleInput("\t");
  assert.equal(editor.getText(), item.value, "completion inserts the full name despite the ellipsis");

  // A previously installed custom editor is not replaced.
  let editorReplaced = false;
  handlers.get("session_start")({}, { ...ctx, ui: { ...ctx.ui,
    getEditorComponent: () => () => editor,
    setEditorComponent: () => editorReplaced = true,
  } });
  assert.equal(editorReplaced, false);
});
