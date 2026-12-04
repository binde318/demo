import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { act, createElement, StrictMode } from "react";
import { MsalContext } from "@azure/msal-react";
import assert from "node:assert/strict";
import { createFixtureApi } from "./fixtures.mjs";
const frontend = fileURLToPath(new URL("../", import.meta.url));
let components;
export async function prepare() {
  const outfile = path.join(
    frontend,
    `node_modules/.cache/memo-workspace-tests/app-${process.pid}.mjs`,
  );
  await build({
    entryPoints: [path.join(frontend, "src/App.jsx")],
    outfile,
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    jsx: "automatic",
    define: { "import.meta.env": "{}" },
    plugins: [
      {
        name: "test-boundaries",
        setup(b) {
          b.onLoad(
            { filter: /src[/\\]App\.jsx$/ },
            async ({ path: source }) => ({
              contents:
                (await fs.readFile(source, "utf8")) +
                "\nexport { AppContent, attentionMemos, attentionPriority, deadline, approvedThisMonth, workflowHidden };",
              loader: "jsx",
              resolveDir: path.dirname(source),
            }),
          );
          b.onResolve({ filter: /^pdfjs-dist$/ }, () => ({
            path: "pdf",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /\?url$/ }, () => ({
            path: "worker",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /^xlsx$/ }, () => ({
            path: "xlsx",
            namespace: "fixture",
          }));
          b.onLoad(
            { filter: /.*/, namespace: "fixture" },
            ({ path: name }) => ({
              contents:
                name === "pdf"
                  ? "export const GlobalWorkerOptions={}; export const getDocument=()=>({promise:Promise.resolve({numPages:2,getPage:async()=>({getViewport:()=>({width:1000,height:1414}),render:()=>({promise:Promise.resolve()})})}),destroy:()=>Promise.resolve()});"
                  : name === "xlsx"
                    ? "export const utils={aoa_to_sheet:rows=>rows,book_new:()=>({}),book_append_sheet:(book,sheet,name)=>{book[name]=sheet}}; export const writeFile=book=>{globalThis.__exportBook=book};"
                    : 'export default "test-worker.mjs";',
            }),
          );
        },
      },
    ],
  });
  return outfile;
}
const outfile = await prepare();
export async function mount({
  path: pathname = "/",
  role = "secretariat",
  api = createFixtureApi(),
  strict = false,
  signIn = false,
} = {}) {
  api.state.role = role;
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="root"></div></body></html>',
    { url: "http://127.0.0.1:3002" + pathname, pretendToBeVisual: true },
  );
  for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLTextAreaElement",
    "MutationObserver",
    "localStorage",
    "sessionStorage",
  ])
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
    });
  const mediaListeners = new Set(),
    media = {
      matches: false,
      addEventListener: (_, fn) => mediaListeners.add(fn),
      removeEventListener: (_, fn) => mediaListeners.delete(fn),
    };
  window.NOVA_MEMO_CONFIG = { demoMode: true };
  window.matchMedia = () => media;
  window.scrollTo = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
  dom.window.HTMLCanvasElement.prototype.getContext = () => ({
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fillRect() {},
  });
  dom.window.HTMLCanvasElement.prototype.setPointerCapture = () => {};
  dom.window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 1000,
    height: 1414,
  });
  window.open = () => ({
    closed: false,
    opener: null,
    location: { replace() {} },
    close() {
      this.closed = true;
    },
  });
  const anchorClick = dom.window.HTMLAnchorElement.prototype.click;
  dom.window.HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download")) return;
    return anchorClick.call(this);
  };
  globalThis.fetch = api.fetch;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  components ||= await import(pathToFileURL(outfile));
  const root = createRoot(document.getElementById("root"));
  const props = {
    account: {
      name: role === "originator" ? "Example Owner" : "Example Reviewer",
      username:
        role === "originator" ? "owner@example.test" : "reviewer@example.test",
    },
    roles: role === "secretariat" ? ["MEMO_SECRETARIAT"] : ["MEMO_ORIGINATOR"],
    department: "Information Technology",
    token: null,
    logout: () => {},
    onSessionExpired: () => {},
  };
  await act(async () => {
    if (signIn) {
      let account = null;
      const instance = {
        getActiveAccount: () => account,
        loginRedirect: async () => {
          account = props.account;
          renderSession();
        },
        acquireTokenSilent: async () => ({ accessToken: "fixture-access-token" }),
      };
      const renderSession = () => root.render(createElement(MsalContext.Provider, {
        value: { instance, accounts: account ? [account] : [], inProgress: "none" },
      }, createElement(components.default)));
      renderSession();
      return;
    }
    const content = createElement(components.AppContent, props);
    root.render(strict ? createElement(StrictMode, {}, content) : content);
  });
  await settle();
  return {
    api,
    dom,
    root,
    media,
    mediaListeners,
    async close() {
      await act(async () => root.unmount());
      dom.window.close();
    },
  };
}
export async function settle() {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
}
export const buttons = (name, base = document) =>
  [...base.querySelectorAll("button")].filter(
    (button) => button.textContent.trim() === name,
  );
export const button = (name, base = document) =>
  buttons(name, base).find((b) => !b.closest("[hidden]"));
export const label = (text, base = document) =>
  [...base.querySelectorAll("label")].find((l) =>
    l.textContent.trim().startsWith(text),
  );
export async function click(element) {
  assert.ok(element, "Expected control to exist");
  assert.ok(!element.disabled, `Control is disabled: ${element.textContent}`);
  await act(async () => element.click());
  await settle();
}
export async function change(element, value) {
  assert.ok(element, "Expected input to exist");
  await act(async () => {
    const proto =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(element, value);
    element.dispatchEvent(
      new window.Event(
        element instanceof HTMLSelectElement ? "change" : "input",
        { bubbles: true },
      ),
    );
  });
  await settle();
}
export async function historyMove(direction) {
  await act(async () => window.history[direction]());
  await settle();
}
export const link = (ref) => document.querySelector(`a[href="/memos/${ref}"]`);
export const calls = (api, suffix) =>
  api.state.calls.filter(
    (call) => call.path.endsWith(suffix) && call.method !== "GET",
  );
export { createFixtureApi, act, assert };

// Load the helpers from the same application bundle exercised by the UI tests.
export async function loadPresentation() {
  const instance = await mount();
  await instance.close();
  return components;
}
