import React, { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, CloseIcon, FileIcon, InfoIcon, ResetIcon } from './icons.jsx';
import { Select } from './Select.jsx';
import { Tip } from './Tooltip.jsx';
import { formatBytes } from './format.js';
import { cycleFocusIndex, tabbableElements } from './focus-trap.js';
import {
  DEFAULT_RA_SYSTEM_PROMPT,
  DEFAULT_ROUTER_PROMPT,
  RA_SYSTEM_PROMPT_VARIABLES,
  ROUTER_PROMPT_VARIABLES,
} from '../shared/router-prompt.js';

function tokens(value) {
  if (value === null || value === undefined) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function integerInRange(value, min, max, fallback) {
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function Mask({ children, onClose, label, className = '' }) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Dialog keyboard contract: focus enters the dialog once on open, Tab and
  // Shift+Tab cycle inside it, Escape calls the latest onClose, and closing
  // returns focus to the opener. The empty dependency list keeps parent polls
  // and re-renders from pulling focus back to the dialog container.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });

    const onKeyDown = (event) => {
      // Controls such as Select handle their own keys first: an Escape that
      // already closed a dropdown must not also close the dialog.
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = tabbableElements(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const current = items.indexOf(document.activeElement);
      const next = items[cycleFocusIndex(current, items.length, event.shiftKey)];
      if (next) {
        event.preventDefault();
        next.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (opener && opener !== document.body && opener !== document.documentElement && opener.isConnected) {
        opener.focus?.({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div className="dra-modal-mask" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div
        className={`dra-modal ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        ref={dialogRef}
      >
        {children}
      </div>
    </div>
  );
}

function Head({ title, onClose }) {
  return (
    <div className="dra-modal-head">
      <span>{title}</span>
      <span className="dra-spacer" />
      <Tip asChild label="关闭">
        <button className="dra-icon-btn" type="button" aria-label="关闭" onClick={onClose}>
          <CloseIcon width={14} height={14} />
        </button>
      </Tip>
    </div>
  );
}

/** One settings row: concise label (+ optional info tooltip) and control. */
function SettingRow({ htmlFor, label, tip, children }) {
  return (
    <div className="dra-setting-row">
      <div className="dra-setting-copy">
        <div className="dra-setting-label">
          <label htmlFor={htmlFor}>{label}</label>
          {tip ? (
            <Tip asChild label={tip}>
              <span className="dra-setting-info" role="img" aria-label={tip}>
                <InfoIcon width={13} height={13} />
              </span>
            </Tip>
          ) : null}
        </div>
      </div>
      <div className="dra-setting-control">{children}</div>
    </div>
  );
}

const SETTINGS_MENU = [
  { id: 'display', label: '显示' },
  { id: 'models', label: '模型' },
  { id: 'behavior', label: '行为' },
  { id: 'prompt', label: '提示词' },
  { id: 'sessions', label: '会话索引' },
];

function sessionSnapshot(groups) {
  const snapshot = {};
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const item of group.sessions ?? []) snapshot[item.sessionId] = !!item.tracked;
  }
  return snapshot;
}

export function SettingsModal({
  settings,
  models,
  onSave,
  onClose,
  onLoadWorkspaces,
  onApplyTracking,
}) {
  const [layout, setLayout] = useState(settings?.layout ?? 'vertical');
  const savedRa = modelValue(settings?.raModel);
  const savedIndex = modelValue(settings?.indexModel);
  const savedFresh = modelValue(settings?.defaultSessionModel);
  const fallbackModel = defaultModelValue(models);
  const modelCatalog = modelInfoMap(models);
  const fallbackEffort = typeof models?.default?.reasoningEffort === 'string'
    ? models.default.reasoningEffort
    : defaultEffortForModel(fallbackModel, modelCatalog);
  const initialEffort = (saved, key) =>
    saved
      ? (typeof saved.reasoningEffort === 'string' && saved.reasoningEffort
          ? saved.reasoningEffort
          : defaultEffortForModel(key, modelCatalog))
      : fallbackEffort;
  const [ra, setRa] = useState(() => savedRa || fallbackModel);
  const [index, setIndex] = useState(() => savedIndex || fallbackModel);
  const [fresh, setFresh] = useState(() => savedFresh || fallbackModel);
  const [raEffort, setRaEffort] = useState(() => initialEffort(settings?.raModel, savedRa || fallbackModel));
  const [indexEffort, setIndexEffort] = useState(() => initialEffort(settings?.indexModel, savedIndex || fallbackModel));
  const [freshEffort, setFreshEffort] = useState(() => initialEffort(settings?.defaultSessionModel, savedFresh || fallbackModel));
  const [autoAsk, setAutoAsk] = useState(settings?.autoAsk ?? 'keep');
  const [trackingDays, setTrackingDays] = useState(String(settings?.trackingDays ?? 7));
  const [newSessionHandoff, setNewSessionHandoff] = useState(settings?.newSessionHandoff ?? true);
  const [pointDispatch, setPointDispatch] = useState(settings?.pointDispatch ?? true);
  const [showTurns, setShowTurns] = useState(!!settings?.showTurns);
  const [autoBlockDispatchOnCompaction, setAutoBlockDispatchOnCompaction] = useState(
    settings?.autoBlockDispatchOnCompaction ?? true,
  );
  const [compactionBlockCount, setCompactionBlockCount] = useState(
    String(settings?.compactionBlockCount ?? 3),
  );
  const [compactionBlockPercent, setCompactionBlockPercent] = useState(
    String(settings?.compactionBlockPercent ?? 40),
  );
  // The editor always shows the effective prompt: a saved custom prompt or the
  // built-in default. Saving the untouched default stores '' so it keeps
  // following the default prompt in later versions.
  const [routerPrompt, setRouterPrompt] = useState(() =>
    settings?.routerPrompt?.trim() ? settings.routerPrompt : DEFAULT_ROUTER_PROMPT,
  );
  const [raSystemPrompt, setRaSystemPrompt] = useState(() =>
    settings?.raSystemPrompt?.trim() ? settings.raSystemPrompt : DEFAULT_RA_SYSTEM_PROMPT,
  );
  const [promptTab, setPromptTab] = useState('router');
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState('display');
  const [sessionGroups, setSessionGroups] = useState(null);
  const [initialTicks, setInitialTicks] = useState({});
  const [ticks, setTicks] = useState({});
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());
  const promptInputRef = useRef(null);
  const promptSelection = useRef(null);
  const promptPendingCaret = useRef(null);
  const groups = models?.groups ?? [];
  // The dropdown no longer offers a "deployment default" row. When the user
  // leaves the preselected default untouched, saving null keeps following the
  // deployment default instead of pinning today's catalog entry.
  const modelForSave = (value, effort, saved) => {
    if (!value) return null;
    if (!saved && value === fallbackModel && effort === fallbackEffort) return null;
    const parsed = parseModel(value);
    if (!parsed) return null;
    return { ...parsed, ...(effort ? { reasoningEffort: effort } : {}) };
  };
  const changeModel = (setModel, setEffort, next) => {
    setModel(next);
    setEffort(defaultEffortForModel(next, modelCatalog));
  };

  const allSessions = (sessionGroups ?? []).flatMap((group) => group.sessions ?? []);
  const totalCount = allSessions.length;
  const selectedCount = allSessions.filter((item) => ticks[item.sessionId]).length;
  const filterActive = workspaceFilter !== '';
  const visibleGroups = (sessionGroups ?? [])
    .filter((group) => !filterActive || group.project === workspaceFilter);
  const visibleSessions = visibleGroups.flatMap((group) => group.sessions ?? []);
  const visibleTotalCount = visibleSessions.length;
  const visibleSelectedCount = visibleSessions.filter((item) => ticks[item.sessionId]).length;
  const allChecked = visibleTotalCount > 0 && visibleSelectedCount === visibleTotalCount;
  const workspaceOptions = [
    { value: '', label: '全部工作区' },
    ...(sessionGroups ?? []).map((group) => ({
      value: group.project,
      label: group.name || group.project,
    })),
  ];
  const changes = [];
  for (const group of sessionGroups ?? []) {
    const track = [];
    const untrack = [];
    for (const item of group.sessions ?? []) {
      const now = !!ticks[item.sessionId];
      const before = !!initialTicks[item.sessionId];
      if (now === before) continue;
      if (now) track.push(item.sessionId);
      else untrack.push(item.sessionId);
    }
    if (track.length || untrack.length) changes.push({ project: group.project, track, untrack });
  }
  const changedCount = changes.reduce((sum, change) => sum + change.track.length + change.untrack.length, 0);
  const promptIsDefault = routerPrompt.trim() === DEFAULT_ROUTER_PROMPT.trim();
  const raSystemPromptIsDefault =
    raSystemPrompt.trim() === DEFAULT_RA_SYSTEM_PROMPT.trim();
  const activePromptIsDefault =
    promptTab === 'router' ? promptIsDefault : raSystemPromptIsDefault;
  const activePromptVariables =
    promptTab === 'router' ? ROUTER_PROMPT_VARIABLES : RA_SYSTEM_PROMPT_VARIABLES;

  // Focus the prompt editor after a variable-tag insertion and restore the
  // caret right after the inserted text.
  useEffect(() => {
    if (promptPendingCaret.current === null) return;
    const caret = promptPendingCaret.current;
    promptPendingCaret.current = null;
    const area = promptInputRef.current;
    if (!area) return;
    area.focus();
    area.setSelectionRange(caret, caret);
  }, [routerPrompt, raSystemPrompt]);

  const rememberPromptSelection = () => {
    const area = promptInputRef.current;
    if (!area) return;
    promptSelection.current = { start: area.selectionStart, end: area.selectionEnd };
  };

  const insertPromptVariable = (token) => {
    const area = promptInputRef.current;
    const current = promptTab === 'router' ? routerPrompt : raSystemPrompt;
    const focused = area && document.activeElement === area;
    const start = focused
      ? area.selectionStart
      : promptSelection.current?.start ?? current.length;
    const end = focused
      ? area.selectionEnd
      : promptSelection.current?.end ?? start;
    const next = current.slice(0, start) + token + current.slice(end);
    if (next.length > 8000) return;
    promptPendingCaret.current = start + token.length;
    if (promptTab === 'router') setRouterPrompt(next);
    else setRaSystemPrompt(next);
  };

  const showPromptTab = (next) => {
    if (next === promptTab) return;
    promptSelection.current = null;
    setPromptTab(next);
  };

  const resetActivePrompt = () => {
    if (promptTab === 'router') {
      promptPendingCaret.current = DEFAULT_ROUTER_PROMPT.length;
      setRouterPrompt(DEFAULT_ROUTER_PROMPT);
    } else {
      promptPendingCaret.current = DEFAULT_RA_SYSTEM_PROMPT.length;
      setRaSystemPrompt(DEFAULT_RA_SYSTEM_PROMPT);
    }
  };

  const toggleGroup = (project) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(project)) next.delete(project);
      else next.add(project);
      return next;
    });
  };

  const fetchGroups = async () => {
    const list = await onLoadWorkspaces?.();
    const next = Array.isArray(list) ? list : [];
    const snapshot = sessionSnapshot(next);
    setSessionGroups(next);
    setInitialTicks(snapshot);
    setTicks(snapshot);
    setWorkspaceFilter((current) =>
      current && next.some((group) => group.project === current) ? current : '',
    );
    return next;
  };

  const showSection = async (id) => {
    setSection(id);
    if (id !== 'sessions' || sessionGroups !== null || sessionsBusy) return;
    setSessionsBusy(true);
    setSessionsError('');
    try {
      await fetchGroups();
    } catch (reason) {
      setSessionsError(reason?.message ?? '读取会话索引失败。');
    } finally {
      setSessionsBusy(false);
    }
  };

  const toggleSession = (sessionId, checked) => {
    setTicks((current) => ({ ...current, [sessionId]: checked }));
  };
  const toggleAll = () => {
    setTicks((current) => {
      const next = { ...current };
      for (const item of visibleSessions) next[item.sessionId] = !allChecked;
      return next;
    });
  };
  const applySessions = async () => {
    if (changedCount === 0 || sessionsBusy) return;
    setSessionsBusy(true);
    setSessionsError('');
    try {
      await onApplyTracking?.(changes);
      await fetchGroups();
    } catch (reason) {
      setSessionsError(reason?.message ?? '应用失败，请重试。');
      try {
        await fetchGroups();
      } catch {
        // Keep the server error visible when the refresh also fails.
      }
    } finally {
      setSessionsBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await onSave({
        layout,
        raModel: modelForSave(ra, raEffort, savedRa),
        indexModel: modelForSave(index, indexEffort, savedIndex),
        defaultSessionModel: modelForSave(fresh, freshEffort, savedFresh),
        autoAsk,
        trackingDays: Number(trackingDays),
        newSessionHandoff,
        pointDispatch,
        showTurns,
        autoBlockDispatchOnCompaction,
        compactionBlockCount: integerInRange(compactionBlockCount, 1, 1000, 3),
        compactionBlockPercent: integerInRange(compactionBlockPercent, 1, 100, 40),
        routerPrompt: promptIsDefault ? '' : routerPrompt,
        raSystemPrompt: raSystemPromptIsDefault ? '' : raSystemPrompt,
      });
      onClose?.();
    } catch {
      // The panel surfaces the error; keep the dialog open so the user can
      // correct the selection or retry.
    } finally {
      setBusy(false);
    }
  };

  const activeLabel = SETTINGS_MENU.find((item) => item.id === section)?.label ?? '';
  return (
    <Mask onClose={onClose} label="Router 设置" className="dra-modal-settings">
      <Head title="Router 设置" onClose={onClose} />
      <div className="dra-modal-body dra-settings-body">
        <nav className="dra-settings-menu" role="tablist" aria-label="设置分组">
          {SETTINGS_MENU.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className="dra-settings-menu-item"
              data-settings-tab={item.id}
              onClick={() => showSection(item.id)}
            >
              <span>{item.label}</span>
              {item.id === 'sessions' && sessionGroups ? (
                <span className="dra-settings-menu-count">{selectedCount}/{totalCount}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="dra-settings-pane" role="tabpanel" aria-label={activeLabel}>
          {section === 'display' ? (
            <div className="dra-settings-group" data-settings-panel="display">
              <div className="dra-settings-title">显示</div>
              <div className="dra-settings-list">
                <SettingRow htmlFor="dra-layout" label="排列方式" tip="纵向与横向排列">
                  <Select
                    id="dra-layout"
                    value={layout}
                    onChange={setLayout}
                    options={[
                      { value: 'vertical', label: '纵向' },
                      { value: 'horizontal', label: '横向' },
                    ]}
                    ariaLabel="排列方式"
                  />
                </SettingRow>
                <SettingRow htmlFor="dra-show-turns" label="展示会话轮次" tip="在画布上显示已完成的轮次，可随时收起">
                  <label className="dra-auto dra-setting-toggle" data-on={showTurns ? 'true' : 'false'}>
                      <input
                        id="dra-show-turns"
                        type="checkbox"
                        checked={showTurns}
                        onChange={(event) => setShowTurns(event.target.checked)}
                        aria-label="展示会话轮次"
                      />
                      <span className="dra-switch" />
                      <span>{showTurns ? '已开启' : '已关闭'}</span>
                  </label>
                </SettingRow>
              </div>
            </div>
          ) : null}

          {section === 'models' ? (
            <div className="dra-settings-group" data-settings-panel="models">
              <div className="dra-settings-title">模型</div>
              <div className="dra-settings-list">
                <SettingRow htmlFor="dra-ra-model" label="Router 模型">
                  <div className="dra-model-control">
                    <Select
                      id="dra-ra-model"
                      value={ra}
                      onChange={(next) => changeModel(setRa, setRaEffort, next)}
                      groups={modelGroups(groups)}
                      disabled={groups.length === 0}
                      placeholder="选择模型"
                      ariaLabel="Router 模型"
                      menuMinWidth={260}
                    />
                    {effortOptionsFor(ra, modelCatalog).length > 0 ? (
                      <Select
                        className="dra-effort-select"
                        id="dra-ra-effort"
                        value={raEffort}
                        onChange={setRaEffort}
                        options={effortOptionsFor(ra, modelCatalog)}
                        ariaLabel="Router 模型思考强度"
                        placeholder="默认"
                        menuMinWidth={180}
                      />
                    ) : null}
                  </div>
                </SettingRow>
                <SettingRow htmlFor="dra-index-model" label="索引模型">
                  <div className="dra-model-control">
                    <Select
                      id="dra-index-model"
                      value={index}
                      onChange={(next) => changeModel(setIndex, setIndexEffort, next)}
                      groups={modelGroups(groups)}
                      disabled={groups.length === 0}
                      placeholder="选择模型"
                      ariaLabel="索引模型"
                      menuMinWidth={260}
                    />
                    {effortOptionsFor(index, modelCatalog).length > 0 ? (
                      <Select
                        className="dra-effort-select"
                        id="dra-index-effort"
                        value={indexEffort}
                        onChange={setIndexEffort}
                        options={effortOptionsFor(index, modelCatalog)}
                        ariaLabel="索引模型思考强度"
                        placeholder="默认"
                        menuMinWidth={180}
                      />
                    ) : null}
                  </div>
                </SettingRow>
                <SettingRow htmlFor="dra-new-model" label="新会话模型">
                  <div className="dra-model-control">
                    <Select
                      id="dra-new-model"
                      value={fresh}
                      onChange={(next) => changeModel(setFresh, setFreshEffort, next)}
                      groups={modelGroups(groups)}
                      disabled={groups.length === 0}
                      placeholder="选择模型"
                      ariaLabel="新会话模型"
                      menuMinWidth={260}
                    />
                    {effortOptionsFor(fresh, modelCatalog).length > 0 ? (
                      <Select
                        className="dra-effort-select"
                        id="dra-new-effort"
                        value={freshEffort}
                        onChange={setFreshEffort}
                        options={effortOptionsFor(fresh, modelCatalog)}
                        ariaLabel="新会话模型思考强度"
                        placeholder="默认"
                        menuMinWidth={180}
                      />
                    ) : null}
                  </div>
                </SettingRow>
              </div>
              {groups.length === 0 ? (
                <div className="dra-error">模型目录不可用，暂时无法切换模型。</div>
              ) : null}
            </div>
          ) : null}

          {section === 'behavior' ? (
            <div className="dra-settings-group" data-settings-panel="behavior">
              <div className="dra-settings-title">行为</div>
              <div className="dra-settings-list">
                <SettingRow htmlFor="dra-auto-ask" label="自动执行追问" tip="自动执行时如何处理追问">
                  <Select
                    id="dra-auto-ask"
                    value={autoAsk}
                    onChange={setAutoAsk}
                    options={[
                      { value: 'keep', label: '保留追问' },
                      { value: 'suggest', label: '采用首个建议' },
                      { value: 'decide', label: '交给 RA 判断' },
                    ]}
                    ariaLabel="自动执行追问"
                    menuMinWidth={220}
                  />
                </SettingRow>
                <SettingRow htmlFor="dra-tracking-days" label="跟踪范围" tip="超出范围的旧会话不纳入索引">
                  <Select
                    id="dra-tracking-days"
                    value={trackingDays}
                    onChange={setTrackingDays}
                    options={[
                      { value: '3', label: '3 天' },
                      { value: '7', label: '7 天' },
                      { value: '14', label: '14 天' },
                      { value: '30', label: '30 天' },
                      { value: '90', label: '90 天' },
                    ]}
                    ariaLabel="跟踪范围"
                  />
                </SettingRow>
                <SettingRow htmlFor="dra-new-session-handoff" label="新建会话交接包" tip="RA 判断需要新建会话时，生成交接包并随任务交给新会话；关闭后只发送任务原文">
                  <label
                    className="dra-auto dra-setting-toggle"
                    data-on={newSessionHandoff ? 'true' : 'false'}
                  >
                    <input
                      id="dra-new-session-handoff"
                      type="checkbox"
                      checked={newSessionHandoff}
                      onChange={(event) => setNewSessionHandoff(event.target.checked)}
                      aria-label="新建会话交接包"
                    />
                    <span className="dra-switch" />
                    <span>{newSessionHandoff ? '已开启' : '已关闭'}</span>
                  </label>
                </SettingRow>
                <SettingRow htmlFor="dra-point-dispatch" label="分点派发" tip="任务明确列出多个分点时，允许 RA 为每个分点单独提议并派发；关闭后整个任务只提交一次">
                  <label
                    className="dra-auto dra-setting-toggle"
                    data-on={pointDispatch ? 'true' : 'false'}
                  >
                    <input
                      id="dra-point-dispatch"
                      type="checkbox"
                      checked={pointDispatch}
                      onChange={(event) => setPointDispatch(event.target.checked)}
                      aria-label="分点派发"
                    />
                    <span className="dra-switch" />
                    <span>{pointDispatch ? '已开启' : '已关闭'}</span>
                  </label>
                </SettingRow>
                <div
                  className="dra-settings-card"
                  role="group"
                  aria-labelledby="dra-session-threshold-title"
                  data-settings-card="compaction-dispatch"
                >
                  <div className="dra-settings-card-head">
                    <span className="dra-settings-card-title" id="dra-session-threshold-title">会话阈值处理</span>
                  </div>
                  <SettingRow
                    htmlFor="dra-block-dispatch-compaction"
                    label="不再交给该会话"
                    tip="成功压缩次数和当前上下文占用同时达到下方阈值后，不再把新任务交给该会话；索引与画布节点保留，节点显示虚线边框"
                  >
                    <label
                      className="dra-auto dra-setting-toggle"
                      data-on={autoBlockDispatchOnCompaction ? 'true' : 'false'}
                    >
                      <input
                        id="dra-block-dispatch-compaction"
                        type="checkbox"
                        checked={autoBlockDispatchOnCompaction}
                        onChange={(event) => setAutoBlockDispatchOnCompaction(event.target.checked)}
                        aria-label="不再交给该会话"
                      />
                      <span className="dra-switch" />
                      <span>{autoBlockDispatchOnCompaction ? '已开启' : '已关闭'}</span>
                    </label>
                  </SettingRow>
                  <SettingRow
                    htmlFor="dra-compaction-block-count"
                    label="压缩次数阈值"
                    tip="会话自身成功压缩次数大于等于该值时参与判断"
                  >
                    <div className="dra-number-control">
                      <input
                        id="dra-compaction-block-count"
                        className="dra-input dra-number-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="1000"
                        step="1"
                        value={compactionBlockCount}
                        disabled={!autoBlockDispatchOnCompaction}
                        onChange={(event) => setCompactionBlockCount(event.target.value)}
                        aria-label="压缩次数阈值"
                      />
                      <span className="dra-number-unit">次</span>
                    </div>
                  </SettingRow>
                  <SettingRow
                    htmlFor="dra-compaction-block-percent"
                    label="占用阈值"
                    tip="当前上下文占用大于等于该百分比时参与判断"
                  >
                    <div className="dra-number-control">
                      <input
                        id="dra-compaction-block-percent"
                        className="dra-input dra-number-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="100"
                        step="1"
                        value={compactionBlockPercent}
                        disabled={!autoBlockDispatchOnCompaction}
                        onChange={(event) => setCompactionBlockPercent(event.target.value)}
                        aria-label="上下文占用阈值"
                      />
                      <span className="dra-number-unit">%</span>
                    </div>
                  </SettingRow>
                </div>
              </div>
            </div>
          ) : null}

          {section === 'prompt' ? (
            <div className="dra-settings-group" data-settings-panel="prompt">
              <div className="dra-settings-title dra-settings-title-row">
                <span>提示词</span>
                <Tip asChild label="恢复默认">
                  <button
                    className="dra-icon-btn dra-settings-reset"
                    type="button"
                    aria-label={promptTab === 'router' ? '恢复默认提示词' : '恢复默认系统提示词'}
                    disabled={activePromptIsDefault}
                    onClick={resetActivePrompt}
                  >
                    <ResetIcon width={14} height={14} />
                  </button>
                </Tip>
              </div>
              <div className="dra-prompt-tabs" role="tablist" aria-label="提示词类型">
                <button
                  className="dra-prompt-tab"
                  type="button"
                  role="tab"
                  id="dra-prompt-tab-router"
                  aria-selected={promptTab === 'router'}
                  aria-controls="dra-prompt-panel-router"
                  data-prompt-tab="router"
                  onClick={() => showPromptTab('router')}
                >
                  Router 提示词
                </button>
                <button
                  className="dra-prompt-tab"
                  type="button"
                  role="tab"
                  id="dra-prompt-tab-system"
                  aria-selected={promptTab === 'system'}
                  aria-controls="dra-prompt-panel-system"
                  data-prompt-tab="system"
                  onClick={() => showPromptTab('system')}
                >
                  RA 系统提示词
                </button>
              </div>
              <div
                className="dra-prompt-panel"
                id={`dra-prompt-panel-${promptTab}`}
                role="tabpanel"
                aria-labelledby={`dra-prompt-tab-${promptTab}`}
                data-prompt-panel={promptTab}
              >
                <p className="dra-prompt-help">
                  {promptTab === 'router'
                    ? '每次把任务交给 Router 时追加的项目级指令，适合写“优先延续哪类会话”等路由偏好；支持下方变量。'
                    : 'Router Agent 的系统提示词，定义它的角色、路由原则与工具用法；适合调整整体行为，修改时请保留四个 ra_* 工具的调用约束。'}
                </p>
                <textarea
                  id={promptTab === 'router' ? 'dra-router-prompt' : 'dra-ra-system-prompt'}
                  ref={promptInputRef}
                  className="dra-prompt-input"
                  value={promptTab === 'router' ? routerPrompt : raSystemPrompt}
                  onChange={(event) => {
                    if (promptTab === 'router') setRouterPrompt(event.target.value);
                    else setRaSystemPrompt(event.target.value);
                  }}
                  onSelect={rememberPromptSelection}
                  onKeyUp={rememberPromptSelection}
                  onClick={rememberPromptSelection}
                  onBlur={rememberPromptSelection}
                  placeholder={promptTab === 'router' ? '输入 Router 提示词…' : '输入 RA 系统提示词…'}
                  aria-label={promptTab === 'router' ? 'Router 自定义提示词' : 'RA 系统提示词'}
                  maxLength={8000}
                  spellCheck={false}
                  data-prompt-default={activePromptIsDefault ? 'true' : 'false'}
                />
                <div className="dra-prompt-vars" aria-label="可用变量">
                  {activePromptVariables.map((item) => (
                    <Tip key={item.key} asChild label={`${item.label} · ${item.description}`}>
                      <button
                        className="dra-var-tag"
                        type="button"
                        aria-label={`插入变量 ${item.token}`}
                        data-var={item.token}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertPromptVariable(item.token)}
                      >
                        {item.token}
                      </button>
                    </Tip>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {section === 'sessions' ? (
            <div className="dra-settings-group dra-workspace-sessions" data-settings-panel="sessions">
              <div className="dra-settings-title dra-settings-title-row">
                <span>会话索引</span>
                <Tip asChild label="取消勾选不会删除会话">
                  <span className="dra-setting-info" role="img" aria-label="取消勾选不会删除会话">
                    <InfoIcon width={12} height={12} />
                  </span>
                </Tip>
              </div>
              {sessionsError ? <div className="dra-error">{sessionsError}</div> : null}
              {sessionsBusy && sessionGroups === null ? (
                <div className="dra-settings-empty">正在读取…</div>
              ) : null}
              {!sessionsBusy && sessionGroups && sessionGroups.length === 0 ? (
                <div className="dra-settings-empty">暂无会话</div>
              ) : null}
              {!sessionsBusy && sessionGroups === null && sessionsError ? (
                <button className="dra-btn dra-btn-sm" type="button" onClick={() => showSection('sessions')}>重试</button>
              ) : null}
              {sessionGroups && sessionGroups.length > 0 ? (
                <div className="dra-workspace-filter">
                  <span className="dra-workspace-filter-label">工作区</span>
                  <Select
                    id="dra-workspace-filter"
                    value={workspaceFilter}
                    onChange={setWorkspaceFilter}
                    options={workspaceOptions}
                    disabled={sessionsBusy}
                    ariaLabel="工作区"
                    menuMinWidth={220}
                  />
                  {filterActive ? (
                    <span className="dra-workspace-filter-count">
                      显示 {visibleTotalCount} / {totalCount}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {sessionGroups && sessionGroups.length > 0 ? (
                <div className="dra-workspace-groups">
                  {visibleGroups.map((group, groupIndex) => {
                    const items = group.sessions ?? [];
                    const checkedCount = items.filter((item) => ticks[item.sessionId]).length;
                    const collapsed = collapsedGroups.has(group.project);
                    return (
                      <section className="dra-workspace" data-workspace={group.project} key={group.project}>
                        <button
                          className="dra-workspace-head"
                          type="button"
                          aria-expanded={!collapsed}
                          aria-controls={`dra-workspace-rows-${groupIndex}`}
                          onClick={() => toggleGroup(group.project)}
                        >
                          <span className="dra-workspace-chevron" aria-hidden="true">
                            <ChevronDownIcon width={13} height={13} />
                          </span>
                          <Tip asChild label={group.project}>
                            <span className="dra-workspace-name">{group.name}</span>
                          </Tip>
                          <span className="dra-workspace-count">已索引 {checkedCount} / {items.length}</span>
                        </button>
                        <div
                          className="dra-workspace-rows"
                          id={`dra-workspace-rows-${groupIndex}`}
                          hidden={collapsed}
                        >
                          {items.map((item) => {
                            const checked = !!ticks[item.sessionId];
                            return (
                              <label
                                className="dra-list-row dra-check-row"
                                data-checked={checked ? 'true' : 'false'}
                                key={item.sessionId}
                              >
                                <input
                                  type="checkbox"
                                  className="dra-check"
                                  checked={checked}
                                  disabled={sessionsBusy}
                                  onChange={(event) => toggleSession(item.sessionId, event.target.checked)}
                                  aria-label={`索引 ${item.title}`}
                                />
                                <div className="dra-grow">
                                  <div className="dra-list-title">{item.title}</div>
                                  <div className="dra-list-sub">
                                    {checked
                                      ? '已索引'
                                      : item.reason === 'stopped'
                                        ? '已取消'
                                        : '超出范围'}
                                    {' · '}{item.lastActiveLabel}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : null}
              {sessionGroups && sessionGroups.length > 0 && visibleGroups.length === 0 ? (
                <div className="dra-settings-empty">无匹配会话</div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className="dra-modal-foot">
        {section === 'sessions' ? (
          <>
            <button
              className="dra-btn dra-btn-ghost dra-btn-sm"
              type="button"
              disabled={sessionsBusy || visibleTotalCount === 0}
              onClick={toggleAll}
            >
              {allChecked ? '取消全选' : '全选'}
            </button>
            <span className="dra-modal-count">
              已选 {visibleSelectedCount} / {visibleTotalCount}
            </span>
            <span className="dra-spacer" />
            <button className="dra-btn" type="button" onClick={onClose} disabled={sessionsBusy}>
              关闭
            </button>
            <Tip label={changedCount ? `应用 ${changedCount} 处更改` : '没有改动'}>
              <button
                className="dra-btn dra-btn-primary"
                type="button"
                disabled={changedCount === 0 || sessionsBusy}
                onClick={applySessions}
              >
                {sessionsBusy ? (sessionGroups === null ? '读取中…' : '应用中…') : '应用'}
              </button>
            </Tip>
          </>
        ) : (
          <>
            <span className="dra-spacer" />
            <button className="dra-btn" type="button" onClick={onClose} disabled={busy}>取消</button>
            <button className="dra-btn dra-btn-primary" type="button" disabled={busy} onClick={save}>
              {busy ? '保存中…' : '保存'}
            </button>
          </>
        )}
      </div>
    </Mask>
  );
}
export function HistoryModal({ ra, history, onOpenRA, onClose }) {
  const rows = history ?? [];
  return (
    <Mask onClose={onClose} label="派发记录" className="dra-modal-history">
      <Head title="派发记录" onClose={onClose} />
      <div className="dra-modal-body">
        {rows.length === 0 ? (
          <div className="dra-settings-empty">暂无记录</div>
        ) : (
          <div className="dra-list dra-history-list">
            {rows.map((row) => (
              <div className="dra-list-row" key={row.id}>
                <div className="dra-grow">
                  <div className="dra-list-title">{row.task}</div>
                  <div className="dra-list-sub">
                    {actionLabel(row.action)} · {row.targetTitle ?? row.targetSessionId ?? '新会话'} ·{' '}
                    {resultLabel(row.result)} · {new Date(row.at).toLocaleString('zh-CN', { hour12: false })}
                  </div>
                  {row.reason ? (
                    <div className="dra-list-sub dra-history-reason">{row.reason}</div>
                  ) : null}
                </div>
                <div className="dra-list-badges">
                  {row.attachments?.length ? (
                    <Tip
                      asChild
                      label={row.attachments
                        .map((item) => `${item.name} · ${formatBytes(item.bytes)}`)
                        .join('\n')}
                    >
                      <span className="dra-badge dra-file-count" aria-label={`${row.attachments.length} 个附件`}>
                        <FileIcon width={11} height={11} />
                        {row.attachments.length}
                      </span>
                    </Tip>
                  ) : null}
                  {row.mode === 'auto' ? <span className="dra-badge" data-tone="warn">自动</span> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="dra-modal-foot">
        <Tip label={ra?.sessionId ? '在 DSH 中打开 Router 会话' : '还没有 Router 会话'}>
          <button
            className="dra-btn"
            type="button"
            disabled={!ra?.sessionId}
            onClick={() => onOpenRA?.(ra.sessionId)}
          >
            打开 RA 会话
          </button>
        </Tip>
        <span className="dra-spacer" />
        <button className="dra-btn" type="button" onClick={onClose}>
          关闭
        </button>
      </div>
    </Mask>
  );
}
export function CompressModal({ session, onConfirm, onClose }) {
  const percent = session.context?.percent;
  const confirm = () => {
    if (session.running) return;
    // Close immediately; the panel tracks per-session loading and locks the
    // node while the compression request runs in the background.
    onClose?.();
    try {
      Promise.resolve(onConfirm?.(session)).catch(() => {});
    } catch {
      // Parent surfaces the error after the dialog has closed.
    }
  };
  return (
    <Mask onClose={onClose} label="压缩上下文">
      <Head title="压缩上下文" onClose={onClose} />
      <div className="dra-modal-body">
        <div className="dra-field">
          <div className="dra-list-title">{session.title}</div>
          <div className="dra-field-help" style={{ marginTop: 6 }}>
            {tokens(session.context?.usedTokens)} / {tokens(session.context?.limitTokens)}
            {percent === null || percent === undefined ? '' : ` · ${percent}%`}
          </div>
        </div>
        {session.running ? <div className="dra-error">会话正在运行</div> : null}
      </div>
      <div className="dra-modal-foot">
        <span className="dra-spacer" />
        <button className="dra-btn" type="button" onClick={onClose}>取消</button>
        <button className="dra-btn dra-btn-primary" type="button" disabled={session.running} onClick={confirm}>
          压缩
        </button>
      </div>
    </Mask>
  );
}
export function StopModal({ session, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(session);
      onClose?.();
    } catch {
      // Parent surfaces the error.
    } finally {
      setBusy(false);
    }
  };
  return (
    <Mask onClose={onClose} label="停止跟踪">
      <Head title="停止跟踪" onClose={onClose} />
      <div className="dra-modal-body">
        <div className="dra-list-title">{session.title}</div>
        <div className="dra-field-help" style={{ marginTop: 8 }}>
          会话保留；仅移出 Router。
        </div>
      </div>
      <div className="dra-modal-foot">
        <span className="dra-spacer" />
        <button className="dra-btn" type="button" onClick={onClose}>取消</button>
        <button className="dra-btn dra-btn-danger" type="button" disabled={busy} onClick={confirm}>
          {busy ? '处理中…' : '停止跟踪'}
        </button>
      </div>
    </Mask>
  );
}
export function OnboardingOverlay({
  onboarding,
  currentTitle,
  trackingDays = 7,
  onStart,
  onSkip,
}) {
  const [busy, setBusy] = useState(false);
  if (!onboarding || onboarding.total === 0) return null;
  const start = async () => {
    setBusy(true);
    try {
      await onStart?.();
    } finally {
      setBusy(false);
    }
  };
  if (onboarding.status === 'awaiting') {
    return (
      <div className="dra-modal-mask" style={{ background: 'color-mix(in srgb, #000 26%, transparent)' }}>
        <div className="dra-modal" style={{ width: 'min(420px, 100%)' }}>
          <div className="dra-modal-head">
            <span>建立会话索引</span>
          </div>
          <div className="dra-modal-body">
            <div className="dra-field-help">
              最近 {trackingDays} 天 · {onboarding.total} 个会话
              {onboarding.done > 0 ? ` · 已就绪 ${onboarding.done}` : ''}
            </div>
            <div className="dra-field-help" style={{ marginTop: 6 }}>
              先路由也可以，但只能按标题判断。
            </div>
          </div>
          <div className="dra-modal-foot">
            <button className="dra-btn" type="button" disabled={busy} onClick={() => onSkip?.()}>
              稍后
            </button>
            <span className="dra-spacer" />
            <button className="dra-btn dra-btn-primary" type="button" disabled={busy} onClick={start}>
              {busy ? '启动中…' : '开始索引'}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (onboarding.status !== 'running') return null;
  const percent = onboarding.total ? Math.round((onboarding.done / onboarding.total) * 100) : 0;
  return (
    <div className="dra-modal-mask" style={{ background: 'color-mix(in srgb, #000 26%, transparent)' }}>
      <div className="dra-modal" style={{ width: 'min(400px, 100%)' }}>
        <div className="dra-modal-head">
          <span>正在建立索引</span>
          <span className="dra-spacer" />
          <span className="dra-spin" />
        </div>
        <div className="dra-modal-body">
          <div className="dra-progress">
            <i style={{ width: `${percent}%` }} />
          </div>
          <div className="dra-detail-row">
            <span className="dra-detail-meta">
              {onboarding.done} / {onboarding.total}
              {currentTitle ? ` · ${currentTitle}` : ''}
            </span>
            <span className="dra-spacer" />
            {onboarding.failed?.length ? (
              <span className="dra-field-help" style={{ color: 'var(--dra-error)' }}>
                {onboarding.failed.length} 个失败
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
export function IndexBanner({ onboarding, onStart }) {
  if (!onboarding || onboarding.total === 0) return null;
  const failed = onboarding.failed?.length ?? 0;
  const skipped = onboarding.status === 'skipped';
  const failedRun = onboarding.status === 'failed';
  const partial = onboarding.status === 'complete' && failed > 0;
  if (!skipped && !failedRun && !partial) return null;
  return (
    <div className="dra-index-banner" role="status">
      <span>
        {skipped
          ? '索引未建立'
          : failedRun
            ? '索引中断'
            : `${failed} 个索引失败`}
      </span>
      <button className="dra-btn dra-btn-sm" type="button" onClick={() => onStart?.(failedRun || partial ? 'retry' : 'start')}>
        {skipped ? '开始索引' : '重试'}
      </button>
    </div>
  );
}
export function Toast({ message }) {
  if (!message) return null;
  return (
    <div className="dra-toast" role="status">
      {message}
    </div>
  );
}
function modelValue(value) {
  return value?.provider && value?.model ? `${value.provider}|${value.model}` : '';
}

function modelGroups(groups) {
  return (groups ?? []).map((group) => ({
    label: group.name ?? group.id,
    options: (group.models ?? []).map((model) => ({
      value: `${group.id}|${model.id}`,
      label: model.name ?? model.id,
    })),
  }));
}

/** Model metadata (including reasoning efforts) keyed by `provider|model`. */
function modelInfoMap(models) {
  const map = new Map();
  for (const group of models?.groups ?? []) {
    for (const model of group.models ?? []) {
      map.set(`${group.id}|${model.id}`, model);
    }
  }
  return map;
}

function defaultEffortForModel(key, catalog) {
  const info = catalog.get(key);
  return typeof info?.reasoning?.defaultEffort === 'string' ? info.reasoning.defaultEffort : '';
}

function effortOptionsFor(key, catalog) {
  const efforts = catalog.get(key)?.reasoning?.efforts;
  if (!Array.isArray(efforts) || efforts.length === 0) return [];
  return [
    { value: '', label: '思考强度：默认' },
    ...efforts
      .map((effort, index) => ({
        value: String(effort?.id ?? ''),
        label: `思考强度：${String(effort?.name ?? effort?.id ?? `强度 ${index + 1}`)}`,
      }))
      .filter((option) => option.value !== ''),
  ];
}

/** Select value for the deployment's default model, used when no override is saved. */
function defaultModelValue(models) {
  const fallback = models?.default;
  const groups = models?.groups ?? [];
  if (!fallback?.provider || !fallback?.model) return '';
  const exact = groups.find((group) => group.id === fallback.provider);
  if (exact && (exact.models ?? []).some((model) => model.id === fallback.model)) {
    return `${exact.id}|${fallback.model}`;
  }
  const group = groups.find((item) => (item.models ?? []).some((model) => model.id === fallback.model));
  return group ? `${group.id}|${fallback.model}` : '';
}

function parseModel(value) {
  if (!value) return null;
  const [provider, model] = value.split('|');
  return provider && model ? { provider, model } : null;
}

function actionLabel(action) {
  return { route: '继续', fork: '分叉', new: '新建', ask: '追问' }[action] ?? action;
}

function resultLabel(result) {
  return {
    sent: '已发送',
    created: '已新建',
    forked: '已分叉',
    auto: '自动执行',
    abandoned: '未执行',
    revised: '重新判断',
    failed: '失败',
    asked: '已追问',
  }[result] ?? result;
}
