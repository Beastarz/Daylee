import { useEffect, useRef } from "react";
import { PAGES } from "./pages";

type Props = { open: boolean; current: string; onClose: () => void; onPage: (path: string) => void };

export function Sidebar({ open, current, onClose, onPage }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal(); // the browser handles Escape and keeps focus inside
    else dialog.current?.close();
  }, [open]);

  return (
    <dialog ref={dialog} className="sidebar" aria-label="Menu" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <div className="sidebar-body">
        <div className="sidebar-head">
          <img src="/icon.svg" alt="" width="36" height="36" />
          <button className="icon-button" onClick={onClose} aria-label="Close menu">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
        <nav>
          {PAGES.map(({ path, label }) => (
            <button key={path} className="menu-item" aria-current={path === current ? "page" : undefined} onClick={() => onPage(path)}>
              {label}
            </button>
          ))}
        </nav>
      </div>
    </dialog>
  );
}
