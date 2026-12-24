import React, {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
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
  const tipRef = useRef(null);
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
      // Measure twice: getBoundingClientRect is in rendered screen pixels,
      // while absolute left/top are in the panel's local CSS pixels.
      const scaleX = panelRect.width / Math.max(1, panel.offsetWidth);
      const scaleY = panelRect.height / Math.max(1, panel.offsetHeight);
      const center = (rect.left + rect.width / 2 - panelRect.left) / scaleX;
      const above = (rect.top - panelRect.top) / scaleY;
      const below = (panelRect.bottom - rect.bottom) / scaleY;
      const side = above < 42 && below > above ? 'bottom' : 'top';
      setPlacement({
        anchorCenter: center,
        panelWidth: panel.offsetWidth || panelRect.width,
        left: center,
        arrow: null,
        top: side === 'top' ? above - 8 : (rect.bottom - panelRect.top) / scaleY + 8,
        side,
      });
      setOpen(true);
    }, 140);
  }, [text]);

  // Clamp the bubble using its real measured width, not a worst-case guess.
  // The arrow has its own position so it keeps pointing at the anchor even
  // when the bubble must shift inward near a panel edge.
  useLayoutEffect(() => {
    if (!open || !placement) return;
    const tip = tipRef.current;
    const width = tip?.offsetWidth ?? 0;
    if (!width) return;
    const half = width / 2;
    const minCenter = half + 8;
    const maxCenter = Math.max(minCenter, placement.panelWidth - half - 8);
    const left = Math.min(Math.max(placement.anchorCenter, minCenter), maxCenter);
    const arrow = Math.min(
      Math.max(placement.anchorCenter - (left - half), 10),
      Math.max(10, width - 10),
    );
    if (Math.abs(placement.left - left) > 0.01 || Math.abs(Number(placement.arrow) - arrow) > 0.01) {
      setPlacement((current) => (
        current ? { ...current, left, arrow } : current
      ));
    }
  }, [open, placement?.anchorCenter, placement?.panelWidth, text]);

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
              ref={tipRef}
              id={tipId}
              className="dra-tip"
              role="tooltip"
              data-side={placement.side}
              style={{
                left: placement.left,
                top: placement.top,
                '--dra-tip-arrow': typeof placement.arrow === 'number' ? `${placement.arrow}px` : '50%',
              }}
            >
              {text}
            </span>,
            panel,
          )
        : null}
    </>
  );
}
