import { homedir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mixColors, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { folderLabel, renderFooter, sanitize, summarizeUsage } from "./footer.ts";
import { PanelEditor } from "./editor.ts";

/** Portable UI customization and exit command. No tool overrides or prompt changes. */
export default function friendlyUi(pi: ExtensionAPI) {
  pi.registerCommand("exit", {
    description: "Quit Pi cleanly",
    handler: async (_args, ctx) => {
      ctx.shutdown();
    },
  });

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // Set only at session startup/reload, so Ctrl+O remains under user control.
    ctx.ui.setToolsExpanded(false);
    // Do not displace another extension's custom editor.
    if (!ctx.ui.getEditorComponent()) {
      ctx.ui.setEditorComponent((tui, theme, keybindings) => {
        const settings = pi.getSettings();
        let editor: PanelEditor;
        editor = new PanelEditor(tui, {
          ...theme,
          selectList: {
            ...theme.selectList,
            selectedText: text => editor.renderMenuSelection(text),
            description: text => ctx.ui.theme.fg("muted", text),
            scrollInfo: text => ctx.ui.theme.fg("dim", text),
            noMatch: text => ctx.ui.theme.fg("muted", text),
          },
        }, keybindings, {
          paddingX: settings.editorPaddingX ?? 2,
          autocompleteMaxVisible: settings.autocompleteMaxVisible,
        });
        // Resolve the active theme on every render, including after theme changes.
        // style() only wraps text. Native truncation can reset the background
        // before right padding, so restore it after embedded ANSI resets.
        editor.shade = text => {
          const active = ctx.ui.theme;
          const background = active.getBgAnsi("userMessageBg");
          const restored = text.replace(/\x1b\[(?:0|49)m/g, reset => reset + background);
          return active.style(restored, { bg: "userMessageBg", fg: "text" });
        };
        editor.selection = text => {
          const active = ctx.ui.theme;
          // Native themes can use the same color for the panel and selectedBg.
          // A small palette-derived lift keeps selection distinct in light and dark themes.
          const background = mixColors(active.colors.selectedBg, active.colors.text, 0.12, "srgb");
          return active.style(text, { bg: background, fg: "text", bold: true });
        };
        editor.metadata = () => {
          const active = ctx.ui.theme;
          const fields = [active.fg("accent", sanitize(ctx.model?.id ?? "no model"))];
          if (ctx.model?.reasoning) fields.push(active.fg("muted", pi.getThinkingLevel()));
          if (ctx.model?.provider) fields.push(active.fg("muted", sanitize(ctx.model.provider)));
          return fields.join(active.fg("muted", " · "));
        };
        return editor;
      });
    }
    ctx.ui.setFooter((tui, theme, footerData) => {
      const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
      let leaf: string | null | undefined;
      let model: typeof ctx.model;
      let context: ReturnType<typeof ctx.getContextUsage>;
      let usage = summarizeUsage([]);
      return {
        dispose: unsubscribe,
        invalidate() {},
        render(width: number) {
          const nextLeaf = ctx.sessionManager.getLeafId();
          if (leaf !== nextLeaf) usage = summarizeUsage(ctx.sessionManager.getEntries());
          if (leaf !== nextLeaf || model !== ctx.model) {
            context = ctx.getContextUsage();
            model = ctx.model;
          }
          leaf = nextLeaf;
          return renderFooter({
            folder: folderLabel(ctx.cwd, homedir()),
            branch: footerData.getGitBranch() ?? undefined,
            sessionName: ctx.sessionManager.getSessionName(),
            contextPercent: context?.percent,
            contextWindow: context?.contextWindow ?? ctx.model?.contextWindow ?? 0,
            autoCompact: pi.getSettings().compaction?.enabled !== false,
            usage,
            statuses: [...footerData.getExtensionStatuses().entries()]
              .sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text),
          }, width, theme, { truncateToWidth, visibleWidth });
        },
      };
    });
  });
}
