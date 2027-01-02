import React, { useState } from 'react';
import { Select } from './Select.jsx';
import { Tip } from './Tooltip.jsx';
import { FileIcon } from './icons.jsx';
import { formatBytes } from './format.js';

const ACTION_LABEL = {
  route: '继续',
  fork: '分叉',
  new: '新建',
  ask: '确认',
};

const NEW_TARGET = '__new__';

const PLAN_LABEL = (value) => (value ? '计划' : '标准');
const PERMISSION_LABEL = (value) =>
  value === 'read-only'
    ? '只读'
    : value === 'danger-full-access'
      ? '完全访问'
      : value === 'workspace-write'
        ? '工作区'
        : '未知';

/** Concise before -> after settings delta for a route proposal. */
function routeSettingDelta(proposal) {
  const planKnown = proposal.targetPlan !== null && proposal.targetPlan !== undefined;
  const permissionKnown =
    proposal.targetPermissions !== null && proposal.targetPermissions !== undefined;
  if (!planKnown || !permissionKnown) return null;
  const planAfter = proposal.composer?.mode === 'plan';
  const permissionAfter = proposal.composer?.permissions ?? 'workspace-write';
  if (planAfter === proposal.targetPlan && permissionAfter === proposal.targetPermissions) return null;
  return `${PLAN_LABEL(proposal.targetPlan)} · ${PERMISSION_LABEL(proposal.targetPermissions)} → ${PLAN_LABEL(planAfter)} · ${PERMISSION_LABEL(permissionAfter)}`;
}

function settingsLabel(proposal) {
  return `${PLAN_LABEL(proposal.composer?.mode === 'plan')} · ${PERMISSION_LABEL(proposal.composer?.permissions ?? 'workspace-write')}`;
}

export function ProposalCard({
  proposal,
  target,
  sessions = [],
  index = 0,
  total = 1,
  busy,
  mergeCount = 1,
  onConfirm,
  onChoose,
  onAbandon,
  onAnswer,
  onRetry,
  onRetarget,
}) {
  const [answer, setAnswer] = useState('');
  const [revising, setRevising] = useState(false);
  const [note, setNote] = useState('');
  const [retargeting, setRetargeting] = useState(false);
  if (!proposal) return null;
  const fork = proposal.action === 'fork';
  const ask = proposal.action === 'ask';
  const route = proposal.action === 'route';
  const delta = route ? routeSettingDelta(proposal) : null;
  const sessionOptions = [
    { value: NEW_TARGET, label: '新会话' },
    ...sessions.map((row) => ({
      value: row.sessionId,
      label: row.title,
    })),
  ];
  const targetLabel =
    proposal.action === 'new'
      ? proposal.title || '新会话'
      : ask
        ? proposal.question
        : proposal.targetTitle ?? proposal.targetSessionId ?? '未知目标';
  const showSettings = !ask;
  return (
    <div
      className="dra-proposal"
      data-proposal
      data-action={proposal.action}
      data-auto={proposal.auto ? 'true' : 'false'}
    >
      <div className="dra-proposal-head">
        <span className="dra-badge dra-action-badge" data-action={proposal.action}>
          {ACTION_LABEL[proposal.action] ?? proposal.action}
        </span>
        <span className="dra-proposal-title">{proposal.summary}</span>
        <span className="dra-spacer" />
        {total > 1 ? <span className="dra-badge dra-queue-badge">{index + 1}/{total}</span> : null}
        {proposal.splitPoint ? <span className="dra-badge dra-queue-badge">分点</span> : null}
        {proposal.manual ? <span className="dra-badge dra-queue-badge">手动</span> : null}
        {proposal.auto ? <span className="dra-badge" data-tone="warn">自动</span> : null}
      </div>

      <div className="dra-proposal-blocks">
        {proposal.task ? (
          <div className="dra-proposal-block dra-proposal-task" data-block="task">
            <span className="dra-block-label">任务</span>
            <p>{proposal.task}</p>
          </div>
        ) : null}

        {proposal.action === 'new' && proposal.handoff ? (
          <div className="dra-proposal-block dra-proposal-handoff" data-block="handoff">
            <span className="dra-block-label">交接包</span>
            <p>{proposal.handoff}</p>
          </div>
        ) : null}

        {proposal.attachments?.length ? (
          <div className="dra-proposal-block dra-proposal-files" data-block="files">
            <span className="dra-block-label">附件</span>
            <div className="dra-file-list">
              {proposal.attachments.map((item) => (
                <Tip
                  asChild
                  key={item.id ?? item.name}
                  label={`${item.name} · ${formatBytes(item.size)}`}
                >
                  <span className="dra-file-chip">
                    <FileIcon width={13} height={13} />
                    <span className="dra-file-name">{item.name}</span>
                    <span className="dra-file-size">{formatBytes(item.size)}</span>
                  </span>
                </Tip>
              ))}
            </div>
          </div>
        ) : null}

        <div className="dra-proposal-facts">
          <div className="dra-proposal-fact" data-fact="target">
            <span className="dra-fact-label">{ask ? '问题' : '目标'}</span>
            <Tip asChild label={targetLabel}>
              <span className="dra-fact-value">{targetLabel}</span>
            </Tip>
            {mergeCount > 1 ? (
              <Tip asChild label="同会话的分点会合并成一条任务发送">
                <span className="dra-proposal-merge">合并 {mergeCount} 点</span>
              </Tip>
            ) : null}
            {route && target?.running ? (
              <Tip asChild label="目标正在运行，确认后排队">
                <span className="dra-proposal-queue">排队</span>
              </Tip>
            ) : null}
          </div>
          {showSettings ? (
            <div className="dra-proposal-fact" data-fact="settings">
              <span className="dra-fact-label">设置</span>
              <span className="dra-fact-value">{settingsLabel(proposal)}</span>
            </div>
          ) : null}
          {delta ? (
            <div className="dra-proposal-fact dra-proposal-delta" data-fact="delta">
              <span className="dra-fact-label">变更</span>
              <span className="dra-fact-value">{delta}</span>
            </div>
          ) : null}
        </div>

        {proposal.reason ? (
          <div className="dra-proposal-block dra-proposal-reason" data-block="reason">
            <span className="dra-block-label">依据</span>
            <p>{proposal.reason}</p>
          </div>
        ) : null}

        {fork && target?.boundaries?.length ? (
          <div className="dra-detail-row dra-proposal-row">
            <Select
              className="dra-grow"
              value={String(proposal.atSeq ?? '')}
              onChange={(next) => onChoose?.(proposal, Number(next))}
              options={target.boundaries.map((item) => ({
                value: String(item.atSeq),
                label: `T${item.turn} · ${item.label}`,
              }))}
              ariaLabel="分叉点"
              menuMinWidth={260}
            />
            {target.boundaryCount > target.boundaries.length ? (
              <span className="dra-field-help">最近 {target.boundaries.length} 轮</span>
            ) : null}
          </div>
        ) : null}

        {retargeting && !ask ? (
          <div className="dra-proposal-row">
            <Select
              className="dra-grow"
              value={proposal.action === 'new' ? NEW_TARGET : proposal.targetSessionId ?? ''}
              onChange={(next) => {
                setRetargeting(false);
                onRetarget?.(proposal, next === NEW_TARGET ? null : next);
              }}
              options={sessionOptions}
              placeholder="选择目标"
              ariaLabel="新的目标会话"
              menuMinWidth={260}
            />
          </div>
        ) : null}

        {revising ? (
          <div className="dra-proposal-row">
            <input
              className="dra-input dra-grow"
              value={note}
              placeholder="原因（可选）"
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !busy) onRetry?.(proposal, note.trim());
              }}
              aria-label="重试说明"
            />
            <button
              className="dra-btn dra-btn-primary dra-btn-sm"
              type="button"
              disabled={busy}
              onClick={() => onRetry?.(proposal, note.trim())}
            >
              重试
            </button>
            <button className="dra-btn dra-btn-ghost dra-btn-sm" type="button" onClick={() => setRevising(false)}>
              取消
            </button>
          </div>
        ) : null}
      </div>

      <div className="dra-proposal-actions">
        {ask ? (
          <>
            {proposal.options?.length ? (
              proposal.options.map((option, index) => (
                <button
                  className="dra-btn dra-btn-sm"
                  type="button"
                  key={`${index}:${option}`}
                  disabled={busy}
                  onClick={() => onAnswer?.(proposal, option)}
                >
                  {option}
                </button>
              ))
            ) : (
              <>
                <input
                  className="dra-input"
                  value={answer}
                  placeholder="回答"
                  onChange={(event) => setAnswer(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !busy && answer.trim()) {
                      onAnswer?.(proposal, answer.trim());
                    }
                  }}
                  aria-label="回答 Router"
                />
                <button
                  className="dra-btn dra-btn-primary dra-btn-sm"
                  type="button"
                  disabled={!answer.trim() || busy}
                  onClick={() => onAnswer?.(proposal, answer.trim())}
                >
                  回答
                </button>
              </>
            )}
            {onRetry && !revising && !proposal.manual ? (
              <button
                className="dra-btn dra-btn-ghost dra-btn-sm"
                type="button"
                disabled={busy}
                onClick={() => setRevising(true)}
              >
                重试
              </button>
            ) : null}
          </>
        ) : (
          <>
            <button
              className="dra-btn dra-btn-ghost dra-btn-sm"
              type="button"
              disabled={busy}
              onClick={() => onAbandon?.(proposal)}
            >
              取消
            </button>
            {onRetarget && !retargeting && (route || fork || proposal.action === 'new') ? (
              <button
                className="dra-btn dra-btn-ghost dra-btn-sm"
                type="button"
                disabled={busy}
                onClick={() => setRetargeting(true)}
              >
                换目标
              </button>
            ) : null}
            {onRetry && !revising && !proposal.manual ? (
              <button
                className="dra-btn dra-btn-ghost dra-btn-sm"
                type="button"
                disabled={busy}
                onClick={() => setRevising(true)}
              >
                重试
              </button>
            ) : null}
            <span className="dra-spacer" />
            <button
              className="dra-btn dra-btn-primary dra-btn-sm"
              type="button"
              disabled={busy}
              onClick={() => onConfirm?.(proposal)}
            >
              {busy ? '执行中…' : '确认发送'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
