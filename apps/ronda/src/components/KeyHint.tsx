/**
 * A keyboard shortcut hint printed on a key. It is small and set in the figure face, but at full ink
 * so it keeps its contrast. It shows from 640 px up, where a keyboard is likely; screen readers hear the
 * shortcut from the button's `aria-keyshortcuts` instead.
 */
export function KeyHint({ keys }: { keys: string }) {
  return (
    <kbd
      aria-hidden="true"
      className="hidden rounded-xs border border-current px-1 font-mono text-xs leading-4 font-normal tracking-normal normal-case sm:inline-block"
    >
      {keys}
    </kbd>
  );
}
