/**
 * Browser half of the Git panel plugin.
 *
 * A custom section inside DSH's own Session panel. The first row has three
 * equal-width icon groups for commit/upload, batch/single, and Chinese/English.
 * The second row pairs the branch strip (name and changed count only) with the
 * primary action at equal widths while idle. Preview and result actions are
 * icon buttons with accessible names and tooltips. Errors stay out of the
 * layout: a compact alert icon reveals the complete localized message in a
 * theme-aware tooltip (and the branch retry control retries on activation).
 * Generation uses the clicking Session's current model through the Host and
 * never appends Session events.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-git-actions",
  factory(require) {
    const React = require("react");
    const { createPortal } = require("react-dom");
    const h = React.createElement;

    const NS = "git-actions";
    const API = "/api/git-actions";
    const PANEL_ID = "dga-panel";

    /** Client budgets strictly exceed the Host whole-operation deadlines plus transport slack. */
    const REQUEST_TIMEOUTS = Object.freeze({
      status: 15_000,
      generate: 135_000,
      commit: 135_000,
      upload: 200_000,
    });

    const DEFAULT_PARAMS = Object.freeze({
      mode: "commit",
      grouping: "single",
      language: "zh",
    });
    const VALID_PARAMS = Object.freeze({
      mode: new Set(["commit", "upload"]),
      grouping: new Set(["single", "batch"]),
      language: new Set(["zh", "en"]),
    });
    const PARAMS_STORAGE_KEY = "dsh.git-actions.params";

    //#region dictionaries

    const zh = {
      panelTitle: "Git 提交与上传",
      sectionTitle: "提交与上传",
      paramsLabel: "提交参数",
      modeLabel: "操作",
      groupingLabel: "方式",
      languageLabel: "语言",
      modeCommit: "提交",
      modeUpload: "上传",
      groupingBatch: "分批",
      groupingSingle: "一批",
      languageZh: "中文",
      languageEn: "英文",
      actionCommit: "提交",
      actionUploadDirty: "提交并上传",
      actionUploadClean: "上传",
      statusLoading: "正在读取分支信息…",
      statusRetry: "重试",
      statusFiles: "{count} 个改动",
      statusDetached: "分离 HEAD",
      generatingTitleCommit: "正在生成提交文案…",
      generatingTitleBatch: "正在规划分批提交…",
      regeneratingTitle: "正在重新生成提交信息…",
      executingCommitTitle: "正在提交本地更改…",
      executingBatchTitle: "正在逐批提交，共 {count} 批…",
      executingContinueTitle: "已提交 {done} / {total} 批，继续处理…",
      executingUploadTitle: "正在提交并上传当前分支…",
      uploadingBranchTitle: "正在上传当前分支…",
      planNoChangesInfo: "无待提交更改；确认后上传当前分支。",
      previewBatchCount: "共 {count} 批",
      batchTitle: "第 {index} 批",
      singleTitle: "提交文案",
      filesSummary: "{count}个文件",
      messagePlaceholder: "输入提交文案",
      regenerateButton: "重新生成",
      regenerateTitle: "重新生成提交文案",
      regenerateConfirmTitle: "再次点击将覆盖手动修改的文案",
      regenerateConfirmNotice: "再次点击将覆盖你的修改。",
      regeneratePartialTitle: "已有批次提交，不能重新生成剩余方案",
      cancelButton: "取消",
      confirmButton: "确认",
      committedSoFarTitle: "已提交 {count} 个提交",
      batchCommitError: "第 {batch} 批提交失败：{message}",
      resultCommittedTitle: "已完成本地提交",
      resultUploadedTitle: "提交并上传完成",
      resultUpToDateTitle: "远程分支已是最新",
      resultUploadFailedTitle: "提交完成，上传失败",
      resultUploadOnlyFailedTitle: "上传失败",
      resultUploadOnlyTitle: "上传完成",
      resultOnlyCommittedLocal: "共 {count} 个提交仅在本地，尚未上传。",
      resultOnlyUploadedNew:
        "已上传分支 {branch} 至 {remote}，上游 {upstream}。",
      resultOnlyUploadedExisting: "已上传至 {upstream}。",
      resultUpToDate: "远程 {upstream} 已是最新。",
      pushRetryHint: "本地提交已完成；关闭后重试上传。",
      pushOnlyRetryHint: "可重试上传。",
      resultFiles: "{count} 个文件",
      doneButton: "完成",
      errorDetails: "查看错误详情",
      statusRetryLabel: "重试读取分支信息",
      statusRetryHint: "点击重试",
      withDetail: "{base}：{detail}",
      errorInvalidRequest: "请求无效",
      errorSessionNotFound: "找不到当前会话，请切换到该会话后重试",
      errorSessionBusy: "当前会话正忙，请稍后重试",
      errorRemoteUnsupported: "暂不支持上传到远程执行主机上的会话目录",
      errorNotRepo: "当前会话目录不在 Git 仓库中",
      errorGitMissing: "未找到 Git，请先安装 Git 并加入 PATH",
      errorGitUnavailable: "Git 暂时不可用",
      errorNoChanges: "当前没有可提交的更改",
      errorNoModel: "当前会话没有可用的模型，请先选择模型",
      errorNoCommits: "当前分支还没有可上传的提交",
      errorDetachedHead: "当前处于分离 HEAD 状态，请先切换到分支",
      errorNoRemote: "当前仓库没有配置远程仓库",
      errorNoUpstream:
        "当前分支没有配置上游，且存在多个远程仓库，请先手动设置上游分支",
      errorInvalidMessage: "提交信息不能为空，且不能超过长度限制",
      errorCommitFailed: "提交失败",
      errorPushFailed: "上传失败",
      errorGenerateFailed: "生成提交文案失败",
      errorEmptyGeneration: "模型没有返回可用的提交文案，请重试",
      errorRepoTooLarge: "仓库改动过多，无法安全读取",
      errorPlanInvalid: "模型没有返回有效的分批方案，请重新生成",
      errorTooManyFiles: "变更文件过多，无法分批生成，请改用「一批」",
      errorPlanStale: "仓库的更改或分支已发生变化，请重新生成提交信息",
      errorStagedOnly:
        "检测到改动只存在于暂存区、工作区已与 HEAD 相同的文件；无法安全分批提交。请恢复这些文件的工作区改动或取消暂存后重试",
      errorTimeout: "操作超时，请稍后重试",
      errorUnavailable: "插件正在重载，请稍后重试",
      errorCancelled: "操作已取消",
      errorNetwork: "无法连接插件服务，请确认插件已启用并刷新页面后重试",
      errorHostUnavailable: "插件 Host 服务尚未加载，请确认插件已启用",
      errorForbidden:
        "当前页面没有执行此操作的权限，请在已登录的 DSH 界面中重试",
      errorUnknown: "操作失败，请稍后重试",
    };

    const en = {
      panelTitle: "Git commit & push",
      sectionTitle: "Commit & upload",
      paramsLabel: "Commit parameters",
      modeLabel: "Mode",
      groupingLabel: "Grouping",
      languageLabel: "Language",
      modeCommit: "Commit",
      modeUpload: "Upload",
      groupingBatch: "Batch",
      groupingSingle: "Single",
      languageZh: "Chinese",
      languageEn: "English",
      actionCommit: "Commit",
      actionUploadDirty: "Commit & upload",
      actionUploadClean: "Upload",
      statusLoading: "Reading branch information…",
      statusRetry: "Retry",
      statusFiles: "{count} changes",
      statusDetached: "Detached HEAD",
      generatingTitleCommit: "Generating a commit message…",
      generatingTitleBatch: "Planning batched commits…",
      regeneratingTitle: "Regenerating commit information…",
      executingCommitTitle: "Committing local changes…",
      executingBatchTitle: "Committing batches, {count} in total…",
      executingContinueTitle:
        "Committed {done} of {total} batches; continuing…",
      executingUploadTitle: "Committing and pushing the current branch…",
      uploadingBranchTitle: "Pushing the current branch…",
      planNoChangesInfo:
        "No pending changes; confirming pushes the current branch.",
      previewBatchCount: "{count} batches",
      batchTitle: "Batch {index}",
      singleTitle: "Commit message",
      filesSummary: "{count} files",
      messagePlaceholder: "Enter commit message",
      regenerateButton: "Regenerate",
      regenerateTitle: "Regenerate the commit message",
      regenerateConfirmTitle:
        "Click again to overwrite manually edited messages",
      regenerateConfirmNotice: "Click Regenerate again to replace your edits.",
      regeneratePartialTitle:
        "Earlier batches are already committed; the remaining plan cannot be regenerated",
      cancelButton: "Cancel",
      confirmButton: "Confirm",
      committedSoFarTitle: "{count} commits already created",
      batchCommitError: "Batch {batch} failed to commit: {message}",
      resultCommittedTitle: "Local commit complete",
      resultUploadedTitle: "Committed and pushed",
      resultUpToDateTitle: "Remote branch is already up to date",
      resultUploadFailedTitle: "Committed, but upload failed",
      resultUploadOnlyFailedTitle: "Upload failed",
      resultUploadOnlyTitle: "Upload complete",
      resultOnlyCommittedLocal:
        "{count} commits are local only and not uploaded.",
      resultOnlyUploadedNew:
        "Pushed {branch} to {remote}; upstream {upstream}.",
      resultOnlyUploadedExisting: "Pushed to {upstream}.",
      resultUpToDate: "Remote {upstream} is up to date.",
      pushRetryHint: "Local commits are complete; reopen and retry upload.",
      pushOnlyRetryHint: "Reopen to retry upload.",
      resultFiles: "{count} files",
      doneButton: "Done",
      errorDetails: "Show error details",
      statusRetryLabel: "Retry loading branch information",
      statusRetryHint: "Click to retry",
      withDetail: "{base}: {detail}",
      errorInvalidRequest: "Invalid request",
      errorSessionNotFound:
        "The current session could not be found; switch back to it and try again",
      errorSessionBusy: "The current session is busy; try again shortly",
      errorRemoteUnsupported:
        "Sessions on remote execution hosts are not supported",
      errorNotRepo:
        "The current session directory is not inside a Git repository",
      errorGitMissing:
        "Git was not found; install Git and make sure it is on PATH",
      errorGitUnavailable: "Git is temporarily unavailable",
      errorNoChanges: "There is nothing to commit",
      errorNoModel:
        "No model is available for this session; choose a model first",
      errorNoCommits: "The current branch has no commits to upload",
      errorDetachedHead: "HEAD is detached; switch to a branch first",
      errorNoRemote: "This repository has no remote configured",
      errorNoUpstream:
        "This branch has no upstream and multiple remotes exist; set an upstream branch first",
      errorInvalidMessage:
        "The commit message must be non-empty and within the length limit",
      errorCommitFailed: "Commit failed",
      errorPushFailed: "Push failed",
      errorGenerateFailed: "Could not generate commit information",
      errorEmptyGeneration:
        "The model returned no usable commit message; try again",
      errorRepoTooLarge: "Too many changes to read safely",
      errorPlanInvalid:
        "The model did not return a valid batch plan; regenerate and try again",
      errorTooManyFiles:
        "Too many changed files for batch planning; switch to Single",
      errorPlanStale:
        "Repository changes or the branch changed; regenerate commit information",
      errorStagedOnly:
        "Some changes exist only in the index while the working tree matches HEAD; they cannot be committed safely in a batch. Restore their working-tree changes or unstage them, then try again",
      errorTimeout: "The operation timed out; try again shortly",
      errorUnavailable: "The plugin is reloading; try again shortly",
      errorCancelled: "The operation was cancelled",
      errorNetwork:
        "Could not reach the plugin service; make sure the plugin is enabled and refresh the page",
      errorHostUnavailable:
        "The plugin Host half is not loaded; make sure the plugin is enabled",
      errorForbidden:
        "This page is not allowed to perform this action; use the signed-in DSH interface",
      errorUnknown: "The operation failed; try again shortly",
    };

    const ERROR_KEYS = Object.freeze({
      invalid_request: "errorInvalidRequest",
      session_not_found: "errorSessionNotFound",
      session_busy: "errorSessionBusy",
      remote_session_unsupported: "errorRemoteUnsupported",
      not_git_repo: "errorNotRepo",
      git_missing: "errorGitMissing",
      git_unavailable: "errorGitUnavailable",
      no_changes: "errorNoChanges",
      no_model: "errorNoModel",
      no_commits: "errorNoCommits",
      detached_head: "errorDetachedHead",
      no_remote: "errorNoRemote",
      no_upstream: "errorNoUpstream",
      invalid_message: "errorInvalidMessage",
      commit_failed: "errorCommitFailed",
      push_failed: "errorPushFailed",
      llm_failed: "errorGenerateFailed",
      empty_generation: "errorEmptyGeneration",
      repo_too_large: "errorRepoTooLarge",
      plan_invalid: "errorPlanInvalid",
      too_many_files: "errorTooManyFiles",
      plan_stale: "errorPlanStale",
      staged_only_changes: "errorStagedOnly",
      llm_timeout: "errorTimeout",
      status_timeout: "errorTimeout",
      commit_timeout: "errorTimeout",
      push_timeout: "errorTimeout",
      upload_timeout: "errorTimeout",
      timeout: "errorTimeout",
      unavailable: "errorUnavailable",
      cancelled: "errorCancelled",
      aborted: "errorCancelled",
      network: "errorNetwork",
      host_unavailable: "errorHostUnavailable",
      forbidden: "errorForbidden",
      internal: "errorUnknown",
    });

    const DETAIL_CODES = new Set([
      "llm_failed",
      "commit_failed",
      "push_failed",
      "git_unavailable",
      "internal",
    ]);

    //#endregion

    //#region shared helpers

    function fill(template, params) {
      return String(template).replace(/\{(\w+)\}/gu, (match, name) =>
        params !== undefined &&
        params !== null &&
        Object.prototype.hasOwnProperty.call(params, name)
          ? String(params[name])
          : match,
      );
    }

    function translatorFor(t) {
      if (typeof t !== "function") {
        return (key, params) => fill(zh[key] ?? en[key] ?? key, params);
      }
      return (key, params) => {
        let value;
        try {
          value = t(key, params);
        } catch {
          value = undefined;
        }
        if (typeof value !== "string" || value.length === 0 || value === key) {
          value = zh[key] ?? en[key] ?? key;
        }
        return params !== undefined && params !== null
          ? fill(value, params)
          : value;
      };
    }

    function parameterStorage(options) {
      if (Object.prototype.hasOwnProperty.call(options, "storage"))
        return options.storage ?? null;
      try {
        return globalThis.window?.localStorage ?? null;
      } catch {
        return null;
      }
    }

    function readStoredParams(storage) {
      const params = { ...DEFAULT_PARAMS };
      if (
        storage === null ||
        storage === undefined ||
        typeof storage.getItem !== "function"
      )
        return params;
      let saved;
      try {
        const raw = storage.getItem(PARAMS_STORAGE_KEY);
        if (raw === null || raw === undefined) return params;
        saved = JSON.parse(raw);
      } catch {
        return params;
      }
      if (saved === null || typeof saved !== "object" || Array.isArray(saved))
        return params;
      for (const name of ["mode", "grouping", "language"]) {
        if (VALID_PARAMS[name].has(saved[name])) params[name] = saved[name];
      }
      return params;
    }

    function writeStoredParams(storage, params) {
      if (
        storage === null ||
        storage === undefined ||
        typeof storage.setItem !== "function"
      )
        return;
      try {
        storage.setItem(
          PARAMS_STORAGE_KEY,
          JSON.stringify({
            mode: params.mode,
            grouping: params.grouping,
            language: params.language,
          }),
        );
      } catch {
        // Storage may be unavailable or full; the in-memory preference still applies.
      }
    }

    function errorMessage(translate, error) {
      const code = typeof error?.code === "string" ? error.code : "unknown";
      const key = Object.prototype.hasOwnProperty.call(ERROR_KEYS, code)
        ? ERROR_KEYS[code]
        : "errorUnknown";
      const base = translate(key);
      const detail =
        DETAIL_CODES.has(code) && typeof error?.detail === "string"
          ? error.detail.trim()
          : "";
      return detail.length > 0
        ? translate("withDetail", { base, detail })
        : base;
    }

    function normalizeError(error) {
      if (error !== null && typeof error === "object") {
        return {
          code: typeof error.code === "string" ? error.code : "unknown",
          detail: typeof error.detail === "string" ? error.detail : "",
        };
      }
      return { code: "unknown", detail: "" };
    }

    async function requestJson(fetchImpl, payload, signal) {
      let response;
      try {
        response = await fetchImpl(API, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify(payload),
          signal,
        });
      } catch {
        if (signal.aborted) throw { code: "aborted", detail: "" };
        throw { code: "network", detail: "" };
      }
      let data;
      try {
        data = await response.json();
      } catch {
        if (signal.aborted) throw { code: "aborted", detail: "" };
        if (response.status === 404)
          throw { code: "host_unavailable", detail: "" };
        if (response.status === 403) throw { code: "forbidden", detail: "" };
        throw { code: "network", detail: "" };
      }
      if (
        response.ok &&
        data !== null &&
        typeof data === "object" &&
        data.ok === true
      )
        return data;
      if (
        data !== null &&
        typeof data === "object" &&
        data.ok === false &&
        data.error !== null &&
        typeof data.error === "object" &&
        typeof data.error.code === "string"
      ) {
        throw {
          code: data.error.code,
          detail:
            typeof data.error.message === "string" ? data.error.message : "",
        };
      }
      if (response.status === 404)
        throw { code: "host_unavailable", detail: "" };
      if (response.status === 403) throw { code: "forbidden", detail: "" };
      throw { code: "network", detail: "" };
    }

    function isInFlight(state) {
      return (
        state !== null &&
        state !== undefined &&
        (state.phase === "generating" ||
          state.busy === "regenerate" ||
          state.busy === "execute")
      );
    }

    function draftDirty(plan) {
      if (plan === null || !Array.isArray(plan.batches)) return false;
      return plan.batches.some(
        (batch) => batch.message !== batch.generatedMessage,
      );
    }

    function attachGeneratedMessages(plan) {
      if (
        plan === null ||
        typeof plan !== "object" ||
        !Array.isArray(plan.batches)
      )
        return plan;
      return {
        ...plan,
        batches: plan.batches.map((batch) => ({
          ...batch,
          generatedMessage: batch.message,
        })),
      };
    }

    /**
     * Shared external-store controller. Each Session keeps its own panel state
     * so closing the panel or switching Sessions never loses an in-flight
     * operation; at most one Session's floating panel is open at a time.
     */
    function createController(options = {}) {
      const fetchImpl = options.fetchImpl;
      if (typeof fetchImpl !== "function")
        throw new TypeError("createController requires fetchImpl");
      const timeouts = { ...REQUEST_TIMEOUTS, ...(options.timeouts ?? {}) };
      const timers = options.timers ?? {
        setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
        clearTimeout: (handle) => globalThis.clearTimeout(handle),
      };
      const storage = parameterStorage(options);
      let persistedParams = readStoredParams(storage);

      let snapshot = { openSessionId: null, states: {} };
      const listeners = new Set();
      const mounted = new Set();
      const activeControllers = new Set();
      let sequence = 0;
      let disposed = false;

      const emit = () => {
        for (const listener of [...listeners]) {
          try {
            listener();
          } catch {
            // A subscriber failure must not break the controller or other subscribers.
          }
        }
      };

      const commit = (nextSnapshot) => {
        snapshot = nextSnapshot;
        emit();
      };

      const getState = (sessionId) => snapshot.states[sessionId];

      const setState = (sessionId, updater) => {
        const previous = getState(sessionId);
        if (previous === undefined) return undefined;
        const next =
          typeof updater === "function"
            ? updater(previous)
            : { ...previous, ...updater };
        if (next === previous) return previous;
        commit({
          ...snapshot,
          states: { ...snapshot.states, [sessionId]: next },
        });
        return next;
      };

      const removeState = (sessionId) => {
        if (getState(sessionId) === undefined) return;
        const states = { ...snapshot.states };
        delete states[sessionId];
        commit({
          ...snapshot,
          openSessionId:
            snapshot.openSessionId === sessionId
              ? null
              : snapshot.openSessionId,
          states,
        });
      };

      const cleanupIfAway = (sessionId) => {
        const state = getState(sessionId);
        if (state === undefined) return;
        if (!state.open && !mounted.has(sessionId) && !isInFlight(state))
          removeState(sessionId);
      };

      const requestWithBudget = async (payload, budgetMs) => {
        if (disposed) throw { code: "unavailable", detail: "" };
        const controller = new AbortController();
        activeControllers.add(controller);
        let timedOut = false;
        const handle = timers.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, budgetMs);
        if (
          handle !== null &&
          typeof handle === "object" &&
          typeof handle.unref === "function"
        )
          handle.unref();
        try {
          return await requestJson(fetchImpl, payload, controller.signal);
        } catch (error) {
          if (timedOut) throw { code: "timeout", detail: "" };
          if (disposed) throw { code: "unavailable", detail: "" };
          if (controller.signal.aborted) throw { code: "aborted", detail: "" };
          throw error;
        } finally {
          timers.clearTimeout(handle);
          activeControllers.delete(controller);
        }
      };

      const refreshStatus = async (sessionId) => {
        let current = getState(sessionId);
        if (current === undefined) return;
        const token = ++sequence;
        current = setState(sessionId, (state) => ({
          ...state,
          status: { ...state.status, loading: true, error: null },
          statusToken: token,
        }));
        if (current === undefined) return;
        try {
          const data = await requestWithBudget(
            { action: "status", sessionId },
            timeouts.status,
          );
          const state = getState(sessionId);
          if (state === undefined || state.statusToken !== token) return;
          setState(sessionId, {
            status: { loading: false, data: data.status, error: null },
          });
          cleanupIfAway(sessionId);
        } catch (error) {
          if (error?.code === "aborted" || error?.code === "unavailable")
            return;
          const state = getState(sessionId);
          if (state === undefined || state.statusToken !== token) return;
          setState(sessionId, (previous) => ({
            ...previous,
            status: {
              loading: false,
              data: previous.status.data,
              error: normalizeError(error),
            },
          }));
          cleanupIfAway(sessionId);
        }
      };

      const togglePanel = (sessionId, trigger) => {
        if (disposed) return;
        if (typeof sessionId !== "string" || sessionId.length === 0) return;
        const existing = getState(sessionId);
        if (existing?.open === true) {
          setState(sessionId, { open: false });
          commit({
            ...snapshot,
            openSessionId:
              snapshot.openSessionId === sessionId
                ? null
                : snapshot.openSessionId,
          });
          cleanupIfAway(sessionId);
          return;
        }
        const states = { ...snapshot.states };
        if (
          snapshot.openSessionId !== null &&
          states[snapshot.openSessionId]?.open === true
        ) {
          const old = states[snapshot.openSessionId];
          states[snapshot.openSessionId] = { ...old, open: false };
        }
        const base = existing ?? {
          open: false,
          params: { ...persistedParams },
          phase: "idle",
          busy: null,
          status: { loading: false, data: null, error: null },
          statusToken: 0,
          mainToken: 0,
          plan: null,
          execution: null,
          error: null,
          confirmRegenerate: false,
        };
        states[sessionId] = { ...base, open: true };
        if (trigger !== undefined) triggerBySession.set(sessionId, trigger);
        commit({ openSessionId: sessionId, states });
        void refreshStatus(sessionId);
      };

      const closePanel = (sessionId) => {
        const state = getState(sessionId);
        if (state === undefined || !state.open) return;
        commit({
          ...snapshot,
          openSessionId:
            snapshot.openSessionId === sessionId
              ? null
              : snapshot.openSessionId,
          states: {
            ...snapshot.states,
            [sessionId]: { ...state, open: false },
          },
        });
        const closed = getState(sessionId);
        if (closed !== undefined && !isInFlight(closed))
          cleanupIfAway(sessionId);
      };

      const openSection = (sessionId) => {
        if (disposed) return;
        if (getState(sessionId)?.open !== true) togglePanel(sessionId);
      };

      const triggerBySession = new Map();

      const mountSession = (sessionId) => {
        if (typeof sessionId === "string" && sessionId.length > 0)
          mounted.add(sessionId);
      };

      const unmountSession = (sessionId) => {
        mounted.delete(sessionId);
        triggerBySession.delete(sessionId);
        const state = getState(sessionId);
        if (state === undefined) return;
        if (isInFlight(state) || state.busy !== null) {
          if (state.open) {
            commit({
              ...snapshot,
              openSessionId:
                snapshot.openSessionId === sessionId
                  ? null
                  : snapshot.openSessionId,
              states: {
                ...snapshot.states,
                [sessionId]: { ...state, open: false },
              },
            });
          }
          return;
        }
        if (state.open) {
          const states = { ...snapshot.states };
          delete states[sessionId];
          commit({
            openSessionId:
              snapshot.openSessionId === sessionId
                ? null
                : snapshot.openSessionId,
            states,
          });
        } else {
          removeState(sessionId);
        }
      };

      const setParams = (sessionId, patch) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.busy !== null ||
          state.phase === "generating" ||
          state.phase === "preview"
        )
          return;
        if (patch === null || typeof patch !== "object") return;
        const params = { ...state.params };
        for (const name of ["mode", "grouping", "language"]) {
          if (
            Object.prototype.hasOwnProperty.call(patch, name) &&
            VALID_PARAMS[name].has(patch[name])
          ) {
            params[name] = patch[name];
          }
        }
        const changed =
          params.mode !== state.params.mode ||
          params.grouping !== state.params.grouping ||
          params.language !== state.params.language;
        if (!changed && state.phase === "idle") {
          return;
        }
        if (changed) {
          persistedParams = { ...params };
          writeStoredParams(storage, persistedParams);
        }
        setState(sessionId, (previous) => ({
          ...previous,
          params,
          phase: "idle",
          busy: null,
          plan: null,
          execution: null,
          error: null,
          confirmRegenerate: false,
        }));
      };

      const startGenerate = async (sessionId) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "idle" ||
          state.busy !== null
        )
          return;
        if (disposed) return;
        const params = { ...state.params };
        const token = ++sequence;
        setState(sessionId, (previous) => ({
          ...previous,
          phase: "generating",
          busy: "generate",
          error: null,
          plan: null,
          execution: null,
          confirmRegenerate: false,
          mainToken: token,
        }));
        try {
          const data = await requestWithBudget(
            {
              action: "generate",
              sessionId,
              mode: params.mode,
              grouping: params.grouping,
              language: params.language,
            },
            timeouts.generate,
          );
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, (previous) => ({
            ...previous,
            phase: "preview",
            busy: null,
            plan: attachGeneratedMessages(data.plan),
            execution: null,
            error: null,
            confirmRegenerate: false,
          }));
          void refreshStatus(sessionId);
          cleanupIfAway(sessionId);
        } catch (error) {
          if (error?.code === "aborted" || error?.code === "unavailable")
            return;
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, {
            phase: "idle",
            busy: null,
            error: normalizeError(error),
            confirmRegenerate: false,
          });
          cleanupIfAway(sessionId);
        }
      };

      const regenerate = async (sessionId) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "preview" ||
          state.busy !== null ||
          state.plan === null
        )
          return;
        if (
          state.plan.noChanges === true ||
          !Array.isArray(state.plan.batches) ||
          state.plan.batches.length === 0
        )
          return;
        if ((state.execution?.commits?.length ?? 0) > 0) return;
        if (state.confirmRegenerate !== true && draftDirty(state.plan)) {
          setState(sessionId, { confirmRegenerate: true });
          return;
        }
        if (disposed) return;
        const params = { ...state.params };
        const previousPlan = state.plan;
        const token = ++sequence;
        setState(sessionId, (previous) => ({
          ...previous,
          busy: "regenerate",
          error: null,
          execution: null,
          confirmRegenerate: false,
          mainToken: token,
        }));
        try {
          const data = await requestWithBudget(
            {
              action: "generate",
              sessionId,
              mode: params.mode,
              grouping: params.grouping,
              language: params.language,
            },
            timeouts.generate,
          );
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, {
            phase: "preview",
            busy: null,
            plan: attachGeneratedMessages(data.plan),
            execution: null,
            error: null,
            confirmRegenerate: false,
          });
          void refreshStatus(sessionId);
          cleanupIfAway(sessionId);
        } catch (error) {
          if (error?.code === "aborted" || error?.code === "unavailable")
            return;
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, {
            phase: "preview",
            busy: null,
            plan: previousPlan,
            execution: null,
            error: normalizeError(error),
            confirmRegenerate: false,
          });
          cleanupIfAway(sessionId);
        }
      };

      const setMessage = (sessionId, batchId, message) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "preview" ||
          state.busy !== null ||
          state.plan === null
        )
          return;
        if (typeof message !== "string") return;
        const nextBatches = state.plan.batches.map((batch) =>
          batch.id === batchId ? { ...batch, message } : batch,
        );
        setState(sessionId, {
          plan: { ...state.plan, batches: nextBatches },
          confirmRegenerate: false,
        });
      };

      const cancelPreview = (sessionId) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "preview" ||
          state.busy !== null
        )
          return;
        setState(sessionId, {
          phase: "idle",
          plan: null,
          execution: null,
          error: null,
          confirmRegenerate: false,
        });
      };

      const finishResult = (sessionId) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "result" ||
          state.busy !== null
        )
          return;
        setState(sessionId, {
          phase: "idle",
          plan: null,
          execution: null,
          error: null,
          confirmRegenerate: false,
        });
        void refreshStatus(sessionId);
        cleanupIfAway(sessionId);
      };

      const confirm = async (sessionId) => {
        const state = getState(sessionId);
        if (
          state === undefined ||
          state.phase !== "preview" ||
          state.busy !== null ||
          state.plan === null
        )
          return;
        if (disposed) return;
        const plan = state.plan;
        const token = ++sequence;
        setState(sessionId, {
          busy: "execute",
          error: null,
          confirmRegenerate: false,
          mainToken: token,
        });
        try {
          const data = await requestWithBudget(
            {
              action: "execute",
              sessionId,
              mode: plan.mode,
              branch: plan.branch,
              fingerprints: plan.fingerprints ?? {},
              batches: plan.batches.map((batch) => ({
                id: batch.id,
                files: batch.files,
                message: batch.message,
              })),
            },
            plan.mode === "upload" ? timeouts.upload : timeouts.commit,
          );
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          const rawOutcome = data.outcome;
          const previouslyCommitted = Array.isArray(current.execution?.commits)
            ? current.execution.commits
            : [];
          const outcome = {
            ...rawOutcome,
            commits: [...previouslyCommitted, ...(rawOutcome.commits ?? [])],
          };
          const committedIds = new Set(
            (outcome.commits ?? []).map((commit) => commit.id),
          );
          const remaining = plan.batches.filter(
            (batch) => !committedIds.has(batch.id),
          );
          const nextPlan = { ...plan, batches: remaining };
          if (outcome.error === null || outcome.error === undefined) {
            setState(sessionId, {
              phase: "result",
              busy: null,
              plan: nextPlan,
              execution: outcome,
              error: null,
              confirmRegenerate: false,
            });
          } else if (outcome.error.stage === "push") {
            setState(sessionId, {
              phase: "result",
              busy: null,
              plan: nextPlan,
              execution: outcome,
              error: null,
              confirmRegenerate: false,
            });
          } else if (remaining.length === 0) {
            setState(sessionId, {
              phase: "result",
              busy: null,
              plan: nextPlan,
              execution: outcome,
              error: null,
              confirmRegenerate: false,
            });
          } else {
            setState(sessionId, {
              phase: "preview",
              busy: null,
              plan: nextPlan,
              execution: outcome,
              error: null,
              confirmRegenerate: false,
            });
          }
          void refreshStatus(sessionId);
          cleanupIfAway(sessionId);
        } catch (error) {
          if (error?.code === "aborted" || error?.code === "unavailable")
            return;
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, { busy: null, error: normalizeError(error) });
          cleanupIfAway(sessionId);
        }
      };

      const dispose = () => {
        if (disposed) return;
        disposed = true;
        for (const controller of activeControllers) controller.abort();
        activeControllers.clear();
        listeners.clear();
        triggerBySession.clear();
      };

      const getTrigger = (sessionId) => triggerBySession.get(sessionId);

      return {
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        getSnapshot: () => snapshot,
        togglePanel,
        openSection,
        closePanel,
        mountSession,
        unmountSession,
        refreshStatus,
        setParams,
        startGenerate,
        regenerate,
        setMessage,
        cancelPreview,
        confirm,
        finishResult,
        dispose,
        _getTrigger: getTrigger,
      };
    }

    //#endregion

    //#region icons

    function GitBranchIcon({ size = 16 }) {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: size,
          height: size,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("circle", {
          cx: 4,
          cy: 3.3,
          r: 1.9,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("circle", {
          cx: 4,
          cy: 12.7,
          r: 1.9,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("circle", {
          cx: 12,
          cy: 5.5,
          r: 1.9,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          d: "M4 5.2v5.6M12 7.4c0 2.6-3.6 2.4-6.1 3.7",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
        }),
      );
    }

    function RegenerateIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 14,
          height: 14,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("path", {
          d: "M13 6.2A5.3 5.3 0 1 0 13.2 9M13 2.8v3.6H9.4",
          stroke: "currentColor",
          strokeWidth: 1.5,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function SpinnerIcon({ size = 15 }) {
      return h(
        "svg",
        {
          className: "dga-spinner",
          viewBox: "0 0 16 16",
          width: size,
          height: size,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("circle", {
          cx: 8,
          cy: 8,
          r: 6,
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeDasharray: "27 11",
        }),
      );
    }

    function AlertIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 15,
          height: 15,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("circle", {
          cx: 8,
          cy: 8,
          r: 6.2,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          d: "M8 4.7v3.8",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
        }),
        h("circle", { cx: 8, cy: 11.1, r: 0.9, fill: "currentColor" }),
      );
    }

    function CheckIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 15,
          height: 15,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("circle", {
          cx: 8,
          cy: 8,
          r: 6.2,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          d: "m5 8.2 2.1 2.1 4-4.4",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function strokeIcon(children, size = 15) {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: size,
          height: size,
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        children,
      );
    }

    function CommitModeIcon() {
      return strokeIcon([
        h("circle", {
          key: "node",
          cx: 8,
          cy: 8,
          r: 2.5,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          key: "line",
          d: "M1.8 8h3.7M10.5 8h3.7",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
        }),
      ]);
    }

    function UploadModeIcon() {
      return strokeIcon(
        h("path", {
          d: "M8 10.4V2.6M5 5.5l3-2.9 3 2.9M2.8 10.2v2.2c0 .5.3.8.8.8h8.8c.5 0 .8-.3.8-.8v-2.2",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function BatchIcon() {
      return strokeIcon([
        h("rect", {
          key: "1",
          x: 2.2,
          y: 2.6,
          width: 11.6,
          height: 3,
          rx: 1,
          stroke: "currentColor",
          strokeWidth: 1.3,
        }),
        h("rect", {
          key: "2",
          x: 2.2,
          y: 6.5,
          width: 11.6,
          height: 3,
          rx: 1,
          stroke: "currentColor",
          strokeWidth: 1.3,
        }),
        h("rect", {
          key: "3",
          x: 2.2,
          y: 10.4,
          width: 11.6,
          height: 3,
          rx: 1,
          stroke: "currentColor",
          strokeWidth: 1.3,
        }),
      ]);
    }

    function SingleIcon() {
      return strokeIcon([
        h("rect", {
          key: "box",
          x: 2.2,
          y: 4.9,
          width: 11.6,
          height: 6.2,
          rx: 1.6,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          key: "line",
          d: "M5.2 8h5.6",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
        }),
      ]);
    }

    function ChineseIcon() {
      return strokeIcon([
        h("rect", {
          key: "box",
          x: 2.7,
          y: 3.5,
          width: 10.6,
          height: 6.3,
          rx: 1.1,
          stroke: "currentColor",
          strokeWidth: 1.4,
        }),
        h("path", {
          key: "stem",
          d: "M8 1.8v12.4",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
        }),
      ]);
    }

    function EnglishIcon() {
      return strokeIcon(
        h("path", {
          d: "M3.5 13 8 2.9 12.5 13M5.5 9.2h5",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function CancelIcon() {
      return strokeIcon(
        h("path", {
          d: "m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6",
          stroke: "currentColor",
          strokeWidth: 1.5,
          strokeLinecap: "round",
        }),
      );
    }

    function CheckMarkIcon() {
      return strokeIcon(
        h("path", {
          d: "m3.2 8.3 3.2 3.2 6.4-7",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function BranchLabel(translate, branch) {
      return branch === null || branch === undefined
        ? translate("statusDetached")
        : branch;
    }

    function batchNumber(id, fallback) {
      const match = /^b(\d+)$/u.exec(String(id ?? ""));
      return match === null ? fallback : Number(match[1]);
    }

    //#endregion

    //#region components

    /** Custom section inside DSH's own Session panel (no separate floating card). */
    function GitActionsSection({ t, controller, sessionId }) {
      const snapshot = React.useSyncExternalStore(
        controller.subscribe,
        controller.getSnapshot,
        controller.getSnapshot,
      );
      const state = snapshot.states[sessionId];

      React.useEffect(() => {
        controller.mountSession(sessionId);
        controller.openSection(sessionId);
        return () => controller.unmountSession(sessionId);
      }, [controller, sessionId]);

      if (state === undefined || state.open !== true) return null;
      return h(GitPanel, { key: sessionId, sessionId, state, controller, t });
    }

    function GitPanel({ sessionId, state, controller, t }) {
      const translate = translatorFor(t);
      const panelRef = React.useRef(null);
      const previousPhase = React.useRef({
        phase: state.phase,
        busy: state.busy,
      });

      // Async work replaces the control that started it. Move focus to the
      // new editable text, result heading, or panel itself so keyboard users
      // and screen readers never fall back to document.body.
      React.useEffect(() => {
        const previous = previousPhase.current;
        previousPhase.current = { phase: state.phase, busy: state.busy };
        if (previous.phase === state.phase && previous.busy === state.busy)
          return;
        const panel = panelRef.current;
        if (panel === null) return;
        const focusTarget = (target) => {
          if (
            target !== null &&
            target !== undefined &&
            typeof target.focus === "function"
          ) {
            target.focus({ preventScroll: true });
          }
        };
        if (state.phase === "preview" && state.busy === null) {
          focusTarget(
            panel.querySelector(".dga-textarea") ??
              panel.querySelector(".dga-foot .dga-btn-primary") ??
              panel,
          );
        } else if (state.phase === "result" && state.busy === null) {
          focusTarget(panel.querySelector(".dga-result-title") ?? panel);
        } else if (
          state.phase === "idle" &&
          (previous.phase !== "idle" || previous.busy !== null)
        ) {
          focusTarget(panel);
        }
      }, [state.phase, state.busy]);

      return h(
        "div",
        {
          ref: panelRef,
          id: PANEL_ID,
          className: "dga-embed",
          role: "group",
          "aria-label": translate("panelTitle"),
          tabIndex: -1,
          "data-phase": state.phase,
        },
        h(Params, { sessionId, state, controller, translate }),
        h(PrimaryRow, { sessionId, state, controller, translate }),
        h(PanelBody, { sessionId, state, controller, translate }),
        h(PanelFooter, { sessionId, state, controller, translate }),
      );
    }

    function PrimaryRow({ sessionId, state, controller, translate }) {
      const idle = state.phase === "idle";
      return h(
        "div",
        { className: `dga-primary-row${idle ? "" : " is-solo"}` },
        h(BranchStrip, { sessionId, state, controller, translate }),
        idle ? actionButton(sessionId, state, controller, translate) : null,
      );
    }

    function BranchStrip({ sessionId, state, controller, translate }) {
      const status = state.status;
      const retry = () => void controller.refreshStatus(sessionId);
      let content;
      if (status.data !== null) {
        const data = status.data;
        const branch = BranchLabel(translate, data.branch);
        content = h(
          "div",
          { className: "dga-branch-main" },
          status.error !== null
            ? h(ErrorTip, {
                message: errorMessage(translate, status.error),
                translate,
                className: "dga-branch-retry",
                action: retry,
                hint: translate("statusRetryHint"),
                label: translate("statusRetryLabel"),
              })
            : h(
                "span",
                { className: "dga-branch-glyph" },
                h(GitBranchIcon, { size: 14 }),
              ),
          h(
            "span",
            {
              className: "dga-branch-name",
              title: data.branch ?? translate("statusDetached"),
            },
            branch,
          ),
          h(
            "span",
            { className: "dga-branch-files" },
            translate("statusFiles", { count: data.fileCount }),
          ),
        );
      } else if (status.loading) {
        content = h(
          "div",
          { className: "dga-branch-loading" },
          h(SpinnerIcon, { size: 13 }),
          h("span", null, translate("statusLoading")),
        );
      } else if (status.error !== null) {
        content = h(
          "div",
          { className: "dga-branch-error" },
          h(
            ErrorTip,
            {
              message: errorMessage(translate, status.error),
              translate,
              className: "dga-branch-retry",
              action: retry,
              hint: translate("statusRetryHint"),
              label: translate("statusRetryLabel"),
            },
            h(AlertIcon),
            h("span", null, translate("statusRetry")),
          ),
        );
      } else {
        content = h(
          "div",
          { className: "dga-branch-loading" },
          h(SpinnerIcon, { size: 13 }),
          h("span", null, translate("statusLoading")),
        );
      }
      return h(
        "div",
        {
          className: "dga-branchbar",
          "aria-busy": status.loading ? "true" : undefined,
          "data-loading": status.loading ? "true" : undefined,
        },
        content,
      );
    }

    /**
     * Theme-aware error tooltip. The icon is a focusable trigger (click to
     * open for touch/pointer users); an optional action turns the icon into
     * the retry control while still exposing the full message on hover/focus.
     * The bubble is portalled to the body and positioned in viewport
     * coordinates so narrow or scrolling host panels cannot clip it.
     */
    function ErrorTip({
      message,
      translate,
      className,
      children,
      action,
      hint,
      label,
    }) {
      const [open, setOpen] = React.useState(false);
      const [placement, setPlacement] = React.useState(null);
      const triggerRef = React.useRef(null);
      const tipRef = React.useRef(null);
      const hoverRef = React.useRef(false);
      const focusRef = React.useRef(false);
      const touchRef = React.useRef(false);
      const touchShownRef = React.useRef(false);
      const tipId = `dga-tip-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
      const text =
        typeof message === "string" ? message : String(message ?? "");
      const show = React.useCallback(() => {
        if (text.length > 0) setOpen(true);
      }, [text]);
      const hide = React.useCallback(() => {
        setOpen(false);
        setPlacement(null);
      }, []);

      React.useEffect(() => {
        if (!open) return undefined;
        const closeOutside = (event) => {
          const trigger = triggerRef.current;
          if (
            trigger !== null &&
            event.target !== null &&
            typeof event.target === "object" &&
            trigger.contains(event.target)
          )
            return;
          touchShownRef.current = false;
          hide();
        };
        document.addEventListener("pointerdown", closeOutside, true);
        const view = globalThis.window;
        view?.addEventListener("resize", hide);
        view?.addEventListener("scroll", hide, true);
        return () => {
          document.removeEventListener("pointerdown", closeOutside, true);
          view?.removeEventListener("resize", hide);
          view?.removeEventListener("scroll", hide, true);
        };
      }, [open, hide]);

      React.useLayoutEffect(() => {
        if (!open) return;
        const trigger = triggerRef.current;
        const tip = tipRef.current;
        if (trigger === null || tip === null) return;
        const rect = trigger.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const view = globalThis.window;
        const viewportWidth =
          view?.innerWidth || document.documentElement?.clientWidth || 0;
        const viewportHeight =
          view?.innerHeight || document.documentElement?.clientHeight || 0;
        const tipWidth = tipRect.width || tip.offsetWidth || 0;
        const tipHeight = tipRect.height || tip.offsetHeight || 0;
        const margin = 8;
        const gap = 6;
        const center = rect.left + rect.width / 2;
        const maxLeft = Math.max(margin, viewportWidth - margin - tipWidth);
        const left = Math.max(margin, Math.min(center - tipWidth / 2, maxLeft));
        const spaceAbove = rect.top - gap - margin;
        const spaceBelow = viewportHeight - rect.bottom - gap - margin;
        const side =
          spaceAbove >= tipHeight || spaceAbove >= spaceBelow
            ? "top"
            : "bottom";
        const preferredTop =
          side === "top" ? rect.top - gap - tipHeight : rect.bottom + gap;
        const top = Math.max(
          margin,
          Math.min(
            preferredTop,
            Math.max(margin, viewportHeight - margin - tipHeight),
          ),
        );
        const arrow = Math.max(
          10,
          Math.min(center - left, Math.max(10, tipWidth - 10)),
        );
        setPlacement({
          left: Math.round(left),
          top: Math.round(top),
          side,
          arrow: `${Math.round(arrow)}px`,
        });
      }, [open, text, hint]);

      if (text.length === 0) return null;
      const classes = ["dga-err", className].filter(Boolean).join(" ");
      return h(
        React.Fragment,
        null,
        h("span", { className: "dga-sr", role: "alert" }, text),
        h(
          "button",
          {
            ref: triggerRef,
            type: "button",
            className: classes,
            "aria-label": label ?? translate("errorDetails"),
            "aria-describedby": open ? tipId : undefined,
            "data-open": open ? "true" : undefined,
            onMouseEnter: () => {
              hoverRef.current = true;
              show();
            },
            onMouseLeave: () => {
              hoverRef.current = false;
              if (!focusRef.current) hide();
            },
            onFocus: () => {
              focusRef.current = true;
              show();
            },
            onBlur: () => {
              focusRef.current = false;
              touchShownRef.current = false;
              if (!hoverRef.current) hide();
            },
            onPointerDown: (event) => {
              touchRef.current = event.pointerType === "touch";
            },
            onClick: () => {
              if (action === undefined) {
                setOpen(true);
                return;
              }
              if (touchRef.current) {
                touchRef.current = false;
                if (!touchShownRef.current) {
                  touchShownRef.current = true;
                  setOpen(true);
                  return;
                }
                touchShownRef.current = false;
              }
              action();
            },
            onKeyDown: (event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                hide();
              }
            },
          },
          children === undefined ? h(AlertIcon) : children,
        ),
        open && typeof document !== "undefined" && document.body !== null
          ? createPortal(
              h(
                "div",
                {
                  ref: tipRef,
                  id: tipId,
                  role: "tooltip",
                  className: "dga-tip",
                  "data-side": placement?.side ?? "top",
                  style:
                    placement === null
                      ? { left: 0, top: 0, visibility: "hidden" }
                      : {
                          left: placement.left,
                          top: placement.top,
                          "--dga-tip-arrow": placement.arrow,
                        },
                },
                h("span", { className: "dga-tip-message" }, text),
                hint ? h("span", { className: "dga-tip-hint" }, hint) : null,
              ),
              document.body,
            )
          : null,
      );
    }

    function ErrorRow({ messages, translate }) {
      if (!Array.isArray(messages) || messages.length === 0) return null;
      return h(
        "div",
        { className: "dga-errors" },
        messages.map((item) =>
          h(ErrorTip, { key: item.key, message: item.message, translate }),
        ),
      );
    }

    function Banner({ tone, children }) {
      return h(
        "div",
        { className: `dga-banner is-${tone}`, role: "status" },
        h("span", { className: "dga-banner-icon" }, h(AlertIcon)),
        h("span", { className: "dga-banner-text" }, children),
      );
    }

    function Params({ sessionId, state, controller, translate }) {
      const locked =
        state.phase === "generating" ||
        state.phase === "preview" ||
        state.busy !== null;
      const groups = [
        {
          key: "mode",
          label: translate("modeLabel"),
          options: [
            ["commit", "modeCommit", CommitModeIcon],
            ["upload", "modeUpload", UploadModeIcon],
          ],
        },
        {
          key: "grouping",
          label: translate("groupingLabel"),
          options: [
            ["batch", "groupingBatch", BatchIcon],
            ["single", "groupingSingle", SingleIcon],
          ],
        },
        {
          key: "language",
          label: translate("languageLabel"),
          options: [
            ["zh", "languageZh", ChineseIcon],
            ["en", "languageEn", EnglishIcon],
          ],
        },
      ];
      return h(
        "div",
        {
          className: "dga-params",
          role: "group",
          "aria-label": translate("paramsLabel"),
          "data-locked": locked ? "true" : undefined,
        },
        groups.map((group) =>
          h(
            "div",
            {
              key: group.key,
              className: "dga-segmented",
              role: "group",
              "aria-label": group.label,
              "data-param": group.key,
            },
            group.options.map(([value, key, Icon]) => {
              const label = translate(key);
              return h(
                "button",
                {
                  key: value,
                  type: "button",
                  className: "dga-seg",
                  "aria-label": label,
                  title: translate("withDetail", {
                    base: group.label,
                    detail: label,
                  }),
                  "aria-pressed": state.params[group.key] === value,
                  disabled: locked,
                  onClick: () => {
                    if (state.params[group.key] !== value)
                      controller.setParams(sessionId, { [group.key]: value });
                  },
                },
                h(Icon),
              );
            }),
          ),
        ),
      );
    }

    function LoadingBlock({ title }) {
      return h(
        "div",
        { className: "dga-loading", role: "status", "aria-live": "polite" },
        h(
          "div",
          { className: "dga-loading-spinner" },
          h(SpinnerIcon, { size: 20 }),
        ),
        h("p", { className: "dga-loading-title" }, title),
      );
    }

    function CommitCards({ commits, plan, translate, compact }) {
      if (!Array.isArray(commits) || commits.length === 0) return null;
      const grouped = plan?.grouping === "batch" || commits.length > 1;
      return h(
        "div",
        { className: `dga-commit-list${compact ? " is-compact" : ""}` },
        commits.map((commit, index) =>
          h(
            "div",
            {
              className: "dga-commit-card",
              key: commit.id ?? `${commit.hash}-${index}`,
            },
            h(
              "div",
              { className: "dga-commit-head" },
              h("code", { className: "dga-hash" }, commit.hash),
              h(
                "span",
                { className: "dga-commit-meta" },
                grouped
                  ? translate("batchTitle", {
                      index: batchNumber(commit.id, index + 1),
                    })
                  : translate("singleTitle"),
                " · ",
                translate("resultFiles", { count: commit.files }),
              ),
            ),
            h("p", { className: "dga-commit-message" }, commit.message),
          ),
        ),
      );
    }

    function outcomeErrorText(translate, error) {
      if (error === null || error === undefined) return "";
      const base = errorMessage(translate, {
        code: error.code,
        detail: error.message ?? "",
      });
      if (error.stage === "commit" && typeof error.batchId === "string") {
        const number = batchNumber(error.batchId, 0);
        if (number > 0)
          return translate("batchCommitError", {
            batch: number,
            message: base,
          });
      }
      return base;
    }

    function actionLabel(translate, state) {
      if (state.params.mode === "commit") return translate("actionCommit");
      if (state.status.data !== null && state.status.data.fileCount === 0)
        return translate("actionUploadClean");
      return translate("actionUploadDirty");
    }

    function IdleBody({ state, translate }) {
      if (state.error === null) return null;
      return h(ErrorRow, {
        messages: [
          { key: "request", message: errorMessage(translate, state.error) },
        ],
        translate,
      });
    }

    function actionButton(sessionId, state, controller, translate) {
      const label = actionLabel(translate, state);
      const statusPending = state.status.loading && state.status.data === null;
      return h(
        "button",
        {
          type: "button",
          className: "dga-btn dga-btn-primary dga-action",
          disabled: statusPending || state.busy !== null,
          onClick: () => void controller.startGenerate(sessionId),
        },
        label,
      );
    }

    function executionLoadingText(plan, execution, translate) {
      if (plan.mode === "upload") {
        if (!plan.noChanges && plan.grouping === "single")
          return translate("executingUploadTitle");
        if (!plan.noChanges && plan.grouping === "batch")
          return translate("executingUploadTitle");
        return translate("uploadingBranchTitle");
      }
      if (plan.grouping === "batch") {
        const done = execution?.commits?.length ?? 0;
        const remaining = plan.batches.length;
        const total = done + remaining;
        if (remaining === 0)
          return translate("executingBatchTitle", { count: total });
        if (done > 0)
          return translate("executingContinueTitle", { done, total });
        return translate("executingBatchTitle", { count: total });
      }
      return translate("executingCommitTitle");
    }

    function BatchFiles({ number, files, translate }) {
      const hasFiles = Array.isArray(files) && files.length > 0;
      const [open, setOpen] = React.useState(false);
      return h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "dga-batch-head" },
          h(
            "span",
            { className: "dga-batch-index", "aria-hidden": "true" },
            `第${number}批`,
          ),
          hasFiles
            ? h(
                "button",
                {
                  type: "button",
                  className: "dga-files-toggle",
                  "aria-expanded": open,
                  onClick: () => setOpen((value) => !value),
                },
                h("span", { className: "dga-caret", "aria-hidden": "true" }),
                h(
                  "span",
                  null,
                  translate("filesSummary", { count: files.length }),
                ),
              )
            : null,
        ),
        hasFiles && open
          ? h(
              "ul",
              { className: "dga-filelist" },
              files.map((file) => h("li", { key: file }, file)),
            )
          : null,
      );
    }

    function PreviewBody({ sessionId, state, controller, translate }) {
      const plan = state.plan;
      const busy = state.busy;
      const execution = state.execution;
      const committed = Array.isArray(execution?.commits)
        ? execution.commits
        : [];
      const hasPartialCommits = committed.length > 0;

      if (busy === "regenerate") {
        return h(LoadingBlock, { title: translate("regeneratingTitle") });
      }
      if (busy === "execute") {
        return [
          hasPartialCommits
            ? h(
                "div",
                { className: "dga-partial", key: "partial" },
                h(
                  "div",
                  { className: "dga-partial-title" },
                  translate("committedSoFarTitle", { count: committed.length }),
                ),
                h(CommitCards, {
                  commits: committed,
                  plan,
                  translate,
                  compact: true,
                }),
              )
            : null,
          h(LoadingBlock, {
            title: executionLoadingText(plan, execution, translate),
            key: "loading",
          }),
        ];
      }

      const content = [];
      const errors = [];
      if (state.error !== null)
        errors.push({
          key: "request",
          message: errorMessage(translate, state.error),
        });
      if (execution?.error)
        errors.push({
          key: "execute",
          message: outcomeErrorText(translate, execution.error),
        });
      if (errors.length > 0)
        content.push(
          h(ErrorRow, { key: "errors", messages: errors, translate }),
        );
      if (hasPartialCommits) {
        content.push(
          h(
            "div",
            { className: "dga-partial", key: "partial" },
            h(
              "div",
              { className: "dga-partial-title" },
              translate("committedSoFarTitle", { count: committed.length }),
            ),
            h(CommitCards, {
              commits: committed,
              plan,
              translate,
              compact: true,
            }),
          ),
        );
      }
      if (state.confirmRegenerate === true) {
        content.push(
          h(
            Banner,
            { tone: "warn", key: "regenerate-warning" },
            translate("regenerateConfirmNotice"),
          ),
        );
      }

      if (plan.noChanges === true) {
        content.push(
          h(
            Banner,
            { tone: "info", key: "clean" },
            translate("planNoChangesInfo"),
          ),
        );
        return content;
      }

      content.unshift(
        h(
          "div",
          { className: "dga-preview-count", key: "preview-count" },
          translate("previewBatchCount", { count: plan.batches.length }),
        ),
      );
      content.push(
        h(
          "div",
          { className: "dga-batches", key: "batches" },
          plan.batches.map((batch, index) => {
            const number = batchNumber(batch.id, index + 1);
            const label =
              plan.grouping === "batch"
                ? translate("batchTitle", { index: number })
                : translate("singleTitle");
            const rows = Math.min(
              8,
              Math.max(
                2,
                batch.message.split("\n").length +
                  (batch.message.length > 62 ? 1 : 0),
              ),
            );
            return h(
              "section",
              { className: "dga-batch", key: batch.id, "aria-label": label },
              h(BatchFiles, { number, files: batch.files, translate }),
              h("textarea", {
                className: "dga-textarea",
                value: batch.message,
                rows,
                spellCheck: false,
                placeholder: translate("messagePlaceholder"),
                "aria-label": label,
                onChange: (event) =>
                  controller.setMessage(
                    sessionId,
                    batch.id,
                    event.target.value,
                  ),
              }),
            );
          }),
        ),
      );
      return content;
    }

    function ResultBody({ state, translate }) {
      const execution = state.execution;
      if (execution === null || execution === undefined) return null;
      const outcome = execution;
      const error = outcome.error;
      const commits = Array.isArray(outcome.commits) ? outcome.commits : [];
      const push = outcome.push;
      const plan = state.plan;
      const pushFailed =
        error !== null && error !== undefined && error.stage === "push";
      const failed = error !== null && error !== undefined;

      let title;
      let tone;
      if (failed) {
        tone = "error";
        title = pushFailed
          ? translate(
              commits.length > 0
                ? "resultUploadFailedTitle"
                : "resultUploadOnlyFailedTitle",
            )
          : translate("errorUnknown");
      } else if (outcome.mode === "commit") {
        tone = "success";
        title = translate("resultCommittedTitle");
      } else if (push !== null && push !== undefined && push.pushed === false) {
        tone = "success";
        title = translate("resultUpToDateTitle");
      } else if (commits.length === 0) {
        tone = "success";
        title = translate("resultUploadOnlyTitle");
      } else {
        tone = "success";
        title = translate("resultUploadedTitle");
      }

      let description = "";
      if (failed) {
        description =
          commits.length > 0
            ? translate("pushRetryHint")
            : translate("pushOnlyRetryHint");
      } else if (outcome.mode === "commit") {
        description = translate("resultOnlyCommittedLocal", {
          count: commits.length,
        });
      } else if (push !== null && push !== undefined) {
        if (push.pushed === false)
          description = translate("resultUpToDate", {
            upstream: push.upstream ?? "",
          });
        else if (push.newUpstream)
          description = translate("resultOnlyUploadedNew", {
            branch: outcome.branch ?? "",
            remote: push.remote,
            upstream: push.upstream ?? "",
            commits: push.commits,
          });
        else
          description = translate("resultOnlyUploadedExisting", {
            commits: push.commits,
            upstream: push.upstream ?? "",
          });
      }

      const content = [
        h(
          "div",
          { className: "dga-result", key: "result" },
          h(
            "div",
            { className: "dga-result-head" },
            failed
              ? h(ErrorTip, {
                  message: outcomeErrorText(translate, error),
                  translate,
                  className: "dga-result-glyph",
                })
              : h("span", { className: "dga-result-glyph" }, h(CheckIcon)),
            h(
              "div",
              { className: "dga-result-titles" },
              h(
                "h3",
                {
                  className: "dga-result-title",
                  "data-tone": tone,
                  tabIndex: -1,
                },
                title,
              ),
              description
                ? h("p", { className: "dga-result-desc" }, description)
                : null,
            ),
          ),
        ),
      ];
      if (commits.length > 0) {
        content.push(
          h(CommitCards, {
            commits,
            plan,
            translate,
            compact: false,
            key: "commits",
          }),
        );
      } else if (
        !failed &&
        outcome.mode === "upload" &&
        push?.pushed === false
      ) {
        // Up-to-date upload with no new commits: the result description already states it.
      }
      return content;
    }

    function PanelBody({ sessionId, state, controller, translate }) {
      const bodyRef = React.useRef(null);
      React.useEffect(() => {
        if (bodyRef.current !== null) bodyRef.current.scrollTop = 0;
      }, [state.phase, state.busy]);
      let children;
      if (state.phase === "generating") {
        children = h(LoadingBlock, {
          title: translate(
            state.params.grouping === "batch"
              ? "generatingTitleBatch"
              : "generatingTitleCommit",
          ),
        });
      } else if (state.phase === "preview") {
        children = h(PreviewBody, { sessionId, state, controller, translate });
      } else if (state.phase === "result") {
        children = h(ResultBody, { state, translate });
      } else {
        children = h(IdleBody, { state, translate });
      }
      return h(
        "div",
        {
          ref: bodyRef,
          className: "dga-body",
          "data-phase": state.phase,
          "aria-busy":
            state.phase === "generating" || state.busy !== null
              ? "true"
              : undefined,
        },
        children,
      );
    }

    function PanelFooter({ sessionId, state, controller, translate }) {
      if (state.phase === "idle" || state.phase === "generating") return null;
      if (state.phase === "result") {
        return h(
          "footer",
          { className: "dga-foot" },
          h(
            "button",
            {
              type: "button",
              className: "dga-btn dga-btn-primary dga-btn--icon",
              "aria-label": translate("doneButton"),
              title: translate("doneButton"),
              onClick: () => controller.finishResult(sessionId),
              disabled: state.busy !== null,
            },
            h(CheckMarkIcon),
          ),
        );
      }
      if (state.phase !== "preview" || state.plan === null) return null;
      const plan = state.plan;
      const busy = state.busy;
      const noChanges = plan.noChanges === true;
      const committedCount = state.execution?.commits?.length ?? 0;
      const regenerateDisabled = busy !== null || committedCount > 0;
      return h(
        "footer",
        { className: "dga-foot" },
        noChanges
          ? null
          : h(
              "button",
              {
                type: "button",
                className:
                  "dga-btn dga-btn-secondary dga-btn--icon dga-btn-regenerate",
                "aria-label": translate("regenerateButton"),
                disabled: regenerateDisabled,
                title:
                  committedCount > 0
                    ? translate("regeneratePartialTitle")
                    : state.confirmRegenerate
                      ? translate("regenerateConfirmTitle")
                      : translate("regenerateTitle"),
                "aria-busy": busy === "regenerate" ? "true" : undefined,
                onClick: () => void controller.regenerate(sessionId),
              },
              busy === "regenerate"
                ? h(SpinnerIcon, { size: 13 })
                : h(RegenerateIcon),
            ),
        h(
          "button",
          {
            type: "button",
            className: "dga-btn dga-btn-secondary dga-btn--icon",
            "aria-label": translate("cancelButton"),
            title: translate("cancelButton"),
            disabled: busy !== null,
            onClick: () => controller.cancelPreview(sessionId),
          },
          h(CancelIcon),
        ),
        h(
          "button",
          {
            type: "button",
            className: "dga-btn dga-btn-primary dga-btn--icon",
            "aria-label": translate("confirmButton"),
            title: translate("confirmButton"),
            disabled: busy !== null,
            "aria-busy": busy === "execute" ? "true" : undefined,
            onClick: () => void controller.confirm(sessionId),
          },
          busy === "execute" ? h(SpinnerIcon, { size: 13 }) : h(CheckMarkIcon),
        ),
      );
    }

    //#endregion

    //#region styles

    const STYLES = `.dga-embed{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;min-width:0;max-height:550px;overflow:clip;padding:2px 2px 4px 6px;color:var(--dsw-alias-label-primary,#15171b);font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:12.5px;line-height:1.5;outline:none;--dsh-scrollbar-track-margin:0}
.dga-embed:focus{outline:none}
.dga-branchbar{display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;min-width:0;height:100%;margin:0;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#15171b) 4%,var(--dsw-alias-bg-layer-2,#fff));font-size:11.5px;line-height:17px}
.dga-branch-main{display:flex;align-items:center;gap:6px;min-width:0}
.dga-branch-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-branch-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:650;color:var(--dsw-alias-label-primary,#15171b)}
.dga-branch-files{flex:none;margin-left:auto;color:var(--dsw-alias-label-secondary,#61666d);font-size:11px;white-space:nowrap}
.dga-branch-loading{display:flex;align-items:center;gap:6px;min-height:20px;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px}
.dga-branch-error{display:flex;align-items:center;min-width:0}
.dga-err{display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;width:22px;height:22px;padding:0;border:0;border-radius:6px;outline:none;background:transparent;color:var(--dsw-alias-state-error-primary,#d92d20);font:inherit;cursor:help;touch-action:manipulation;transition:background-color .12s ease}
.dga-err>svg{display:block;flex:none}
@media(hover:hover){.dga-err:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 12%,transparent)}}
.dga-err[data-open="true"]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 12%,transparent)}
.dga-err.dga-branch-retry{width:auto;height:22px;min-width:22px;margin:-2.5px 0;padding:0 3px;gap:4px;border-radius:5px;color:var(--dsw-alias-label-primary,#15171b);font-size:11px;font-weight:600;line-height:17px;cursor:pointer}
.dga-err.dga-branch-retry>svg{color:var(--dsw-alias-state-error-primary,#d92d20)}
.dga-err.dga-branch-retry>span{white-space:nowrap}
.dga-err:focus-visible,.dga-seg:focus-visible,.dga-btn:focus-visible,.dga-files-toggle:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-params{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:center;flex:none;gap:6px;min-width:0;padding:0}
.dga-segmented{display:flex;box-sizing:border-box;min-width:0;width:100%;gap:1px;padding:2px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12))}
.dga-seg{flex:1 1 0;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:0;width:auto;height:24px;padding:0;border:0;border-radius:6px;outline:none;background:transparent;color:var(--dsw-alias-label-secondary,#61666d);cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,color .12s ease,opacity .12s ease}
.dga-seg>svg{display:block;flex:none}
@media(hover:hover){.dga-seg:hover:not(:disabled):not([aria-pressed="true"]){background:color-mix(in srgb,var(--dsw-alias-label-primary,#15171b) 7%,transparent);color:var(--dsw-alias-label-primary,#15171b)}}
.dga-seg[aria-pressed="true"]{background:color-mix(in srgb,var(--dsw-alias-label-primary,#15171b) 14%,transparent);color:var(--dsw-alias-label-primary,#15171b)}
.dga-seg:disabled{opacity:.55;cursor:default}
.dga-primary-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;flex:none;gap:6px;min-width:0}
.dga-primary-row.is-solo{grid-template-columns:minmax(0,1fr)}
.dga-body{display:flex;flex:1 1 auto;flex-direction:column;gap:4px;min-width:0;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-right: 4px;}
.dga-errors{display:flex;align-items:center;flex-wrap:wrap;gap:2px;min-width:0}
.dga-action{align-self:stretch;width:100%;min-width:0}
.dga-banner{display:flex;align-items:flex-start;gap:6px;box-sizing:border-box;padding:7px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:8px;background:var(--dsw-alias-bg-overlay,#f4f5f7);font-size:11.5px;font-weight:500;line-height:1.55}
.dga-banner.is-info .dga-banner-icon{color:var(--dsw-alias-label-secondary,#61666d)}
.dga-banner.is-warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 10%,var(--dsw-alias-bg-layer-2,#fff));color:var(--dsw-alias-label-primary,#15171b)}
.dga-banner.is-warn .dga-banner-icon{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dga-banner-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-top:1px}
.dga-banner-icon>svg{display:block}
.dga-banner-text{min-width:0;overflow-wrap:anywhere}
.dga-loading{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:78px;padding:12px 4px;text-align:center;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-loading-spinner{display:inline-flex;color:var(--dsw-alias-label-primary,#15171b)}
.dga-loading-title{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:12px;font-weight:600;line-height:1.5;overflow-wrap:anywhere}
.dga-preview-count{flex:none;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:17px}
.dga-batches{display:flex;flex:none;flex-direction:column;gap:7px}
.dga-batch-head{display:flex;align-items:center;}
.dga-batch-index{min-width:0;color:var(--dsw-alias-label-primary,#15171b);font-size:12px;font-weight:650;line-height:17px;margin-right:6px}
.dga-files-toggle{display:inline-flex;align-items:center;gap:6px;min-height:21px;padding:1px 2px;border:0;border-radius:4px;outline:none;background:transparent;color:var(--dsw-alias-label-secondary,#61666d);font:inherit;font-size:11px;line-height:16px;cursor:pointer;user-select:none}
.dga-files-toggle:hover{color:var(--dsw-alias-label-primary,#15171b)}
.dga-caret{display:inline-block;flex:none;width:0;height:0;border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:5px solid currentColor;transform-origin:35% 50%;transition:transform .12s ease}
.dga-files-toggle[aria-expanded="true"] .dga-caret{transform:rotate(90deg)}
.dga-filelist{display:flex;flex-direction:column;gap:1px;margin:4px;padding:0 0 0 2px;max-height:72px;overflow-y:auto;list-style:none;font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace);font-size:10.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-filelist>li{min-width:0;overflow-wrap:anywhere;white-space:normal}
.dga-textarea{display:block;box-sizing:border-box;width:100%;min-height:36px;max-height:120px;field-sizing:content;overflow-y:auto;resize:vertical;padding:7px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.28));border-radius:8px;outline:none;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#15171b);font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:12px;font-weight:450;line-height:1.6;letter-spacing:0;caret-color:var(--dsw-alias-brand-primary,#15171b);transition:border-color .12s ease}
.dga-textarea::placeholder{color:var(--dsw-alias-label-secondary,#61666d);opacity:1}
.dga-textarea:focus{border-color:var(--dsw-alias-brand-primary,#15171b);}
.dga-partial{display:flex;flex-direction:column;gap:5px;box-sizing:border-box;padding:7px 8px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 32%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 6%,var(--dsw-alias-bg-layer-2,#fff))}
.dga-partial-title{color:var(--dsw-alias-label-primary,#15171b);font-size:11.5px;font-weight:650;line-height:16px}
.dga-commit-list{display:flex;flex-direction:column;gap:6px}
.dga-commit-list.is-compact{gap:4px}
.dga-commit-card{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;padding:7px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:8px;background:var(--dsw-alias-bg-base,#fff);min-width:0}
.dga-commit-head{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px;min-width:0}
.dga-hash{display:inline-flex;align-items:center;padding:1px 5px;border-radius:5px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12));color:var(--dsw-alias-label-primary,#15171b);font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace);font-size:10.5px;font-weight:600;line-height:1.55;white-space:nowrap}
.dga-commit-meta{min-width:0;color:var(--dsw-alias-label-secondary,#61666d);font-size:11px;line-height:16px;overflow-wrap:anywhere}
.dga-commit-message{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:12px;font-weight:500;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.dga-result{display:flex;flex-direction:column;gap:4px}
.dga-result-head{display:flex;align-items:flex-start;gap:6px;min-width:0}
.dga-result-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-top:2px;color:var(--dsw-alias-state-success-primary,#16a34a)}
.dga-result-glyph.dga-err{width:22px;height:22px;margin-top:0;color:var(--dsw-alias-state-error-primary,#d92d20)}
.dga-result-titles{min-width:0}
.dga-result-title{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:12.5px;font-weight:650;line-height:1.5;overflow-wrap:anywhere;border-radius:4px}
.dga-result-title:focus{outline:none}
.dga-result-title[data-tone="error"]{color:var(--dsw-alias-state-error-primary,#d92d20)}
.dga-result-desc{margin:2px 0 0;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:1.55;overflow-wrap:anywhere}
.dga-foot{display:flex;flex:none;align-items:center;justify-content:flex-end;gap:6px;padding:8px 0 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.16))}
.dga-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:0 12px;border:1px solid transparent;border-radius:8px;font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,border-color .12s ease,opacity .12s ease}
.dga-btn>svg{display:block;flex:none}
.dga-btn:disabled{opacity:.5;cursor:default}
.dga-btn[aria-busy="true"]:disabled{opacity:.74;cursor:progress}
.dga-btn-primary{border-color:var(--dsw-alias-label-primary,#15171b);background:var(--dsw-alias-label-primary,#15171b);color:var(--dsw-alias-bg-base,#fff)}
@media(hover:hover){.dga-btn-primary:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary,#61666d);background:var(--dsw-alias-label-secondary,#61666d)}}
.dga-btn-secondary{border-color:var(--dsw-alias-border-l2,rgba(128,131,140,.28));background:transparent;color:var(--dsw-alias-label-primary,#15171b)}
@media(hover:hover){.dga-btn-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12))}}
.dga-btn--icon{width:40px;min-width:40px;min-height:28px;padding:0;border-radius:7px}
.dga-btn-regenerate{margin-right:auto}
.dga-spinner{display:block;flex:none;animation:dga-spin .8s linear infinite}
@keyframes dga-spin{to{transform:rotate(360deg)}}
.dga-tip{position:fixed;z-index:2147483000;box-sizing:border-box;width:max-content;max-width:min(280px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow-y:auto;padding:7px 9px;border:0;border-radius:8px;background:var(--dsw-alias-tooltip-bg,#2f3135);color:var(--dsw-alias-tooltip-label,var(--dsw-alias-toast-label,#fff));font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:11.5px;font-weight:500;line-height:1.55;text-align:left;white-space:pre-line;overflow-wrap:anywhere;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.22);animation:dga-tip-in .1s ease-out}
.dga-tip::after{content:"";position:absolute;left:var(--dga-tip-arrow,50%);bottom:-3px;width:7px;height:7px;background:inherit;transform:translateX(-50%) rotate(45deg)}
.dga-tip[data-side="bottom"]::after{bottom:auto;top:-3px}
.dga-tip-message{display:block}
.dga-tip-hint{display:block;margin-top:3px;opacity:.7;font-size:10.5px;line-height:1.45}
.dga-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@keyframes dga-tip-in{from{opacity:0}to{opacity:1}}
@media(pointer:coarse){
  .dga-btn{min-height:40px;padding:0 12px}
  .dga-btn--icon{width:48px;min-width:48px;min-height:40px;padding:0}
  .dga-seg{height:32px}
  .dga-err{width:32px;height:32px;border-radius:8px}
  .dga-branch-main .dga-err{width:32px;height:32px;margin:-7px 0;border-radius:7px}
  .dga-err.dga-branch-retry{width:auto;height:32px;min-width:32px;margin:-7px 0;padding:0 6px}
  .dga-result-glyph.dga-err{width:32px;height:32px;margin-top:-4px}
  .dga-files-toggle{min-height:32px;padding:2px 4px}
}
@media(prefers-reduced-motion:reduce){
  .dga-seg,.dga-btn,.dga-err,.dga-caret{transition:none}
  .dga-tip{animation:none}
  .dga-spinner{animation-duration:2.4s}
}`;

    //#endregion

    //#region plugin

    const inject = ["slots", "locale"];

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        "git-actions: dictionaries",
      );

      ctx.effect(() => {
        if (typeof document === "undefined" || !document.head) return () => {};
        const style = document.createElement("style");
        style.setAttribute("data-dsh-git-actions-style", "");
        style.textContent = STYLES;
        document.head.appendChild(style);
        return () => style.remove();
      }, "git-actions: styles");

      const controller = createController({
        fetchImpl: (input, init) => window.fetch(input, init),
      });
      ctx.effect(() => () => controller.dispose(), "git-actions: controller");

      const localeBind =
        typeof ctx.locale?.bind === "function"
          ? ctx.locale.bind(NS)
          : undefined;
      const sectionLabel = () => {
        try {
          const value =
            typeof localeBind === "function"
              ? localeBind("sectionTitle")
              : undefined;
          if (typeof value === "string" && value.length > 0) return value;
        } catch {
          // fall through to the source dictionary
        }
        return zh.sectionTitle;
      };

      ctx.slots.inject("conversation.session.panel.section", () =>
        ctx.slots.register(
          {
            name: "conversation.session.panel.section",
            id: "git-actions",
            order: 10,
            label: sectionLabel,
            locale: NS,
            inject: () => ({ controller }),
          },
          GitActionsSection,
        ),
      );
    }

    const __internals = {
      NS,
      API,
      PANEL_ID,
      REQUEST_TIMEOUTS,
      DEFAULT_PARAMS,
      PARAMS_STORAGE_KEY,
      zh,
      en,
      ERROR_KEYS,
      DETAIL_CODES,
      STYLES,
      fill,
      translatorFor,
      errorMessage,
      normalizeError,
      requestJson,
      createController,
      GitActionsSection,
      GitPanel,
      BranchLabel,
      batchNumber,
      attachGeneratedMessages,
      draftDirty,
    };

    return { inject, apply, __internals };
  },
});
