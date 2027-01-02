/**
 * Focus helpers for modal dialogs. Kept free of React so the cycling rule can
 * be unit-tested under Node.
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable="true"]',
  '[tabindex]',
].join(',');

/**
 * Next index when Tab / Shift+Tab cycles inside a list of `count` tabbable
 * elements. `current` is -1 when focus sits on the dialog container itself.
 */
export function cycleFocusIndex(current, count, backwards = false) {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return backwards ? count - 1 : 0;
  if (backwards) return current === 0 ? count - 1 : current - 1;
  return current === count - 1 ? 0 : current + 1;
}

/** Tabbable descendants of `root`, in DOM order. */
export function tabbableElements(root) {
  if (!root?.querySelectorAll) return [];
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.disabled) return false;
    if (element.tabIndex < 0) return false;
    if (element.getAttribute('aria-hidden') === 'true') return false;
    // The hidden attribute / inert ancestor keeps controls out of the tab
    // order even when their computed display is not none.
    if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(element) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) {
      return false;
    }
    return true;
  });
}
