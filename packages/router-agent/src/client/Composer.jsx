import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Select } from './Select.jsx';
import { Tip } from './Tooltip.jsx';
import { CloseIcon, FileIcon, PaperclipIcon } from './icons.jsx';
import { formatBytes } from './format.js';

const OPERATION_OPTIONS = [
  { value: 'workspace-write', label: '工作区内修改' },
  { value: 'danger-full-access', label: '完全访问' },
  { value: 'plan', label: '计划模式' },
];

const MANUAL_ACTIONS = [
  { value: 'route', label: '指定', tip: '发送到这个会话' },
  { value: 'fork', label: '分叉', tip: '从该会话的某一轮分叉' },
  { value: 'new', label: '新会话', tip: '新建干净会话' },
];

export function Composer({
  task,
  setTask,
  mode,
  setMode,
  permissions,
  setPermissions,
  auto,
  setAuto,
  busy,
  disabled,
  disabledReason,
  onSend,
  onManualSend,
  manualTarget,
  onClearTarget,
  planAvailable = true,
  permissionAvailable = true,
  attachments = [],
  uploads = [],
  onAddFiles,
  onRemoveAttachment,
  filesAvailable = true,
  projectControl = null,
}) {
  const [manualAction, setManualAction] = useState('route');
  const [atSeq, setAtSeq] = useState(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);
  const boundaries = manualTarget?.boundaries ?? [];
  const manual = !!manualTarget;
  const uploading = uploads.length > 0;
  const routeBlocked = !!manualTarget?.dispatchBlocked;
  const canFork = boundaries.length > 0;

  const resizeInput = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    // Let CSS min/max-height clamp the height; content beyond the maximum
    // scrolls inside the textarea instead of growing the composer forever.
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    resizeInput();
  }, [task, resizeInput]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input || typeof ResizeObserver === 'undefined') return undefined;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      resizeInput();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [resizeInput]);

  // A new selection starts from route + latest boundary; switching to fork
  // afterwards offers the same session's boundaries.
  useEffect(() => {
    if (!manualTarget) return;
    setManualAction(
      manualTarget.dispatchBlocked
        ? (manualTarget.boundaries?.length ? 'fork' : 'new')
        : 'route',
    );
    setAtSeq(manualTarget.boundaries?.at(-1)?.atSeq ?? null);
  }, [manualTarget?.sessionId]);

  useEffect(() => {
    if (routeBlocked && manualAction === 'route') setManualAction(canFork ? 'fork' : 'new');
  }, [routeBlocked, manualAction, canFork]);

  useEffect(() => {
    if (!manualTarget) return;
    if (!boundaries.some((item) => item.atSeq === atSeq)) {
      setAtSeq(boundaries.at(-1)?.atSeq ?? null);
    }
  }, [boundaries, atSeq, manualTarget]);

  const operation =
    mode === 'plan'
      ? 'plan'
      : permissions === 'danger-full-access'
        ? 'danger-full-access'
        : 'workspace-write';
  const changeOperation = (value) => {
    if (value === 'plan') {
      setMode('plan');
      setPermissions('workspace-write');
    } else {
      setMode('standard');
      setPermissions(value);
    }
  };
  const action = MANUAL_ACTIONS.find((item) => item.value === manualAction) ?? MANUAL_ACTIONS[0];
  const operationOptions = planAvailable
    ? OPERATION_OPTIONS
    : OPERATION_OPTIONS.filter((item) => item.value !== 'plan');
  const canSubmit =
    (task.trim().length > 0 || attachments.length > 0)
    && !busy
    && !disabled
    && !uploading
    && !(manual && routeBlocked && manualAction === 'route')
    && !(manual && manualAction === 'fork' && !atSeq);
  const submit = () => {
    if (!canSubmit) return;
    if (manual) {
      onManualSend?.(manualAction, manualAction === 'fork' ? atSeq : null);
    } else {
      onSend();
    }
  };
  // Files copied from the OS or a screenshot can be pasted straight into the
  // task field; they enter the same upload queue as the paperclip and drops.
  const handlePaste = (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const files = [];
    for (const item of [...(clipboard.items ?? [])]) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile?.();
      if (file) files.push(file);
    }
    if (files.length === 0) files.push(...(clipboard.files ?? []));
    if (files.length === 0) return;
    if (disabled || busy || uploading || !filesAvailable) return;
    event.preventDefault();
    onAddFiles?.(files);
  };
  return (
    <div className="dra-composer">
      {manual ? (
        <div className="dra-manual">
          <div className="dra-manual-head">
            <span className="dra-manual-label">派发</span>
            <Tip asChild label={manualTarget.title}>
              <span className="dra-manual-title">{manualTarget.title}</span>
            </Tip>
            <span className="dra-spacer" />
            <Tip asChild label="取消选择">
              <button
                className="dra-manual-clear"
                type="button"
                aria-label="取消选择"
                onClick={onClearTarget}
              >
                <CloseIcon width={12} height={12} />
              </button>
            </Tip>
          </div>
          <div className="dra-manual-actions">
            <div className="dra-seg" role="group" aria-label="派发动作">
              {MANUAL_ACTIONS.map((item) => (
                <Tip
                  key={item.value}
                  label={
                    item.value === 'fork' && !canFork
                      ? '该会话还没有已完成轮次'
                      : item.value === 'route' && routeBlocked
                        ? '该会话不再接收新任务；可从它分叉或新建会话'
                        : item.tip
                  }
                >
                  <button
                    className="dra-seg-btn"
                    type="button"
                    data-active={manualAction === item.value ? 'true' : 'false'}
                    disabled={(item.value === 'fork' && !canFork) || (item.value === 'route' && routeBlocked)}
                    onClick={() => setManualAction(item.value)}
                  >
                    {item.label}
                  </button>
                </Tip>
              ))}
            </div>
            {manualAction === 'fork' ? (
              <Select
                className="dra-fork-select"
                value={String(atSeq ?? '')}
                onChange={(next) => setAtSeq(Number(next))}
                options={boundaries.map((item) => ({
                  value: String(item.atSeq),
                  label: `T${item.turn} · ${item.label}`,
                }))}
                placeholder="分叉点"
                ariaLabel="分叉点"
                menuMinWidth={260}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {attachments.length > 0 || uploads.length > 0 ? (
        <div className="dra-composer-files" data-composer-files>
          {attachments.map((item) => (
            <span className="dra-file-chip" key={item.id} data-file-id={item.id}>
              <FileIcon width={13} height={13} />
              <Tip asChild label={`${item.name} · ${formatBytes(item.size)}`}>
                <span className="dra-file-name">{item.name}</span>
              </Tip>
              <span className="dra-file-size">{formatBytes(item.size)}</span>
              <Tip asChild label="移除">
                <button
                  className="dra-file-remove"
                  type="button"
                  aria-label={`移除 ${item.name}`}
                  onClick={() => onRemoveAttachment?.(item.id)}
                >
                  <CloseIcon width={10} height={10} />
                </button>
              </Tip>
            </span>
          ))}
          {uploads.map((item) => (
            <span className="dra-file-chip" data-uploading="true" key={item.key}>
              <span className="dra-spin dra-spin-sm" aria-hidden="true" />
              <span className="dra-file-name">{item.name}</span>
            </span>
          ))}
        </div>
      ) : null}
      <textarea
        ref={inputRef}
        value={task}
        onChange={(event) => setTask(event.target.value)}
        onPaste={handlePaste}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={disabled ? disabledReason : '输入任务…'}
        disabled={disabled}
        rows={3}
        aria-label="任务"
        data-composer-input
      />
      <div className="dra-composer-bar">
        {projectControl}
        <Select
          className="dra-operation-select"
          value={operation}
          onChange={changeOperation}
          options={operationOptions}
          disabled={disabled || !permissionAvailable}
          ariaLabel="操作权限"
          menuMinWidth={170}
        />
        <Tip
          label={
            manual
              ? '手动派发不使用自动执行'
              : '判断后直接执行，不再确认'
          }
        >
          <label className="dra-auto" data-on={auto && !manual ? 'true' : 'false'} data-manual={manual ? 'true' : 'false'}>
            <input
              type="checkbox"
              checked={auto}
              onChange={(event) => setAuto(event.target.checked)}
              disabled={disabled || manual}
              aria-label="自动执行"
            />
            <span className="dra-switch" />
            自动执行
          </label>
        </Tip>
        <Tip
          label={
            !filesAvailable
              ? '当前版本不支持文件附件'
              : uploading
                ? '正在上传…'
                : '添加文件'
          }
        >
          <button
            className="dra-icon-btn dra-attach-btn"
            type="button"
            aria-label="添加文件"
            data-attach
            disabled={disabled || busy || uploading || !filesAvailable}
            onClick={() => fileInputRef.current?.click()}
          >
            <PaperclipIcon width={15} height={15} />
          </button>
        </Tip>
        <input
          ref={fileInputRef}
          className="dra-file-input"
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          data-file-input
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            if (files.length > 0) onAddFiles?.(files);
          }}
        />
        <span className="dra-spacer" />
        <button
          className="dra-btn dra-btn-primary"
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          data-send
        >
          {busy ? '发送中…' : '发送'}
        </button>
      </div>
    </div>
  );
}
