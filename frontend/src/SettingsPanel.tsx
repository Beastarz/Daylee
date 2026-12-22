import { useEffect, useRef, useState } from "react";
import { type About, getAbout } from "./api";
import { type Settings, TEXT_SIZES } from "./settings";
import { Switch } from "./Switch";

type Props = { settings: Settings; onChange: (settings: Settings) => void };

/** The logo in the bottom left corner, and the settings it opens. */
export function SettingsPanel({ settings, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState<About | null>(null);

  useEffect(() => {
    if (!open) {
      dialog.current?.close();
      return;
    }
    dialog.current?.showModal(); // the browser handles Escape and keeps focus inside
    getAbout().then(setAbout, () => setAbout(null)); // only information: the settings work without it
  }, [open]);

  return (
    <>
      <button className="logo-button" aria-label="Settings" title="Settings" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <img src="/icon.svg" alt="" width="40" height="40" />
      </button>
      <dialog
        ref={dialog}
        className="settings"
        aria-labelledby="settings-title"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialog.current && setOpen(false)}
      >
        <div className="settings-body">
          <div className="settings-head">
            <h2 id="settings-title">Settings</h2>
            <button className="icon-button" onClick={() => setOpen(false)} aria-label="Close settings">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
          <div className="setting" role="group" aria-labelledby="text-size-label">
            <span id="text-size-label">Text size</span>
            <div className="segments">
              {TEXT_SIZES.map(({ value, label }) => (
                <button key={value} aria-pressed={settings.textSize === value} onClick={() => onChange({ ...settings, textSize: value })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <Switch on={settings.showPeople} onChange={(showPeople) => onChange({ ...settings, showPeople })}>
            Show people on the calendar
          </Switch>
          {about && (
            <dl className="about">
              <dt>Model</dt>
              <dd>{about.model}</dd>
              <dt>Your journal is stored in</dt>
              <dd>{about.data_dir}</dd>
            </dl>
          )}
        </div>
      </dialog>
    </>
  );
}
