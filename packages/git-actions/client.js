/**
 * Browser half of the Git panel plugin.
 *
 * A single header utility at the top right opens/ closes an independent
 * floating panel below DSH's Session panel. The panel offers three parameters
 * (commit/upload, batch/single, Chinese/English), shows branch and upstream
 * information, loading states, editable commit messages, and the resulting
 * commits/upload information. Generation uses the clicking Session's current
 * model through the Host and never appends Session events.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-git-actions",
  factory(require) {
    const React = require("react");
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

    const DEFAULT_PARAMS = Object.freeze({ mode: "commit", grouping: "single", language: "zh" });
    const VALID_PARAMS = Object.freeze({
      mode: new Set(["commit", "upload"]),
      grouping: new Set(["single", "batch"]),
      language: new Set(["zh", "en"]),
    });

    //#region dictionaries

    const zh = {
      entryOpen: "打开 Git 提交与上传面板",
      entryClose: "关闭 Git 提交与上传面板",
      panelTitle: "Git 提交与上传",
      closePanel: "关闭面板",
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
      actionCommit: "生成提交文案",
      actionUploadDirty: "生成提交并上传",
      actionUploadClean: "上传当前分支",
      idleHintCommit: "先生成可编辑的提交文案，确认后才会提交到本地。",
      idleHintUploadDirty: "先生成提交文案，确认后逐批提交并上传当前分支。",
      idleHintCleanUpload: "当前没有待提交的更改，将直接上传当前分支。",
      idleHintBatch: "分批会按文件或模块拆成多次提交，每批一条提交信息。",
      idleHintNoSession: "使用当前会话模型生成，过程不会写入会话记录。",
      statusLoading: "正在读取分支信息…",
      statusRetry: "重试",
      statusFiles: "{count} 个文件改动",
      statusUpstream: "上游 {upstream}",
      statusNoUpstream: "未设置上游",
      statusDetached: "分离 HEAD",
      statusNoCommitYet: "尚无提交",
      statusAhead: "领先 {count} 个提交",
      statusSynced: "已同步",
      generatingTitleCommit: "正在生成提交文案…",
      generatingTitleBatch: "正在规划分批提交…",
      generatingHint: "使用当前会话模型分析改动，不会写入会话记录。",
      regeneratingTitle: "正在重新生成提交信息…",
      executingCommitTitle: "正在提交本地更改…",
      executingBatchTitle: "正在逐批提交，共 {count} 批…",
      executingContinueTitle: "已提交 {done} / {total} 批，继续处理…",
      executingUploadTitle: "正在提交并上传当前分支…",
      uploadingBranchTitle: "正在上传当前分支…",
      planNoChangesInfo: "当前没有待提交的更改；确认后将直接上传当前分支。",
      batchTitle: "第 {index} 批",
      singleTitle: "提交文案",
      fileCount: "共 {count} 个文件",
      filesSummary: "涉及 {count} 个文件",
      messageLabel: "提交信息",
      messagePlaceholder: "输入提交信息",
      regenerateButton: "重新生成",
      regenerateTitle: "重新生成提交文案",
      regenerateConfirmTitle: "再次点击将覆盖手动修改的文案",
      regenerateConfirmNotice: "再次点击「重新生成」将覆盖你的修改。",
      regeneratePartialTitle: "已有批次提交，不能重新生成剩余方案",
      cancelButton: "取消",
      confirmButton: "确认",
      committedSoFarTitle: "已提交 {count} 个提交",
      committedSoFarHint: "已提交的批次会保留；可修改剩余文案后重试确认。",
      batchCommitError: "第 {batch} 批提交失败：{message}",
      resultCommittedTitle: "已完成本地提交",
      resultUploadedTitle: "提交并上传完成",
      resultUpToDateTitle: "远程分支已是最新",
      resultUploadFailedTitle: "提交完成，上传失败",
      resultUploadOnlyFailedTitle: "上传失败",
      resultUploadOnlyTitle: "上传完成",
      resultOnlyCommittedLocal: "共 {count} 个提交只保存在本地，尚未上传。",
      resultOnlyUploadedNew: "已将分支 {branch} 上传至 {remote}，上游设为 {upstream}。",
      resultOnlyUploadedExisting: "已上传至 {upstream}。",
      resultUpToDate: "远程分支 {upstream} 已是最新，没有需要上传的提交。",
      pushRetryHint: "本地提交已完成；点击「完成」后可重新选择上传重试。",
      pushOnlyRetryHint: "点击「完成」后可重新选择上传重试。",
      resultFiles: "{count} 个文件",
      doneButton: "完成",
      withDetail: "{base}：{detail}",
      errorInvalidRequest: "请求无效",
      errorSessionNotFound: "找不到当前会话，请切换到该会话后重试",
      errorRemoteUnsupported: "暂不支持上传到远程执行主机上的会话目录",
      errorNotRepo: "当前会话目录不在 Git 仓库中",
      errorGitMissing: "未找到 Git，请先安装 Git 并加入 PATH",
      errorGitUnavailable: "Git 暂时不可用",
      errorNoChanges: "当前没有可提交的更改",
      errorNoModel: "当前会话没有可用的模型，请先选择模型",
      errorNoCommits: "当前分支还没有可上传的提交",
      errorDetachedHead: "当前处于分离 HEAD 状态，请先切换到分支",
      errorNoRemote: "当前仓库没有配置远程仓库",
      errorNoUpstream: "当前分支没有配置上游，且存在多个远程仓库，请先手动设置上游分支",
      errorInvalidMessage: "提交信息不能为空，且不能超过长度限制",
      errorCommitFailed: "提交失败",
      errorPushFailed: "上传失败",
      errorGenerateFailed: "生成提交文案失败",
      errorEmptyGeneration: "模型没有返回可用的提交文案，请重试",
      errorRepoTooLarge: "仓库改动过多，无法安全读取",
      errorPlanInvalid: "模型没有返回有效的分批方案，请重新生成",
      errorTooManyFiles: "变更文件过多，无法分批生成，请改用「一批」",
      errorPlanStale: "仓库的更改或分支已发生变化，请重新生成提交信息",
      errorStagedOnly: "检测到改动只存在于暂存区、工作区已与 HEAD 相同的文件；无法安全分批提交。请恢复这些文件的工作区改动或取消暂存后重试",
      errorTimeout: "操作超时，请稍后重试",
      errorUnavailable: "插件正在重载，请稍后重试",
      errorCancelled: "操作已取消",
      errorNetwork: "无法连接插件服务，请确认插件已启用并刷新页面后重试",
      errorHostUnavailable: "插件 Host 服务尚未加载，请确认插件已启用",
      errorForbidden: "当前页面没有执行此操作的权限，请在已登录的 DSH 界面中重试",
      errorUnknown: "操作失败，请稍后重试",
    };

    const en = {
      entryOpen: "Open Git commit and upload panel",
      entryClose: "Close Git commit and upload panel",
      panelTitle: "Git commit & push",
      closePanel: "Close panel",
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
      actionCommit: "Generate commit message",
      actionUploadDirty: "Generate commits & push",
      actionUploadClean: "Push current branch",
      idleHintCommit: "Generate an editable commit message first; changes are committed locally only after you confirm.",
      idleHintUploadDirty: "Generate commit messages first; after you confirm, each batch is committed and the branch is pushed.",
      idleHintCleanUpload: "There are no uncommitted changes; confirming pushes the current branch directly.",
      idleHintBatch: "Batch mode splits changes into multiple commits by file or module, with one message per batch.",
      idleHintNoSession: "Uses the current session model without adding anything to the conversation.",
      statusLoading: "Reading branch information…",
      statusRetry: "Retry",
      statusFiles: "{count} changed files",
      statusUpstream: "Upstream {upstream}",
      statusNoUpstream: "No upstream",
      statusDetached: "Detached HEAD",
      statusNoCommitYet: "No commits yet",
      statusAhead: "{count} commits ahead",
      statusSynced: "Up to date",
      generatingTitleCommit: "Generating a commit message…",
      generatingTitleBatch: "Planning batched commits…",
      generatingHint: "Analyzing changes with the current session model; nothing is written to the conversation.",
      regeneratingTitle: "Regenerating commit information…",
      executingCommitTitle: "Committing local changes…",
      executingBatchTitle: "Committing batches, {count} in total…",
      executingContinueTitle: "Committed {done} of {total} batches; continuing…",
      executingUploadTitle: "Committing and pushing the current branch…",
      uploadingBranchTitle: "Pushing the current branch…",
      planNoChangesInfo: "There are no uncommitted changes; confirming pushes the current branch directly.",
      batchTitle: "Batch {index}",
      singleTitle: "Commit message",
      fileCount: "{count} files",
      filesSummary: "Touches {count} files",
      messageLabel: "Commit message",
      messagePlaceholder: "Enter a commit message",
      regenerateButton: "Regenerate",
      regenerateTitle: "Regenerate the commit message",
      regenerateConfirmTitle: "Click again to overwrite manually edited messages",
      regenerateConfirmNotice: "Click Regenerate again to replace your edits.",
      regeneratePartialTitle: "Earlier batches are already committed; the remaining plan cannot be regenerated",
      cancelButton: "Cancel",
      confirmButton: "Confirm",
      committedSoFarTitle: "{count} commits already created",
      committedSoFarHint: "Committed batches are kept; edit the remaining messages and confirm to retry.",
      batchCommitError: "Batch {batch} failed to commit: {message}",
      resultCommittedTitle: "Local commit complete",
      resultUploadedTitle: "Committed and pushed",
      resultUpToDateTitle: "Remote branch is already up to date",
      resultUploadFailedTitle: "Committed, but upload failed",
      resultUploadOnlyFailedTitle: "Upload failed",
      resultUploadOnlyTitle: "Upload complete",
      resultOnlyCommittedLocal: "{count} commits are only stored locally and have not been pushed.",
      resultOnlyUploadedNew: "Pushed branch {branch} to {remote} and set upstream {upstream}.",
      resultOnlyUploadedExisting: "Pushed to {upstream}.",
      resultUpToDate: "Remote branch {upstream} is already up to date; nothing needed to be pushed.",
      pushRetryHint: "The local commits are complete; click Done, then choose Upload again to retry.",
      pushOnlyRetryHint: "Click Done, then choose Upload again to retry.",
      resultFiles: "{count} files",
      doneButton: "Done",
      withDetail: "{base}: {detail}",
      errorInvalidRequest: "Invalid request",
      errorSessionNotFound: "The current session could not be found; switch back to it and try again",
      errorRemoteUnsupported: "Sessions on remote execution hosts are not supported",
      errorNotRepo: "The current session directory is not inside a Git repository",
      errorGitMissing: "Git was not found; install Git and make sure it is on PATH",
      errorGitUnavailable: "Git is temporarily unavailable",
      errorNoChanges: "There is nothing to commit",
      errorNoModel: "No model is available for this session; choose a model first",
      errorNoCommits: "The current branch has no commits to upload",
      errorDetachedHead: "HEAD is detached; switch to a branch first",
      errorNoRemote: "This repository has no remote configured",
      errorNoUpstream: "This branch has no upstream and multiple remotes exist; set an upstream branch first",
      errorInvalidMessage: "The commit message must be non-empty and within the length limit",
      errorCommitFailed: "Commit failed",
      errorPushFailed: "Push failed",
      errorGenerateFailed: "Could not generate commit information",
      errorEmptyGeneration: "The model returned no usable commit message; try again",
      errorRepoTooLarge: "Too many changes to read safely",
      errorPlanInvalid: "The model did not return a valid batch plan; regenerate and try again",
      errorTooManyFiles: "Too many changed files for batch planning; switch to Single",
      errorPlanStale: "Repository changes or the branch changed; regenerate commit information",
      errorStagedOnly: "Some changes exist only in the index while the working tree matches HEAD; they cannot be committed safely in a batch. Restore their working-tree changes or unstage them, then try again",
      errorTimeout: "The operation timed out; try again shortly",
      errorUnavailable: "The plugin is reloading; try again shortly",
      errorCancelled: "The operation was cancelled",
      errorNetwork: "Could not reach the plugin service; make sure the plugin is enabled and refresh the page",
      errorHostUnavailable: "The plugin Host half is not loaded; make sure the plugin is enabled",
      errorForbidden: "This page is not allowed to perform this action; use the signed-in DSH interface",
      errorUnknown: "The operation failed; try again shortly",
    };

    const ERROR_KEYS = Object.freeze({
      invalid_request: "errorInvalidRequest",
      session_not_found: "errorSessionNotFound",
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
        params !== undefined && params !== null && Object.prototype.hasOwnProperty.call(params, name)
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
        return params !== undefined && params !== null ? fill(value, params) : value;
      };
    }

    function errorMessage(translate, error) {
      const code = typeof error?.code === "string" ? error.code : "unknown";
      const key = Object.prototype.hasOwnProperty.call(ERROR_KEYS, code) ? ERROR_KEYS[code] : "errorUnknown";
      const base = translate(key);
      const detail = DETAIL_CODES.has(code) && typeof error?.detail === "string" ? error.detail.trim() : "";
      return detail.length > 0 ? translate("withDetail", { base, detail }) : base;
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
          headers: { accept: "application/json", "content-type": "application/json" },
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
        if (response.status === 404) throw { code: "host_unavailable", detail: "" };
        if (response.status === 403) throw { code: "forbidden", detail: "" };
        throw { code: "network", detail: "" };
      }
      if (response.ok && data !== null && typeof data === "object" && data.ok === true) return data;
      if (data !== null && typeof data === "object" && data.ok === false && data.error !== null
        && typeof data.error === "object" && typeof data.error.code === "string") {
        throw {
          code: data.error.code,
          detail: typeof data.error.message === "string" ? data.error.message : "",
        };
      }
      if (response.status === 404) throw { code: "host_unavailable", detail: "" };
      if (response.status === 403) throw { code: "forbidden", detail: "" };
      throw { code: "network", detail: "" };
    }

    function isInFlight(state) {
      return state !== null && state !== undefined
        && (state.phase === "generating" || state.busy === "regenerate" || state.busy === "execute");
    }

    function draftDirty(plan) {
      if (plan === null || !Array.isArray(plan.batches)) return false;
      return plan.batches.some((batch) => batch.message !== batch.generatedMessage);
    }

    function attachGeneratedMessages(plan) {
      if (plan === null || typeof plan !== "object" || !Array.isArray(plan.batches)) return plan;
      return {
        ...plan,
        batches: plan.batches.map((batch) => ({ ...batch, generatedMessage: batch.message })),
      };
    }

    /**
     * Shared external-store controller. Each Session keeps its own panel state
     * so closing the panel or switching Sessions never loses an in-flight
     * operation; at most one Session's floating panel is open at a time.
     */
    function createController(options = {}) {
      const fetchImpl = options.fetchImpl;
      if (typeof fetchImpl !== "function") throw new TypeError("createController requires fetchImpl");
      const timeouts = { ...REQUEST_TIMEOUTS, ...(options.timeouts ?? {}) };
      const timers = options.timers ?? {
        setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
        clearTimeout: (handle) => globalThis.clearTimeout(handle),
      };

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
        const next = typeof updater === "function" ? updater(previous) : { ...previous, ...updater };
        if (next === previous) return previous;
        commit({ ...snapshot, states: { ...snapshot.states, [sessionId]: next } });
        return next;
      };

      const removeState = (sessionId) => {
        if (getState(sessionId) === undefined) return;
        const states = { ...snapshot.states };
        delete states[sessionId];
        commit({ ...snapshot, openSessionId: snapshot.openSessionId === sessionId ? null : snapshot.openSessionId, states });
      };

      const cleanupIfAway = (sessionId) => {
        const state = getState(sessionId);
        if (state === undefined) return;
        if (!state.open && !mounted.has(sessionId) && !isInFlight(state)) removeState(sessionId);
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
        if (handle !== null && typeof handle === "object" && typeof handle.unref === "function") handle.unref();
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
          const data = await requestWithBudget({ action: "status", sessionId }, timeouts.status);
          const state = getState(sessionId);
          if (state === undefined || state.statusToken !== token) return;
          setState(sessionId, { status: { loading: false, data: data.status, error: null } });
          cleanupIfAway(sessionId);
        } catch (error) {
          if (error?.code === "aborted" || error?.code === "unavailable") return;
          const state = getState(sessionId);
          if (state === undefined || state.statusToken !== token) return;
          setState(sessionId, (previous) => ({
            ...previous,
            status: { loading: false, data: previous.status.data, error: normalizeError(error) },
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
          commit({ ...snapshot, openSessionId: snapshot.openSessionId === sessionId ? null : snapshot.openSessionId });
          cleanupIfAway(sessionId);
          return;
        }
        const states = { ...snapshot.states };
        if (snapshot.openSessionId !== null && states[snapshot.openSessionId]?.open === true) {
          const old = states[snapshot.openSessionId];
          states[snapshot.openSessionId] = { ...old, open: false };
        }
        const base = existing ?? {
          open: false,
          params: { ...DEFAULT_PARAMS },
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
          openSessionId: snapshot.openSessionId === sessionId ? null : snapshot.openSessionId,
          states: { ...snapshot.states, [sessionId]: { ...state, open: false } },
        });
        const closed = getState(sessionId);
        if (closed !== undefined && !isInFlight(closed)) cleanupIfAway(sessionId);
      };

      const triggerBySession = new Map();

      const mountSession = (sessionId) => {
        if (typeof sessionId === "string" && sessionId.length > 0) mounted.add(sessionId);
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
              openSessionId: snapshot.openSessionId === sessionId ? null : snapshot.openSessionId,
              states: { ...snapshot.states, [sessionId]: { ...state, open: false } },
            });
          }
          return;
        }
        if (state.open) {
          const states = { ...snapshot.states };
          delete states[sessionId];
          commit({ openSessionId: snapshot.openSessionId === sessionId ? null : snapshot.openSessionId, states });
        } else {
          removeState(sessionId);
        }
      };

      const setParams = (sessionId, patch) => {
        const state = getState(sessionId);
        if (state === undefined || state.busy !== null || state.phase === "generating" || state.phase === "preview") return;
        if (patch === null || typeof patch !== "object") return;
        const params = { ...state.params };
        for (const name of ["mode", "grouping", "language"]) {
          if (Object.prototype.hasOwnProperty.call(patch, name) && VALID_PARAMS[name].has(patch[name])) {
            params[name] = patch[name];
          }
        }
        if (params.mode === state.params.mode && params.grouping === state.params.grouping && params.language === state.params.language && state.phase === "idle") {
          return;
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
        if (state === undefined || state.phase !== "idle" || state.busy !== null) return;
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
          const data = await requestWithBudget({
            action: "generate",
            sessionId,
            mode: params.mode,
            grouping: params.grouping,
            language: params.language,
          }, timeouts.generate);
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
          if (error?.code === "aborted" || error?.code === "unavailable") return;
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          setState(sessionId, { phase: "idle", busy: null, error: normalizeError(error), confirmRegenerate: false });
          cleanupIfAway(sessionId);
        }
      };

      const regenerate = async (sessionId) => {
        const state = getState(sessionId);
        if (state === undefined || state.phase !== "preview" || state.busy !== null || state.plan === null) return;
        if (state.plan.noChanges === true || !Array.isArray(state.plan.batches) || state.plan.batches.length === 0) return;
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
          const data = await requestWithBudget({
            action: "generate",
            sessionId,
            mode: params.mode,
            grouping: params.grouping,
            language: params.language,
          }, timeouts.generate);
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
          if (error?.code === "aborted" || error?.code === "unavailable") return;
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
        if (state === undefined || state.phase !== "preview" || state.busy !== null || state.plan === null) return;
        if (typeof message !== "string") return;
        const nextBatches = state.plan.batches.map((batch) => (batch.id === batchId ? { ...batch, message } : batch));
        setState(sessionId, { plan: { ...state.plan, batches: nextBatches }, confirmRegenerate: false });
      };

      const cancelPreview = (sessionId) => {
        const state = getState(sessionId);
        if (state === undefined || state.phase !== "preview" || state.busy !== null) return;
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
        if (state === undefined || state.phase !== "result" || state.busy !== null) return;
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
        if (state === undefined || state.phase !== "preview" || state.busy !== null || state.plan === null) return;
        if (disposed) return;
        const plan = state.plan;
        const token = ++sequence;
        setState(sessionId, { busy: "execute", error: null, confirmRegenerate: false, mainToken: token });
        try {
          const data = await requestWithBudget({
            action: "execute",
            sessionId,
            mode: plan.mode,
            branch: plan.branch,
            fingerprints: plan.fingerprints ?? {},
            batches: plan.batches.map((batch) => ({ id: batch.id, files: batch.files, message: batch.message })),
          }, plan.mode === "upload" ? timeouts.upload : timeouts.commit);
          const current = getState(sessionId);
          if (current === undefined || current.mainToken !== token) return;
          const rawOutcome = data.outcome;
          const previouslyCommitted = Array.isArray(current.execution?.commits) ? current.execution.commits : [];
          const outcome = {
            ...rawOutcome,
            commits: [...previouslyCommitted, ...(rawOutcome.commits ?? [])],
          };
          const committedIds = new Set((outcome.commits ?? []).map((commit) => commit.id));
          const remaining = plan.batches.filter((batch) => !committedIds.has(batch.id));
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
          if (error?.code === "aborted" || error?.code === "unavailable") return;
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
        { viewBox: "0 0 16 16", width: size, height: size, fill: "none", "aria-hidden": "true", focusable: "false" },
        h("circle", { cx: 4, cy: 3.3, r: 1.9, stroke: "currentColor", strokeWidth: 1.4 }),
        h("circle", { cx: 4, cy: 12.7, r: 1.9, stroke: "currentColor", strokeWidth: 1.4 }),
        h("circle", { cx: 12, cy: 5.5, r: 1.9, stroke: "currentColor", strokeWidth: 1.4 }),
        h("path", { d: "M4 5.2v5.6M12 7.4c0 2.6-3.6 2.4-6.1 3.7", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" }),
      );
    }

    function CloseIcon() {
      return h(
        "svg",
        { viewBox: "0 0 16 16", width: 15, height: 15, fill: "none", "aria-hidden": "true", focusable: "false" },
        h("path", { d: "m4 4 8 8M12 4l-8 8", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" }),
      );
    }

    function RegenerateIcon() {
      return h(
        "svg",
        { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true", focusable: "false" },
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
        { className: "dga-spinner", viewBox: "0 0 16 16", width: size, height: size, fill: "none", "aria-hidden": "true", focusable: "false" },
        h("circle", { cx: 8, cy: 8, r: 6, stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeDasharray: "27 11" }),
      );
    }

    function AlertIcon() {
      return h(
        "svg",
        { viewBox: "0 0 16 16", width: 15, height: 15, fill: "none", "aria-hidden": "true", focusable: "false" },
        h("circle", { cx: 8, cy: 8, r: 6.2, stroke: "currentColor", strokeWidth: 1.4 }),
        h("path", { d: "M8 4.7v3.8", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" }),
        h("circle", { cx: 8, cy: 11.1, r: 0.9, fill: "currentColor" }),
      );
    }

    function CheckIcon() {
      return h(
        "svg",
        { viewBox: "0 0 16 16", width: 15, height: 15, fill: "none", "aria-hidden": "true", focusable: "false" },
        h("circle", { cx: 8, cy: 8, r: 6.2, stroke: "currentColor", strokeWidth: 1.4 }),
        h("path", { d: "m5 8.2 2.1 2.1 4-4.4", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" }),
      );
    }

    function BranchLabel(translate, branch) {
      return branch === null || branch === undefined ? translate("statusDetached") : branch;
    }

    function batchNumber(id, fallback) {
      const match = /^b(\d+)$/u.exec(String(id ?? ""));
      return match === null ? fallback : Number(match[1]);
    }

    //#endregion

    //#region components

    /** Top-right header utility: one Git branch icon that opens or closes the panel. */
    function GitActionsEntry({ t, controller, sessionId }) {
      const translate = translatorFor(t);
      const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
      const state = snapshot.states[sessionId];
      const open = state?.open === true;
      const buttonRef = React.useRef(null);
      const wasOpen = React.useRef(open);

      React.useEffect(() => {
        controller.mountSession(sessionId);
        return () => controller.unmountSession(sessionId);
      }, [controller, sessionId]);

      React.useEffect(() => {
        if (wasOpen.current && !open) {
          const active = typeof document === "undefined" ? null : document.activeElement;
          const body = typeof document === "undefined" ? null : document.body;
          if (buttonRef.current !== null && (active === null || active === body)) {
            buttonRef.current.focus({ preventScroll: true });
          }
        }
        wasOpen.current = open;
      }, [open]);

      const label = translate(open ? "entryClose" : "entryOpen");
      return h(
        "button",
        {
          ref: buttonRef,
          type: "button",
          className: "dga-entry",
          "aria-label": label,
          title: label,
          "aria-expanded": open,
          "aria-controls": open ? PANEL_ID : undefined,
          "data-open": open ? "true" : undefined,
          onClick: () => controller.togglePanel(sessionId, buttonRef.current),
        },
        h(GitBranchIcon),
      );
    }

    /** Floating panel host: renders only the currently open Session's panel. */
    function GitActionsOverlay({ controller, t }) {
      const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
      const sessionId = snapshot.openSessionId;
      const state = sessionId === null ? undefined : snapshot.states[sessionId];
      if (sessionId === null || state === undefined || state.open !== true) return null;
      return h(GitPanel, { key: sessionId, sessionId, state, controller, t });
    }

    function GitPanel({ sessionId, state, controller, t }) {
      const translate = translatorFor(t);
      const panelRef = React.useRef(null);
      const previousPhase = React.useRef({ phase: state.phase, busy: state.busy });

      React.useEffect(() => {
        if (panelRef.current !== null) panelRef.current.focus({ preventScroll: true });
      }, []);

      // Async work replaces the control that started it. Move focus to the
      // new editable text, result heading, or panel itself so keyboard users
      // and screen readers never fall back to document.body.
      React.useEffect(() => {
        const previous = previousPhase.current;
        previousPhase.current = { phase: state.phase, busy: state.busy };
        if (previous.phase === state.phase && previous.busy === state.busy) return;
        const panel = panelRef.current;
        if (panel === null) return;
        const focusTarget = (target) => {
          if (target !== null && target !== undefined && typeof target.focus === "function") {
            target.focus({ preventScroll: true });
          }
        };
        if (state.phase === "preview" && state.busy === null) {
          focusTarget(panel.querySelector(".dga-textarea") ?? panel.querySelector(".dga-foot .dga-btn-primary") ?? panel);
        } else if (state.phase === "result" && state.busy === null) {
          focusTarget(panel.querySelector(".dga-result-title") ?? panel);
        } else if (state.phase === "idle" && (previous.phase !== "idle" || previous.busy !== null)) {
          focusTarget(panel);
        }
      }, [state.phase, state.busy]);

      const onKeyDown = (event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        const tag = event.target?.tagName;
        if (tag === "TEXTAREA" || tag === "INPUT") return;
        event.preventDefault();
        event.stopPropagation();
        controller.closePanel(sessionId);
      };

      const closeButton = h(
        "button",
        {
          type: "button",
          className: "dga-icon-btn",
          "aria-label": translate("closePanel"),
          title: translate("closePanel"),
          onClick: () => controller.closePanel(sessionId),
        },
        h(CloseIcon),
      );

      return h(
        "aside",
        {
          ref: panelRef,
          id: PANEL_ID,
          className: "dga-float",
          role: "region",
          "aria-label": translate("panelTitle"),
          tabIndex: -1,
          "data-phase": state.phase,
          onKeyDown,
        },
        h(
          "header",
          { className: "dga-head" },
          h("div", { className: "dga-head-title" }, h("span", { className: "dga-mark" }, h(GitBranchIcon)), h("h2", { className: "dga-title" }, translate("panelTitle"))),
          closeButton,
        ),
        h(BranchStrip, { sessionId, state, controller, translate }),
        h(Params, { sessionId, state, controller, translate }),
        h(PanelBody, { sessionId, state, controller, translate }),
        h(PanelFooter, { sessionId, state, controller, translate }),
      );
    }

    function BranchStrip({ sessionId, state, controller, translate }) {
      const status = state.status;
      let content;
      if (status.data !== null) {
        const data = status.data;
        const branch = BranchLabel(translate, data.branch);
        const details = [];
        if (data.upstream !== null) {
          details.push(translate("statusUpstream", { upstream: data.upstream }));
          if (data.ahead !== null && data.ahead > 0) details.push(translate("statusAhead", { count: data.ahead }));
          else if (data.ahead === 0) details.push(translate("statusSynced"));
        } else {
          details.push(translate("statusNoUpstream"));
        }
        if (data.head !== null) details.push(`HEAD ${data.head}`);
        else details.push(translate("statusNoCommitYet"));
        content = [
          h(
            "div",
            { className: "dga-branch-main", key: "main" },
            h("span", { className: "dga-branch-glyph" }, h(GitBranchIcon, { size: 14 })),
            h("span", { className: "dga-branch-name", title: data.branch ?? translate("statusDetached") }, branch),
            h("span", { className: "dga-branch-files" }, translate("statusFiles", { count: data.fileCount })),
          ),
          h(
            "div",
            { className: "dga-branch-sub", key: "sub" },
            details.map((item, index) => h(React.Fragment, { key: `${index}-${item}` }, index > 0 ? h("span", { className: "dga-dot", "aria-hidden": "true" }, "·") : null, h("span", null, item))),
            status.loading ? h(SpinnerIcon, { size: 11 }) : null,
          ),
          status.error !== null
            ? h(
              "div",
              { className: "dga-branch-error", key: "err" },
              h("span", null, errorMessage(translate, status.error)),
              h("button", { type: "button", className: "dga-link", onClick: () => void controller.refreshStatus(sessionId) }, translate("statusRetry")),
            )
            : null,
        ];
      } else if (status.loading) {
        content = h("div", { className: "dga-branch-loading" }, h(SpinnerIcon, { size: 13 }), h("span", null, translate("statusLoading")));
      } else if (status.error !== null) {
        content = h(
          "div",
          { className: "dga-branch-error is-block" },
          h(AlertIcon),
          h("span", null, errorMessage(translate, status.error)),
          h("button", { type: "button", className: "dga-link", onClick: () => void controller.refreshStatus(sessionId) }, translate("statusRetry")),
        );
      } else {
        content = h("div", { className: "dga-branch-loading" }, h(SpinnerIcon, { size: 13 }), h("span", null, translate("statusLoading")));
      }
      return h("div", { className: "dga-branchbar", "aria-busy": status.loading ? "true" : undefined, "data-loading": status.loading ? "true" : undefined }, content);
    }

    function Params({ sessionId, state, controller, translate }) {
      const locked = state.phase === "generating" || state.phase === "preview" || state.busy !== null;
      const groups = [
        { key: "mode", label: translate("modeLabel"), options: [["commit", "modeCommit"], ["upload", "modeUpload"]] },
        { key: "grouping", label: translate("groupingLabel"), options: [["batch", "groupingBatch"], ["single", "groupingSingle"]] },
        { key: "language", label: translate("languageLabel"), options: [["zh", "languageZh"], ["en", "languageEn"]] },
      ];
      return h(
        "div",
        { className: "dga-params", role: "group", "aria-label": translate("paramsLabel"), "data-locked": locked ? "true" : undefined },
        groups.map((group) =>
          h(
            "div",
            { className: "dga-param-row", key: group.key },
            h("span", { className: "dga-param-label", id: `dga-param-${group.key}-label` }, group.label),
            h(
              "div",
              { className: "dga-segmented", role: "group", "aria-labelledby": `dga-param-${group.key}-label`, "data-param": group.key },
              group.options.map(([value, key]) =>
                h(
                  "button",
                  {
                    key: value,
                    type: "button",
                    className: "dga-seg",
                    "aria-pressed": state.params[group.key] === value,
                    disabled: locked,
                    onClick: () => {
                      if (state.params[group.key] !== value) controller.setParams(sessionId, { [group.key]: value });
                    },
                  },
                  translate(key),
                ),
              ),
            ),
          ),
        ),
      );
    }

    function Banner({ tone, children }) {
      return h(
        "div",
        { className: `dga-banner is-${tone}`, role: tone === "error" ? "alert" : "status" },
        h("span", { className: "dga-banner-icon" }, tone === "success" ? h(CheckIcon) : h(AlertIcon)),
        h("span", { className: "dga-banner-text" }, children),
      );
    }

    function LoadingBlock({ title, hint, translate }) {
      return h(
        "div",
        { className: "dga-loading", role: "status", "aria-live": "polite" },
        h("div", { className: "dga-loading-spinner" }, h(SpinnerIcon, { size: 20 })),
        h("p", { className: "dga-loading-title" }, title),
        hint ? h("p", { className: "dga-loading-hint" }, hint) : null,
        h(
          "div",
          { className: "dga-skeleton", "aria-hidden": "true" },
          h("span", null),
          h("span", null),
          h("span", null),
        ),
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
            { className: "dga-commit-card", key: commit.id ?? `${commit.hash}-${index}` },
            h(
              "div",
              { className: "dga-commit-head" },
              h("code", { className: "dga-hash" }, commit.hash),
              h(
                "span",
                { className: "dga-commit-meta" },
                grouped ? translate("batchTitle", { index: batchNumber(commit.id, index + 1) }) : translate("singleTitle"),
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
      const base = errorMessage(translate, { code: error.code, detail: error.message ?? "" });
      if (error.stage === "commit" && typeof error.batchId === "string") {
        const number = batchNumber(error.batchId, 0);
        if (number > 0) return translate("batchCommitError", { batch: number, message: base });
      }
      return base;
    }

    function actionLabel(translate, state) {
      if (state.params.mode === "commit") return translate("actionCommit");
      if (state.status.data !== null && state.status.data.fileCount === 0) return translate("actionUploadClean");
      return translate("actionUploadDirty");
    }

    function IdleBody({ sessionId, state, controller, translate }) {
      const hints = [];
      if (state.params.mode === "upload" && state.status.data !== null && state.status.data.fileCount === 0) {
        hints.push(translate("idleHintCleanUpload"));
      } else {
        hints.push(translate(state.params.mode === "upload" ? "idleHintUploadDirty" : "idleHintCommit"));
        if (state.params.mode === "upload" && state.status.data === null) hints[0] = translate("idleHintUploadDirty");
        if (state.params.grouping === "batch") hints.push(translate("idleHintBatch"));
      }
      hints.push(translate("idleHintNoSession"));
      const statusPending = state.status.loading && state.status.data === null;
      return h(
        React.Fragment,
        null,
        state.error !== null ? h(Banner, { tone: "error" }, errorMessage(translate, state.error)) : null,
        h(
          "div",
          { className: "dga-idle" },
          hints.map((hint, index) => h("p", { className: "dga-hint", key: index }, hint)),
        ),
        h("div", { className: "dga-idle-action" }, actionButton(sessionId, state, controller, translate, statusPending)),
      );
    }

    function actionButton(sessionId, state, controller, translate, statusPending) {
      const label = actionLabel(translate, state);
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
        if (!plan.noChanges && plan.grouping === "single") return translate("executingUploadTitle");
        if (!plan.noChanges && plan.grouping === "batch") return translate("executingUploadTitle");
        return translate("uploadingBranchTitle");
      }
      if (plan.grouping === "batch") {
        const done = execution?.commits?.length ?? 0;
        const remaining = plan.batches.length;
        const total = done + remaining;
        if (remaining === 0) return translate("executingBatchTitle", { count: total });
        if (done > 0) return translate("executingContinueTitle", { done, total });
        return translate("executingBatchTitle", { count: total });
      }
      return translate("executingCommitTitle");
    }

    function BatchFiles({ files, translate }) {
      const [open, setOpen] = React.useState(files.length <= 3);
      return h(
        "div",
        { className: "dga-files" },
        h(
          "button",
          {
            type: "button",
            className: "dga-files-toggle",
            "aria-expanded": open,
            onClick: () => setOpen((value) => !value),
          },
          h("span", { className: "dga-caret", "aria-hidden": "true" }),
          h("span", null, translate("filesSummary", { count: files.length })),
        ),
        open ? h("ul", { className: "dga-filelist" }, files.map((file) => h("li", { key: file }, file))) : null,
      );
    }

    function PreviewBody({ sessionId, state, controller, translate }) {
      const plan = state.plan;
      const busy = state.busy;
      const execution = state.execution;
      const committed = Array.isArray(execution?.commits) ? execution.commits : [];
      const hasPartialCommits = committed.length > 0;

      if (busy === "regenerate") {
        return h(LoadingBlock, { title: translate("regeneratingTitle"), hint: translate("generatingHint"), translate });
      }
      if (busy === "execute") {
        return [
          hasPartialCommits
            ? h("div", { className: "dga-partial", key: "partial" }, h("div", { className: "dga-partial-title" }, translate("committedSoFarTitle", { count: committed.length })), h(CommitCards, { commits: committed, plan, translate, compact: true }))
            : null,
          h(LoadingBlock, { title: executionLoadingText(plan, execution, translate), hint: translate("generatingHint"), translate, key: "loading" }),
        ];
      }

      const content = [];
      if (state.error !== null) content.push(h(Banner, { tone: "error", key: "request-error" }, errorMessage(translate, state.error)));
      if (execution?.error) {
        content.push(h(Banner, { tone: "error", key: "execute-error" }, outcomeErrorText(translate, execution.error)));
      }
      if (hasPartialCommits) {
        content.push(
          h(
            "div",
            { className: "dga-partial", key: "partial" },
            h("div", { className: "dga-partial-title" }, translate("committedSoFarTitle", { count: committed.length })),
            h(CommitCards, { commits: committed, plan, translate, compact: true }),
            h("p", { className: "dga-partial-hint" }, translate("committedSoFarHint")),
          ),
        );
      }
      if (state.confirmRegenerate === true) {
        content.push(h(Banner, { tone: "warn", key: "regenerate-warning" }, translate("regenerateConfirmNotice")));
      }

      if (plan.noChanges === true) {
        content.push(h(Banner, { tone: "info", key: "clean" }, translate("planNoChangesInfo")));
        return content;
      }

      content.push(
        h(
          "div",
          { className: "dga-batches", key: "batches" },
          plan.batches.map((batch, index) => {
            const number = batchNumber(batch.id, index + 1);
            const title = plan.grouping === "batch" ? translate("batchTitle", { index: number }) : translate("singleTitle");
            const rows = Math.min(8, Math.max(2, batch.message.split("\n").length + (batch.message.length > 62 ? 1 : 0)));
            return h(
              "section",
              { className: "dga-batch", key: batch.id, "aria-label": title },
              h(
                "div",
                { className: "dga-batch-head" },
                h("span", { className: "dga-batch-title" }, title),
                h("span", { className: "dga-batch-count" }, translate("fileCount", { count: batch.fileCount })),
              ),
              Array.isArray(batch.files) && batch.files.length > 0
                ? h(BatchFiles, { files: batch.files, translate })
                : null,
              h(
                "label",
                { className: "dga-field" },
                h("span", { className: "dga-field-label" }, translate("messageLabel")),
                h("textarea", {
                  className: "dga-textarea",
                  value: batch.message,
                  rows,
                  spellCheck: false,
                  placeholder: translate("messagePlaceholder"),
                  "aria-label": `${title} · ${translate("messageLabel")}`,
                  onChange: (event) => controller.setMessage(sessionId, batch.id, event.target.value),
                }),
              ),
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
      const pushFailed = error !== null && error !== undefined && error.stage === "push";
      const failed = error !== null && error !== undefined;

      let title;
      let tone;
      if (failed) {
        tone = "error";
        title = pushFailed
          ? translate(commits.length > 0 ? "resultUploadFailedTitle" : "resultUploadOnlyFailedTitle")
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
        description = commits.length > 0 ? translate("pushRetryHint") : translate("pushOnlyRetryHint");
      } else if (outcome.mode === "commit") {
        description = translate("resultOnlyCommittedLocal", { count: commits.length });
      } else if (push !== null && push !== undefined) {
        if (push.pushed === false) description = translate("resultUpToDate", { upstream: push.upstream ?? "" });
        else if (push.newUpstream) description = translate("resultOnlyUploadedNew", { branch: outcome.branch ?? "", remote: push.remote, upstream: push.upstream ?? "", commits: push.commits });
        else description = translate("resultOnlyUploadedExisting", { commits: push.commits, upstream: push.upstream ?? "" });
      }

      const content = [];
      if (failed) content.push(h(Banner, { tone: "error", key: "error" }, outcomeErrorText(translate, error)));
      content.push(
        h(
          "div",
          { className: "dga-result", key: "result" },
          h(
            "div",
            { className: "dga-result-head" },
            h("span", { className: "dga-result-glyph" }, failed ? h(AlertIcon) : h(CheckIcon)),
            h(
              "div",
              { className: "dga-result-titles" },
              h("h3", { className: "dga-result-title", "data-tone": tone, tabIndex: -1 }, title),
              description ? h("p", { className: "dga-result-desc" }, description) : null,
            ),
          ),
        ),
      );
      if (commits.length > 0) {
        content.push(h(CommitCards, { commits, plan, translate, compact: false, key: "commits" }));
      } else if (!failed && outcome.mode === "upload" && push?.pushed === false) {
        // Up-to-date upload with no new commits: the result description already states it.
      }
      return content;
    }

    function PanelBody({ sessionId, state, controller, translate }) {
      let children;
      if (state.phase === "generating") {
        children = h(LoadingBlock, {
          title: translate(state.params.grouping === "batch" ? "generatingTitleBatch" : "generatingTitleCommit"),
          hint: translate("generatingHint"),
          translate,
        });
      } else if (state.phase === "preview") {
        children = h(PreviewBody, { sessionId, state, controller, translate });
      } else if (state.phase === "result") {
        children = h(ResultBody, { state, translate });
      } else {
        children = h(IdleBody, { sessionId, state, controller, translate });
      }
      return h("div", { className: "dga-body", "data-phase": state.phase, "aria-busy": state.phase === "generating" || state.busy !== null ? "true" : undefined }, children);
    }

    function PanelFooter({ sessionId, state, controller, translate }) {
      if (state.phase === "idle" || state.phase === "generating") return null;
      if (state.phase === "result") {
        return h(
          "footer",
          { className: "dga-foot" },
          h("button", { type: "button", className: "dga-btn dga-btn-primary", onClick: () => controller.finishResult(sessionId), disabled: state.busy !== null }, translate("doneButton")),
        );
      }
      if (state.phase !== "preview" || state.plan === null) return null;
      const plan = state.plan;
      const busy = state.busy;
      const noChanges = plan.noChanges === true;
      const committedCount = state.execution?.commits?.length ?? 0;
      const regenerateDisabled = busy !== null || committedCount > 0;
      const regenLabel = h(
        React.Fragment,
        null,
        busy === "regenerate" ? h(SpinnerIcon, { size: 13 }) : h(RegenerateIcon),
        h("span", null, translate("regenerateButton")),
      );
      return h(
        "footer",
        { className: "dga-foot" },
        noChanges
          ? null
          : h(
            "button",
            {
              type: "button",
              className: "dga-btn dga-btn-secondary dga-btn-regenerate",
              disabled: regenerateDisabled,
              title: committedCount > 0 ? translate("regeneratePartialTitle") : state.confirmRegenerate ? translate("regenerateConfirmTitle") : translate("regenerateTitle"),
              "aria-busy": busy === "regenerate" ? "true" : undefined,
              onClick: () => void controller.regenerate(sessionId),
            },
            regenLabel,
          ),
        h(
          "button",
          { type: "button", className: "dga-btn dga-btn-secondary", disabled: busy !== null, onClick: () => controller.cancelPreview(sessionId) },
          translate("cancelButton"),
        ),
        h(
          "button",
          {
            type: "button",
            className: "dga-btn dga-btn-primary",
            disabled: busy !== null,
            "aria-busy": busy === "execute" ? "true" : undefined,
            onClick: () => void controller.confirm(sessionId),
          },
          busy === "execute" ? h(SpinnerIcon, { size: 13 }) : null,
          h("span", null, translate("confirmButton")),
        ),
      );
    }

    //#endregion

    //#region styles

    const STYLES = `
.dga-entry{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,8px);outline:none;background:transparent;color:var(--dsw-alias-label-secondary,#61666d);cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,color .12s ease}
@media(hover:hover){.dga-entry:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12));color:var(--dsw-alias-label-primary,#15171b)}}
.dga-entry[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,131,140,.18));color:var(--dsw-alias-label-primary,#15171b)}
.dga-entry:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-entry>svg{display:block;flex:none}
.dga-float{--dga-float-top:clamp(264px,38vh,440px);position:fixed;top:var(--dga-float-top);right:8px;z-index:900;box-sizing:border-box;display:flex;flex-direction:column;width:min(360px,calc(100vw - 16px));max-height:calc(100vh - var(--dga-float-top) - 184px);max-height:calc(100dvh - var(--dga-float-top) - 184px);overflow-x:hidden;overflow-y:auto;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:16px;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#15171b);box-shadow:var(--dsw-elevation-panel,0 16px 40px rgba(15,23,42,.2));font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:13px;line-height:1.5;outline:none;animation:dga-pop .15s ease-out}
.dga-float:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:2px}
.dga-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;padding:11px 10px 9px 14px}
.dga-head-title{display:flex;align-items:center;gap:8px;min-width:0}
.dga-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-primary,#15171b)}
.dga-title{margin:0;font-size:14px;font-weight:650;line-height:1.35;letter-spacing:-.01em;color:var(--dsw-alias-label-primary,#15171b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dga-icon-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:30px;height:30px;padding:0;border:0;border-radius:8px;outline:none;background:transparent;color:var(--dsw-alias-label-secondary,#61666d);cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,color .12s ease}
@media(hover:hover){.dga-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12));color:var(--dsw-alias-label-primary,#15171b)}}
.dga-icon-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-icon-btn>svg{display:block;flex:none}
.dga-branchbar{flex:none;box-sizing:border-box;margin:0 12px 10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:10px;background:var(--dsw-alias-bg-overlay,#f4f5f7);background:color-mix(in srgb,var(--dsw-alias-label-primary,#15171b) 4%,var(--dsw-alias-bg-layer-2,#fff));font-size:12px;line-height:18px}
.dga-branch-main{display:flex;align-items:center;gap:6px;min-width:0}
.dga-branch-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-branch-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary,#15171b)}
.dga-branch-files{flex:none;margin-left:auto;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;white-space:nowrap}
.dga-branch-sub{display:flex;flex-wrap:wrap;align-items:center;gap:2px 5px;margin-top:3px;padding-left:20px;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:17px;min-width:0}
.dga-branch-sub>span{min-width:0;overflow-wrap:anywhere}
.dga-dot{opacity:.65}
.dga-branch-sub .dga-spinner{margin-left:2px;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-branch-loading{display:flex;align-items:center;gap:7px;min-height:22px;color:var(--dsw-alias-label-secondary,#61666d);font-size:12px}
.dga-branch-error{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin-top:4px;color:var(--dsw-alias-label-primary,#15171b);font-size:11.5px;line-height:17px}
.dga-branch-error.is-block{margin-top:0;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-branch-error.is-block>svg{flex:none;color:var(--dsw-alias-state-error-primary,#d92d20)}
.dga-branch-error>span{min-width:0;overflow-wrap:anywhere}
.dga-link{display:inline-flex;align-items:center;flex:none;min-height:24px;padding:0 5px;border:0;border-radius:5px;outline:none;background:transparent;color:var(--dsw-alias-label-primary,#15171b);font:inherit;font-weight:600;text-decoration:underline;text-underline-offset:2px;cursor:pointer}
@media(hover:hover){.dga-link:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12))}}
.dga-link:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-params{flex:none;display:flex;flex-direction:column;gap:7px;padding:0 16px 12px}
.dga-param-row{display:flex;align-items:center;gap:8px;min-height:30px}
.dga-param-label{flex:none;width:32px;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;font-weight:550;line-height:18px;white-space:nowrap}
.dga-segmented{flex:1 1 auto;display:flex;gap:2px;min-width:0;padding:2px;border-radius:10px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12))}
.dga-seg{flex:1 1 0;min-width:0;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:27px;padding:0 6px;border:0;border-radius:8px;outline:none;background:transparent;color:var(--dsw-alias-label-secondary,#61666d);font-family:inherit;font-size:12px;font-weight:550;line-height:1.25;white-space:nowrap;cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,color .12s ease,opacity .12s ease}
@media(hover:hover){.dga-seg:hover:not(:disabled):not([aria-pressed="true"]){background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,131,140,.18));color:var(--dsw-alias-label-primary,#15171b)}}
.dga-seg[aria-pressed="true"]{background:var(--dsw-alias-label-primary,#15171b);color:var(--dsw-alias-bg-base,#fff);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.dga-seg:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-seg:disabled{opacity:.55;cursor:default}
.dga-body{flex:1 1 auto;min-height:96px;overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:0 16px 12px}
.dga-body[data-phase="idle"]{gap:9px}
.dga-body:focus{outline:none}
.dga-hint{margin:0;color:var(--dsw-alias-label-secondary,#61666d);font-size:12px;line-height:1.65;overflow-wrap:anywhere}
.dga-hint:last-child{color:var(--dsw-alias-label-tertiary,#8a8f98)}
.dga-idle{display:flex;flex-direction:column;gap:5px;padding-top:1px}
.dga-idle-action{display:flex;margin-top:3px}
.dga-action{width:100%;min-height:36px}
.dga-banner{display:flex;align-items:flex-start;gap:7px;box-sizing:border-box;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:10px;background:var(--dsw-alias-bg-overlay,#f4f5f7);font-size:12px;font-weight:500;line-height:1.55}
.dga-banner.is-error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 42%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 8%,var(--dsw-alias-bg-layer-2,#fff));color:var(--dsw-alias-label-primary,#15171b)}
.dga-banner.is-error .dga-banner-icon{color:var(--dsw-alias-state-error-primary,#d92d20)}
.dga-banner.is-info{border-color:var(--dsw-alias-border-l2,rgba(128,131,140,.22));background:var(--dsw-alias-bg-overlay,#f4f5f7);color:var(--dsw-alias-label-primary,#15171b)}
.dga-banner.is-info .dga-banner-icon{color:var(--dsw-alias-label-secondary,#61666d)}
.dga-banner.is-warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 10%,var(--dsw-alias-bg-layer-2,#fff));color:var(--dsw-alias-label-primary,#15171b)}
.dga-banner.is-warn .dga-banner-icon{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dga-banner.is-success{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 36%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 8%,var(--dsw-alias-bg-layer-2,#fff));color:var(--dsw-alias-label-primary,#15171b)}
.dga-banner.is-success .dga-banner-icon{color:var(--dsw-alias-state-success-primary,#16a34a)}
.dga-banner-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-top:2px}
.dga-banner-icon>svg{display:block}
.dga-banner-text{min-width:0;overflow-wrap:anywhere}
.dga-loading{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;box-sizing:border-box;min-height:150px;padding:18px 8px 10px;text-align:center;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-loading-spinner{display:inline-flex;color:var(--dsw-alias-label-primary,#15171b)}
.dga-loading-title{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:13px;font-weight:600;line-height:1.5;overflow-wrap:anywhere}
.dga-loading-hint{margin:0;max-width:270px;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:1.6;overflow-wrap:anywhere}
.dga-skeleton{display:flex;flex-direction:column;gap:6px;width:min(220px,80%);margin-top:5px}
.dga-skeleton>span{display:block;height:7px;border-radius:99px;background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,131,140,.18));animation:dga-pulse 1.4s ease-in-out infinite}
.dga-skeleton>span:nth-child(2){width:84%;animation-delay:.16s}
.dga-skeleton>span:nth-child(3){width:58%;animation-delay:.32s}
.dga-batches{display:flex;flex-direction:column;gap:9px}
.dga-batch{display:flex;flex-direction:column;gap:7px;box-sizing:border-box;padding:9px 10px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:12px;background:var(--dsw-alias-bg-base,#fff)}
.dga-batch-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.dga-batch-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#15171b);font-size:12.5px;font-weight:650;line-height:18px}
.dga-batch-count{flex:none;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:18px;white-space:nowrap}
.dga-files{display:flex;flex-direction:column;align-items:flex-start;min-width:0;margin:0;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:17px}
.dga-files-toggle{display:inline-flex;align-items:center;gap:5px;min-height:22px;padding:1px 2px;border:0;border-radius:4px;outline:none;background:transparent;color:inherit;font:inherit;cursor:pointer;user-select:none}
.dga-files-toggle:hover{color:var(--dsw-alias-label-primary,#15171b)}
.dga-files-toggle:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:1px}
.dga-caret{display:inline-block;flex:none;width:0;height:0;border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:5px solid currentColor;transform-origin:35% 50%;transition:transform .12s ease}
.dga-files-toggle[aria-expanded="true"] .dga-caret{transform:rotate(90deg)}
.dga-filelist{display:flex;flex-direction:column;gap:1px;margin:3px 0 0;padding:0 0 0 2px;max-height:78px;overflow-y:auto;list-style:none;font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace);font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#61666d)}
.dga-filelist>li{min-width:0;overflow-wrap:anywhere;white-space:normal}
.dga-field{display:flex;flex-direction:column;gap:4px;min-width:0;margin:0}
.dga-field-label{color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;font-weight:550;line-height:16px}
.dga-textarea{display:block;box-sizing:border-box;width:100%;min-height:72px;max-height:190px;resize:vertical;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.28));border-radius:9px;outline:none;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#15171b);font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:12.5px;font-weight:450;line-height:1.6;letter-spacing:0;caret-color:var(--dsw-alias-brand-primary,#15171b);transition:border-color .12s ease,box-shadow .12s ease}
.dga-textarea::placeholder{color:var(--dsw-alias-label-secondary,#61666d);opacity:1}
.dga-textarea:focus{border-color:var(--dsw-alias-brand-primary,#15171b);box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-border-l2,rgba(128,131,140,.3)))}
.dga-textarea:disabled{opacity:.68;resize:none;cursor:default}
.dga-partial{display:flex;flex-direction:column;gap:6px;box-sizing:border-box;padding:8px 9px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 32%,var(--dsw-alias-border-l2,rgba(128,131,140,.22)));border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 6%,var(--dsw-alias-bg-layer-2,#fff))}
.dga-partial-title{color:var(--dsw-alias-label-primary,#15171b);font-size:12px;font-weight:650;line-height:17px}
.dga-partial-hint{margin:0;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:1.55}
.dga-commit-list{display:flex;flex-direction:column;gap:7px}
.dga-commit-list.is-compact{gap:5px}
.dga-commit-card{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.22));border-radius:10px;background:var(--dsw-alias-bg-base,#fff);min-width:0}
.dga-commit-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0}
.dga-hash{display:inline-flex;align-items:center;padding:1px 6px;border-radius:6px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12));color:var(--dsw-alias-label-primary,#15171b);font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace);font-size:11px;font-weight:600;line-height:1.55;white-space:nowrap}
.dga-commit-meta{min-width:0;color:var(--dsw-alias-label-secondary,#61666d);font-size:11.5px;line-height:17px;overflow-wrap:anywhere}
.dga-commit-message{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:12.5px;font-weight:500;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.dga-result{display:flex;flex-direction:column;gap:4px}
.dga-result-head{display:flex;align-items:flex-start;gap:7px;min-width:0}
.dga-result-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-top:2px;color:var(--dsw-alias-state-success-primary,#16a34a)}
.dga-result-titles{min-width:0}
.dga-result-title{margin:0;color:var(--dsw-alias-label-primary,#15171b);font-size:13px;font-weight:650;line-height:1.5;overflow-wrap:anywhere;border-radius:4px}
.dga-result-title:focus{outline:none}
.dga-result-title[data-tone="error"]{color:var(--dsw-alias-label-primary,#15171b)}
.dga-result-desc{margin:2px 0 0;color:var(--dsw-alias-label-secondary,#61666d);font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.dga-foot{display:flex;flex:none;align-items:center;justify-content:flex-end;gap:7px;padding:10px 14px 12px;border-top:1px solid var(--dsw-alias-border-l2,rgba(128,131,140,.16))}
.dga-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:34px;padding:0 12px;border:1px solid transparent;border-radius:9px;font-family:inherit;font-size:12.5px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer;touch-action:manipulation;transition:background-color .12s ease,border-color .12s ease,opacity .12s ease}
.dga-btn>svg{display:block;flex:none}
.dga-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#15171b));outline-offset:2px}
.dga-btn:disabled{opacity:.5;cursor:default}
.dga-btn[aria-busy="true"]:disabled{opacity:.74;cursor:progress}
.dga-btn-primary{border-color:var(--dsw-alias-label-primary,#15171b);background:var(--dsw-alias-label-primary,#15171b);color:var(--dsw-alias-bg-base,#fff)}
@media(hover:hover){.dga-btn-primary:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary,#61666d);background:var(--dsw-alias-label-secondary,#61666d)}}
.dga-btn-secondary{border-color:var(--dsw-alias-border-l2,rgba(128,131,140,.28));background:transparent;color:var(--dsw-alias-label-primary,#15171b)}
@media(hover:hover){.dga-btn-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,131,140,.12))}}
.dga-btn-regenerate{margin-right:auto;padding-left:9px}
.dga-spinner{display:block;flex:none;animation:dga-spin .8s linear infinite}
@keyframes dga-spin{to{transform:rotate(360deg)}}
@keyframes dga-pop{from{opacity:0;transform:translateY(5px) scale(.985)}to{opacity:1;transform:none}}
@keyframes dga-pulse{0%,100%{opacity:.45}50%{opacity:.95}}
@media(max-height:900px){
  .dga-float{--dga-float-top:clamp(140px,28vh,340px);max-height:calc(100vh - var(--dga-float-top) - 150px);max-height:calc(100dvh - var(--dga-float-top) - 150px)}
}
@media(max-height:640px){
  .dga-float{--dga-float-top:clamp(120px,22vh,220px);max-height:calc(100vh - var(--dga-float-top) - 132px);max-height:calc(100dvh - var(--dga-float-top) - 132px)}
  .dga-body{min-height:84px}
}
@media(max-width:640px){
  .dga-float{--dga-float-top:clamp(120px,20vh,240px);right:8px;width:calc(100vw - 16px);max-height:calc(100vh - var(--dga-float-top) - 140px);max-height:calc(100dvh - var(--dga-float-top) - 140px);border-radius:14px}
}
@media(pointer:coarse){
  .dga-entry{width:44px;height:44px}
  .dga-icon-btn{width:44px;height:44px}
  .dga-seg{min-height:40px}
  .dga-btn{min-height:44px;padding:0 14px}
  .dga-action{min-height:44px}
  .dga-link{min-height:36px;padding:0 8px}
  .dga-files-toggle{min-height:34px;padding:2px 4px}
}
@media(prefers-reduced-motion:reduce){
  .dga-float,.dga-entry,.dga-icon-btn,.dga-seg,.dga-btn,.dga-caret{animation:none;transition:none}
  .dga-spinner{animation-duration:2.4s}
  .dga-skeleton>span{animation:none;opacity:.7}
}
`;

    //#endregion

    //#region plugin

    const inject = ["slots", "locale"];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "git-actions: dictionaries");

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

      ctx.slots.inject("conversation.session.header.utilities", () =>
        ctx.slots.register(
          {
            name: "conversation.session.header.utilities",
            id: "git-actions",
            order: 10,
            locale: NS,
            inject: () => ({ controller }),
          },
          GitActionsEntry,
        ),
      );

      ctx.slots.inject("shell.overlay", () =>
        ctx.slots.register(
          {
            name: "shell.overlay",
            id: "git-actions.panel",
            order: 40,
            locale: NS,
            inject: () => ({ controller }),
          },
          GitActionsOverlay,
        ),
      );
    }

    const __internals = {
      NS,
      API,
      PANEL_ID,
      REQUEST_TIMEOUTS,
      DEFAULT_PARAMS,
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
      GitActionsEntry,
      GitActionsOverlay,
      GitPanel,
      BranchLabel,
      batchNumber,
      attachGeneratedMessages,
      draftDirty,
    };

    return { inject, apply, __internals };
  },
});
