import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createStartupWidget } from "./widget.ts";
import { OUTCOME_ENTRY, STARTUP_EVENT, savedOutcome, startupOutcome, validIdentity, validSnapshot, type Identity, type Outcome } from "./outcome.ts";

const widgetKey = "dotfiles-firstmate-startup";
type Presenter = {
  present(snapshot: unknown, ctx: ExtensionContext): boolean;
  dispose(): void;
};

/** Optional display-only consumer. Firstmate remains the sole startup owner. */
export default function firstmateStartup(pi: ExtensionAPI) {
  if (process.env.FM_TASK_ID || !pi.events?.on) return;
  let active: { dispose(): void } | undefined;

  pi.events.on(STARTUP_EVENT, (value: unknown) => {
    if (!validIdentity(value)) return;
    const offer = value as Identity & { register?: (handler: Presenter) => boolean };
    if (typeof offer.register !== "function") return;
    const identity: Identity = { version: 1, sessionId: offer.sessionId, attemptId: offer.attemptId, source: offer.source };
    let disposed = false;
    let settled = false;
    let revision = 0;
    let context: ExtensionContext | undefined;
    let component: ReturnType<typeof createStartupWidget> | undefined;
    const presenter = {
      dispose() {
        if (disposed) return;
        disposed = true;
        revision++;
        component?.dispose();
        component = undefined;
        context?.ui.setWidget(widgetKey, undefined);
        if (active === presenter) active = undefined;
      },
      present(snapshot: unknown, ctx: ExtensionContext): boolean {
        if (disposed || settled || !validSnapshot(snapshot, identity) ||
            !ctx.hasUI || ctx.mode !== "tui" || ctx.sessionManager.getSessionId() !== identity.sessionId) return false;
        context = ctx;
        const show = (label: string, loading: boolean) => {
          component?.dispose();
          component = undefined;
          const current = ++revision;
          ctx.ui.setWidget(widgetKey, (tui, theme) => {
            // A host may instantiate a factory after replacement or shutdown.
            if (disposed || revision !== current) return { render: () => [], invalidate() {}, dispose() {} };
            component?.dispose();
            component = createStartupWidget(tui, theme, label, loading);
            return component;
          });
        };
        if (snapshot.phase === "pending") {
          show(identity.source === "reload" ? "Restoring startup presentation..." : "Firstmate is loading...", identity.source !== "reload");
          return true;
        }
        settled = true;
        component?.dispose();
        const previous = savedOutcome(ctx.sessionManager.getEntries(), identity.sessionId);
        const outcome: Outcome = startupOutcome(snapshot, previous);
        if (outcome === "hidden") {
          presenter.dispose();
          return true;
        }
        show(outcome === "ready" ? "Ready for your next heading." : outcome === "attention"
          ? "Startup needs attention. Review the startup report."
          : "Startup outcome unavailable. Review the startup report.", false);
        // Persist only a small display verdict, not the digest or native state.
        // Pi custom entries do not participate in model context.
        if (snapshot.result !== null) {
          pi.appendEntry(OUTCOME_ENTRY, { version: 1, sessionId: identity.sessionId, outcome });
        }
        // Restoring an observed outcome does not repeat the original welcome.
        if (snapshot.result !== null || outcome === "unobserved" || (previous === "ready" && outcome === "attention")) {
          ctx.ui.notify(outcome === "ready"
            ? "Welcome aboard, captain. Firstmate is ready. What shall we work on?"
            : outcome === "attention"
              ? "Captain, Firstmate startup is not complete. Review the startup report before proceeding."
              : "The startup outcome was not observed in this session. Review the startup report before proceeding.",
          outcome === "ready" ? "info" : "warning");
        }
        return true;
      },
    };
    // Registration must happen synchronously during the native offer dispatch.
    if (offer.register(presenter) === true) {
      active?.dispose();
      active = presenter;
    }
  });

  pi.on("agent_start", () => active?.dispose());
  pi.on("session_shutdown", () => active?.dispose());
}
