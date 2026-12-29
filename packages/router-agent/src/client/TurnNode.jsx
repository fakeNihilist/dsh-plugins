import React from 'react';
import { Tip } from './Tooltip.jsx';

/** Read-only canvas node for one completed turn of a Session. */
export function TurnNode({ node, active, dim, locked = false, onActivate }) {
  const label = String(node.label ?? '').trim() || `第 ${node.turn} 轮`;
  const time = String(node.timeLabel ?? '').trim();
  const meta = [`T${node.turn}`, label, time].filter(Boolean).join(' · ');
  return (
    <Tip asChild label={meta}>
      <div
        className="dra-turn"
        data-turn-id={node.id}
        data-session-id={node.sessionId}
        data-turn={node.turn}
        data-active={active ? 'true' : 'false'}
        data-dim={dim ? 'true' : 'false'}
        data-locked={locked ? 'true' : undefined}
        style={{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.w}px`, height: `${node.h}px` }}
        role="button"
        tabIndex={locked ? -1 : 0}
        aria-disabled={locked || undefined}
        aria-pressed={active}
        aria-label={meta}
        onClick={(event) => {
          event.stopPropagation();
          if (locked) return;
          onActivate?.();
        }}
        onKeyDown={(event) => {
          if (locked) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onActivate?.();
          }
        }}
      >
        <span className="dra-turn-badge">T{node.turn}</span>
        <span className="dra-turn-label">{label}</span>
        {time ? <span className="dra-turn-time">{time}</span> : null}
      </div>
    </Tip>
  );
}
