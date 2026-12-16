import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { OUTCOME_ENTRY, STARTUP_EVENT, savedOutcome, startupOutcome, validIdentity, validSnapshot } from "../packages/ai/.pi/agent/extensions/firstmate-startup/outcome.ts";

const extensionPath = new URL("../packages/ai/.pi/agent/extensions/firstmate-startup/index.ts", import.meta.url).pathname;
const snapshot = (changes = {}) => ({ version: 1, sessionId: "session", attemptId: "attempt", source: "startup", phase: "result", result: { kind: "ready", raw: "STARTUP_READY" }, ownership: "owned", completed: true, ...changes });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// These tests need no Pi installation or model credentials.
test("startup outcomes distinguish emitted banners from explanatory guidance", () => {
  for (const raw of ["STARTUP_READY", "The digest above is complete.\nor a STARTUP TRUNCATED banner named the stage",
    "If a STARTUP TRUNCATED banner names a stage, reconcile it.\nPersonal note: PI SESSION-START DELIVERY TRUNCATED describes a limit."]) {
    assert.equal(startupOutcome(snapshot({ result: { kind: "ready", raw } })), "ready");
  }
  for (const raw of ["●  STARTUP TRUNCATED - SESSION START HIT ITS 3s RUNTIME BOUND",
    "Earlier guidance\n●  STARTUP TRUNCATED - bootstrap deadline\nLater output",
    "Digest\n\nPI SESSION-START DELIVERY TRUNCATED - the digest exceeded 512 KiB.", ""]) {
    assert.equal(startupOutcome(snapshot({ result: { kind: "ready", raw } })), "attention");
  }
  for (const kind of ["failed", "empty"]) assert.equal(startupOutcome(snapshot({ result: { kind } })), "attention");
  for (const kind of ["ineligible", "cancelled"]) assert.equal(startupOutcome(snapshot({ result: { kind } })), "hidden");
  for (const ownership of ["missing", "other"]) assert.equal(startupOutcome(snapshot({ ownership })), "attention");
  assert.equal(startupOutcome(snapshot({ completed: false })), "attention");
});

test("reload never infers success from completion alone or erases a real failed attempt", () => {
  const reload = snapshot({ source: "reload", result: null });
  assert.equal(startupOutcome(reload), "unobserved");
  assert.equal(startupOutcome(reload, "ready"), "ready");
  assert.equal(startupOutcome(reload, "attention"), "attention");
  assert.equal(startupOutcome({ ...reload, ownership: "other" }, "ready"), "attention");
  assert.equal(startupOutcome({ ...reload, completed: false }, "ready"), "attention");
  assert.equal(startupOutcome(snapshot({ result: { kind: "failed" } }), "ready"), "attention");
  assert.equal(startupOutcome(snapshot({ result: { kind: "empty" } }), "ready"), "attention");
});

test("contract validation rejects malformed and mismatched attempts", () => {
  const value = snapshot();
  assert.ok(validIdentity(value));
  assert.ok(validSnapshot(value, value));
  for (const changes of [{ version: 2 }, { attemptId: "other" }, { sessionId: "other" }, { source: "new" },
    { phase: "other" }, { completed: "true" }, { ownership: "unknown" }, { result: null },
    { result: { kind: "ready" } }, { result: { kind: "unknown" } }, { phase: "pending" }]) {
    assert.equal(validSnapshot({ ...value, ...changes }, value), false, JSON.stringify(changes));
  }
  assert.ok(validSnapshot({ ...value, phase: "pending", result: null }, value));
});

test("display persistence uses only versioned same-session custom entries", () => {
  const entry = (sessionId, outcome) => ({ type: "custom", customType: OUTCOME_ENTRY, data: { version: 1, sessionId, outcome } });
  const entries = [entry("session", "ready"), entry("other", "attention"), null, { type: "message" }, entry("session", "attention")];
  assert.equal(savedOutcome(entries, "session"), "attention");
  assert.equal(savedOutcome(entries, "other"), "attention");
  assert.equal(savedOutcome(entries, "new"), undefined);
});

async function host() {
  const root = process.env.PI_UI_TEST_HOST;
  const require = createRequire(join(root, "package.json"));
  const { createJiti } = require("jiti");
  const jiti = createJiti(import.meta.url, { alias: {
    "@earendil-works/pi-tui": require.resolve("@earendil-works/pi-tui"),
    "@earendil-works/pi-coding-agent": join(root, "dist/index.js"),
  } });
  const { createEventBus } = await import(pathToFileURL(join(root, "dist/core/event-bus.js")));
  const tui = await import(pathToFileURL(require.resolve("@earendil-works/pi-tui")));
  return { jiti, createEventBus, tui };
}

function harness(createEventBus, sessionId = "session", entries = []) {
  const handlers = new Map(), notices = [], widgets = new Map(), factories = [], persisted = [];
  let renders = 0;
  const theme = { fg: (color, text) => `\x1b[${{ warning: 33, success: 32, accent: 36, muted: 90, text: 37 }[color]}m${text}\x1b[0m` };
  const pi = { events: createEventBus(), on(name, handler) {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(handler);
  }, appendEntry(customType, data) {
    entries.push({ type: "custom", customType, data }); persisted.push(data);
  } };
  const ctx = { hasUI: true, mode: "tui", cwd: "/isolated/project", sessionManager: {
    getSessionId: () => sessionId, getEntries: () => entries,
  }, ui: {
    setWidget(key, value) {
      widgets.get(key)?.dispose?.();
      if (!value) widgets.delete(key);
      else if (typeof value === "function") {
        factories.push(value);
        widgets.set(key, value({ requestRender: () => renders++ }, theme));
      } else widgets.set(key, value);
    }, notify: (text, level) => notices.push({ text, level }),
  } };
  return { pi, ctx, handlers, notices, widgets, factories, persisted, theme, get renders() { return renders; },
    async fire(name, event = {}) { for (const handler of handlers.get(name) ?? []) await handler(event, ctx); },
    offer(identity = snapshot()) {
      let handler;
      let open = true;
      pi.events.emit(STARTUP_EVENT, Object.freeze({ ...identity, register(value) {
        if (!open || handler) return false;
        handler = value; return true;
      } }));
      open = false;
      return handler;
    },
  };
}

function withoutWorker(callback) {
  const previous = process.env.FM_TASK_ID;
  delete process.env.FM_TASK_ID;
  try { return callback(); } finally {
    if (previous === undefined) delete process.env.FM_TASK_ID; else process.env.FM_TASK_ID = previous;
  }
}

const hostOptions = { skip: !process.env.PI_UI_TEST_HOST };
test("real Pi loader discovers the portable extension", hostOptions, async () => {
  const loader = await import(pathToFileURL(join(process.env.PI_UI_TEST_HOST, "dist/core/extensions/loader.js")));
  const loaded = await loader.loadExtensions([extensionPath], tmpdir());
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.extensions.length, 1);
});

test("portable event consumer handles outcomes, reload persistence, and lifecycle without other UI changes", hostOptions, async () => {
  const { jiti, createEventBus } = await host();
  const extension = await jiti.import(extensionPath, { default: true });
  for (const [kind, expected] of [["ready", "info"], ["guidance", "info"], ["failed", "warning"],
    ["empty", "warning"], ["deadline", "warning"], ["delivery", "warning"], ["ineligible", null], ["cancelled", null]]) {
    const h = harness(createEventBus);
    withoutWorker(() => extension(h.pi));
    assert.equal(h.widgets.size, 0, "absent bridge must remain inert");
    const identity = snapshot({ attemptId: kind });
    const presenter = h.offer(identity);
    assert.ok(presenter);
    assert.equal(presenter.present({ ...identity, phase: "pending", result: null }, h.ctx), true);
    await sleep(210);
    assert.ok(h.renders > 0);
    const result = kind === "guidance" ? { kind: "ready", raw: "or a STARTUP TRUNCATED banner named the stage" }
      : kind === "deadline" ? { kind: "ready", raw: "●  STARTUP TRUNCATED - deadline" }
      : kind === "delivery" ? { kind: "ready", raw: "PI SESSION-START DELIVERY TRUNCATED - limit" }
      : kind === "ready" ? identity.result : { kind };
    assert.equal(presenter.present({ ...identity, result }, h.ctx), true);
    assert.equal(h.notices[0]?.level ?? null, expected);
    assert.equal(h.notices.length, expected ? 1 : 0);
    assert.equal(presenter.present({ ...identity, result }, h.ctx), false, "repeated result was accepted");
    const renders = h.renders;
    await sleep(210);
    assert.equal(h.renders, renders, "settled attempt kept animation");
    assert.ok(h.persisted.every(data => Object.keys(data).sort().join() === "outcome,sessionId,version"));
    await h.fire("session_shutdown");
    assert.equal(h.widgets.size, 0);
    if (expected) {
      const next = harness(createEventBus, "session", h.ctx.sessionManager.getEntries());
      withoutWorker(() => extension(next.pi));
      const reload = snapshot({ source: "reload", result: null, attemptId: "reload" });
      assert.equal(next.offer(reload).present(reload, next.ctx), true);
      assert.equal(next.notices.length, 0, "reload repeated an observed notification");
      const label = [...next.widgets.values()][0].render(80).join("\n");
      assert.ok(label.includes(expected === "info" ? "Ready for your next heading." : "Startup needs attention."));
      await next.fire("session_shutdown");
    }
  }
  const unknown = harness(createEventBus, "new-session", [{ type: "custom", customType: OUTCOME_ENTRY, data: { version: 1, sessionId: "old", outcome: "ready" } }]);
  withoutWorker(() => extension(unknown.pi));
  const reload = snapshot({ sessionId: "new-session", source: "reload", result: null });
  unknown.offer(reload).present(reload, unknown.ctx);
  assert.equal(unknown.notices[0].level, "warning");
  assert.match(unknown.notices[0].text, /not observed/);
  assert.equal(unknown.persisted.length, 0);
  await unknown.fire("session_shutdown");
});

test("animation is disposed on replacement, work start, shutdown, and component disposal; stale factories cannot revive it", hostOptions, async () => {
  const { jiti, createEventBus } = await host();
  const extension = await jiti.import(extensionPath, { default: true });
  for (const action of ["replacement", "agent_start", "session_shutdown", "component"]) {
    const h = harness(createEventBus);
    withoutWorker(() => extension(h.pi));
    const pending = snapshot({ phase: "pending", result: null });
    const presenter = h.offer(pending);
    presenter.present(pending, h.ctx);
    const oldFactory = h.factories.at(-1);
    if (action === "replacement") h.offer({ ...pending, attemptId: "next" });
    else if (action === "component") [...h.widgets.values()][0].dispose();
    else await h.fire(action);
    const renders = h.renders;
    await sleep(210);
    assert.equal(h.renders, renders, `${action} leaked animation`);
    if (action !== "component") {
      const stale = oldFactory({ requestRender: () => assert.fail("stale timer") }, h.theme);
      assert.deepEqual(stale.render(80), []);
      assert.equal(presenter.present(snapshot(), h.ctx), false);
    }
    presenter.dispose(); presenter.dispose();
    assert.equal(h.widgets.size, 0);
  }
  for (const changes of [{ mode: "print" }, { mode: "rpc" }, { hasUI: false }]) {
    const h = harness(createEventBus);
    withoutWorker(() => extension(h.pi));
    assert.equal(h.offer().present(snapshot(), { ...h.ctx, ...changes }), false);
    assert.equal(h.widgets.size, 0);
  }
  const h = harness(createEventBus, "wrong-session");
  withoutWorker(() => extension(h.pi));
  assert.equal(h.offer().present(snapshot(), h.ctx), false);
  assert.equal(h.widgets.size, 0);
  process.env.FM_TASK_ID = "worker-fixture";
  try { const worker = harness(createEventBus); extension(worker.pi); assert.equal(worker.offer(), undefined); }
  finally { delete process.env.FM_TASK_ID; }
});

test("startup widget uses real terminal widths, centered color regions, input spacing, and loading-only animation", hostOptions, async () => {
  const { jiti, tui } = await host();
  const { createStartupWidget } = await jiti.import(new URL("../packages/ai/.pi/agent/extensions/firstmate-startup/widget.ts", import.meta.url).pathname);
  const h = harness(() => ({}));
  const widget = createStartupWidget({ requestRender() {} }, h.theme, "Firstmate is loading...", true);
  try {
    for (const width of [0, 1, 8, 20, 40, 80, 140]) {
      const rows = widget.render(width);
      assert.equal(rows.at(-1), "");
      for (const row of rows) {
        assert.ok(tui.visibleWidth(row) <= width);
        const plain = row.replace(/\x1b\[[0-9;]*m/g, "");
        if (!plain.trim()) continue;
        const left = plain.length - plain.trimStart().length;
        const right = width - tui.visibleWidth(row);
        assert.ok(Math.abs(left - right) <= 1, `off-center at ${width}`);
      }
    }
    const before = widget.render(80).join("\n");
    assert.ok(before.includes("\x1b[33m") && before.includes("\x1b[32m") && before.includes("\x1b[36m"));
    await sleep(210);
    assert.notEqual(widget.render(80).join("\n"), before);
    widget.dispose(); widget.dispose();
    const frozen = widget.render(80).join("\n");
    await sleep(210);
    assert.equal(widget.render(80).join("\n"), frozen);
  } finally { widget.dispose(); }
});

test("production Firstmate bridge delivers real digests and deadlines to dotfiles in both load orders without consuming prerequisites", {
  skip: !process.env.PI_UI_TEST_HOST || !process.env.FIRSTMATE_STARTUP_TEST_REPO,
  timeout: 180000,
}, async () => {
  const { jiti, createEventBus } = await host();
  const portable = await jiti.import(extensionPath, { default: true });
  const temporary = mkdtempSync(join(tmpdir(), "dotfiles-startup-native-"));
  const savedEnv = { ...process.env };
  try {
    for (const nativeFirst of [false, true]) {
      const fixture = join(temporary, nativeFirst ? "native-first" : "portable-first");
      mkdirSync(fixture);
      const archive = execFileSync("git", ["-C", process.env.FIRSTMATE_STARTUP_TEST_REPO, "archive", "fm/startup-ui-bridge", "bin", ".pi/extensions"], { maxBuffer: 20 * 1024 * 1024 });
      execFileSync("tar", ["-xf", "-", "-C", fixture], { input: archive });
      for (const dir of ["state", "data", "config"]) mkdirSync(join(fixture, dir));
      writeFileSync(join(fixture, "AGENTS.md"), "");
      execFileSync("git", ["init", "-q", "-b", "main", fixture]);
      execFileSync("git", ["-C", fixture, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "--allow-empty", "-m", "fixture"]);
      symlinkSync(process.execPath, join(fixture, "bin/node"));
      const production = join(fixture, "bin/fm-sessionstart-run.production.sh");
      writeFileSync(production, readFileSync(join(fixture, "bin/fm-sessionstart-run.sh")), { mode: 0o755 });
      writeFileSync(join(fixture, "bin/fm-sessionstart-run.sh"), `#!/bin/bash\nprintf 'start\\n' >> "$FM_HOME/state/starts"\n"${production}" "$@"\n`, { mode: 0o755 });
      delete process.env.FM_TASK_ID;
      process.env.FM_HOME = fixture; process.env.FM_ROOT_OVERRIDE = fixture;
      process.env.FM_STATE_OVERRIDE = join(fixture, "state");
      process.env.FM_SESSION_START_TIMEOUT = "60";
      const native = await jiti.import(join(fixture, ".pi/extensions/fm-primary-turnend-guard.ts"), { default: true });
      const h = harness(createEventBus, `native-${nativeFirst}`);
      h.ctx.cwd = fixture;
      h.pi.sendMessage = () => assert.fail("startup presentation sent a model message");
      const snapshots = [];
      h.pi.events.on(STARTUP_EVENT, offer => {
        assert.ok(Object.isFrozen(offer));
        assert.equal(typeof offer.register, "function");
        snapshots.push(offer);
      });
      if (nativeFirst) { native(h.pi); portable(h.pi); } else { portable(h.pi); native(h.pi); }
      process.env.PATH = `${fixture}/bin:/usr/bin:/bin:/usr/sbin:/sbin`;
      try {
        await h.fire("session_start", { reason: "startup" });
        await h.fire("resources_discover");
        assert.equal(h.notices.length, 1, "native presentation duplicated the portable welcome");
        assert.equal(h.notices[0].level, "info");
        const first = await h.handlers.get("before_agent_start")[0]({}, h.ctx);
        assert.match(first.message.content, /The digest above is complete for this session start/);
        assert.match(first.message.content, /or a STARTUP TRUNCATED banner named the stage/);
        assert.equal(await h.handlers.get("before_agent_start")[0]({}, h.ctx), undefined);
        await h.fire("session_shutdown");
        const starts = readFileSync(join(fixture, "state/starts"), "utf8");
        await h.fire("session_start", { reason: "reload" });
        await h.fire("resources_discover");
        assert.equal(readFileSync(join(fixture, "state/starts"), "utf8"), starts);
        assert.equal(h.notices.length, 1);
        assert.match([...h.widgets.values()][0].render(80).join("\n"), /Ready for your next heading/);
        await h.fire("session_shutdown");
        await h.fire("session_start", { reason: "new" });
        await h.fire("resources_discover");
        assert.equal(h.notices.at(-1).level, "info");
        assert.match((await h.handlers.get("before_agent_start")[0]({}, h.ctx)).message.content, /SESSION START \(CONTEXT RE-EMIT\)/);
        await h.fire("session_shutdown");
        writeFileSync(join(fixture, "bin/fm-bootstrap.sh"), "#!/bin/bash\nsleep 10\n");
        process.env.FM_SESSION_START_TIMEOUT = "3";
        await h.fire("session_start", { reason: "new" });
        await h.fire("resources_discover");
        assert.equal(h.notices.at(-1).level, "warning");
        assert.equal(readFileSync(join(fixture, "state/.lock"), "utf8"), readFileSync(join(fixture, "state/.session-start-complete"), "utf8"));
        assert.match((await h.handlers.get("before_agent_start")[0]({}, h.ctx)).message.content, /^.*●  STARTUP TRUNCATED/m);
        await h.fire("session_shutdown");
        const count = h.notices.length;
        await h.fire("session_start", { reason: "reload" }); await h.fire("resources_discover");
        assert.equal(h.notices.length, count);
        assert.match([...h.widgets.values()][0].render(80).join("\n"), /Startup needs attention/);
        assert.equal(new Set(snapshots.map(s => s.attemptId)).size, snapshots.length);
      } finally { await h.fire("session_shutdown"); process.env.PATH = savedEnv.PATH; }
    }
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    rmSync(temporary, { recursive: true, force: true });
  }
});
