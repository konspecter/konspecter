import { useCallback, useState, type ReactNode } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { AskDelete } from "../editors/delete-confirm";
import { t, tn } from "../i18n/i18n";

type Asked = { readonly words: number; readonly answer: (deleting: boolean) => void };

/**
 * An editor's question before a selection of many words is deleted: `ask`
 * (stable, for the editor's setup) opens the returned `dialog`. Delete, or
 * Enter, deletes the text; Cancel or Escape keeps it selected.
 */
export function useDeleteConfirm(): { ask: AskDelete; dialog: ReactNode } {
  const [asked, setAsked] = useState<Asked | null>(null);
  const ask = useCallback<AskDelete>((words, answer) => {
    setAsked({ words, answer });
  }, []);
  const dialog = asked && (
    <ConfirmDialog
      title={t("editor.deleteSelection")}
      message={tn("editor.deleteSelectionWords", asked.words)}
      confirmLabel={t("editor.deleteSelectionConfirm")}
      danger
      onConfirm={() => {
        setAsked(null);
        asked.answer(true);
      }}
      onCancel={() => {
        setAsked(null);
        asked.answer(false);
      }}
    />
  );
  return { ask, dialog };
}
