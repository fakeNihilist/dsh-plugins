import React, {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

function assignRef(ref, node) {
  if (typeof ref === 'function') ref(node);
  else if (ref && typeof ref === 'object') ref.current = node;
}

/**
 * Theme-aware hover/focus tooltip.
 *
 * Native `title` attributes are painted by the OS and ignore the panel theme.
 * This component renders a styled bubble inside the panel and flips it below
 * the anchor when there is not enough room above. `asChild` attaches the
 * tooltip handlers to the single child element, which preserves absolute
 * positioning for canvas nodes and dialogs.
 */
export function Tip({ label, children, asChild = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState(null);
  const anchorRef = useRef(null);
  const timerRef = useRef(0);
  const tipId = `dra-tip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const text = label === null || label === undefined ? '' : String(label);

  const show = useCallback(() => {
    if (!text) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const anchor = anchorRef.current;
      const panel = anchor?.closest?.('.dra');
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const half = Math.min(140, Math.max(60, (panelRect.width - 16) / 2));
      const center = rect.left - panelRect.left + rect.width / 2;
      const above = rect.top - panelRect.top;
      const below = panelRect.bottom - rect.bottom;
      const side = above < 42 && below > above ? 'bottom' : 'top';
      setPlacement({
        left: Math.min(Math.max(center, half + 8), Math.max(half + 8, panelRect.width - half - 8)),
        top: side === 'top' ? rect.top - panelRect.top - 8 : rect.bottom - panelRect.top + 8,
        side,
      });
      setOpen(true);
    }, 140);
  }, [text]);

  const hide = useCallback(() => {
    window.clearTimeout(timerRef.current);
    setOpen(false);
  }, []);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  if (!text) return children;

  let anchor = children;
  if (asChild && isValidElement(children)) {
    const child = Children.only(children);
    const childProps = child.props ?? {};
    const childRef = childProps.ref ?? child.ref;
    anchor = cloneElement(child, {
      ref: (node) => {
        anchorRef.current = node;
        assignRef(childRef, node);
      },
      onMouseEnter: (event) => {
        childProps.onMouseEnter?.(event);
        show();
      },
      onMouseLeave: (event) => {
        childProps.onMouseLeave?.(event);
        hide();
      },
      onFocus: (event) => {
        childProps.onFocus?.(event);
        show();
      },
      onBlur: (event) => {
        childProps.onBlur?.(event);
        hide();
      },
      'aria-describedby': open ? tipId : childProps['aria-describedby'],
    });
  } else {
    anchor = (
      <span
        ref={anchorRef}
        className={`dra-tip-anchor ${className}`.trim()}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
    );
  }

  const panel = open && placement ? anchorRef.current?.closest?.('.dra') : null;

  return (
    <>
      {anchor}
      {panel && placement
        ? createPortal(
            <span
              id={tipId}
              className="dra-tip"
              role="tooltip"
              data-side={placement.side}
              style={{ left: placement.left, top: placement.top }}
            >
              {text}
            </span>,
            panel,
          )
        : null}
    </>
  );
}