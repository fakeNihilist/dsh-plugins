import React, { useRef, useState } from 'react';
import { Tip } from './Tooltip.jsx';
import { ChevronDownIcon, ChevronUpIcon } from './icons.jsx';

function level(percent) {
  if (percent === null || percent === undefined) return 'ok';
  if (percent >= 85) return 'high';
  if (percent >= 60) return 'warn';
  return 'ok';
}

/** Compact ring gauge for context usage; compression lives in the detail panel. */
function ContextRing({ percent }) {
  const known = percent !== null && percent !== undefined;
  const value = Math.min(100, Math.max(0, known ? percent : 0));
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  return (
    <Tip asChild label={known ? `上下文 ${percent}%` : '上下文未知'}>
      <span
        className="dra-ring"
        data-level={level(percent)}
        data-known={known ? 'true' : 'false'}
      >
        <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden="true">
          <circle className="dra-ring-track" cx="9" cy="9" r={radius} />
          {known ? (
            <circle
              className="dra-ring-fill"
              cx="9"
              cy="9"
              r={radius}
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={circumference * (1 - value / 100)}
              transform="rotate(-90 9 9)"
            />
          ) : null}
        </svg>
      </span>
    </Tip>
  );
}

export function NodeCard({
  node,
  x,
  y,
  selected,
  pending,
  compacting = false,
  isNew,
  dim,
  turnToggle,
  zoom = 1,
  onSelect,
  onOpen,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
}) {
  const percent = node.context?.percent;
  const status = compacting ? '正在压缩上下文' : node.running ? '正在运行' : '空闲';
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);

  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already be released when the pointer leaves.
    }
    if (!drag.moved) return;
    setDragging(false);
    if (cancelled) {
      suppressClickRef.current = false;
      onDragCancel?.(node.sessionId);
      return;
    }
    suppressClickRef.current = true;
    // The browser emits a trailing click right after pointerup; ignore only
    // that one. Timers also clear the flag when no synthetic click follows.
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
    onDragEnd?.(
      node.sessionId,
      drag.originX + (event.clientX - drag.startX) / drag.zoom,
      drag.originY + (event.clientY - drag.startY) / drag.zoom,
    );
  };

  return (
    <div
      className="dra-node"
      data-session-id={node.sessionId}
      data-selected={selected ? 'true' : 'false'}
      data-pending={pending ? 'true' : 'false'}
      data-compacting={compacting ? 'true' : 'false'}
      data-running={node.running ? 'true' : 'false'}
      data-new={isNew ? 'true' : 'false'}
      data-dim={dim ? 'true' : 'false'}
      data-blocked={node.dispatchBlocked ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      data-turns-collapsed={turnToggle?.collapsed ? 'true' : undefined}
      style={{ left: `${x}px`, top: `${y}px` }}
      role="button"
      tabIndex={compacting ? -1 : 0}
      aria-busy={compacting || undefined}
      aria-disabled={compacting || undefined}
      aria-label={
        compacting
          ? `${node.title}，正在压缩上下文`
          : node.dispatchBlocked
            ? `${node.title}，不再交给该会话`
            : node.title
      }
      onPointerDown={(event) => {
        if (compacting) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.button !== 0) return;
        if (event.target.closest?.('button, a, input, textarea, select')) return;
        event.stopPropagation();
        suppressClickRef.current = false;
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: x,
          originY: y,
          zoom: Number(zoom) || 1,
          moved: false,
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved) {
          if (Math.hypot(dx, dy) < 4) return;
          drag.moved = true;
          setDragging(true);
          onDragStart?.(node.sessionId);
        }
        event.preventDefault();
        onDragMove?.(node.sessionId, drag.originX + dx / drag.zoom, drag.originY + dy / drag.zoom);
      }}
      onPointerUp={(event) => finishDrag(event, false)}
      onPointerCancel={(event) => finishDrag(event, true)}
      onLostPointerCapture={(event) => {
        if (dragRef.current?.pointerId === event.pointerId) finishDrag(event, true);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (compacting) return;
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (dragRef.current) return;
        onSelect?.(node.sessionId);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (compacting) return;
        onOpen?.(node.sessionId);
      }}
      onKeyDown={(event) => {
        if (compacting || event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect?.(node.sessionId);
        }
      }}
    >
      <div className="dra-node-top">
        <div className="dra-node-title">{node.title}</div>
        {turnToggle ? (
          <Tip asChild label={turnToggle.collapsed ? '展开轮次' : '收起轮次'}>
            <button
              className="dra-node-turn-toggle"
              type="button"
              aria-label={turnToggle.collapsed ? '展开轮次' : '收起轮次'}
              aria-expanded={!turnToggle.collapsed}
              disabled={compacting}
              data-node-turn-toggle
              onClick={(event) => {
                event.stopPropagation();
                if (compacting) return;
                turnToggle.onToggle?.();
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              {turnToggle.collapsed
                ? <ChevronUpIcon width={13} height={13} />
                : <ChevronDownIcon width={13} height={13} />}
            </button>
          </Tip>
        ) : null}
        {compacting ? (
          <span className="dra-node-loading" role="status" aria-label={status}>
            <span className="dra-spin dra-spin-sm" aria-hidden="true" />
            <span>压缩中…</span>
          </span>
        ) : (
          <Tip asChild label={status}>
            <span
              className="dra-node-dot"
              role="img"
              aria-label={status}
            />
          </Tip>
        )}
      </div>
      <div className="dra-node-meta">
        <span>{node.lastActiveLabel}</span>
        <span className="dra-spacer" />
        <span className="dra-ctx">
          <ContextRing percent={percent} />
          <span className="dra-ctx-text">
            {percent === null || percent === undefined ? '—' : `${percent}%`}
          </span>
        </span>
      </div>
    </div>
  );
}
