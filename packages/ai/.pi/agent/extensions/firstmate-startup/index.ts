import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isAbsolute, resolve } from "node:path";
import { createStartupWidget } from "./widget.ts";

const widgetKey = "dotfiles-firstmate-startup";

// FM_HOME is the existing launcher identity signal, not startup evidence.
export function isFirstmateInteractive(ctx: ExtensionContext): boolean {
  const home = process.env.FM_HOME;
  return !process.env.FM_TASK_ID && ctx.hasUI && ctx.mode === "tui" &&
    !!home && isAbsolute(home) && resolve(ctx.cwd) === resolve(home);
}

/** Independent decoration. Native startup and its warnings remain untouched. */
export default function firstmateStartup(pi: ExtensionAPI) {
  let active: { dispose(): void } | undefined;
  let revision = 0;
  const clear = () => {
    revision++;
    active?.dispose();
    active = undefined;
  };

  pi.on("session_start", (_event, ctx) => {
    clear();
    if (!isFirstmateInteractive(ctx)) return;
    const current = revision;
    let component: ReturnType<typeof createStartupWidget> | undefined;
    let retired = false;
    const presentation = {
      dispose() {
        if (retired) return;
        retired = true;
        component?.dispose();
        ctx.ui.setWidget(widgetKey, undefined);
      },
    };
    active = presentation;
    ctx.ui.setWidget(widgetKey, (_tui, theme) => {
      if (retired || current !== revision) return { render: () => [], invalidate() {}, dispose() {} };
      component?.dispose();
      component = createStartupWidget(theme);
      return component;
    });
  });

  // No timer or loading label: Pi exposes no native Firstmate completion event.
  pi.on("before_agent_start", clear);
  pi.on("agent_start", clear);
  pi.on("session_shutdown", clear);
}
