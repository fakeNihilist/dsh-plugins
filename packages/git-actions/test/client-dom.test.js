import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../client.js", import.meta.url), "utf8");

function setupDom() {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="root"></div></body></html>',
    {
      url: "http://localhost:62607/",
      pretendToBeVisual: true,
    },
  );
  const previous = new Map();
  const keys = [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLButtonElement",
    "HTMLTextAreaElement",
    "Node",
    "Element",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "IS_REACT_ACT_ENVIRONMENT",
  ];
  for (const key of keys)
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  const set = (key, value) =>
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  set("window", dom.window);
  set("document", dom.window.document);
  set("navigator", dom.window.navigator);
  set("HTMLElement", dom.window.HTMLElement);
  set("HTMLButtonElement", dom.window.HTMLButtonElement);
  set("HTMLTextAreaElement", dom.window.HTMLTextAreaElement);
  set("Node", dom.window.Node);
  set("Element", dom.window.Element);
  set("Event", dom.window.Event);
  set("MouseEvent", dom.window.MouseEvent);
  set("KeyboardEvent", dom.window.KeyboardEvent);
  set("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
  set("requestAnimationFrame", (callback) => setTimeout(callback, 0));
  set("cancelAnimationFrame", (id) => clearTimeout(id));
  set("IS_REACT_ACT_ENVIRONMENT", true);

  const React = require("react");
  const ReactDOM = require("react-dom");
  let definition;
  const windowStub = {
    __ModuleLoader__: {
      load(loaded) {
        definition = loaded;
      },
    },
  };
  new Function("window", source)(windowStub);
  const module = definition.factory((id) => {
    if (id === "react") return React;
    if (id === "react-dom") return ReactDOM;
    throw new Error(`unexpected client dependency: ${id}`);
  });
  return {
    dom,
    React,
    ReactDOMClient: require("react-dom/client"),
    module,
    api: module.__internals,
    teardown() {
      dom.window.close();
      for (const [key, descriptor] of previous) {
        if (descriptor === undefined) delete globalThis[key];
        else Object.defineProperty(globalThis, key, descriptor);
      }
    },
  };
}

test("client registers only a localized Session-panel section and no header entry or overlay", (t) => {
  const harness = setupDom();
  t.after(() => harness.teardown());
  const injected = [];
  const ctx = {
    locale: {
      register: () => () => {},
      bind: (namespace) => (key) =>
        namespace === "git-actions" && key === "sectionTitle"
          ? "提交与上传"
          : key,
    },
    effect: (callback) => {
      callback();
      return () => {};
    },
    slots: {
      inject(name, callback) {
        injected.push([name, callback()]);
      },
      register(options, component) {
        return { options, component };
      },
    },
  };
  harness.module.apply(ctx);
  assert.equal(injected.length, 1);
  assert.equal(injected[0][0], "conversation.session.panel.section");
  const registration = injected[0][1];
  assert.equal(registration.options.name, "conversation.session.panel.section");
  assert.equal(registration.options.id, "git-actions");
  assert.equal(registration.options.order, 10);
  assert.equal(registration.options.label(), "提交与上传");
  assert.equal(registration.component, harness.api.GitActionsSection);
  assert.equal(
    injected.some(([name]) => name === "conversation.session.header.utilities"),
    false,
  );
  assert.equal(
    injected.some(([name]) => name === "shell.overlay"),
    false,
  );
  const styles = [
    ...harness.dom.window.document.head.querySelectorAll(
      "style[data-dsh-git-actions-style]",
    ),
  ];
  assert.equal(styles.length, 1);
  assert.doesNotMatch(styles[0].textContent, /\.dga-float\{/u);
});

function makeDeferredFetch() {
  const calls = [];
  const fetchImpl = (url, init) =>
    new Promise((resolve, reject) => {
      const call = {
        url,
        init,
        body: JSON.parse(init.body),
        resolve(payload, status = 200) {
          resolve(
            new Response(JSON.stringify(payload), {
              status,
              headers: { "content-type": "application/json" },
            }),
          );
        },
        reject(error) {
          reject(error);
        },
      };
      if (init.signal) {
        init.signal.addEventListener(
          "abort",
          () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          { once: true },
        );
      }
      calls.push(call);
    });
  return { calls, fetchImpl };
}

const STATUS_BODY = (overrides = {}) => ({
  ok: true,
  status: {
    branch: "main",
    fileCount: 2,
    head: "abc1234",
    upstream: "origin/main",
    ahead: 1,
    ...overrides,
  },
});

function makePlan(overrides = {}) {
  return {
    ok: true,
    plan: {
      mode: "commit",
      grouping: "single",
      language: "zh",
      branch: "main",
      fileCount: 2,
      model: "deepseek-v4.1-flash",
      provider: "deepseek",
      noChanges: false,
      truncated: false,
      fingerprints: {},
      batches: [
        {
          id: "b1",
          files: ["alpha.txt", "notes.txt"],
          fileCount: 2,
          message: "feat: 原始提交文案",
        },
      ],
      ...overrides,
    },
  };
}

function makeBatchPlan(overrides = {}) {
  return makePlan({
    mode: "upload",
    grouping: "batch",
    language: "en",
    fileCount: 3,
    fingerprints: {},
    batches: [
      {
        id: "b1",
        files: ["alpha.txt"],
        fileCount: 1,
        message: "feat: first batch",
      },
      {
        id: "b2",
        files: ["beta.txt", "notes.txt"],
        fileCount: 2,
        message: "feat: second batch",
      },
    ],
    ...overrides,
  });
}

async function setup(t) {
  const harness = setupDom();
  const { api, React, dom } = harness;
  const deferred = makeDeferredFetch();
  const controller = api.createController({ fetchImpl: deferred.fetchImpl });
  const root = harness.ReactDOMClient.createRoot(
    dom.window.document.getElementById("root"),
  );
  t.after(async () => {
    await React.act(async () => root.unmount());
    controller.dispose();
    harness.teardown();
  });
  await React.act(async () => {
    root.render(
      React.createElement(api.GitActionsSection, {
        controller,
        sessionId: "s1",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const doc = dom.window.document;
  const panel = () => doc.getElementById(api.PANEL_ID);
  const buttons = (rootNode = doc) => [...rootNode.querySelectorAll("button")];
  const namedButton = (label, rootNode = doc) =>
    buttons(rootNode).find((button) => button.textContent.trim() === label);
  const ariaButton = (label, rootNode = doc) =>
    buttons(rootNode).find(
      (button) => button.getAttribute("aria-label") === label,
    );
  const segButton = (label, rootNode = doc) =>
    [...rootNode.querySelectorAll(".dga-seg")].find(
      (button) => button.getAttribute("aria-label") === label,
    );
  const footerLabels = (rootNode = doc) =>
    buttons(rootNode.querySelector("footer")).map((button) =>
      button.getAttribute("aria-label"),
    );
  const click = async (element) => {
    assert.ok(element, "expected element to click");
    await React.act(async () => {
      element.focus();
      element.dispatchEvent(
        new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const focus = async (element) => {
    assert.ok(element, "expected element to focus");
    await React.act(async () => {
      element.focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const hover = async (element) => {
    assert.ok(element, "expected element to hover");
    await React.act(async () => {
      element.dispatchEvent(
        new dom.window.MouseEvent("mouseover", {
          bubbles: true,
          cancelable: true,
          relatedTarget: null,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const unhover = async (element) => {
    assert.ok(element, "expected element to unhover");
    await React.act(async () => {
      element.dispatchEvent(
        new dom.window.MouseEvent("mouseout", {
          bubbles: true,
          cancelable: true,
          relatedTarget: doc.body,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const tipFor = (element) => {
    assert.ok(element, "expected an error trigger");
    const id = element.getAttribute("aria-describedby");
    return id ? doc.getElementById(id) : null;
  };
  const resolve = async (call, payload, status = 200) => {
    assert.ok(call, "expected a pending fetch call");
    await React.act(async () => {
      call.resolve(payload, status);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const edit = async (textarea, value) => {
    await React.act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      ).set;
      setter.call(textarea, value);
      textarea.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };
  return {
    ...harness,
    ...deferred,
    controller,
    root,
    doc,
    panel,
    buttons,
    namedButton,
    ariaButton,
    segButton,
    footerLabels,
    click,
    focus,
    hover,
    unhover,
    tipFor,
    resolve,
    edit,
  };
}

test("DOM flow: embedded Session-panel section → compact params → loading → batch preview → regenerate guard → result and focus", async (t) => {
  const ui = await setup(t);
  const {
    doc,
    panel,
    buttons,
    namedButton,
    ariaButton,
    segButton,
    footerLabels,
    click,
    resolve,
    edit,
    calls,
    controller,
  } = ui;
  const currentPanel = panel();
  assert.ok(
    currentPanel,
    "the section content is mounted inside the Session panel",
  );
  assert.equal(currentPanel.getAttribute("role"), "group");
  assert.equal(currentPanel.getAttribute("aria-label"), "Git 提交与上传");
  assert.equal(
    doc.querySelector(".dga-entry"),
    null,
    "no separate top-right Git entry is contributed",
  );
  assert.equal(
    doc.querySelector(".dga-float"),
    null,
    "no separate floating Git panel is rendered",
  );
  assert.equal(
    buttons().some(
      (button) => button.getAttribute("aria-label") === "关闭面板",
    ),
    false,
  );

  const css = ui.api.STYLES;
  assert.match(css, /\.dga-embed\{[^}]*display:flex/u);
  assert.doesNotMatch(
    /\.dga-embed\{([^}]*)\}/u.exec(css)?.[1] ?? "",
    /position:(?:fixed|absolute)/u,
    "the embedded section stays in normal panel flow",
  );
  assert.doesNotMatch(css, /\.dga-float\{/u);
  assert.doesNotMatch(css, /\.dga-entry\{/u);
  assert.match(css, /@media\(pointer:coarse\)/u);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/u);
  assert.match(
    css,
    /\.dga-tip\{[^}]*position:fixed;[^}]*z-index:2147483000/u,
    "error tooltips use viewport-fixed bubbles above the host panel",
  );
  assert.match(
    css,
    /\.dga-tip\[data-side="bottom"\]::after\{[^}]*top:-3px/u,
    "the tooltip arrow flips with its bubble",
  );
  assert.match(
    css,
    /\.dga-err\{[^}]*width:22px;height:22px/u,
    "error triggers are compact icons",
  );
  assert.match(
    css,
    /\.dga-err\.dga-branch-retry\{[^}]*height:22px;[^}]*margin:-2\.5px 0/u,
    "branch retry controls keep the second row compact",
  );
  assert.match(
    css,
    /\.dga-err:focus-visible[^}]*outline:2px/u,
    "error triggers keep a keyboard focus ring",
  );
  assert.doesNotMatch(
    css,
    /\.dga-banner\.is-error\{/u,
    "errors no longer render as full-width banners",
  );
  assert.doesNotMatch(
    css,
    /\.dga-link\{/u,
    "the old underlined retry link style is gone",
  );
  assert.match(
    css,
    /\.dga-params\{[^}]*display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/u,
    "the three parameter groups share the first row equally",
  );
  assert.match(
    css,
    /\.dga-segmented\{[^}]*width:100%/u,
    "each parameter group fills its third",
  );
  assert.match(
    css,
    /\.dga-seg\{[^}]*flex:1 1 0;[^}]*width:auto;height:24px/u,
    "options split each group equally while staying compact",
  );
  assert.match(
    css,
    /\.dga-seg\[aria-pressed="true"\]\{[^}]*background:color-mix\(in srgb,var\(--dsw-alias-label-primary,#15171b\) 14%,transparent\);color:var\(--dsw-alias-label-primary,#15171b\)/u,
    "selected options use a subtle tint instead of a solid inverted fill",
  );
  assert.doesNotMatch(
    css,
    /\.dga-seg\[aria-pressed="true"\]\{[^}]*var\(--dsw-alias-bg-base/u,
    "selection no longer flips to the page background",
  );
  assert.match(
    css,
    /\.dga-primary-row\{[^}]*display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/u,
    "branch info and the primary action share the second row equally",
  );
  assert.match(
    css,
    /\.dga-primary-row\.is-solo\{grid-template-columns:minmax\(0,1fr\)\}/u,
    "the branch strip spans the row when no primary action is shown",
  );
  assert.match(
    css,
    /\.dga-action\{[^}]*width:100%;min-width:0/u,
    "the primary action fills its half of the second row",
  );
  assert.match(
    css,
    /\.dga-btn--icon\{width:40px;min-width:40px;min-height:28px/u,
    "footer icon buttons are wider",
  );
  assert.match(
    css,
    /\.dga-embed\{[^}]*max-height:max\(180px,calc\(100dvh - 400px\)\);[^}]*overflow:clip/u,
    "the plugin is bounded inside the Session panel",
  );
  assert.match(
    css,
    /\.dga-body\{[^}]*flex:1 1 auto;[^}]*overflow-y:auto;overscroll-behavior:contain/u,
    "only the middle body scrolls",
  );
  assert.match(
    css,
    /\.dga-foot\{[^}]*flex:none/u,
    "bottom actions stay outside the scrolling body",
  );
  assert.match(
    css,
    /\.dga-textarea\{[^}]*min-height:36px;max-height:180px;field-sizing:content;[^}]*overflow-y:auto/u,
    "message textareas size to their content up to a maximum height",
  );
  assert.match(
    css,
    /@media\(pointer:coarse\)\{[\s\S]*\.dga-btn--icon\{width:48px;min-width:48px/u,
    "touch footer actions are wider too",
  );
  assert.match(
    css,
    /\.dga-seg\{height:32px\}/u,
    "touch options share the group width at a taller height",
  );
  assert.doesNotMatch(
    css,
    /\.dga-seg\{width:/u,
    "options stretch with their group at every pointer type",
  );
  assert.doesNotMatch(
    css,
    /\.dga-param-label\{/u,
    "visible group labels are gone",
  );
  assert.match(
    css,
    /\.dga-preview-count\{[^}]*font-size:11\.5px/u,
    "the preview batch count is a plain summary line",
  );
  assert.match(
    css,
    /\.dga-batch-index\{[^}]*font-size:12px;font-weight:650/u,
    "batch sequence numbers are plain text headings",
  );
  assert.doesNotMatch(
    css,
    /\.dga-batch-index\{[^}]*background:/u,
    "sequence numbers are not decorative badges",
  );
  assert.match(
    css,
    /\.dga-batch-head\{[^}]*display:flex;align-items:center;gap:6px/u,
    "sequence number and file toggle share one row",
  );
  assert.doesNotMatch(
    css,
    /\.dga-batch-title\{|\.dga-batch-count\{|\.dga-field-label\{|\.dga-files\{/u,
    "preview cards drop the old file-count, wrapper, and field-label decorations",
  );

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { action: "status", sessionId: "s1" });
  assert.equal(currentPanel.querySelector('[role="region"]'), null);
  assert.match(currentPanel.textContent, /正在读取分支信息…/u);
  assert.equal(
    namedButton("提交", currentPanel).disabled,
    true,
    "action waits for initial status",
  );
  assert.equal(
    currentPanel.querySelectorAll(".dga-hint").length,
    0,
    "idle descriptions are reduced away",
  );
  assert.equal(currentPanel.textContent.includes("先生成可编辑"), false);
  assert.equal(currentPanel.textContent.includes("不会写入会话记录"), false);
  const segments = [...currentPanel.querySelectorAll(".dga-seg")];
  assert.deepEqual(
    segments.map((button) => button.getAttribute("aria-label")),
    ["提交", "上传", "分批", "一批", "中文", "英文"],
  );
  assert.ok(
    segments.every(
      (button) =>
        button.textContent.trim() === "" &&
        button.querySelector("svg") !== null,
    ),
    "parameter buttons are icon-only",
  );
  assert.deepEqual([...currentPanel.querySelectorAll(".dga-param-label")], []);
  const paramGroups = [...currentPanel.querySelectorAll(".dga-segmented")];
  assert.deepEqual(
    paramGroups.map((group) => group.getAttribute("aria-label")),
    ["操作", "方式", "语言"],
  );
  assert.equal(currentPanel.querySelector(".dga-params").children.length, 3);
  assert.ok(
    paramGroups.every(
      (group) =>
        group.children.length === 2 &&
        [...group.children].every((button) =>
          button.classList.contains("dga-seg"),
        ),
    ),
    "the first row holds three equal groups of two options",
  );
  const initialRows = [...currentPanel.children].map((node) => node.className);
  assert.deepEqual(
    initialRows,
    ["dga-params", "dga-primary-row", "dga-body"],
    "parameter groups are the first row and branch/action controls are the second",
  );
  const initialPrimaryRow = currentPanel.querySelector(".dga-primary-row");
  assert.equal(initialPrimaryRow.classList.contains("is-solo"), false);
  assert.equal(initialPrimaryRow.children.length, 2);
  assert.equal(initialPrimaryRow.children[0].className, "dga-branchbar");
  assert.equal(
    initialPrimaryRow.children[1],
    namedButton("提交", currentPanel),
    "the submit button sits beside the branch strip",
  );
  assert.equal(
    initialPrimaryRow.children[1].classList.contains("dga-action"),
    true,
  );
  assert.equal(segments[0].getAttribute("title"), "操作：提交");
  assert.equal(segments[4].getAttribute("title"), "语言：中文");
  for (const label of ["操作", "方式", "语言"])
    assert.equal(
      currentPanel.textContent.includes(label),
      false,
      "group labels are not visible text",
    );
  assert.deepEqual(
    segments.map((button) => button.getAttribute("aria-pressed")),
    ["true", "false", "false", "true", "true", "false"],
  );

  await resolve(calls[0], STATUS_BODY());
  const branchbar = currentPanel.querySelector(".dga-branchbar");
  assert.equal(branchbar.querySelector(".dga-branch-name").textContent, "main");
  assert.equal(
    branchbar.querySelector(".dga-branch-files").textContent,
    "2 个改动",
  );
  assert.equal(
    branchbar.querySelector(".dga-branch-sub"),
    null,
    "branch info has no upstream, ahead, or HEAD subline",
  );
  for (const hidden of ["origin/main", "领先", "HEAD", "已同步"])
    assert.equal(branchbar.textContent.includes(hidden), false);
  assert.equal(namedButton("提交", currentPanel).disabled, false);

  for (const label of ["上传", "分批", "英文"])
    await click(segButton(label, currentPanel));
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-seg")].map((button) =>
      button.getAttribute("aria-pressed"),
    ),
    ["false", "true", "true", "false", "false", "true"],
  );
  assert.deepEqual(
    JSON.parse(doc.defaultView.localStorage.getItem(ui.api.PARAMS_STORAGE_KEY)),
    { mode: "upload", grouping: "batch", language: "en" },
    "parameter changes are written to the page-local preference storage",
  );
  assert.equal(namedButton("提交并上传", currentPanel) !== undefined, true);
  await click(namedButton("提交并上传", currentPanel));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, {
    action: "generate",
    sessionId: "s1",
    mode: "upload",
    grouping: "batch",
    language: "en",
  });
  const loadingStatus = currentPanel.querySelector('[role="status"]');
  assert.ok(loadingStatus);
  assert.equal(loadingStatus.textContent.trim(), "正在规划分批提交…");
  assert.equal(
    currentPanel.textContent.includes("使用当前会话模型"),
    false,
    "loading hint text is removed",
  );
  assert.ok(
    [...currentPanel.querySelectorAll(".dga-seg")].every(
      (button) => button.disabled,
    ),
  );
  assert.equal(
    currentPanel
      .querySelector(".dga-primary-row")
      .classList.contains("is-solo"),
    true,
    "the branch strip takes the full second row while busy",
  );
  assert.equal(
    currentPanel.querySelector(".dga-primary-row .dga-action"),
    null,
    "the idle submit button is not shown during generation",
  );
  assert.equal(currentPanel.querySelector("footer"), null);

  await resolve(calls[1], makeBatchPlan());
  assert.equal(calls.length, 3);
  assert.equal(calls[2].body.action, "status");
  await resolve(calls[2], STATUS_BODY({ fileCount: 3 }));
  assert.equal(currentPanel.querySelectorAll(".dga-batch").length, 2);
  const previewCount = currentPanel.querySelector(".dga-preview-count");
  assert.equal(
    currentPanel.querySelector(".dga-body").firstElementChild,
    previewCount,
    "the preview batch count is at the top of the confirmation body",
  );
  assert.equal(previewCount.textContent, "共 2 批");
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-batch-index")].map(
      (node) => node.textContent,
    ),
    ["1", "2"],
    "batch titles become plain sequence numbers",
  );
  assert.equal(currentPanel.querySelector(".dga-batch-title"), null);
  assert.equal(currentPanel.querySelectorAll(".dga-batch-head").length, 2);
  assert.equal(
    currentPanel.querySelector(".dga-batch-count"),
    null,
    "per-card file counts are removed",
  );
  const batchHeads = [...currentPanel.querySelectorAll(".dga-batch-head")];
  assert.ok(
    batchHeads.every(
      (head) =>
        head.children.length === 2 &&
        head.children[0].classList.contains("dga-batch-index") &&
        head.children[1].classList.contains("dga-files-toggle"),
    ),
    "each file toggle sits on the same row directly after its sequence number",
  );
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-files-toggle")].map((node) =>
      node.textContent.trim(),
    ),
    ["1个文件", "2个文件"],
    "the file toggle label is the compact N个文件 count",
  );
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-filelist")].map((node) =>
      [...node.children].map((item) => item.textContent),
    ),
    [["alpha.txt"], ["beta.txt", "notes.txt"]],
  );
  assert.equal(
    doc.activeElement === currentPanel.querySelector("textarea"),
    true,
    "ready preview focuses the first editable message",
  );
  const firstFilesToggle = currentPanel.querySelector(".dga-files-toggle");
  assert.equal(firstFilesToggle.getAttribute("aria-expanded"), "true");
  await click(firstFilesToggle);
  assert.equal(firstFilesToggle.getAttribute("aria-expanded"), "false");
  assert.equal(currentPanel.querySelectorAll(".dga-filelist").length, 1);
  await click(firstFilesToggle);
  assert.equal(currentPanel.querySelectorAll(".dga-filelist").length, 2);
  let textareas = [...currentPanel.querySelectorAll("textarea")];
  assert.deepEqual(
    textareas.map((textarea) => textarea.value),
    ["feat: first batch", "feat: second batch"],
  );
  assert.deepEqual(
    textareas.map((textarea) => textarea.getAttribute("aria-label")),
    ["第 1 批", "第 2 批"],
  );
  for (const batch of currentPanel.querySelectorAll(".dga-batch")) {
    assert.equal(
      batch.querySelector(".dga-field-label"),
      null,
      "the visible commit-message label is removed",
    );
    assert.equal(
      batch.textContent.includes("提交信息"),
      false,
      "the confirmation card contains no 提交信息 label",
    );
    assert.equal(
      (batch.textContent.match(/\d+个文件/gu) ?? []).length,
      1,
      "the batch head shows the file count exactly once",
    );
  }
  assert.deepEqual(footerLabels(currentPanel), ["重新生成", "取消", "确认"]);
  assert.ok(
    buttons(currentPanel.querySelector("footer")).every(
      (button) =>
        button.textContent.trim() === "" &&
        button.querySelector("svg") !== null,
    ),
    "footer actions are icon-only",
  );
  assert.equal(
    currentPanel.querySelector(".dga-primary-row").children.length,
    1,
    "preview keeps only the full-width branch strip in the second row",
  );

  await edit(
    textareas[0],
    "feat: manually edited first batch\n\n- keep my details",
  );
  const bodyNode = currentPanel.querySelector(".dga-body");
  bodyNode.scrollTop = 120;
  const callsBeforeRegenerate = calls.length;
  await click(ariaButton("重新生成", currentPanel));
  assert.equal(
    calls.length,
    callsBeforeRegenerate,
    "first dirty regenerate click warns instead of requesting",
  );
  assert.match(currentPanel.textContent, /再次点击将覆盖你的修改。/u);
  assert.equal(
    bodyNode.scrollTop,
    120,
    "the inline warning keeps the reader scroll position",
  );
  await click(ariaButton("重新生成", currentPanel));
  assert.equal(calls.length, callsBeforeRegenerate + 1);
  assert.deepEqual(calls.at(-1).body, {
    action: "generate",
    sessionId: "s1",
    mode: "upload",
    grouping: "batch",
    language: "en",
  });
  assert.equal(
    currentPanel.querySelector('[role="status"]').textContent.trim(),
    "正在重新生成提交信息…",
  );
  await resolve(
    calls.at(-1),
    makeBatchPlan({
      batches: [
        {
          id: "b1",
          files: ["alpha.txt"],
          fileCount: 1,
          message: "refactor: regenerated first",
        },
        {
          id: "b2",
          files: ["beta.txt", "notes.txt"],
          fileCount: 2,
          message: "docs: regenerated second",
        },
      ],
    }),
  );
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 3 }));
  textareas = [...currentPanel.querySelectorAll("textarea")];
  assert.deepEqual(
    textareas.map((textarea) => textarea.value),
    ["refactor: regenerated first", "docs: regenerated second"],
  );
  assert.equal(
    currentPanel.querySelector(".dga-preview-count").textContent,
    "共 2 批",
  );
  assert.equal(
    bodyNode.scrollTop,
    0,
    "the refreshed preview scrolls back to its first batch",
  );
  assert.doesNotMatch(currentPanel.textContent, /再次点击将覆盖/u);
  await edit(textareas[1], "docs: edited second batch");

  bodyNode.scrollTop = 160;
  await click(ariaButton("确认", currentPanel));
  assert.equal(
    bodyNode.scrollTop,
    0,
    "entering execution resets the scrolling confirmation body",
  );
  const executeCall = calls.at(-1);
  assert.deepEqual(executeCall.body, {
    action: "execute",
    sessionId: "s1",
    mode: "upload",
    branch: "main",
    fingerprints: {},
    batches: [
      {
        id: "b1",
        files: ["alpha.txt"],
        message: "refactor: regenerated first",
      },
      {
        id: "b2",
        files: ["beta.txt", "notes.txt"],
        message: "docs: edited second batch",
      },
    ],
  });
  assert.equal(
    currentPanel
      .querySelector('[role="status"]')
      .textContent.includes("正在提交并上传当前分支…"),
    true,
  );
  const confirmBusy = ariaButton("确认", currentPanel);
  assert.equal(confirmBusy.disabled, true);
  assert.equal(confirmBusy.getAttribute("aria-busy"), "true");

  await resolve(executeCall, {
    ok: true,
    outcome: {
      mode: "upload",
      branch: "main",
      error: null,
      push: {
        pushed: true,
        newUpstream: false,
        remote: "origin",
        branch: "main",
        upstream: "origin/main",
        commits: 2,
      },
      commits: [
        {
          id: "b1",
          hash: "aaa1111",
          branch: "main",
          files: 1,
          message: "refactor: regenerated first",
        },
        {
          id: "b2",
          hash: "bbb2222",
          branch: "main",
          files: 2,
          message: "docs: edited second batch",
        },
      ],
    },
  });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, ahead: 0 }));
  assert.equal(currentPanel.querySelectorAll("textarea").length, 0);
  assert.equal(
    currentPanel.querySelector(".dga-result-title").textContent,
    "提交并上传完成",
  );
  assert.match(
    currentPanel.querySelector(".dga-result-desc").textContent,
    /已上传至 origin\/main/u,
  );
  assert.equal(currentPanel.querySelectorAll(".dga-commit-card").length, 2);
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /aaa1111/u,
  );
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /bbb2222/u,
  );
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /docs: edited second batch/u,
  );
  assert.equal(
    doc.activeElement === currentPanel.querySelector(".dga-result-title"),
    true,
    "result focuses its heading for keyboard and screen readers",
  );
  assert.deepEqual(footerLabels(currentPanel), ["完成"]);
  assert.ok(
    buttons(currentPanel.querySelector("footer")).every(
      (button) =>
        button.textContent.trim() === "" &&
        button.querySelector("svg") !== null,
    ),
  );
  assert.match(
    currentPanel.querySelector(".dga-branchbar").textContent,
    /0 个改动/u,
  );
  assert.equal(
    currentPanel.querySelector(".dga-branchbar").textContent.includes("已同步"),
    false,
  );

  await click(ariaButton("完成", currentPanel));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, ahead: 0 }));
  assert.equal(
    namedButton("上传", currentPanel).disabled,
    false,
    "parameters persist and the clean tree now offers direct push",
  );
  assert.equal(controller.getSnapshot().states.s1.open, true);
  const idleAgainRow = currentPanel.querySelector(".dga-primary-row");
  assert.equal(idleAgainRow.classList.contains("is-solo"), false);
  assert.equal(
    idleAgainRow.children[1],
    namedButton("上传", currentPanel),
    "finishing returns the primary action beside branch info",
  );
});

test("DOM flow: clean upload shows compact direct-push notice without textareas or regenerate; upload failure is available through its tooltip", async (t) => {
  const ui = await setup(t);
  const {
    panel,
    buttons,
    namedButton,
    ariaButton,
    segButton,
    footerLabels,
    click,
    tipFor,
    resolve,
    calls,
    controller,
    doc,
  } = ui;
  await resolve(
    calls[0],
    STATUS_BODY({ fileCount: 0, upstream: null, ahead: null, head: "abc1234" }),
  );
  let currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-branchbar").textContent.trim(),
    "main0 个改动",
  );
  await click(segButton("上传", currentPanel));
  const primary = namedButton("上传", currentPanel);
  assert.ok(primary);
  assert.equal(currentPanel.querySelector(".dga-hint"), null);

  await click(primary);
  assert.deepEqual(calls.at(-1).body, {
    action: "generate",
    sessionId: "s1",
    mode: "upload",
    grouping: "single",
    language: "zh",
  });
  await resolve(
    calls.at(-1),
    makePlan({
      mode: "upload",
      fileCount: 0,
      model: null,
      provider: null,
      noChanges: true,
      batches: [],
    }),
  );
  await resolve(
    calls.at(-1),
    STATUS_BODY({ fileCount: 0, upstream: null, ahead: null, head: "abc1234" }),
  );
  currentPanel = panel();
  assert.match(currentPanel.textContent, /无待提交更改；确认后上传当前分支。/u);
  assert.equal(currentPanel.querySelectorAll("textarea").length, 0);
  assert.equal(
    currentPanel.querySelector(".dga-preview-count"),
    null,
    "an empty clean-upload plan has no batch count",
  );
  assert.equal(currentPanel.querySelector(".dga-batches"), null);
  assert.deepEqual(footerLabels(currentPanel), ["取消", "确认"]);
  assert.ok(
    buttons(currentPanel.querySelector("footer")).every(
      (button) =>
        button.textContent.trim() === "" &&
        button.querySelector("svg") !== null,
    ),
  );

  await click(ariaButton("确认", currentPanel));
  assert.deepEqual(calls.at(-1).body, {
    action: "execute",
    sessionId: "s1",
    mode: "upload",
    branch: "main",
    fingerprints: {},
    batches: [],
  });
  assert.equal(
    currentPanel.querySelector('[role="status"]').textContent.trim(),
    "正在上传当前分支…",
  );
  await resolve(calls.at(-1), {
    ok: true,
    outcome: {
      mode: "upload",
      branch: "main",
      commits: [],
      push: null,
      error: { stage: "push", code: "no_remote", message: "" },
    },
  });
  await resolve(
    calls.at(-1),
    STATUS_BODY({ fileCount: 0, upstream: null, ahead: null }),
  );
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-result-title").textContent,
    "上传失败",
  );
  assert.equal(
    currentPanel.querySelector(".dga-banner.is-error"),
    null,
    "upload failures do not render an inline error banner",
  );
  assert.match(
    currentPanel.querySelector(".dga-result-desc").textContent,
    /可重试上传/u,
  );
  assert.equal(currentPanel.querySelectorAll(".dga-commit-card").length, 0);
  assert.deepEqual(footerLabels(currentPanel), ["完成"]);
  const failedGlyph = currentPanel.querySelector(".dga-result-glyph.dga-err");
  assert.ok(
    failedGlyph,
    "the failed result glyph is the error tooltip trigger",
  );
  assert.equal(failedGlyph.getAttribute("aria-label"), "查看错误详情");
  assert.equal(
    tipFor(failedGlyph),
    null,
    "the error bubble is closed until hover or focus",
  );
  await click(failedGlyph);
  const failureTip = tipFor(failedGlyph);
  assert.ok(failureTip, "activating the error icon opens its tooltip");
  assert.equal(failureTip.getAttribute("role"), "tooltip");
  assert.equal(
    failureTip.parentElement,
    doc.body,
    "the tooltip portals to the body instead of stretching the panel",
  );
  assert.match(
    failureTip.querySelector(".dga-tip-message").textContent,
    /当前仓库没有配置远程仓库/u,
  );
  assert.equal(failureTip.querySelector(".dga-tip-hint"), null);
  assert.equal(currentPanel.querySelector(".dga-banner.is-error"), null);
  assert.ok(controller.getSnapshot().states.s1);
});

test("DOM flow: partial commit failure exposes its batch number in a tooltip and retry succeeds with the edited message", async (t) => {
  const ui = await setup(t);
  const {
    panel,
    buttons,
    namedButton,
    ariaButton,
    footerLabels,
    click,
    hover,
    unhover,
    tipFor,
    resolve,
    calls,
    edit,
    controller,
  } = ui;
  await resolve(calls[0], STATUS_BODY());
  let currentPanel = panel();
  await click(namedButton("提交", currentPanel));
  await resolve(calls.at(-1), makePlan());
  await resolve(calls.at(-1), STATUS_BODY());
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-preview-count").textContent,
    "共 1 批",
  );
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-batch-index")].map(
      (node) => node.textContent,
    ),
    ["1"],
  );
  assert.deepEqual(
    [...currentPanel.querySelectorAll(".dga-batch-head")].map((head) =>
      [...head.children].map((node) => node.textContent.trim()),
    ),
    [["1", "2个文件"]],
    "single-batch preview keeps the sequence and file count on one row",
  );
  assert.equal(
    currentPanel.querySelector(".dga-batch").textContent.includes("提交信息"),
    false,
  );
  assert.equal(
    currentPanel.querySelector("textarea").getAttribute("aria-label"),
    "提交文案",
  );

  const textarea = currentPanel.querySelector("textarea");
  await edit(
    textarea,
    "fix: keep this edited message\n\n- after hook rejection",
  );
  await click(ariaButton("确认", currentPanel));
  const failed = {
    mode: "commit",
    branch: "main",
    commits: [],
    push: null,
    error: {
      stage: "commit",
      batchId: "b1",
      code: "commit_failed",
      message: "pre-commit rejected fail.txt",
    },
  };
  await resolve(calls.at(-1), { ok: true, outcome: failed });
  await resolve(calls.at(-1), STATUS_BODY());
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-banner.is-error"),
    null,
    "partial commit failures move off the inline layout",
  );
  assert.equal(
    currentPanel.querySelector(".dga-preview-count").textContent,
    "共 1 批",
    "the summary counts the batches still awaiting confirmation",
  );
  assert.equal(currentPanel.querySelector(".dga-batch-index").textContent, "1");
  const partialErrors = currentPanel.querySelector(".dga-errors");
  assert.ok(partialErrors);
  assert.equal(partialErrors.querySelectorAll(".dga-err").length, 1);
  const partialError = partialErrors.querySelector(".dga-err");
  assert.equal(partialError.getAttribute("aria-label"), "查看错误详情");
  assert.equal(partialError.getAttribute("aria-describedby"), null);
  await hover(partialError);
  const partialTip = tipFor(partialError);
  assert.ok(partialTip, "hovering the error icon reveals the failure reason");
  assert.equal(
    partialTip.querySelector(".dga-tip-message").textContent,
    "第 1 批提交失败：提交失败：pre-commit rejected fail.txt",
  );
  assert.equal(partialError.getAttribute("data-open"), "true");
  await unhover(partialError);
  assert.equal(
    tipFor(partialError),
    null,
    "leaving the icon dismisses the tooltip",
  );
  assert.equal(partialError.getAttribute("data-open"), null);
  assert.equal(
    currentPanel.querySelector("textarea").value,
    "fix: keep this edited message\n\n- after hook rejection",
  );
  assert.deepEqual(footerLabels(currentPanel), ["重新生成", "取消", "确认"]);
  assert.deepEqual(
    buttons(currentPanel.querySelector("footer")).map(
      (button) => button.disabled,
    ),
    [false, false, false],
  );
  assert.ok(
    buttons(currentPanel.querySelector("footer")).every(
      (button) =>
        button.textContent.trim() === "" &&
        button.querySelector("svg") !== null,
    ),
  );
  assert.equal(currentPanel.querySelectorAll(".dga-commit-card").length, 0);

  await click(ariaButton("确认", currentPanel));
  const retry = calls.at(-1);
  assert.equal(
    retry.body.batches[0].message,
    "fix: keep this edited message\n\n- after hook rejection",
  );
  await resolve(retry, {
    ok: true,
    outcome: {
      mode: "commit",
      branch: "main",
      push: null,
      error: null,
      commits: [
        {
          id: "b1",
          hash: "ccc3333",
          branch: "main",
          files: 2,
          message: "fix: keep this edited message\n\n- after hook rejection",
        },
      ],
    },
  });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0 }));
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-result-title").textContent,
    "已完成本地提交",
  );
  assert.match(
    currentPanel.querySelector(".dga-result-desc").textContent,
    /共 1 个提交仅在本地，尚未上传/u,
  );
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /ccc3333/u,
  );
  assert.equal(currentPanel.querySelector(".dga-banner.is-error"), null);
  assert.equal(
    currentPanel.querySelector(".dga-err"),
    null,
    "a successful result removes the error trigger",
  );
  assert.equal(controller.getSnapshot().states.s1.phase, "result");
  await click(ariaButton("完成", currentPanel));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0 }));
});

test("DOM flow: upload push failure after local commits still shows every commit info; Escape is left to the host panel", async (t) => {
  const ui = await setup(t);
  const {
    panel,
    namedButton,
    ariaButton,
    segButton,
    click,
    focus,
    tipFor,
    resolve,
    calls,
    controller,
    dom,
    React,
    doc,
  } = ui;
  await resolve(calls[0], STATUS_BODY());
  let currentPanel = panel();
  await click(segButton("上传", currentPanel));
  await click(segButton("分批", currentPanel));
  await click(namedButton("提交并上传", currentPanel));
  await resolve(calls.at(-1), makeBatchPlan());
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 3 }));
  currentPanel = panel();

  const textarea = currentPanel.querySelector("textarea");
  textarea.focus();
  await React.act(async () => {
    textarea.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.ok(panel(), "the embedded section does not close itself on Escape");
  assert.equal(doc.activeElement, textarea);

  await click(ariaButton("确认", currentPanel));
  const commits = [
    {
      id: "b1",
      hash: "ddd4444",
      branch: "main",
      files: 1,
      message: "feat: first batch",
    },
    {
      id: "b2",
      hash: "eee5555",
      branch: "main",
      files: 2,
      message: "feat: second batch",
    },
  ];
  await resolve(calls.at(-1), {
    ok: true,
    outcome: {
      mode: "upload",
      branch: "main",
      commits,
      push: null,
      error: { stage: "push", code: "no_remote", message: "" },
    },
  });
  await resolve(
    calls.at(-1),
    STATUS_BODY({ fileCount: 0, upstream: null, ahead: null }),
  );
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-result-title").textContent,
    "提交完成，上传失败",
  );
  assert.equal(currentPanel.querySelector(".dga-banner.is-error"), null);
  const pushGlyph = currentPanel.querySelector(".dga-result-glyph.dga-err");
  assert.ok(pushGlyph, "push failure is attached to the result glyph");
  assert.equal(pushGlyph.getAttribute("aria-describedby"), null);
  await focus(pushGlyph);
  assert.match(
    tipFor(pushGlyph).querySelector(".dga-tip-message").textContent,
    /当前仓库没有配置远程仓库/u,
  );
  assert.match(tipFor(pushGlyph).textContent, /当前仓库没有配置远程仓库/u);
  assert.equal(currentPanel.querySelectorAll(".dga-commit-card").length, 2);
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /ddd4444/u,
  );
  assert.match(
    currentPanel.querySelector(".dga-commit-list").textContent,
    /eee5555/u,
  );
  assert.match(
    currentPanel.querySelector(".dga-result-desc").textContent,
    /本地提交已完成；关闭后重试上传/u,
  );
  assert.equal(controller.getSnapshot().states.s1.phase, "result");
});

test("DOM errors: status failures stay compact, expose the full message in a hover/focus tooltip, and retry in place", async (t) => {
  const ui = await setup(t);
  const {
    panel,
    namedButton,
    calls,
    resolve,
    controller,
    doc,
    focus,
    hover,
    unhover,
    click,
    tipFor,
    React,
    dom,
  } = ui;
  let currentPanel = panel();

  await resolve(calls[0], {
    ok: false,
    error: { code: "session_not_found", message: "" },
  });
  currentPanel = panel();
  let branchbar = currentPanel.querySelector(".dga-branchbar");
  let retryButton = branchbar.querySelector(".dga-err.dga-branch-retry");
  assert.ok(
    retryButton,
    "the initial status failure uses the compact alert/retry control",
  );
  assert.equal(retryButton.textContent.trim(), "重试");
  assert.equal(retryButton.querySelector("svg") !== null, true);
  assert.equal(retryButton.getAttribute("aria-label"), "重试读取分支信息");
  assert.equal(
    retryButton.getAttribute("aria-describedby"),
    null,
    "the tooltip starts closed",
  );
  assert.equal(
    branchbar.querySelector(".dga-link"),
    null,
    "no underlined inline error link remains",
  );
  assert.equal(
    currentPanel.querySelector(".dga-banner"),
    null,
    "no inline error banner is rendered",
  );
  assert.equal(currentPanel.querySelector('[role="tooltip"]'), null);
  assert.equal(
    currentPanel.querySelector('.dga-sr[role="alert"]').textContent,
    "找不到当前会话，请切换到该会话后重试",
    "screen readers still receive the failure",
  );
  assert.equal(branchbar.querySelector(".dga-branch-name"), null);
  assert.equal(
    namedButton("提交", currentPanel).disabled,
    false,
    "a status read failure does not block retrying or starting an action",
  );

  await hover(retryButton);
  let tip = tipFor(retryButton);
  assert.ok(tip, "hover opens the error tooltip");
  assert.equal(tip.getAttribute("role"), "tooltip");
  assert.equal(
    tip.parentElement,
    doc.body,
    "the bubble is portalled outside the narrow branch strip",
  );
  assert.equal(
    tip.querySelector(".dga-tip-message").textContent,
    "找不到当前会话，请切换到该会话后重试",
  );
  assert.equal(tip.querySelector(".dga-tip-hint").textContent, "点击重试");
  assert.match(tip.style.left, /^\d+px$/u);
  assert.match(tip.style.top, /^\d+px$/u);
  assert.equal(retryButton.getAttribute("data-open"), "true");
  assert.equal(calls.length, 1, "merely revealing the error does not retry");

  await unhover(retryButton);
  assert.equal(
    tipFor(retryButton),
    null,
    "leaving the control dismisses the bubble",
  );
  await focus(retryButton);
  assert.ok(tipFor(retryButton), "keyboard focus also opens the error tooltip");
  assert.equal(calls.length, 1);
  await React.act(async () => {
    retryButton.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(tipFor(retryButton), null, "Escape closes only the tooltip");
  assert.equal(calls.length, 1);

  await click(retryButton);
  assert.equal(
    calls.length,
    2,
    "activating the alert/retry control retries the status read",
  );
  assert.deepEqual(calls[1].body, { action: "status", sessionId: "s1" });
  currentPanel = panel();
  assert.match(
    currentPanel.querySelector(".dga-branch-loading").textContent,
    /正在读取分支信息…/u,
  );
  assert.equal(currentPanel.querySelector(".dga-err"), null);
  await resolve(
    calls[1],
    STATUS_BODY({ branch: "feature/relayout", fileCount: 5 }),
  );
  currentPanel = panel();
  branchbar = currentPanel.querySelector(".dga-branchbar");
  assert.equal(
    branchbar.querySelector(".dga-branch-name").textContent,
    "feature/relayout",
  );
  assert.equal(
    branchbar.querySelector(".dga-branch-files").textContent,
    "5 个改动",
  );
  assert.equal(branchbar.querySelector(".dga-err"), null);

  await React.act(async () => {
    void controller.refreshStatus("s1");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(calls.at(-1).body, { action: "status", sessionId: "s1" });
  await resolve(calls.at(-1), {
    ok: false,
    error: { code: "network", message: "" },
  });
  currentPanel = panel();
  branchbar = currentPanel.querySelector(".dga-branchbar");
  assert.equal(
    branchbar.querySelector(".dga-branch-name").textContent,
    "feature/relayout",
    "cached branch information stays visible",
  );
  assert.equal(
    branchbar.querySelector(".dga-branch-files").textContent,
    "5 个改动",
    "the changed count stays visible beside the refresh error",
  );
  assert.equal(
    branchbar.querySelector(".dga-branch-glyph"),
    null,
    "the error icon takes the glyph slot instead of adding another line",
  );
  retryButton = branchbar.querySelector(".dga-err.dga-branch-retry");
  assert.ok(retryButton);
  assert.equal(
    retryButton.textContent.trim(),
    "",
    "with cached information the retry control is icon-only",
  );
  assert.equal(currentPanel.querySelector(".dga-banner"), null);
  assert.equal(
    currentPanel.querySelector('.dga-sr[role="alert"]').textContent,
    "无法连接插件服务，请确认插件已启用并刷新页面后重试",
  );
  await focus(retryButton);
  tip = tipFor(retryButton);
  assert.equal(
    tip.querySelector(".dga-tip-message").textContent,
    "无法连接插件服务，请确认插件已启用并刷新页面后重试",
  );
  assert.equal(tip.querySelector(".dga-tip-hint").textContent, "点击重试");
  assert.equal(calls.length, 3);
  await click(retryButton);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[3].body, { action: "status", sessionId: "s1" });
  await resolve(
    calls[3],
    STATUS_BODY({ branch: "feature/relayout", fileCount: 5 }),
  );
  currentPanel = panel();
  branchbar = currentPanel.querySelector(".dga-branchbar");
  assert.equal(branchbar.querySelector(".dga-err"), null);
  assert.ok(
    branchbar.querySelector(".dga-branch-glyph"),
    "retrying restores the branch glyph",
  );
});

test("DOM errors: generation and preview failures render icon-only tooltips without hiding drafts or later actions", async (t) => {
  const ui = await setup(t);
  const {
    panel,
    namedButton,
    ariaButton,
    calls,
    resolve,
    controller,
    doc,
    hover,
    unhover,
    click,
    tipFor,
  } = ui;
  await resolve(calls[0], STATUS_BODY());
  let currentPanel = panel();

  await click(namedButton("提交", currentPanel));
  await resolve(calls.at(-1), {
    ok: false,
    error: {
      code: "llm_failed",
      message: "HTTP 502 Bad Gateway from provider gateway",
    },
  });
  currentPanel = panel();
  assert.equal(controller.getSnapshot().states.s1.phase, "idle");
  assert.equal(currentPanel.querySelector(".dga-banner.is-error"), null);
  let errorRow = currentPanel.querySelector(".dga-body > .dga-errors");
  assert.ok(errorRow, "idle generation failures keep only a compact error row");
  let errorButton = errorRow.querySelector(".dga-err");
  assert.equal(errorRow.querySelectorAll(".dga-err").length, 1);
  assert.equal(
    errorButton.textContent.trim(),
    "",
    "the retryable primary action stays the only large button",
  );
  assert.equal(errorButton.querySelector("svg") !== null, true);
  assert.equal(errorButton.getAttribute("aria-label"), "查看错误详情");
  assert.equal(errorButton.getAttribute("aria-describedby"), null);
  assert.equal(tipFor(errorButton), null);
  assert.equal(doc.querySelectorAll('[role="tooltip"]').length, 0);
  assert.equal(
    namedButton("提交", currentPanel).disabled,
    false,
    "the primary action can immediately try again",
  );

  await hover(errorButton);
  let tip = tipFor(errorButton);
  assert.ok(tip);
  assert.equal(
    tip.querySelector(".dga-tip-message").textContent,
    "生成提交文案失败：HTTP 502 Bad Gateway from provider gateway",
  );
  assert.equal(tip.querySelector(".dga-tip-hint"), null);
  assert.equal(tip.parentElement, doc.body);
  assert.equal(doc.querySelectorAll('[role="tooltip"]').length, 1);
  await unhover(errorButton);
  assert.equal(tipFor(errorButton), null);
  assert.equal(doc.querySelectorAll('[role="tooltip"]').length, 0);

  await click(namedButton("提交", currentPanel));
  const generated = calls.at(-1);
  assert.equal(generated.body.action, "generate");
  await resolve(
    generated,
    makeBatchPlan({ mode: "commit", grouping: "batch", language: "zh" }),
  );
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 3 }));
  currentPanel = panel();
  assert.equal(
    currentPanel.querySelector(".dga-err"),
    null,
    "a successful preview clears the old error trigger",
  );
  const textareas = [...currentPanel.querySelectorAll("textarea")];
  assert.deepEqual(
    textareas.map((textarea) => textarea.value),
    ["feat: first batch", "feat: second batch"],
  );

  await click(ariaButton("重新生成", currentPanel));
  const regenerate = calls.at(-1);
  assert.equal(regenerate.body.action, "generate");
  await resolve(regenerate, {
    ok: false,
    error: { code: "empty_generation", message: "" },
  });
  currentPanel = panel();
  assert.equal(currentPanel.querySelector(".dga-banner.is-error"), null);
  errorRow = currentPanel.querySelector(".dga-errors");
  assert.ok(
    errorRow,
    "a regenerate failure keeps the previous draft and attaches only a tooltip trigger",
  );
  errorButton = errorRow.querySelector(".dga-err");
  assert.equal(errorButton.getAttribute("aria-label"), "查看错误详情");
  assert.deepEqual(
    [...currentPanel.querySelectorAll("textarea")].map(
      (textarea) => textarea.value,
    ),
    ["feat: first batch", "feat: second batch"],
  );
  assert.deepEqual(
    [...currentPanel.querySelector("footer").querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label"),
    ),
    ["重新生成", "取消", "确认"],
  );
  assert.equal(
    doc.activeElement,
    currentPanel.querySelector("textarea"),
    "the first editable draft remains focused after an error",
  );
  assert.equal(
    tipFor(errorButton),
    null,
    "the failure does not obscure the draft with an open bubble",
  );
  await hover(errorButton);
  tip = tipFor(errorButton);
  assert.equal(
    tip.querySelector(".dga-tip-message").textContent,
    "模型没有返回可用的提交文案，请重试",
  );
  assert.equal(tip.querySelector(".dga-tip-hint"), null);
  await unhover(errorButton);
  await click(ariaButton("取消", currentPanel));
  currentPanel = panel();
  assert.equal(controller.getSnapshot().states.s1.phase, "idle");
  assert.equal(currentPanel.querySelector(".dga-err"), null);
  assert.equal(currentPanel.querySelector('.dga-sr[role="alert"]'), null);
});
