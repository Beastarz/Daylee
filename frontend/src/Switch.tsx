import type { ReactNode } from "react";

export const Switch = ({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) => (
  <button className="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
    {children}
    <span className="switch-track" aria-hidden="true" />
  </button>
);
