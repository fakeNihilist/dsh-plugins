import React, { useEffect, useRef, useState } from 'react';
import { Tip } from './Tooltip.jsx';
import { CloseIcon, CompressIcon, StopIcon } from './icons.jsx';

function tokens(value) {
  if (value === null || value === undefined) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function level(percent) {
  if (percent === null || percent === undefined) return 'ok';
  if (percent >= 85) return 'high';
  if (percent >= 60) return 'warn';
  return 'ok';
}

export function Detail({
  session,
  onOpen,
  onCompress,
  onStop,
  onRename,
  onClose,
  canCompress = true,
  compacting = false,
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  const editingRef = useRef(false);
  useEffect(() => {
    editingRef.current = false;
    setTitle(session.title);
    setEditing(false);
  }, [session.sessionId, session.title]);
  const percent = session.context?.percent;
  const startEditing = () => {
    if (compacting) return;
    editingRef.current = true;
    setTitle(session.title);
    setEditing(true);
  };
  // Enter commits, Escape cancels and blur saves. The ref makes that one
  // decision per edit so an unmount blur cannot submit twice or after Escape.
  const finishEditing = (save) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (!save) {
      setTitle(session.title);
      return;
    }
    const clean = title.trim();
    if (clean && clean !== session.title) onRename?.(session.sessionId, clean);
  };
  return (
    <aside className="dra-detail" data-detail aria-label="会话详情">
      <div className="dra-detail-head">
        {editing ? (
          <input
            className="dra-input dra-grow"
            value={title}
            autoFocus
            disabled={compacting}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => finishEditing(true)}
            onKeyDown={(event) => {
              if (event.nativeEvent?.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                finishEditing(true);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                finishEditing(false);
              }
            }}
            aria-label="会话名称"
          />
        ) : (
          <Tip asChild label="双击重命名">
            <div
              className="dra-detail-title"
              onDoubleClick={startEditing}
            >
              {session.title}
            </div>
          </Tip>
        )}
        <Tip asChild label="关闭">
          <button className="dra-icon-btn" type="button" aria-label="关闭详情" onClick={onClose}>
            <CloseIcon width={14} height={14} />
          </button>
        </Tip>
      </div>
      <div className="dra-detail-meta">
        {compacting ? '压缩中…' : session.running ? '运行中' : '空闲'} · {session.turns} 轮 · {session.lastActiveLabel}
      </div>
      {session.dispatchBlocked ? (
        <div className="dra-detail-blocked" data-dispatch-blocked>
          不再交给该会话
        </div>
      ) : null}

      <div className="dra-detail-row">
        <button className="dra-btn dra-btn-primary dra-grow" type="button" disabled={compacting} onClick={() => onOpen?.(session.sessionId)}>
          打开会话
        </button>
        {!editing ? (
          <button className="dra-btn" type="button" disabled={compacting} onClick={startEditing}>
            重命名
          </button>
        ) : null}
      </div>

      <div className="dra-detail-section">
        <div className="dra-detail-label">上下文</div>
        <div className="dra-detail-row">
          <div className="dra-grow">
            <div className="dra-ctx-text">
              {tokens(session.context?.usedTokens)} / {tokens(session.context?.limitTokens)}
              {percent === null || percent === undefined ? ' · 未知' : ` · ${percent}%`}
            </div>
            <div className="dra-ctx-bar" style={{ width: '100%', marginTop: 6 }} data-level={level(percent)}>
              <i style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }} />
            </div>
          </div>
          <Tip asChild label="压缩上下文">
            <button
              className="dra-btn dra-btn-sm"
              type="button"
              disabled={!canCompress || compacting || percent === null || percent === undefined}
              onClick={() => onCompress?.(session)}
            >
              {compacting ? (
                <span className="dra-spin dra-spin-sm" aria-hidden="true" />
              ) : (
                <CompressIcon width={12} height={12} />
              )}
              {compacting ? '压缩中…' : '压缩'}
            </button>
          </Tip>
        </div>
      </div>

      <div className="dra-detail-section">
        <Tip asChild label="停止跟踪；子会话移到顶层">
          <button
            className="dra-btn dra-btn-danger"
            type="button"
            disabled={compacting}
            onClick={() => onStop?.(session)}
          >
            <StopIcon width={13} height={13} />
            不再跟踪
          </button>
        </Tip>
      </div>
    </aside>
  );
}
