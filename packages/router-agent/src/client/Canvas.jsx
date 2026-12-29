import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NodeCard } from './NodeCard.jsx';
import { TurnNode } from './TurnNode.jsx';
import { Tip } from './Tooltip.jsx';
import { CollapseTurnsIcon, FitIcon, MinusIcon, PlusIcon, RecentIcon, ResetIcon } from './icons.jsx';
import { edgePath, zoomViewAt } from './layout.js';

const EMPTY_SET = new Set();

export function Canvas({
  layout,
  view,
  setView,
  selectedId,
  pendingIds,
  compactingIds = EMPTY_SET,
  newIds,
  search,
  showTurns = false,
  activeTurn = null,
  collapsedTurns = EMPTY_SET,
  allTurnsCollapsed = false,
  onToggleAllTurns,
  onToggleSessionTurns,
  onActivateTurn,
  onSelect,
  onOpen,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onViewportChange,
  onFit,
  onLatest,
  onResetLayout,
  resettingLayout = false,
}) {
  const canvasRef = useRef(null);
  const [viewport, setViewport] = useState({ width: 900, height: 700 });
  const [panning, setPanning] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const panRef = useRef(null);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      setViewport(next);
      onViewportChange?.(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onViewportChange]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      // Functional updates accumulate every wheel tick, even before React
      // commits the previous one, and keep the point under the pointer fixed.
      setView((current) => zoomViewAt(current, factor, px, py));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [setView]);

  const onPointerDown = useCallback(
    (event) => {
      if (event.button !== 0) return;
      const target = event.target;
      if (target.closest?.('.dra-node, .dra-turn, .dra-detail, .dra-zoom, .dra-proposal, .dra-modal, button, select, input, textarea')) {
        return;
      }
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
        z: viewRef.current.z,
        moved: false,
      };
      setPanning(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [],
  );

  const onPointerMove = useCallback((event) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    if (!pan.moved) {
      if (Math.hypot(event.clientX - pan.startX, event.clientY - pan.startY) <= 4) return;
      pan.moved = true;
    }
    setView({
      x: pan.viewX + event.clientX - pan.startX,
      y: pan.viewY + event.clientY - pan.startY,
      z: pan.z,
    });
  }, [setView]);

  const zoomBy = useCallback((factor) => {
    const element = canvasRef.current;
    const width = element?.clientWidth || viewport.width || 900;
    const height = element?.clientHeight || viewport.height || 700;
    setView((current) => zoomViewAt(current, factor, width / 2, height / 2));
  }, [setView, viewport.width, viewport.height]);

  const endPan = useCallback((event) => {
    const pan = panRef.current;
    panRef.current = null;
    setPanning(false);
    // A click (not a pan drag) on empty canvas clears the current selection.
    if (event?.type === 'pointerup' && pan && pan.pointerId === event.pointerId && !pan.moved) {
      onSelect?.(null);
    }
  }, [onSelect]);

  const query = String(search ?? '').trim().toLowerCase();
  // Title hits always match; while turns are shown, a boundary label hit keeps
  // its owning Session and its whole turn chain bright too.
  const sessionMatches = (node) => {
    if (String(node?.title ?? '').toLowerCase().includes(query)) return true;
    if (!showTurns) return false;
    return (node?.boundaries ?? []).some((boundary) =>
      String(boundary?.label ?? '').toLowerCase().includes(query),
    );
  };
  const dimmed = (node) => {
    if (!query) return false;
    if ((node.kind ?? 'session') === 'turn') {
      const owner = layout.nodes.find(
        (row) => (row.kind ?? 'session') === 'session' && row.sessionId === node.sessionId,
      );
      return !owner || !sessionMatches(owner);
    }
    return !sessionMatches(node);
  };

  return (
    <div
      className="dra-canvas"
      data-canvas
      ref={canvasRef}
      data-panning={panning ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onDoubleClick={(event) => {
        if (!event.target.closest?.('.dra-node, .dra-turn')) onFit?.();
      }}
    >
      <div
        className="dra-world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
      >
        <svg
          className="dra-edges"
          width={Math.max(1, layout.width)}
          height={Math.max(1, layout.height)}
          aria-hidden
        >
          {layout.edges.map((edge) => (
            <path
              key={`${edge.from}-${edge.to}`}
              className={`dra-edge${edge.straight ? ' dra-edge-straight' : ''}`}
              data-kind={edge.kind ?? 'session'}
              data-straight={edge.straight ? 'true' : undefined}
              data-routed={edge.routed ? 'true' : undefined}
              d={edgePath(edge, layout.mode)}
              data-dim={dimmed(layout.nodes.find((node) => node.id === edge.from)) || dimmed(layout.nodes.find((node) => node.id === edge.to)) ? 'true' : 'false'}
            />
          ))}
        </svg>
        {layout.nodes.map((node) => {
          if (node.kind === 'turn') {
            const active =
              activeTurn?.sessionId === node.sessionId &&
              Number(activeTurn?.turn) === Number(node.turn);
            return (
              <TurnNode
                key={node.id}
                node={node}
                active={active}
                dim={dimmed(node)}
                locked={compactingIds.has(node.sessionId)}
                onActivate={() => onActivateTurn?.(node.sessionId, Number(node.turn))}
              />
            );
          }
          const hasTurns = (node.boundaryCount ?? node.boundaries?.length ?? 0) > 0;
          return (
            <NodeCard
              key={node.sessionId}
              node={node}
              x={node.x}
              y={node.y}
              selected={selectedId === node.sessionId}
              pending={pendingIds.has(node.sessionId)}
              compacting={compactingIds.has(node.sessionId)}
              isNew={newIds.has(node.sessionId)}
              dim={dimmed(node)}
              zoom={view.z}
              turnToggle={showTurns && hasTurns ? {
                collapsed: collapsedTurns.has(node.sessionId),
                onToggle: () => onToggleSessionTurns?.(node.sessionId),
              } : null}
              onSelect={onSelect}
              onOpen={onOpen}
              onDragStart={onDragStart}
              onDragMove={onDragMove}
              onDragEnd={onDragEnd}
              onDragCancel={onDragCancel}
            />
          );
        })}
      </div>
      <div className="dra-zoom">
        <Tip asChild label="缩小">
          <button
            className="dra-icon-btn"
            type="button"
            aria-label="缩小"
            onClick={() => zoomBy(1 / 1.15)}
          >
            <MinusIcon width={14} height={14} />
          </button>
        </Tip>
        <span className="dra-zoom-label">{Math.round(view.z * 100)}%</span>
        <Tip asChild label="放大">
          <button
            className="dra-icon-btn"
            type="button"
            aria-label="放大"
            onClick={() => zoomBy(1.15)}
          >
            <PlusIcon width={14} height={14} />
          </button>
        </Tip>
        <Tip asChild label="适应画布">
          <button className="dra-icon-btn" type="button" aria-label="适应画布" onClick={onFit}>
            <FitIcon width={14} height={14} />
          </button>
        </Tip>
        <Tip asChild label="重置布局">
          <button
            className="dra-icon-btn"
            type="button"
            aria-label="重置布局"
            data-reset-layout
            disabled={resettingLayout}
            onClick={() => onResetLayout?.()}
          >
            <ResetIcon width={14} height={14} />
          </button>
        </Tip>
        <Tip asChild label="回到最近">
          <button className="dra-icon-btn" type="button" aria-label="回到最近" onClick={onLatest}>
            <RecentIcon width={14} height={14} />
          </button>
        </Tip>
        {showTurns ? (
          <Tip asChild label={allTurnsCollapsed ? '展开全部轮次' : '收起全部轮次'}>
            <button
              className="dra-icon-btn"
              type="button"
              aria-label={allTurnsCollapsed ? '展开全部轮次' : '收起全部轮次'}
              data-collapse-turns={allTurnsCollapsed ? 'true' : 'false'}
              onClick={() => onToggleAllTurns?.()}
            >
              <CollapseTurnsIcon width={15} height={15} collapsed={allTurnsCollapsed} />
            </button>
          </Tip>
        ) : null}
      </div>
    </div>
  );
}
