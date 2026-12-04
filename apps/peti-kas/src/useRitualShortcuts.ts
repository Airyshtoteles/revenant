import { useEffect } from 'react';

// Ritual keyboard shortcuts: Alt+D loads the conflict demo, Alt+M starts the Merge Ritual, and Alt+K
// opens or closes the /.Kiro Blueprint. They are read from the physical key (`code`), so a keyboard
// layout or the Option key on a Mac does not change them. They stay quiet while a text field has focus.

export interface RitualShortcuts {
  readonly onDemo: () => void;
  readonly onMerge: () => void;
  readonly onBlueprint: () => void;
}

const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'image', 'color']);

/** True while the user is typing: a text field, a text area, or an editable region has focus. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

export function useRitualShortcuts(shortcuts: RitualShortcuts): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
      if (isTyping(event.target)) return;
      const action =
        event.code === 'KeyD' ? shortcuts.onDemo : event.code === 'KeyM' ? shortcuts.onMerge : event.code === 'KeyK' ? shortcuts.onBlueprint : null;
      if (action === null) return;
      // Alt+D and Alt+K also reach for the address bar in some browsers; the page takes them first.
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcuts]);
}
