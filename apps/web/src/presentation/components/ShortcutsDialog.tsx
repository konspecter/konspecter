import { Fragment } from "react";
import { formatKeys, shortcutGroups, type ShortcutName } from "../app/shortcuts";
import { t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

/**
 * The shortcut registry as a definition list, one row per action (the dialog
 * and Settings), or only the shortcuts in `only` (the welcome).
 */
export function ShortcutList({ only }: { only?: readonly ShortcutName[] }) {
  return (
    <dl className="shortcuts">
      {shortcutGroups(only).map(({ keys, label }) => (
        <div key={label}>
          <dt>
            {keys.map((key, index) => (
              <Fragment key={key}>
                {index > 0 && <span className="shortcut-or">{t("shortcuts.or")}</span>}
                <kbd>{formatKeys(key)}</kbd>
              </Fragment>
            ))}
          </dt>
          <dd>{t(label)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title={t("shortcuts.title")} onClose={onClose} closeButton className="dialog-wide">
      <ShortcutList />
    </Dialog>
  );
}
