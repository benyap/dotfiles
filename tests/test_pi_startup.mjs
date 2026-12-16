import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const extensionPath = new URL("../packages/ai/.pi/agent/extensions/firstmate-startup/index.ts", import.meta.url).pathname;
const hostOptions = { skip: !process.env.PI_UI_TEST_HOST };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function host() {
  const root = process.env.PI_UI_TEST_HOST;
  const require = createRequire(join(root, "package.json"));
  const { createJiti } = require("jiti");
  const jiti = createJiti(import.meta.url, { alias: {
    "@earendil-works/pi-tui": require.resolve("@earendil-works/pi-tui"),
    "@earendil-works/pi-coding-agent": join(root, "dist/index.js"),
  } });
  const tui = await import(pathToFileURL(require.resolve("@earendil-works/pi-tui")));
  return { jiti, tui, extension: await jiti.import(extensionPath, { default: true }) };
}

function harness(cwd = "/isolated/firstmate") {
  const handlers = new Map(), notices = [], widgets = new Map(), factories = [];
  const theme = { fg: (color, text) => `\x1b[${{ warning: 33, success: 32, accent: 36 }[color] ?? 37}m${text}\x1b[0m` };
  const pi = {
    events: { on() { assert.fail("bridge listener"); }, emit() { assert.fail("bridge registration"); } },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
    },
    appendEntry() { assert.fail("persisted startup evidence"); },
    sendMessage() { assert.fail("sent model message"); },
  };
  const ctx = { hasUI: true, mode: "tui", cwd, sessionManager: {
    getSessionId: () => "fixture-session", getHeader: () => ({}),
  }, ui: {
    setWidget(key, value) {
      widgets.get(key)?.dispose?.();
      widgets.delete(key);
      if (value) {
        factories.push(value);
        widgets.set(key, value({ requestRender() {} }, theme));
      }
    }, notify: (text, level) => notices.push({ text, level }),
  } };
  return { pi, ctx, handlers, notices, widgets, factories, theme,
    async fire(name, event = {}) {
      const results = [];
      for (const handler of handlers.get(name) ?? []) results.push(await handler(event, ctx));
      return results;
    },
  };
}

async function withIdentity(callback, home = "/isolated/firstmate") {
  const env = { ...process.env };
  delete process.env.FM_TASK_ID;
  process.env.FM_HOME = home;
  try { return await callback(); } finally {
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  }
}

test("production module contains no bridge, native verdict, timer, or warning logic", () => {
  const source = readFileSync(extensionPath, "utf8");
  assert.doesNotMatch(source, /pi\.events|notify\(|appendEntry\(|readFile|setInterval|setTimeout|ownership|session-start-complete|STARTUP TRUNCATED/);
});

test("real Pi loader discovers the independent extension", hostOptions, async () => {
  const loader = await import(pathToFileURL(join(process.env.PI_UI_TEST_HOST, "dist/core/extensions/loader.js")));
  const loaded = await loader.loadExtensions([extensionPath], tmpdir());
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.extensions.length, 1);
});

test("scope requires explicit launcher identity, matching cwd, interactive mode, and no worker", hostOptions, async () => {
  const { extension } = await host();
  await withIdentity(async () => {
    for (const changes of [{ mode: "print" }, { mode: "json" }, { mode: "rpc" }, { hasUI: false }, { cwd: "/other" }]) {
      const h = harness(); Object.assign(h.ctx, changes); extension(h.pi);
      await h.fire("session_start", { reason: "startup" });
      assert.equal(h.widgets.size, 0);
    }
    for (const home of [undefined, "", "relative/path"]) {
      if (home === undefined) delete process.env.FM_HOME; else process.env.FM_HOME = home;
      const h = harness(); extension(h.pi); await h.fire("session_start"); assert.equal(h.widgets.size, 0);
    }
    process.env.FM_HOME = "/isolated/firstmate";
    process.env.FM_TASK_ID = "worker";
    const h = harness(); extension(h.pi); await h.fire("session_start"); assert.equal(h.widgets.size, 0);
  });
});

test("reload and replacement create only decoration; work and shutdown retire stale factories", hostOptions, async () => {
  const { extension } = await host();
  await withIdentity(async () => {
    for (const reason of ["startup", "reload", "new", "resume", "fork"]) {
      for (const action of ["before_agent_start", "agent_start", "session_shutdown", "replacement"]) {
        const h = harness(); extension(h.pi);
        await h.fire("session_start", { reason });
        const old = [...h.widgets.values()][0], factory = h.factories.at(-1);
        const before = old.render(80);
        assert.equal(before.at(-1), "");
        await sleep(210);
        assert.deepEqual(old.render(80), before, "decoration must not imply loading");
        if (action === "replacement") await h.fire("session_start", { reason: "new" });
        else await h.fire(action);
        assert.deepEqual(old.render(80), []);
        assert.deepEqual(factory({}, h.theme).render(80), []);
        assert.equal(h.widgets.size, action === "replacement" ? 1 : 0);
        assert.equal(h.notices.length, 0);
        await h.fire("session_shutdown"); await h.fire("session_shutdown");
      }
    }
  });
});

test("static boat has centered colors, narrow-width clipping, a blank row, and idempotent disposal", hostOptions, async () => {
  const { jiti, tui } = await host();
  const { createStartupWidget } = await jiti.import(new URL("../packages/ai/.pi/agent/extensions/firstmate-startup/widget.ts", import.meta.url).pathname);
  const h = harness(), widget = createStartupWidget(h.theme);
  for (const width of [0, 1, 8, 20, 40, 80, 140]) {
    const rows = widget.render(width);
    assert.equal(rows.at(-1), "");
    for (const row of rows) {
      assert.ok(tui.visibleWidth(row) <= width);
      const plain = row.replace(/\x1b\[[0-9;]*m/g, "");
      if (!plain.trim()) continue;
      const left = plain.length - plain.trimStart().length;
      assert.ok(Math.abs(left - (width - tui.visibleWidth(row))) <= 1, `off-center at ${width}`);
    }
  }
  const rows = widget.render(80).join("\n");
  assert.ok(rows.includes("\x1b[33m") && rows.includes("\x1b[32m") && rows.includes("\x1b[36m"));
  widget.dispose(); widget.dispose(); assert.deepEqual(widget.render(80), []);
});

test("unchanged native guard keeps all notifications and hidden prerequisites in both load orders", {
  skip: !process.env.PI_UI_TEST_HOST || !process.env.FIRSTMATE_STARTUP_NATIVE_FIXTURE, timeout: 60000,
}, async () => {
  const { jiti, extension } = await host();
  const temporary = mkdtempSync(join(tmpdir(), "dotfiles-native-"));
  try {
    for (const nativeFirst of [false, true]) {
      for (const raw of ["Complete digest. If a STARTUP TRUNCATED banner names a stage, reconcile it.", "●  STARTUP TRUNCATED - fixture deadline"]) {
        const fixture = join(temporary, `${nativeFirst}-${raw.startsWith("●")}`);
        cpSync(process.env.FIRSTMATE_STARTUP_NATIVE_FIXTURE, fixture, { recursive: true });
        mkdirSync(join(fixture, "state"), { recursive: true });
        writeFileSync(join(fixture, "state/.lock"), String(process.pid));
        writeFileSync(join(fixture, "state/.session-start-complete"), String(process.pid));
        writeFileSync(join(fixture, "bin/fm-sessionstart-run.sh"), `#!/bin/bash\nprintf 'start\\n' >> "$FM_HOME/state/starts"\nprintf '%s\\n' '${raw}'\n`, { mode: 0o755 });
        await withIdentity(async () => {
          process.env.FM_ROOT_OVERRIDE = fixture; process.env.FM_STATE_OVERRIDE = join(fixture, "state");
          const nativePath = join(fixture, ".pi/extensions/fm-primary-turnend-guard.ts");
          const original = readFileSync(nativePath);
          const native = await jiti.import(nativePath, { default: true });
          const run = async portable => {
            const h = harness(fixture);
            if (portable && !nativeFirst) extension(h.pi);
            native(h.pi);
            if (portable && nativeFirst) extension(h.pi);
            await h.fire("session_start", { reason: "startup" }); await h.fire("resources_discover", { reason: "startup" });
            const notices = [...h.notices];
            const messages = await h.fire("before_agent_start", {});
            const hidden = messages.filter(Boolean);
            assert.equal(hidden.length, 1); assert.equal(hidden[0].message.display, false);
            assert.ok(hidden[0].message.content.includes(raw));
            assert.deepEqual((await h.fire("before_agent_start")).filter(Boolean), []);
            await h.fire("session_shutdown", { reason: "reload" });
            const starts = readFileSync(join(fixture, "state/starts"), "utf8");
            await h.fire("session_start", { reason: "reload" }); await h.fire("resources_discover", { reason: "reload" });
            assert.equal(readFileSync(join(fixture, "state/starts"), "utf8"), starts);
            await h.fire("session_shutdown", { reason: "quit" });
            assert.equal(h.widgets.size, 0);
            return { notices, hidden };
          };
          assert.deepEqual(await run(true), await run(false), "dotfiles changed native outcome or prerequisite");
          assert.deepEqual(readFileSync(nativePath), original);
        }, fixture);
      }
    }
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
