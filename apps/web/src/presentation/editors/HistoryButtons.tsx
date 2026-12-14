import type { ReactNode } from "react";
import { RedoIcon, UndoIcon } from "@konspecter/ui/icons";
import { t } from "../i18n/i18n";

export type History = {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
};

/**
 * Undo and Redo in the editor's bar on small screens, which have no keys for
 * them, right above Edit. Only what can be used is there: nothing while the
 * history is empty, Undo once something changed, then Redo above it once
 * something is undone. Undo keeps its place, so tapping it again and again
 * never lands on Redo; with everything undone it is disabled, under Redo. A
 * tap keeps the caret (and the keyboard) where it was.
 */
export function HistoryButtons({ canUndo, canRedo, onUndo, onRedo }: History) {
  if (!canUndo && !canRedo) return null;
  return (
    <>
      {canRedo && (
        <HistoryButton label={t("tool.redo")} onUse={onRedo}>
          <RedoIcon />
        </HistoryButton>
      )}
      <HistoryButton label={t("tool.undo")} disabled={!canUndo} onUse={onUndo}>
        <UndoIcon />
      </HistoryButton>
    </>
  );
}

function HistoryButton({
  label,
  disabled = false,
  onUse,
  children,
}: {
  label: string;
  disabled?: boolean;
  onUse: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="island-button island-tool"
      aria-label={label}
      title={label}
      disabled={disabled}
      // Keep the editor's caret, and the keyboard, when the button is tapped.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onUse}
    >
      {children}
    </button>
  );
}
