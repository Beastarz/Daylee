// Display settings. They live in this browser, not in the journal.
export type TextSize = "small" | "normal" | "large";
export type Settings = { textSize: TextSize; showPeople: boolean };

export const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: "small", label: "Small" },
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
];
const TEXT_KEY = "text-size";
const PEOPLE_KEY = "calendar:people";

export function loadSettings(): Settings {
  const stored = localStorage.getItem(TEXT_KEY);
  return {
    textSize: TEXT_SIZES.find((s) => s.value === stored)?.value ?? "normal",
    showPeople: localStorage.getItem(PEOPLE_KEY) === "on",
  };
}

export function storeSettings({ textSize, showPeople }: Settings) {
  localStorage.setItem(TEXT_KEY, textSize);
  localStorage.setItem(PEOPLE_KEY, showPeople ? "on" : "off");
  document.documentElement.dataset.text = textSize; // styles.css sets the root size from it
}
