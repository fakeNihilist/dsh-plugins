import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiOp, apiState, apiUpload } from './api.js';
import { Canvas } from './Canvas.jsx';
import { Composer } from './Composer.jsx';
import { Detail } from './Detail.jsx';
import { ProposalCard } from './ProposalCard.jsx';
import { Select } from './Select.jsx';
import { HistoryIcon, PaperclipIcon, RouterIcon, SearchIcon, SettingsIcon } from './icons.jsx';
import { Tip } from './Tooltip.jsx';
import {
  CompressModal,
  HistoryModal,
  IndexBanner,
  OnboardingOverlay,
  SettingsModal,
  StopModal,
  Toast,
} from './Modals.jsx';
import { boundsOf, buildLayout, centerOn, clamp, fitSelection } from './layout.js';
import { collectWorkspaceGroups } from './workspaces.js';
import { autoDispatchNotice, createHistoryWatcher } from './history-watch.js';
import { safeComposerDefaults } from './safe-defaults.js';
import { groupPendingProposals } from '../shared/proposal-groups.js';
import {
  COLLAPSED_TURNS_KEY,
  readCollapsedTurns,
  writeCollapsedTurns,
} from './collapsed-turns.js';
import {
  ATTACHMENT_DRAFT_KEY,
  readAttachmentDrafts,
  readTaskDrafts,
  TASK_DRAFT_KEY,
  writeAttachmentDrafts,
  writeTaskDrafts,
} from './drafts.js';

const POLL_MS = 2200;
const MAX_FILES = 8;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Space kept free at the bottom of the canvas for the composer stack. */
function fitReserve(composerTop, pending) {
  if (composerTop > 0) return composerTop + 12;
  return pending ? 390 : 230;
}

export function RouterPanel({ openSession }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [project, setProject] = useState(null);
  const [search, setSearch] = useState('');
  const [taskDrafts, setTaskDrafts] = useState(() => readTaskDrafts());
  const [attachmentDrafts, setAttachmentDrafts] = useState(() => readAttachmentDrafts());
  const [switchState, setSwitchState] = useState(null);
  const activeProject = data?.selectedProject?.project ?? null;
  const switching = switchState !== null;
  const displayProject = switchState?.project ?? activeProject;
  const task = displayProject ? taskDrafts[displayProject] ?? '' : '';
  const attachments = displayProject ? attachmentDrafts[displayProject] ?? [] : [];
  const setTaskFor = (projectKey, value) => {
    if (!projectKey) return;
    setTaskDrafts((current) => {
      const next = { ...current };
      const text = String(value ?? '');
      if (text) next[projectKey] = text;
      else delete next[projectKey];
      writeTaskDrafts(next);
      return next;
    });
  };
  const setTask = (value) => setTaskFor(activeProject, value);
  const [mode, setMode] = useState('standard');
  const [permissions, setPermissions] = useState('workspace-write');
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [activeTurn, setActiveTurn] = useState(null);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [viewport, setViewport] = useState({ width: 900, height: 700 });
  const [newIds, setNewIds] = useState(() => new Set());
  const [composerTop, setComposerTop] = useState(0);
  const [uploads, setUploads] = useState([]);
  const [compactingIds, setCompactingIds] = useState(() => new Set());
  const [collapsedTurnDrafts, setCollapsedTurnDrafts] = useState(() => readCollapsedTurns());
  const [positionDrafts, setPositionDrafts] = useState({});
  const [resetProject, setResetProject] = useState(null);
  const [raIssue, setRaIssue] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const [dropActive, setDropActive] = useState(false);
  const dragDepth = useRef(0);
  const uploadSeq = useRef(0);
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  const attachmentDraftsRef = useRef(attachmentDrafts);
  attachmentDraftsRef.current = attachmentDrafts;
  const compactingRef = useRef(new Set());
  const activeUploads = uploads.filter((item) => item.project === displayProject);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const positionSeq = useRef(new Map());
  const positionQueue = useRef(Promise.resolve());
  const selectedIdRef = useRef(null);
  const panelRef = useRef(null);
  const stageRef = useRef(null);
  const composerRef = useRef(null);
  const composerTopRef = useRef(0);
  composerTopRef.current = composerTop;
  const dataRef = useRef(data);
  dataRef.current = data;
  const switchRef = useRef(null);
  const historyWatcher = useRef(null);
  const composerProject = useRef(null);
  const modeSyncProject = useRef(null);
  const fitKey = useRef('');
  const lastFit = useRef(null);
  const timerRef = useRef(0);
  const refreshSeq = useRef(0);
  const pendingTokens = useRef(new Map());
  const pendingProject = useRef(null);
  const settledTokens = useRef(new Set());
  const modeTouched = useRef(false);
  const permissionsTouched = useRef(false);
  if (historyWatcher.current === null) historyWatcher.current = createHistoryWatcher();

  const changeAttachments = useCallback((projectKey, updater) => {
    if (!projectKey) return;
    const current = attachmentDraftsRef.current;
    const previous = current[projectKey] ?? [];
    const updated = typeof updater === 'function' ? updater(previous) : updater;
    const next = { ...current };
    if (Array.isArray(updated) && updated.length > 0) next[projectKey] = updated;
    else delete next[projectKey];
    attachmentDraftsRef.current = next;
    writeAttachmentDrafts(next);
    setAttachmentDrafts(next);
  }, []);

  const changeSwitchState = useCallback((next) => {
    switchRef.current = next;
    setSwitchState(next);
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      const seq = (refreshSeq.current += 1);
      try {
        const next = await apiState(project);
        // A slow poll for the previous project must not overwrite the newly
        // selected project's data or issue a second project switch.
        if (seq !== refreshSeq.current) return null;
        setData(next);
        setError(null);
        if (switchRef.current?.project === project) changeSwitchState(null);
        if (next.selectedProject && next.selectedProject.project !== project) {
          setProject(next.selectedProject.project);
        }
        return next;
      } catch (reason) {
        if (seq !== refreshSeq.current) return null;
        if (switchRef.current?.project === project) {
          changeSwitchState(null);
          const fallback = dataRef.current?.selectedProject?.project ?? null;
          setProject(fallback);
          setToast(reason?.message ?? '切换工作区失败，已返回原工作区。');
        }
        if (!silent) setError(reason);
        return null;
      } finally {
        if (seq === refreshSeq.current) setLoading(false);
      }
    },
    [project, changeSwitchState],
  );

  useEffect(() => {
    refresh(false);
  }, [refresh]);

  useEffect(() => {
    timerRef.current = window.setInterval(() => {
      if (!switchRef.current) refresh(true);
    }, POLL_MS);
    return () => window.clearInterval(timerRef.current);
  }, [refresh]);

  // Returning from a directly-opened DSH conversation should show its new
  // state immediately instead of waiting for the next background poll.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'hidden' && !switchRef.current) refresh(true);
    };
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [refresh]);

  // Keyboard focus and mouse input must not reach the previous project while
  // the next project's data is still loading.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (switching) stage.setAttribute('inert', '');
    else stage.removeAttribute('inert');
  }, [switching]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === TASK_DRAFT_KEY || event.key === null) setTaskDrafts(readTaskDrafts());
      if (event.key === ATTACHMENT_DRAFT_KEY || event.key === null) {
        setAttachmentDrafts(readAttachmentDrafts());
      }
      if (event.key === COLLAPSED_TURNS_KEY || event.key === null) {
        setCollapsedTurnDrafts(readCollapsedTurns());
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  // Sync safe composer defaults once per project. Saved sidecar preferences
  // must never restore auto execution or full access on entry; later polls
  // must not overwrite what the user is typing or selecting.
  useEffect(() => {
    const key = data?.selectedProject?.project;
    if (!key || composerProject.current === key) return;
    composerProject.current = key;
    const defaults = safeComposerDefaults(data?.settings?.composer);
    modeTouched.current = false;
    permissionsTouched.current = false;
    setMode(defaults.mode);
    setPermissions(defaults.permissions);
    setAuto(defaults.auto);
  }, [data?.settings?.composer, data?.selectedProject?.project]);

  // The saved composer mode is a dispatch preference for target Sessions, but
  // the Router Agent session has its own plan state. On project entry, follow
  // the RA session so the panel cannot open in 「计划模式」 while the
  // corresponding Router session is standard (or vice versa). A choice the
  // user already made while this read was in flight wins.
  useEffect(() => {
    const key = data?.selectedProject?.project;
    if (!key || modeSyncProject.current === key) return undefined;
    modeSyncProject.current = key;
    let alive = true;
    apiOp('raMode', { project: key })
      .then((result) => {
        if (!alive || !result) return;
        // Each field is protected by its own dirty flag: changing only
        // “自动执行” or only permissions must not keep the mode out of sync.
        if (result.plan) {
          if (!modeTouched.current) setMode('plan');
          if (!permissionsTouched.current) setPermissions('workspace-write');
        } else if (!modeTouched.current) {
          setMode('standard');
        }
      })
      .catch(() => {
        // Leave the saved preference; a failed read must not reset the form.
      });
    return () => {
      alive = false;
    };
  }, [data?.selectedProject?.project]);

  const tree = data?.tree ?? { sessions: [], edges: [], roots: [], trackedCount: 0 };
  const layoutMode = data?.settings?.layout === 'horizontal' ? 'horizontal' : 'vertical';
  const showTurns = !!data?.settings?.showTurns;
  const collapsedTurns = useMemo(
    () => new Set(activeProject ? collapsedTurnDrafts[activeProject] ?? [] : []),
    [activeProject, collapsedTurnDrafts],
  );
  const positions = useMemo(() => {
    if (resetProject && resetProject === activeProject) return {};
    const merged = { ...(data?.positions ?? {}) };
    for (const [sessionId, draft] of Object.entries(positionDrafts)) {
      if (draft.project === activeProject) merged[sessionId] = { x: draft.x, y: draft.y };
    }
    return merged;
  }, [data?.positions, positionDrafts, activeProject, resetProject]);
  const layout = useMemo(
    () => buildLayout(tree.sessions, layoutMode, showTurns
      ? { showTurns: true, collapsedTurns, positions }
      : { positions }),
    [tree.sessions, layoutMode, showTurns, collapsedTurns, positions],
  );

  // Drop optimistic drag positions once the authoritative sidecar catches up
  // (or after switching projects). Unsaved positions stay pinned above polls.
  useEffect(() => {
    setPositionDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const [sessionId, draft] of Object.entries(current)) {
        if (draft.project !== activeProject) {
          delete next[sessionId];
          changed = true;
          continue;
        }
        if (draft.dragging) continue;
        const saved = data?.positions?.[sessionId];
        if (saved?.x === draft.x && saved?.y === draft.y) {
          delete next[sessionId];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [data?.positions, activeProject]);
  const turnSessionIds = useMemo(
    () => tree.sessions
      .filter((row) => (row.boundaries ?? []).some((boundary) => Number.isInteger(Number(boundary?.turn)) && Number(boundary?.turn) > 0))
      .map((row) => row.sessionId),
    [tree.sessions],
  );
  const allTurnsCollapsed =
    showTurns && turnSessionIds.length > 0 && turnSessionIds.every((id) => collapsedTurns.has(id));
  const changeCollapsedTurns = useCallback((projectKey, updater) => {
    if (!projectKey) return;
    setCollapsedTurnDrafts((current) => {
      const next = { ...current };
      const ids = updater(new Set(current[projectKey] ?? []));
      if (ids && ids.size > 0) next[projectKey] = [...ids];
      else delete next[projectKey];
      writeCollapsedTurns(next);
      return next;
    });
  }, []);
  const toggleSessionTurns = useCallback((sessionId) => {
    changeCollapsedTurns(activeProject, (current) => {
      const next = new Set(current);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }, [activeProject, changeCollapsedTurns]);
  const toggleAllTurns = useCallback(() => {
    changeCollapsedTurns(activeProject, (current) => {
      if (turnSessionIds.length > 0 && turnSessionIds.every((id) => current.has(id))) return new Set();
      return new Set(turnSessionIds);
    });
  }, [activeProject, changeCollapsedTurns, turnSessionIds]);
  const addFiles = useCallback(async (files) => {
    if (switchRef.current) return;
    const project = dataRef.current?.selectedProject?.project;
    if (!project || !Array.isArray(files) || files.length === 0) return;
    const savedCount = attachmentDraftsRef.current[project]?.length ?? 0;
    const pendingCount = uploadsRef.current.filter((item) => item.project === project).length;
    const room = Math.max(0, MAX_FILES - savedCount - pendingCount);
    if (room === 0) {
      setToast(`最多 ${MAX_FILES} 个附件。`);
      return;
    }
    const picked = [];
    for (const file of files) {
      if (picked.length >= room) {
        setToast(`最多 ${MAX_FILES} 个附件。`);
        break;
      }
      if (Number(file.size) > MAX_FILE_BYTES) {
        setToast(`${file.name} 超过 25 MB。`);
        continue;
      }
      picked.push(file);
    }
    if (picked.length === 0) return;
    const pending = picked.map((file) => ({
      key: `upload-${(uploadSeq.current += 1)}`,
      name: file.name,
      project,
    }));
    setUploads((current) => [...current, ...pending]);
    for (let index = 0; index < picked.length; index += 1) {
      const file = picked[index];
      const marker = pending[index];
      try {
        const result = await apiUpload(project, file);
        changeAttachments(project, (current) => {
          if (!result?.attachment?.id || current.some((item) => item.id === result.attachment.id)) {
            return current;
          }
          return current.length >= MAX_FILES ? current : [...current, result.attachment];
        });
      } catch (reason) {
        if (dataRef.current?.selectedProject?.project === project) {
          setToast(reason?.message ?? '附件上传失败。');
        }
      } finally {
        setUploads((current) => current.filter((item) => item.key !== marker.key));
      }
    }
  }, [changeAttachments]);
  const removeAttachment = useCallback((id) => {
    changeAttachments(displayProject, (current) => current.filter((item) => item.id !== id));
  }, [changeAttachments, displayProject]);
  const selected = useMemo(
    () => tree.sessions.find((row) => row.sessionId === selectedId) ?? null,
    [tree.sessions, selectedId],
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const selectSession = useCallback((id) => {
    setSelectedId(id);
    setActiveTurn(null);
    if (!id) return;
    const currentLayout = layoutRef.current;
    if (!currentLayout?.timeline) return;
    const node = currentLayout.nodes.find((item) => item.id === id);
    if (!node) return;
    setView((current) => {
      const screenTop = current.y + node.y * current.z;
      const screenBottom = screenTop + currentLayout.nodeH * current.z;
      if (screenBottom < 0 || screenTop > viewportRef.current.height) return current;
      const nodeRight = current.x + (node.x + currentLayout.nodeW) * current.z;
      // The Detail overlay sits at the top-right of the canvas; when a newly
      // selected Session would hide behind it, pan left just enough to keep
      // the card visible without changing the zoom level.
      const safeRight = viewportRef.current.width - 320;
      if (nodeRight <= safeRight) return current;
      lastFit.current = null;
      return { ...current, x: current.x - (nodeRight - safeRight) };
    });
  }, []);
  const beginNodeDrag = useCallback((sessionId) => {
    const project = dataRef.current?.selectedProject?.project;
    if (!project) return;
    positionSeq.current.set(sessionId, (positionSeq.current.get(sessionId) ?? 0) + 1);
  }, []);
  const moveNodePosition = useCallback((sessionId, x, y) => {
    const project = dataRef.current?.selectedProject?.project;
    if (!project || !Number.isFinite(x) || !Number.isFinite(y)) return;
    setPositionDrafts((current) => ({
      ...current,
      [sessionId]: { project, x, y, dragging: true },
    }));
  }, []);
  const cancelNodeDrag = useCallback((sessionId) => {
    setPositionDrafts((current) => {
      if (current[sessionId]?.dragging !== true) return current;
      const next = { ...current };
      delete next[sessionId];
      return next;
    });
  }, []);
  const finishNodeDrag = useCallback(async (sessionId, x, y) => {
    const project = dataRef.current?.selectedProject?.project;
    if (!project || !Number.isFinite(x) || !Number.isFinite(y)) {
      cancelNodeDrag(sessionId);
      return;
    }
    const position = { x: Math.round(x), y: Math.round(y) };
    setPositionDrafts((current) => {
      if (current[sessionId]?.project !== project) return current;
      return { ...current, [sessionId]: { project, ...position, dragging: false } };
    });
    const seq = positionSeq.current.get(sessionId) ?? 0;
    // Serialize position writes and layout resets so an older drag save can
    // never land after a newer drag or a reset and resurrect stale coordinates.
    const previous = positionQueue.current;
    const task = previous
      .catch(() => {})
      .then(() => apiOp('position', { project, sessionId, x: position.x, y: position.y }));
    positionQueue.current = task;
    try {
      await task;
      if (positionSeq.current.get(sessionId) !== seq) return;
      // Keep the draft overlaid until a fresh Host poll reports the saved
      // coordinates. A poll that started before the save may still arrive with
      // the old position; clearing on the API response alone would let it move
      // the card back momentarily.
    } catch (reason) {
      if (positionSeq.current.get(sessionId) !== seq) return;
      setToast(reason?.message ?? '保存节点位置失败。');
      setPositionDrafts((current) => {
        const draft = current[sessionId];
        if (!draft || draft.project !== project || draft.dragging) return current;
        if (draft.x !== position.x || draft.y !== position.y) return current;
        const next = { ...current };
        delete next[sessionId];
        return next;
      });
    }
  }, [cancelNodeDrag]);
  const toggleTurn = useCallback((sessionId, turn) => {
    setActiveTurn((current) =>
      current && current.sessionId === sessionId && current.turn === turn ? null : { sessionId, turn },
    );
  }, []);
  // A turn highlight survives state polls while the boundary exists; a
  // closed/replaced turn or turning turn display off clears it. Escape clears
  // without ever activating another turn.
  useEffect(() => {
    if (!activeTurn) return undefined;
    const row = tree.sessions.find((item) => item.sessionId === activeTurn.sessionId);
    const exists = showTurns
      && !!row
      && (row.boundaries ?? []).some((boundary) => Number(boundary.turn) === activeTurn.turn);
    if (!exists) {
      setActiveTurn(null);
      return undefined;
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setActiveTurn(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTurn, showTurns, tree.sessions]);
  const pendingList = data?.pending ?? [];
  const pending = pendingList[0] ?? null;
  const pendingIds = useMemo(
    () => new Set(pendingList.map((item) => item.targetSessionId).filter(Boolean)),
    [pendingList],
  );
  const pendingGroups = useMemo(() => groupPendingProposals(pendingList), [pendingList]);
  const pendingGroupSizes = useMemo(() => {
    const sizes = new Map();
    for (const group of pendingGroups) {
      if (!group.merged) continue;
      for (const member of group.members) sizes.set(member.token, group.members.length);
    }
    return sizes;
  }, [pendingGroups]);
  const dispatchableGroups = useMemo(
    () => pendingGroups.filter((group) => group.primary.action !== 'ask'),
    [pendingGroups],
  );
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  selectedIdRef.current = selectedId;
  const resetPositions = useCallback(async () => {
    const project = dataRef.current?.selectedProject?.project;
    if (!project || resetProject === project) return;
    setResetProject(project);
    setPositionDrafts({});
    for (const [sessionId, seq] of positionSeq.current) {
      positionSeq.current.set(sessionId, seq + 1);
    }
    const task = positionQueue.current
      .catch(() => {})
      .then(() => apiOp('resetPositions', { project }));
    positionQueue.current = task;
    try {
      await task;
      const next = await refresh(true);
      if (dataRef.current?.selectedProject?.project !== project) {
        setResetProject((current) => (current === project ? null : current));
        return;
      }
      // Authoritative data is already empty after the refresh; mirror it
      // optimistically too so a failed follow-up poll cannot revive old spots.
      setData((current) => (
        current && current.selectedProject?.project === project
          ? { ...current, positions: {} }
          : current
      ));
      setResetProject((current) => (current === project ? null : current));
      const sessions = next?.tree?.sessions ?? dataRef.current?.tree?.sessions ?? [];
      const auto = buildLayout(
        sessions,
        layoutMode,
        showTurns ? { showTurns: true, collapsedTurns } : {},
      );
      if (auto.nodes.length > 0) {
        const fitted = fitSelection(auto, viewportRef.current, layoutMode, {
          bottomReserve: fitReserve(composerTopRef.current, pendingRef.current),
          rightReserve: selectedIdRef.current ? 320 : 0,
        });
        fitKey.current = `${project}|${layoutMode}|${showTurns ? 'turns' : 'plain'}`;
        lastFit.current = fitted;
        setView(fitted);
      }
    } catch (reason) {
      setResetProject((current) => (current === project ? null : current));
      setToast(reason?.message ?? '重置布局失败。');
    }
  }, [refresh, layoutMode, showTurns, collapsedTurns, resetProject]);
  const onboarding = data?.onboarding;
  const onboardingRunning = onboarding?.status === 'running';
  const raRunning = !!data?.ra?.running;
  const disabled = onboardingRunning || raRunning || !data?.selectedProject;
  const disabledReason = onboardingRunning
    ? `首次接入索引进行中（${onboarding.done}/${onboarding.total}），完成后才能路由。`
    : raRunning
      ? 'Router 正在判断上一个任务；完成后可以继续发送。'
      : !data?.selectedProject
        ? '还没有可路由的项目会话。'
        : '';

  // Files can be dropped anywhere on the panel; the drag depth counter keeps
  // the overlay visible while the pointer crosses child elements.
  const filesAvailable = data?.probe?.fileUploads !== false;
  const canAcceptDrop = filesAvailable && !disabled && !busy && !switching && activeUploads.length === 0;
  const dropAllowed = useRef(false);
  dropAllowed.current = canAcceptDrop;
  const hasDraggedFiles = (event) =>
    Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const onPanelDragEnter = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    if (!dropAllowed.current) return;
    dragDepth.current += 1;
    setDropActive(true);
  };
  const onPanelDragOver = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    try {
      if (event.dataTransfer) event.dataTransfer.dropEffect = dropAllowed.current ? 'copy' : 'none';
    } catch {
      // Synthetic drag events may expose a read-only DataTransfer.
    }
    if (dropAllowed.current && !dropActive) setDropActive(true);
  };
  const onPanelDragLeave = (event) => {
    if (!hasDraggedFiles(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  };
  const onPanelDrop = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    if (!dropAllowed.current) return;
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) addFiles(files);
  };

  useEffect(() => {
    if (canAcceptDrop || !dropActive) return;
    dragDepth.current = 0;
    setDropActive(false);
  }, [canAcceptDrop, dropActive]);

  // The composer floats over the canvas. Measuring the whole stack (proposal
  // card + input) lets the zoom controls and the fit logic stay clear of it at
  // any panel size, including the narrow side-panel layout.
  const measureComposer = useCallback(() => {
    const panel = panelRef.current;
    const composer = composerRef.current;
    if (!panel || !composer) return;
    const next = Math.max(0, Math.round(panel.getBoundingClientRect().bottom - composer.getBoundingClientRect().top));
    setComposerTop((current) => (Math.abs(current - next) > 1 ? next : current));
  }, []);

  useEffect(() => {
    const element = composerRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(measureComposer);
    observer.observe(element);
    measureComposer();
    return () => observer.disconnect();
  }, [measureComposer]);

  // Fit on the first paint of a project/layout, and again when the container
  // size settles (the first ResizeObserver reading arrives after the panel is
  // mounted). Later polls and newly added sessions do not move the viewport.
  useEffect(() => {
    if (!data?.selectedProject || layout.nodes.length === 0) return;
    const key = `${data.selectedProject.project}|${layoutMode}|${showTurns ? 'turns' : 'plain'}`;
    if (fitKey.current === key) return;
    fitKey.current = key;
    const fitted = fitSelection(layout, viewportRef.current, layoutMode, {
      bottomReserve: fitReserve(composerTopRef.current, pending),
      rightReserve: selectedId ? 320 : 0,
    });
    lastFit.current = fitted;
    setView(fitted);
  }, [data?.selectedProject, layoutMode, layout.nodes.length, pending, showTurns]);

  const handleViewport = useCallback(
    (next) => {
      setViewport(next);
      measureComposer();
      setView((current) => {
        const fitted = lastFit.current;
        if (
          fitted &&
          Math.abs(current.x - fitted.x) < 1 &&
          Math.abs(current.y - fitted.y) < 1 &&
          Math.abs(current.z - fitted.z) < 0.001
        ) {
          const replacement = fitSelection(layoutRef.current, next, layoutMode, {
            bottomReserve: fitReserve(composerTopRef.current, pendingRef.current),
            rightReserve: selectedIdRef.current ? 320 : 0,
          });
          lastFit.current = replacement;
          return replacement;
        }
        return current;
      });
    },
    [layoutMode, measureComposer],
  );

  // Detect a new auto-executed dispatch row and surface it once. Seen history
  // belongs to one project: switching workspaces seeds it from the new
  // project's existing rows and drops the previous project's settled tokens.
  useEffect(() => {
    const rows = data?.history ?? [];
    const projectKey = data?.selectedProject?.project ?? null;
    const { switched, fresh } = historyWatcher.current.observe(projectKey, rows);
    if (switched) {
      settledTokens.current.clear();
      return;
    }
    for (const row of fresh) {
      if (row.mode === 'auto') setToast(autoDispatchNotice(row));
    }
  }, [data?.history, data?.selectedProject?.project]);

  // A proposal that disappears outside this panel (expired token, another tab,
  // lastSeq 409) only raises a notice. The task was already handed to the
  // Router, so it must not reappear in the composer.
  useEffect(() => {
    const list = data?.pending ?? [];
    const projectKey = data?.selectedProject?.project ?? null;
    const current = new Map(list.map((proposal) => [proposal.token, proposal]));
    if (pendingProject.current !== projectKey) {
      pendingProject.current = projectKey;
      pendingTokens.current = current;
      return;
    }
    for (const [token, proposal] of pendingTokens.current) {
      if (current.has(token) || settledTokens.current.has(token)) continue;
      if (proposal.project && projectKey && proposal.project !== projectKey) continue;
      setToast('提议已失效。');
    }
    pendingTokens.current = current;
  }, [data?.pending, data?.selectedProject?.project]);

  // The Host records the active task before the Agent starts. If the Agent
  // goes idle without producing a proposal, surface an actionable failure
  // instead of a spinner that silently disappeared.
  useEffect(() => {
    const task = data?.ra?.task ?? null;
    const running = !!data?.ra?.running;
    const hasPending = (data?.pending ?? []).length > 0;
    if (!task || hasPending || running || Date.now() - Number(task.at || 0) < 8000) {
      setRaIssue(null);
      return;
    }
    setRaIssue((current) =>
      current?.kind === 'no-proposal' && current.task?.at === task.at
        ? current
        : { kind: 'no-proposal', task },
    );
  }, [data?.ra?.task, data?.ra?.running, data?.pending]);

  useEffect(() => {
    if (!raRunning) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [raRunning]);

  // User edits made while the project-entry raMode read is in flight must not
  // be overwritten by that read.
  const touchMode = useCallback(() => {
    modeTouched.current = true;
  }, []);
  const touchPermissions = useCallback(() => {
    permissionsTouched.current = true;
  }, []);

  const run = async (work, successMessage) => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (successMessage) setToast(successMessage);
      await refresh(true);
      return result;
    } catch (reason) {
      setError(reason);
      setToast(reason.message);
      await refresh(true);
      throw reason;
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const sourceProject = data?.selectedProject?.project;
    const text = task.trim();
    const attachmentIds = attachments.map((item) => item.id);
    if (!sourceProject || switching || (!text && attachmentIds.length === 0) || disabled || activeUploads.length > 0) return;
    try {
      await run(
        () => apiOp('ask', {
          project: sourceProject,
          task: text,
          attachmentIds,
          composer: { mode, permissions, auto },
        }),
        auto ? '已提交；自动执行' : '已提交',
      );
      // Only drop the draft once the Host accepted it; a failed send keeps
      // the user's text and attachments for a retry.
      setTaskFor(sourceProject, '');
      changeAttachments(sourceProject, []);
    } catch {
      // run() already surfaced the error.
    }
  };

  const manualSend = async (action, atSeq) => {
    const sourceProject = data?.selectedProject?.project;
    const text = task.trim();
    const attachmentIds = attachments.map((item) => item.id);
    if (!sourceProject || switching || (!text && attachmentIds.length === 0) || !selected || disabled || activeUploads.length > 0) return;
    try {
      await run(async () => {
        const response = await apiOp('manual', {
          project: sourceProject,
          task: text,
          attachmentIds,
          action,
          targetSessionId: action === 'new' ? null : selected.sessionId,
          atSeq: action === 'fork' ? atSeq : null,
          composer: { mode, permissions, auto: false },
        });
        const result = response.result;
        const id = result?.sessionId ?? result?.targetSessionId;
        if (id) {
          setNewIds((current) => new Set(current).add(id));
          window.setTimeout(() => {
            setNewIds((current) => {
              const next = new Set(current);
              next.delete(id);
              return next;
            });
          }, 2400);
          if (result.result === 'forked' || result.result === 'created') selectSession(id);
        }
        return response;
      }, action === 'fork' ? '已分叉' : action === 'new' ? '已新建' : '已发送');
      setTaskFor(sourceProject, '');
      changeAttachments(sourceProject, []);
    } catch {
      // run() already surfaced the error and the task stays in the composer
      // because the dispatch did not happen.
    }
  };

  const highlightDispatched = (result) => {
    const id = result?.sessionId ?? result?.targetSessionId;
    if (!id) return;
    setNewIds((current) => new Set(current).add(id));
    window.setTimeout(() => {
      setNewIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, 2400);
    if (result.result === 'forked' || result.result === 'created') selectSession(id);
  };

  const dispatchTokens = async (tokens) => {
    const project = dataRef.current?.selectedProject?.project;
    if (!project || tokens.length === 0) return null;
    // Mark first so the disappearance it causes (merged siblings included)
    // is not reported as an expired proposal by the pending-list watcher.
    for (const token of tokens) settledTokens.current.add(token);
    setBusy(true);
    setError(null);
    try {
      const response = await apiOp('dispatch', { project, tokens });
      const results = response?.results ?? [];
      for (const item of results) {
        for (const token of item.tokens ?? []) settledTokens.current.add(token);
      }
      const delivered = results.filter((item) => item.ok);
      const failed = results.filter((item) => !item.ok);
      for (const item of delivered) highlightDispatched(item.result);
      if (failed.length > 0) {
        const message = failed.length === results.length
          ? `派发失败：${failed[0].message}`
          : `${failed.length} 项未派发：${failed[0].message}`;
        setError(new Error(message));
        setToast(message);
      } else if (results.length > 1) {
        setToast(`已派发 ${results.length} 项`);
      } else if (delivered[0]?.tokens?.length > 1) {
        setToast(`已合并派发 ${delivered[0].tokens.length} 点`);
      } else {
        setToast('已派发');
      }
      await refresh(true);
      return response;
    } catch (reason) {
      setError(reason);
      setToast(reason.message);
      await refresh(true).catch(() => {});
      return null;
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (proposal) => {
    const groups = groupPendingProposals(dataRef.current?.pending ?? []);
    const group = groups.find((item) => item.tokens.includes(proposal.token));
    await dispatchTokens(group?.tokens ?? [proposal.token]);
  };

  const dispatchAll = async () => {
    const groups = groupPendingProposals(dataRef.current?.pending ?? [])
      .filter((group) => group.primary.action !== 'ask');
    const tokens = groups.flatMap((group) => group.tokens);
    await dispatchTokens(tokens);
  };

  const choose = async (proposal, atSeq) => {
    await run(
      () => apiOp('choose', { project: data.selectedProject.project, token: proposal.token, atSeq }),
      '分叉点已更新。',
    ).catch(() => {});
  };

  const abandon = async (proposal) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp('abandon', { project: data.selectedProject.project, token: proposal.token }),
        '提议已取消。',
      );
      // Explicitly cancelling returns the original submitted content to the
      // composer so the user can edit or resend it without retyping.
      setTask(String(proposal.sourceTask ?? proposal.task ?? ''));
    } catch {
      // run() already surfaced the error.
    }
  };

  const answer = async (proposal, value) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp('answer', { project: data.selectedProject.project, token: proposal.token, answer: value }),
        '已回答 Router。',
      );
    } catch {
      // run() already surfaced the error.
    }
  };

  const retry = async (proposal, note) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp('retry', { project: data.selectedProject.project, token: proposal.token, note }),
        note ? '已带着纠正交给 Router 重新判断。' : '已请 Router 重新判断。',
      );
    } catch {
      // run() already surfaced the error.
    }
  };

  const retarget = async (proposal, sessionId) => {
    await run(
      () => apiOp('retarget', { project: data.selectedProject.project, token: proposal.token, sessionId }),
      '目标已更新。',
    ).catch(() => {});
  };

  const cancelTask = async () => {
    const submitted = data?.ra?.task?.task;
    try {
      await run(
        () => apiOp('cancelTask', { project: data.selectedProject.project }),
        '已取消 Router 的判断。',
      );
      if (submitted) setTask(String(submitted));
    } catch {
      // run() already surfaced the error.
    }
    setRaIssue(null);
  };

  const retryTask = async () => {
    const failed = raIssue?.task;
    if (!failed?.task) return;
    setRaIssue(null);
    await run(
      () =>
        apiOp('ask', {
          project: data.selectedProject.project,
          task: failed.task,
          attachmentIds: (failed.attachments ?? []).map((item) => item.id),
          composer: failed.composer ?? { mode, permissions, auto },
        }),
      '已重新提交',
    ).catch(() => {});
  };

  const startIndex = async (action = 'start') => {
    await run(
      () => apiOp('onboarding', { project: data.selectedProject.project, action }),
      action === 'retry' ? '正在重试索引…' : '正在建立会话索引…',
    ).catch(() => {});
  };

  const skipIndex = async () => {
    await run(
      () => apiOp('onboarding', { project: data.selectedProject.project, action: 'skip' }),
      '稍后可从画布上方的提示条开始索引。',
    ).catch(() => {});
  };

  const compress = async (session) => {
    const projectKey = data?.selectedProject?.project;
    const sessionId = session?.sessionId;
    if (!projectKey || !sessionId || compactingRef.current.has(sessionId)) return;
    compactingRef.current.add(sessionId);
    setCompactingIds((current) => new Set(current).add(sessionId));
    try {
      // Compression can be slow; unlike run(), it must not hold the global
      // busy flag (which would disable the composer and label it "sending").
      await apiOp('compress', { project: projectKey, sessionId });
      setToast('上下文压缩完成。');
      await refresh(true);
    } catch (reason) {
      setError(reason);
      setToast(reason?.message ?? '压缩失败。');
      await refresh(true);
    } finally {
      compactingRef.current.delete(sessionId);
      setCompactingIds((current) => {
        if (!current.has(sessionId)) return current;
        const next = new Set(current);
        next.delete(sessionId);
        return next;
      });
    }
  };

  const stop = async (session) => {
    await run(
      () => apiOp('stop', { project: data.selectedProject.project, sessionId: session.sessionId }),
      '已停止跟踪；可在 Router 设置的“会话索引”中重新勾选。',
    ).catch(() => {});
    if (selectedId === session.sessionId) selectSession(null);
  };

  const applyTracking = async (changes) => {
    const list = Array.isArray(changes) ? changes : [changes];
    const added = list.reduce((sum, change) => sum + (change.track?.length ?? 0), 0);
    const removed = list.reduce((sum, change) => sum + (change.untrack?.length ?? 0), 0);
    if (added === 0 && removed === 0) return;
    const message =
      added > 0 && removed > 0
        ? `已索引 ${added} 个会话，取消索引 ${removed} 个。`
        : added > 0
          ? added === 1
            ? '已纳入索引。'
            : `已纳入索引 ${added} 个会话。`
          : removed === 1
            ? '已取消索引。'
            : `已取消索引 ${removed} 个会话。`;
    await run(
      async () => {
        for (const change of list) {
          const track = change?.track ?? [];
          const untrack = change?.untrack ?? [];
          if (!change?.project || (track.length === 0 && untrack.length === 0)) continue;
          await apiOp('tracking', { project: change.project, track, untrack });
        }
      },
      message,
    );
  };

  const loadWorkspaceSessions = useCallback(async () => {
    // The API routes still require the currently selected project; the `all`
    // flag tells the Host to return every workspace's group.
    const selected = dataRef.current?.selectedProject?.project;
    const result = await apiOp('allSessions', {
      project: selected,
      all: true,
    });
    // New Host: one request returns every group. Previous Host build: it
    // ignores `all`, so fall back to one legacy read per listed workspace.
    return collectWorkspaceGroups(
      result,
      dataRef.current?.projects ?? [],
      selected,
      (project) => apiOp('allSessions', { project }),
    );
  }, []);

  const rename = async (sessionId, title) => {
    await run(
      () => apiOp('rename', { project: data.selectedProject.project, sessionId, title }),
      '名称已更新。',
    ).catch(() => {});
  };

  const saveSettings = async (settings) => {
    // Let the error propagate: SettingsModal keeps itself open and the panel's
    // run() shows the message. Swallowing it here made a failed save look
    // successful.
    // Only a layout change needs the canvas re-fitted; toggling turn display
    // must not jump the viewport.
    if (settings.layout !== data?.settings?.layout) fitKey.current = '';
    return run(
      () => apiOp('settings', { project: data.selectedProject.project, settings }),
      '设置已保存。',
    );
  };

  const fitAll = () => {
    if (!layout.nodes.length) return;
    const bounds = boundsOf(layout.nodes, layout.nodeW, layout.nodeH);
    const width = viewport.width;
    const height = viewport.height;
    const reserve = fitReserve(composerTopRef.current, pending);
    const gutterX = layout.timeline && layoutMode === 'horizontal' ? 56 : 0;
    const gutterY = layout.timeline && layoutMode === 'vertical' ? 56 : 0;
    const rightReserve = layout.timeline && selectedId ? 320 : 0;
    const z = clamp(
      Math.min(
        (width - 60 - gutterX - rightReserve) / Math.max(1, bounds.width),
        (height - reserve - gutterY) / Math.max(1, bounds.height),
      ),
      0.25,
      1.4,
    );
    const fitted = {
      x: (width - bounds.width * z) / 2 - bounds.minX * z,
      y: (height - reserve - bounds.height * z) / 2 - bounds.minY * z,
      z,
    };
    lastFit.current = fitted;
    setView(fitted);
  };

  const latest = () => {
    const sessionNodes = layout.nodes.filter((node) => (node.kind ?? 'session') === 'session');
    if (!sessionNodes.length) return;
    const node = [...sessionNodes].sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0))[0];
    lastFit.current = null;
    setView(centerOn(node, viewportRef.current, Math.max(0.75, view.z), layout.nodeW, layout.nodeH));
  };

  const onSearchKey = (event) => {
    if (event.key !== 'Enter') return;
    const query = search.trim().toLowerCase();
    if (!query) return;
    let hit = tree.sessions.find((row) => String(row.title).toLowerCase().includes(query));
    let matchedTurn = null;
    if (!hit && showTurns) {
      for (const row of tree.sessions) {
        const boundary = (row.boundaries ?? []).find((item) =>
          String(item.label ?? '').toLowerCase().includes(query),
        );
        if (boundary) {
          hit = row;
          matchedTurn = boundary;
          break;
        }
      }
    }
    if (!hit) return;
    setSelectedId(hit.sessionId);
    setActiveTurn(matchedTurn ? { sessionId: hit.sessionId, turn: Number(matchedTurn.turn) } : null);
    // A turn hit locates and centers that turn; a title hit centers its Session.
    const node = layout.nodes.find(
      (row) => (row.kind ?? 'session') === 'session' && row.sessionId === hit.sessionId,
    );
    const turnNode = matchedTurn && showTurns
      ? layout.nodes.find(
          (row) => row.kind === 'turn'
            && row.sessionId === hit.sessionId
            && Number(row.turn) === Number(matchedTurn.turn),
        )
      : null;
    const target = turnNode ?? node;
    if (target) setView(centerOn(target, viewportRef.current, Math.max(0.8, view.z), layout.nodeW, layout.nodeH));
  };

  const currentTitle = onboarding?.current
    ? tree.sessions.find((row) => row.sessionId === onboarding.current)?.title
    : null;

  const changeProject = (next) => {
    const current = dataRef.current;
    if (!current || !next) return;
    const shown = switchRef.current?.project ?? current.selectedProject?.project ?? null;
    if (next === shown) return;
    const confirmed = current.selectedProject?.project ?? null;
    const row = (current.projects ?? []).find((item) => item.project === next);
    changeSwitchState(next === confirmed ? null : { project: next, label: row?.name ?? next });
    // Any request for the workspace being left is now stale.
    refreshSeq.current += 1;
    setError(null);
    setProject(next);
    selectSession(null);
    setDropActive(false);
    dragDepth.current = 0;
    fitKey.current = '';
  };

  return (
    <div
      className="dra"
      ref={panelRef}
      style={{ '--dra-composer-top': `${composerTop}px` }}
      onDragEnter={onPanelDragEnter}
      onDragOver={onPanelDragOver}
      onDragLeave={onPanelDragLeave}
      onDrop={onPanelDrop}
    >
      <header className="dra-header">
        <div className="dra-brand">
          <RouterIcon />
          <span>Router</span>
        </div>
        <div className="dra-search">
          <SearchIcon width={14} height={14} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={onSearchKey}
            placeholder="搜索会话"
            aria-label="搜索会话"
          />
        </div>
        <div className="dra-head-actions">
          <Tip asChild label="派发记录">
            <button className="dra-icon-btn" type="button" aria-label="派发记录" onClick={() => setModal('history')}>
              <HistoryIcon />
            </button>
          </Tip>
          <Tip asChild label="设置">
            <button className="dra-icon-btn" type="button" aria-label="设置" onClick={() => setModal('settings')}>
              <SettingsIcon />
            </button>
          </Tip>
        </div>
      </header>

      <div className="dra-body">
        {error ? (
          <div className="dra-error" role="alert">
            <span>{error.message}</span>
            <button className="dra-btn dra-btn-sm" type="button" onClick={() => refresh(false)}>重试</button>
          </div>
        ) : null}

        <IndexBanner onboarding={onboarding} onStart={startIndex} />

        <div
          className="dra-stage"
          key={activeProject ?? 'none'}
          ref={stageRef}
          data-switching={switching ? 'true' : 'false'}
          aria-hidden={switching ? 'true' : undefined}
        >
          {layout.nodes.length > 0 ? (
            <Canvas
              layout={layout}
              view={view}
              setView={setView}
              selectedId={selectedId}
              pendingIds={pendingIds}
              compactingIds={compactingIds}
              newIds={newIds}
              search={search}
              showTurns={showTurns}
              activeTurn={activeTurn}
              collapsedTurns={collapsedTurns}
              allTurnsCollapsed={allTurnsCollapsed}
              onToggleAllTurns={toggleAllTurns}
              onToggleSessionTurns={toggleSessionTurns}
              onActivateTurn={(sessionId, turn) => toggleTurn(sessionId, turn)}
              onSelect={selectSession}
              onOpen={(id) => openSession?.(id)}
              onDragStart={beginNodeDrag}
              onDragMove={moveNodePosition}
              onDragEnd={finishNodeDrag}
              onDragCancel={cancelNodeDrag}
              onViewportChange={handleViewport}
              onFit={fitAll}
              onLatest={latest}
              onResetLayout={resetPositions}
              resettingLayout={resetProject === activeProject}
            />
          ) : (
            <div className="dra-empty">
              <h3>
                {loading
                  ? '读取中…'
                  : data?.selectedProject
                    ? '暂无会话'
                    : '暂无项目'}
              </h3>
              <p>
                {data?.selectedProject
                  ? `最近 ${data?.settings?.trackingDays ?? 7} 天`
                  : '先在 DSH 中打开项目'}
              </p>
            </div>
          )}
        </div>

        {switching ? (
          <div
            className="dra-project-transition"
            data-project-transition
            role="status"
            aria-live="polite"
          >
            <div className="dra-project-transition-card">
              <div className="dra-project-transition-line">
                <span className="dra-spin" aria-hidden="true" />
                <span>正在切换到</span>
                <strong>{switchState.label}</strong>
                <span>…</span>
              </div>
              <span className="dra-project-transition-track" aria-hidden="true"><i /></span>
            </div>
          </div>
        ) : null}

        {selected ? (
          <Detail
            session={selected}
            onOpen={(id) => openSession?.(id)}
            onCompress={(session) => {
              if (!compactingRef.current.has(session.sessionId)) setModal({ type: 'compress', session });
            }}
            onStop={(session) => setModal({ type: 'stop', session })}
            onRename={rename}
            onClose={() => selectSession(null)}
            compacting={compactingIds.has(selected.sessionId)}
            canCompress={data?.probe?.compact !== false}
          />
        ) : null}

        <div className="dra-composer-wrap" ref={composerRef}>
          {!switching && pendingList.length > 0 ? (
            <>
              {dispatchableGroups.length > 1 ? (
                <div className="dra-proposals-bar">
                  <button
                    className="dra-btn dra-btn-primary dra-btn-sm"
                    type="button"
                    data-dispatch-all
                    disabled={busy}
                    onClick={dispatchAll}
                  >
                    {busy ? '派发中…' : '一键派发'}
                  </button>
                </div>
              ) : null}
              <div className="dra-proposals">
                {pendingList.map((proposal, index) => {
                  const target = proposal.targetSessionId
                    ? tree.sessions.find((row) => row.sessionId === proposal.targetSessionId) ?? null
                    : null;
                  return (
                    <ProposalCard
                      key={proposal.token}
                      proposal={proposal}
                      target={target}
                      sessions={tree.sessions}
                      index={index}
                      total={pendingList.length}
                      busy={busy}
                      mergeCount={pendingGroupSizes.get(proposal.token) ?? 1}
                      onConfirm={confirm}
                      onChoose={choose}
                      onAbandon={abandon}
                      onAnswer={answer}
                      onRetry={retry}
                      onRetarget={retarget}
                    />
                  );
                })}
              </div>
            </>
          ) : !switching && data?.ra?.running ? (
            <div className="dra-proposal">
              <div className="dra-proposal-head">
                <span className="dra-spin" />
                <span>
                  判断中…
                  {data?.ra?.task?.at ? ` ${Math.max(0, Math.floor((clock - Number(data.ra.task.at)) / 1000))}s` : ''}
                </span>
                <span className="dra-spacer" />
                <button className="dra-btn dra-btn-sm" type="button" disabled={busy} onClick={cancelTask}>
                  取消
                </button>
              </div>
              {data?.ra?.task?.at && clock - Number(data.ra.task.at) > 60000 ? (
                <p className="dra-proposal-reason">超过 60 秒</p>
              ) : null}
            </div>
          ) : !switching && raIssue ? (
            <div className="dra-proposal" data-issue="true">
              <div className="dra-proposal-head">
                <span className="dra-badge" data-tone="warn">未完成</span>
                <span>未生成提议</span>
              </div>
              <p className="dra-proposal-reason">模型未调用提议工具，或执行超时。</p>
              <div className="dra-proposal-actions">
                <button className="dra-btn dra-btn-primary dra-btn-sm" type="button" disabled={busy} onClick={retryTask}>
                  重试
                </button>
                <button className="dra-btn dra-btn-sm" type="button" onClick={() => setModal('settings')}>
                  换模型
                </button>
                <span className="dra-spacer" />
                <button className="dra-btn dra-btn-ghost dra-btn-sm" type="button" disabled={busy} onClick={cancelTask}>
                  取消
                </button>
              </div>
            </div>
          ) : null}
          <Composer
            projectControl={(
              <Select
                className="dra-project dra-composer-project"
                value={displayProject ?? ''}
                onChange={changeProject}
                options={(data?.projects ?? []).map((row) => ({
                  value: row.project,
                  label: row.name,
                }))}
                placeholder={(data?.projects ?? []).length === 0 ? '无工作区' : '选择工作区'}
                disabled={(data?.projects ?? []).length === 0}
                ariaLabel="工作区"
                title={displayProject ?? '选择一个工作区'}
                menuMinWidth={200}
              />
            )}
            task={task}
            setTask={setTask}
            mode={mode}
            setMode={(next) => {
              touchMode();
              setMode(next);
            }}
            permissions={permissions}
            setPermissions={(next) => {
              touchPermissions();
              setPermissions(next);
            }}
            auto={auto}
            setAuto={setAuto}
            busy={busy}
            disabled={disabled || switching}
            disabledReason={switching ? `正在切换到「${switchState.label}」…` : disabledReason}
            onSend={send}
            onManualSend={manualSend}
            manualTarget={selected}
            onClearTarget={() => selectSession(null)}
            planAvailable={data?.probe?.planMode !== false}
            permissionAvailable={data?.probe?.permissionPresets !== false}
            attachments={attachments}
            uploads={activeUploads}
            onAddFiles={addFiles}
            onRemoveAttachment={removeAttachment}
            filesAvailable={filesAvailable}
          />
        </div>

        <OnboardingOverlay
          onboarding={onboarding}
          currentTitle={currentTitle}
          trackingDays={data?.settings?.trackingDays ?? 7}
          onStart={() => startIndex('start')}
          onSkip={skipIndex}
        />
        <Toast message={toast} />
        <div
          className="dra-drop"
          data-drop-active={dropActive ? 'true' : 'false'}
          data-drop-overlay
          role="status"
          aria-live="polite"
          aria-hidden={dropActive ? undefined : 'true'}
        >
          <PaperclipIcon width={22} height={22} />
          <span className="dra-drop-title">松开以添加文件</span>
          <span className="dra-drop-hint">最多 8 个，单个不超过 25 MB</span>
        </div>
      </div>

      {modal === 'settings' ? (
        <SettingsModal
          settings={data?.settings}
          models={data?.models}
          onSave={saveSettings}
          onLoadWorkspaces={loadWorkspaceSessions}
          onApplyTracking={applyTracking}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal === 'history' ? (
        <HistoryModal
          ra={data?.ra}
          history={data?.history}
          onOpenRA={(id) => {
            setModal(null);
            openSession?.(id);
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.type === 'compress' ? (
        <CompressModal
          session={modal.session}
          onConfirm={compress}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.type === 'stop' ? (
        <StopModal
          session={modal.session}
          onConfirm={stop}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}
